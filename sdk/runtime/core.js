/* Blackmi Runtime P0-A. Trusted bundled code; no transport or RAF ownership. */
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
    var maxDelta=o.maxDeltaMs===undefined?1000:o.maxDeltaMs;
    if(!Number.isFinite(maxDelta)||maxDelta<step||maxDelta>10000)throw Error('Invalid maxDeltaMs');
    var accumulated=0,dead=false,busy=false,paused=false,discardNext=false,last=null,revision=0;
    var ticks=0,droppedTotal=0,peak=0,invalidFrames=0;
    function reset(){accumulated=0;last=null;revision++;}
    function pause(){if(!dead&&!paused){paused=true;reset();}}
    function resume(){if(!dead&&paused){paused=false;discardNext=true;reset();}}
    function dispose(){dead=true;discardNext=false;reset();}
    function stats(){
      return {ticks:ticks,droppedMs:droppedTotal,peakBacklogMs:peak,remainderMs:accumulated,
        invalidFrames:invalidFrames,paused:paused,disposed:dead};
    }
    function advance(now,dt){
      if(dead||paused)return {steps:0,droppedMs:0,alpha:0};
      if(busy)throw new Error('Reentrant advance');
      if(!Number.isFinite(now)||(last!==null&&now<last)||!Number.isFinite(dt)||dt<0){
        invalidFrames++;
        return {steps:0,droppedMs:0,alpha:accumulated/step};
      }
      last=now;
      if(discardNext){dt=0;discardNext=false;}
      // A visual clock may discard elapsed time. Authoritative game clocks stay outside it.
      var capped=Math.min(dt,maxDelta),dropped=dt-capped,steps=0,version=revision;
      accumulated+=capped;peak=Math.max(peak,accumulated);busy=true;
      var epsilon=step*1e-10;
      try{
        while(revision===version&&accumulated+epsilon>=step&&steps<max){
          accumulated=Math.max(0,accumulated-step);steps++;ticks++;o.onStep(step,ticks);
        }
      }finally{
        // Normalize even after a failing step so the next advance starts with a valid remainder.
        if(revision===version&&accumulated+epsilon>=step){
          var whole=Math.floor((accumulated+epsilon)/step)*step;
          dropped+=whole;accumulated=Math.max(0,accumulated-whole);
        }
        droppedTotal+=dropped;busy=false;
      }
      // Callbacks can dispose or pause the instance and must not recursively advance it.
      busy=true;
      try{
        if(revision===version&&dropped>0&&typeof o.onOverrun==='function')o.onOverrun(dropped);
        if(revision===version&&typeof o.onDraw==='function')o.onDraw(accumulated/step,now);
        return {steps:steps,droppedMs:dropped,alpha:revision===version?accumulated/step:0};
      }finally{busy=false;}
    }
    return Object.freeze({advance:advance,reset:reset,pause:pause,resume:resume,stats:stats,dispose:dispose});
  }
  function createTaskQueue(options){
    var o=options||{},max=boundedInt(o.maxQueued===undefined?64:o.maxQueued,1,256,'maxQueued');
    var maxOps=boundedInt(o.maxOps===undefined?32:o.maxOps,1,128,'maxOps'),read=clock(o.clock);
    var maxSlice=o.maxSliceMs===undefined?4:o.maxSliceMs;
    if(!Number.isFinite(maxSlice)||maxSlice<=0||maxSlice>16)throw new Error('Invalid maxSliceMs');
    var entries=new Map(),turn=0,seq=0,epoch=0,dead=false,running=false,peak=0,rejected=0,totalOverruns=0;
    function enqueue(key,priority,step,generation){
      if(dead)return false;
      if(typeof key!=='string'||!key.length||key.length>80||typeof step!=='function')throw new Error('Invalid task');
      boundedInt(priority,-8,8,'priority');
      if((generation!==undefined&&generation!==epoch)||entries.has(key)||entries.size>=max){rejected++;return false;}
      var serial=seq++;
      var e={key:key,priority:priority,step:step,last:turn,seq:serial};
      e.token=Object.freeze({generation:epoch,isCurrent:function(){var current=entries.get(key);return !!current&&current.seq===serial;}});
      entries.set(key,e);peak=Math.max(peak,entries.size);
      return true;
    }
    function cancel(key){return entries.delete(key);}
    function invalidate(){if(!dead){epoch++;entries.clear();}return epoch;}
    function dispose(){if(!dead){invalidate();dead=true;}}
    function stats(){return {generation:epoch,pending:entries.size,peakPending:peak,rejected:rejected,overruns:totalOverruns,disposed:dead};}
    function runSlice(budgetMs){
      if(dead)return {steps:0,errors:0,pending:0,elapsedMs:0,overruns:0,maxTaskMs:0,longTasks:0};
      if(running)throw new Error('Reentrant runSlice');
      if(budgetMs===undefined)budgetMs=maxSlice;
      if(!Number.isFinite(budgetMs)||budgetMs<0)throw new Error('Invalid slice budget');
      var start=read(),deadline=start+Math.min(budgetMs,maxSlice),steps=0,errors=0,overruns=0,maxTaskMs=0,longTasks=0;
      running=true;
      try{
        while(!dead&&entries.size&&steps<maxOps&&read()<deadline){
          var selected=null,best=-Infinity;
          entries.forEach(function(e){
            var score=e.priority+Math.floor((turn-e.last)/4);
            if(score>best||(score===best&&selected&&(e.last<selected.last||e.last===selected.last&&e.seq<selected.seq))){best=score;selected=e;}
          });
          var before=read(),result;
          if(before>=deadline)break;
          turn++;selected.last=turn;steps++;
          try{
            result=selected.step(deadline,selected.token);
            if(result&&typeof result.then==='function')Promise.resolve(result).catch(function(){});
            if(result!==true&&result!==false)throw new Error('Task must synchronously return boolean');
            if(result&&entries.get(selected.key)===selected)entries.delete(selected.key);
          }catch(e){
            errors++;
            if(entries.get(selected.key)===selected)entries.delete(selected.key);
            if(typeof o.onError==='function')try{o.onError(selected.key,e);}catch(ignore){}
          }
          var after=read(),duration=after-before;
          maxTaskMs=Math.max(maxTaskMs,duration);
          if(duration>=50)longTasks++;
          if(after>deadline||duration>maxSlice){overruns++;totalOverruns++;}
        }
      }finally{running=false;}
      return {steps:steps,errors:errors,pending:entries.size,elapsedMs:read()-start,overruns:overruns,maxTaskMs:maxTaskMs,longTasks:longTasks};
    }
    return Object.freeze({enqueue:enqueue,cancel:cancel,runSlice:runSlice,invalidate:invalidate,generation:function(){return epoch;},stats:stats,dispose:dispose,pending:function(){return entries.size;}});
  }
  function createProfiler(options){
    var o=options||{},capacity=boundedInt(o.capacity===undefined?240:o.capacity,1,1024,'capacity');
    var metrics=o.metrics||['frame','step','render','queue','pending','task'],enabled=o.enabled===true,dead=false;
    var buffers=new Map(),longTasks=0,slowFrames=0,overruns=0,read=clock(o.clock);
    if(!Array.isArray(metrics)||metrics.length<1||metrics.length>12)throw new Error('Invalid metrics');
    metrics.forEach(function(name){
      if(typeof name!=='string'||!name.length||name.length>32||buffers.has(name))throw new Error('Invalid metric');
      buffers.set(name,{values:null,index:0,count:0,sum:0,total:0,max:null});
    });
    function sample(name,value){
      if(!enabled||!Number.isFinite(value)||value<0)return false;
      var b=buffers.get(name);
      if(!b)return false;
      if(!b.values)b.values=new Float64Array(capacity);
      if(b.count===capacity)b.sum-=b.values[b.index];
      b.sum+=value;b.values[b.index]=value;b.index=(b.index+1)%capacity;b.count=Math.min(capacity,b.count+1);
      if(b.total===0||value>b.max)b.max=value;
      b.total++;
      if(name==='task'&&value>=50)longTasks++;
      if(name==='frame'&&value>=50)slowFrames++;
      return true;
    }
    function measure(name,fn){
      if(!enabled||!buffers.has(name))return fn();
      var start=read();
      try{return fn();}finally{sample(name,read()-start);}
    }
    function summary(){
      var result=Object.create(null);
      buffers.forEach(function(b,name){
        var a=b.count?Array.from(b.values.subarray(0,b.count)).sort(function(x,y){return x-y;}):[];
        function percentile(p){return a.length?a[Math.ceil(a.length*p)-1]:null;}
        result[name]={count:a.length,p50:percentile(.5),p95:percentile(.95),max:a.length?a[a.length-1]:null};
      });return result;
    }
    function runSummary(){
      var result=Object.create(null);
      buffers.forEach(function(b,name){result[name]={count:b.total,max:b.max};});
      return result;
    }
    function recordOverruns(count){
      if(!enabled||!Number.isSafeInteger(count)||count<0)return false;
      overruns+=count;return true;
    }
    function stats(){
      var frame=buffers.get('frame');
      return {enabled:enabled,fps:frame&&frame.sum>0?1000*frame.count/frame.sum:null,slowFrames:slowFrames,longTasks:longTasks,overruns:overruns};
    }
    function reset(){buffers.forEach(function(b){b.index=b.count=b.sum=b.total=0;b.max=null;});longTasks=slowFrames=overruns=0;}
    function dispose(){dead=true;enabled=false;buffers.clear();longTasks=slowFrames=overruns=0;}
    return Object.freeze({sample:sample,measure:measure,summary:summary,runSummary:runSummary,recordOverruns:recordOverruns,
      stats:stats,reset:reset,dispose:dispose,
      setEnabled:function(value){if(!dead)enabled=value===true;}});
  }

  return Object.freeze({createFixedStep:createFixedStep,createTaskQueue:createTaskQueue,createProfiler:createProfiler});
});
