// Chromium + WebKit exercise of T36 against the real app, local assets and SW.
// Media Session and ended are TESTONLY browser shims; this is not iOS acceptance.
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,readdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {build,preview} from 'vite';
import tailwindcss from '@tailwindcss/vite';
import {chromium,webkit} from 'playwright-core';
import {createTestWorkspace} from './test-workspace.mjs';
import {installRequiredAccountFixture} from './required-account-fixture.mjs';
import {backgroundCases,faultWorker,runBackgroundCase} from './v73-background-cases.mjs';

const background=process.argv.includes('--v73');
const ws=await createTestWorkspace(background?'v73-background':'v71-lockscreen-continuity');
const report={project:'Pulso-Web',requirement:background?'T38':'T36',environment:'Chromium + WebKit Linux, local app/SW, TESTONLY MediaSession shim and ended event',cases:[],external:[],errors:[],expectedEvents:[],cleanup:null};
const samples=['Aurora.mp3','Camino.mp3'].map(name=>readFile(resolve('public/samples',name)));
const [aurora,camino]=await Promise.all(samples);
const audioFiles=[aurora,camino,background?await readFile(resolve('public/fixtures/C.mp3')):aurora];
const seed=resolve(ws.dir,'seed.html'),out=resolve(ws.dir,'bundle');
let server,browser;
const waitVisible=(page,selector)=>page.locator(selector).first().waitFor({state:'visible'});

function fixtureIds(){return {
 accountId:'11111111-1111-4111-8111-111111111111',
 tracks:audioFiles.map((bytes,index)=>({id:randomUUID(),assetId:randomUUID(),accountId:'11111111-1111-4111-8111-111111111111',title:`T36 ${['Aurora','Camino','Retorno'][index]}`,artist:'Prueba sintética',album:'Continuidad T36',duration:16.56,favorite:false,revision:1,createdAt:`2026-11-29T00:00:0${index}.000Z`,manualOverrides:{},audioFingerprint:{algorithm:'sha256',sha256:createHash('sha256').update(bytes).digest('hex'),bytes:bytes.length}})),
};}

async function seedPage(page,fixture,backend){
 const tracks=fixture.tracks.map((track,index)=>({track,bytes:[...audioFiles[index]],backend:backend??(index===1?'opfs':'idb')}));
 const failure=await page.evaluate(async({accountId,tracks})=>{
  let stage='setup';
  try{
  localStorage.setItem('pulso:setup:v1:'+accountId,'complete');
  const request=value=>new Promise((resolve,reject)=>{value.onsuccess=()=>resolve(value.result);value.onerror=()=>reject(value.error);});
  stage='open-idb';
  const opening=indexedDB.open('pulso-web-local-v1',2);opening.onupgradeneeded=()=>{for(const name of ['assets','chunks','jobs','tickets','settings','tracks','playlists'])if(!opening.result.objectStoreNames.contains(name))opening.result.createObjectStore(name);};
  const database=await request(opening);
  try{
   const assets=tracks.map(({track,bytes,backend})=>({id:track.assetId,storageKey:crypto.randomUUID(),namespace:'local',backend,bytes:bytes.length,sha256:track.audioFingerprint.sha256,mime:'audio/mpeg',chunks:Math.ceil(bytes.length/65536),chunkSize:65536,state:'complete',revision:1,retention:'kept'}));
   stage='write-opfs';const worker=new Worker('/file-worker.js');
   try{for(let index=0;index<assets.length;index++)if(assets[index].backend==='opfs')await new Promise((resolve,reject)=>{worker.onmessage=event=>event.data.ok?resolve():reject(Error(event.data.error));worker.onerror=reject;const bytes=new Uint8Array(tracks[index].bytes);worker.postMessage({key:assets[index].storageKey,bytes},[bytes.buffer]);});}finally{worker.terminate();}
   const entries=tracks.map(({track},index)=>({id:`v71-entry-${index}`,trackId:track.id}));
   stage='write-idb';
   await new Promise((resolve,reject)=>{const tx=database.transaction(['assets','chunks','tracks','playlists','settings'],'readwrite');
    tracks.forEach(({track,bytes,backend},index)=>{const value=new Uint8Array(bytes),asset=assets[index];tx.objectStore('assets').put(asset,asset.id);tx.objectStore('tracks').put(track,track.id);if(backend==='idb')for(let offset=0;offset<value.length;offset+=65536)tx.objectStore('chunks').put(value.slice(offset,offset+65536),[asset.storageKey,offset/65536]);});
    tx.objectStore('playlists').put({id:'v71-list',name:'T36 continuidad',revision:1,accountId,entries},'v71-list');
    tx.objectStore('settings').put({version:1,entries,currentEntryId:entries[0].id,position:0,repeat:'off',shuffleOrder:null},'library-playback');
    tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);tx.onerror=()=>reject(tx.error);
   });
   sessionStorage.setItem('v71-fixture',JSON.stringify({tracks:tracks.map(({track})=>track),assets,entries}));
  }finally{database.close();}
  stage='write-test-session';
  const telegramOpen=indexedDB.open('pulso-web-telegram-session-v1',1);telegramOpen.onupgradeneeded=()=>telegramOpen.result.createObjectStore('authorization');
  const telegram=await request(telegramOpen);try{await new Promise((resolve,reject)=>{const tx=telegram.transaction('authorization','readwrite');tx.objectStore('authorization').put('TESTONLY_OFFLINE_SETUP','session');tx.objectStore('authorization').put(crypto.randomUUID(),'epoch');tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});}finally{telegram.close();}
  return null;
  }catch(error){return `${stage}: ${error instanceof Error?error.name:''} ${String(error)}`;}
 },{accountId:fixture.accountId,tracks});
 if(failure)throw Error(failure);
}

