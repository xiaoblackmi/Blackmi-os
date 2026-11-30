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
  const decoder=originalDecoder.replace('/^GL27\\|/', '/^BMRT2:/');
  assert.notEqual(decoder,originalDecoder);
  const decoded=await page.evaluate(source=>{
    // Decode the pixels with the reference decoder accepting the diagnostic prefix in this fixture.
    const read=new Function(source+'\nreturn PadQR.decodeGrid;')();
    const g=document.getElementById('qr').getContext('2d'),pixels=g.getImageData(0,0,260,260).data;
    const grid=Array.from({length:57},(_,y)=>Array.from({length:57},(_,x)=>pixels[((y+4)*4*260+(x+4)*4)*4]<128));
    return read(grid);
  },decoder);
  assert(decoded.startsWith('BMRT2:'));assert(decoded.length<=150);
  const data=decoded.slice(6).split(',').map(Number);
  const round=(n,scale=1)=>n===null?-1:Math.min(999999,Math.round(n*scale));
  const {metrics:m,runMetrics:r,profiler:p,queue:q,fixed:f,longTasks:l}=report;
  assert.deepEqual(data,[report.objects,report.tps,report.budgetMs,round(report.durationMs,.001),round(p.fps,10),
    round(m.frame.p50,10),round(m.frame.p95,10),round(r.frame.max,10),round(r.frame.count),round(p.slowFrames),
    round(m.step.p95,10),round(m.render.p95,10),q.peakPending,round(p.overruns),round(f.droppedMs),
    round(l.browser),round(l.cooperative),...report.viewport]);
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
      if(rep===0&&(objects===100||objects===2000))await checkQr(page,s);
      measured.push({objects,tps,budget,rep:rep+1,canvas:s.canvas,ms:s.durationMs,fps:s.profiler.fps,
        frame:m.frame,logic:m.step,render:m.render,queue:m.queue,task:m.task,overruns:s.queue.overruns,
        pending:s.queue.peakPending,dropped:s.fixed.droppedMs,ticks:s.fixed.ticks,long:s.longTasks});
      await page.click('#hide-report');
    }
    await page.click('#start');
    await delay(90);
    await page.click('#pause');
    const paused=await snapshot(page);
    const panel=await page.$eval('#frame-run',node=>node.textContent);
    assert.equal(panel,`${paused.runMetrics.frame.max.toFixed(1)} ms / ${paused.runMetrics.frame.count} / ${paused.profiler.slowFrames}`);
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
async function benchmark(browser,width,height,dpr,budgets){
  const {page,errors,requests}=await pageFor(browser,width,height,dpr,false);
  try{
    await page.select('#objects','2000');await page.select('#tps','60');
    for(const budget of budgets){
      await page.select('#budget',String(budget));
      const timing=await page.evaluate(async()=>{
        const start=document.querySelector('#start'),stop=document.querySelector('#stop');
        const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
        start.click();let began=performance.now();await wait(5000);stop.click();
        const warmupMs=performance.now()-began;
        start.click();began=performance.now();await wait(30100);stop.click();
        return {warmupMs,wallMs:performance.now()-began};
      });
      const report=await snapshot(page);
      assert(report.durationMs>=30000,`Only ${report.durationMs} ms of active RAF time`);
      assert.equal(report.profiler.overruns,report.queue.overruns);
      assert.equal(report.profiler.longTasks,report.longTasks.cooperative);
      assert.deepEqual([report.objects,report.tps,report.budgetMs],[2000,60,budget]);
      assert.equal(report.dpr,dpr);assert.deepEqual(report.viewport,[width,height]);
      console.log(JSON.stringify({measurement:'real',warmupTargetMs:5000,formalTargetMs:30000,...timing,...report}));
      await page.click('#hide-report');
    }
    assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
  }finally{await page.close();}
}
async function virtual(browser){
  const {page,errors}=await pageFor(browser,834,360,1,true);
  try{
    const stats=await page.evaluate(()=>{
      let hidden=false;
      Object.defineProperty(document,'hidden',{configurable:true,get:()=>hidden});
      const click=id=>document.querySelector('#'+id).click();
      const report=()=>{click('report');return JSON.parse(document.querySelector('#json').value);};
      const resize=()=>{
        const scene=document.querySelector('#scene');scene.width=7;
        window.dispatchEvent(new Event('resize'));return scene.width;
      };
      document.querySelector('#budget').value='0';click('start');
      for(let i=0;i<=54000;i++)audit.pump(i*1000/30);
      const beforePause=report();click('pause');
      const paintedWidth=resize(),scene=document.querySelector('#scene');
      const painted=scene.getContext('2d').getImageData(0,0,scene.width,scene.height).data.some((v,i)=>i%4===3&&v>0);
      audit.pump(1830000);
      const paused=report();
      hidden=true;document.dispatchEvent(new Event('visibilitychange'));
      const sleeping=audit.counts();
      resize();click('resume');
      audit.pump(1860000);
      const background=report();
      hidden=false;document.dispatchEvent(new Event('visibilitychange'));
      audit.pump(1860000);
      click('stop');
      // The framework may still have one display-only panel refresh queued.
      audit.pump(1860000);
      const s=report();
      // Exercise the real Blob URL creation without downloading a fixture to disk.
      HTMLAnchorElement.prototype.click=function(){};
      document.querySelector('#download').click();
      const beforeClose=audit.counts();
      document.querySelector('#app-toggle').click();
      return {sleeping,beforePause,paused,background,paintedWidth,painted,s,beforeClose,after:audit.counts(),bus:busEvents.size};
    });
    assert.deepEqual(stats.sleeping,[0,0,0]);assert.deepEqual(stats.beforeClose,[0,1,0]);assert.deepEqual(stats.after,[0,0,0]);
    assert.equal(stats.bus,0);assert.equal(stats.s.durationMs,1800000);
    assert.equal(stats.s.fixed.ticks,54000);assert.equal(stats.s.metrics.frame.count,300);
    assert.equal(stats.s.runMetrics.frame.count,54000);
    assert(stats.paintedWidth>7&&stats.painted);
    for(const snapshot of [stats.paused,stats.background]){
      for(const key of ['rendered','durationMs','metrics','runMetrics','profiler','longTasks','tails'])
        assert.deepEqual(snapshot[key],stats.beforePause[key],key);
    }
    assert.equal(stats.s.runMetrics.render.count,stats.paused.runMetrics.render.count+1);
    assert.deepEqual(stats.s.runMetrics.frame,stats.paused.runMetrics.frame);
    assert.equal(stats.s.fixed.droppedMs,0);assert.deepEqual(errors,[]);
    console.log(JSON.stringify({virtualMinutes:30,ticks:stats.s.fixed.ticks,frameRing:stats.s.metrics.frame.count,
      runFrameSamples:stats.s.runMetrics.frame.count,pausedResize:true,syntheticInactiveSeconds:60,after:stats.after}));
  }finally{await page.close();}
}
async function virtualTail(browser){
  const {page,errors}=await pageFor(browser,834,360,2,true);
  try{
    await page.evaluate(()=>{
      document.querySelector('#budget').value='0';document.querySelector('#start').click();
      audit.pump(0);audit.pump(116.66);
      for(let i=1;i<=320;i++)audit.pump(116.66+i*16);
      document.querySelector('#stop').click();
    });
    const s=await snapshot(page);
    assert(Math.abs(s.metrics.frame.max-16)<1e-8);
    assert.deepEqual(s.runMetrics.frame,{count:321,max:116.66});
    assert.equal(s.profiler.slowFrames,1);
    assert.equal(s.tails.frame[0].durationMs,116.66);
    await checkQr(page,s);
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({virtualEarlyFrameMs:s.runMetrics.frame.max,windowFrameMs:s.metrics.frame.max,qrDecoded:true}));
  }finally{await page.close();}
}
(async()=>{
  const browser=await puppeteer.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-gpu','--single-process','--no-zygote']});
  try{
    const version=await browser.version();assert.match(version,/Chrome\/80\./);
    if(process.argv.includes('--benchmark-only')){
      console.log(JSON.stringify({type:'environment',browser:version,platform:process.platform,arch:process.arch,node:process.version,softwareRendering:true}));
      if(process.argv.includes('--repeat-tail'))await benchmark(browser,960,600,2,[0,4]);
      else{await benchmark(browser,834,360,2,[0,2,4]);await benchmark(browser,960,600,2,[4,2,0]);}
    }else{
      console.log(version);
      if(!process.argv.includes('--virtual-only')){await real(browser,834,360,2);await real(browser,960,600,1);}
      await virtualTail(browser);await virtual(browser);
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
