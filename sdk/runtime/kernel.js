/* Experimental V3.5 P0 helpers. No timers, RAF, network or game authority. */
(function(root){
  'use strict';
  function integer(v,min,max,name){
    if(!Number.isInteger(v)||v<min||v>max)throw new RangeError(name);
    return v;
  }
  function positive(v,name){if(!Number.isFinite(v)||v<=0)throw new RangeError(name);return v;}
  function createFixedStep(options){
    const o=options||{},stepMs=positive(o.stepMs===undefined?50:o.stepMs,'stepMs');
    const maxSteps=integer(o.maxSteps===undefined?4:o.maxSteps,1,32,'maxSteps');
    const maxDelta=positive(o.maxDelta===undefined?100:o.maxDelta,'maxDelta');
    if(typeof o.onStep!=='function')throw new TypeError('onStep');
    let acc=0,closed=false,running=false;
    function reset(){if(running)throw Error('advance in progress');acc=0;}
    function advance(now,dt){
      if(closed)return null;
      if(running)throw Error('reentrant advance');
      if(!Number.isFinite(now)||!Number.isFinite(dt)||dt<0)throw new RangeError('frame time');
      running=true;
      try{
        const accepted=Math.min(dt,maxDelta);
        let dropped=dt-accepted,steps=0;
        acc+=accepted;
        while(!closed&&acc+1e-9>=stepMs&&steps<maxSteps){
          acc=Math.max(0,acc-stepMs);steps++;o.onStep(stepMs);
        }
        if(acc>=stepMs){const skip=Math.floor(acc/stepMs)*stepMs;acc-=skip;dropped+=skip;}
        const result={steps,droppedMs:dropped,alpha:acc/stepMs};
        if(!closed&&dropped&&typeof o.onOverrun==='function')o.onOverrun(result);
        if(!closed&&typeof o.onDraw==='function')o.onDraw(now,result.alpha);
        return result;
      }finally{running=false;if(closed)acc=0;}
    }
    return Object.freeze({advance,reset,dispose(){closed=true;if(!running)acc=0;}});
  }
  function createTaskQueue(options){
    const o=options||{},maxQueued=integer(o.maxQueued===undefined?32:o.maxQueued,1,256,'maxQueued');
    const maxSteps=integer(o.maxSteps===undefined?64:o.maxSteps,1,256,'maxSteps');
    const maxSliceMs=positive(o.maxSliceMs===undefined?3:o.maxSliceMs,'maxSliceMs');
    const clock=o.clock||(()=>performance.now());
    const entries=new Map();
    let closed=false,running=false,sequence=0,lastClock=-Infinity;
    function time(){const t=clock();if(!Number.isFinite(t)||t<lastClock)throw Error('nonmonotonic clock');lastClock=t;return t;}
    function enqueue(key,priority,step){
      if(closed)return false;
      if(typeof key!=='string'||!key.length||key.length>96||typeof step!=='function')throw new TypeError('task');
      integer(priority,-100,100,'priority');
      if(entries.has(key)||entries.size>=maxQueued)return false;
      entries.set(key,{key,priority,step,age:0,sequence:sequence++});
      return true;
    }
    function runSlice(budgetMs){
      if(closed)return null;
      if(running)throw Error('reentrant slice');
      const budget=budgetMs===undefined?maxSliceMs:budgetMs;
      if(!Number.isFinite(budget)||budget<0)throw new RangeError('budgetMs');
      running=true;
      try{
        const start=time(),deadline=start+Math.min(budget,maxSliceMs);
        let steps=0,completed=0,errors=0,overruns=0,maxStepMs=0;
        while(!closed&&entries.size&&steps<maxSteps&&time()<deadline){
          let selected=null;
          for(const e of entries.values()){
            if(!selected||e.priority+e.age>selected.priority+selected.age||
              (e.priority+e.age===selected.priority+selected.age&&e.sequence<selected.sequence))selected=e;
          }
          for(const e of entries.values())if(e!==selected)e.age=Math.min(1000000,e.age+1);
          selected.age=0;selected.sequence=sequence++;
          const before=time();steps++;
          try{
            const done=selected.step(deadline);
            if(done!==true&&done!==false)throw Error('step must return boolean');
            if(done){completed++;if(entries.get(selected.key)===selected)entries.delete(selected.key);}
          }catch(e){
            errors++;if(entries.get(selected.key)===selected)entries.delete(selected.key);
            if(typeof o.onError==='function'){try{o.onError(selected.key,e);}catch(_){}}
          }
          const after=time();
          maxStepMs=Math.max(maxStepMs,after-before);if(after>deadline)overruns++;
        }
        return {steps,completed,errors,overruns,maxStepMs,elapsedMs:time()-start,pending:entries.size};
      }finally{running=false;}
    }
    return Object.freeze({enqueue,runSlice,cancel:key=>entries.delete(key),size:()=>entries.size,
      clear:()=>entries.clear(),dispose(){closed=true;entries.clear();}});
  }
  function createProfiler(options){
    const o=options||{},capacity=integer(o.capacity===undefined?120:o.capacity,1,2048,'capacity');
    const keys=['frameMs','stepMs','renderMs','queueMs','pending','overruns','droppedMs'];
    const rings=Object.create(null);for(const key of keys)rings[key]={values:new Float64Array(capacity),count:0,next:0};
    let enabled=!!o.enabled;
    function record(key,value){
      if(!enabled)return false;
      const r=rings[key];if(!r||!Number.isFinite(value)||value<0)return false;
      r.values[r.next]=value;r.next=(r.next+1)%capacity;r.count=Math.min(capacity,r.count+1);return true;
    }
    function snapshot(){
      const out={};
      for(const key of keys){
        const r=rings[key],a=Array.from(r.values.subarray(0,r.count)).sort((x,y)=>x-y);
        const at=q=>a.length?a[Math.ceil(q*a.length)-1]:null;
        out[key]={count:a.length,p50:at(.5),p95:at(.95),max:a.length?a[a.length-1]:null};
      }return out;
    }
    function reset(){for(const key of keys){rings[key].count=0;rings[key].next=0;}}
    return Object.freeze({record,snapshot,reset,setEnabled(v){enabled=!!v;},isEnabled:()=>enabled});
  }
  const api=Object.freeze({createFixedStep,createTaskQueue,createProfiler});
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.BlackmiRuntimeKernel=api;
})(typeof globalThis==='object'?globalThis:this);