function instrument(scenario){
 const log=window.__v71={audios:[],calls:[],playing:[],playingBindCounts:[],bindings:[],positions:[],playbackStates:[],sourceChanges:[],prewarm:[],prewarmDrained:[],queueWrites:[],external:[],forceEnded:false};
 if(scenario){
  const NativeWorker=window.Worker;
  window.Worker=class extends NativeWorker{
   constructor(url,options){
    if(new URL(url,location.href).pathname.startsWith('/assets/session.worker-'))throw new DOMException('TESTONLY offline Telegram','NetworkError');
    super(url,options);
   }
  };
 }
 let state='none',visibility='visible',testNow=Date.now();const NativeMetadata=window.MediaMetadata;
 Date.now=()=>testNow;
 window.__v71.tick=ms=>{testNow+=ms;};
 window.__v71.setVisibility=value=>{visibility=value;document.dispatchEvent(new Event('visibilitychange'));};
 const session={metadata:null,handlers:Object.create(null),setActionHandler(action,handler){this.handlers[action]=handler;log.bindings.push({action,handler:handler!==null});},setPositionState(value){log.positions.push(value===undefined?null:{...value});}};
 Object.defineProperty(session,'playbackState',{configurable:true,get:()=>state,set:value=>{state=value;log.playbackStates.push(value);}});
 try{Object.defineProperty(Navigator.prototype,'mediaSession',{configurable:true,get:()=>session});}catch{Object.defineProperty(navigator,'mediaSession',{configurable:true,value:session});}
 window.MediaMetadata=class{constructor(value){Object.assign(this,value);}};window.__v71.session=session;
 Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>visibility});
 const nativeFetch=window.fetch.bind(window);
 window.fetch=async(input,init={})=>{
  const url=String(input instanceof Request?input.url:input),headers=new Headers(init.headers??(input instanceof Request?input.headers:undefined));
  const rangeProbe=url.includes('/_pulso/media/')&&headers.get('Range')==='bytes=0-1';
  const prewarm=rangeProbe&&!!init.signal;
  const tagged=prewarm&&scenario==='B03-second-track-503';
  if(tagged)headers.set('X-Test-Prewarm','1');
  if(prewarm)log.pendingPrewarm=(log.pendingPrewarm??0)+1;
  const settle=()=>{if(prewarm)log.pendingPrewarm--;};
  let response;
  try{response=await nativeFetch(input,tagged?{...init,headers}:init);}catch(error){settle();throw error;}
  if(rangeProbe){
   const hadSignal=!!init.signal;log.prewarm.push({url,status:response.status,length:response.headers.get('content-length'),range:headers.get('Range'),cache:init.cache??null,credentials:init.credentials??null,hadSignal,signal:init.signal??null});
   if(hadSignal){const read=response.arrayBuffer.bind(response);response.arrayBuffer=async()=>{
    if(scenario==='B01-early-prewarm'&&log.prewarm.length===1)await new Promise(resolve=>{log.releasePrewarm=resolve;});
    try{const value=await read();log.prewarmDrained.push(url);return value;}
    finally{if(response.status===206)settle();}
   };}
  }
  if(response.status!==206)settle();
  return response;
 };
 const put=IDBObjectStore.prototype.put;
 IDBObjectStore.prototype.put=function(...args){if(this.name==='settings')log.queueWrites.push({at:Date.now(),key:String(args[1]??'')});return put.apply(this,args);};
 const NativeAudio=window.Audio;
 window.Audio=function(...args){
  const audio=new NativeAudio(...args);log.audios.push(audio);
  for(const name of ['play','pause','load']){const original=audio[name].bind(audio);audio[name]=(...values)=>{log.calls.push({name,src:audio.src,error:audio.error?.code??null,networkState:audio.networkState,readyState:audio.readyState,paused:audio.paused});return original(...values);};}
  let proto=Object.getPrototypeOf(audio),srcDescriptor,endedDescriptor;
  while(proto&&(!srcDescriptor||!endedDescriptor)){srcDescriptor??=Object.getOwnPropertyDescriptor(proto,'src');endedDescriptor??=Object.getOwnPropertyDescriptor(proto,'ended');proto=Object.getPrototypeOf(proto);}
  if(srcDescriptor?.get&&srcDescriptor.set)Object.defineProperty(audio,'src',{configurable:true,get:()=>srcDescriptor.get.call(audio),set:value=>{srcDescriptor.set.call(audio,value);if(Object.hasOwn(audio,'error'))delete audio.error;log.sourceChanges.push({src:audio.src,state:session.playbackState});}});
  if(endedDescriptor?.get)Object.defineProperty(audio,'ended',{configurable:true,get:()=>log.forceEnded?true:endedDescriptor.get.call(audio)});
  const play=audio.play.bind(audio);audio.play=(...values)=>{
   log.playbackAtPlay.push(session.playbackState);
   if(log.rejectPlay){log.denied=(log.denied??0)+1;return Promise.reject(new DOMException('TESTONLY', 'NotAllowedError'));}
   return play(...values);
  };
  if(scenario)audio.addEventListener('timeupdate',event=>{if(visibility==='hidden')event.stopImmediatePropagation();},true);
  audio.addEventListener('playing',()=>{log.playing.push(audio.currentSrc||audio.src);log.playingBindCounts.push({before:log.bindings.length});queueMicrotask(()=>log.playingBindCounts.at(-1).after=log.bindings.length);});
  window.__v71.finishCurrent=()=>{log.forceEnded=true;try{audio.dispatchEvent(new Event('ended'));}finally{log.forceEnded=false;}};
  window.__v71.audio=audio;return audio;
 };
 window.Audio.prototype=NativeAudio.prototype;
 window.__v71.playbackAtPlay=[];
 void NativeMetadata;
}

