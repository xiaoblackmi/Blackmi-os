(function(){
  'use strict';
  const R=BlackmiRuntimeCore;
  const colors=['#8be4bd','#9dbbff','#ffce88','#d5a7f7'];
  BlackmiApps.register({id:'runtime-lab',name:'Runtime Lab',mount:function(ctx){
    const root=ctx.root;
    root.innerHTML='<div class="grid"><section><canvas id="scene" aria-label="动态对象"></canvas>'+
      '<div class="row controls"><label>对象 <select id="objects"><option>100</option><option>500</option><option>1000</option><option>2000</option></select></label>'+
      '<label>TPS <select id="tps"><option>20</option><option selected>30</option><option>60</option></select></label>'+
      '<label>切片 <select id="budget"><option value="0">关闭</option><option value="2" selected>2 ms</option><option value="3">3 ms</option><option value="4">4 ms</option></select></label></div>'+
      '<div class="row controls"><button id="start" class="primary">开始</button><button id="pause">暂停</button>'+
      '<button id="resume">恢复</button><button id="stop">停止</button></div></section>'+
      '<section><dl><dt>滚动 FPS / 全程逻辑 TPS</dt><dd id="rates">—</dd><dt>帧时滚动 P50 / P95</dt><dd id="frame">—</dd>'+
      '<dt>全程帧时最大 / 样本 / 慢帧</dt><dd id="frame-run">—</dd>'+
      '<dt>逻辑 / 绘制 CPU 滚动 P95</dt><dd id="cpu">—</dd><dt>队列 当前 / 峰值 / 累计超预算</dt><dd id="queue">—</dd>'+
      '<dt>追帧 丢弃 / 峰值</dt><dd id="backlog">—</dd><dt>长任务 浏览器 / 切片任务</dt><dd id="long">—</dd></dl>'+
      '<div class="row"><button id="report">生成报告</button></div><small>CPU 数值记录 JS 执行时间。合成负载数据仅用于比较实验档位。</small></section></div>'+
      '<section id="report-box" hidden><div><textarea id="json" aria-label="JSON 诊断报告" readonly></textarea><div class="row">'+
      '<button id="select-report">选中 JSON</button><button id="download">下载 JSON</button><button id="hide-report">收起</button></div>'+
      '<small id="qr-size"></small></div><canvas id="qr" aria-label="拍照反馈二维码"></canvas></section>';
    const q=id=>root.querySelector('#'+id),status=document.getElementById('status'),scene=q('scene'),g=scene.getContext('2d');
    const clock=()=>performance.now();
    let fixed,queue,prof,observer,offFrame,positions,previous,speed;
    let mode='idle',run,lastReport=null,url=null,lastFrame=null,lastPanel=0,origin=0,tails;
    let rendered=0,elapsed=0,queuedLong=0,browserLong=null,browserMax=null,hash=0,job=0,w=0,h=0;
    const lastWork={startedAtMs:0,logicMs:0,renderMs:0,sliceMs:0,maxStepMs:0};
    function fmt(n){return n===null||!Number.isFinite(n)?'—':n.toFixed(1);}
    function retainTail(list,event){
      list.push(event);list.sort((a,b)=>b.durationMs-a.durationMs);
      if(list.length>8)list.pop();
    }
    function snapshot(){
      if(!run)return lastReport;
      return {type:'blackmi-runtime-p0a',schema:2,scope:'synthetic',objects:run.objects,tps:run.tps,budgetMs:run.budget,
        viewport:[innerWidth,innerHeight],canvas:[scene.width,scene.height],dpr:devicePixelRatio,
        durationMs:Math.round(elapsed),rendered:rendered,profiler:prof.stats(),metrics:prof.summary(),runMetrics:prof.runSummary(),fixed:fixed.stats(),
        queue:queue.stats(),longTasks:{browser:browserLong,browserMaxMs:browserMax,cooperative:queuedLong},tails:tails,workChecksum:hash};
    }
    function paintPanel(){
      const s=snapshot();
      q('start').disabled=!!run;q('pause').disabled=mode!=='running';q('resume').disabled=mode!=='paused';
      q('stop').disabled=!run;q('report').disabled=!s;
      ['objects','tps','budget'].forEach(id=>{q(id).disabled=!!run;});
      status.textContent={idle:'就绪',running:'运行中',paused:'已暂停',stopped:'已停止'}[mode];
      if(!s)return;
      const m=s.metrics,ms=' ms';
      q('rates').textContent=fmt(s.profiler.fps)+' / '+fmt(s.fixed.ticks*1000/(s.durationMs||Infinity));
      q('frame').textContent=[m.frame.p50,m.frame.p95].map(fmt).join(' / ')+ms;
      q('frame-run').textContent=fmt(s.runMetrics.frame.max)+ms+' / '+s.runMetrics.frame.count+' / '+s.profiler.slowFrames;
      q('cpu').textContent=fmt(m.step.p95)+' / '+fmt(m.render.p95)+ms;
      q('queue').textContent=[s.queue.pending,s.queue.peakPending,s.profiler.overruns].join(' / ');
      q('backlog').textContent=fmt(s.fixed.droppedMs)+' / '+fmt(s.fixed.peakBacklogMs)+ms;
      q('long').textContent=(s.longTasks.browser===null?'不可用':s.longTasks.browser)+' / '+s.longTasks.cooperative;
    }
    const panel=ctx.onRender(paintPanel);
    function fit(){
      if(!run)return;
      const box=scene.getBoundingClientRect(),dpr=Math.min(2,devicePixelRatio||1);
      w=box.width;h=box.height;
      scene.width=Math.max(1,Math.round(w*dpr));scene.height=Math.max(1,Math.round(h*dpr));g.setTransform(dpr,0,0,dpr,0,0);
    }
    function step(dt){
      for(let i=0;i<positions.length;i++){previous[i]=positions[i];positions[i]+=speed[i]*dt;}
    }
    function draw(alpha){
      g.clearRect(0,0,w,h);
      for(let color=0;color<4;color++){
        g.fillStyle=colors[color];
        for(let i=color;i<run.objects;i+=4){
          let x=i*2,y=x+1;
          g.fillRect((previous[x]+(positions[x]-previous[x])*alpha)%1*(w-3),
            (previous[y]+(positions[y]-previous[y])*alpha)%1*(h-3),3,3);
        }
      }
    }
    function makeJob(){
      let blocks=72, value=job+9;
      return function(){
        for(let i=0;i<4096;i++){value=Math.imul(value^i,1664525)+1013904223|0;value^=value>>>11;}
        if(--blocks)return false;
        hash^=value;
        return true;
      };
    }
    function frame(now){
      const started=clock(),dt=lastFrame===null?0:Math.max(0,now-lastFrame);
      if(dt>=50)retainTail(tails.frame,{startMs:lastFrame,durationMs:dt,previousWork:Object.assign({},lastWork)});
      lastFrame=now;elapsed+=dt;
      if(dt>0)prof.sample('frame',dt);
      const f=fixed.advance(now,dt);
      const beforeDraw=clock();
      lastWork.startedAtMs=started;lastWork.logicMs=beforeDraw-started;
      draw(f.alpha);
      lastWork.renderMs=clock()-beforeDraw;rendered++;
      prof.sample('step',lastWork.logicMs);
      prof.sample('render',lastWork.renderMs);
      if(run.budget){
        if(queue.pending()<12)queue.enqueue('work-'+job,job++%5-2,makeJob(),queue.generation());
        const beforeSlice=clock();
        const work=queue.runSlice(run.budget);
        lastWork.sliceMs=work.elapsedMs;lastWork.maxStepMs=work.maxTaskMs;
        if(work.longTasks)retainTail(tails.task,{startMs:beforeSlice,durationMs:work.maxTaskMs,sliceMs:work.elapsedMs});
        prof.sample('queue',work.elapsedMs);
        if(work.steps)prof.sample('task',work.maxTaskMs);
        prof.sample('pending',work.pending);queuedLong+=work.longTasks;
        prof.recordOverruns(work.overruns);
      }
      if(now-lastPanel>=500){lastPanel=now;panel.invalidate();}
    }
    function recordLong(entries){
      entries.forEach(e=>{
        if(e.startTime>=origin){
          browserLong++;browserMax=Math.max(browserMax,e.duration);
          retainTail(tails.browser,{startMs:e.startTime,durationMs:e.duration});
        }
      });
    }
    function startObserver(){
      if(observer||!window.PerformanceObserver||!PerformanceObserver.supportedEntryTypes||
          PerformanceObserver.supportedEntryTypes.indexOf('longtask')<0)return;
      origin=clock();
      try{
        const current=new PerformanceObserver(list=>{if(observer===current)recordLong(list.getEntries());});
        current.observe({entryTypes:['longtask']});observer=current;
        if(browserLong===null)browserLong=browserMax=0;
      }catch(ignore){}
    }
    function attach(){
      if(mode==='running'&&ctx.isActive()&&!offFrame){
        lastFrame=null;fixed.resume();startObserver();offFrame=ctx.onFrame(frame);
      }
    }
    function detach(){
      if(offFrame){offFrame();offFrame=null;}
      if(observer){recordLong(observer.takeRecords());observer.disconnect();observer=null;}
      lastFrame=null;
      if(fixed){fixed.pause();previous.set(positions);}
    }
    function start(){
      if(run||!g)return;
      run={objects:+q('objects').value,tps:+q('tps').value,budget:+q('budget').value};
      previous=new Float64Array(run.objects*2);positions=new Float64Array(previous.length);speed=new Float64Array(previous.length);
      for(let i=0;i<positions.length;i++){
        positions[i]=((Math.imul(i+1,2654435761)>>>0)%10000)/10000;
        speed[i]=(1+i%7)/24000;
      }
      previous.set(positions);
      fixed=R.createFixedStep({stepMs:1000/run.tps,maxSteps:5,onStep:step});
      queue=R.createTaskQueue({maxQueued:12,maxSliceMs:4,maxOps:64});
      prof=R.createProfiler({enabled:true,capacity:300});
      rendered=elapsed=lastPanel=queuedLong=hash=job=0;
      browserLong=browserMax=null;
      tails={frame:[],task:[],browser:[]};lastWork.sliceMs=lastWork.maxStepMs=0;
      mode='running';fit();paintPanel();attach();
    }
    function stop(){
      if(!run)return;
      // Snapshot before disposal so the report preserves the run's last live counters.
      if(observer)recordLong(observer.takeRecords());
      lastReport=snapshot();
      detach();
      fixed.dispose();queue.dispose();prof.dispose();
      fixed=queue=prof=run=positions=previous=speed=null;
      scene.width=scene.height=1;mode='stopped';
      if(ctx.isActive())paintPanel();
    }
    function revoke(){if(url){URL.revokeObjectURL(url);url=null;}}
    function hideReport(){q('report-box').hidden=true;q('json').value='';q('qr').width=q('qr').height=1;revoke();}
    function exportReport(){
      const s=snapshot();if(!s)return;
      q('json').value=JSON.stringify(s,null,2);
      const m=s.metrics,f=s.runMetrics.frame;
      function compact(n,scale){return n===null?-1:Math.min(999999,Math.round(n*scale));}
      const data=[s.objects,s.tps,s.budgetMs,compact(s.durationMs,.001),compact(s.profiler.fps,10),
        compact(m.frame.p50,10),compact(m.frame.p95,10),compact(f.max,10),compact(f.count,1),compact(s.profiler.slowFrames,1),
        compact(m.step.p95,10),compact(m.render.p95,10),s.queue.peakPending,compact(s.profiler.overruns,1),compact(s.fixed.droppedMs,1),
        compact(s.longTasks.browser,1),compact(s.longTasks.cooperative,1),s.viewport[0],s.viewport[1]];
      const text='BMRT2:'+data.join(','),Q=PadQRModules('./index'),qr=new Q(10,0);
      qr.addData(text);qr.make();
      const canvas=q('qr'),ctx2d=canvas.getContext('2d'),unit=4,n=qr.getModuleCount();
      canvas.width=canvas.height=(n+8)*unit;
      ctx2d.fillStyle='#fff';ctx2d.fillRect(0,0,canvas.width,canvas.height);ctx2d.fillStyle='#000';
      for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(qr.isDark(y,x))ctx2d.fillRect((x+4)*unit,(y+4)*unit,unit,unit);
      D.getElementById('status').textContent='报告已生成';
      q('qr-size').textContent='二维码 '+text.length+' B · BMRT2';
      q('report-box').hidden=false;
    }
    ctx.listen(q('start'),'click',start);
    ctx.listen(q('pause'),'click',()=>{if(run&&mode==='running'){mode='paused';detach();paintPanel();}});
    ctx.listen(q('resume'),'click',()=>{if(run&&mode==='paused'){mode='running';attach();paintPanel();}});
    ctx.listen(q('stop'),'click',stop);
    ctx.listen(q('report'),'click',exportReport);
    ctx.listen(q('hide-report'),'click',hideReport);
    ctx.listen(q('select-report'),'click',()=>{q('json').focus();q('json').select();});
    ctx.listen(q('download'),'click',()=>{
      if(!q('json').value)return;revoke();
      url=URL.createObjectURL(new Blob([q('json').value],{type:'application/json'}));
      const a=D.createElement('a');a.href=url;a.download='blackmi-runtime-p0a.json';a.click();
    });
    ctx.listen(window,'resize',()=>{fit();if(mode==='paused'&&run)draw(0);});
    ctx.cleanup(()=>{stop();hideReport();scene.width=scene.height=1;});
    paintPanel();
    return {activate:attach,deactivate:detach};
  }});
  D.addEventListener('visibilitychange',reconcileApps);
  D.getElementById('app-toggle').onclick=()=>wins[appId]?closeApp(appId):openApp(appId);
  window.addEventListener('pagehide',()=>closeApp(appId));
  openApp(appId);
})();
