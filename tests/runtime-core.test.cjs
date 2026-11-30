'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const R=require('../sdk/runtime/core.js');
test('fixed step produces equal ticks for equivalent elapsed time',()=>{
  const run=frames=>{let count=0;const f=R.createFixedStep({stepMs:20,onStep:()=>count++});frames.forEach(dt=>f.advance(0,dt));return count;};
  assert.equal(run([16,16,16,16,16,20]),5);assert.equal(run([33,33,34]),5);
});
test('fixed step clamps backlog, reports drops and resets/disposes',()=>{
  let n=0,d=0;const f=R.createFixedStep({stepMs:20,maxSteps:3,onStep:()=>n++,onOverrun:v=>d+=v});
  const r=f.advance(0,205);assert.equal(r.steps,3);assert.equal(r.droppedMs,140);assert.equal(d,140);assert.equal(r.alpha,.25);
  f.reset();assert.equal(f.advance(0,15).steps,0);assert.equal(f.advance(0,-100).steps,0);assert.equal(f.advance(0,NaN).steps,0);
  f.dispose();assert.equal(f.advance(0,100).steps,0);assert.equal(n,3);
});
test('fixed step exceptions do not leave reentry lock set',()=>{
  let first=true;const f=R.createFixedStep({onStep(){if(first){first=false;throw Error('step');}}});
  assert.throws(()=>f.advance(0,20),/step/);assert.equal(f.advance(0,20).steps,1);
});
test('queue bounds, duplicates, priority and cancellation',()=>{
  const q=R.createTaskQueue({clock:()=>0,maxQueued:2,maxOps:1}),seen=[];
  assert.equal(q.enqueue('low',-2,()=>{seen.push('low');return true;}),true);
  assert.equal(q.enqueue('low',8,()=>true),false);
  assert.equal(q.enqueue('high',2,()=>{seen.push('high');return true;}),true);
  assert.equal(q.enqueue('extra',0,()=>true),false);
  assert.equal(q.runSlice(0).steps,0);
  assert.equal(q.runSlice().steps,1);assert.deepEqual(seen,['high']);assert.equal(q.cancel('low'),true);
  assert.equal(q.pending(),0);q.dispose();assert.equal(q.enqueue('new',0,()=>true),false);
});
test('queue detects long step and isolates exceptions and async results',()=>{
  let now=0;const errors=[];const q=R.createTaskQueue({clock:()=>now,maxSliceMs:4,onError:k=>errors.push(k)});
  q.enqueue('long',4,()=>{now+=8;return true;});q.enqueue('bad',1,()=>{throw Error('bad');});q.enqueue('async',0,()=>Promise.reject(Error('rejected async task')));
  assert.equal(q.runSlice().overruns,1);assert.equal(q.pending(),2);
  const r=q.runSlice();assert.equal(r.errors,2);assert.deepEqual(errors,['bad','async']);assert.equal(q.pending(),0);
});
test('queue does not start a selected task if scanning reached or passed the deadline',()=>{
  for(const spent of [4,6]){
    let reads=[0,0,spent],seen=[];
    const q=R.createTaskQueue({clock:()=>reads.length?reads.shift():spent,maxOps:1});
    q.enqueue('low',0,()=>{seen.push('low');return true;});
    q.enqueue('high',3,()=>{seen.push('high');return true;});
    assert.deepEqual(q.runSlice(4),{steps:0,errors:0,pending:2,elapsedMs:spent,overruns:0,maxTaskMs:0,longTasks:0});
    assert.deepEqual(seen,[]);
    assert.equal(q.runSlice(4).steps,1);assert.deepEqual(seen,['high']);
    assert.equal(q.runSlice(4).steps,1);assert.deepEqual(seen,['high','low']);
  }
});
test('aging prevents starvation, operation cap handles a frozen clock',()=>{
  let low=0;const q=R.createTaskQueue({clock:()=>0,maxOps:1});q.enqueue('busy',8,()=>false);q.enqueue('low',-8,()=>{low++;return true;});
  for(let i=0;i<80&&!low;i++)assert.equal(q.runSlice().steps,1);assert.equal(low,1);
});
test('canceled task cannot delete a replacement',()=>{
  let called=0;const q=R.createTaskQueue({clock:()=>0,maxOps:1});
  q.enqueue('x',0,()=>{q.cancel('x');q.enqueue('x',0,()=>{called++;return true;});return true;});
  q.runSlice();assert.equal(q.pending(),1);q.runSlice();assert.equal(called,1);
});
test('profiler bounded ring and disabled or invalid samples',()=>{
  const p=R.createProfiler({metrics:['frame'],capacity:3});
  assert.equal(p.sample('frame',9),false);p.setEnabled(true);
  [1,2,3,4].forEach(v=>p.sample('frame',v));assert.equal(p.sample('frame',NaN),false);assert.equal(p.sample('unknown',10),false);
  assert.deepEqual(p.summary().frame,{count:3,p50:3,p95:4,max:4});
  p.reset();assert.equal(p.summary().frame.count,0);p.dispose();assert.equal(p.sample('frame',1),false);
});

