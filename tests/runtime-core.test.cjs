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
