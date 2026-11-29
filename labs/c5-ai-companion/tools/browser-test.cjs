'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const puppeteer = require(process.env.PUPPETEER_PATH || 'puppeteer-core');
const file = pathToFileURL(path.join(__dirname, '../pad-phase0.html')).href;

async function simulate(browser, width, height) {
  const page = await browser.newPage();
  const failures = [], requests = [];
  page.on('pageerror', error => failures.push(error.message));
  page.on('request', request => { if (/^https?:/.test(request.url())) requests.push(request.url()); });
  try {
    await page.setViewport({width, height, deviceScaleFactor: 2, hasTouch: true, isLandscape: true});
    await page.evaluateOnNewDocument(() => {
      const fingerprint = Array(32).fill('AB').join(':');
      const sdp = 'v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n' +
        'a=fingerprint:sha-256 ' + fingerprint + '\r\na=candidate:1 1 UDP 123 192.0.2.4 7000 typ host\r\n';
      window.testSdp = sdp;
      let peer;
      window.labPeer = () => peer;
      window.RTCPeerConnection = class {
        constructor(config) {
          this.config = config;
          this.iceGatheringState = 'new';
          this.signalingState = 'stable';
          peer = this;
        }
        createDataChannel(label, options) {
          const dc = {label, ordered: options.ordered, bufferedAmount: 0, readyState: 'connecting', frames: [],
            close() { this.readyState = 'closed'; if (this.onclose) this.onclose(); },
            send(data) {
              this.frames.push(data);
              if (data.startsWith('E:')) setTimeout(() => {
                if (this.readyState === 'open') this.onmessage({data: window.corruptEcho ? data + 'x' : data});
              }, 5);
            }};
          return this.dc = dc;
        }
        async createOffer() { return {type:'offer', sdp}; }
        async setLocalDescription(desc) {
          this.localDescription = desc;
          this.signalingState = 'have-local-offer';
          this.iceGatheringState = 'complete';
          this.onicegatheringstatechange();
        }
        async setRemoteDescription() {
          this.signalingState = 'stable';
          this.dc.readyState = 'open';
          this.dc.onopen();
        }
        close() { this.closed = true; }
      };
    });
    await page.goto(file);
    await page.tap('#start');
    await page.waitForFunction(() => document.querySelector('#offer').value.length > 0);
    assert.deepEqual(await page.evaluate(() => [labPeer().config.iceServers, labPeer().dc.label, labPeer().dc.ordered]),
      [[], 'blackmi-c5-phase0', true]);
    await page.$eval('#answer', el => {el.value = '{"type":"answer","sdp":"malformed"}';});
    await page.tap('#apply');
    await page.waitForFunction(() => /应答文件无效/.test(document.querySelector('#events').textContent));
    await page.$eval('#answer', el => {el.value = JSON.stringify({type:'answer',sdp:testSdp});});
    await page.tap('#apply');
    await page.waitForFunction(() => !document.querySelector('#send').disabled);
    await page.tap('#burst');
    await page.waitForFunction(() => /20\/20/.test(document.querySelector('#summary').textContent));
    const bytes = await page.evaluate(() => labPeer().dc.frames.map(x => new TextEncoder().encode(x).length));
    assert.equal(bytes.length, 20);
    assert.equal(Math.max(...bytes), 765);
    await page.evaluate(() => labPeer().dc.onmessage({data:'B:00000001:C5 beacon'}));
    assert.equal(await page.evaluate(() => labPeer().dc.frames.slice(-1)[0]), 'A:00000001:');
    await page.evaluate(() => {window.corruptEcho = true;});
    await page.tap('#send');
    await page.waitForFunction(() => /回显内容或序号不符/.test(document.querySelector('#events').textContent));
    await page.tap('#close');
    assert.equal(await page.evaluate(() => labPeer().closed && !document.querySelector('#offer').value), true);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.deepEqual(failures, []);
    assert.deepEqual(requests, []);
    console.log(JSON.stringify({test:'mock DataChannel',width,height,echoes:20,maxBytes:765,beacon:true,
      badAnswer:true,corruptEcho:true,cleanup:true,externalRequests:requests.length,pageErrors:failures.length}));
  } finally { await page.close(); }
}

async function nativeProbe(browser) {
  const page = await browser.newPage();
  try {
    await page.goto(file);
    await page.tap('#start');
    try {
      await page.waitForFunction(() => /等待 C5|缺少候选|超时|失败/.test(document.querySelector('#status').textContent),
        {timeout:17000});
    } catch (error) {
      if (error.name !== 'TimeoutError') throw error;
    }
    const verdict = await page.evaluate(() => {
      const text = document.querySelector('#offer').value;
      const sdp = text ? JSON.parse(text).sdp : '';
      const rows = sdp.match(/^a=candidate:.*$/mg) || [];
      return {status: document.querySelector('#status').textContent, candidates:rows.length,
        mdns:rows.filter(x => /\.local(?=\s)/i.test(x)).length};
    });
    console.log(JSON.stringify({test:'native offer only', ...verdict}));
  } finally { await page.close(); }
}

(async () => {
  const browser = await puppeteer.launch({executablePath: process.env.CHROMIUM_PATH,
    args:['--no-sandbox','--disable-gpu','--single-process','--no-zygote']});
  try {
    console.log(await browser.version());
    await simulate(browser, 834, 360);
    await simulate(browser, 960, 600);
    if (process.argv.includes('--native-offer')) await nativeProbe(browser);
  } finally { await browser.close(); }
})().catch(e => {console.error(e);process.exitCode=1;});
