'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {pathToFileURL}=require('node:url');
const {output,base,section}=require('./build-lab.cjs');
const puppeteer=require(process.env.PUPPETEER_PATH||'puppeteer-core');
const url=pathToFileURL(output).href;
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));

async function pageFor(browser,width,height,dpr,virtual){
  const page=await browser.newPage();
  page.setDefaultTimeout(9000);
  const errors=[],requests=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',req=>{if(/^https?:/.test(req.url()))requests.push(req.url());});
  await page.setViewport({width,height,deviceScaleFactor:dpr,hasTouch:true,isLandscape:true});
  await page.evaluateOnNewDocument(fake=>{
    const active=new Map(),urlSet=new Set(),observed=new Set();
    const raf=window.requestAnimationFrame.bind(window),cancel=window.cancelAnimationFrame.bind(window);
    const make=URL.createObjectURL.bind(URL),revoke=URL.revokeObjectURL.bind(URL);
    let id=0;
    window.requestAnimationFrame=fn=>{
      let key=++id;
      if(fake)active.set(key,fn);
      else active.set(key,raf(now=>{active.delete(key);fn(now);}));
      return key;
    };
    window.cancelAnimationFrame=key=>{if(!fake&&active.has(key))cancel(active.get(key));active.delete(key);};
    URL.createObjectURL=blob=>{const key=make(blob);urlSet.add(key);return key;};
    URL.revokeObjectURL=key=>{urlSet.delete(key);revoke(key);};
    if(window.PerformanceObserver){
      const proto=PerformanceObserver.prototype,observe=proto.observe,disconnect=proto.disconnect;
      proto.observe=function(options){observe.call(this,options);observed.add(this);};
      proto.disconnect=function(){disconnect.call(this);observed.delete(this);};
    }
    window.audit={counts:()=>[active.size,urlSet.size,observed.size],pump(now){
      const frame=Array.from(active.values());active.clear();frame.forEach(fn=>fn(now));
    }};
  },virtual);
  await page.goto(url);
  return {page,errors,requests};
}
async function snapshot(page){
  await page.click('#report');
  return page.$eval('#json',node=>JSON.parse(node.value));
}
async function checkQr(page,report){
  const original=fs.readFileSync(base,'utf8');
  const qr=Array.from(original.matchAll(/<script>([\s\S]*?)<\/script>/g),m=>m[1]).find(s=>s.includes('var PadQRModules='));
  const originalDecoder=section(qr,'/* PAD LAB QR decoder','// Lossless SDP codec');
  const decoder=originalDecoder.replace('/^GL27\\|/', '/^BMRT1:/');
  assert.notEqual(decoder,originalDecoder);
  const decoded=await page.evaluate(source=>{
    // Decode the pixels with the reference decoder accepting the diagnostic prefix in this fixture.
    const read=new Function(source+'\nreturn PadQR.decodeGrid;')();
    const g=document.getElementById('qr').getContext('2d'),pixels=g.getImageData(0,0,260,260).data;
    const grid=Array.from({length:57},(_,y)=>Array.from({length:57},(_,x)=>pixels[((y+4)*4*260+(x+4)*4)*4]<128));
    return read(grid);
  },decoder);
  assert(decoded.startsWith('BMRT1:'));assert(decoded.length<=130);
  const data=decoded.slice(6).split(',').map(Number);
  assert.deepEqual(data.slice(0,3),[report.objects,report.tps,report.budgetMs]);
  assert.equal(data[3],Math.round(report.durationMs/1000));
  assert.deepEqual(data.slice(-2),report.viewport);
}
async function real(browser,width,height,dpr){
  const {page,errors,requests}=await pageFor(browser,width,height,dpr,false);
  try{
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    const profiles=[[100,20,0],[500,30,2],[1000,30,3],[2000,60,4]];
    const measured=[];
    for(const [objects,tps,budget] of profiles)for(let rep=0;rep<3;rep++){
      await page.select('#objects',String(objects));await page.select('#tps',String(tps));await page.select('#budget',String(budget));
      await page.click('#start');
      await delay(2000);
      await page.click('#stop');
      const s=await snapshot(page);
      const {metrics:m}=s;
      assert(s.rendered>0&&s.fixed.ticks>0&&s.queue.peakPending<=12);
      assert.equal(s.scope,'synthetic');
      if(rep===0&&objects===100)await checkQr(page,s);
      measured.push({objects,tps,budget,rep:rep+1,canvas:s.canvas,ms:s.durationMs,fps:s.profiler.fps,
        frame:m.frame,logic:m.step,render:m.render,queue:m.queue,task:m.task,overruns:s.queue.overruns,
        pending:s.queue.peakPending,dropped:s.fixed.droppedMs,ticks:s.fixed.ticks,long:s.longTasks});
      await page.click('#hide-report');
    }
    await page.click('#start');
    await delay(90);
    await page.click('#pause');
    const paused=await snapshot(page);
    await delay(90);
    assert.equal((await snapshot(page)).fixed.ticks,paused.fixed.ticks);
    await page.click('#resume');
    await page.waitForFunction(()=>!document.querySelector('#pause').disabled);
    await delay(100);
    assert((await snapshot(page)).fixed.ticks>paused.fixed.ticks);
    for(let i=0;i<20;i++){
      await page.click('#app-toggle');
      assert.deepEqual(await page.evaluate(()=>[...audit.counts(),busEvents.size]),[0,0,0,0]);
      await page.click('#app-toggle');await page.click('#start');
    }
    await page.click('#app-toggle');
    assert.deepEqual(await page.evaluate(()=>[...audit.counts(),busEvents.size]),[0,0,0,0]);
    assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
    console.log(JSON.stringify({width,height,dpr,openClose:20,pause:true,qrDecoded:true,measured}));
  }finally{await page.close();}
}
async function virtual(browser){
  const {page,errors}=await pageFor(browser,834,360,1,true);
  try{
    const stats=await page.evaluate(()=>{
      let hidden=false;
      Object.defineProperty(document,'hidden',{configurable:true,get:()=>hidden});
      document.querySelector('#budget').value='0';document.querySelector('#start').click();
      for(let i=0;i<=54000;i++)audit.pump(i*1000/30);
      hidden=true;document.dispatchEvent(new Event('visibilitychange'));
      const sleeping=audit.counts();
      audit.pump(1860000);
      hidden=false;document.dispatchEvent(new Event('visibilitychange'));
      audit.pump(1860000);
      document.querySelector('#stop').click();document.querySelector('#report').click();
      const s=JSON.parse(document.querySelector('#json').value);
      // Exercise the real Blob URL creation without downloading a fixture to disk.
      HTMLAnchorElement.prototype.click=function(){};
      document.querySelector('#download').click();
      const beforeClose=audit.counts();
      document.querySelector('#app-toggle').click();
      return {sleeping,s,beforeClose,after:audit.counts(),bus:busEvents.size};
    });
    assert.deepEqual(stats.sleeping,[0,0,0]);assert.deepEqual(stats.beforeClose,[0,1,0]);assert.deepEqual(stats.after,[0,0,0]);
    assert.equal(stats.bus,0);assert.equal(stats.s.durationMs,1800000);
    assert.equal(stats.s.fixed.ticks,54000);assert.equal(stats.s.metrics.frame.count,300);
    assert.equal(stats.s.fixed.droppedMs,0);assert.deepEqual(errors,[]);
    console.log(JSON.stringify({virtualMinutes:30,ticks:stats.s.fixed.ticks,frameRing:stats.s.metrics.frame.count,
      syntheticHiddenSeconds:60,after:stats.after}));
  }finally{await page.close();}
}
(async()=>{
  const browser=await puppeteer.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-gpu','--single-process','--no-zygote']});
  try{
    const version=await browser.version();assert.match(version,/Chrome\/80\./);console.log(version);
    if(!process.argv.includes('--virtual-only')){await real(browser,834,360,2);await real(browser,960,600,1);}
    await virtual(browser);
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
