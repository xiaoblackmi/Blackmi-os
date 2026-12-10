'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {performance}=require('node:perf_hooks');
const D=require('../games/archers/data');
const P=require('../games/archers/physics');
const R=require('../games/archers/rules');
const Replay=require('../games/archers/replay');
const AI=require('../games/archers/ai');
const B=require('../games/archers/build.cjs');
const scripts=html=>[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
const plain=x=>JSON.parse(JSON.stringify(x));
const body=(x,footY)=>({x,footY,offY:0,hvx:0,hvy:0,hitT:0,tilt:0});
const blast=v=>v.replay.events.filter(e=>e.kind==='blast');
const hits=v=>v.replay.events.filter(e=>e.damage);
function flat(role=0,other=0,options={}){
  const result={ground:[[0,650],[500,650],[700,650],[900,650],[1100,650],[3600,650]],
    bodies:[body(600,650),body(900,650)],hp:[100,100],roles:[role,other],round:1,turn:0,wind:0,
    shot:{angle:0,power:1,skill:false},...options};
  return result;
}
function match(options={}){
  let clock=10000;
  const finishes=[];
  const m=R.createMatch({players:['L','R'],finish:id=>finishes.push(id)},
    {clock:()=>clock,seed:77,mapIndex:0,...options});
  function act(i,kind,fields={}){
    const d=m.publicFor();
    return m.act(['L','R'][i],{kind,round:d.round,nonce:d.nonces[i]+1,...fields});
  }
  function next(){
    clock=m.publicFor().deadline;return m.tick(clock);
  }
  return {m,finishes,act,next,view:()=>m.publicFor(),time:()=>clock,advance(ms){clock+=ms;return m.tick(clock);}};
}
test('all original maps, roles, weapons and challenges are embedded',()=>{
  assert.deepEqual(D.MAPS.map(m=>m.name),['翠谷','黄沙','雪原','熔岩','星夜']);
  assert.deepEqual(D.ROLES.map(r=>r.name),['蓝翎','赤羽','雷手','白须','金翎']);
  assert.deepEqual(D.ROLES.map(r=>r.skill&&r.skill.name),['强力箭','疾风斧','双响雷','震地锤',null]);
  assert.equal(D.LEVELS.length,5);
  for(const [i,map] of D.MAPS.entries()){
    const x=match({mapIndex:i});x.next();
    assert.equal(x.view().map,i);
    assert.equal(x.view().ground.length,map.ground.length);
    assert(map.ground.every((p,j)=>j===0||p[0]>map.ground[j-1][0]));
    assert.equal(P.groundY(map.ground,-70),map.ground[0][1]);
    assert.equal(P.groundY(map.ground,3700),map.ground[map.ground.length-1][1]);
  }
});
test('部位伤害、金翎暴击、白须减伤和蓝翎强力箭',()=>{
  for(const role of D.ROLES){
    assert.equal(P.hitPart(body(600,650),600,650-92*D.SCALE),'head');
    assert.equal(P.hitPart(body(600,650),600,650-50*D.SCALE),'body');
    assert.equal(P.hitPart(body(600,650),600,650-20*D.SCALE),'leg');
    assert.equal(P.hitPart(body(600,650),680,650-20*D.SCALE),'');
    assert.equal(P.damageValue(D.ROLES[0],role.weapon,'head',1,false),Math.round(role.weapon.dmg*1.8));
    assert.equal(P.damageValue(D.ROLES[0],role.weapon,'leg',1,false),Math.round(role.weapon.dmg*.6));
  }
  const regular=P.simulate(flat()),blue=P.simulate(flat(0,0,{shot:{angle:0,power:1,skill:true}}));
  assert.equal(hits(regular)[0].damage,26);assert.equal(hits(blue)[0].damage,42);
  assert.equal(hits(P.simulate(flat(0,3)))[0].damage,21);
  const gold=P.simulate(flat(4)),less=P.simulate(flat(4,0,{shot:{angle:0,power:.979,skill:false}}));
  assert.equal(gold.replay.critical,true);assert.equal(hits(gold)[0].damage,92);
  assert.equal(less.replay.critical,false);assert.equal(hits(less)[0].damage,46);
  assert(gold.bodies[1].x>900);assert.equal(gold.bodies[1].offY,0);
  assert(gold.replay.bodyTrack.some(p=>p[3]<0));
});
test('地形穿透、风力、双响雷顺序、爆炸扩张和震地锤局部改地形',()=>{
  const g=[[0,650],[600,650],[720,480],[780,480],[840,650],[900,650],[1000,650],[3600,650]];
  const blocked=P.simulate(flat(0,0,{ground:g})),ghost=P.simulate(flat(1,0,{ground:g}));
  assert.equal(hits(blocked).length,0);assert(hits(ghost).length>0);
  assert(hits(P.simulate(flat(1,0,{ground:g,shot:{angle:0,power:1,skill:true}})))[0].damage>hits(ghost)[0].damage);
  const down={angle:-.24,power:.37,skill:true};
  const double=P.simulate(flat(2,0,{shot:down,round:5}));
  assert.equal(double.replay.tracks.length,2);assert.equal(blast(double).length,2);
  assert(blast(double).every(e=>e.radius===96));
  assert.equal(blast(double)[0].step,double.replay.tracks[1].at(-1)[0]);
  const bomb=P.simulate(flat(2,0,{shot:{...down,skill:false},round:1}));
  assert.equal(blast(bomb)[0].radius,80);
  const hammer=P.simulate(flat(3,0,{shot:down}));
  assert(blast(hammer)[0].patch.length>0);
  assert.equal(blast(hammer)[0].radius,110);assert.equal(hammer.ground.at(-1)[1],650);
  const a=P.simulate(flat(2,0,{shot:down,wind:-.6})),b=P.simulate(flat(2,0,{shot:down,wind:.6}));
  assert.notDeepEqual(a.replay.tracks,b.replay.tracks);
});
test('selection, ownership, bounds, nonce, timeout, movement and blue replenishment',()=>{
  const x=match();const initial=x.view();
  assert.throws(()=>x.m.act('watcher',{kind:'ready',round:0,nonce:1}),/参赛/);
  assert.throws(()=>x.act(0,'role',{role:5}),/角色/);
  assert.deepEqual(x.view(),initial);
  x.act(0,'ready');
  assert.throws(()=>x.act(0,'role',{role:1}),/确认/);
  x.act(1,'ready');
  assert.equal(x.view().phase,'aim');assert.equal(x.view().moves,120);
  assert.throws(()=>x.act(1,'move',{delta:20}),/行动/);
  for(const delta of [NaN,Infinity,'12',121])assert.throws(()=>x.act(0,'move',{delta}));
  const move={kind:'move',round:1,nonce:2,delta:120};x.m.act('L',move);
  assert.equal(x.view().bodies[0][0],760);
  assert.throws(()=>x.m.act('L',move),/过期/);
  assert.throws(()=>x.act(0,'shoot',{angle:.5,power:1.01,skill:false}),/发射/);
  assert.equal(x.view().moves,0);
  x.act(0,'shoot',{angle:.5,power:.04,skill:true});
  assert.equal(x.view().skills[0],1);assert.equal(x.view().flight.skill,true);
  assert.throws(()=>x.act(0,'shoot',{angle:.3,power:.1,skill:false}),/行动/);
  x.next();x.next();
  assert.equal(x.view().timeout,true);assert.equal(x.view().flight.skill,false);
  x.next();assert.equal(x.view().round,3);assert.equal(x.view().skills[0],2);
  assert.equal(x.view().moves,120);
  const defaultReady=match();defaultReady.next();
  assert.deepEqual(defaultReady.view().ready,[true,true]);
  const jin=match();jin.act(0,'role',{role:4});jin.next();assert.equal(jin.view().skills[0],0);
  assert.throws(()=>jin.act(0,'shoot',{angle:1,power:1,skill:true}),/技能/);
});
test('lethal hit freezes result until replay deadline, and settles only once',()=>{
  const input=flat(4,0,{hp:[100,60]});
  const lethal=P.simulate(input);assert.equal(lethal.winner,0);assert.equal(lethal.hp[1],0);
  const x=match({mode:'challenge',level:4,seed:42});
  x.act(0,'role',{role:4});x.act(0,'ready');
  for(let n=0;n<120&&x.view().phase!=='end';n++){
    const d=x.view();
    if(d.phase==='aim'&&d.turn===0)x.act(0,'shoot',{angle:1,power:1,skill:false});else x.next();
    if(x.view().phase==='flight')assert.equal(x.finishes.length,0);
  }
  assert.equal(x.view().phase,'end');
  assert.equal(x.finishes.length,1);assert.equal(x.view().hp[x.view().winner===0?1:0],0);
  assert.equal(x.m.tick(x.time()+100000),false);assert.equal(x.finishes.length,1);
});
test('all five challenge difficulties take bounded autonomous actions',()=>{
  for(let level=0;level<5;level++){
    const x=match({mode:'challenge',level});assert(x.view().ready[1]);
    x.act(0,'ready');x.act(0,'shoot',{angle:1,power:.2,skill:false});x.next();
    assert.equal(x.view().turn,1);assert.equal(x.advance(1249),false);assert.equal(x.advance(1),true);
    assert.equal(x.view().flight.owner,1);
    assert.equal(x.view().phase,'flight');
  }
  const state={bodies:[body(640,540),body(2960,590)],ground:D.MAPS[0].ground,wind:.45,roles:[0,2]};
  const a=AI.solve(state,0,R.makeRandom(64),true),b=AI.solve(state,4,R.makeRandom(64),true);
  assert.notDeepEqual(a,b);
  assert(Number.isFinite(a.power)&&Number.isFinite(b.power));
});
test('shot stats count a double impact once and keep best damage and streak after a miss',()=>{
  const stats=R.newStats();
  R.recordShot(stats,[{kind:'head',damage:41},{kind:'blast'},{kind:'body',damage:17}]);
  R.recordShot(stats,[{kind:'leg',damage:18}]);
  R.recordShot(stats,[{kind:'miss'}]);
  assert.deepEqual(stats,{shots:3,hits:2,maxDamage:58,combo:0,bestCombo:2});
  const x=match();x.next();
  x.act(0,'shoot',{angle:.4,power:.12,skill:false});
  assert.equal(x.view().stats[0].shots,0);
  x.next();
  assert.equal(x.view().stats[0].shots,1);
  assert.equal(x.view().stats[1].shots,0);
  assert.equal(x.view().recent.round,1);
  x.view().stats[0].shots=0;
  assert.equal(x.view().stats[0].shots,1);
});
test('third consecutive timeout forfeits, movement does not reset; active shot resets',()=>{
  const x=match();x.next();
  const miss=(i,delay)=>{
    if(delay)x.advance(delay);
    x.act(i,'shoot',{angle:.4,power:.12,skill:false});x.next();
  };
  x.next();x.next();miss(1);
  assert.deepEqual(x.view().idle,[1,0]);
  x.next();x.next();miss(1);
  assert.deepEqual(x.view().idle,[2,0]);
  miss(0);miss(1);
  assert.deepEqual(x.view().idle,[0,0]);
  x.next();x.next();miss(1);x.next();x.next();miss(1);
  x.act(0,'move',{delta:24});
  x.next();
  assert.equal(x.view().phase,'end');assert.equal(x.view().endReason,'idle');
  assert.deepEqual(x.view().idle,[3,0]);assert.equal(x.view().flight,null);
  assert.deepEqual(x.finishes,['R']);
  assert.equal(x.m.tick(x.time()+60000),false);
});
test('eight-minute authority limit adjudicates HP, draws ties and lets committed strikes finish',()=>{
  const x=match();x.next();
  assert.equal(x.view().matchDeadline-x.time(),R.MATCH_MS);
  x.advance(R.MATCH_MS);
  assert.deepEqual(x.finishes,[null]);assert.equal(x.view().endReason,'time');
  const y=match({seed:161});y.act(0,'role',{role:4});y.next();
  let lastShot;
  for(let i=0;i<80;i++){
    let d=y.view();
    if(d.phase==='end')break;
    const left=d.matchDeadline-y.time();
    if(left<11000){
      if(left>200)y.advance(left-200);
      d=y.view();lastShot=d.round;
      y.act(d.turn,'shoot',{angle:.11,power:.06,skill:false});
      assert.equal(y.advance(200),false);
      assert.equal(y.view().phase,'flight');y.next();break;
    }
    y.advance(8500);d=y.view();
    let angle=.11,power=.06;
    if(i===0){
      const input={ground:D.MAPS[d.map].ground,bodies:d.bodies.map(z=>body(...z)),
        hp:d.hp,roles:d.roles,wind:d.wind,round:d.round,turn:d.turn};
      for(let g=17;g<80&&power===.06;g++)for(let k=75;k<=100;k++){
        const a=g*Math.PI/180,p=k/100;
        const hit=P.simulate({...input,shot:{angle:a,power:p,skill:false}});
        if(hit.hp[1]<100&&hit.hp[1]>0){angle=a;power=p;break;}
      }
      assert(power>.06,'fixture finds a nonlethal hit');
    }
    y.act(d.turn,'shoot',{angle,power,skill:false});y.next();
  }
  assert(lastShot);
  assert.deepEqual(y.finishes,['L']);assert.equal(y.view().endReason,'time');
  assert.equal(y.view().recent.round,lastShot);
});
test('delayed and recovered playback retains landing, knockback, camera focus and no duplicate events',()=>{
  const x=match();x.act(0,'role',{role:2});x.next();
  x.act(0,'shoot',{angle:.16,power:.59,skill:true});
  const live=x.view().flight;
  x.next();const settled=x.view();
  assert.equal(settled.recent.round,live.round);
  for(const networkDelay of [40,300,850,2100,30000]){
    const tape=Replay.create(),effects=[];
    tape.accept({...settled,serverTime:live.started+networkDelay},true);
    const initial=tape.advance(0,settled,e=>effects.push(e));
    assert(initial<live.events[0].step);
    assert(effects.length===0);
    tape.advance(60000,settled,e=>effects.push(e));
    assert(tape.advance(0,settled,e=>effects.push(e))-initial<=8);
    tape.accept({...settled,serverTime:settled.serverTime+90000},false);
    let final=0;
    for(let i=0;tape.shot()&&i<400;i++){
      final=tape.advance(i%7===0?104:1000/30,settled,e=>effects.push(e));
      tape.complete(settled);
    }
    assert.equal(final,live.ticks);assert.deepEqual(effects,live.events);
    tape.accept(settled,false);assert.equal(tape.shot(),null);
  }
  const landed={x:2923,y:580},target={x:2868,footY:600,offY:-27};
  assert.deepEqual(Replay.cameraAnchor({projectiles:[],players:[{},target],landing:{...landed,target:1}}),{x:2868,y:503});
  assert.equal(Replay.cameraAnchor({projectiles:[],players:[{},target],landing:landed}),landed);
  const active=Replay.create(),data=x.view();
  active.accept({...data,recent:null,flight:live,serverTime:live.started},true);
  active.advance(33,data,()=>{});active.accept(data,false);
  x.act(1,'shoot',{angle:.16,power:.49,skill:false});
  active.accept(x.view(),false);
  assert.equal(active.shot().round,1);
  for(let n=0;active.shot().round===1&&n<400;n++){active.advance(33,x.view(),()=>{});active.complete(x.view());}
  assert.equal(active.shot().round,2);
});
test('five difficulties have increasing common-fixture hit and damage rates',t=>{
  const seed=0x240903,rows=[];
  for(let level=0;level<D.LEVELS.length;level++){
    let hits=0,head=0,damage=0;
    for(let i=0;i<500;i++){
      const random=R.makeRandom(seed+i*19),ground=D.MAPS[i%5].ground,wind=random()*2-1;
      const roles=[(i/25|0)%5,(i/5|0)%5],positions=[570+random()*330,2500+random()*530];
      const input={ground,turn:1,wind,roles,round:i%12+1,hp:[100,100],bodies:positions.map(x=>body(x,P.groundY(ground,x)))};
      const result=P.simulate({...input,shot:AI.solve(input,level,random,!!D.ROLES[roles[1]].skill&&i%3===0)});
      hits+=result.hp[0]<100;head+=result.replay.events.some(e=>e.kind==='head');damage+=100-result.hp[0];
    }
    if(level){
      assert(hits>rows[level-1].hits);
      assert(damage>rows[level-1].damage);
    }
    rows.push({level:level+1,hits,head,damage});
  }
  assert(rows[0].hits<300&&rows[4].hits>=480&&rows[4].head>=400);
  t.diagnostic(JSON.stringify({seed,shotsPerDifficulty:500,rows}));
});
test('1000 seeded operations yield identical snapshots, effects and final terrain',t=>{
  const seed=0x3410a9,random=R.makeRandom(seed),samples=[],aiSamples=[];
  let maxBytes=0,maxSteps=0,shots=0,events=0;
  for(let i=0;i<1000;i++){
    const map=D.MAPS[i%5],roles=[i%5,(i/5|0)%5],turn=i%2;
    const ground=map.ground.map(p=>p.slice()),wx=[360+random()*1050,2250+random()*900];
    const input={ground,bodies:wx.map(x=>body(x,P.groundY(ground,x))),hp:[1+(random()*100|0),1+(random()*100|0)],
      roles,turn,wind:random()*2-1,round:1+(random()*45|0),
      shot:{angle:random()*1.74-.26,power:random(),skill:!!D.ROLES[roles[turn]].skill&&random()<.5}};
    const saved=JSON.stringify(input),now=performance.now(),actual=P.simulate(input);
    samples.push(performance.now()-now);
    assert.deepEqual(P.simulate(plain(input)),actual);
    assert.equal(JSON.stringify(input),saved);
    const encoded=Buffer.byteLength(JSON.stringify(actual.replay));
    maxBytes=Math.max(maxBytes,encoded);maxSteps=Math.max(maxSteps,actual.replay.ticks);
    shots+=actual.replay.tracks.length;events+=actual.replay.events.length;
    assert(encoded<16000);assert(actual.replay.ticks<=P.MAX_STEPS+156);
    assert(actual.hp.every(h=>Number.isInteger(h)&&h>=0&&h<=100));
    assert(actual.bodies.every(b=>Number.isFinite(b.x)&&b.x>=120&&b.x<=3480));
    for(const track of actual.replay.tracks){
      assert(track.every((p,j)=>p.every(Number.isFinite)&&(!j||p[0]>track[j-1][0])));
    }
    const aiStart=performance.now(),a=AI.solve({...input,roles},i%5,random,false);
    aiSamples.push(performance.now()-aiStart);
    assert(Number.isFinite(a.power)&&a.power>=0&&a.power<=1);
  }
  function summary(values){
    values.sort((a,b)=>a-b);return {medianMs:values[499],p95Ms:values[949],maxMs:values[999]};
  }
  t.diagnostic(JSON.stringify({seed,scenarios:1000,shots,events,maxBytes,maxSteps,physics:summary(samples),ai:summary(aiSamples)}));
});
function lobbyWorld(){
  const html=fs.readFileSync(B.release,'utf8');
  let clock=10000;
  const w=vm.createContext({
    Date:class extends Date{static now(){return clock;}},crypto:require('node:crypto').webcrypto,
    setInterval:()=>0,document:{readyState:'loading'},BlackmiApps:{register(){},close(){}},performance
  });
  const code=scripts(html).find(s=>s.includes('class Lobby {'));
  vm.runInContext(code.replace('})(globalThis);','globalThis.test={Lobby};})(globalThis);'),w);
  for(const script of scripts(html))if(script!==code&&(script.includes('BlackmiThreeKingdoms')||scripts(B.extension()).includes(script)))vm.runInContext(script,w);
  return {Lobby:w.test.Lobby,sdk:w.BlackmiSDK,acceptView:w.ArcherController.acceptView,now:()=>clock,jump(t){clock=t;}};
}
function pair(w,host,label){
  const guest=new w.Lobby(),out=[],pending=[];
  const hostLink={token:'test',opened:true,last:w.now(),flush(){},send(msg){
    out.push(plain(msg));pending.push(()=>guest.receive(guestLink,plain(msg)));return true;
  },close(){if(this.dead)return;this.dead=true;host.drop(this,'test');}};
  const guestLink={token:'test',opened:true,last:w.now(),flush(){},send(msg){
    pending.push(()=>host.receive(hostLink,plain(msg)));return true;
  },close(){if(this.dead)return;this.dead=true;guest.drop(this,'test');}};
  host.links.push(hostLink);host.pending=hostLink;
  guest.links.push(guestLink);guest.pending=guestLink;guest.role='guest';guest.lobby=host.lobby;guest.name=label;
  function drain(){
    while(pending.length){hostLink.last=guestLink.last=w.now();pending.shift()();}
  }
  guest.open(guestLink);drain();return {guest,hostLink,guestLink,out,drain,pending};
}
test('real SDK with simulated two-client Lobby, watch, late replay, duplicates, disconnect, exit and rematch',t=>{
  const w=lobbyWorld(),host=new w.Lobby();host.create('房主');
  assert.equal(w.sdk.games.list().length,16);
  const peer=pair(w,host,'来宾'),spectator=pair(w,host,'观众');
  const all=[peer,spectator];
  const drain=()=>all.forEach(p=>p.drain());
  host.prepare('archers');
  const ready=(id,i)=>{host.assign(id,i,host.me);host.setReady(id,true,i);};
  ready(host.me,0);
  assert.throws(()=>host.start('archers'),/人数/);
  ready(peer.guest.me,1);host.start('archers');drain();
  const first=host.state.id;
  assert.equal(peer.guest.state.id,first);
  host.act({kind:'role',role:2,nonce:1,round:0});
  peer.guest.act({kind:'role',role:4,nonce:1,round:0});drain();
  assert.deepEqual(plain(spectator.guest.state.data.roles),[2,4]);
  host.act({kind:'ready',nonce:2,round:0});
  peer.guest.act({kind:'ready',nonce:2,round:0});drain();
  assert.equal(host.state.data.phase,'aim');
  spectator.guest.act({kind:'shoot',round:1,nonce:3,angle:1,power:1,skill:false});drain();
  assert.equal(host.state.data.phase,'aim');
  const shot={kind:'shoot',round:1,nonce:3,angle:.83,power:.61,skill:true};
  host.act(shot);host.act(shot);drain();
  const flight=host.state.data.flight;
  assert.equal(flight.tracks.length,2);assert.equal(host.state.data.skills[0],1);
  assert.deepEqual(plain(peer.guest.state.data.flight),plain(flight));
  assert.deepEqual(plain(spectator.guest.state.data.flight),plain(flight));
  w.jump(w.now()+500);
  const late=pair(w,host,'迟到观众');all.push(late);drain();
  assert.equal(late.guest.state.data.phase,'flight');
  assert(late.guest.state.data.serverTime>flight.started);
  assert.deepEqual(plain(late.guest.private),{});
  const replayMessage=peer.out.findLast(m=>m.t==='snapshot'&&JSON.stringify(m).includes('"flight":{'));
  w.jump(host.state.data.deadline);host.tick();drain();
  assert.equal(host.state.data.phase,'aim');assert.equal(peer.guest.state.data.turn,1);
  const after=pair(w,host,'只收结算的观众');
  all.push(after);drain();
  assert.equal(after.guest.state.data.flight,null);
  assert.deepEqual(plain(after.guest.state.data.recent),plain(flight));
  const replay=Replay.create();
  replay.accept(after.guest.state.data,true);
  assert.equal(replay.shot().round,1);
  assert(replayMessage);
  const latest=peer.guest.state;
  peer.guest.receive(peer.guestLink,plain(replayMessage));
  assert.equal(w.acceptView(latest,peer.guest.state),false);
  assert.equal(host.state.data.turn,1);
  host.sync(peer.hostLink);drain();
  assert.equal(peer.guest.state.data.turn,1);
  const stale={v:1,t:'action',lobby:host.lobby,match:first,req:'p-shoot',action:{...shot,round:2,nonce:3,skill:false}};
  peer.guestLink.send(stale);peer.guestLink.send(stale);drain();
  assert.equal(host.state.data.nonces[1],3);
  assert.equal(host.state.data.flight.owner,1);
  for(const p of all)for(const message of p.out)assert(JSON.stringify(message).length<120000);
  t.diagnostic('max LAN envelope chars '+Math.max(...all.flatMap(p=>p.out.map(m=>JSON.stringify(m).length))));
  peer.hostLink.close();drain();
  assert.equal(host.state.phase,'aborted');assert.equal(spectator.guest.state.phase,'aborted');
  host.prepare('archers');ready(host.me,0);ready(spectator.guest.me,1);host.start('archers');drain();
  assert.notEqual(host.state.id,first);assert.equal(host.state.data.phase,'select');
  spectator.guestLink.send({...stale,req:'old-match'});drain();
  assert.equal(host.state.data.phase,'select');
  host.end();drain();
  assert.equal(late.guest.state,null);
  host.leave();assert.equal(host.links.length,0);assert.equal(host.role,'');
});
test('reproducible single HTML differs from Copy Clarity only by branding and extension',()=>{
  const built=B.render(),base=fs.readFileSync(B.base,'utf8'),release=fs.readFileSync(B.release,'utf8');
  const historical=fs.readFileSync(require('node:path').join(__dirname,'../client/Blackmi_OS_V3.4.1_Archers.html'));
  assert.equal(require('node:crypto').createHash('sha256').update(historical).digest('hex'),
    '847390e1030a41514daf77c28386a5da6f5e34c86d50dcb928fc49f0ef0eedf6');
  assert.equal(built,release);
  assert.equal(release.replace(B.extension(),'').replace(B.newVersion,B.oldVersion).replace(B.newEdition,B.oldEdition),base);
  assert(Buffer.byteLength(release)<=800*1024);assert(Buffer.byteLength(B.extension())<=110*1024);
  assert(!/h5-stage-runtime|prototype\.|new RTCPeerConnection|<script\s+[^>]*src=/i.test(B.extension()));
  assert.match(B.extension(),/blackmi-archers-aigc/);
  for(const code of scripts(B.extension()))new vm.Script(code);
});
