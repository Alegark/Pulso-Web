// T37: Chromium + WebKit exercise the real local app, service worker and IDB/OPFS assets.
// MediaSession and media duration changes are instrumented on Linux; this never substitutes iPhone acceptance.
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,readdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {build,preview} from 'vite';
import tailwindcss from '@tailwindcss/vite';
import {chromium,webkit} from 'playwright-core';
import {createTestWorkspace} from './test-workspace.mjs';
import {installRequiredAccountFixture} from './required-account-fixture.mjs';

const ws=await createTestWorkspace('v72-lockscreen-track-controls');
const report={project:'Pulso-Web',requirement:'T37',environment:'Chromium + WebKit Linux, real local app/SW with IDB and OPFS assets, TESTONLY instrumented MediaSession and duration events',limits:['The Linux MediaSession shim and synthetic durationchange are browser instrumentation; neither substitutes for physical iPhone/iOS acceptance.','Own synthetic sample audio and TESTONLY account/library only; external catalog/image requests are intercepted locally.'],cases:[],catalog:[],external:[],errors:[],cleanup:null};
const audioFiles=await Promise.all(['Aurora.mp3','Camino.mp3','Aurora.mp3','Camino.mp3','Aurora.mp3'].map(name=>readFile(resolve('public/samples',name))));
const artworkImage=await readFile(resolve('public/icons/pulso-192.png'));
const seed=resolve(ws.dir,'seed.html'),out=resolve(ws.dir,'bundle');
let server,browser;
const validActions=['seekbackward','seekforward','play','pause','nexttrack','previoustrack','seekto'];

function fixtureIds(){
 const accountId='11111111-1111-4111-8111-111111111111';
 const names=['Aurora','Brisa','Portada','Duración','Siguiente'];
 const tracks=audioFiles.map((bytes,index)=>({id:randomUUID(),assetId:randomUUID(),accountId,title:`T37 ${names[index]}`,artist:'Prueba sintética',album:index===2?'Portada T37':'Cola T37',duration:index===3?0:16.56,favorite:false,revision:1,createdAt:`2026-11-29T00:00:0${index}.000Z`,manualOverrides:{},...(index===2?{catalogRelease:{source:'itunes',releaseId:42,trackId:101,disc:1,position:1,title:'Portada T37',artist:'Prueba sintética',artworkUrl:'https://is1-ssl.mzstatic.com/image/thumb/TESTONLY/100x100bb.jpg'}}:{}),audioFingerprint:{algorithm:'sha256',sha256:createHash('sha256').update(bytes).digest('hex'),bytes:bytes.length}}));
 const active=tracks.slice(0,2).map((track,index)=>({id:`v72-active-${index}`,trackId:track.id}));
 const replacement=tracks.slice(2).map((track,index)=>({id:`v72-replacement-${index}`,trackId:track.id}));
 return {accountId,tracks,active,replacement};
}

