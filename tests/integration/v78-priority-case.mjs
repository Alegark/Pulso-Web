import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {deflateSync} from 'node:zlib';
import {build} from 'vite';
import {chromium,webkit} from 'playwright-core';
import {createTestWorkspace} from './test-workspace.mjs';
function png(color){const table=Array.from({length:256},(_,n)=>{for(let k=0;k<8;k++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0;});function chunk(s,d){const n=Buffer.from(s),l=Buffer.alloc(4);l.writeUInt32BE(d.length);let c=0xffffffff;for(const x of Buffer.concat([n,d]))c=table[(c^x)&255]^(c>>>8);const crc=Buffer.alloc(4);crc.writeUInt32BE((c^0xffffffff)>>>0);return Buffer.concat([l,n,d,crc]);}const h=Buffer.alloc(13);h.writeUInt32BE(2,0);h.writeUInt32BE(2,4);h[8]=8;h[9]=6;const row=Buffer.from([0,...color,...color]);return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',h),chunk('IDAT',deflateSync(Buffer.concat([row,row]))),chunk('IEND',Buffer.alloc(0))]);}
const ws=await createTestWorkspace('v78-priority'),out=resolve(ws.dir,'fixture'),green=png([20,200,70,255]),blue=png([20,60,230,255]);let server;
try{
 await build({configFile:false,define:{'process.env.NODE_ENV':'"production"'},logLevel:'silent',build:{outDir:out,lib:{entry:resolve('tests/integration/v78-priority-fixture.jsx'),formats:['es'],fileName:()=> 'fixture.js'},rollupOptions:{output:{inlineDynamicImports:true}}}});
 const js=await readFile(resolve(out,'fixture.js'));let imageRequests=0;
 server=createServer((req,res)=>{const path=new URL(req.url,'http://localhost').pathname;if(path==='/fixture.js'){res.writeHead(200,{'content-type':'application/javascript'});return res.end(js);}if(path==='/__artwork/manual.png'){res.writeHead(200,{'content-type':'image/png'});return res.end(blue);}if(path==='/catalog/artwork'){imageRequests++;res.writeHead(200,{'content-type':'image/png'});return res.end(green);}if(path==='/catalog-config.json'){res.writeHead(200,{'content-type':'application/json'});return res.end(JSON.stringify({version:1,itunes:true,artwork:true}));}res.writeHead(200,{'content-type':'text/html'});res.end('<div id="root"></div><script type="module" src="/fixture.js"></script>');});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin=`http://127.0.0.1:${server.address().port}`;
 for(const [engine,launcher] of [['chromium',chromium],['webkit',webkit]]){
  const browser=engine==='chromium'?await launcher.launch({headless:true,executablePath:'/usr/bin/chromium',chromiumSandbox:true}):null;const context=browser?await browser.newContext({serviceWorkers:'block'}):await launcher.launchPersistentContext(resolve(ws.dir,'profile-webkit'),{headless:true,serviceWorkers:'block'});let page;
  try{
   await context.route(/^https?:\/\//,r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(String(e)));await page.goto(origin);await page.waitForFunction(()=>!!window.v78Priority,undefined,{timeout:5000}).catch(()=>{throw Error('fixture: '+errors.join('; '));});await page.evaluate(()=>window.v78Priority.seed());
   const before=imageRequests;assert.equal(await page.evaluate(()=>window.v78Priority.prefetchManual()),0,'manual visible y oculta no disparan precarga');
   await page.evaluate(()=>window.v78Priority.render());
   async function color(selector){return page.locator(selector).evaluate(img=>{const c=document.createElement('canvas');c.width=c.height=1;const ctx=c.getContext('2d');ctx.drawImage(img,0,0,1,1);return [...ctx.getImageData(0,0,1,1).data];});}
   await page.waitForFunction(()=>{const i=document.querySelector('.embedded img');if(!i?.complete||!i.naturalWidth)return false;const c=document.createElement('canvas');c.width=c.height=1;const x=c.getContext('2d');x.drawImage(i,0,0,1,1);return x.getImageData(0,0,1,1).data[1]===200;},{},{timeout:20000});
   assert.deepEqual(await color('.embedded img'),[20,200,70,255]);await page.locator('.manual img').waitFor();assert.deepEqual(await color('.manual img'),[20,60,230,255]);assert.equal(await page.locator('.hidden img').count(),0);assert.equal(imageRequests-before,1);
   assert.equal(await page.evaluate(async()=>{const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('pulso-web-cache-v1');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});try{return await new Promise(resolve=>{const r=db.transaction('artwork').objectStore('artwork').getAll();r.onsuccess=()=>resolve(r.result.some(row=>row.artworkKey.includes('/v78/1/')));});}finally{db.close();}}),true,'la portada oficial queda guardada en T26');
   await page.evaluate(()=>{Object.defineProperty(navigator,'onLine',{value:false,configurable:true});window.v78Priority.render(true);});
   await page.waitForFunction(()=>{const i=document.querySelector('.embedded img');if(!i?.complete||!i.naturalWidth)return false;const c=document.createElement('canvas');c.width=c.height=1;const x=c.getContext('2d');x.drawImage(i,0,0,1,1);return x.getImageData(0,0,1,1).data[2]===230;},{},{timeout:10000});
   assert.deepEqual(await color('.embedded img'),[20,60,230,255]);assert.equal(imageRequests-before,1,'fallback offline sin red');console.log(`${engine}: prioridad y fallback offline PASS`);
  }finally{await context.close();await browser?.close();}
 }
}finally{if(server)await new Promise(resolve=>server.close(resolve));await ws.cleanup();}
