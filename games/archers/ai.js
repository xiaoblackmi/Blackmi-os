'use strict';
(function(root,D,P){
  const {ROLES,LEVELS,GRAVITY,SPEED,SCALE}=D;
  const RAD=Math.PI/180;
  // Solve for time at the target first, then sample the terrain along the path.
  // 57 candidates × at most 15 terrain checks. No allocated trajectories.
  function solve(state,level,random,skill){
    const a=state.bodies[1],b=state.bodies[0],role=ROLES[state.roles[1]],w=role.weapon;
    const sy=a.footY-P.AIM_OFFSET, targetX=b.x-a.x;
    const lv=LEVELS[level],g=GRAVITY*w.grav,ax=state.wind*180,vmax=SPEED*w.spd;
    const desired=lv.aimHead?92:level<=1?31:53;
    let best={score:Infinity,angle:45*RAD,power:.7,skill};
    for(let i=0;i<19;i++){
      const angle=(12+i*3.5)*RAD,c=Math.cos(angle),s=Math.sin(angle);
      for(const offset of [0,-23,23]){
        const targetY=b.footY-(desired+offset)*SCALE;
        const time=Math.sqrt(Math.max(.03,2*(targetY-sy-targetX*s/c)/(g-ax*s/c)));
        const speed=(-targetX+.5*ax*time*time)/(c*time);
        const power=P.clamp((speed/vmax-.22)/.78,0,1);
        const v=vmax*(.22+.78*power),vx=-v*c,vy=-v*s;
        const disc=vx*vx+2*ax*targetX;
        const hitT=disc>0?2*targetX/(vx-Math.sqrt(disc)):time;
        const t=P.clamp(hitT,0,7);
        const tx=a.x+vx*t+.5*ax*t*(t+P.DT),ty=sy+vy*t+.5*g*t*(t+P.DT);
        let obstruction=0;
        if(role.pk!=='ghost')for(let j=1;j<16;j++){
          const at=t*j/16,x=a.x+vx*at+.5*ax*at*(at+P.DT),y=sy+vy*at+.5*g*at*(at+P.DT);
          if(y>=P.groundY(state.ground,x)){
            obstruction=110+Math.abs(x-b.x)*.8;
            break;
          }
        }
        const score=Math.abs(ty-(b.footY-desired*SCALE))+Math.abs(tx-b.x)+obstruction+
          (power>.98&&role.pk!=='crit'?3:0)+t*.5;
        if(score<best.score)best={score,angle,power,skill};
      }
    }
    return {angle:P.clamp(best.angle+(random()*2-1)*lv.errDeg*RAD,8*RAD,80*RAD),
      power:P.clamp(best.power+(random()*2-1)*lv.errV/.78,0,1),skill:best.skill};
  }
  const api=Object.freeze({solve});
  if(typeof module==='object'&&module.exports)module.exports=api;else root.ArcherAI=api;
})(globalThis,typeof module==='object'&&module.exports?require('./data.js'):globalThis.ArcherData,
  typeof module==='object'&&module.exports?require('./physics.js'):globalThis.ArcherPhysics);