async function seedPage(page,fixture){
 const tracks=fixture.tracks.map((track,index)=>({track,bytes:[...audioFiles[index]],backend:index===1||index===4?'opfs':'idb'}));
 const artwork={bytes:[...artworkImage],sha256:createHash('sha256').update(artworkImage).digest('hex'),width:artworkImage.readUInt32BE(16),height:artworkImage.readUInt32BE(20)};
 const failure=await page.evaluate(async({accountId,tracks,active,replacement,artwork})=>{
  let stage='setup';
  try{
   localStorage.setItem('pulso:setup:v1:'+accountId,'complete');
   const request=value=>new Promise((resolve,reject)=>{value.onsuccess=()=>resolve(value.result);value.onerror=()=>reject(value.error);});
   stage='open-idb';const opening=indexedDB.open('pulso-web-local-v1',2);opening.onupgradeneeded=()=>{for(const name of ['assets','chunks','jobs','tickets','settings','tracks','playlists'])if(!opening.result.objectStoreNames.contains(name))opening.result.createObjectStore(name);};
   const database=await request(opening);
   try{
    const assets=tracks.map(({track,bytes,backend})=>({id:track.assetId,storageKey:crypto.randomUUID(),namespace:'local',backend,bytes:bytes.length,sha256:track.audioFingerprint.sha256,mime:'audio/mpeg',chunks:Math.ceil(bytes.length/65536),chunkSize:65536,state:'complete',revision:1,retention:'kept'}));
    stage='write-opfs';const worker=new Worker('/file-worker.js');
    try{for(let index=0;index<assets.length;index++)if(assets[index].backend==='opfs')await new Promise((resolve,reject)=>{worker.onmessage=event=>event.data.ok?resolve():reject(Error(event.data.error));worker.onerror=reject;const bytes=new Uint8Array(tracks[index].bytes);worker.postMessage({key:assets[index].storageKey,bytes},[bytes.buffer]);});}finally{worker.terminate();}
    stage='write-idb';await new Promise((resolve,reject)=>{const tx=database.transaction(['assets','chunks','tracks','playlists','settings'],'readwrite');
     tracks.forEach(({track,bytes,backend},index)=>{const value=new Uint8Array(bytes),asset=assets[index];tx.objectStore('assets').put(asset,asset.id);tx.objectStore('tracks').put(track,track.id);if(backend==='idb')for(let offset=0;offset<value.length;offset+=65536)tx.objectStore('chunks').put(value.slice(offset,offset+65536),[asset.storageKey,offset/65536]);});
     tx.objectStore('playlists').put({id:'v72-active',name:'T37 colección activa',revision:1,accountId,entries:active},'v72-active');
     tx.objectStore('playlists').put({id:'v72-replacement',name:'T37 colección nueva',revision:1,accountId,entries:replacement},'v72-replacement');
     tx.objectStore('settings').put({version:1,entries:active,currentEntryId:active[0].id,position:0,repeat:'off',shuffleOrder:null},'library-playback');
     const artworkTrack=tracks[2].track,artworkAsset=assets[2],blob=new Blob([new Uint8Array(artwork.bytes)],{type:'image/png'});
     tx.objectStore('settings').put({version:1,trackId:artworkTrack.id,assetId:artworkAsset.id,audioSha256:artworkTrack.audioFingerprint.sha256,provenance:'manual',manual:true,updatedAt:new Date().toISOString(),revision:1,state:'ready',blob,mime:'image/png',width:artwork.width,height:artwork.height,sha256:artwork.sha256},'artwork:v1:'+artworkTrack.id);
     tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);tx.onerror=()=>reject(tx.error);
    });
   }finally{database.close();}
   stage='write-test-session';const telegramOpen=indexedDB.open('pulso-web-telegram-session-v1',1);telegramOpen.onupgradeneeded=()=>telegramOpen.result.createObjectStore('authorization');
   const telegram=await request(telegramOpen);try{await new Promise((resolve,reject)=>{const tx=telegram.transaction('authorization','readwrite');tx.objectStore('authorization').put('TESTONLY_OFFLINE_SETUP','session');tx.objectStore('authorization').put(crypto.randomUUID(),'epoch');tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});}finally{telegram.close();}
   return null;
  }catch(error){return `${stage}: ${error instanceof Error?error.name:''} ${String(error)}`;}
 },{accountId:fixture.accountId,tracks,active:fixture.active,replacement:fixture.replacement,artwork});
 if(failure)throw Error(failure);
}

