'use strict';
(function(root,D){
  const {WORLD,HEIGHT,GRAVITY,SPEED,SCALE,ROLES}=D;
  const DT=1/120, MAX_STEPS=1080, AIM_OFFSET=62*SCALE, SAMPLE_STEPS=6;
  const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
  const quantize=n=>Math.round(n*10)/10;
  function groundY(ground,x){
    if(x<=ground[0][0])return ground[0][1];
    let lo=0,hi=ground.length-1;
    if(x>=ground[hi][0])return ground[hi][1];
    while(hi-lo>1){
      const mid=(lo+hi)>>1;
      if(ground[mid][0]<x)lo=mid;else hi=mid;
    }
    const a=ground[lo],b=ground[hi];
    return a[1]+(b[1]-a[1])*(x-a[0])/(b[0]-a[0]);
  }
  function hitPart(body,x,y){
    const dy=y-body.footY-body.offY;
    if(Math.abs(x-body.x)>28*SCALE||dy>8*SCALE||dy< -110*SCALE)return '';
    return dy< -78*SCALE?'head':dy< -34*SCALE?'body':'leg';
  }
  function velocity(angle,power,dir,weapon){
    const v=SPEED*weapon.spd*(.22+.78*power);
    return [Math.cos(angle)*v*dir,-Math.sin(angle)*v];
  }
  function damageValue(role,weapon,part,multiplier,critical){
    const base=Math.round(weapon.dmg*({head:1.8,body:1,leg:.6}[part])*multiplier*(critical?2:1));
    return role.pk==='tough'?Math.round(base*.8):base;
  }
  function finishKnockback(b,ground){
    b.hvx=b.hvy=b.offY=b.tilt=b.hitT=0;b.footY=groundY(ground,b.x);
  }
  function knockback(b,ground){
    if(b.hitT<=0){
      b.footY=groundY(ground,b.x);return;
    }
    b.hitT-=DT;b.x=clamp(b.x+b.hvx*DT,120,WORLD-120);
    b.hvy+=1400*DT;b.offY+=b.hvy*DT;
    if(b.offY>0){b.offY=b.hvy=0;b.hvx*=.82;if(Math.abs(b.hvx)<24)b.hvx=0;}
    b.footY=groundY(ground,b.x);b.tilt*=1-DT*4;
    if(b.hitT<=0)finishKnockback(b,ground);
  }
  function simulate(input){
    const bodies=input.bodies.map(b=>({...b}));
    const ground=input.ground.map(p=>p.slice());
    const hp=input.hp.slice(), owner=input.turn,target=1-owner,foe=bodies[target],archer=bodies[owner];
    const r=ROLES[input.roles[owner]],r2=ROLES[input.roles[target]],weapon=r.weapon;
    const skill=input.shot.skill?r.skill:null,multiplier=skill?skill.dmgMul:1;
    const critical=r.pk==='crit'&&input.shot.power>=.98;
    const ax=input.wind*180,g=GRAVITY*weapon.grav,sy=archer.footY-AIM_OFFSET;
    const [vx,vy]=velocity(input.shot.angle,input.shot.power,owner? -1:1,weapon);
    const shots=Array.from({length:skill?skill.count:1},(_,i)=>{
      const off=skill?(i-(skill.count-1)/2)*skill.spread:0;
      const angle=Math.atan2(vy,vx)+off*(owner?-1:1),speed=Math.hypot(vx,vy);
      return {x:archer.x,y:sy,vx:Math.cos(angle)*speed,vy:Math.sin(angle)*speed,live:true,track:[[0,quantize(archer.x),quantize(sy)]]};
    });
    const rise={head:330,body:250,leg:190},push={head:300,body:220,leg:150};
    const events=[],bodyTrack=[],radius=Math.max(weapon.boom,skill?skill.boomR:0);
    const ghost=r.pk==='ghost'||!!(skill&&skill.noGround);
    let active=shots.length,step=0,impactStep=null,settle=0,groundVersion=0;
    function hurt(part,dmg,x,y,sign){
      hp[target]=Math.max(0,hp[target]-dmg);
      foe.hvx=sign*push[part];foe.hvy=-rise[part];foe.hitT=1.3;
      foe.tilt=sign*({head:.55,body:.4,leg:.25}[part]);
      events.push({step,kind:part,x:quantize(x),y:quantize(y),damage:dmg,target,hp:hp[target]});
    }
    function explode(x,y,groundHit){
      const blast=radius+(groundHit&&r.pk==='growBoom'?input.round*4:0);
      const patch=[];
      const bounds=blast*1.15;
      for(let i=0;i<ground.length;i++){
        const dist=Math.abs(ground[i][0]-x);
        if(dist>=bounds)continue;
        const next=Math.min(HEIGHT+80,ground[i][1]+40*(1-dist/bounds));
        if(next!==ground[i][1]){ground[i][1]=next;patch.push([i,quantize(next)]);}
      }
      if(patch.length)groundVersion++;
      events.push({step,kind:'blast',x:quantize(x),y:quantize(y),radius:quantize(blast),patch});
      if(Math.hypot(foe.x-x,foe.footY-50-y)<blast){
        const raw=Math.round(weapon.dmg*.5*multiplier);
        hurt('body',r2.pk==='tough'?Math.round(raw*.8):raw,foe.x,foe.footY-50,x<foe.x?1:-1);
      }
    }
    function endProjectile(p){
      p.live=false;active--;
      p.track.push([step,quantize(p.x),quantize(p.y)]);
    }
    function recordBody(){
      if(bodyTrack.length&&bodyTrack[bodyTrack.length-1][0]===step)return;
      bodyTrack.push([step,quantize(foe.x),quantize(foe.footY),quantize(foe.offY),Math.round(foe.tilt*1000)/1000]);
    }
    // The last projectile resolves first, as in the supplied two-bomb loop.
    // A lethal projectile resolves its own blast before stopping the other projectile.
    for(step=1;step<=MAX_STEPS+156;step++){
      for(const b of bodies)knockback(b,ground);
      for(let i=shots.length-1;i>=0&&hp[target]>0;i--){
        const p=shots[i];
        if(!p.live)continue;
        p.vx+=ax*DT;p.vy+=g*DT;p.x+=p.vx*DT;p.y+=p.vy*DT;
        const part=hitPart(foe,p.x,p.y);
        if(part){
          hurt(part,damageValue(r2,weapon,part,multiplier,critical),p.x,p.y,p.vx>=0?1:-1);
          if(radius)explode(p.x,p.y,false);
          endProjectile(p);
        }else if(p.x< -70||p.x>WORLD+70||p.y>HEIGHT+260||(!ghost&&p.y>=groundY(ground,p.x))){
          const x=clamp(p.x,0,WORLD),y=Math.min(p.y,groundY(ground,x));
          if(radius)explode(x,y,true);
          else events.push({step,kind:'miss',x:quantize(x),y:quantize(y)});
          endProjectile(p);
        }else if(step===MAX_STEPS){
          events.push({step,kind:'limit'});endProjectile(p);
        }else if(step%SAMPLE_STEPS===0)p.track.push([step,quantize(p.x),quantize(p.y)]);
      }
      if(hp[target]===0)for(const p of shots)if(p.live)endProjectile(p);
      if(events.length&&(impactStep===null||step%SAMPLE_STEPS===0)){
        if(impactStep===null)impactStep=step;
        recordBody();
      }
      if(active===0){
        settle++;
        if(settle>=102&&bodies.every(b=>b.hitT<=0)){recordBody();break;}
      }
    }
    const ticks=Math.min(step,MAX_STEPS+156);
    return {ground,bodies,hp,winner:hp[target]<=0?owner:-1,groundVersion,
      replay:{owner,ticks,critical,skill:!!skill,tracks:shots.map(p=>p.track),events,bodyTrack}};
  }
  const api=Object.freeze({simulate,groundY,hitPart,damageValue,velocity,clamp,DT,MAX_STEPS,AIM_OFFSET});
  if(typeof module==='object'&&module.exports)module.exports=api;else root.ArcherPhysics=api;
})(globalThis,typeof module==='object'&&module.exports?require('./data.js'):globalThis.ArcherData);
