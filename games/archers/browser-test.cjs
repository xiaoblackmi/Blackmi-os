'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const puppeteer=require(process.env.ARCHERS_PUPPETEER||'puppeteer-core');
const {release}=require('./build.cjs');
const app=(key='archers')=>'.window[data-app="'+key+'"]';
const control=(id,key='archers-local')=>app(key)+' [data-arch="'+id+'"]';
const canvas=(key='archers-local')=>app(key)+' .archers canvas';
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));

async function tap(page,selector){
  await page.waitForSelector(selector,{visible:true});
  await page.tap(selector);
}
async function confirm(page,selector,seat){
  await tap(page,selector+' [data-role="'+seat+'"]');
  await tap(page,selector+' [data-arch="ready"]');
}
async function point(page,selector){
  return page.$eval(selector,cv=>{
    const r=cv.getBoundingClientRect();
    return {x:r.left+r.width*.55,y:r.top+r.height*.36,width:r.width,height:r.height,backing:[cv.width,cv.height]};
  });
}
async function swipe(session,p,dir){
  await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:p.x,y:p.y,id:0}]});
  await session.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:p.x+dir*58,y:p.y+38,id:0}]});
  await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
}
function summarize(result){
  const sorted=result.cpu.slice().sort((a,b)=>a-b);
  const gaps=result.times.slice(1).map((t,i)=>t-result.times[i]).sort((a,b)=>a-b);
  return {frames:result.times.length,cpuP95Ms:sorted[Math.ceil(sorted.length*.95)-1],cpuMaxMs:sorted.at(-1),
    gapP95Ms:gaps[Math.ceil(gaps.length*.95)-1],gapMaxMs:gaps.at(-1),
    fps:(result.times.length-1)*1000/(result.times.at(-1)-result.times[0])};
}
async function run(browser,url,width,height){
  const page=await browser.newPage();
  page.setDefaultTimeout(9000);
  const errors=[],external=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',req=>{if(/^https?:/.test(req.url()))external.push(req.url());});
  await page.evaluateOnNewDocument(()=>{
    const raw=requestAnimationFrame.bind(window),cancel=cancelAnimationFrame.bind(window);
    const live=new Set();
    let target=null,times=[],cpu=[],painted=false;
    const clear=CanvasRenderingContext2D.prototype.clearRect;
    CanvasRenderingContext2D.prototype.clearRect=function(...args){
      if(this.canvas===target)painted=true;
      return clear.apply(this,args);
    };
    window.requestAnimationFrame=fn=>{
      const sdk=String(fn).includes('rec.disposed');
      const id=raw(t=>{
        live.delete(id);
        if(!sdk)return fn(t);
        painted=false;const started=performance.now();
        fn(t);
        if(painted&&times.length<1000){times.push(t);cpu.push(performance.now()-started);}
      });
      if(sdk)live.add(id);
      return id;
    };
    window.cancelAnimationFrame=id=>{live.delete(id);cancel(id);};
    window.archAudit={
      track(cv){target=cv;times=[];cpu=[];},
      get:()=>({times,cpu,live:live.size})
    };
  });
  await page.setViewport({width,height,deviceScaleFactor:2,isLandscape:true,hasTouch:true});
  const session=await page.target().createCDPSession();
  try{
    await page.goto(url);
    assert.equal(await page.evaluate(()=>BlackmiSDK.games.list().length),16);
    await page.evaluate(()=>BlackmiApps.launch('game-center'));
    await tap(page,app('game-center')+' [data-g="open:archers"]');
    const scope=app();
    const local=await page.$$(scope+' .ghead button');
    let found=false;
    for(const button of local)if(await button.evaluate(el=>el.textContent)==='本地模式'){await button.tap();found=true;break;}
    assert(found,'online window local-mode shortcut');
    await page.evaluate(()=>{BlackmiApps.close('archers');BlackmiApps.close('game-center');});
    await tap(page,control('local'));
    await confirm(page,app('archers-local'),2);
    await confirm(page,app('archers-local'),4);
    let p=await point(page,canvas());
    assert(p.width>350&&p.height>=85,JSON.stringify(p));
    await page.waitForFunction(sel=>{
      const cv=document.querySelector(sel),r=cv.getBoundingClientRect();
      return cv.width>300&&Math.abs(cv.width-r.width)<=1&&Math.abs(cv.height-r.height)<=1;
    },{},canvas());
    p=await point(page,canvas());
    assert(Math.abs(p.backing[0]-p.width)<=1&&Math.abs(p.backing[1]-p.height)<=1,'DPR 1 backing '+JSON.stringify(p));
    await page.waitForFunction(sel=>{
      const cv=document.querySelector(sel),pixels=cv.getContext('2d').getImageData(0,0,cv.width,cv.height).data;
      for(let i=0;i<pixels.length;i+=4)if(pixels[i]===169&&pixels[i+1]===123&&pixels[i+2]===255)return true;
      return false;
    },{},canvas()); // Original 雷手 coat must be inside the short landscape viewport.
    assert.equal(await page.$eval(control('quality'),el=>el.textContent),'帧率 30');
    if(height===360){
      assert(p.height>=160,JSON.stringify(p));
      await tap(page,control('focus'));
      await page.waitForFunction((sel,h)=>document.querySelector(sel).getBoundingClientRect().height<h,{},canvas(),p.height-15);
      await tap(page,control('focus'));
      await page.waitForFunction((sel,h)=>document.querySelector(sel).getBoundingClientRect().height>=h-1,{},canvas(),p.height);
    }
    await tap(page,control('skill'));
    assert.equal(await page.$eval(control('skill'),el=>el.getAttribute('aria-pressed')),'true');
    await page.$eval(canvas(),cv=>archAudit.track(cv));
    await swipe(session,p,-1);
    await page.waitForFunction(sel=>document.querySelector(sel).textContent==='弹道播放中',{},control('hint'));
    await page.waitForFunction(sel=>document.querySelector(sel).textContent.includes('第 2 回合'),{},control('stage'));
    const perf30=summarize(await page.evaluate(()=>archAudit.get()));
    assert(perf30.frames>5);
    assert.equal(await page.$eval(control('skill'),el=>el.hidden),true,'Gold has no skill');
    await tap(page,control('quality'));
    await page.$eval(canvas(),cv=>archAudit.track(cv));
    await swipe(session,await point(page,canvas()),1);
    await page.waitForFunction(sel=>document.querySelector(sel).textContent.includes('第 3 回合'),{},control('stage'));
    const perf60=summarize(await page.evaluate(()=>archAudit.get()));
    assert(perf60.frames>10);
    await page.setViewport({width:width-26,height:height-13,deviceScaleFactor:2,isLandscape:true,hasTouch:true});
    await page.waitForFunction((sel,prev)=>Math.abs(document.querySelector(sel).width-prev)>3,{},canvas(),p.backing[0]);
    const resized=await point(page,canvas());
    assert(resized.width!==p.width);
    await page.evaluate(()=>window.archMinimize('archers-local'));
    await wait(80);
    const inactive=await page.evaluate(()=>archAudit.get().live);
    assert.equal(inactive,0);
    await page.evaluate(()=>{
      BlackmiApps.launch('archers-local');
      Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});
      document.dispatchEvent(new Event('visibilitychange'));
    });
    assert.equal(await page.evaluate(()=>archAudit.get().live),0);
    await page.evaluate(()=>{
      delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForFunction(()=>archAudit.get().live===1);
    await tap(page,control('quit'));
    await page.waitForSelector(control('menu'),{visible:true});
    await page.select(control('level'),'4');
    await tap(page,control('challenge'));
    await confirm(page,app('archers-local'),4);
    await page.waitForSelector(control('fire'),{visible:true});
    await page.evaluate(()=>BlackmiApps.close('archers-local'));
    for(let i=0;i<20;i++){
      await page.evaluate(()=>BlackmiApps.launch('archers-local'));
      await tap(page,control('local'));
      await page.waitForSelector(control('choose'),{visible:true});
      await page.evaluate(()=>BlackmiApps.close('archers-local'));
      assert.equal(await page.evaluate(()=>archAudit.get().live),0);
    }
    // Exercise actual SDK mount and role/ready/shot through the real app service.
    await page.evaluate(()=>{
      const l=archFixture;
      BlackmiApps.launch('archers');
      l.create('房主');l.players.push({id:'peer',name:'对手'});
      l.prepare('archers');l.assign(l.me,0,l.me);l.assign('peer',1,l.me);
      l.setReady(l.me,true,0);l.setReady('peer',true,1);l.start('archers');
    });
    await confirm(page,scope,3);
    await page.evaluate(()=>archFixture.action('peer',{round:0,nonce:1,kind:'ready'}));
    await tap(page,control('skill','archers'));
    await page.$eval(control('power','archers'),el=>{el.value='61';});
    await tap(page,control('fire','archers'));
    await page.waitForFunction(()=>archFixture.state.data.phase==='flight');
    await page.evaluate(()=>archMinimize('archers'));
    await page.waitForFunction(()=>archFixture.state.data.round===2);
    await page.evaluate(()=>BlackmiApps.launch('archers'));
    await page.waitForFunction(sel=>document.querySelector(sel).textContent.includes('第 1 回合'),{},control('stage','archers'));
    assert.equal(await page.$eval(control('fire','archers'),el=>el.disabled),true);
    await page.waitForFunction(sel=>document.querySelector(sel).textContent.includes('第 2 回合'),{},control('stage','archers'));
    const placement=await page.$eval(canvas('archers'),cv=>{
      const r=cv.getBoundingClientRect(),stage=cv.parentElement.getBoundingClientRect();
      return {width:r.width,height:r.height,within:r.bottom<=stage.bottom+1&&r.right<=innerWidth};
    });
    assert(placement.width>350&&placement.height>=(height===360?140:85)&&placement.within,JSON.stringify(placement));
    await page.evaluate(()=>{
      const read=Date.now;
      const matchEnd=archFixture.state.data.matchDeadline;
      try{Date.now=()=>matchEnd;archFixture.tick();}finally{Date.now=read;}
    });
    await page.waitForSelector(control('result','archers'),{visible:true});
    assert.match(await page.$eval(control('result-title','archers'),el=>el.textContent),/总时限结算/);
    assert.match(await page.$eval(control('stats','archers'),el=>el.textContent),/共 2 回合.*房主.*\/[1-9].*最高单发.*连击/);
    await page.evaluate(()=>{archFixture.end();BlackmiApps.close('archers');});
    assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
    const diagnostics=await page.evaluate(()=>BlackmiApps.diagnostics());
    assert.deepEqual(diagnostics.filter(d=>d.app==='archers'||d.app==='archers-local'),[]);
    console.log(JSON.stringify({width,height,dpr:2,backing:p.backing,placement,cycles:20,
      pointer:'CDP touch',hostProgressWhileMinimized:true,resumedBeforeAdvance:true,visibilityLifecycle:true,external:external.length,errors:errors.length,perf60,perf30}));
  }finally{if(!page.isClosed())await page.close().catch(()=>{});}
}
(async()=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'archers-browser-')),fixture=path.join(tmp,'fixture.html');
  const source=fs.readFileSync(release,'utf8'),anchor='root.BlackmiSDK=Object.freeze',shell='function minimize(id)';
  assert.equal(source.split(anchor).length,2);assert.equal(source.split(shell).length,2);
  fs.writeFileSync(fixture,source.replace(anchor,'root.archFixture=service;\n'+anchor).replace(shell,'window.archMinimize=minimize;'+shell));
  let browser;
  try{
    browser=await puppeteer.launch({executablePath:process.env.ARCHERS_CHROMIUM,
      dumpio:process.env.ARCHERS_DUMPIO==='1',args:['--no-sandbox','--disable-gpu','--no-zygote','--mute-audio']});
    const version=await browser.version();assert.match(version,/Chrome\/80\./);console.log(version);
    for(const [w,h] of [[834,360],[960,600]])await run(browser,pathToFileURL(fixture).href,w,h);
  }finally{if(browser)await browser.close();fs.rmSync(tmp,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
