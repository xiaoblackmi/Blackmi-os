// ESP Workspace uses MessageChannel so replies from concurrent transports
// never share an event handler or expose credentials to this document.
(function(){
  if(parent===window)return;
  const el=(tag,label)=>{const node=document.createElement(tag);node.textContent=label||'';return node};
  const button=el('button','热点联机'),panel=el('section');
  button.id='espLan';
  button.style.cssText='position:fixed;top:0;left:44%;z-index:2000000;padding:6px 12px;border-radius:8px;background:#194e92;color:white';
  panel.style.cssText='position:fixed;top:34px;left:18%;width:64%;max-height:78%;overflow:auto;z-index:2000000;padding:14px;background:white;color:#162942;border-radius:12px;border:1px solid #8698b3';
  panel.hidden=true;
  const nick=el('input');nick.placeholder='昵称';nick.maxLength=18;nick.value='玩家';
  nick.style.cssText='color:#162942;background:white;border:1px solid #aaa;height:36px;padding:6px';
  panel.append(nick);
  document.body.append(button,panel);
  function rpc(target,data,ms){
    return new Promise((resolve,reject)=>{
      const ch=new MessageChannel();
      const timeout=setTimeout(()=>{ch.port1.close();reject(Error('信令超时'))},ms);
      ch.port1.onmessage=e=>{
        clearTimeout(timeout);ch.port1.close();
        if(e.data.error)reject(Error(e.data.error));else resolve(e.data);
      };
      target.postMessage(data,'*',[ch.port2]);
    });
  }
  function hex(n){return Array.from(crypto.getRandomValues(new Uint8Array(n)),x=>('0'+x.toString(16)).slice(-2)).join('')}
  function make(kind,title){
    const row=el('div'),rooms=el('span'),info=el('div');
    row.id=kind;
    const key=hex(16),game=kind==='game321';
    let room='',role='',name='',seq='',since=0,failed=0,processing=false,timer=0,established=false,retries=0;
    function add(parent,label,fn){
      const b=el('button',label);
      b.style.cssText='padding:8px;margin:4px;min-height:40px;background:#e6efff;color:#164983;border-radius:8px';
      b.onclick=()=>task(fn);
      parent.appendChild(b);return b;
    }
    async function local(op,code){
      if(game)return window.espGame(op,name,code);
      if(!coreFrame)openApp('messages');
      if(!coreReady){
        for(let n=0;n<50&&!coreReady;n++)await new Promise(done=>setTimeout(done,100));
        if(!coreReady)throw Error('聊天未就绪');
      }
      return rpc(coreFrame.contentWindow,{bridge:'esp-chat25',op,name,code},18000);
    }
    async function send(op,code){
      const lan=[op,kind,key,room,seq,code||''].join('|');
      const result=await rpc(parent,{lan},7500);
      const parts=result.split('|');
      if(['invalid','gone','full','stale','network'].includes(parts[0]))throw Error('信令 '+parts[0]);
      return parts;
    }
    async function start(id){
      if(role)return;
      if(id&&(await local('status')).role)throw Error('请先退出当前连接');
      name=nick.value.trim()||'玩家';
      room=id||hex(6);seq='';since=0;
      if(!id)await local('create');
      try{await send(id?'join':'create')}
      catch(e){if(!id)await local('leave');throw e}
      role=id?'guest':'host';rooms.textContent='';
      info.textContent=id?'排队中':'已创建 '+room.slice(-5);
      if(id)since=Date.now();
    }
    async function stop(){
      if(role){
        try{await send('leave')}catch(e){}
        await local('leave');
      }
      role='';seq='';established=false;retries=0;info.textContent='已离开';
    }
    async function discover(){
      if(role||panel.hidden)return;
      const list=await send('list');
      rooms.textContent='';
      for(const id of list.slice(1))add(rooms,'加入 '+id.slice(-5),()=>start(id));
      info.textContent=list.length>1?'发现 '+(list.length-1)+' 个房间':'暂无房间';
    }
    async function poll(){
      if(!role)return discover();
      const status=await local('status');
      if(role==='guest'&&status.ready){
        established=true;info.textContent='已连接 · '+status.count+' 人';return;
      }
      if(role==='guest'&&established&&!status.role&&status.state!=='disconnected'){
        await stop();return;
      }
      if(role==='guest'&&(established||Date.now()-since>(seq?30000:120000))){
        established=false;
        if(++retries>2){await stop();throw Error('DataChannel 连接失败')}
        try{await send('leave')}catch(e){}
        await local('leave');role='';await start(room);return;
      }
      if(role==='host'&&status.role!=='host'){await stop();return}
      // Host has already taken the answer. Await the original DataChannel
      // handshake locally rather than polling a reclaimed transaction.
      if(role==='guest'&&seq)return;
      const [op,id,code]=await send('poll');
      if(role==='host'){
        info.textContent='房间 '+room.slice(-5)+' · '+status.count+' 人';
        if(seq&&(id!==seq||Date.now()-since>30000)){
          if(status.pending)await local('cancel');
          if(id===seq)await send('done');
          seq='';return;
        }
        if(op==='join'&&!status.pending){
          seq=id;since=Date.now();
          const result=await local('offer');
          await send('offer',result.code);
        }else if(op==='answer'&&seq===id){
          await local('accept',code);
          await send('done');seq='';
        }
      }else if(op==='offer'){
        since=Date.now();
        const answer=await local('answer',code);
        seq=id;await send('answer',answer.code);
        info.textContent='等待 DataChannel';
      }
    }
    let deferred=null;
    async function task(fn){
      if(processing){if(fn!==poll)deferred=fn;return;}
      clearTimeout(timer);processing=true;
      try{await fn();failed=0}
      catch(e){
        info.textContent=e.message;
        if(++failed>3&&role){await stop();info.textContent=e.message+' · 可重新加入'}
      }finally{
        processing=false;create.hidden=!!role;leave.hidden=!role;
        if(deferred){const next=deferred;deferred=null;task(next)}
        else if(role||!panel.hidden)timer=setTimeout(()=>task(poll),failed?Math.min(8000,1000*failed):!role?3000:established?5000:1000);
      }
    }
    row.append(el('strong',title));
    const create=add(row,'创建',()=>start('')),leave=add(row,'离开',stop);
    leave.hidden=true;
    add(row,'打开',()=>{panel.hidden=true;window.BlackmiDesktop.launch(game?'game-center':'messages')});
    row.append(rooms,info);panel.append(row);
    return ()=>task(poll);
  }
  const check=[make('chat25','聊天'),make('game321','游戏')];
  button.onclick=()=>{panel.hidden=!panel.hidden;if(!panel.hidden)check.forEach(fn=>fn())};
})();
