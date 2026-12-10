'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const puppeteer=require(process.env.ARCHERS_PUPPETEER||'puppeteer-core');
const {release}=require('./build.cjs');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));

async function main(){
  const target=Number(process.env.ARCHERS_SOAK_MS||1800000);
  assert(Number.isSafeInteger(target)&&target>=15000);
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'archers-soak-'));
  const fixture=path.join(dir,'fixture.html');
  const source=fs.readFileSync(release,'utf8'),anchor='root.BlackmiSDK=Object.freeze';
  assert.equal(source.split(anchor).length,2);
  fs.writeFileSync(fixture,source.replace(anchor,'root.archSoakLobby=service;\n'+anchor));
  let browser;
  try{
    browser=await puppeteer.launch({executablePath:process.env.ARCHERS_CHROMIUM,
      args:['--no-sandbox','--disable-gpu','--no-zygote','--mute-audio']});
    const version=await browser.version();assert.match(version,/Chrome\/80\./);
    const page=await browser.newPage(),errors=[],requests=[];
    page.on('pageerror',err=>errors.push(err.message));
    page.on('request',req=>{if(/^https?:/.test(req.url()))requests.push(req.url());});
    await page.setViewport({width:834,height:360,deviceScaleFactor:2,hasTouch:true,isLandscape:true});
    await page.goto(pathToFileURL(fixture).href);
    const cdp=await page.target().createCDPSession();
    await cdp.send('Performance.enable');
    async function memory(){
      await cdp.send('HeapProfiler.collectGarbage');
      const {metrics}=await cdp.send('Performance.getMetrics');
      const {usedSize}=await cdp.send('Runtime.getHeapUsage');
      return {usedSize,...Object.fromEntries(metrics.filter(x=>['Nodes','JSHeapTotalSize','JSEventListeners'].includes(x.name)).map(x=>[x.name,x.value]))};
    }
    const baseline=await memory();
    await page.evaluate(()=>{
      const l=archSoakLobby,random=ArcherRules.makeRandom(0x34102);
      const counters={matches:0,shots:0,staged:0,settled:0,maxPacketChars:0,visibleFrames:0,
        hiddenChecks:0,backgroundSettled:0,errors:0,closed:0,blasts:0,confirmed:0};
      let endedRound=0,closed=false,hiddenUntil=0,hidden=false,pendingResume=false;
      const canvas=()=>document.querySelector('.window[data-app="archers"] canvas');
      const draw=CanvasRenderingContext2D.prototype.clearRect;
      CanvasRenderingContext2D.prototype.clearRect=function(...args){
        if(this.canvas===canvas())counters.visibleFrames++;
        return draw.apply(this,args);
      };
      Object.defineProperty(document,'hidden',{configurable:true,get:()=>hidden});
      function visibility(value){
        hidden=value;document.dispatchEvent(new Event('visibilitychange'));
      }
      l.create('Soak host');l.players.push({id:'peer',name:'Soak rival'});
      function rebuild(){
        if(l.match)l.end();
        BlackmiApps.close('archers');counters.closed++;
        l.prepare('archers');l.assign(l.me,0,l.me);l.assign('peer',1,l.me);
        l.setReady(l.me,true,0);l.setReady('peer',true,1);l.start('archers');
        BlackmiApps.launch('archers');
        counters.matches++;endedRound=0;closed=false;
      }
      rebuild();
      const id=setInterval(()=>{
        const now=performance.now(),d=l.state.data;
        if(hidden&&now>=hiddenUntil){
          visibility(false);pendingResume=false;
        }
        if(hidden)counters.hiddenChecks++;
        if(d.recent&&d.recent.round>endedRound){
          endedRound=d.recent.round;counters.settled++;
          if(hidden)counters.backgroundSettled++;
          counters.blasts+=d.recent.events.filter(x=>x.kind==='blast').length;
        }
        if(d.phase==='end'||d.round>=7&&d.phase==='aim'){
          if(pendingResume)return;
          rebuild();return;
        }
        if(d.phase==='select'){
          for(const [i,id] of [l.me,'peer'].entries()){
            l.action(id,{kind:'role',role:(counters.matches+i)%5,round:0,nonce:1});
            l.action(id,{kind:'ready',round:0,nonce:2});
          }
          counters.confirmed++;return;
        }
        counters.maxPacketChars=Math.max(counters.maxPacketChars,JSON.stringify(l.state).length);
        if(d.phase==='flight')return;
        const hint=document.querySelector('.window[data-app="archers"] [data-arch="hint"]');
        if(!hint||/弹道播放中|受击结算中|超时自动发射/.test(hint.textContent))return;
        const i=d.turn,r=d.roles[i],opening=d.round%3===1;
        const point=opening?{angle:.15,power:.55}:{angle:.53+random()*.48,power:.57+random()*.42};
        l.action(l.state.players[i],{kind:'shoot',round:d.round,nonce:d.nonces[i]+1,...point,skill:(r===2||r===3)&&d.skills[i]>0});
        counters.shots++;counters.staged+=l.state.data.flight.tracks.length;
        if(counters.shots%7===0&&!hidden){
          hiddenUntil=performance.now()+l.state.data.deadline-l.state.data.serverTime+950;
          pendingResume=true;visibility(true);
        }
      },180);
      window.archSoak={
        status(){return {...counters,errors:BlackmiApps.diagnostics().filter(e=>e.app==='archers').length};},
        end(){clearInterval(id);visibility(false);if(!closed){l.end();l.leave();BlackmiApps.close('archers');closed=true;}}
      };
    });
    const started=performance.now(),stride=Math.min(300000,Math.max(5000,target/6));
    console.log(JSON.stringify({version,mode:'wall clock',targetMs:target,baseline,seed:0x34102}));
    // Sleep in short chunks. The page's real clock and RAF continue independently.
    for(let next=stride;performance.now()-started<target;next+=stride){
      const due=Math.min(next,target);
      while(performance.now()-started<due)await delay(Math.min(15000,due-(performance.now()-started)));
      const status=await page.evaluate(()=>archSoak.status());
      assert.equal(status.errors,0);assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
      console.log(JSON.stringify({atMs:Math.round(performance.now()-started),...status}));
    }
    const elapsed=performance.now()-started,status=await page.evaluate(()=>archSoak.status());
    await page.evaluate(()=>archSoak.end());
    await delay(150);
    const released=await memory();
    assert(elapsed>=target);assert(status.matches>=1&&status.shots>=2&&status.settled>=1);
    if(target>=1800000){
      assert(status.matches>=20&&status.shots>=120&&status.backgroundSettled>=10&&status.blasts>=10,JSON.stringify(status));
    }
    assert(status.maxPacketChars<16000);
    assert.equal(await page.$$('.window[data-app="archers"]').then(nodes=>nodes.length),0);
    assert(released.usedSize<baseline.usedSize+4*1024*1024,JSON.stringify({baseline,released}));
    console.log(JSON.stringify({elapsedMs:Math.round(elapsed),...status,released}));
  }finally{if(browser)await browser.close();fs.rmSync(dir,{recursive:true,force:true});}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
