'use strict';
(function(root,D,P,Replay){
  const {MAPS,ROLES,CELE,WORLD:WORLD_W,HEIGHT:H,SCALE:CHAR_SCALE}=D;
  const {clamp}=P;
  const W=1280, TILE=600, CACHE_SCALE=.45;
  // Character art, shot icons and procedural scenery from the supplied HTML.
  function create(cv){
    let ctx=cv.getContext('2d'),camera=0,cameraY=null,zoom=1,width=0,height=0,visible=W;
    let mapIndex=-1,MAP,GROUND,sky,city,tiles=[],cityBack=[],cityFront=[],trees=[],clouds=[],stars=[];
    let particles=[],floaters=[],clock=0,shake=0,dirty=true,winAt=0,dirtyTiles=0;
    const tileCount=WORLD_W/TILE,allTiles=(1<<tileCount)-1;
    const cast=[{},{}],cele=[{dur:2,t:0},{dur:2,t:0}],defeat=[{t:0},{t:0}];
    const tileTrees=Array.from({length:tileCount},()=>[]);
    const dashGuide=[8,10],noDash=[];
    const state={aim:null};
    function groundY(x){return P.groundY(GROUND,x);}
function rr(x,y,w,h,r){
  r = Math.min(r, Math.abs(w)/2, Math.abs(h)/2);
  ctx.beginPath();
  ctx.moveTo(x+r, y);
  ctx.arcTo(x+w, y, x+w, y+h, r);
  ctx.arcTo(x+w, y+h, x, y+h, r);
  ctx.arcTo(x, y+h, x, y, r);
  ctx.arcTo(x, y, x+w, y, r);
  ctx.closePath();
}
function circle(x,y,r){ ctx.beginPath(); ctx.arc(x,y,r,0,Math.PI*2); ctx.closePath(); }
function buildScenery(){
  cityBack = []; cityFront = []; trees = []; clouds = []; stars = [];
  var palette = MAP.cityPal;
  var x = -40;
  while (x < WORLD_W + 80){
    var w = 62 + Math.random()*78;
    cityBack.push({x:x, w:w, h:62 + Math.random()*116, c:palette[(Math.random()*palette.length)|0]});
    x += w + 8;
  }
  x = -30;
  while (x < WORLD_W + 90){
    var w2 = 78 + Math.random()*86;
    cityFront.push({x:x, w:w2, h:44 + Math.random()*82, c:palette[(Math.random()*palette.length)|0]});
    x += w2 + 18;
  }
  var tx = [90, 210, 380, 520, 700, 880, 1010, 1180, 1330, 1480, 1620, 1760, 1880, 2010, 2140, 2280, 2410, 2500];
  for (var i=0;i<tx.length;i++) trees.push({x:tx[i], s:0.75 + Math.random()*0.55});
  for (var j=0;j<14;j++) clouds.push({x:Math.random()*WORLD_W, y:50 + Math.random()*150, s:0.7 + Math.random()*0.8, v:4 + Math.random()*8});
  if (MAP.stars){
    for (var k=0;k<90;k++){
      stars.push({x:Math.random()*W, y:20 + Math.random()*330,
        r:0.7 + Math.random()*1.8, a:0.35 + Math.random()*0.6, p:Math.random()*Math.PI*2});
    }
  }
}
function drawSky(){
  var g = ctx.createLinearGradient(0,0,0,H);
  g.addColorStop(0, MAP.sky[0]);
  g.addColorStop(0.45, MAP.sky[1]);
  g.addColorStop(1, MAP.sky[2]);
  ctx.fillStyle = g;
  ctx.fillRect(0,0,W,H);
  // 星空（夜图）
  if (MAP.stars){
    ctx.fillStyle = '#ffffff';
    for (var i=0;i<stars.length;i++){
      var st = stars[i];
      ctx.globalAlpha = st.a * (0.55 + 0.45 * Math.sin(clock * 1.6 + st.p));
      circle(st.x, st.y, st.r); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  // 光晕
  var rg = ctx.createRadialGradient(1050,90,20,1050,90,320);
  rg.addColorStop(0, MAP.glow);
  rg.addColorStop(1, 'rgba(255,255,220,0)');
  ctx.fillStyle = rg;
  ctx.fillRect(700,-60,640,480);
}

function drawClouds(t){
  ctx.fillStyle = MAP.cloud;
  for (var i=0;i<clouds.length;i++){
    var c = clouds[i];
    var x = ((c.x + t * c.v) % (W + 260)) - 130;
    var y = c.y, s = c.s;
    ctx.beginPath();
    ctx.arc(x, y, 26*s, 0, Math.PI*2);
    ctx.arc(x + 30*s, y - 12*s, 32*s, 0, Math.PI*2);
    ctx.arc(x + 68*s, y + 2*s, 24*s, 0, Math.PI*2);
    ctx.arc(x + 34*s, y + 14*s, 26*s, 0, Math.PI*2);
    ctx.fill();
  }
}

function drawCity(){
  var i, b;
  for (i=0;i<cityBack.length;i++){
    b = cityBack[i];
    var top = 470 - b.h;
    ctx.fillStyle = b.c;
    ctx.fillRect(b.x, top, b.w, b.h + 60);
    ctx.fillStyle = MAP.win;
    for (var wy = top + 18; wy < 452; wy += 26){
      for (var wx = b.x + 12; wx < b.x + b.w - 14; wx += 24){
        ctx.fillRect(wx, wy, 12, 13);
      }
    }
  }
  for (i=0;i<cityFront.length;i++){
    b = cityFront[i];
    var t2 = 500 - b.h;
    ctx.fillStyle = b.c;
    ctx.fillRect(b.x, t2, b.w, b.h + 70);
    ctx.fillStyle = 'rgba(255,255,255,.5)';
    ctx.fillRect(b.x, t2, b.w, 8);
    ctx.fillStyle = MAP.win;
    for (var wy2 = t2 + 24; wy2 < 486; wy2 += 30){
      for (var wx2 = b.x + 14; wx2 < b.x + b.w - 16; wx2 += 26){
        ctx.fillRect(wx2, wy2, 13, 15);
      }
    }
  }
}

function drawTrees(){
  for (var i=0;i<trees.length;i++){
    var t = trees[i];
    var gy = groundY(t.x);
    var s = t.s;
    ctx.fillStyle = MAP.trunk;
    ctx.fillRect(t.x - 4*s, gy - 30*s, 8*s, 30*s);
    ctx.fillStyle = MAP.tree;
    ctx.beginPath();
    ctx.arc(t.x, gy - 46*s, 26*s, 0, Math.PI*2);
    ctx.arc(t.x - 20*s, gy - 32*s, 18*s, 0, Math.PI*2);
    ctx.arc(t.x + 20*s, gy - 32*s, 18*s, 0, Math.PI*2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.18)';
    ctx.beginPath();
    ctx.arc(t.x - 8*s, gy - 54*s, 12*s, 0, Math.PI*2);
    ctx.fill();
  }
}

function drawArcher(a, active){
  var S = CHAR_SCALE;
  var x = a.x, y = a.footY + (a.offY || 0);

  // 庆祝动作
  var bobY = 0, rot = 0;
  var kindIdx = (a.roleIdx || 0) % 5;
  if (a.cele && a.cele.t < a.cele.dur){
    var c = CELE[kindIdx];
    var ph = a.cele.t;
    bobY = -Math.abs(Math.sin(ph * c.bsp)) * c.bob;
    rot = c.spin ? Math.sin(ph * c.ssp) * c.spin : 0;
    if (kindIdx === 4) rot = ph * 7.2;
  }
  // 被击倒 → 躺一会儿 → 慢慢站起
  if (a.defeat){
    var dtf = a.defeat.t;
    var down;
    if (dtf < 0.55) down = dtf / 0.55;
    else if (dtf < 1.75) down = 1;
    else if (dtf < 2.55) down = 1 - (dtf - 1.75) / 0.8;
    else down = 0;
    rot = -a.dir * 1.35 * down;
    bobY = 12 * down;
    if (dtf > 2.55) rot += -a.dir * 0.05 * Math.sin(dtf * 2.4);
  }

  // 地面阴影
  ctx.save();
  ctx.translate(a.x, a.footY);
  ctx.fillStyle = 'rgba(0,0,0,' + (0.18 * (1 - Math.min(0.7, Math.abs(a.offY || 0) / 220))) + ')';
  ctx.beginPath();
  ctx.ellipse(0, 5, 30 * S - Math.min(12, Math.abs(a.offY || 0) * 0.06), 9 * S, 0, 0, Math.PI*2);
  ctx.fill();
  ctx.restore();

  ctx.save();
  var shx = 0, sq = 1;
  if (a.hitShake > 0){
    shx = (Math.random() - 0.5) * 13 * a.hitShake;
    sq = 1 + 0.1 * a.hitShake;
  }
  ctx.translate(x + shx, y + bobY);
  if (rot) ctx.rotate(rot);
  if (a.tilt) ctx.rotate(a.tilt);

  if (active){
    ctx.strokeStyle = 'rgba(255,255,255,.55)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(0, 5, 34 * S, 12 * S, 0, 0, Math.PI*2);
    ctx.stroke();
  }

  ctx.scale(a.dir * S / sq, S * sq);

  var pull = 0;
  if (active && state.aim) pull = state.aim.power;
  drawArcherArt(a, (a.roleIdx || 0) % 5, pull);

  ctx.restore();

  // 受击闪白
  if (a.hitFlash > 0){
    var fl = Math.min(1, a.hitFlash / 0.34);
    var cy2 = y + bobY - 52 * S;
    var rg2 = ctx.createRadialGradient(x, cy2, 6, x, cy2, 48 * S);
    rg2.addColorStop(0, 'rgba(255,255,255,' + (0.78 * fl) + ')');
    rg2.addColorStop(0.6, 'rgba(255,235,200,' + (0.34 * fl) + ')');
    rg2.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = rg2;
    ctx.beginPath();
    ctx.arc(x, cy2, 48 * S, 0, Math.PI * 2);
    ctx.fill();
  }
}

/* ---------- 角色美术 ---------- */
function drawArcherArt(a, kind, pull){
  var w = a.wpn || {type:'arrow'};

  /* 后层：披风 / 箭袋 */
  if (kind === 2 || kind === 4){
    ctx.fillStyle = a.accent;
    ctx.beginPath();
    ctx.moveTo(-12, -72);
    ctx.quadraticCurveTo(-42, -54, -30, -6);
    ctx.quadraticCurveTo(-18, -12, -8, -14);
    ctx.quadraticCurveTo(-16, -48, -4, -70);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.14)';
    ctx.beginPath();
    ctx.moveTo(-12, -72);
    ctx.quadraticCurveTo(-34, -54, -25, -14);
    ctx.lineTo(-17, -16);
    ctx.quadraticCurveTo(-24, -50, -10, -70);
    ctx.closePath();
    ctx.fill();
  }
  if (kind === 0){
    ctx.save();
    ctx.translate(-11, -60);
    ctx.rotate(-0.32);
    ctx.fillStyle = '#8a5a2b';
    rr(-7, -16, 14, 28, 6); ctx.fill();
    ctx.fillStyle = '#c9a227';
    rr(-7, -16, 14, 5, 3); ctx.fill();
    ctx.strokeStyle = '#e8eef7';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    for (var q=0;q<3;q++){
      ctx.beginPath();
      ctx.moveTo(-4 + q*4, -14);
      ctx.lineTo(-5 + q*4, -26);
      ctx.stroke();
    }
    ctx.fillStyle = '#ff9d3d';
    for (var q2=0;q2<3;q2++){
      ctx.beginPath();
      ctx.moveTo(-5 + q2*4, -27);
      ctx.lineTo(-9 + q2*4, -21);
      ctx.lineTo(-1 + q2*4, -22);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  /* 腿 */
  ctx.fillStyle = '#2b3550';
  rr(-13, -33, 11, 31, 5); ctx.fill();
  rr(3, -33, 11, 31, 5); ctx.fill();
  /* 靴子 */
  ctx.fillStyle = '#161e2e';
  rr(-18, -13, 18, 14, 5); ctx.fill();
  rr(2, -13, 18, 14, 5); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.18)';
  rr(-18, -13, 18, 4, 3); ctx.fill();
  rr(2, -13, 18, 4, 3); ctx.fill();

  /* 身体 */
  ctx.fillStyle = a.color;
  ctx.beginPath();
  ctx.moveTo(-16, -71);
  ctx.quadraticCurveTo(-20, -50, -16, -30);
  ctx.quadraticCurveTo(0, -26, 16, -30);
  ctx.quadraticCurveTo(20, -50, 16, -71);
  ctx.quadraticCurveTo(0, -77, -16, -71);
  ctx.closePath();
  ctx.fill();
  /* 衣摆阴影 */
  ctx.fillStyle = 'rgba(0,0,0,.10)';
  ctx.beginPath();
  ctx.moveTo(-16, -35);
  ctx.quadraticCurveTo(0, -31, 16, -35);
  ctx.lineTo(16, -30);
  ctx.quadraticCurveTo(0, -26, -16, -30);
  ctx.closePath();
  ctx.fill();
  /* 领口 */
  ctx.fillStyle = a.accent;
  ctx.beginPath();
  ctx.moveTo(-9, -73);
  ctx.lineTo(2, -62);
  ctx.lineTo(13, -73);
  ctx.quadraticCurveTo(2, -69, -9, -73);
  ctx.closePath();
  ctx.fill();
  /* 高光 */
  ctx.fillStyle = 'rgba(255,255,255,.22)';
  ctx.beginPath();
  ctx.moveTo(-12, -69);
  ctx.quadraticCurveTo(-15, -52, -12, -37);
  ctx.lineTo(-4, -37);
  ctx.quadraticCurveTo(-8, -53, -5, -69);
  ctx.closePath();
  ctx.fill();
  /* 腰带 */
  ctx.fillStyle = '#3a2a1a';
  rr(-17, -43, 34, 9, 4); ctx.fill();
  ctx.fillStyle = '#e6c34a';
  rr(-4, -42, 9, 7, 2); ctx.fill();

  /* 后臂 */
  ctx.strokeStyle = a.skin;
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-10, -66);
  ctx.quadraticCurveTo(-19, -57, -15, -46);
  ctx.stroke();

  /* 头 */
  ctx.fillStyle = a.skin;
  ctx.beginPath();
  ctx.ellipse(2, -88, 15, 16, 0, 0, Math.PI*2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(-12, -87, 3.4, 4.6, 0, 0, Math.PI*2);
  ctx.fill();
  /* 腮红 */
  ctx.fillStyle = 'rgba(255,120,120,.26)';
  ctx.beginPath();
  ctx.ellipse(10.5, -82, 4, 2.6, 0, 0, Math.PI*2);
  ctx.fill();
  /* 眼睛（受击时变成 X 眼） */
  if (a.hitFlash > 0){
    ctx.strokeStyle = '#22304a';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(2.2, -91.6); ctx.lineTo(7.8, -86.4); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(7.8, -91.6); ctx.lineTo(2.2, -86.4); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(9.2, -91.2); ctx.lineTo(14.4, -86.6); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(14.4, -91.2); ctx.lineTo(9.2, -86.6); ctx.stroke();
    ctx.fillStyle = '#8a3a2a';
    ctx.beginPath(); ctx.ellipse(8, -80.5, 3.4, 4, 0, 0, Math.PI*2); ctx.fill();
  } else {
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.ellipse(4, -89, 3.6, 4.2, 0, 0, Math.PI*2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(11, -89, 3.2, 4, 0, 0, Math.PI*2); ctx.fill();
  ctx.fillStyle = '#22304a';
  ctx.beginPath(); ctx.arc(5.2, -89, 2.2, 0, Math.PI*2); ctx.fill();
  ctx.beginPath(); ctx.arc(12, -89, 2, 0, Math.PI*2); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(6, -90.4, 0.9, 0, Math.PI*2); ctx.fill();
  ctx.beginPath(); ctx.arc(12.8, -90.4, 0.8, 0, Math.PI*2); ctx.fill();
  }
  /* 眉毛 */
  ctx.strokeStyle = '#5a4630';
  ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.moveTo(1.4, -94.6); ctx.lineTo(6.4, -95.6); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(8.6, -95.6); ctx.lineTo(13.4, -94.6); ctx.stroke();
  /* 嘴 */
  ctx.strokeStyle = '#b5603f';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(8, -82, 3.6, 0.2, Math.PI - 0.2);
  ctx.stroke();

  /* 头饰 */
  if (kind === 0){
    ctx.fillStyle = a.hat;
    ctx.beginPath();
    ctx.ellipse(2, -98, 17, 7, 0, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = '#2b6fd6';
    ctx.beginPath();
    ctx.moveTo(-14, -98);
    ctx.quadraticCurveTo(2, -113, 18, -98);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#7fe3a0';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(9, -104);
    ctx.quadraticCurveTo(23, -117, 30, -104);
    ctx.stroke();
  } else if (kind === 1){
    ctx.fillStyle = a.hat;
    rr(-13, -99, 30, 7, 3); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-13, -96);
    ctx.quadraticCurveTo(-27, -92, -25, -77);
    ctx.quadraticCurveTo(-18, -86, -11, -90);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffd35c';
    ctx.beginPath(); ctx.arc(11, -95.5, 2.4, 0, Math.PI*2); ctx.fill();
  } else if (kind === 2){
    ctx.fillStyle = a.hat;
    ctx.beginPath();
    ctx.moveTo(-14, -100);
    ctx.quadraticCurveTo(-7, -112, 3, -104);
    ctx.quadraticCurveTo(11, -114, 18, -100);
    ctx.quadraticCurveTo(4, -106, -14, -100);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#2b2b33';
    ctx.lineWidth = 3.2;
    ctx.beginPath(); ctx.arc(6, -100, 4.6, 0, Math.PI*2); ctx.stroke();
    ctx.beginPath(); ctx.arc(-4, -100, 4, 0, Math.PI*2); ctx.stroke();
    ctx.fillStyle = 'rgba(120,220,255,.72)';
    ctx.beginPath(); ctx.arc(6, -100, 3.2, 0, Math.PI*2); ctx.fill();
    ctx.beginPath(); ctx.arc(-4, -100, 2.8, 0, Math.PI*2); ctx.fill();
  } else if (kind === 3){
    ctx.fillStyle = a.hat;
    ctx.beginPath();
    ctx.moveTo(-17, -98);
    ctx.quadraticCurveTo(0, -128, 19, -98);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(1, -125, 4.2, 0, Math.PI*2); ctx.fill();
    ctx.fillStyle = a.accent;
    rr(-17, -102, 36, 6, 3); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(-9, -84);
    ctx.quadraticCurveTo(2, -64, 15, -84);
    ctx.quadraticCurveTo(4, -79, -9, -84);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#e6eef8';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-7, -95); ctx.lineTo(1, -96); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(7, -96); ctx.lineTo(14, -95); ctx.stroke();
  } else {
    ctx.fillStyle = a.hat;
    ctx.beginPath();
    ctx.moveTo(-14, -96);
    ctx.quadraticCurveTo(-21, -78, -14, -64);
    ctx.quadraticCurveTo(-9, -76, -9, -90);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-15, -96);
    ctx.quadraticCurveTo(0, -117, 19, -96);
    ctx.quadraticCurveTo(2, -104, -15, -96);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#fff3c4';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(-9, -100);
    ctx.quadraticCurveTo(2, -109, 13, -100);
    ctx.stroke();
  }

  /* 前臂 + 武器（庆祝时高举并摆动） */
  var celeOn = a.cele && a.cele.t < a.cele.dur;
  if (celeOn){
    ctx.save();
    ctx.translate(9, -66);
    ctx.rotate(-1.15 + Math.sin(a.cele.t * 7.5) * 0.24);
    ctx.translate(-9, 66);
  }
  if (w.type === 'arrow'){
    ctx.strokeStyle = '#8a5a2b';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(22, -98);
    ctx.quadraticCurveTo(47, -69, 22, -40);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,.85)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(22, -98);
    ctx.lineTo(22 - pull * 16, -69);
    ctx.lineTo(22, -40);
    ctx.stroke();
    if (pull > 0.05){
      ctx.strokeStyle = '#e8eef7';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(22 - pull * 16, -69);
      ctx.lineTo(40, -69);
      ctx.stroke();
    }
    ctx.strokeStyle = a.skin;
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(9, -66);
    ctx.lineTo(22 - pull * 10, -68);
    ctx.stroke();
  } else if (w.type === 'axe'){
    ctx.save();
    ctx.translate(24, -66);
    ctx.rotate(-0.35 + pull * 0.55);
    ctx.fillStyle = '#8a5a2b';
    rr(-3, -26, 6, 44, 3); ctx.fill();
    ctx.fillStyle = '#c3cddc';
    ctx.beginPath();
    ctx.moveTo(0, -26);
    ctx.quadraticCurveTo(-23, -18, -19, 2);
    ctx.quadraticCurveTo(-8, -6, 2, -8);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#7b8798';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = a.skin;
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(9, -66);
    ctx.lineTo(22, -70);
    ctx.stroke();
  } else if (w.type === 'bomb'){
    var bx = 24 - pull * 9, by = -74 - pull * 9;
    ctx.fillStyle = '#333a48';
    circle(bx, by, 11); ctx.fill();
    ctx.fillStyle = '#5a6478';
    circle(bx - 3.5, by - 3.5, 3.4); ctx.fill();
    ctx.strokeStyle = '#ffd35c';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(bx + 4, by - 10);
    ctx.quadraticCurveTo(bx + 11, by - 18, bx + 15, by - 13);
    ctx.stroke();
    ctx.strokeStyle = a.skin;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(9, -66);
    ctx.lineTo(bx - 6, by + 6);
    ctx.stroke();
  } else {
    ctx.save();
    ctx.translate(25, -64);
    ctx.rotate(-0.25 + pull * 0.5);
    ctx.fillStyle = '#8a5a2b';
    rr(-3, -20, 6, 42, 3); ctx.fill();
    ctx.fillStyle = '#b9c4d4';
    rr(-14, -30, 28, 16, 5); ctx.fill();
    ctx.strokeStyle = '#7b8798';
    ctx.lineWidth = 1.5;
    rr(-14, -30, 28, 16, 5); ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = a.skin;
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(9, -66);
    ctx.lineTo(23, -68);
    ctx.stroke();
  }
  if (celeOn) ctx.restore();
}

/* ---------- 投射物 ---------- */
function drawProjectile(p){
  if (!p) return;
  var w = p.weapon;
  ctx.save();
  // 尾迹
  if (p.trail.length > 1){
    ctx.beginPath();
    ctx.moveTo(p.trail[0].x, p.trail[0].y);
    for (var i=1;i<p.trail.length;i++) ctx.lineTo(p.trail[i].x, p.trail[i].y);
    ctx.strokeStyle = 'rgba(255,255,255,.55)';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  ctx.translate(p.x,p.y);
  if (w.type === 'arrow'){
    var ang = Math.atan2(p.vy, p.vx);
    ctx.rotate(ang);
    ctx.fillStyle = '#8a5a2b';
    ctx.fillRect(-18, -2, 30, 4);
    ctx.fillStyle = '#e8eef7';
    ctx.beginPath();
    ctx.moveTo(12, -7);
    ctx.lineTo(26, 0);
    ctx.lineTo(12, 7);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ff9d3d';
    ctx.beginPath();
    ctx.moveTo(-18, -6);
    ctx.lineTo(-26, 0);
    ctx.lineTo(-18, 6);
    ctx.closePath();
    ctx.fill();
  } else if (w.type === 'axe' || w.type === 'hammer'){
    ctx.rotate(p.spin);
    ctx.fillStyle = '#8a5a2b';
    ctx.fillRect(-3, -20, 6, 40);
    if (w.type === 'hammer'){
      ctx.fillStyle = '#b9c4d4';
      rr(-17, -30, 34, 20, 6); ctx.fill();
      ctx.strokeStyle = '#7b8798';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    } else {
      ctx.fillStyle = '#b9c4d4';
      ctx.beginPath();
      ctx.moveTo(-2, -20);
      ctx.quadraticCurveTo(-24, -14, -20, 2);
      ctx.quadraticCurveTo(-8, -4, 2, -6);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#7b8798';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  } else {
    ctx.rotate(p.spin * 0.5);
    ctx.fillStyle = '#333a48';
    circle(0, 0, w.r + 2); ctx.fill();
    ctx.fillStyle = '#4a5468';
    circle(-3, -3, 3.5); ctx.fill();
    ctx.strokeStyle = '#ffd35c';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, -w.r - 2);
    ctx.quadraticCurveTo(6, -w.r - 12, 12, -w.r - 8);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,220,90,' + (0.5 + 0.5*Math.sin(p.life*30)) + ')';
    circle(12, -w.r - 8, 4); ctx.fill();
  }
  ctx.restore();
}
function spawnHit(x, y, color, n){
  for (var i=0;i<n;i++){
    var ang = Math.random() * Math.PI * 2;
    var sp = 90 + Math.random() * 320;
    particles.push({
      x:x, y:y,
      vx:Math.cos(ang)*sp, vy:Math.sin(ang)*sp - 90,
      life:0.55 + Math.random()*0.35, max:0.9,
      color:color, r:2 + Math.random()*4
    });
  }
}
function drawParticles(){
  for (var i=0;i<particles.length;i++){
    var p = particles[i];
    ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
    ctx.fillStyle = p.color;
    circle(p.x, p.y, p.r);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}
function drawFloaters(){
  for (var i=0;i<floaters.length;i++){
    var f = floaters[i];
    ctx.globalAlpha = clamp(f.life / f.max, 0, 1);
    ctx.font = '900 30px "Noto Sans SC", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(0,0,0,.25)';
    ctx.fillText(f.text, f.x + 2, f.y + 2);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, f.x, f.y);
  }
  ctx.globalAlpha = 1;
  ctx.textAlign = 'left';
}
    function surface(w,h){
      const canvas=document.createElement('canvas');
      canvas.width=Math.ceil(w*CACHE_SCALE);canvas.height=Math.ceil(h*CACHE_SCALE);
      return canvas;
    }
    function paintSurface(canvas,draw){
      const previous=ctx;
      ctx=canvas.getContext('2d');
      ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,canvas.width,canvas.height);
      ctx.setTransform(CACHE_SCALE,0,0,CACHE_SCALE,0,0);
      try{draw();}finally{ctx=previous;}
    }
    function drawTile(index){
      const lo=index*TILE;
      if(!tiles[index])tiles[index]=surface(TILE,H+80);
      paintSurface(tiles[index],()=>{
        ctx.translate(-lo,0);
        const gradient=ctx.createLinearGradient(0,440,0,H);
        MAP.groundGrad.forEach((c,i)=>gradient.addColorStop(i/2,c));
        function edge(){
          ctx.beginPath();ctx.moveTo(lo,groundY(lo));
          for(const [x,y] of GROUND)if(x>lo&&x<lo+TILE)ctx.lineTo(x,y);
          ctx.lineTo(lo+TILE,groundY(lo+TILE));
        }
        edge();ctx.lineTo(lo+TILE,H+80);ctx.lineTo(lo,H+80);ctx.closePath();
        ctx.fillStyle=gradient;ctx.fill();
        edge();ctx.lineWidth=7;ctx.strokeStyle=MAP.edge;ctx.stroke();
        ctx.strokeStyle=MAP.tex;ctx.lineWidth=2;
        ctx.beginPath();
        for(let x=lo+13;x<lo+TILE;x+=30){
          const y=groundY(x);
          ctx.moveTo(x,y+16);ctx.lineTo(x+8,y+40);
        }
        ctx.stroke();
        const all=trees;
        trees=tileTrees[index];
        drawTrees();trees=all;
      });
    }
    function clear(){
      for(const buffer of tiles.concat([sky,city]))if(buffer)buffer.width=buffer.height=1;
      tiles=[];sky=city=null;mapIndex=-1;GROUND=null;dirtyTiles=0;
      particles=[];floaters=[];shake=0;winAt=0;dirty=true;
    }
    function terrain(index,heightMap){
      if(mapIndex!==index){
        clear();mapIndex=index;MAP=MAPS[index];clock=0;
        GROUND=MAP.ground.map((p,i)=>[p[0],heightMap[i]]);
        buildScenery();
        tileTrees.forEach((group,i)=>{
          group.length=0;
          for(const t of trees)if(t.x>=i*TILE+50&&t.x<(i+1)*TILE-50)group.push(t);
        });
        sky=surface(W,H);paintSurface(sky,()=>{drawSky();drawClouds(0);});
        city=surface(WORLD_W,H);paintSurface(city,drawCity);
        dirtyTiles=allTiles;
      }else{
        const patch=[];
        heightMap.forEach((y,i)=>{if(y!==GROUND[i][1])patch.push([i,y]);});
        changeTerrain(patch);
      }
      dirty=true;
    }
    function changeTerrain(patch){
      if(!patch.length)return;
      for(const [i,y] of patch){
        if(y===GROUND[i][1])continue;
        GROUND[i][1]=y;
        const lo=GROUND[Math.max(0,i-1)][0],hi=GROUND[Math.min(GROUND.length-1,i+1)][0];
        for(let k=Math.floor(lo/TILE);k<=Math.min(tileCount-1,Math.floor(hi/TILE));k++)dirtyTiles|=1<<k;
      }
      dirty=true;
    }
    function resize(){
      const rect=cv.getBoundingClientRect();
      const w=Math.round(rect.width),h=Math.round(rect.height);
      if(w<10||h<10||w===width&&h===height)return;
      width=cv.width=w;height=cv.height=h; // DPR 1 to bound backing memory on PAD.
      zoom=Math.max(h/H,w/2540);visible=w/zoom;
      cameraY=null;dirty=true;
    }
    function point(e){
      const r=cv.getBoundingClientRect();
      return [(e.clientX-r.left)/zoom,(e.clientY-r.top)/zoom];
    }
    function effect(e,quality){
      if(e.kind==='limit')return;
      const isHit=typeof e.damage==='number';
      const color=e.kind==='head'?'#ffd35c':e.kind==='blast'?'#ffb03a':isHit?'#ff5a5f':'#d98b5a';
      spawnHit(e.x,e.y,color,quality?(e.kind==='blast'?18:11):6);
      if(particles.length>64)particles.splice(0,particles.length-64);
      shake=e.kind==='head'||e.kind==='blast'?22:isHit?12:4;
      if(isHit){
        floaters.push({x:e.x,y:e.y-22,life:1.05,max:1.05,color,
          text:(e.kind==='head'?'爆头':e.kind==='leg'?'腿部':'身体')+' −'+e.damage});
        if(floaters.length>8)floaters.shift();
      }
      dirty=true;
    }
    function guide(aim,a,wind){
      const w=a.wpn,[vx,vy]=P.velocity(aim.angle,aim.power,a.dir,w);
      ctx.beginPath();ctx.moveTo(a.x,a.footY-P.AIM_OFFSET);ctx.setLineDash(dashGuide);
      for(let i=1;i<=18;i++){
        const t=i/22,x=a.x+vx*t+wind*90*t*t,y=a.footY-P.AIM_OFFSET+vy*t+D.GRAVITY*w.grav*.5*t*t;
        if(y>=groundY(x)&&ROLES[a.roleIdx].pk!=='ghost')break;
        ctx.lineTo(x,y);
      }
      ctx.strokeStyle='rgba(255,255,255,.85)';ctx.lineWidth=3.2;ctx.stroke();ctx.setLineDash(noDash);
    }
    function draw(scene,dt,aim,animate){
      if(!MAP||!width)return;
      const {players,projectiles,turn,winner,wind}=scene;
      const focus=players[winner>=0?winner:turn],p=Replay.cameraAnchor(scene),aiming=!p;
      const ideal=clamp((aiming?focus.x:p.x)-visible*.5,0,Math.max(0,WORLD_W-visible));
      const vHeight=height/zoom;
      const idealY=aiming?clamp(focus.footY-vHeight*.85,0,Math.max(0,H+80-vHeight)):
        clamp(p.y-vHeight*.5,-1700,Math.max(0,H+80-vHeight));
      if(cameraY===null)cameraY=idealY;
      const dy=idealY-cameraY;
      if(Math.abs(dy)>.7){cameraY+=dy*Math.min(1,dt*(aiming?10:12));dirty=true;}
      else if(dy){cameraY=idealY;dirty=true;}
      if(winner>=0)winAt+=dt;else winAt=0;
      if(winner<0||winAt>.55){
        const diff=ideal-camera;
        if(Math.abs(diff)>.8){
          camera+=diff*Math.min(1,dt*(projectiles.length?8:winner>=0?3:10));dirty=true;
        }else if(diff){camera=ideal;dirty=true;}
      }
      if(!dirty&&!animate&&!aim&&!particles.length&&!floaters.length&&!(winner>=0&&winAt<3.5))return;
      dirty=false;clock+=dt;shake=Math.max(0,shake-dt*70);
      let kept=0;
      for(const p of particles){
        p.life-=dt;
        if(p.life<=0)continue;
        p.vy+=dt*620;p.x+=p.vx*dt;p.y+=p.vy*dt;particles[kept++]=p;
      }
      particles.length=kept;kept=0;
      for(const f of floaters){f.life-=dt;if(f.life>0){f.y-=dt*46;floaters[kept++]=f;}}
      floaters.length=kept;
      for(let i=0;i<tileCount;i++){
        if((dirtyTiles&1<<i)&&i*TILE<camera+visible+4&&(i+1)*TILE>camera-4){
          drawTile(i);dirtyTiles&=~(1<<i);
        }
      }
      ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,width,height);
      ctx.drawImage(sky,0,0,width,height);
      const sx=shake?(Math.random()-.5)*shake*zoom:0;
      ctx.setTransform(zoom,0,0,zoom,-camera*zoom+sx,-cameraY*zoom);
      ctx.drawImage(city,0,0,WORLD_W,H);
      for(let i=0;i<tileCount;i++)if(tiles[i]&&i*TILE<camera+visible+4&&(i+1)*TILE>camera-4)
        ctx.drawImage(tiles[i],i*TILE,0,TILE,H+80);
      state.aim=aim;
      for(let i=0;i<players.length;i++){
        const a=players[i],r=ROLES[a.roleIdx],figure=cast[i];
        if(figure.roleIdx!==a.roleIdx)Object.assign(figure,r,{dir:i===0?1:-1,wpn:r.weapon});
        Object.assign(figure,a);
        cele[i].t=winAt-.85;defeat[i].t=winAt;
        figure.cele=winner===i&&winAt>=.85?cele[i]:null;
        figure.defeat=winner>=0&&winner!==i?defeat[i]:null;
        drawArcher(figure,winner<0&&i===turn);
      }
      if(aim)guide(aim,cast[turn],wind);
      for(const shot of projectiles)drawProjectile(shot);drawParticles();drawFloaters();
    }
    function dispose(){clear();cv.width=cv.height=1;width=height=0;}
    return {terrain,changeTerrain,resize,draw,effect,point,dispose,invalidate(){dirty=true;},resetCamera(x){camera=clamp(x-visible*.5,0,Math.max(0,WORLD_W-visible));dirty=true;}};
  }
  root.ArcherRenderer=Object.freeze({create});
})(globalThis,globalThis.ArcherData,globalThis.ArcherPhysics,globalThis.ArcherReplay);
