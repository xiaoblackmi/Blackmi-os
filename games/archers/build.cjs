'use strict';
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {Script}=require('node:vm');
const base=path.join(__dirname,'../../client/Blackmi_OS_V3.4_RC2_CopyClarity.html');
const release=path.join(__dirname,'../../client/Blackmi_OS_V3.4.1_Archers_RC2.html');
const baseBlob='081d2ba95063100461e47a7426a02d813b6359aa';
const modules=['data.js','physics.js','ai.js','rules.js','replay.js','renderer.js','ui.js','register.js'];
const read=file=>fs.readFileSync(path.join(__dirname,file),'utf8');
const oldVersion='name="blackmi-version" content="3.4"';
const newVersion='name="blackmi-version" content="3.4.1"';
const oldEdition="APP_EDITION='AI Arena RC2 · 文案说明版'";
const newEdition="APP_EDITION='Archers RC2 · 弓箭手们'";
function original(){
  const bytes=fs.readFileSync(base);
  const blob=crypto.createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
  if(blob!==baseBlob)throw Error('Copy Clarity base blob mismatch: '+blob);
  return bytes.toString('utf8');
}
function extension(){
  const info=read('source-aigc.json').trim();
  if(/['<>]/.test(info))throw Error('Invalid AIGC provenance metadata');
  JSON.parse(info);
  const scripts=modules.map(file=>{
    const code=read(file);
    if(/<\/?script|<!--/i.test(code))throw Error('Unsafe inline script: '+file);
    new Script(code,{filename:file});
    return '<script>\n'+code+'</script>';
  }).join('\n');
  return '\n<!-- BLACKMI ARCHERS START -->\n<meta name="blackmi-archers-aigc" content=\''+info+
    '\'>\n<style>\n'+read('style.css')+'</style>\n'+scripts+'\n<!-- BLACKMI ARCHERS END -->\n';
}
function render(){
  const html=original();
  for(const mark of [oldVersion,oldEdition,'</body></html>']){
    if(html.split(mark).length!==2)throw Error('Missing unique build marker '+mark);
  }
  return html.replace(oldVersion,newVersion).replace(oldEdition,newEdition).replace('</body></html>',()=>extension()+'</body></html>');
}
function build(output=release){
  fs.writeFileSync(output,render(),{flag:'wx'});return output;
}
if(require.main===module){
  try{console.log(build(process.argv[2]));}
  catch(error){console.error(error.message);process.exitCode=1;}
}
module.exports={base,release,baseBlob,build,extension,render,oldVersion,newVersion,oldEdition,newEdition};
