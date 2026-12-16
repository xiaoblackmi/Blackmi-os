// Use only offline, locally generated responses with this obsolete browser.
const assert=require('assert'),fs=require('fs'),cp=require('child_process'),puppeteer=require('puppeteer-core');
const mock=cp.spawn('build/host/server',[],{stdio:['pipe','pipe','inherit']});
const pending=[],errors=[],base='http://192.168.77.1';
require('readline').createInterface({input:mock.stdout}).on('line',line=>pending.shift()(JSON.parse(line)));
async function test(){
 const b=await puppeteer.launch({executablePath:process.env.BROWSER,args:['--disable-gpu','--disable-background-networking','--no-sandbox','--host-resolver-rules=MAP * ~NOTFOUND']});
 try {
  const page=await b.newPage();
  console.log(await b.version());
  page.setDefaultTimeout(6000);
  await page.setRequestInterception(true);
  page.on('request',async r=>{
   const url=new URL(r.url());
   if(url.origin!==base){errors.push(r.url());return r.abort()}
   const result=await new Promise(resolve=>{
    pending.push(resolve);
    mock.stdin.write(JSON.stringify({uri:url.pathname,host:url.host,key:r.headers()['x-admin-key']||'',body:r.postData()})+'\n')
   });
   const {status=200,body,...headers}=result;
   await r.respond({status,headers,body})
  });
  page.on('pageerror',e=>errors.push(String(e)));
  page.on('dialog',d=>d.accept());
  const click=s=>page.click(s),type=(s,v)=>page.type(s,v),wait=s=>page.waitForSelector(s,{visible:true});
  const layout=async name=>{
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name+' overflow');
   await page.screenshot({path:'build/host/'+name+'.png',fullPage:true});
  };
  await page.setViewport({width:834,height:360});
  await page.goto(base+'/admin');await layout('login');
  await type('#key','bad');await click('#login button');await wait('#toast');
  assert(await page.$eval('#app',e=>e.hidden));
  await page.$eval('#key',e=>e.value='');
  await type('#key','0123456789abcdef'.repeat(2));await click('#login button');await wait('#net div');
  await page.waitForSelector('#toast',{hidden:true});await layout('overview');
  await click('#tabs button:nth-child(2)');await click('#scan');await wait('#scanlist button');
  await click('#scanlist button');assert.equal(await page.$eval('#ssid',e=>e.value),'Lab');
  await click('#sta .primary');await click('#ap .primary');
  await click('#tabs button:nth-child(3)');await click('#add');
  await type('#name','Demo');await type('#url','https://example.org/');
  await click('summary');await type('#host','go.example.org');await type('#path','/start');
  await click('#consent');await click('#edit .primary');await wait('.entry');
  await click('.entry button:first-child');await page.waitForFunction('document.querySelector("#diag").textContent.includes("DNS")');
  await click('.entry button:nth-child(2)');await type('#name','Test');await click('#consent');await click('#edit .primary');
  await page.waitForFunction('document.querySelector("#sites").textContent.includes("DemoTest")');
  await click('.entry button:nth-child(3)');await page.waitForFunction('document.querySelector(".entry b").textContent.includes("停用")');
  await click('.entry button:nth-child(3)');await page.waitForFunction('document.querySelector(".entry b").textContent==="DemoTest"');
  await layout('catalog');
  await page.setViewport({width:375,height:667});await layout('mobile');
  await page.setViewport({width:834,height:360});
  await page.goto(base+'/');await wait('a');await layout('navigation');
  assert.equal(await page.$eval('a',e=>e.href),'https://example.org/');
  await page.goto(base+'/admin');await type('#key','0123456789abcdef'.repeat(2));await click('#login button');await wait('#net div');
  await click('#tabs button:nth-child(3)');await wait('.entry');await click('.entry button:last-child');
  await page.waitForFunction('document.querySelector("#sites").textContent.includes("暂无")');
  assert.deepEqual(errors,[]);console.log('UI checks passed')
 }finally{await b.close()}
}
test().catch(e=>{console.error(e,errors);process.exitCode=1}).finally(()=>mock.stdin.end());
