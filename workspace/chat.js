// Keep the opaque srcdoc boundary. Only the shell can request a pairing.
window.addEventListener('message', async function(e){
  if(e.source!==parent||!e.data||e.data.bridge!=='esp-chat25'||e.ports.length!==1)return;
  const port=e.ports[0],m=e.data;
  try{
    let code='';
    if(m.op==='create')room.create('ESP 聊天',m.name);
    if(m.op==='offer')code=T.encode(await room.offer());
    if(m.op==='answer')code=T.encode(await room.join(T.parse(m.code),m.name));
    if(m.op==='accept')await room.accept(T.parse(m.code));
    if(m.op==='cancel')room.cancel();
    if(m.op==='leave')room.leave();
    port.postMessage({code,state:room.state,role:room.role,ready:room.ready(),pending:!!room.pendingInvite,count:room.live.length});
  }catch(err){port.postMessage({error:err.message})}
  finally{port.close()}
});