test('fixed step disposal within callback stops remaining steps and drawing',()=>{
  let ticks=0,draw=0;const f=R.createFixedStep({stepMs:20,onStep(){ticks++;f.dispose();},onDraw(){draw++;}});
  f.advance(100,100);assert.equal(ticks,1);assert.equal(draw,0);assert.equal(f.advance(200,100).steps,0);
});
test('queue callback errors do not remove a replacement or prevent later work',()=>{
  const q=R.createTaskQueue({clock:()=>0,maxOps:1,onError(){throw Error('diagnostics');}});
  let called=0;q.enqueue('same',0,()=>{q.cancel('same');q.enqueue('same',0,()=>{called++;return true;});throw Error('old');});
  assert.equal(q.runSlice().errors,1);assert.equal(q.pending(),1);
  q.runSlice();assert.equal(called,1);assert.equal(q.pending(),0);
});
test('queue rejects invalid budget and capacity, remains usable',()=>{
  const q=R.createTaskQueue({clock:()=>0,maxQueued:1});
  assert.throws(()=>q.runSlice(-1));assert.throws(()=>q.enqueue('x',99,()=>true));
  assert.equal(q.enqueue('x',0,()=>true),true);assert.equal(q.runSlice().steps,1);
});
test('profiler separates metric samples and reset',()=>{
  const p=R.createProfiler({metrics:['frame','render'],enabled:true,capacity:2});
  p.sample('frame',3);p.sample('render',1);p.sample('render',2);
  assert.deepEqual(p.summary().frame,{count:1,p50:3,p95:3,max:3});
  assert.deepEqual(p.summary().render,{count:2,p50:1,p95:2,max:2});
  p.reset();assert.equal(p.summary().render.count,0);
});
test('profiler preserves run totals and early tails after the rolling window wraps',()=>{
  const p=R.createProfiler({capacity:2});
  assert.equal(p.recordOverruns(2),false);
  p.setEnabled(true);
  [116.66,16,17,18].forEach(v=>p.sample('frame',v));
  [62.12,0,1].forEach(v=>p.sample('task',v));
  assert.equal(p.recordOverruns(1.5),false);
  assert.equal(p.recordOverruns(-1),false);
  assert.equal(p.recordOverruns(3),true);
  p.setEnabled(false);
  assert.equal(p.sample('frame',500),false);
  assert.equal(p.recordOverruns(2),false);
  assert.deepEqual(p.summary().frame,{count:2,p50:17,p95:18,max:18});
  assert.deepEqual(p.runSummary().frame,{count:4,max:116.66});
  assert.deepEqual(p.runSummary().task,{count:3,max:62.12});
  assert.deepEqual([p.stats().slowFrames,p.stats().longTasks,p.stats().overruns],[1,1,3]);
  p.reset();
  assert.deepEqual(p.runSummary().frame,{count:0,max:null});
  assert.deepEqual([p.stats().slowFrames,p.stats().longTasks,p.stats().overruns],[0,0,0]);
});

