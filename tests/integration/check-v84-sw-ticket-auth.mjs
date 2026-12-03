import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {resolve} from 'node:path';
import {build} from 'esbuild';
import {chromium,webkit} from 'playwright-core';
import {chromiumPath} from '../../scripts/chromium-path.mjs';
import {createTestWorkspace} from './test-workspace.mjs';

const workspace=await createTestWorkspace('v84-sw-ticket-auth');
const cases=[];
let server;
try{
 const options={bundle:true,format:'esm',write:false};
 const [sw,pageBundle]=await Promise.all([
  build({...options,entryPoints:['src/service-worker/sw.ts'],define:{SHELL_FILES:'[]'}}),
  build({...options,stdin:{resolveDir:process.cwd(),contents:`
   export {startLocalSourcePreparation} from './src/playback/transport.ts';
   export {bindPlaybackOwner} from './src/playback/owner-binding.ts';
   export {openDatabase,committed} from './src/storage/database.ts';
  `}}),
 ]);
 server=createServer((request,response)=>{
  const bundle=request.url==='/sw.js'?sw:request.url==='/test.js'?pageBundle:null;
  if(bundle)response.writeHead(200,{'Content-Type':'text/javascript'}).end(bundle.outputFiles[0].contents);
  else response.writeHead(200,{'Content-Type':'text/html'}).end('<title>Local audio integration test</title>');
 });
 await new Promise((done,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',done);});
 const origin='http://127.0.0.1:'+server.address().port;
 for(const engine of ['chromium','webkit']){
  let browser,context;
  try{
   if(engine==='chromium'){
    browser=await chromium.launch({executablePath:chromiumPath,chromiumSandbox:true,headless:true});
    context=await browser.newContext();
   }else context=await webkit.launchPersistentContext(resolve(workspace.dir,'webkit'),{headless:true});
   const owner=await context.newPage(),peer=await context.newPage();
   await owner.goto(origin);
   const result=await owner.evaluate(async()=>{
    const {openDatabase,committed,startLocalSourcePreparation}=await import('/test.js');
    const wav=new Uint8Array(16_044),header=new DataView(wav.buffer);
    for(const [offset,word] of [[0,'RIFF'],[8,'WAVE'],[12,'fmt '],[36,'data']])wav.set(new TextEncoder().encode(word),offset);
    for(const [offset,value] of [[4,wav.length-8],[16,16],[24,8000],[28,16000],[40,wav.length-44]])header.setUint32(offset,value,true);
    for(const [offset,value] of [[20,1],[22,1],[32,2],[34,16]])header.setUint16(offset,value,true);
    const id=crypto.randomUUID(),storageKey=crypto.randomUUID();
    const sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',wav)),b=>b.toString(16).padStart(2,'0')).join('');
    const asset={id,storageKey,backend:'idb',sha256,bytes:wav.length,mime:'audio/wav',state:'complete',namespace:'local',revision:1,chunkSize:65536,chunks:1,retention:'kept'};
    const db=await openDatabase();
    const tx=db.transaction(['assets','chunks'],'readwrite'),done=committed(tx);
    tx.objectStore('assets').put(asset,id);tx.objectStore('chunks').put(wav,[storageKey,0]);await done;db.close();
    await navigator.serviceWorker.register('/sw.js',{type:'module'});
    if(!navigator.serviceWorker.controller)await new Promise(resolve=>navigator.serviceWorker.addEventListener('controllerchange',resolve,{once:true}));
    const ownerProof='pulso-web:local:owner:'+crypto.randomUUID();
    await new Promise(resolve=>{
     void navigator.locks.request('pulso-web:local:playback',()=>navigator.locks.request(ownerProof,()=>new Promise(()=>resolve())));
    });
    const abort=new AbortController();
    const prepared=await startLocalSourcePreparation([asset],ownerProof,{signal:abort.signal,deadlineAt:performance.now()+10_000,current:()=>true,verifyOnRead:true,reserveBlob:()=>null}).result;
    if(prepared.kind!=='prepared')throw Error(JSON.stringify(prepared));
    const url=prepared.prepared.bundle.sources[0].url;
    const lockClientId=(await navigator.locks.query()).held.find(lock=>lock.name===ownerProof).clientId;
    const audio=document.createElement('audio');audio.controls=true;audio.src=url;document.body.append(audio);
    const response=await fetch(url,{headers:{Range:'bytes=0-3'}});
    return {asset,ownerProof,lockClientId,url,status:response.status,header:await response.text()};
   });
   assert.equal(result.status,206);assert.equal(result.header,'RIFF');
   await owner.locator('audio').evaluate(audio=>{
    audio.addEventListener('playing',()=>{audio.dataset.played='yes';},{once:true});
   });
   // Use a trusted click so autoplay policy is exercised in each engine.
   await owner.evaluate(()=>{const button=document.createElement('button');button.textContent='Play';button.onclick=()=>{void document.querySelector('audio').play();};document.body.append(button);});
   await owner.getByRole('button',{name:'Play',exact:true}).click({timeout:5000});
   await owner.waitForSelector('audio[data-played="yes"]',{timeout:5000});
   await peer.goto(origin);
   const denied=await peer.evaluate(async({asset,ownerProof,lockClientId,url})=>{
    const {bindPlaybackOwner}=await import('/test.js');
    const bound=await bindPlaybackOwner(navigator.serviceWorker.controller,ownerProof,()=>true).then(()=>true,()=>false);
    const rpc=message=>new Promise((resolve,reject)=>{
     const channel=new MessageChannel(),timer=setTimeout(()=>reject(Error('ticket response timeout')),5000);
     channel.port1.onmessage=event=>{clearTimeout(timer);channel.port1.close();resolve(event.data.status);};
     navigator.serviceWorker.controller.postMessage({version:1,ownerProof,...message},[channel.port2]);
    });
    const mint=await rpc({type:'fixture-tickets',lockClientId,assetIds:[asset.id]});
    const pin=await rpc({type:'pinned-local-sources',requestId:crypto.randomUUID(),expected:[asset],tokens:[crypto.randomUUID()]});
    return {bound,mint,pin,read:(await fetch(url)).status};
   },result);
   assert.deepEqual(denied,{bound:false,mint:403,pin:403,read:403});
   cases.push({engine,passed:true});
  }catch(error){cases.push({engine,passed:false,error:error.message});}
  finally{try{await context?.close();}finally{await browser?.close();}}
 }
}finally{
 try{if(server?.listening)await new Promise((done,reject)=>server.close(error=>error?reject(error):done()));}
 finally{await workspace.cleanup();}
}
console.log(JSON.stringify(cases));
if(cases.length!==2||cases.some(result=>!result.passed))process.exitCode=1;
