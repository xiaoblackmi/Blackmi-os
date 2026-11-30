/* Blackmi Runtime P0 prototype. Trusted bundled code; no transport or RAF ownership. */
(function(root,factory){
  'use strict';
  var api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.BlackmiRuntimeCore=api;
})(typeof globalThis==='object'?globalThis:this,function(){
  'use strict';
  function boundedInt(value,min,max,name){
    if(!Number.isInteger(value)||value<min||value>max)throw new Error('Invalid '+name);
    return value;
  }
  function clock(source){
    var read=source||function(){return typeof performance==='object'?performance.now():Date.now();};
    var last=-Infinity;
    return function(){
      var t=read();
      if(!Number.isFinite(t))throw new Error('Invalid clock');
      last=Math.max(last,t);return last;
    };
  }
  function createFixedStep(options){
    var o=options||{},step=o.stepMs===undefined?20:o.stepMs,max=boundedInt(o.maxSteps===undefined?5:o.maxSteps,1,16,'maxSteps');
    if(!Number.isFinite(step)||step<1||step>1000||typeof o.onStep!=='function')throw new Error('Invalid fixed step');
    var accumulated=0,dead=false,busy=false;
    function reset(){accumulated=0;}
    function dispose(){dead=true;reset();}
    function advance(now,dt){
      if(dead)return {steps:0,droppedMs:0,alpha:0};
      if(busy)throw new Error('Reentrant advance');
      if(!Number.isFinite(dt)||dt<0)dt=0;
      // Visual or offline simulation only. Never use discarded time for authoritative multiplayer.
      var capped=Math.min(dt,1000),dropped=dt-capped,steps=0;
      accumulated+=capped;busy=true;
      try{
        while(!dead&&accumulated+1e-9>=step&&steps<max){
          accumulated=Math.max(0,accumulated-step);steps++;o.onStep(step);
        }
        if(dead)return {steps:steps,droppedMs:dropped,alpha:0};
        if(accumulated>=step){
          var whole=Math.floor(accumulated/step)*step;
          dropped+=whole;accumulated-=whole;
        }
        var alpha=accumulated/step;
        if(dropped>0&&typeof o.onOverrun==='function')o.onOverrun(dropped);
        if(!dead&&typeof o.onDraw==='function')o.onDraw(alpha,now);
        return {steps:steps,droppedMs:dropped,alpha:dead?0:alpha};
      }finally{busy=false;}
    }
    return Object.freeze({advance:advance,reset:reset,dispose:dispose});
  }
  function createTaskQueue(options){
    var o=options||{},max=boundedInt(o.maxQueued===undefined?64:o.maxQueued,1,256,'maxQueued');
    var maxOps=boundedInt(o.maxOps===undefined?32:o.maxOps,1,128,'maxOps'),read=clock(o.clock);
    var maxSlice=o.maxSliceMs===undefined?4:o.maxSliceMs;
    if(!Number.isFinite(maxSlice)||maxSlice<=0||maxSlice>16)throw new Error('Invalid maxSliceMs');
    var entries=new Map(),turn=0,seq=0,dead=false,running=false;
    function enqueue(key,priority,step){
      if(dead)return false;
      if(typeof key!=='string'||!key.length||key.length>80||typeof step!=='function')throw new Error('Invalid task');
      boundedInt(priority,-8,8,'priority');
      if(entries.has(key)||entries.size>=max)return false;
      entries.set(key,{key:key,priority:priority,step:step,last:turn,seq:seq++});
      return true;
    }
    function cancel(key){return entries.delete(key);}
    function dispose(){dead=true;entries.clear();}
    function runSlice(budgetMs){
      if(dead)return {steps:0,errors:0,pending:0,elapsedMs:0,overruns:0};
      if(running)throw new Error('Reentrant runSlice');
      if(budgetMs===undefined)budgetMs=maxSlice;
      if(!Number.isFinite(budgetMs)||budgetMs<0)throw new Error('Invalid slice budget');
      var start=read(),deadline=start+Math.min(budgetMs,maxSlice),steps=0,errors=0,overruns=0;
      running=true;
      try{
        while(!dead&&entries.size&&steps<maxOps&&read()<deadline){
          var selected=null,best=-Infinity;
          entries.forEach(function(e){
            var score=e.priority+Math.floor((turn-e.last)/4);
            if(score>best||(score===best&&selected&&(e.last<selected.last||e.last===selected.last&&e.seq<selected.seq))){best=score;selected=e;}
          });
          var before=read(),result;
          turn++;selected.last=turn;steps++;
          try{
            result=selected.step(deadline);
            if(result&&typeof result.then==='function')Promise.resolve(result).catch(function(){});
            if(result!==true&&result!==false)throw new Error('Task must synchronously return boolean');
            if(result&&entries.get(selected.key)===selected)entries.delete(selected.key);
          }catch(e){
            errors++;
            if(entries.get(selected.key)===selected)entries.delete(selected.key);
            if(typeof o.onError==='function')try{o.onError(selected.key,e);}catch(ignore){}
          }
          var after=read();
          if(after>deadline||after-before>maxSlice)overruns++;
        }
      }finally{running=false;}
      return {steps:steps,errors:errors,pending:entries.size,elapsedMs:read()-start,overruns:overruns};
    }
    return Object.freeze({enqueue:enqueue,cancel:cancel,runSlice:runSlice,dispose:dispose,pending:function(){return entries.size;}});
  }
  function createProfiler(options){
    var o=options||{},capacity=boundedInt(o.capacity===undefined?240:o.capacity,1,1024,'capacity');
    var metrics=o.metrics||['frame','step','render','queue'],enabled=o.enabled===true,dead=false,buffers=new Map();
    if(!Array.isArray(metrics)||metrics.length<1||metrics.length>12)throw new Error('Invalid metrics');
    metrics.forEach(function(name){
      if(typeof name!=='string'||!name.length||name.length>32||buffers.has(name))throw new Error('Invalid metric');
      buffers.set(name,{values:new Float64Array(capacity),index:0,count:0});
    });
    function sample(name,value){
      if(dead||!enabled||!Number.isFinite(value)||value<0||!buffers.has(name))return false;
      var b=buffers.get(name);b.values[b.index]=value;b.index=(b.index+1)%capacity;b.count=Math.min(capacity,b.count+1);return true;
    }
    function summary(){
      var result=Object.create(null);
      buffers.forEach(function(b,name){
        var a=Array.from(b.values.subarray(0,b.count)).sort(function(x,y){return x-y;});
        function percentile(p){return a.length?a[Math.ceil(a.length*p)-1]:null;}
        result[name]={count:a.length,p50:percentile(.5),p95:percentile(.95),max:a.length?a[a.length-1]:null};
      });return result;
    }
    function reset(){buffers.forEach(function(b){b.index=0;b.count=0;});}
    function dispose(){dead=true;enabled=false;buffers.clear();}
    return Object.freeze({sample:sample,summary:summary,reset:reset,dispose:dispose,setEnabled:function(value){if(!dead)enabled=value===true;}});
  }
  return Object.freeze({createFixedStep:createFixedStep,createTaskQueue:createTaskQueue,createProfiler:createProfiler});
});