test('20/30/60 TPS give identical simulation states at 30/60/144 FPS without saturation',()=>{
  for(const tps of [20,30,60]){
    const states=[30,60,144].map(fps=>{
      let value=7,previous=0;
      const f=R.createFixedStep({stepMs:1000/tps,onStep:(dt,tick)=>{value=Math.imul(value,tick+1)+tick|0;}});
      for(let i=1;i<=fps*15;i++){
        const now=i*1000/fps;
        const r=f.advance(now,now-previous);
        assert(r.alpha>=0&&r.alpha<1);previous=now;
      }
      assert.equal(f.stats().droppedMs,0);
      assert.equal(f.stats().ticks,15*tps);
      return value;
    });
    assert.equal(new Set(states).size,1);
  }
});
test('pause and resume discard accumulated and first post-resume delta',()=>{
  const draws=[];
  const f=R.createFixedStep({onStep(){},onDraw:a=>draws.push(a)});
  f.advance(10,10);f.pause();
  assert.equal(f.advance(1800,1790).steps,0);
  assert.equal(f.stats().remainderMs,0);
  f.resume();assert.equal(f.advance(1900,1880).steps,0);
  assert.equal(f.advance(1921,21).steps,1);
  assert.equal(draws.length,3);assert.equal(f.stats().droppedMs,0);
});
test('backward and nonfinite timestamps preserve the last valid remainder',()=>{
  const f=R.createFixedStep({onStep(){},maxDeltaMs:40,maxSteps:1});
  f.advance(10,10);
  for(const [now,dt] of [[NaN,20],[9,55],[1000,Infinity],[12,-1]])assert.equal(f.advance(now,dt).alpha,.5);
  const r=f.advance(200,135);
  assert.equal(r.steps,1);assert.equal(r.droppedMs,115);assert.equal(r.alpha,.5);
  assert.equal(f.stats().peakBacklogMs,50);assert.equal(f.stats().invalidFrames,4);
});
test('pause inside a step or draw stops that advance and blocks reentry',()=>{
  let n=0;
  const f=R.createFixedStep({onStep(){if(++n===1)f.pause();},onDraw(){assert.throws(()=>f.advance(0,0),/Reentrant/);}});
  assert.equal(f.advance(100,100).steps,1);assert.equal(f.stats().paused,true);
  f.resume();f.advance(200,20);assert.equal(f.advance(240,40).steps,2);
});
test('queue invalidates stale epochs and task tokens across cancellation, replacement and close',()=>{
  const q=R.createTaskQueue({clock:()=>0,maxOps:1,maxQueued:2});
  const initial=q.generation();let token;
  q.enqueue('x',1,(_,t)=>{token=t;assert.equal(t.isCurrent(),true);return false;},initial);
  q.runSlice();assert.equal(token.generation,initial);assert.equal(q.cancel('x'),true);
  assert.equal(token.isCurrent(),false);
  q.enqueue('x',0,()=>true,initial);
  const current=q.invalidate();assert.equal(q.pending(),0);
  assert.equal(q.enqueue('late',0,()=>true,initial),false);
  assert.equal(q.enqueue('new',0,()=>true,current),true);
  q.dispose();assert.equal(q.stats().disposed,true);assert.equal(q.pending(),0);
  assert.equal(q.enqueue('closed',0,()=>true),false);
});
test('queue overruns are cooperative, stale callbacks cannot affect a new generation',()=>{
  let now=0,task;
  const q=R.createTaskQueue({clock:()=>now,maxSliceMs:4});
  q.enqueue('outer',1,(_,t)=>{
    task=t;assert.throws(()=>q.runSlice(),/Reentrant/);now+=55;
    q.enqueue('inner',0,()=>true,q.invalidate());return false;
  });
  const r=q.runSlice(2);
  assert.deepEqual([r.steps,r.maxTaskMs,r.longTasks,r.overruns,r.pending],[1,55,1,1,1]);
  assert.equal(task.isCurrent(),false);assert.equal(q.runSlice().steps,1);
  assert.equal(q.stats().peakPending,1);assert.equal(q.stats().overruns,1);
});
test('clock regression and bad samples cannot permanently close the slice',()=>{
  let now=10;
  const q=R.createTaskQueue({clock:()=>now,maxOps:1});
  q.enqueue('a',0,()=>{now=5;return false;});
  assert.equal(q.runSlice().elapsedMs,0);
  now=NaN;assert.throws(()=>q.runSlice(),/Invalid clock/);
  now=30;assert.equal(q.runSlice().steps,1);
});
test('profiler stays clock-free while off, counts slow frames and preserves FIFO FPS',()=>{
  let time=0,reads=0;
  const p=R.createProfiler({capacity:2,clock:()=>{reads++;return time;}});
  assert.equal(p.measure('step',()=>4),4);assert.equal(reads,0);
  p.setEnabled(true);p.measure('step',()=>{time+=2;});
  [60,10,30].forEach(v=>p.sample('frame',v));p.sample('task',50);p.sample('task',49);
  assert.equal(p.stats().fps,50);assert.equal(p.stats().slowFrames,1);assert.equal(p.stats().longTasks,1);
  assert.equal(p.summary().step.max,2);
  p.reset();assert.equal(p.stats().fps,null);assert.equal(p.stats().longTasks,0);
  p.dispose();p.setEnabled(true);assert.equal(p.stats().enabled,false);
});
test('30-minute virtual runtime keeps profiler, scheduler and FPS-independent tick counts bounded',()=>{
  let now=0;
  const f=R.createFixedStep({stepMs:1000/30,onStep(){}});
  const q=R.createTaskQueue({clock:()=>now,maxOps:2,maxQueued:4});
  const p=R.createProfiler({capacity:300,enabled:true});
  for(let i=1;i<=108000;i++){
    now=i*1000/60;
    const r=f.advance(now,1000/60);assert.equal(r.droppedMs,0);
    q.enqueue('job',0,()=>true,q.generation());q.runSlice();
    p.sample('frame',1000/60);p.sample('pending',q.pending());
  }
  assert.equal(f.stats().ticks,54000);assert.equal(p.summary().frame.count,300);
  assert.equal(q.stats().peakPending,1);
  f.dispose();q.dispose();p.dispose();
});

