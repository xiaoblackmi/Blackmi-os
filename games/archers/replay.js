'use strict';
(function(root){
  const MS_PER_STEP=1000/120, MAIN_TAIL_MS=650;
  function duration(shot){return Math.ceil(shot.ticks*MS_PER_STEP)+(shot.slowAt===null?0:180);}
  function create(){
    let current=null,waiting=null,completed=0,cursor=0,elapsed=0;
    function accept(data,initial){
      // A newly opened live view starts with the current shot. With no live shot,
      // its retained predecessor provides the landing and knockback.
      for(const shot of [initial&&data.flight?null:data.recent,data.flight]){
        if(shot&&shot.round>completed&&(!current||shot.round>current.round)&&(!waiting||shot.round>waiting.round))
          waiting=shot;
        if(!current&&waiting){
          current=waiting;waiting=null;cursor=0;
          const first=current.events[0];
          const approach=Math.max(0,(first?first.step:current.ticks)*MS_PER_STEP-MAIN_TAIL_MS);
          elapsed=Math.min(approach,Math.max(0,data.serverTime-current.started));
          if(data.recent===current&&data.flight)elapsed=approach;
        }
      }
    }
    function advance(dt,latest,apply){
      if(!current)return null;
      const factor=waiting||latest.round>current.round||latest.phase==='end'?1.4:1;
      elapsed=Math.min(duration(current),elapsed+Math.min(42,Math.max(0,dt))*factor);
      const headTime=current.slowAt===null?Infinity:current.slowAt*MS_PER_STEP;
      const slowdown=Math.max(0,Math.min(250,elapsed-headTime))*.72;
      const frame=elapsed>=duration(current)?current.ticks:Math.min(current.ticks,(elapsed-slowdown)/MS_PER_STEP);
      while(cursor<current.events.length&&current.events[cursor].step<=frame)apply(current.events[cursor++]);
      return frame;
    }
    function complete(data){
      if(!current||elapsed<duration(current))return false;
      completed=current.round;current=null;
      accept(data,false);
      return true;
    }
    return {accept,advance,complete,shot:()=>current,reset(){current=waiting=null;completed=cursor=elapsed=0;}};
  }
  function cameraAnchor(scene){
    const p=scene.projectiles[0];
    if(p)return p;
    if(scene.landing){
      const target=scene.players[scene.landing.target];
      return target?{x:target.x,y:target.footY+target.offY-70}:scene.landing;
    }
    return null;
  }
  const api=Object.freeze({create,duration,cameraAnchor});
  if(typeof module==='object'&&module.exports)module.exports=api;else root.ArcherReplay=api;
})(globalThis);