function instrument(){
 const log=window.__v72={timeline:[],audios:[],calls:[],playing:[],loadedmetadata:[],network:[],external:[],handlers:Object.create(null),watchQueueReplacement:false,queueWatchPauseCount:0,queueMutationActive:false,queueMutationEvents:null,durationScenario:false,holdPlay:false,forcePrewarm200:false,prewarm200:[],prewarm200Cancelled:0,forceEnded:false};
 let playbackState='none',metadata=null,position=null,visibility='visible',testNow=Date.now();
 const cloneMetadata=value=>value?{title:value.title,artist:value.artist,album:value.album,artwork:Array.isArray(value.artwork)?value.artwork.map(image=>({src:image.src,type:image.type})):[]}:null;
 const mark=(kind,values={})=>log.timeline.push({seq:log.timeline.length,kind,now:Date.now(),...values});
 Date.now=()=>testNow;log.tick=ms=>{testNow+=ms;};log.setVisibility=value=>{visibility=value;document.dispatchEvent(new Event('visibilitychange'));};
 const session={handlers:Object.create(null),setActionHandler(action,handler){this.handlers[action]=handler;log.handlers[action]=handler;mark('handler',{action,active:handler!==null,snapshot:{metadata:cloneMetadata(metadata),playbackState,position:position===null?null:{...position}}});},setPositionState(value){position=value===undefined?null:{...value};mark('position',{value:position===null?null:{...position}});}};
 Object.defineProperty(session,'metadata',{configurable:true,get:()=>metadata,set:value=>{metadata=value;mark('metadata',{value:cloneMetadata(value)});}});
 Object.defineProperty(session,'playbackState',{configurable:true,get:()=>playbackState,set:value=>{playbackState=value;mark('playbackState',{value});}});
 try{Object.defineProperty(Navigator.prototype,'mediaSession',{configurable:true,get:()=>session});}catch{Object.defineProperty(navigator,'mediaSession',{configurable:true,value:session});}
 window.MediaMetadata=class{constructor(value){Object.assign(this,value);}};log.session=session;
 Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>visibility});
 try{Object.defineProperty(Navigator.prototype,'onLine',{configurable:true,get:()=>true});}catch{/* Local artwork fixture requires an online test context. */}
 const nativeFetch=window.fetch.bind(window);
 window.fetch=async(input,init={})=>{
  const url=String(input instanceof Request?input.url:input),headers=new Headers(init.headers??(input instanceof Request?input.headers:undefined));
  if(log.forcePrewarm200&&url.includes('/_pulso/media/')&&headers.get('Range')==='bytes=0-1'){
   log.prewarm200.push({url,range:headers.get('Range'),status:200});
   const body=new ReadableStream({start(controller){controller.enqueue(new Uint8Array([1,2]));},cancel(){log.prewarm200Cancelled++;}});
   return new Response(body,{status:200,headers:{'content-length':'2','accept-ranges':'bytes'}});
  }
  const target=new URL(url,location.href);if(target.pathname.startsWith('/catalog/'))log.network.push({path:target.pathname,query:target.search,stage:'request'});
  const response=await nativeFetch(input,init);if(target.pathname.startsWith('/catalog/'))log.network.push({path:target.pathname,status:response.status,stage:'response'});return response;
 };
 const NativeAudio=window.Audio;
 window.Audio=function(...args){
  const audio=new NativeAudio(...args);log.audios.push(audio);
  let proto=Object.getPrototypeOf(audio),srcDescriptor,durationDescriptor,endedDescriptor;
  while(proto&&(!srcDescriptor||!durationDescriptor||!endedDescriptor)){srcDescriptor??=Object.getOwnPropertyDescriptor(proto,'src');durationDescriptor??=Object.getOwnPropertyDescriptor(proto,'duration');endedDescriptor??=Object.getOwnPropertyDescriptor(proto,'ended');proto=Object.getPrototypeOf(proto);}
  let reportedDuration=null;
  const nativeDuration=()=>durationDescriptor?.get?.call(audio)??NaN;
  if(durationDescriptor?.get)Object.defineProperty(audio,'duration',{configurable:true,get:()=>reportedDuration===null?nativeDuration():reportedDuration});
  if(srcDescriptor?.get&&srcDescriptor.set)Object.defineProperty(audio,'src',{configurable:true,get:()=>srcDescriptor.get.call(audio),set:value=>{
   srcDescriptor.set.call(audio,value);
   if(log.durationScenario)reportedDuration=NaN;
   if(log.queueMutationActive){log.queueMutationEvents=log.timeline.slice(log.queueMutationStart);log.queueMutationActive=false;}
   mark('source',{src:audio.src,duration:Number.isNaN(audio.duration)?'NaN':audio.duration});
  }});
  if(endedDescriptor?.get)Object.defineProperty(audio,'ended',{configurable:true,get:()=>log.forceEnded?true:endedDescriptor.get.call(audio)});
  for(const name of ['play','pause','load']){const original=audio[name].bind(audio);audio[name]=(...values)=>{
   log.calls.push({name,src:audio.src,playbackState:session.playbackState});
   if(name==='pause'&&log.watchQueueReplacement&&++log.queueWatchPauseCount===2){log.queueMutationActive=true;log.queueMutationStart=log.timeline.length;}
   if(name==='play'&&log.holdPlay)return new Promise(()=>{});
   return original(...values);
  };}
  audio.addEventListener('loadedmetadata',()=>{const actual=nativeDuration();if(log.durationScenario)reportedDuration=actual;log.loadedmetadata.push({src:audio.src,actual,duration:Number.isNaN(audio.duration)?'NaN':audio.duration,scenario:log.durationScenario});mark('loadedmetadata',{src:audio.src,duration:Number.isNaN(audio.duration)?'NaN':audio.duration});});
  audio.addEventListener('playing',()=>{log.playing.push(audio.currentSrc||audio.src);mark('audio-playing',{src:audio.currentSrc||audio.src});});
  log.audio=audio;log.startDurationScenario=()=>{log.durationScenario=true;};
  log.setReportedDuration=value=>{reportedDuration=value;};
  log.actualDuration=nativeDuration;
  log.finishCurrent=()=>{log.forceEnded=true;try{audio.dispatchEvent(new Event('ended'));}finally{log.forceEnded=false;}};
  return audio;
 };
 window.Audio.prototype=NativeAudio.prototype;
}

