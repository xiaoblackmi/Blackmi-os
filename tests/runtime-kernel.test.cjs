const test=require('node:test');
const assert=require('node:assert/strict');
const {createFixedStep,createTaskQueue,createProfiler}=require('../sdk/runtime/kernel.js');

test('fixed step deterministic across frame schedules',()=>{
  function run(frames){let state=0;const f=createFixedStep({stepMs:20,onStep:dt=>state+=dt});
    for(const dt of frames)f.advance(0,dt);return state;}
  assert.equal(run(Array(10).fill(20)),run(Array(5).fill(40)));
});
test('fixed step clamps and reports dropped time',()=>{
  let steps=0;const f=createFixedStep({stepMs:20,maxSteps:2,onStep:()=>steps++});
  assert.deepEqual(f.advance(1000,1000),{steps:2,droppedMs:960,alpha:0});assert.equal(steps,2);
});
test('fixed step resets partial and disposes',()=>{
  let steps=0;const f=createFixedStep({stepMs:20,onStep:()=>steps++});
  f.advance(0,19);f.reset();f.advance(20,1);assert.equal(steps,0);f.dispose();assert.equal(f.advance(40,20),null);
});
test('fixed step rejects invalid time',()=>{
  const f=createFixedStep({onStep(){}});
  assert.throws(()=>f.advance(0,-1));assert.throws(()=>f.advance(0,NaN));
});
test('queue rejects duplicate and overflow, respects priority',()=>{
  let now=0;const order=[];const q=createTaskQueue({clock:()=>now,maxQueued:2});
  assert.equal(q.enqueue('a',0,()=>{order.push('a');return true;}),true);
  assert.equal(q.enqueue('a',1,()=>true),false);
  assert.equal(q.enqueue('b',1,()=>{order.push('b');return true;}),true);
  assert.equal(q.enqueue('c',2,()=>true),false);assert.equal(q.runSlice().completed,2);
  assert.deepEqual(order,['b','a']);
});
test('queue aging allows lower priority to run',()=>{
  const q=createTaskQueue({clock:()=>0,maxSteps:64});let low=0;
  q.enqueue('high',5,()=>false);q.enqueue('low',0,()=>{low++;return true;});
  q.runSlice();assert.equal(low,1);assert.equal(q.size(),1);
});
test('queue budget and nonpreemptible overrun',()=>{
  let now=0;const q=createTaskQueue({clock:()=>now,maxSliceMs:3});
  q.enqueue('long',0,()=>{now+=5;return false;});
  const r=q.runSlice();assert.equal(r.steps,1);assert.equal(r.overruns,1);assert.equal(r.maxStepMs,5);
});
test('queue cancels and isolates exceptions',()=>{
  const q=createTaskQueue({clock:()=>0,onError(){throw Error('diagnostic error');}});
  q.enqueue('fail',0,()=>{throw Error('bad');});q.enqueue('ok',0,()=>true);
  q.enqueue('cancel',0,()=>{throw Error('must not run');});q.cancel('cancel');
  const r=q.runSlice();assert.equal(r.errors,1);assert.equal(r.completed,1);assert.equal(q.size(),0);
});
test('queue does not delete replacement during callback',()=>{
  const q=createTaskQueue({clock:()=>0,maxSteps:1});
  q.enqueue('same',0,()=>{q.cancel('same');q.enqueue('same',0,()=>true);return true;});
  q.runSlice();assert.equal(q.size(),1);q.runSlice();assert.equal(q.size(),0);
});
test('queue stops with fixed clock and disposes',()=>{
  const q=createTaskQueue({clock:()=>0,maxSteps:5});q.enqueue('loop',0,()=>false);
  assert.equal(q.runSlice(0).steps,0);assert.equal(q.runSlice().steps,5);q.dispose();
  assert.equal(q.size(),0);assert.equal(q.enqueue('late',0,()=>true),false);assert.equal(q.runSlice(),null);
});
test('profiler defaults off and bounds ring samples',()=>{
  const p=createProfiler({capacity:3});assert.equal(p.record('frameMs',9),false);p.setEnabled(true);
  [1,2,3,4].forEach(v=>p.record('frameMs',v));
  assert.deepEqual(p.snapshot().frameMs,{count:3,p50:3,p95:4,max:4});
  assert.equal(p.record('other',2),false);assert.equal(p.record('frameMs',NaN),false);
  p.reset();assert.equal(p.snapshot().frameMs.count,0);
});
