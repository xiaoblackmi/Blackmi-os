root.espGame=async function(op,name,code){
  if(op==='create')service.create(name);
  if(op==='offer')await service.offer();
  if(op==='answer'||op==='accept')await service.importCode(code,name);
  if(op==='cancel'&&service.pending)service.pending.close('配对取消');
  if(op==='leave')service.leave();
  if((op==='offer'||op==='answer')&&!service.code)throw Error(service.error||'ICE 失败');
  return {role:service.role,code:service.code,ready:!!service.me,pending:!!service.pending,count:service.players.length};
};
