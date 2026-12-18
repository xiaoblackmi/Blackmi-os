// Use only offline, locally generated responses with this obsolete browser.
const assert=require('assert'),fs=require('fs'),cp=require('child_process'),puppeteer=require('puppeteer-core');
const mock=cp.spawn('build/host/server',[],{env:{...process.env,FRESH_BOARD:'1'},stdio:['pipe','pipe','inherit']});
const pending=[],errors=[],base='http://192.168.77.1';
require('readline').createInterface({input:mock.stdout}).on('line',line=>pending.shift()(JSON.parse(line)));
async function test(){
 const b=await puppeteer.launch({executablePath:process.env.BROWSER,args:['--disable-gpu','--disable-background-networking','--no-sandbox','--host-resolver-rules=MAP * ~NOTFOUND']});
 try {
  const page=await b.newPage();
  const offline=!!process.env.NO_UPLINK;
  console.log(await b.version());
  page.setDefaultTimeout(6000);
  await page.setRequestInterception(true);
  page.on('request',async r=>{
   const url=new URL(r.url());
   if(url.href==='http://entry.example.test/xxx')
    return r.respond({status:200,contentType:'text/html',body:'<a href="http://owner.example.test/start">Open</a>'});
   if(url.href==='https://example.org/'||url.href==='https://www.sparklight.cn/')return r.respond({status:200,contentType:'text/html',body:'<b id="destination">OK</b>'});
   if(url.origin!==base&&url.origin!=='http://owner.example.test'){errors.push(r.url());return r.abort()}
   const result=await new Promise(resolve=>{
    pending.push(resolve);
    mock.stdin.write(JSON.stringify({uri:url.pathname+url.search,host:url.host,key:r.headers()['x-admin-key']||'',body:r.postData()})+'\n')
   });
   const {status=200,body,...headers}=result;
   await r.respond({status,headers,body})
  });
  page.on('pageerror',e=>errors.push(String(e)));
  page.on('dialog',d=>d.accept());
  const click=s=>page.click(s),type=(s,v)=>page.type(s,v),wait=s=>page.waitForSelector(s,{visible:true});
  const layout=async name=>{
   await page.waitForSelector('#toast',{hidden:true});
   await page.evaluate(()=>window.scrollTo(0,0));
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name+' overflow');
   if (offline && name!=='overview')return;
   if (offline)name='offline';
   await page.screenshot({path:'build/host/'+name+'.png',fullPage:true});
  };
  await page.setViewport({width:834,height:360});
  await page.goto(base+'/admin');await layout('login');
  assert(await page.$eval('footer',e=>e.textContent.includes('V1.0.2')));
  assert.equal(await page.$$eval('a[target="_blank"]',a=>a.length),0);
  await type('#key','bad');await click('#login button');await wait('#toast');
  assert(await page.$eval('#app',e=>e.hidden));
  await page.$eval('#key',e=>e.value='');
  await type('#key','0123456789abcdef'.repeat(2));await click('#login button');await wait('#net div');
  await page.waitForSelector('#toast',{hidden:true});await layout('overview');
  assert.equal(await page.$eval('#health',el=>el.textContent),offline?'上游离线':'已获 IP');
  await click('#tabs button:nth-child(2)');await click('#scan');await wait('#scanlist button');
  await click('#scanlist button');assert.equal(await page.$eval('#ssid',e=>e.value),'Lab');
  await click('#sta .primary');await click('#ap .primary');
  await click('#tabs button:nth-child(3)');await click('#add');
  await type('#name','Demo');await type('#url','https://example.org/');
  await click('summary');await type('#host','go.example.org');await type('#path','/start');
  await click('#consent');
  await page.$eval('#edit .primary',b=>{b.click();b.click()});
  await wait('.entry:last-child');
  await page.waitForFunction('document.querySelectorAll(".entry").length===2');
  await click('.entry:last-child button:first-child');await page.waitForFunction(msg=>document.querySelector('#diag').textContent.includes(msg),{},offline?'上游未就绪':'DNS');
  await click('.entry:last-child button:nth-child(2)');await type('#name','Test');await click('#consent');await click('#edit .primary');
  await page.waitForFunction('document.querySelector("#sites").textContent.includes("DemoTest")');
  await click('.entry:last-child button:nth-child(3)');await page.waitForFunction('document.querySelector(".entry:last-child b").textContent.includes("停用")');
  await click('.entry:last-child button:nth-child(3)');await page.waitForFunction('document.querySelector(".entry:last-child b").textContent==="DemoTest"');
  await layout('catalog');
  await page.setViewport({width:375,height:667});await layout('mobile');
  await page.setViewport({width:834,height:360});
  // A cooperating origin links to a dedicated HTTP host routed to this gateway.
  const live=await page.evaluate(async base=>{
    const response=await fetch('/api/site',{method:'POST',headers:{'X-Admin-Key':'0123456789abcdef'.repeat(2)},
       body:JSON.stringify({id:16,enabled:1,authorized:1,name:'Navigation',url:base+'/',host:'owner.example.test',path:'/start'})});
    return response.status
  },base);
  assert.equal(live,200);
  await page.goto('http://entry.example.test/xxx');
  await Promise.all([page.waitForNavigation(),click('a')]);
  assert.equal(page.url(),base+'/');await wait('a');await layout('navigation');
  await page.setViewport({width:960,height:600});await layout('wide');
  assert.equal(await page.$$eval('a',as=>as.length),2);
  assert.equal(await page.$eval('a:nth-child(2)',e=>e.href),'https://example.org/');
  assert.equal(await page.$eval('a',e=>e.href),'https://www.sparklight.cn/');
  await Promise.all([page.waitForNavigation(),click('a')]);await wait('#destination');
  assert.equal(page.url(),'https://www.sparklight.cn/');
  await page.goto(base+'/admin');await type('#key','0123456789abcdef'.repeat(2));await click('#login button');await wait('#net div');
  await click('#tabs button:nth-child(3)');await wait('.entry');
  await click('.entry:first-child button:last-child');
  await page.waitForFunction('document.querySelectorAll(".entry").length===2');
  await page.goto('http://owner.example.test/start');await wait('a');
  assert.equal(await page.$eval('a',e=>e.href),'https://example.org/');
  await Promise.all([page.waitForNavigation(),click('a')]);await wait('#destination');
  console.log('Controlled entry -> owner HTTP 302 -> navigation -> SparkLight URL and Example URL passed (offline fixtures)');
  await page.goto(base+'/admin');await type('#key','0123456789abcdef'.repeat(2));await click('#login button');await wait('#net div');
  await click('#tabs button:nth-child(3)');await wait('.entry');
  await click('.entry:last-child button:last-child');await page.waitForFunction('document.querySelectorAll(".entry").length===1');
  await click('.entry button:last-child');
  await page.waitForFunction('document.querySelector("#sites").textContent.includes("暂无")');
  await click('#tabs button:first-child');
  await click('#rotate');
  await page.waitForFunction('document.querySelector("#toast").textContent.includes("已更换管理密钥")');
  const [current,old]=await page.evaluate(async()=>{
   const c=await api('status');
   const stale=await fetch('/api/status',{headers:{'X-Admin-Key':'0123456789abcdef'.repeat(2)}});
   return [c.online,stale.status];
  });
  assert.equal(current,offline?0:1);assert.equal(old,401);
  assert.deepEqual(errors,[]);console.log('UI checks passed with '+(offline?'offline':'online')+' uplink fixture')
 }finally{await b.close()}
}
test().catch(e=>{console.error(e,errors);process.exitCode=1}).finally(()=>mock.stdin.end());