async function makeBundle(){
 await writeFile(seed,'<!doctype html><meta charset="utf-8"><title>T37 seed</title>');
 await build({configFile:false,plugins:[tailwindcss()],logLevel:'error',build:{outDir:out,rolldownOptions:{input:{main:resolve('index.html'),seed}}}});
 const shellFiles=['/','/index.html','/seed.html',...(await readdir(resolve(out,'assets'))).map(name=>`/assets/${name}`)];
 await build({configFile:false,define:{SHELL_FILES:JSON.stringify(shellFiles)},logLevel:'error',build:{emptyOutDir:false,outDir:out,lib:{entry:'src/service-worker/sw.ts',formats:['es'],fileName:()=> 'sw.js'}}});
 await writeFile(resolve(out,'file-worker.js'),`onmessage=async({data:{key,bytes}})=>{try{const root=await navigator.storage.getDirectory(),directory=await root.getDirectoryHandle('pulso-assets-v1',{create:true}),file=await directory.getFileHandle(key,{create:true});if(typeof file.createWritable==='function'){const writer=await file.createWritable();await writer.write(bytes);await writer.close();}else{const writer=await file.createSyncAccessHandle();try{writer.truncate(0);if(writer.write(bytes,{at:0})!==bytes.length)throw Error('short OPFS write');writer.flush();}finally{writer.close();}}postMessage({ok:true});}catch(error){postMessage({ok:false,error:String(error)});}};`);
 server=await preview({configFile:false,build:{outDir:out},preview:{host:'127.0.0.1',port:0}});
 return `http://127.0.0.1:${server.httpServer.address().port}`;
}

function assertBindOrdering(timeline){
 const groups=[];
 for(let index=0;index<timeline.length;index++){
  if(timeline[index].kind!=='handler'||timeline[index].action!=='seekbackward')continue;
  const group=timeline.slice(index,index+validActions.length);assert.deepEqual(group.map(event=>event.action),validActions,'cada bind despeja seekbackward/seekforward antes de los controles de pista');
  assert.deepEqual(group.slice(0,2).map(event=>event.active),[false,false]);
  assert.ok(group[2].active&&group[3].active&&group[4].active&&group[5].active&&group[6].active,'play/pause/nexttrack/previoustrack/seekto quedan registrados');
  if(!group[0].snapshot.metadata&&group[0].snapshot.playbackState==='none')continue;
  const first=group[0],prior=timeline.slice(0,index);
  const metadata=prior.filter(event=>event.kind==='metadata'&&event.value).at(-1);
  const state=prior.filter(event=>event.kind==='playbackState'&&event.value!=='none').at(-1);
  const position=prior.filter(event=>event.kind==='position').at(-1);
  const detail=JSON.stringify({index,snapshot:first.snapshot,prior:prior.slice(-5).map(event=>({kind:event.kind,value:event.value,seq:event.seq}))});
  assert.ok(metadata&&metadata.seq<first.seq,`metadata válida precede al bind ${detail}`);
  assert.ok(state&&state.seq<first.seq,`playbackState válido precede al bind ${detail}`);
  assert.ok(position&&position.seq<first.seq,`setPositionState precede al bind ${detail}`);
  assert.equal(first.snapshot.metadata?.title,metadata.value.title);
  assert.equal(first.snapshot.playbackState,state.value);
  assert.deepEqual(first.snapshot.position,position.value);
  groups.push(group);
 }
 assert.ok(groups.length>0,'se observó al menos una reinstalación de Media Session');
 return groups.length;
}

