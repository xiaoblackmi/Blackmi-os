'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const puppeteer=require(process.env.ARCHERS_PUPPETEER||'puppeteer-core');
const {release}=require('./build.cjs');
const rc1=path.resolve(__dirname,'../../client/Blackmi_OS_V3.4.1_Archers.html');

const summary=values=>{
  const sorted=values.slice().sort((a,b)=>a-b);
  const p=n=>sorted.length?sorted[Math.ceil(sorted.length*n)-1]:null;
  return {n:sorted.length,p50:p(.5),p95:p(.95),max:p(1)};
};
async function tracePage(page,run){
  const session=await page.target().createCDPSession();
  const finished=new Promise(resolve=>session.once('Tracing.tracingComplete',resolve));
  await session.send('Tracing.start',{categories:'devtools.timeline,blink.user_timing,v8',transferMode:'ReturnAsStream'});
  let result;
  try{result=await run();}
  finally{await session.send('Tracing.end');}
  const {stream}=await finished;
  const chunks=[];
  while(true){
    const part=await session.send('IO.read',{handle:stream});
    chunks.push(part.base64Encoded?Buffer.from(part.data,'base64').toString():part.data);
    if(part.eof)break;
  }
  await session.send('IO.close',{handle:stream});
  await session.detach();
  const events=JSON.parse(chunks.join('')).traceEvents;
  const mark=events.find(e=>e.name==='archers-rc2-anchor');
  assert(mark&&Number.isFinite(mark.ts),'missing time anchor');
  const gc=events.filter(e=>e.pid===mark.pid&&e.tid===mark.tid&&e.ph==='X'&&/^(MinorGC|MajorGC)$/.test(e.name))
    .map(e=>({atMs:(e.ts-mark.ts)/1000,durMs:e.dur/1000,name:e.name})).filter(e=>e.atMs>=0);
  const cpuTail=result.records.filter(r=>r.draw+r.update>=8).map(r=>({atMs:r.at,wallMs:r.draw+r.update,patch:r.patch,
    gc:gc.filter(e=>e.atMs<r.at+r.draw+r.update&&e.atMs+e.durMs>r.at).map(e=>e.durMs)}));
  return {gc,cpuTail,...result};
}
async function sample(browser,file,width,height){
  const page=await browser.newPage();
  try{
    await page.setViewport({width,height,deviceScaleFactor:2,isLandscape:true,hasTouch:true});
    await page.goto(pathToFileURL(file).href);
    return await tracePage(page,()=>page.evaluate(async({w,h})=>{
      const original=document.createElement;
      let created=0;
      document.createElement=function(tag,...args){if(tag==='canvas')created++;return original.call(this,tag,...args);};
      const canvas=original.call(document,'canvas');
      canvas.style.cssText='position:fixed;left:0;top:0;width:'+w+'px;height:'+h+'px;z-index:20000';
      document.body.appendChild(canvas);
      const renderer=ArcherRenderer.create(canvas),map=ArcherData.MAPS[0],base=map.ground.map(p=>p[1]);
      const p={x:740,y:330,life:1,spin:1,vx:1,vy:1,weapon:ArcherData.ROLES[2].weapon,trail:Array.from({length:6},()=>({x:700,y:325}))};
      const scene={players:[{x:640,footY:538,roleIdx:2,offY:0,tilt:0},{x:2960,footY:588,roleIdx:3,offY:0,tilt:0}],
        projectiles:[p],turn:0,winner:-1,wind:.4};
      renderer.resize();
      const mark=performance.now();performance.mark('archers-rc2-anchor');
      let t=performance.now();renderer.terrain(0,base);const coldMs=performance.now()-t;
      t=performance.now();renderer.draw(scene,1/60,null,true);const firstMs=performance.now()-t;
      const coldCanvases=created,records=[];
      let last=0,frame=0,lastPatch=0,from=0;
      await new Promise(resolve=>{
        function tick(now){
          if(!from)from=now;
          const dt=last?now-last:0;last=now;
          if(dt>0&&(frame%3!==0||now-from>2000)){
            p.x=600+(now-from)%4000*.63;
            p.y=540-230*Math.sin((now-from)%4000/4000*Math.PI);
            for(let i=0;i<p.trail.length;i++){p.trail[i].x=p.x-(6-i)*8;p.trail[i].y=p.y+i-2;}
            const started=performance.now(),patch=now-lastPatch>420;
            if(patch){
              lastPatch=now;
              const i=10+((frame/24|0)%26);
              renderer.changeTerrain([[i,base[i]+(frame%5+1)*5],[i+1,base[i+1]+15]]);
              renderer.effect({x:map.ground[i][0],y:base[i],kind:'blast'},false);
            }
            const afterPatch=performance.now();
            renderer.draw(scene,Math.min(.06,dt*.001),null,true);
            if(now-from>=2000)records.push({at:started-mark,draw:performance.now()-afterPatch,update:afterPatch-started,gap:dt,patch});
          }
          frame++;
          if(now-from>=8000){resolve();return;}
          requestAnimationFrame(tick);
        }
        requestAnimationFrame(tick);
      });
      const canvases=created;
      renderer.dispose();canvas.remove();document.createElement=original;
      return {coldMs,firstMs,coldCanvases,canvases,records};
    },{w:width,h:height}));
  }finally{await page.close();}
}
async function main(){
  const browser=await puppeteer.launch({executablePath:process.env.ARCHERS_CHROMIUM,args:['--no-sandbox','--disable-gpu','--no-zygote','--mute-audio']});
  try{
    const version=await browser.version();assert.match(version,/Chrome\/80\./);console.log(JSON.stringify({version,trace:'outer DevTools MajorGC/MinorGC'}));
    for(const [width,height] of [[820,193],[932,313]])for(const [tag,file] of [['RC1',rc1],['RC2',release]]){
      const x=await sample(browser,file,width,height),runs=x.records;
      assert(runs.length>200&&runs.some(r=>r.patch));
      console.log(JSON.stringify({tag,width,height,calibrationMs:2000,sampleMs:6000,coldMs:x.coldMs,firstMs:x.firstMs,
        coldCanvases:x.coldCanvases,canvases:x.canvases,patchFrames:summary(runs.filter(r=>r.patch).map(r=>r.update+r.draw)),
        patchUpdate:summary(runs.filter(r=>r.patch).map(r=>r.update)),otherFrames:summary(runs.filter(r=>!r.patch).map(r=>r.draw)),
        frameGap:summary(runs.map(r=>r.gap)),gc:summary(x.gc.map(e=>e.durMs)),cpuTail:x.cpuTail}));
    }
  }finally{await browser.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
