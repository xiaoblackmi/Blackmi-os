'use strict';
(function(root,D,P,AI){
  const {MAPS,ROLES,LEVELS,WORLD}=D;
  const TURN_MS=15000, SELECT_MS=30000, MATCH_MS=8*60*1000, IDLE_LIMIT=3, WALK=120, READY_SKILLS=2;
  const distinctId=(v,i,a)=>typeof v==='string'&&v.length&&a.indexOf(v)===i;
  const integer=(v,min,max)=>Number.isInteger(v)&&v>=min&&v<=max;
  const number=(v,min,max)=>Number.isFinite(v)&&v>=min&&v<=max;
  function check(ok,message){if(!ok)throw Error(message);}
  function makeRandom(seed){
    let n=seed>>>0;
    return ()=>{n=(Math.imul(n,1664525)+1013904223)>>>0;return n/4294967296;};
  }
  function seedFromHost(){
    return root.crypto.getRandomValues(new Uint32Array(1))[0];
  }
  function newStats(){return {shots:0,hits:0,maxDamage:0,combo:0,bestCombo:0};}
  function recordShot(stats,events){
    stats.shots++;
    const damage=events.reduce((total,e)=>total+(e.damage||0),0);
    if(damage){
      stats.hits++;stats.combo++;
      stats.maxDamage=Math.max(stats.maxDamage,damage);
      stats.bestCombo=Math.max(stats.bestCombo,stats.combo);
    }else stats.combo=0;
  }
  function createMatch({players,finish},{clock=Date.now,mode='lan',level=0,seed,mapIndex}={}){
    check(Array.isArray(players)&&players.length===2&&players.every(distinctId),'需要两名玩家');
    check(['lan','local','challenge'].includes(mode)&&integer(level,0,LEVELS.length-1),'模式无效');
    check(typeof finish==='function'&&typeof clock==='function','缺少会话时钟');
    const random=makeRandom(seed===undefined?seedFromHost():seed);
    const map=integer(mapIndex,0,MAPS.length-1)?mapIndex:Math.floor(random()*MAPS.length);
    const roles=[0,mode==='challenge'?Math.floor(random()*ROLES.length):1],ready=[false,mode==='challenge'];
    const nonces=[0,0],hp=[100,100],skills=[0,0];
    let ground=MAPS[map].ground.map(p=>p.slice()),bodies=[],groundVersion=0;
    let phase='select',round=0,turn=0,deadline=clock()+SELECT_MS,wind=0,moves=WALK,winner=-1;
    let flight=null,recent=null,result=null,aiAt=0,timeout=false,lastEvent=null;
    let matchDeadline=0,endReason=null;
    const idle=[0,0],stats=[newStats(),newStats()];
    const heights=()=>ground.map(p=>Math.round(p[1]*10)/10);
    const positions=()=>bodies.map(b=>[Math.round(b.x*10)/10,Math.round(b.footY*10)/10]);
    function end(seat,reason){
      winner=seat;endReason=reason;phase='end';deadline=0;
      finish(seat<0?null:players[seat]);
    }
    function endOnTime(){
      end(hp[0]===hp[1]?-1:hp[0]>hp[1]?0:1,'time');
    }
    function startTurn(now){
      phase='aim';round++;deadline=Math.min(now+TURN_MS,matchDeadline);moves=WALK;
      aiAt=mode==='challenge'&&turn===1?now+1250:0;
      const w=random()*2-1;
      wind=Math.abs(w)<.1?(random()<.5?-.1:.1):w;
      if(ROLES[roles[turn]].pk==='extraSkill'&&round%3===0)skills[turn]=Math.min(5,skills[turn]+1);
    }
    function startGame(now){
      bodies=[640,2960].map(x=>({x,footY:P.groundY(ground,x),offY:0,hvx:0,hvy:0,hitT:0,tilt:0}));
      roles.forEach((r,i)=>{skills[i]=ROLES[r].skill?READY_SKILLS:0;});
      ready.fill(true);matchDeadline=now+MATCH_MS;startTurn(now);
    }
    function move(delta){
      const a=bodies[turn],x=P.clamp(a.x+delta,140,WORLD-140);
      const cost=Math.abs(x-a.x);
      if(cost<.5)return false;
      a.x=x;a.footY=P.groundY(ground,x);moves=Math.max(0,moves-cost);
      return true;
    }
    function shoot(shot,now,automatic){
      const next=P.simulate({ground,bodies,hp,roles,round,turn,wind,shot});
      if(shot.skill)skills[turn]--;
      result=next;timeout=automatic;phase='flight';
      const head=next.replay.events.find(e=>e.kind==='head');
      const slowAt=head?head.step:null;
      deadline=now+Math.ceil(next.replay.ticks*1000/120)+(head?180:0);
      flight={...next.replay,round,started:now,slowAt,automatic,
        before:{hp:hp.slice(),ground:heights(),bodies:positions(),wind}};
    }
    function commitShot(now){
      ground=result.ground;bodies=result.bodies;groundVersion+=result.groundVersion;
      hp[0]=result.hp[0];hp[1]=result.hp[1];winner=result.winner;
      const events=flight.events;
      const previous=events[events.length-1];
      const miss=previous&&(previous.kind==='miss'||previous.kind==='blast');
      lastEvent=previous?{kind:previous.kind,offset:miss?Math.round((previous.x-bodies[1-turn].x)/8):null}:null;
      recordShot(stats[turn],events);
      recent=flight;result=flight=null;
      if(winner>=0){end(winner,'ko');return;}
      if(now>=matchDeadline){endOnTime();return;}
      turn=1-turn;startTurn(now);
    }
    function tick(now=clock()){
      if(phase==='select'&&now>=deadline){startGame(now);return true;}
      if(phase==='flight'&&now>=deadline){commitShot(now);return true;}
      if(phase==='aim'){
        if(now>=matchDeadline){endOnTime();return true;}
        if(aiAt&&now>=aiAt){
          move((random()*2-1)*90);
          const skill=!!ROLES[roles[1]].skill&&skills[1]>0&&(level>=3&&hp[0]<=40||level>=1&&random()<.45);
          shoot(AI.solve({bodies,ground,roles,wind},level,random,skill),now,false);
          return true;
        }
        if(now>=deadline){
          if(++idle[turn]>=IDLE_LIMIT){end(1-turn,'idle');return true;}
          shoot({angle:Math.PI/4,power:.22,skill:false},now,true);
          return true;
        }
      }
      return false;
    }
    function act(id,a){
      const i=players.indexOf(id),now=clock();
      check(i>=0&&!(mode==='challenge'&&i===1),'仅参赛玩家可以行动');
      check(a&&typeof a==='object'&&a.round===round&&a.nonce===nonces[i]+1,'操作已过期');
      check(deadline>now,'本阶段已超时');
      if(phase==='select'){
        check(!ready[i],'角色已确认');
        if(a.kind==='role'){
          check(integer(a.role,0,ROLES.length-1),'角色无效');roles[i]=a.role;
        }else{
          check(a.kind==='ready','请先选择角色');ready[i]=true;
          if(ready.every(Boolean))startGame(now);
        }
      }else{
        check(phase==='aim'&&turn===i,'当前不能行动');
        if(a.kind==='move'){
          check(number(a.delta,-moves,moves)&&Math.abs(a.delta)>=.5,'走位超出本回合范围');
          check(move(a.delta),'无法继续向边缘移动');
        }else{
          check(a.kind==='shoot'&&number(a.angle,-.26,1.48)&&number(a.power,0,1)&&typeof a.skill==='boolean','发射参数无效');
          check(!a.skill||ROLES[roles[i]].skill&&skills[i]>0,'技能不可用');
          shoot(a,now,false);idle[i]=0;
        }
      }
      nonces[i]++;
    }
    function publicFor(){
      const now=clock();
      return {mode,level,map,phase,round,turn,serverTime:now,deadline,matchDeadline,wind,moves,winner,timeout,endReason,
        roles:roles.slice(),ready:ready.slice(),nonces:nonces.slice(),hp:hp.slice(),skills:skills.slice(),
        ground:heights(),groundVersion,bodies:positions(),idle:idle.slice(),stats:stats.map(x=>({...x})),
        // The play phase keeps the pre-shot board, the event tape draws the ordered changes.
        flight,recent,last:lastEvent};
    }
    return Object.freeze({act,tick,publicFor});
  }
  const api=Object.freeze({createMatch,makeRandom,newStats,recordShot,TURN_MS,SELECT_MS,MATCH_MS,IDLE_LIMIT});
  if(typeof module==='object'&&module.exports)module.exports=api;else root.ArcherRules=api;
})(globalThis,typeof module==='object'&&module.exports?require('./data.js'):globalThis.ArcherData,
  typeof module==='object'&&module.exports?require('./physics.js'):globalThis.ArcherPhysics,
  typeof module==='object'&&module.exports?require('./ai.js'):globalThis.ArcherAI);
