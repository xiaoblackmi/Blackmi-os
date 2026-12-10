'use strict';
(function(root,D,P,R,Renderer){
  const {ROLES,MAPS,LEVELS}=D;
  const q=(el,id)=>el.querySelector('[data-arch="'+id+'"]');
  const set=(el,text)=>{if(el.textContent!==text)el.textContent=text;};
  const button=(id,label,cls='')=>'<button type="button" data-arch="'+id+'" class="'+cls+'">'+label+'</button>';
  const options=(arr,fn)=>arr.map((v,i)=>'<option value="'+i+'">'+fn(v)+'</option>').join('');
  const partName={head:'爆头',body:'命中身体',leg:'命中腿部',blast:'爆炸',miss:'未命中',limit:'弹道到期'};
  function sample(track,t){
    let lo=0,hi=track.length-1;
    while(hi-lo>1){const mid=(lo+hi)>>1;if(track[mid][0]<t)lo=mid;else hi=mid;}
    const a=track[lo],b=track[hi],f=a===b?0:P.clamp((t-a[0])/(b[0]-a[0]),0,1);
    return {x:a[1]+(b[1]-a[1])*f,y:a[2]+(b[2]-a[2])*f,
      offY:(a[3]||0)+((b[3]||0)-(a[3]||0))*f,tilt:(a[4]||0)+((b[4]||0)-(a[4]||0))*f,
      vx:b[1]-a[1],vy:b[2]-a[2]};
  }
  function createAudio(){
    let audio=null,live=new Set();
    function unlock(){
      try{
        const Audio=root.AudioContext||root.webkitAudioContext;
        if(!audio&&Audio)audio=new Audio();
        if(audio&&audio.state==='suspended')audio.resume().catch(()=>{});
      }catch(ignore){}
    }
    function play(freq,duration,type){
      if(!audio||audio.state!=='running'||live.size>=8)return;
      try{
        const tone=audio.createOscillator(),gain=audio.createGain(),now=audio.currentTime;
        live.add(tone);tone.type=type;tone.frequency.value=freq;gain.gain.value=.04;
        gain.gain.exponentialRampToValueAtTime(.0001,now+duration);
        tone.connect(gain);gain.connect(audio.destination);
        tone.onended=()=>{live.delete(tone);tone.disconnect();gain.disconnect();};
        tone.start(now);tone.stop(now+duration);
      }catch(ignore){}
    }
    function pause(){for(const tone of live)try{tone.stop();}catch(ignore){}}
    function dispose(){pause();if(audio)audio.close().catch(()=>{});audio=null;}
    return {unlock,play,pause,dispose};
  }
  function mountBoard(ctx,container,actions){
    container.innerHTML='<div class="archers"><div class="arch-top">'+
      '<div class="arch-health"><b data-arch="left"></b><progress max="100" value="100" aria-label="左侧体力"></progress></div>'+
      '<div class="arch-status"><b data-arch="stage"></b><span data-arch="hint" aria-live="polite"></span></div>'+
      '<div class="arch-health arch-right"><b data-arch="right"></b><progress max="100" value="100" aria-label="右侧体力"></progress></div>'+
      '</div><div class="arch-stage"><canvas width="1" height="1" aria-label="弓箭手战场，反向拖动瞄准"></canvas>'+
      '<div class="arch-pick" data-arch="choose" hidden><b data-arch="choose-title"></b><span data-arch="choose-help"></span>'+
      '<div class="arch-roles">'+ROLES.map((r,i)=>'<button type="button" class="arch-role" data-role="'+i+'"><i style="background:'+r.color+
      '"></i><strong>'+r.name+'</strong><small>'+r.passive+'</small></button>').join('')+'</div>'+
      '<div class="arch-actions">'+button('ready','确认角色','arch-primary')+'</div></div>'+
      '<div class="arch-result" data-arch="result" hidden><b data-arch="result-title"></b>'+
      '<div class="arch-actions">'+button('again','再开一局','arch-primary')+button('next','下一关','arch-primary')+
      button('return','退出对局')+'</div></div></div>'+
      '<div class="arch-bar" data-arch="bar" hidden>'+button('back','← 移动')+button('forward','移动 →')+
      button('skill','技能')+'<label>角度 <input aria-label="发射角度" data-arch="angle" type="number" min="-14" max="84" value="46"></label>'+
      '<label>力度 <input aria-label="发射力度" data-arch="power" type="number" min="0" max="100" value="80"></label>'+
      button('fire','发射','arch-primary')+button('quality','帧率 60')+button('quit','退出')+'</div></div>';
    const ui=id=>q(container,id),cv=container.querySelector('canvas'),stage=cv.parentElement;
    const health=container.querySelectorAll('progress'),roleButtons=container.querySelectorAll('[data-role]');
    const renderer=Renderer.create(cv),audio=createAudio();
    let s=null,received=0,serverAt=0,flightStart=null,eventIndex=0,displayHp=[100,100],lastMatch='',lastPhase='';
    let aim=null,drag=null,normal=true,nextPanel=0,drawDt=0,flash='',fast=null,needsFit=true;
    function status(){return actions.status(s);}
    function allowed(){return !!s&&status().canAct;}
    function selecting(){
      const st=status(),i=st.seat;
      return !!s&&s.data.phase==='select'&&st.canAct&&i>=0&&!s.data.ready[i];
    }
    function aiming(){
      const st=status();
      return !!s&&s.data.phase==='aim'&&st.canAct&&st.seat===s.data.turn;
    }
    function send(kind,extra){
      if(!s||!(kind==='ready'||kind==='role'?selecting():aiming()))return false;
      const i=status().seat,d=s.data;
      const ok=actions.submit(s,{kind,round:d.round,nonce:d.nonces[i]+1,...extra},i);
      if(!ok)flash='操作未提交，请等候状态更新';
      return ok;
    }
    function cancel(){
      const old=drag;drag=null;aim=null;
      if(old&&cv.hasPointerCapture(old.id))try{cv.releasePointerCapture(old.id);}catch(ignore){}
      renderer.invalidate();
    }
    function stopVisuals(){cancel();audio.pause();needsFit=true;drawDt=0;}
    function reset(){
      s=null;lastMatch='';lastPhase='';flightStart=null;fast=null;flash='';
      stopVisuals();renderer.dispose();
    }
    function render(v,reanchor=false){
      const old=s,newMatch=v.id!==lastMatch,d=v.data;
      const now=performance.now();
      if(newMatch||reanchor||!old||old.data.phase!==d.phase||old.data.round!==d.round){
        serverAt=d.serverTime;received=now;
      }else if(d.serverTime>serverAt+now-received){serverAt=d.serverTime;received=now;}
      s=v;lastMatch=v.id;
      if(newMatch){stopVisuals();renderer.dispose();flash='';fast=null;}
      if(newMatch||lastPhase!==d.phase||old&&old.data.round!==d.round){
        cancel();fast=null;flash='';
        if(d.phase==='end'&&old&&old.data.phase!=='end')audio.play(988,.25,'triangle');
        if(d.phase==='flight'&&(!old||old.data.phase!=='flight')&&d.serverTime-d.flight.started<250)
          audio.play(d.flight.skill?900:560,.12,d.flight.skill?'triangle':'square');
      }
      lastPhase=d.phase;
      if(d.flight&&d.flight.started!==flightStart){
        flightStart=d.flight.started;eventIndex=0;displayHp=d.hp.slice();renderer.terrain(d.map,d.ground);
        if(!old||newMatch)renderer.resetCamera(d.bodies[d.flight.owner][0]);
      }else if(!d.flight){
        displayHp=d.hp.slice();
        if(newMatch||!old||old.data.flight||old.data.groundVersion!==d.groundVersion)renderer.terrain(d.map,d.ground);
        if(newMatch)renderer.resetCamera(640);
      }
      if(v.phase==='aborted'){cancel();audio.pause();}
      needsFit=true;renderer.invalidate();panel(now);
    }
    function lastResult(event){
      if(!event)return '';
      if(event.offset===null)return partName[event.kind]||'';
      return event.offset===0?'落在脚下':(event.offset<0?'落点偏左 ':'落点偏右 ')+Math.abs(event.offset)+' 米';
    }
    function panel(now){
      if(!s)return;
      const d=s.data,st=status(),ended=s.phase==='end'||s.phase==='aborted'||d.phase==='end';
      const choosing=!ended&&d.phase==='select',control=!ended&&!choosing;
      const seconds=Math.max(0,Math.ceil((d.deadline-serverAt-Math.max(0,now-received))/1000));
      const side=st.seat,role=ROLES[d.roles[d.turn]];
      ui('choose').hidden=!choosing;
      ui('result').hidden=!ended;
      ui('bar').hidden=!control;
      set(ui('left'),actions.playerName(s,0)+' · '+ROLES[d.roles[0]].name);
      set(ui('right'),actions.playerName(s,1)+' · '+ROLES[d.roles[1]].name);
      health[0].value=displayHp[0];health[1].value=displayHp[1];
      set(ui('stage'),MAPS[d.map].name+' · '+(choosing?'选角':ended?'已结束':'第 '+d.round+' 回合')+
        (choosing||d.phase==='aim'&&!ended?' · '+seconds+'s':'')+' · 风 '+(d.wind>=0?'→':'←')+Math.round(Math.abs(d.wind)*100));
      set(ui('hint'),drag&&aim?Math.round(aim.angle*180/Math.PI)+'° · '+Math.round(aim.power*100)+'%':flash||(choosing?(side<0?'正在观战':'双方确认后开战'):
        d.phase==='flight'?(d.timeout?'超时自动发射':'弹道播放中'):
        d.phase==='aim'?(aiming()?[lastResult(d.last),'反向拖动 · 走位 '+Math.round(d.moves)].filter(Boolean).join(' · '):
          actions.playerName(s,d.turn)+' 瞄准中'):lastResult(d.last)));
      if(choosing){
        const can=selecting();
        set(ui('choose-title'),side<0?'观战 · 双方选择角色':can?actions.playerName(s,side)+' 选择角色':'已确认 · 等待另一方');
        const pick=ROLES[d.roles[Math.max(side,0)]];
        set(ui('choose-help'),pick.weapon.name+' · '+(pick.skill?pick.skill.name:'无主动技能')+' · '+pick.passive);
        roleButtons.forEach((el,i)=>{el.disabled=!can;el.setAttribute('aria-pressed',String(d.roles[side]===i));});
        ui('ready').disabled=!can;
      }
      if(control){
        const can=aiming();
        const step=Math.min(24,d.moves);
        ui('back').disabled=!can||step<.5||d.bodies[d.turn][0]<=140;
        ui('forward').disabled=!can||step<.5||d.bodies[d.turn][0]>=D.WORLD-140;
        ui('fire').disabled=ui('angle').disabled=ui('power').disabled=!can;
        const skill=ui('skill');
        skill.hidden=!role.skill;skill.disabled=!can||!d.skills[d.turn];
        skill.setAttribute('aria-pressed',String(fast===d.round));
        set(skill,role.skill?role.skill.name+' '+d.skills[d.turn]:'');
      }
      if(ended){
        set(ui('result-title'),s.phase==='aborted'?'对局已中止':actions.playerName(s,d.winner)+' 获胜');
        ui('again').hidden=!actions.canRestart();
        ui('next').hidden=!(d.mode==='challenge'&&d.winner===0&&d.level<LEVELS.length-1);
        if(d.mode==='challenge'&&d.winner===0&&d.level===LEVELS.length-1)set(ui('result-title'),'五关挑战完成');
      }
    }
    function visualScene(now){
      const d=s.data,aborted=s.phase==='aborted';
      const bodies=(d.bodies.length?d.bodies:[[640,538],[2960,588]]).map(([x,y],i)=>({x,footY:y,offY:0,tilt:0,roleIdx:d.roles[i]}));
      const t=d.flight,projectiles=[];
      if(!t||aborted)return {players:bodies,projectiles,turn:d.turn,winner:d.winner,wind:d.wind};
      const age=Math.max(0,serverAt-t.started+now-received);
      let logical=age;
      if(t.slowAt!==null){
        const at=t.slowAt*1000/120;
        logical-=P.clamp(age-at,0,250)*.72;
      }
      const frame=P.clamp(logical*.12,0,t.ticks);
      while(eventIndex<t.events.length&&t.events[eventIndex].step<=frame){
        const e=t.events[eventIndex++];
        if(e.patch)renderer.changeTerrain(e.patch);
        if(typeof e.target==='number')displayHp[e.target]=e.hp;
        if(frame-e.step<24){renderer.effect(e,normal);
          if(e.kind==='blast')audio.play(110,.26,'sawtooth');
          else if(e.damage)audio.play(e.kind==='head'?660:300,.14,'triangle');
        }
      }
      const track=t.bodyTrack;
      if(track.length&&frame>=track[0][0]){
        const b=sample(track,frame),target=bodies[1-t.owner];
        target.x=b.x;target.footY=b.y;target.offY=b.offY;target.tilt=b.tilt;
      }
      const weapon=ROLES[d.roles[t.owner]].weapon;
      for(const path of t.tracks){
        if(frame>=path[path.length-1][0])continue;
        const p=sample(path,frame),trail=[];
        for(let i=5;i>0;i--)trail.push(sample(path,Math.max(0,frame-i*3)));
        trail.push(p);projectiles.push({...p,trail,weapon,life:frame/120,spin:frame/7.5});
      }
      return {players:bodies,projectiles,turn:t.owner,winner:-1,wind:d.wind};
    }
    function frame(now,dt){
      if(!ctx.isActive()||container.hidden)return;
      if(actions.tick)actions.tick();
      if(!s)return;
      if(needsFit){needsFit=false;renderer.resize();}
      drawDt+=dt;
      if(normal||drawDt>=29){
        const d=s.data,scene=visualScene(now);
        const total=Math.min(.1,drawDt*.001);drawDt=0;
        renderer.draw(scene,total,drag?aim:null,d.phase==='flight'&&s.phase!=='aborted');
      }
      if(now>=nextPanel){nextPanel=now+125;panel(now);}
    }
    function updateAim(e){
      const [x,y]=renderer.point(e);
      const dx=x-drag.x,dy=y-drag.y,dir=s.data.turn? -1:1;
      const rel=-dx*dir;
      aim={angle:P.clamp(Math.atan2(dy,Math.max(1,rel)),-.26,1.48),power:rel<1?0:P.clamp(Math.hypot(dx,dy)/240,0,1)};
      if(aim.power){
        ui('angle').value=Math.round(aim.angle*180/Math.PI);
        ui('power').value=Math.round(aim.power*100);
        set(ui('hint'),ui('angle').value+'° · '+ui('power').value+'%');
      }
    }
    ctx.listen(cv,'pointerdown',e=>{
      if(!aiming()||drag||e.isPrimary===false||e.button!==0)return;
      e.preventDefault();audio.unlock();
      const [x,y]=renderer.point(e);drag={id:e.pointerId,x,y};aim={angle:0,power:0};
      try{cv.setPointerCapture(e.pointerId);}catch(ignore){}
    });
    ctx.listen(cv,'pointermove',e=>{if(drag&&e.pointerId===drag.id&&aiming())updateAim(e);});
    ctx.listen(cv,'pointerup',e=>{
      if(!drag||e.pointerId!==drag.id)return;
      if(aiming()){
        updateAim(e);const shot=aim;
        if(shot.power>=.07)send('shoot',{...shot,skill:fast===s.data.round});
      }
      cancel();
    });
    for(const event of ['pointercancel','lostpointercapture'])ctx.listen(cv,event,e=>{if(drag&&e.pointerId===drag.id)cancel();});
    ctx.listen(window,'blur',cancel);
    ctx.listen(window,'resize',()=>{needsFit=true;cancel();});
    if(typeof ResizeObserver==='function'){
      const observer=new ResizeObserver(()=>{needsFit=true;if(drag)cancel();});
      observer.observe(stage);ctx.cleanup(()=>observer.disconnect());
    }
    ctx.listen(container,'click',e=>{
      const b=e.target.closest('button');if(!b||!s)return;
      audio.unlock();
      const d=s.data,id=b.dataset.arch;
      if(b.dataset.role!==undefined){send('role',{role:Number(b.dataset.role)});audio.play(700,.06,'triangle');}
      else if(id==='ready')send('ready');
      else if(id==='back'||id==='forward'){
        if(send('move',{delta:Math.min(24,d.moves)*(id==='back'?-1:1)}))audio.play(320,.05,'square');
      }else if(id==='skill'&&aiming()){fast=fast===d.round?null:d.round;panel(performance.now());}
      else if(id==='fire'&&aiming()){
        const angle=Number(ui('angle').value)*Math.PI/180,power=Number(ui('power').value)*.01;
        if(ui('angle').value!==''&&ui('power').value!==''&&angle>=-.26&&angle<=1.48&&power>=0&&power<=1)
          send('shoot',{angle,power,skill:fast===d.round});
        else{flash='请输入有效角度和力度';panel(performance.now());}
      }else if(id==='quality'){normal=!normal;set(ui('quality'),normal?'帧率 60':'帧率 30');}
      else if(id==='quit'||id==='return')actions.exit();
      else if(id==='again'&&actions.canRestart())actions.restart(false);
      else if(id==='next')actions.restart(true);
    });
    ctx.onFrame(frame);
    ctx.cleanup(()=>{reset();audio.dispose();});
    return {render,pause:stopVisuals,reset};
  }
  // The SDK uses the existing ordered DataChannel. Ignore old revisions even if
  // a delayed fixture or reactivation delivers one after we've shown a newer turn.
  function acceptView(current,next){
    return !current||current.id!==next.id||next.rev>=current.rev;
  }
  function mountOnline(ctx,play,game){
    const launch=document.createElement('button');
    launch.type='button';launch.className='gbtn';launch.textContent='本地模式';
    const head=ctx.root.querySelector('.ghead');
    head.appendChild(launch);
    ctx.listen(launch,'click',()=>root.BlackmiApps.launch('archers-local'));
    const controls=document.createElement('span');head.appendChild(controls);
    controls.innerHTML='<button type="button" class="gbtn" data-g="end" hidden>结束</button>'+
      '<button type="button" class="gbtn" data-g="again" hidden>重开</button>';
    const end=controls.firstElementChild,again=controls.lastElementChild;
    let latest=null;
    const board=mountBoard(ctx,play,{
      status:s=>{const st=game.status();return {seat:s?s.players.indexOf(st.playerId):-1,canAct:st.canAct};},
      playerName:(s,i)=>i>=0?game.playerName(s.players[i]):'',
      submit:(s,a)=>game.submit(s.id,a),
      canRestart:()=>game.status().role==='host',
      exit:()=>root.BlackmiApps.launch('game-center'),
      restart:()=>again.click()
    });
    return {
      pause:board.pause,
      reset(){board.reset();latest=null;end.hidden=again.hidden=true;},
      render(s){
        if(!acceptView(latest,s))return;
        latest=s;
        const host=game.status().role==='host';
        end.hidden=!host||s.phase!=='play';again.hidden=!host||s.phase==='play';
        board.render(s);
      }
    };
  }
  function mountOffline(ctx){
    ctx.root.innerHTML='<div class="arch-local"><div data-arch="menu" class="arch-menu"><h2>弓箭手们</h2>'+
      '<p>本机双人轮流操作，也可挑战五关人机。</p><label>挑战关卡 <select data-arch="level">'+options(LEVELS,l=>l.name+' · '+l.desc)+
      '</select></label><div class="arch-actions">'+button('challenge','人机挑战','arch-primary')+button('local','双人同屏')+
      button('online','局域网对战')+'</div></div><div data-arch="board" class="arch-local-board" hidden></div></div>';
    const menu=q(ctx.root,'menu'),boardEl=q(ctx.root,'board'),levelSelect=q(ctx.root,'level');
    const players=['left','right'];
    let match=null,mode='local',level=0,serial=0,winner=null,pauseAt=null,pausedTotal=0,lastMap=-1;
    function now(){return (pauseAt===null?Date.now():pauseAt)-pausedTotal;}
    function redraw(reanchor=false){
      const d=match.publicFor();
      board.render({id:'local-'+serial,data:d,players,phase:winner===null?'play':'end'},reanchor);
    }
    function start(nextMode,nextLevel){
      mode=nextMode;level=nextLevel;serial++;winner=null;pausedTotal=0;pauseAt=null;
      let chosen=root.crypto.getRandomValues(new Uint32Array(1))[0]%MAPS.length;
      if(chosen===lastMap)chosen=(chosen+1)%MAPS.length;
      lastMap=chosen;
      match=R.createMatch({players,finish:id=>{winner=id;}},{mode,level,clock:now,mapIndex:chosen});
      menu.hidden=true;boardEl.hidden=false;redraw();
    }
    function exit(){match=null;board.reset();boardEl.hidden=true;menu.hidden=false;}
    const board=mountBoard(ctx,boardEl,{
      status:s=>{
        if(!s||!match)return {seat:-1,canAct:false};
        const d=s.data;
        const seat=mode==='challenge'?0:d.phase==='select'?d.ready.findIndex(r=>!r):d.turn;
        return {seat,canAct:ctx.isActive()&&winner===null};
      },
      playerName:(_,i)=>i===0?'玩家 1':mode==='challenge'?'电脑':'玩家 2',
      submit:(s,a,i)=>{
        if(!match||s.id!=='local-'+serial)return false;
        try{match.act(players[i],a);}catch(ignore){return false;}
        redraw();return true;
      },
      canRestart:()=>true,exit,restart:next=>start(mode,level+(next?1:0)),
      tick:()=>{if(match&&winner===null&&match.tick(now()))redraw();}
    });
    ctx.listen(menu,'click',e=>{
      const b=e.target.closest('button');
      if(!b)return;
      if(b.dataset.arch==='online')root.BlackmiApps.launch('archers');
      else start(b.dataset.arch,Number(levelSelect.value));
    });
    ctx.cleanup(()=>{match=null;});
    return {
      deactivate(){if(match&&pauseAt===null)pauseAt=Date.now();board.pause();},
      activate(){if(pauseAt!==null){pausedTotal+=Date.now()-pauseAt;pauseAt=null;if(match)redraw(true);}}
    };
  }
  root.ArcherController=Object.freeze({mountOnline,mountOffline,acceptView});
})(globalThis,globalThis.ArcherData,globalThis.ArcherPhysics,globalThis.ArcherRules,globalThis.ArcherRenderer);