async function runEngine(engine,launcher,origin){
 let context,page;
 const proxy={server:'http://127.0.0.1:9',bypass:'127.0.0.1,localhost'};
 if(engine==='chromium'){browser=await launcher.launch({headless:true,executablePath:'/usr/bin/chromium',chromiumSandbox:true,proxy});context=await browser.newContext({viewport:{width:390,height:844}});}
 else{context=await launcher.launchPersistentContext(resolve(ws.dir,`profile-${engine}`),{headless:true,viewport:{width:390,height:844},proxy});}
 context.setDefaultTimeout(20000);let stage='routes';
 try{
  await context.route('**/*',route=>{
   const url=new URL(route.request().url());
   if(url.origin===origin&&url.pathname==='/catalog-config.json'){report.catalog.push({engine,path:url.pathname});return route.fulfill({json:{version:1,itunes:true,artwork:true,musicbrainz:false}});}
   if(url.origin===origin&&url.pathname.startsWith('/catalog/')){
    report.catalog.push({engine,path:url.pathname});
    if(url.pathname==='/catalog/artwork')return route.fulfill({status:200,contentType:'image/png',body:artworkImage});
    if(url.pathname==='/catalog/itunes/lookup')return route.fulfill({json:{resultCount:1,results:[{wrapperType:'track',kind:'song',trackName:'T37 Portada',artistName:'Prueba sintética',collectionArtistName:'Prueba sintética',collectionName:'Portada T37',trackTimeMillis:16560,collectionId:42,trackId:101,artworkUrl100:'https://is1-ssl.mzstatic.com/image/thumb/TESTONLY/100x100bb.jpg'}]}});
   }
   if(url.origin===origin||['blob:','data:'].includes(url.protocol))return route.continue();
   if(url.origin==='https://itunes.apple.com')return route.fulfill({json:{resultCount:1,results:[{wrapperType:'track',kind:'song',trackName:'T37 Portada',artistName:'Prueba sintética',collectionArtistName:'Prueba sintética',collectionName:'Portada T37',trackTimeMillis:16560,collectionId:42,trackId:101,artworkUrl100:'https://is1-ssl.mzstatic.com/image/thumb/TESTONLY/100x100bb.jpg'}]}});
   if(url.hostname==='is1-ssl.mzstatic.com')return route.fulfill({status:200,contentType:'image/png',body:artworkImage,headers:{'access-control-allow-origin':'*'}});
   if(url.origin==='https://lrclib.net')return route.fulfill({json:[]});
   report.external.push(`${engine}: ${url.origin}`);return route.abort();
  });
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
     if(method==='PUT'){const body=init.body??(input instanceof Request?await input.clone().text():'{}'),value=typeof body==='string'?JSON.parse(body):body;if(value.accountId!==user.id||value.revision!==library.revision)return json({code:'LIBRARY_CHANGED'},409);library={accountId:user.id,revision:(library.revision??0)+1,document:value.document};}
     return json(library);
    }
    return nativeFetch(input,init);
   };
  });
  await context.addInitScript(instrument);
  page=context.pages()[0]??await context.newPage();page.on('pageerror',error=>report.errors.push(`${engine}: ${error.name}: ${error.message.slice(0,240)}`));
  stage='seed-and-app-start';await page.goto(`${origin}/seed.html`);const fixture=fixtureIds();await seedPage(page,fixture);await page.goto(origin);
  stage='shell-visible';await page.locator('.shell-nav').waitFor();
  stage='sw-controller';await page.waitForFunction(async()=>!!navigator.serviceWorker?.controller||(await navigator.serviceWorker?.getRegistrations()??[]).some(registration=>registration.active?.state==='activated'),undefined,{timeout:20000});
  if(!await page.evaluate(()=>!!navigator.serviceWorker?.controller)){await page.reload();await page.waitForFunction(()=>!!navigator.serviceWorker?.controller,undefined,{timeout:20000});}
  stage='startup-queue';await page.getByRole('status').filter({hasText:'Cola lista y pausada.'}).waitFor({timeout:20000});
  await page.locator('.shell-nav').getByRole('button',{name:'Biblioteca',exact:true}).click();await page.getByRole('button',{name:'Playlists',exact:true}).click();
  stage='initial-track';await page.locator('.library-grid').getByRole('button',{name:/^T37 colección activa\b/}).click();
  await page.getByRole('button',{name:'Escuchar T37 Aurora',exact:true}).click();
  await page.waitForFunction(()=>window.__v72.audios.length===1&&window.__v72.audio.readyState>=1&&window.__v72.audio.duration>15);
  await page.waitForFunction(()=>window.__v72.playing.length>0&&window.__v72.session.metadata?.title==='T37 Aurora',{},{timeout:20000});
  await page.evaluate(()=>{window.__v72.audio.playbackRate=.5;window.__v72.watchQueueReplacement=true;window.__v72.queueWatchPauseCount=0;});
  stage='queue-replacement';await page.locator('.shell-nav').getByRole('button',{name:'Biblioteca',exact:true}).click();await page.getByRole('button',{name:'Playlists',exact:true}).click();
  await page.locator('.library-grid').getByRole('button',{name:/^T37 colección nueva\b/}).click();
  const bindCountBeforeArtwork=assertBindOrdering(await page.evaluate(()=>window.__v72.timeline));
  await page.getByRole('button',{name:'Escuchar T37 Portada',exact:true}).click();
  await page.locator('.mini-player__title').filter({hasText:'T37 Portada'}).waitFor();
  await page.waitForFunction(()=>window.__v72.session.metadata?.title==='T37 Portada'&&window.__v72.playing.length>=2,undefined,{timeout:20000});
  await page.evaluate(()=>{window.__v72.audio.playbackRate=.1;});
  const replacement=await page.evaluate(()=>({pauses:window.__v72.queueWatchPauseCount,events:window.__v72.queueMutationEvents,source:window.__v72.audio.src}));
  assert.equal(replacement.pauses,3,'se observaron queueWork, setQueue y selección pasiva antes de publicar la fuente nueva');
  assert.ok(Array.isArray(replacement.events),'se observó el intervalo setQueue→select');
  assert.ok(!replacement.events.some(event=>event.kind==='metadata'&&event.value===null),'sin flash de metadata null');
  assert.ok(!replacement.events.some(event=>event.kind==='playbackState'&&event.value==='none'),'sin flash playbackState none');
  assert.ok(!replacement.events.some(event=>event.kind==='position'&&event.value===null),'sin setPositionState(undefined) intermedio');
  // Asynchronous artwork arrives after playback and must reinstall all track controls.
  stage='async-artwork';
  await page.getByRole('button',{name:'Abrir reproductor desde título',exact:true}).click();
  await page.waitForFunction(()=>window.__v72.session.metadata?.artwork?.length===1,undefined,{timeout:20000});
  const artwork=await page.evaluate(()=>{
   const events=window.__v72.timeline,artIndex=events.findLastIndex(event=>event.kind==='metadata'&&event.value?.artwork?.length===1);
   const post=events.slice(artIndex+1),bind=post.findIndex(event=>event.kind==='handler'&&event.action==='seekbackward');
   return {artIndex,artwork:window.__v72.session.metadata.artwork.map(image=>image.src),bind:bind>=0?post.slice(bind,bind+7).map(event=>({action:event.action,active:event.active})):[],playingIndex:events.findIndex(event=>event.kind==='audio-playing')};
  });
  assert.ok(artwork.playingIndex>=0&&artwork.artIndex>artwork.playingIndex,'la portada se publica después de playing');
  assert.deepEqual(artwork.bind.map(event=>event.action),validActions,'la portada asíncrona reafirma el orden completo de handlers');
  assert.deepEqual(artwork.bind.slice(0,2).map(event=>event.active),[false,false]);
  assert.ok(artwork.bind[4].active&&artwork.bind[5].active,'nexttrack y previoustrack siguen activos tras publicar portada');
  const bindCountAfterArtwork=assertBindOrdering(await page.evaluate(()=>window.__v72.timeline));
  assert.ok(bindCountAfterArtwork>bindCountBeforeArtwork,'la metadata de portada provoca un nuevo bind');

  // Track D starts with saved duration 0; its reported media duration is NaN until loadedmetadata.
  stage='durationchange';await page.getByRole('button',{name:'Cerrar reproductor'}).click();
  await page.evaluate(()=>{window.__v72.startDurationScenario();window.__v72.holdPlay=true;});
  await page.getByRole('button',{name:'Escuchar T37 Duración',exact:true}).click();
  await page.locator('.mini-player__title').filter({hasText:'T37 Duración'}).waitFor();
  await page.waitForFunction(()=>window.__v72.loadedmetadata.some(event=>event.scenario&&event.duration!=='NaN'&&event.src===window.__v72.audio.src),undefined,{timeout:20000});
  const loaded=await page.evaluate(()=>({initialSource:window.__v72.timeline.findLast(event=>event.kind==='source')?.duration,metadata:window.__v72.loadedmetadata.at(-1),state:window.__v72.session.playbackState,positions:window.__v72.timeline.filter(event=>event.kind==='position').length,clock:Date.now()}));
  assert.equal(loaded.initialSource,'NaN','audio.duration se observó como NaN antes de loadedmetadata');
  assert.notEqual(loaded.metadata.duration,'NaN');assert.equal(loaded.state,'playing','la intención activa conserva Media Session en playing durante la carga');
  const durationChange=await page.evaluate(()=>{
   const log=window.__v72,audio=log.audio,base=log.actualDuration(),next=base+3,start=log.timeline.length,positions=log.timeline.filter(event=>event.kind==='position').length,playCallsBefore=log.calls.filter(call=>call.name==='play').length;
   log.setReportedDuration(next);audio.dispatchEvent(new Event('durationchange'));
   return {next,events:log.timeline.slice(start),positionsBefore:positions,state:log.session.playbackState,playCallsBefore,playCallsAfter:log.calls.filter(call=>call.name==='play').length};
  });
  const changedPosition=durationChange.events.find(event=>event.kind==='position'&&event.value?.duration===durationChange.next);
  assert.ok(changedPosition,'duración nueva se publica inmediatamente dentro de la ventana de 1 s');
  assert.ok(durationChange.events.some(event=>event.kind==='handler'&&event.action==='seekbackward'),'durationchange reafirma handlers en estado loading');
  assert.equal(durationChange.state,'playing');assert.equal(durationChange.playCallsAfter,durationChange.playCallsBefore,'durationchange no invoca audio.play');
  assertBindOrdering(await page.evaluate(()=>window.__v72.timeline));

  // Media Session pause and visible restoration bind again without autoplay.
  stage='pause-and-visible';const pauseResult=await page.evaluate(()=>{const log=window.__v72,beforeBinds=log.timeline.filter(event=>event.kind==='handler'&&event.action==='seekbackward').length,plays=log.calls.filter(call=>call.name==='play').length;log.session.handlers.pause?.({});return {beforeBinds,afterBinds:log.timeline.filter(event=>event.kind==='handler'&&event.action==='seekbackward').length,plays,afterPlays:log.calls.filter(call=>call.name==='play').length,state:log.session.playbackState};});
  assert.ok(pauseResult.afterBinds>pauseResult.beforeBinds,'pause reafirma handlers');assert.equal(pauseResult.state,'paused');assert.equal(pauseResult.afterPlays,pauseResult.plays,'pause no invoca audio.play');
  const visibleResult=await page.evaluate(()=>{const log=window.__v72,beforeBinds=log.timeline.filter(event=>event.kind==='handler'&&event.action==='seekbackward').length,plays=log.calls.filter(call=>call.name==='play').length;log.setVisibility('visible');return {beforeBinds,afterBinds:log.timeline.filter(event=>event.kind==='handler'&&event.action==='seekbackward').length,plays,afterPlays:log.calls.filter(call=>call.name==='play').length,state:log.session.playbackState};});
  assert.ok(visibleResult.afterBinds>visibleResult.beforeBinds,'visible estando pausado reafirma handlers');assert.equal(visibleResult.state,'paused');assert.equal(visibleResult.afterPlays,visibleResult.plays,'volver visible no invoca audio.play');

  // A 200 prewarm response must be cancelled and discarded at ended.
  stage='prewarm-200-and-ended';const prewarm=await page.evaluate(()=>{const log=window.__v72;log.holdPlay=false;log.session.handlers.play?.({});return log.calls.filter(call=>call.name==='play').length;});
  await page.waitForFunction(()=>window.__v72.playing.length>=3,undefined,{timeout:20000});
  await page.evaluate(()=>{const log=window.__v72;log.forcePrewarm200=true;log.audio.currentTime=6;log.audio.dispatchEvent(new Event('timeupdate'));});
  await page.waitForFunction(()=>window.__v72.prewarm200.length>0&&window.__v72.prewarm200Cancelled>0,undefined,{timeout:10000});
  const warm=await page.evaluate(()=>window.__v72.prewarm200[0]);
  const ended=await page.evaluate(()=>{window.__v72.finishCurrent();return {src:window.__v72.audio.src,title:document.querySelector('.mini-player__title')?.textContent,plays:window.__v72.calls.filter(call=>call.name==='play').length};});
  await page.waitForFunction(()=>window.__v72.session.metadata?.title==='T37 Siguiente'&&window.__v72.playing.length>=4,undefined,{timeout:20000});
  const afterEnded=await page.evaluate(()=>({src:window.__v72.audio.src,title:window.__v72.session.metadata?.title,cancelled:window.__v72.prewarm200Cancelled}));
  assert.equal(warm.status,200);assert.equal(warm.range,'bytes=0-1');assert.ok(afterEnded.cancelled>0,'el cuerpo 200 del prewarm fue cancelado');assert.notEqual(afterEnded.src,warm.url,'ended no reutiliza el URL precalentado que respondió 200');assert.equal(afterEnded.title,'T37 Siguiente');
  const bindCount=assertBindOrdering(await page.evaluate(()=>window.__v72.timeline));
  assert.deepEqual(report.external,[],'solo se interceptaron localmente los endpoints de fixtures catalog/image');
  report.cases.push({engine,status:'PASS',observed:{queueReplacementNoFlash:true,bindingsOrderedBeforeTrackControls:bindCount,asyncArtworkRebind:true,durationchangeBypassesThrottle:true,pauseAndVisibleNoAutoplay:true,rejected200PrewarmNotReused:true,heldPlayCount:prewarm,endingPlayCount:ended.plays}});
 }catch(error){
  const body=await context.pages()[0]?.locator('body').innerText().catch(()=>'<body unavailable>');
  let diagnostic=null;
  if(stage==='sw-controller')diagnostic=await page.evaluate(async()=>({controller:!!navigator.serviceWorker?.controller,registrations:await navigator.serviceWorker?.getRegistrations().then(values=>values.map(reg=>({scope:reg.scope,active:reg.active?.state,waiting:reg.waiting?.state,installing:reg.installing?.state}))).catch(error=>[String(error)]),audioCount:window.__v72.audios.length})).catch(()=>null);
  if(stage==='async-artwork')diagnostic=await page.evaluate(()=>{let component=null;const panel=document.querySelector('.artwork-panel'),key=panel&&Object.keys(panel).find(name=>name.startsWith('__reactFiber$'));let fiber=key?panel[key]:null;while(fiber){const props=fiber.memoizedProps;if(props?.activity&&props?.provider){component={enabled:props.enabled,trackId:props.trackId,title:props.title,catalogCover:props.catalogCover,sharedArtworkKey:props.sharedArtworkKey,durationSeconds:props.durationSeconds,current:props.current?.(),activity:{admitted:props.activity.admitted,idle:props.activity.idle,resolved:props.activity.resolved,count:props.activity.count}};break;}fiber=fiber.return;}return {online:navigator.onLine,title:window.__v72.session.metadata?.title,artworkCount:window.__v72.session.metadata?.artwork?.length??0,network:window.__v72.network.map(event=>({path:event.path,status:event.status,stage:event.stage})),timeline:window.__v72.timeline.slice(-8).map(event=>({kind:event.kind,action:event.action,title:event.value?.title})),component};}).catch(()=>null);
  report.cases.push({engine,status:'FAIL',error:`${stage}: ${error.name??'Error'}: ${String(error.message??error).slice(0,900)}${diagnostic?` DIAG=${JSON.stringify(diagnostic)}`:''}${body?` BODY=${body.slice(0,500)}`:''}`});
 }finally{await context.close();await browser?.close();browser=undefined;}
}

try{
 const origin=await makeBundle();
 for(const [engine,launcher]of [['chromium',chromium],['webkit',webkit]])await runEngine(engine,launcher,origin);
}catch(error){report.errors.push(`harness: ${error.name??'Error'}: ${String(error.message??error).slice(0,500)}`);report.cases.push({engine:'harness',status:'FAIL',error:String(error.message??error).slice(0,700)});}
finally{
 if(browser)await browser.close();if(server)await new Promise(resolve=>server.httpServer.close(resolve));
 await mkdir(ws.evidence,{recursive:true});report.counts={executed:report.cases.length,passed:report.cases.filter(result=>result.status==='PASS').length,failed:report.cases.filter(result=>result.status==='FAIL').length};report.cleanup=await ws.cleanup();
 await writeFile(resolve(ws.evidence,'summary.json'),JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify({report:resolve(ws.evidence,'summary.json'),...report.counts,failed:report.cases.filter(result=>result.status==='FAIL').map(result=>result.engine),diskFreeBefore:report.cleanup.freeBefore,diskFreeAfter:report.cleanup.freeAfter}));
 if(report.counts.failed||report.external.length||report.errors.length)process.exitCode=1;
}
