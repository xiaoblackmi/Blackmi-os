'use strict';
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'../..');
const base=path.join(root,'client/Blackmi_OS_V3.4_AI_Arena_RC2.html');
const output=path.join(root,'labs/Blackmi_Runtime_Lab.html');
function section(text,from,to){
  const a=text.indexOf(from),b=text.indexOf(to,a+from.length);
  if(a<0||b<0)throw Error('Missing V3.4 source markers');
  return text.slice(a,b);
}
function build(){
  const source=fs.readFileSync(base,'utf8');
  const scripts=Array.from(source.matchAll(/<script>([\s\S]*?)<\/script>/g),part=>part[1]);
  const shell=scripts.find(script=>script.includes('/* Blackmi App Framework 1.0'));
  const codec=scripts.find(script=>script.includes('var PadQRModules='));
  const values={
    ai:source.match(/<meta name="AIGC"[^>]+>/)[0],
    framework:section(shell,'/* Blackmi App Framework 1.0','/* Local compatibility monitor'),
    qr:section(codec,'/* Bundled QRCode encoder','/* PAD LAB QR decoder'),
    core:fs.readFileSync(path.join(__dirname,'core.js'),'utf8'),
    lab:fs.readFileSync(path.join(__dirname,'lab.js'),'utf8')
  };
  return fs.readFileSync(path.join(__dirname,'lab.html'),'utf8').replace(/<!-- (ai|framework|qr|core|lab) -->/g,(_,name)=>values[name]);
}
if(require.main===module)fs.writeFileSync(process.argv[2]||output,build());
module.exports={build,base,output,section};