async function makeBundle(){
 await writeFile(seed,'<!doctype html><meta charset="utf-8"><title>T36 seed</title>');
 await build({configFile:false,plugins:[tailwindcss()],logLevel:'error',build:{outDir:out,rolldownOptions:{input:{main:resolve('index.html'),seed}}}});
 const shellFiles=['/','/index.html','/seed.html',...(await readdir(resolve(out,'assets'))).map(name=>`/assets/${name}`)];
 await build({configFile:false,plugins:background?[faultWorker]:[],define:{SHELL_FILES:JSON.stringify(shellFiles)},logLevel:'error',build:{emptyOutDir:false,outDir:out,lib:{entry:'src/service-worker/sw.ts',formats:['es'],fileName:()=> 'sw.js'}}});
 await writeFile(resolve(out,'file-worker.js'),`onmessage=async({data:{key,bytes}})=>{try{const root=await navigator.storage.getDirectory(),directory=await root.getDirectoryHandle('pulso-assets-v1',{create:true}),file=await directory.getFileHandle(key,{create:true});if(typeof file.createWritable==='function'){const writer=await file.createWritable();await writer.write(bytes);await writer.close();}else{const writer=await file.createSyncAccessHandle();try{writer.truncate(0);if(writer.write(bytes,{at:0})!==bytes.length)throw Error('short OPFS write');writer.flush();}finally{writer.close();}}postMessage({ok:true});}catch(error){postMessage({ok:false,error:String(error)});}};`);
 server=await preview({configFile:false,build:{outDir:out},preview:{host:'127.0.0.1',port:0}});
 return `http://127.0.0.1:${server.httpServer.address().port}`;
}