test('Lab rebuild is exact and embeds V3.4 framework, encoder and AIGC without client changes',()=>{
  const fs=require('node:fs'),crypto=require('node:crypto'),vm=require('node:vm');
  const {build,base,output,section}=require('../sdk/runtime/build-lab.cjs');
  const baseBytes=fs.readFileSync(base);
  const blob=crypto.createHash('sha1').update('blob '+baseBytes.length+'\0').update(baseBytes).digest('hex');
  assert.equal(blob,'b8244de87346556ee0a79f6bbd9631189e5826f4');
  const source=baseBytes.toString(),lab=fs.readFileSync(output,'utf8');
  const scripts=Array.from(source.matchAll(/<script>([\s\S]*?)<\/script>/g),part=>part[1]);
  assert.equal(lab,build());
  assert(lab.includes(source.match(/<meta name="AIGC"[^>]+>/)[0]));
  assert(lab.includes(section(scripts.find(s=>s.includes('/* Blackmi App Framework 1.0')),
    '/* Blackmi App Framework 1.0','/* Local compatibility monitor')));
  assert(lab.includes(section(scripts.find(s=>s.includes('var PadQRModules=')),
    '/* Bundled QRCode encoder','/* PAD LAB QR decoder')));
  assert(!/<script\s+[^>]*src\s*=|\bRTCPeerConnection\b|BlackmiV2Codec/.test(lab));
  for(const part of lab.matchAll(/<script>([\s\S]*?)<\/script>/g))new vm.Script(part[1]);
});
