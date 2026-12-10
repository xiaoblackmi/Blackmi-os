'use strict';
// 地图、角色、关卡与庆祝参数来自用户提供的 Archers_NoBGM_Source.html。
(function(root){
/* 各角色庆祝动作参数（举臂幅度 arm 越大手臂举得越高） */
var CELE = [
  {bob:30, bsp:9.5, spin:0,    ssp:0, arm:1.0, color:'#3aa7ff'},
  {bob:12, bsp:6.0, spin:0.45, ssp:7, arm:0.7, color:'#ff5a5f'},
  {bob:22, bsp:14.0, spin:0,   ssp:0, arm:0.9, color:'#a97bff'},
  {bob:36, bsp:4.6, spin:0,    ssp:0, arm:1.0, color:'#eef3fb'},
  {bob:9,  bsp:4.0, spin:0.6,  ssp:9, arm:0.5, color:'#ffc94a'}
];
var MAPS = [
  {
    name:'翠谷',
    ground:[[0,620],[120,606],[220,580],[300,556],[380,544],[460,540],[560,538],[660,538],
      [760,542],[840,566],[900,606],[960,650],[1020,690],[1080,712],[1150,716],
      [1220,696],[1280,660],[1340,616],[1400,566],[1460,516],[1500,486],[1540,478],
      [1580,492],[1640,530],[1700,576],[1760,620],[1820,662],[1880,692],[1940,706],
      [2000,700],[2060,674],[2120,636],[2180,590],[2240,544],[2300,506],[2350,486],
      [2400,492],[2460,520],[2520,558],[2580,592],[2640,614],[2700,626],[2760,628],
      [2820,616],[2880,600],[2940,590],[3000,586],[3080,588],[3160,594],[3260,602],
      [3380,608],[3500,612],[3600,616]],
    sky:['#4fc3f7','#8fe3ff','#d8f6ff'], glow:'rgba(255,255,220,.75)',
    groundGrad:['#c9452f','#b03a27','#8d2b1c'], edge:'#e8604a', tex:'rgba(0,0,0,.10)',
    tree:'#3fbf6a', trunk:'#7a4a22',
    cityPal:['#eef8ff','#fff2f7','#fffbe8','#e9f4ff','#ffeef0'],
    cloud:'rgba(255,255,255,.85)', win:'rgba(120,180,220,.22)', stars:false
  },
  {
    name:'黄沙',
    ground:[[0,600],[100,586],[200,566],[300,556],[400,552],[500,562],[600,580],[700,600],
      [800,616],[900,624],[1000,618],[1100,602],[1200,580],[1300,556],[1400,532],
      [1500,514],[1600,506],[1700,512],[1800,530],[1900,556],[2000,584],[2100,608],
      [2200,622],[2300,626],[2400,616],[2500,596],[2600,570],[2700,546],[2800,528],
      [2900,520],[3000,524],[3100,538],[3200,558],[3300,576],[3400,590],[3500,598],[3600,602]],
    sky:['#f6a93b','#ffd07a','#fff0cf'], glow:'rgba(255,240,180,.8)',
    groundGrad:['#e8b45a','#cf9138','#a86a22'], edge:'#f7d98e', tex:'rgba(120,70,20,.14)',
    tree:'#4a9e5c', trunk:'#8a6a3a',
    cityPal:['#f7e0b0','#ffeccb','#efd4a0','#fff4dd','#f2dcae'],
    cloud:'rgba(255,250,235,.8)', win:'rgba(200,150,80,.25)', stars:false
  },
  {
    name:'雪原',
    ground:[[0,556],[100,548],[200,536],[300,520],[400,500],[500,486],[600,480],[700,486],
      [800,502],[900,526],[1000,556],[1100,588],[1200,616],[1300,634],[1400,640],
      [1500,630],[1600,608],[1700,578],[1800,548],[1900,522],[2000,504],[2100,496],
      [2200,500],[2300,516],[2400,542],[2500,572],[2600,600],[2700,620],[2800,630],
      [2900,628],[3000,616],[3100,598],[3200,578],[3300,562],[3400,552],[3500,548],[3600,550]],
    sky:['#a9d8f2','#d8eefc','#f6fcff'], glow:'rgba(255,255,255,.85)',
    groundGrad:['#eaf6ff','#cfe6f7','#a9c8e2'], edge:'#ffffff', tex:'rgba(120,160,200,.12)',
    tree:'#2f7d5c', trunk:'#6b5a4a',
    cityPal:['#e8f4ff','#f5fbff','#dceefb','#ffffff','#e4f1fc'],
    cloud:'rgba(255,255,255,.9)', win:'rgba(150,190,230,.25)', stars:false
  },
  {
    name:'熔岩',
    ground:[[0,644],[120,628],[240,600],[360,566],[480,528],[600,492],[720,466],[840,452],
      [960,450],[1080,460],[1200,482],[1320,512],[1440,548],[1560,584],[1680,616],
      [1800,640],[1920,652],[2040,650],[2160,634],[2280,608],[2400,576],[2520,544],
      [2640,518],[2760,502],[2880,498],[3000,506],[3120,524],[3240,548],[3360,572],
      [3480,590],[3600,600]],
    sky:['#2a1524','#7a2b33','#d9603a'], glow:'rgba(255,120,60,.55)',
    groundGrad:['#4a2b26','#33201c','#1c1210'], edge:'#ff7a3d', tex:'rgba(255,120,60,.10)',
    tree:'#5c2a24', trunk:'#2e1a16',
    cityPal:['#3a2230','#4a2a38','#2e1a28','#552f3c','#3f2433'],
    cloud:'rgba(120,70,80,.55)', win:'rgba(255,160,80,.35)', stars:false
  },
  {
    name:'星夜',
    ground:[[0,584],[100,570],[200,550],[300,524],[400,498],[500,480],[600,474],[700,480],
      [800,496],[900,520],[1000,548],[1100,578],[1200,604],[1300,622],[1400,630],
      [1500,620],[1600,598],[1700,570],[1800,540],[1900,514],[2000,496],[2100,488],
      [2200,492],[2300,508],[2400,534],[2500,564],[2600,592],[2700,612],[2800,622],
      [2900,620],[3000,608],[3100,590],[3200,570],[3300,554],[3400,544],[3500,540],[3600,542]],
    sky:['#0b1430','#1b3160','#3a5f95'], glow:'rgba(180,210,255,.35)',
    groundGrad:['#2a3550','#1e2740','#121826'], edge:'#6fa8dc', tex:'rgba(0,0,0,.18)',
    tree:'#1f4a3a', trunk:'#2a2018',
    cityPal:['#1a2740','#22304f','#16203a','#25355c','#1c2946'],
    cloud:'rgba(180,200,240,.28)', win:'rgba(255,220,120,.5)', stars:true
  }
];
var ROLES = [
  {name:'蓝翎', color:'#3aa7ff', accent:'#1d6fd0', hat:'#2f7fe0', skin:'#ffd9b8',
   weapon:{name:'短弓', type:'arrow',  dmg:26, spd:1.00, grav:1.00, r:7,  boom:0},
   skill:{name:'强力箭', count:1, spread:0, dmgMul:1.6, noGround:false, boomR:0},
   pk:'extraSkill', passive:'每 3 回合额外 +1 次技能'},
  {name:'赤羽', color:'#ff5a5f', accent:'#d43b40', hat:'#e23c42', skin:'#ffe0c4',
   weapon:{name:'飞斧', type:'axe',    dmg:38, spd:0.92, grav:1.10, r:9,  boom:0},
   skill:{name:'疾风斧', count:1, spread:0, dmgMul:1.35, noGround:true, boomR:0},
   pk:'ghost', passive:'飞斧穿过地形不消失'},
  {name:'雷手', color:'#a97bff', accent:'#6d3ee0', hat:'#8a5cf6', skin:'#ffdcc0',
   weapon:{name:'炸弹', type:'bomb',   dmg:34, spd:0.88, grav:1.20, r:10, boom:76},
   skill:{name:'双响雷', count:2, spread:0.045, dmgMul:0.85, noGround:false, boomR:72},
   pk:'growBoom', passive:'爆炸范围随回合成长'},
  {name:'白须', color:'#eef3fb', accent:'#b9c4d4', hat:'#dfe7f2', skin:'#ffe0c4',
   weapon:{name:'重锤', type:'hammer', dmg:46, spd:0.86, grav:1.16, r:11, boom:0},
   skill:{name:'震地锤', count:1, spread:0, dmgMul:1.45, noGround:false, boomR:110},
   pk:'tough', passive:'受到伤害减免 20%'},
  {name:'金翎', color:'#ffc94a', accent:'#d98b0e', hat:'#ffb020', skin:'#ffd9b8',
   weapon:{name:'长弓', type:'arrow',  dmg:46, spd:1.02, grav:0.97, r:7,  boom:0},
   skill:null,
   pk:'crit', passive:'满蓄力必定暴击'}
];
var LEVELS = [
  {name:'第 1 关', errDeg:5.0,  errV:0.140, desc:'对手新手手感', aimHead:false, star:1},
  {name:'第 2 关', errDeg:3.0,  errV:0.080, desc:'对手渐入状态', aimHead:false, star:2},
  {name:'第 3 关', errDeg:1.6,  errV:0.040, desc:'对手比较稳',   aimHead:false, star:3},
  {name:'第 4 关', errDeg:0.7,  errV:0.015, desc:'对手瞄头，很准', aimHead:true,  star:4},
  {name:'第 5 关', errDeg:0.15, errV:0.004, desc:'对手百发百中',  aimHead:true,  star:5}
];
const api={MAPS,ROLES,CELE,LEVELS,WORLD:3600,HEIGHT:720,GRAVITY:720,SPEED:1650,SCALE:1.62};
function freeze(value){
  if(value&&typeof value==='object'){Object.values(value).forEach(freeze);Object.freeze(value);}
  return value;
}
if(typeof module==='object'&&module.exports)module.exports=freeze(api);
else root.ArcherData=freeze(api);
})(globalThis);