async function runEngine(engine,launcher,origin,scenario,backend){
 let context;
 const proxy={server:'http://127.0.0.1:9',bypass:'127.0.0.1,localhost'};
 if(engine==='chromium'){browser=await launcher.launch({headless:true,executablePath:'/usr/bin/chromium',chromiumSandbox:true,proxy});context=await browser.newContext({viewport:{width:390,height:844}});}
 else{context=await launcher.launchPersistentContext(resolve(ws.dir,['profile',engine,backend,scenario].filter(Boolean).join('-')),{headless:true,viewport:{width:390,height:844},proxy});}
 const outside=[];context.setDefaultTimeout(20000);
 let stage='route',expectCorruptError=false;
 try{
  await context.route('**/*',route=>{const url=new URL(route.request().url());if(url.origin===origin||['blob:','data:'].includes(url.protocol))return route.continue();if(url.origin==='https://itunes.apple.com')return route.fulfill({json:{resultCount:0,results:[]}});if(url.origin==='https://lrclib.net')return route.fulfill({json:[]});outside.push(url.origin);return route.abort();});
  await installRequiredAccountFixture(context,origin);
  if(engine==='webkit')await context.addInitScript(()=>{
   const user={id:'11111111-1111-4111-8111-111111111111',name:'Persona TESTONLY',email:'fixture@example.test',emailVerified:true};
   let library={accountId:user.id,revision:null,document:{version:1,tracks:[],playlists:[]}};const nativeFetch=window.fetch.bind(window);
   window.fetch=async(input,init={})=>{
    const url=new URL(input instanceof Request?input.url:String(input),location.href),method=init.method??(input instanceof Request?input.method:'GET');
    const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json','cache-control':'no-store'}});
    if(url.origin===location.origin&&url.pathname==='/account-config.json')return json({version:1,enabled:true,google:false});
    if(url.origin===location.origin&&url.pathname==='/api/account-auth/get-session'){const now=new Date().toISOString();return json({user,session:{id:'TESTONLY',token:'TESTONLY',userId:user.id,expiresAt:new Date(Date.now()+3600000).toISOString(),createdAt:now,updatedAt:now}});}
    if(url.origin===location.origin&&url.pathname==='/api/account-profile')return json({accountId:user.id,telegramPhone:null,revision:null});
    if(url.origin===location.origin&&url.pathname==='/api/account-library'){
     if(method==='PUT'){
      const body=init.body??(input instanceof Request?await input.clone().text():'{}'),value=typeof body==='string'?JSON.parse(body):body;
      if(value.accountId!==user.id||value.revision!==library.revision)return json({code:'LIBRARY_CHANGED'},409);
      library={accountId:user.id,revision:(library.revision??0)+1,document:value.document};
     }
     return json(library);
    }
    return nativeFetch(input,init);
   };
  });
  await context.addInitScript(instrument,scenario);
  const page=context.pages()[0]??await context.newPage();page.on('pageerror',error=>{
   const message=`${error.name}: ${error.message}`;
   if(expectCorruptError&&message.includes('local-corrupt')){report.expectedEvents.push(`${engine}: controlled corrupt-source read rejected by SW`);return;}
   report.errors.push(`${engine}/${backend??'mixed'}/${stage}: ${message.slice(0,220)}`);
  });
  stage='seed';await page.goto(`${origin}/seed.html`);const fixture=fixtureIds();await seedPage(page,fixture,backend);stage='app-start';await page.goto(origin);
  await page.locator('.shell-nav').waitFor();await page.waitForFunction(()=>!!navigator.serviceWorker?.controller,undefined,{timeout:20000});
  await page.getByRole('status').filter({hasText:'Cola lista y pausada.'}).waitFor({timeout:20000});
  if(scenario==='B06-persisted-trace'){
   await page.getByRole('button',{name:'Configuración',exact:true}).click();
   await page.getByRole('button',{name:'Herramientas',exact:true}).click();
   await page.getByText('Diagnóstico técnico',{exact:true}).click();
   await page.getByRole('checkbox',{name:'Activar diagnóstico de esta sesión'}).check();
   await page.getByRole('button',{name:'Cerrar configuración',exact:true}).click();
  }
  await page.locator('.shell-nav').getByRole('button',{name:'Biblioteca',exact:true}).click();
  await page.getByRole('button',{name:'Playlists',exact:true}).click();
  await page.locator('.library-grid').getByRole('button',{name:/^T36 continuidad\b/}).click();
  stage='select-track';if(scenario)await page.evaluate(()=>window.__v71.setVisibility('hidden'));
  await page.getByRole('button',{name:'Escuchar T36 Aurora',exact:true}).click();
  await page.waitForFunction(()=>window.__v71.audios.length===1&&window.__v71.audio.readyState>=1&&window.__v71.audio.duration>16);
  await page.waitForFunction(()=>window.__v71.playing.length>=1,{timeout:20000});
  if(scenario){stage=scenario;await runBackgroundCase(page,scenario,fixture);assert.deepEqual(outside,[]);return;}
  const initial=await page.evaluate(()=>({audios:window.__v71.audios.length,hidden:window.__v71.audio.hidden,playsinline:window.__v71.audio.hasAttribute('playsinline'),attached:document.body.contains(window.__v71.audio),duration:window.__v71.audio.duration,playbackAtPlay:window.__v71.playbackAtPlay[0],seekbackward:window.__v71.session.handlers.seekbackward===null,seekforward:window.__v71.session.handlers.seekforward===null}));
  assert.equal(initial.audios,1);assert.equal(initial.hidden,true);assert.equal(initial.playsinline,true);assert.equal(initial.attached,true);assert.ok(initial.duration>16);assert.equal(initial.playbackAtPlay,'playing');
  assert.equal(initial.seekbackward,true);assert.equal(initial.seekforward,true);
  const reinstall=await page.evaluate(()=>{const before=window.__v71.bindings.length;window.__v71.audio.dispatchEvent(new Event('playing'));return {before,after:window.__v71.bindings.length,playing:window.__v71.session.playbackState};});
  assert.ok(reinstall.after>reinstall.before,`playing reinstala handlers: ${JSON.stringify(reinstall)}`);assert.equal(reinstall.playing,'playing');
  const playingBeforeTransition=await page.evaluate(()=>window.__v71.playing.length);
  await page.evaluate(()=>{const audio=window.__v71.audio;audio.defaultPlaybackRate=.5;audio.playbackRate=.5;audio.currentTime=6;audio.dispatchEvent(new Event('timeupdate'));});
  await page.waitForFunction(()=>window.__v71.prewarmDrained.length>=1,{timeout:10000});
  await page.waitForTimeout(100);
  const firstWarm=await page.evaluate(()=>window.__v71.prewarm[0]);
  assert.equal(firstWarm.status,206);assert.ok(Number(firstWarm.length)>=1&&Number(firstWarm.length)<=64);assert.equal(firstWarm.range,'bytes=0-1');assert.equal(firstWarm.cache,'no-store');assert.equal(firstWarm.credentials,'same-origin');assert.equal(firstWarm.hadSignal,true);
  const beforeTransition=await page.evaluate(()=>({pauses:window.__v71.calls.filter(x=>x.name==='pause').length,loads:window.__v71.calls.filter(x=>x.name==='load').length,plays:window.__v71.calls.filter(x=>x.name==='play').length}));
  const transition=await page.evaluate(()=>{window.__v71.finishCurrent();return {src:window.__v71.audio.src,state:window.__v71.session.playbackState,sourceState:window.__v71.sourceChanges.at(-1)?.state};});
  assert.equal(transition.src,firstWarm.url,JSON.stringify({firstWarm:firstWarm.url,transition:transition.src,prewarms:await page.evaluate(()=>window.__v71.prewarm.map(item=>({url:item.url,status:item.status,aborted:item.signal?.aborted}))),calls:await page.evaluate(()=>window.__v71.calls)}));assert.equal(transition.state,'playing');assert.equal(transition.sourceState,'playing');
  await page.locator('.mini-player__title').filter({hasText:'T36 Camino'}).waitFor();await page.evaluate(()=>{const audio=window.__v71.audio;audio.playbackRate=.5;});await page.waitForFunction(n=>window.__v71.playing.length>n,playingBeforeTransition,{timeout:20000});
  const afterTransition=await page.evaluate(()=>({pauses:window.__v71.calls.filter(x=>x.name==='pause').length,loads:window.__v71.calls.filter(x=>x.name==='load').length,plays:window.__v71.calls.filter(x=>x.name==='play').length,binds:window.__v71.playingBindCounts,positionCalls:window.__v71.positions}));
  assert.equal(afterTransition.pauses,beforeTransition.pauses,JSON.stringify({beforeTransition,afterTransition:{pauses:afterTransition.pauses,loads:afterTransition.loads,plays:afterTransition.plays}}));assert.equal(afterTransition.loads,beforeTransition.loads,JSON.stringify({beforeTransition,afterTransition:{pauses:afterTransition.pauses,loads:afterTransition.loads,plays:afterTransition.plays}}));assert.equal(afterTransition.plays,beforeTransition.plays+1,JSON.stringify({beforeTransition,afterTransition:{plays:afterTransition.plays}}));
  assert.ok(afterTransition.binds.length>=2,'se observaron eventos playing para las entradas reproducidas');
  assert.ok(afterTransition.positionCalls.some(value=>value&&value.duration>16));

  // Position updates are throttled to one per second; visible restoration never calls play().
  const positionThrottle=await page.evaluate(()=>{const audio=window.__v71.audio,log=window.__v71;log.setVisibility('visible');const start=log.positions.length;log.tick(999);audio.currentTime=6.2;audio.dispatchEvent(new Event('timeupdate'));const under=log.positions.length;log.tick(1);audio.currentTime=6.3;audio.dispatchEvent(new Event('timeupdate'));return {start,under,after:log.positions.length};});
  assert.equal(positionThrottle.under,positionThrottle.start);assert.equal(positionThrottle.after,positionThrottle.start+1,JSON.stringify(positionThrottle));
  await page.waitForFunction(()=>window.__v71.prewarmDrained.length>=2,{timeout:10000});
  const discarded=await page.evaluate(()=>({url:window.__v71.prewarm.at(-1).url}));

  // Hidden save is immediate; further progress writes wait 15 seconds.
  await page.waitForTimeout(450);
  const hiddenBefore=await page.evaluate(()=>window.__v71.queueWrites.length);await page.evaluate(()=>window.__v71.setVisibility('hidden'));
  await page.waitForFunction(n=>window.__v71.queueWrites.length>n,hiddenBefore);await page.waitForTimeout(100);
  const hiddenSaved=await page.evaluate(()=>window.__v71.queueWrites.length);
  await page.evaluate(()=>{window.__v71.tick(14999);window.__v71.audio.dispatchEvent(new Event('timeupdate'));});await page.waitForTimeout(50);
  const before15s=await page.evaluate(()=>window.__v71.queueWrites.length);
  await page.evaluate(()=>{window.__v71.tick(1);window.__v71.audio.dispatchEvent(new Event('timeupdate'));});
  await page.waitForFunction(n=>window.__v71.queueWrites.length>n,before15s);assert.equal(before15s,hiddenSaved);
  const playCalls=await page.evaluate(()=>window.__v71.calls.filter(x=>x.name==='play').length);await page.evaluate(()=>window.__v71.setVisibility('visible'));
  assert.equal(await page.evaluate(()=>window.__v71.calls.filter(x=>x.name==='play').length),playCalls);

  // The 'play' action rebuilds a broken paused pipeline and restores its position.
  const beforeRecovery=await page.evaluate(()=>({time:window.__v71.audio.currentTime,playing:window.__v71.playing.length}));
  await page.evaluate(()=>{window.__v71.session.handlers.pause?.({});});
  assert.equal(await page.evaluate(()=>window.__v71.prewarm.at(-1).signal.aborted),true);
  await page.evaluate(()=>{const audio=window.__v71.audio;Object.defineProperty(audio,'error',{configurable:true,value:{code:2}});window.__v71.session.handlers.play?.({});});
  await page.waitForFunction(n=>window.__v71.playing.length>n,beforeRecovery.playing,{timeout:15000});
  const afterRecovery=await page.evaluate(()=>({time:window.__v71.audio.currentTime,paused:window.__v71.audio.paused,active:window.__v71.session.playbackState}));
  assert.ok(Math.abs(afterRecovery.time-beforeRecovery.time)<2,`posición ${beforeRecovery.time} -> ${afterRecovery.time}`);assert.equal(afterRecovery.paused,false);assert.equal(afterRecovery.active,'playing');

  // C is IDB-backed. Pause aborts its ready prewarm; a fresh selection hits the damaged bytes and returns 409.
  stage='corrupt-next';
  await page.getByRole('button',{name:'Escuchar T36 Camino',exact:true}).click();
  await page.waitForFunction(()=>window.__v71.session.metadata?.title==='T36 Camino');
  expectCorruptError=true;
  const freshSource=await page.evaluate(async()=>{
   const log=window.__v71;
   if(log.session.metadata?.title!=='T36 Camino')throw Error('the second track must still be selected before corruption');
   log.session.handlers.pause?.({});
   const fixture=JSON.parse(sessionStorage.getItem('v71-fixture')),asset=fixture.assets[2],database=await new Promise((resolve,reject)=>{const req=indexedDB.open('pulso-web-local-v1');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
   try{await new Promise((resolve,reject)=>{const tx=database.transaction('chunks','readwrite'),store=tx.objectStore('chunks'),req=store.get([asset.storageKey,0]);req.onsuccess=()=>{const value=new Uint8Array(req.result);value[120]^=1;store.put(value,[asset.storageKey,0]);};tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});}finally{database.close();}
   log.session.handlers.nexttrack?.({});return log.audio.src;
  });
  assert.notEqual(freshSource,discarded.url);
  const rejected=await page.evaluate(async url=>{const response=await fetch(url,{headers:{Range:'bytes=0-1'},cache:'no-store',credentials:'same-origin'});return {status:response.status,length:(await response.arrayBuffer()).byteLength};},freshSource);
  assert.equal(rejected.status,409);assert.ok(rejected.length<=64);
  assert.deepEqual(outside,[]);
  report.cases.push({engine,status:'PASS',observed:{audioAttached:true,metadataDuration:initial.duration,prewarm206:true,exactSelectionReused:true,noPauseOrLoadDuringEnded:true,playingStateDuringTransition:true,handlersReinstalled:true,positionState:true,positionThrottle:true,hiddenSave15s:true,visibleNoAutoplay:true,recoveryPositionKept:true,prewarmCancelled:true,corruptNext409:rejected.status}});
 }catch(error){
  const body=stage==='app-start'?await context.pages()[0]?.locator('body').innerText().catch(()=>'<body unavailable>'):'';
  const sourceLine=error.stack?.split('\n').find(line=>line.includes('check-v71-lockscreen-continuity.mjs'))??'';
  error.message=`${stage}: ${sourceLine} ${error.message}${body?` BODY=${body.slice(0,700)}`:''}`;throw error;
 }
 finally{await context.close();await browser?.close();browser=undefined;}
}

try{
 const origin=await makeBundle();
 for(const [engine,launcher] of [['chromium',chromium],['webkit',webkit]]){
  if(process.env.PULSO_V73_ENGINE&&process.env.PULSO_V73_ENGINE!==engine)continue;
  const backends=process.env.PULSO_V73_BACKEND?[process.env.PULSO_V73_BACKEND]:['idb','opfs'];
  const variants=background?backends.flatMap(backend=>backgroundCases.map(scenario=>({backend,scenario}))):[{}];
  for(const {backend,scenario} of variants){
   if(process.env.PULSO_V73_CASE&&scenario!==process.env.PULSO_V73_CASE)continue;
   try{await runEngine(engine,launcher,origin,scenario,backend);if(scenario)report.cases.push({engine,backend,scenario,status:'PASS'});}
   catch(error){report.cases.push({engine,backend,scenario,status:'FAIL',error:`${error.name??'Error'}: ${String(error.message??error).slice(0,700)}`});}
  }
 }
}catch(error){report.errors.push(`harness: ${error.name??'Error'}`);report.cases.push({engine:'harness',status:'FAIL',error:String(error.message??error).slice(0,700)});}
finally{
 if(browser)await browser.close();if(server)await new Promise(resolve=>server.httpServer.close(resolve));
 await mkdir(ws.evidence,{recursive:true});
 report.counts={executed:report.cases.length,passed:report.cases.filter(result=>result.status==='PASS').length,failed:report.cases.filter(result=>result.status==='FAIL').length};
 report.cleanup=await ws.cleanup();
 await writeFile(resolve(ws.evidence,'summary.json'),JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify({report:resolve(ws.evidence,'summary.json'),...report.counts,failed:report.cases.filter(result=>result.status==='FAIL').map(({engine,backend,scenario})=>[engine,backend,scenario].filter(Boolean).join('/')),diskFreeBefore:report.cleanup.freeBefore,diskFreeAfter:report.cleanup.freeAfter}));
 if(report.counts.failed||report.external.length||report.errors.length)process.exitCode=1;
}
