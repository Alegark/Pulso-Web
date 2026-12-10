import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {deflateSync} from 'node:zlib';
import {build,preview} from 'vite';
import tailwindcss from '@tailwindcss/vite';
import {chromium,webkit} from 'playwright-core';
import {createTestWorkspace} from './test-workspace.mjs';

const account='11111111-1111-4111-8111-111111111111';
const uuid=n=>String(n).padStart(8,'0')+'-1111-4111-8111-111111111111';
const workspace=await createTestWorkspace('artwork-eviction');
const bundle=resolve(workspace.dir,'bundle');
const evidenceRoot=workspace.evidence;
await mkdir(evidenceRoot,{recursive:true});
function makePng(width,height,rgba){
 const chunk=(type,bytes)=>{
  const payload=Buffer.concat([Buffer.from(type),bytes]),size=Buffer.alloc(4),crc=Buffer.alloc(4);size.writeUInt32BE(bytes.length);let value=0xffffffff;
  for(const byte of payload){value^=byte;for(let i=0;i<8;i++)value=(value>>>1)^(value&1?0xedb88320:0);}
  crc.writeUInt32BE((value^0xffffffff)>>>0);return Buffer.concat([size,payload,crc]);
 };
 const header=Buffer.from([0,0,0,0,0,0,0,0,8,6,0,0,0]);header.writeUInt32BE(width);header.writeUInt32BE(height,4);
 const row=Buffer.alloc(width*4+1);row.fill(Buffer.from(rgba),1);
 return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('IDAT',deflateSync(Buffer.concat(Array.from({length:height},()=>row)))),chunk('IEND',Buffer.alloc(0))]);
}
const png=makePng(200,200,[20,200,70,255]);
const sha='a'.repeat(64),artworkCount=120;
const tracks=[];
for(let album=0;album<artworkCount;album++){
 const edition=12000+album,artist=`Artista ${album+1}`,title=`Álbum ${album+1}`;
 for(let position=1;position<=2;position++){
  const trackTitle=`Pista ${position} ${title}`,trackId=80000+album*2+position;
  tracks.push({id:uuid(1000+album*2+position),title:trackTitle,artist,album:title,duration:180,favorite:true,inLibrary:true,
   createdAt:'2026-12-01T00:00:00Z',localAlbum:null,catalog:{id:`itunes:${edition}:1:${position}:${trackId}`,source:'itunes',title:trackTitle,artist,album:title,duration:180}});
 }
}
const document={version:1,tracks,playlists:[]};
let server,browser;
const report={passed:false,engines:{},cleanup:null};

const mainProbe=()=>({name:'artwork-eviction-main-probe',enforce:'pre',transform(code,id){
 if(!id.endsWith('/src/main.tsx'))return;
 const boundary="let activeAccount:string|null=null,accountQueue:Snapshot|undefined,accountQueueOwner:string|null=null;";
 const jobs="const prefetchJobs=React.useMemo(()=>buildArtworkPrefetchJobs(prefetchInputs),[prefetchInputSignature]);";
 const prefetcher="function currentArtworkPrefetcher(){if(artworkCache.signal.aborted)return null;if(artworkPrefetcher?.cache!==artworkCache){artworkPrefetcher?.dispose();artworkPrefetcher=new ArtworkPrefetcher({cache:artworkCache,provider:new PlayerArtworkProvider((...a)=>fetch(...a)),idle:()=>!busy&&!prefetchPausedBySettings&&!collectionGate&&!botImportActive&&!albumCoordinator.running&&librarySync.getSnapshot()!=='syncing'});}return artworkPrefetcher;}";
 assert.ok(code.includes(boundary),'main cache instrumentation boundary');
 assert.ok(code.includes(prefetcher),'prefetcher instrumentation boundary');
 let out="import * as testV75Artwork from './library/artwork';\nimport {PersistentArtwork as TestV75PersistentArtwork} from './cache/persistent-artwork';\n"+code;
 out=out.replace(boundary,`Object.assign(window,{testV75Counters:{readProvider:0,readLocal:0,setLimits:0,buildJobs:0,priority:null}});
 const testV75ReadProvider=PlayerArtworkCache.prototype.readProvider;
 PlayerArtworkCache.prototype.readProvider=async function(key){if(this.storage){window.testV75Counters.readProvider++;if(window.testV75Counters.readProvider>=10000&&!this.signal.aborted)this.retire();}return testV75ReadProvider.call(this,key);};
 const testV75SetLimits=PlayerArtworkCache.prototype.setLimits;
 PlayerArtworkCache.prototype.setLimits=function(limits){window.testV75Counters.setLimits++;return testV75SetLimits.call(this,limits);};
 const testV75Priority=ArtworkPrefetcher.prototype.setPriority;
 if(testV75Priority)ArtworkPrefetcher.prototype.setPriority=function(cards,rows){window.testV75Counters.priority=JSON.stringify([cards,rows]);return testV75Priority.call(this,cards,rows);};
 window.testV75Emit=async()=>{for(let i=0;i<10;i++){emit();await new Promise(requestAnimationFrame);}};
 ${boundary}`);
 if(out.includes(jobs))out=out.replace(jobs,"const prefetchJobs=React.useMemo(()=>{window.testV75Counters.buildJobs++;return buildArtworkPrefetchJobs(prefetchInputs);},[prefetchInputSignature]);");
 else{
  const before=out;
  out=out.replace(/return buildArtworkPrefetchJobs\(/g,'window.testV75Counters.buildJobs++;return buildArtworkPrefetchJobs(');
  assert.notEqual(out,before,'baseline prefetch job instrumentation boundary');
 }
 const schedule="currentArtworkPrefetcher()?.schedule(prefetchJobs)",scheduleIndex=out.indexOf(schedule),effectIndex=out.lastIndexOf('React.useEffect(()=>{',scheduleIndex);
 assert.ok(scheduleIndex>0&&effectIndex>0,'prefetch schedule state boundary');
 out=out.slice(0,effectIndex)+"window.testV75State=()=>({count:prefetchJobs.length,stats:currentArtworkPrefetcher()?.stats,counters:{...window.testV75Counters}});\n "+out.slice(effectIndex);
 out=out.replace(prefetcher,prefetcher.replace('idle:()=>!busy','readLocal:async id=>{window.testV75Counters.readLocal++;const readState=Reflect.get(testV75Artwork,"readArtworkState");return readState?readState(id):testV75Artwork.readArtwork(id,true);},idle:()=>!busy')+`
 window.testV75CheckColdPrefetch=async()=>{
  const counters={touch:0,put:0,readwrite:0,readLocal:0,notices:0,requests:0,cached:0,protectedTrack:false};
  const accountId='fixture-cold-prefetch',trackKey=JSON.stringify(['cold-track',null]);
  const aliases=['cold-alias-1','cold-alias-2'].map(id=>JSON.stringify([id,null]));
  const db=await new Promise((resolve,reject)=>{const request=indexedDB.open('pulso-web-cache-v1');request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
  const now=Date.now(),bytes=Uint8Array.from(atob(${JSON.stringify(png.toString('base64'))}),c=>c.charCodeAt(0));
  const catalogUrl='https://is1-ssl.mzstatic.com/image/thumb/Music/300x300bb.jpg';
  try{
   await new Promise((resolve,reject)=>{
    const tx=db.transaction(['artwork','catalog','meta'],'readwrite');
    for(const key of [trackKey,...aliases,null]){
     const artworkKey=key?'provider:'+key:catalogUrl;
     tx.objectStore('artwork').put({version:1,accountId,artworkKey,providerKey:key??undefined,album:key?'Portada':undefined,
      bytes:bytes.buffer,mime:'image/png',width:200,height:200,sha256:'a'.repeat(64),byteLength:bytes.byteLength,fetchedAt:now,lastAccessedAt:now-7200000});
     if(key)tx.objectStore('catalog').put({accountId,kind:'track-artwork-link',cacheKey:key,artworkKey});
    }
    const artworkLimits={high:{count:800,bytes:800*96*1024},low:{count:640,bytes:Math.floor(800*96*1024*.8)},providerHigh:800,providerLow:640};
    tx.objectStore('meta').put({accountId,artworkCount:4,artworkBytes:4*bytes.byteLength,providerCount:3,artworkLimits});
    tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
   });
   const cache=new PlayerArtworkCache(accountId),originalTouch=TestV75PersistentArtwork.prototype.touch;
   const originalTx=IDBDatabase.prototype.transaction,originalPut=IDBObjectStore.prototype.put;
   const unsubscribe=cache.subscribe(()=>counters.notices++);
   TestV75PersistentArtwork.prototype.touch=function(...args){if(this.accountId===accountId)counters.touch++;return originalTouch.apply(this,args);};
   IDBDatabase.prototype.transaction=function(stores,mode,...args){if(this.name==='pulso-web-cache-v1'&&mode==='readwrite')counters.readwrite++;return originalTx.call(this,stores,mode,...args);};
   IDBObjectStore.prototype.put=function(value,...args){if(value?.accountId===accountId)counters.put++;return originalPut.call(this,value,...args);};
   const job={key:trackKey,aliasKeys:aliases,trackIds:['cold-track'],query:null,fuzzy:false,tier:'rest'};
   const prefetcher=new ArtworkPrefetcher({cache,provider:{async loadDetailed(){counters.requests++;return {state:'miss'};}},readLocal:async()=>{counters.readLocal++;return {state:'unrecorded'};}});
   try{
    prefetcher.schedule([job,{...job,key:'catalog',aliasKeys:[],catalogUrl}]);await prefetcher.resume();
    await cache.setLimits(await cache.getLimits());
    await new Promise((resolve,reject)=>{const tx=db.transaction('artwork','readonly');tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});
    counters.protectedTrack=cache.storage.protectedKeys.has('provider:'+trackKey);
    counters.cached=Object.values(prefetcher.stats.outcomes).filter(outcome=>outcome==='cached').length;
    return counters;
   }finally{
    prefetcher.dispose();unsubscribe();cache.retire();TestV75PersistentArtwork.prototype.touch=originalTouch;
    IDBDatabase.prototype.transaction=originalTx;IDBObjectStore.prototype.put=originalPut;
   }
  }finally{db.close();}
 };
 window.testV76CheckMisses=async()=>{
  const accountId="fixture-provider-misses",key=JSON.stringify(["miss-track",null]),otherKey="other";
  const keys=new Set([key,otherKey]),now=Date.now(),until=now+7*24*60*60*1000;
  const originalPut=IDBObjectStore.prototype.put;
  let writes=0;
  IDBObjectStore.prototype.put=function(value,...args){if(this.name==="meta"&&value?.accountId===accountId)writes++;return originalPut.call(this,value,...args);};
  const first=new PlayerArtworkCache(accountId),reopened=new PlayerArtworkCache(accountId);
  const otherAccount=new PlayerArtworkCache(accountId+"-other");
  try{
   const miss={until,signature:"fixture query"};
   await first.saveProviderMiss(key,miss,now);await first.saveProviderMiss(otherKey,miss,now);first.retire();
   const before=writes;
   const saved=await reopened.providerMisses(keys,until-1);
   const unchanged=writes===before;
   const isolated=(await otherAccount.providerMisses(keys,now)).size===0;
   const partial=await reopened.providerMisses(new Set([key]),now);
   const restored=await reopened.providerMisses(keys,now);
   const expired=await reopened.providerMisses(keys,until);
   const expiryWrites=writes;
   const db=await new Promise((resolve,reject)=>{const request=indexedDB.open('pulso-web-cache-v1');request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
   const seeded=new Map(Array.from({length:5000},(_,i)=>['key:'+i,{...miss,until:until+i}]));
   try{
    await new Promise((resolve,reject)=>{
     const tx=db.transaction('meta','readwrite');
     tx.objectStore('meta').put({accountId,artworkCount:0,artworkBytes:0,providerCount:0,providerMisses:seeded});
     tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
    });
    await reopened.saveProviderMiss('newest',{...miss,until:until+5000},now);
    const capped=await reopened.providerMisses(new Set([...seeded.keys(),'newest']),now);
    return {unchanged,isolated,saved:saved.size,partial:partial.size,restored:restored.size,expired:expired.size,writes:expiryWrites,
     cap:capped.size===5000&&!capped.has('key:0')&&capped.has('key:1')&&capped.has('newest')};
   }finally{db.close();}
  }finally{IDBObjectStore.prototype.put=originalPut;first.retire();reopened.retire();otherAccount.retire();}
 };
 window.testV76CheckAliases=async()=>{
  const accountId="fixture-restored-card",key="album:artist:album";
  const tracks=[1,2].map(n=>({id:"restored-"+n,title:"Restored "+n,artist:"Artist",album:null,duration:100}));
  const ids=tracks.map(track=>track.id),rowKeys=new Map(ids.map(id=>[id,JSON.stringify([id,null])]));
  const jobs=buildArtworkPrefetchJobs({cards:[{key,saved:false,label:"Album",artist:"Artist",trackIds:ids}],cardKey:card=>card.key,rowKeys,
   catalogCovers:new Map(),tracks:new Map(tracks.map(track=>[track.id,track])),looseTrackIds:ids,visibleCardKeys:new Set(),visibleTrackIds:new Set()});
  let searches=0,images=0;
  const provider=new PlayerArtworkProvider(async input=>{
   const url=new URL(String(input));
   if(url.hostname==="itunes.apple.com"||url.pathname==="/catalog/itunes/search"){
    searches++;return Response.json({resultCount:1,results:[{wrapperType:"track",kind:"song",trackName:"Restored 1",artistName:"Artist",
     collectionName:"Album",collectionId:1,trackTimeMillis:100000,artworkUrl100:"https://is1-ssl.mzstatic.com/restored.png"}]});
   }
   images++;const bytes=Uint8Array.from(atob(${JSON.stringify(png.toString('base64'))}),c=>c.charCodeAt(0));
   return new Response(bytes,{headers:{"content-type":"image/png"}});
  });
  const cache=new PlayerArtworkCache(accountId),reopened=new PlayerArtworkCache(accountId);
  const prefetcher=new ArtworkPrefetcher({cache,provider,readLocal:async()=>({state:"unrecorded"})});
  try{
   prefetcher.schedule(jobs);await prefetcher.resume();
   const hashes=await Promise.all([key,...rowKeys.values()].map(async id=>(await reopened.readProvider(id))?.sha256));
   return {searches,images,jobs:jobs.length,matching:hashes.length===3&&!!hashes[0]&&hashes.every(hash=>hash===hashes[0])};
  }finally{prefetcher.dispose();cache.retire();reopened.retire();}
 };
 window.testV75CheckM3=async()=>{
  const cache=new PlayerArtworkCache(${JSON.stringify(account)}),original=cache.setLimits.bind(cache);let calls=0;
  cache.setLimits=limits=>{calls++;return original(limits);};
  const provider={async loadDetailed(){return {state:'miss'};}};
  const prefetcher=new ArtworkPrefetcher({cache,provider,online:()=>false,visible:()=>true,idle:()=>true});
  const jobs=Array.from({length:760},(_,i)=>({key:'m3:'+i,aliasKeys:[],trackIds:[],query:null,fuzzy:false,tier:'rest'}));
  prefetcher.schedule(jobs);
  const limits={high:{count:1000,bytes:30*1024*1024},low:{count:800,bytes:24*1024*1024},providerHigh:1000,providerLow:800};
  await original(limits);
  const read=async value=>typeof value.getLimits==='function'?value.getLimits():value.limits;
  const before=await read(cache),callsBeforeEmpty=calls;
  prefetcher.schedule([]);
  const afterEmpty=await read(cache);prefetcher.dispose();cache.retire();
  const reopened=new PlayerArtworkCache(${JSON.stringify(account)});
  const db=await new Promise((resolve,reject)=>{const request=indexedDB.open('pulso-web-cache-v1');request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
  const bytes=Uint8Array.from(atob(${JSON.stringify(png.toString('base64'))}),c=>c.charCodeAt(0)),now=Date.now();
  await new Promise((resolve,reject)=>{const tx=db.transaction(['artwork','meta'],'readwrite'),artwork=tx.objectStore('artwork'),meta=tx.objectStore('meta');
   for(let i=0;i<780;i++)artwork.put({version:1,accountId:${JSON.stringify(account)},artworkKey:'m3-seed:'+i,bytes:bytes.buffer.slice(0),mime:'image/png',width:200,height:200,sha256:'a'.repeat(64),byteLength:bytes.byteLength,fetchedAt:now,lastAccessedAt:1});
   const request=meta.get(${JSON.stringify(account)});request.onsuccess=()=>meta.put({...request.result,accountId:${JSON.stringify(account)},artworkCount:900,artworkBytes:900*bytes.byteLength,providerCount:120});
   tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);tx.onerror=()=>reject(tx.error);
  });
  const image={state:'ready',blob:new Blob([bytes],{type:'image/png'}),mime:'image/png',width:200,height:200,sha256:'a'.repeat(64)};
  await reopened.saveProvider('m3-new','M3',image);
  const restored=await read(reopened);
  const afterWrite=await new Promise((resolve,reject)=>{const tx=db.transaction('artwork','readonly'),request=tx.objectStore('artwork').index('by_account').getAll(${JSON.stringify(account)});request.onsuccess=()=>resolve(request.result.length);request.onerror=()=>reject(request.error);});
  db.close();reopened.retire();
  return {callsBeforeEmpty,callsAfterEmpty:calls,highBefore:before.high.count,highAfterEmpty:afterEmpty.high.count,highRestored:restored.high.count,countAfterWrite:afterWrite};
 };`);
 return out;
}});

async function seed(page,origin){
 await page.goto(origin+'/testonly-seed');
 await page.evaluate(async({account,tracks,sha,png})=>{
  localStorage.setItem('pulso:setup:v1:'+account,'complete');
  const session=await new Promise((resolve,reject)=>{const req=indexedDB.open('pulso-web-telegram-session-v1',1);req.onupgradeneeded=()=>req.result.createObjectStore('authorization');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
  try{await new Promise((resolve,reject)=>{const tx=session.transaction('authorization','readwrite'),store=tx.objectStore('authorization');store.put('TESTONLY_STORED_SESSION','session');store.put(crypto.randomUUID(),'epoch');store.put({version:1,bots:[{username:'fixture_bot',label:'Fixture',id:101,low:3,high:101}]},'bot-selection-v1');store.put(1,'bot-selection-revision-v1');tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});}finally{session.close();}
  const db=await new Promise((resolve,reject)=>{const req=indexedDB.open('pulso-web-cache-v1',1);req.onupgradeneeded=()=>{
   const artwork=req.result.createObjectStore('artwork',{keyPath:['accountId','artworkKey']});artwork.createIndex('by_account','accountId');artwork.createIndex('by_account_lru',['accountId','lastAccessedAt']);
   req.result.createObjectStore('catalog',{keyPath:['accountId','kind','cacheKey']}).createIndex('by_account','accountId');req.result.createObjectStore('meta',{keyPath:'accountId'});
  };req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
  const bytes=Uint8Array.from(atob(png),c=>c.charCodeAt(0)),now=Date.now();
  await new Promise((resolve,reject)=>{const tx=db.transaction(['artwork','catalog'],'readwrite'),artwork=tx.objectStore('artwork'),catalog=tx.objectStore('catalog');
   for(let i=0;i<120;i++){
    const key='edition:'+(12000+i),artworkKey='provider:'+key;
    artwork.put({version:1,accountId:account,artworkKey,providerKey:key,album:`Álbum ${i+1}`,bytes:bytes.buffer.slice(0),mime:'image/png',width:200,height:200,sha256:sha,byteLength:bytes.byteLength,fetchedAt:now,lastAccessedAt:now});
    catalog.put({accountId:account,kind:'track-artwork-link',cacheKey:key,artworkKey});
   }
   tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);tx.onerror=()=>reject(tx.error);
  });db.close();
 },{account,tracks,sha,png:png.toString('base64')});
}

async function runU(origin){
 const context=await browser.newContext({serviceWorkers:'block'}),page=await context.newPage();
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort('blockedbyclient'));
 await page.goto(origin+'/tests/integration/artwork-eviction-fixture.html',{waitUntil:'load'});
 await page.waitForFunction(()=>window.testMountArtworkU!==undefined);
 await page.evaluate(()=>window.testMountArtworkU());
 await page.waitForFunction(()=>document.querySelectorAll('.cover img').length===300&&[...document.querySelectorAll('.cover img')].every(image=>image.complete&&image.naturalWidth>0),{},{timeout:30000});
 await page.waitForTimeout(2000);const first=await page.evaluate(()=>window.testArtworkUCounts());
 await page.waitForTimeout(2000);const second=await page.evaluate(()=>window.testArtworkUCounts());
 await page.evaluate(()=>window.testCleanupArtworkU());
 await context.close();
 return {first,second,errors};
}

async function runB(engine,origin){
 const context=await browser.newContext({serviceWorkers:'block'}),errors=[];
 await context.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(url.origin!==origin){await route.abort('blockedbyclient');return;}
  if(url.pathname==='/testonly-seed'){await route.fulfill({contentType:'text/html',body:'<!doctype html><title>seed</title>'});return;}
  if(url.pathname==='/account-config.json'){await route.fulfill({json:{version:1,enabled:true,google:false}});return;}
  if(url.pathname==='/catalog-config.json'){await route.fulfill({json:{version:1,itunes:true,artwork:true}});return;}
  if(url.pathname==='/api/account-auth/get-session'){
   const now=new Date().toISOString();await route.fulfill({json:{user:{id:account,name:'TESTONLY',email:'fixture@example.test',emailVerified:true},session:{id:'TESTONLY',token:'TESTONLY',userId:account,expiresAt:new Date(Date.now()+3600000).toISOString(),createdAt:now,updatedAt:now}}});return;
  }
  if(url.pathname==='/api/account-profile'){await route.fulfill({json:{accountId:account,telegramPhone:null,revision:null}});return;}
  if(url.pathname==='/api/account-library'){
   await route.fulfill({json:{accountId:account,revision:1,document}});return;
  }
  await route.continue();
 });
 const page=await context.newPage();page.setDefaultTimeout(30000);page.on('pageerror',error=>errors.push(error.message));
 await seed(page,origin);await page.goto(origin,{waitUntil:'domcontentloaded'});
 await page.locator('.shell-nav button').first().waitFor();
 await page.waitForFunction(()=>window.testV75State?.().count===120,{},{timeout:60000});
 await page.locator('.shell-nav').getByRole('button',{name:'Biblioteca',exact:true}).click();
 await page.waitForFunction(()=>[...document.querySelectorAll('.library-grid .collection-card')].filter(card=>card.textContent?.includes('Álbum ·')).length===120,{},{timeout:45000});
 const cards=page.locator('.library-grid .collection-card').filter({hasText:'Álbum ·'});
 await page.evaluate(async()=>{
  for(let i=0;i<80;i++){
   window.scrollBy(0,Math.max(250,window.innerHeight*.8));
   const node=document.querySelector('.library-grid');if(node&&node.scrollHeight>node.clientHeight)node.scrollTop=Math.min(node.scrollHeight,node.scrollTop+window.innerHeight*.8);
   await new Promise(resolve=>setTimeout(resolve,25));
  }
  for(const card of document.querySelectorAll('.library-grid .collection-card')){
   if(!card.textContent?.includes('Álbum ·')||card.querySelector('.collection-cover__tile img'))continue;
   card.scrollIntoView({block:'center'});
   await new Promise(resolve=>setTimeout(resolve,60));
  }
  window.scrollTo(0,document.documentElement.scrollHeight);
 });
 let renderError;
 try{
  await page.waitForFunction(()=>[...document.querySelectorAll('.library-grid .collection-card')].filter(card=>card.textContent?.includes('Álbum ·')).every(card=>card.querySelector('.collection-cover__tile img')?.complete&&card.querySelector('.collection-cover__tile img')?.naturalWidth>0),{},{timeout:15000});
 }catch(error){
  const debug=await page.evaluate(()=>{const state=window.testV75State?.(),outcomes=Object.values(state?.stats?.outcomes??{});return {cards:[...document.querySelectorAll('.library-grid .collection-card')].slice(0,4).map(card=>({text:card.textContent?.slice(0,80),cover:card.querySelector('.collection-cover__tile')?.textContent?.trim(),image:card.querySelector('.collection-cover__tile img')?.getAttribute('src')})),counts:{images:document.querySelectorAll('.collection-cover__tile img').length,readProvider:state?.counters.readProvider},outcomes:outcomes.reduce((result,value)=>(result[value]=(result[value]??0)+1,result),{})};});
  renderError=new Error(`120 portadas no se renderizan: ${JSON.stringify(debug)}; ${String(error)}`);
 }
 const visible=await cards.locator('.collection-cover__tile img').count();
 const start=await page.evaluate(()=>window.testV75State().counters.readProvider);
 await page.waitForTimeout(2000);const sample1=await page.evaluate(()=>window.testV75State().counters.readProvider);
 await page.waitForTimeout(2000);const sample2=await page.evaluate(()=>window.testV75State().counters.readProvider);
 await page.waitForTimeout(1000);const sample3=await page.evaluate(()=>window.testV75State().counters.readProvider);
 const before=await page.evaluate(()=>window.testV75State().counters);
 await page.getByRole('button',{name:'Configuración',exact:true}).click();
 await page.getByRole('button',{name:'Cerrar configuración',exact:true}).waitFor();
 await page.getByRole('button',{name:'Cerrar configuración',exact:true}).click();
 const after=await page.evaluate(()=>window.testV75State().counters);
 await page.evaluate(()=>window.testV75Emit());
 const afterEmits=await page.evaluate(()=>window.testV75State().counters);
 await page.locator('.library-grid').getByRole('button',{name:/Favoritos/}).click();
 const next=page.getByRole('button',{name:'Página siguiente',exact:true});
 await next.waitFor();
 const beforePage=await page.evaluate(()=>window.testV75State().counters);
 await page.evaluate(()=>{
  window.testV75PageWrites=0;
  const transaction=IDBDatabase.prototype.transaction;
  IDBDatabase.prototype.transaction=function(stores,mode,...args){
   if((this.name==='pulso-web-cache-v1'||this.name==='pulso-web-local-v1')&&mode==='readwrite')window.testV75PageWrites++;
   return transaction.call(this,stores,mode,...args);
  };
  window.testV75RestoreTransactions=()=>{IDBDatabase.prototype.transaction=transaction;};
 });
 await next.click();
 await page.waitForFunction(()=>document.querySelector('#library-page-position')?.textContent?.includes('Página 2 de'));
 await page.evaluate(()=>new Promise(requestAnimationFrame));
 const afterPage=await page.evaluate(()=>{
  window.testV75RestoreTransactions();
  return {...window.testV75State().counters,readwrite:window.testV75PageWrites};
 });
 const cold=await page.evaluate(()=>window.testV75CheckColdPrefetch());
 const misses=await page.evaluate(()=>typeof window.testV76CheckMisses==='function'?window.testV76CheckMisses().catch(error=>({error:String(error)})):null);
 const aliases=await page.evaluate(()=>window.testV76CheckAliases());
 const m3=await page.evaluate(()=>window.testV75CheckM3());
 const checks={
  B:!renderError&&visible===120&&sample3<=480&&sample1===sample2&&sample2===sample3&&errors.length===0,
  M1:after.buildJobs===before.buildJobs&&after.setLimits===before.setLimits,
  M2:after.readLocal===0,
  R3Cached:cold.protectedTrack&&cold.cached===2&&cold.touch===0&&cold.put===0&&cold.readwrite===0&&cold.readLocal===0&&cold.notices===0&&cold.requests===0,
  R3Priority:afterEmits.buildJobs===after.buildJobs&&afterEmits.setLimits===after.setLimits&&
   afterPage.buildJobs===beforePage.buildJobs&&afterPage.setLimits===beforePage.setLimits&&afterPage.readwrite===0&&
   !!afterPage.priority&&afterPage.priority!==beforePage.priority,
  T41Misses:misses?.unchanged&&misses.isolated&&misses.saved===2&&misses.partial===1&&misses.restored===2&&misses.expired===0&&misses.writes===3&&misses.cap,
  T41Aliases:aliases.searches===1&&aliases.images===1&&aliases.jobs===1&&aliases.matching,
  M3:m3.highBefore===1000&&m3.highAfterEmpty===1000&&m3.highRestored===1000&&m3.callsAfterEmpty===m3.callsBeforeEmpty&&m3.countAfterWrite===901,
 };
 const result={engine,status:Object.values(checks).every(Boolean)?'PASS':'FAIL',checks,cards:visible,readProvider:{start,sample1,sample2,sample3},m1:{buildJobsBefore:before.buildJobs,buildJobsAfter:after.buildJobs,setLimitsBefore:before.setLimits,setLimitsAfter:after.setLimits},m2:{readLocal:after.readLocal},m3,cold,misses,aliases,priority:{emits:[afterEmits.buildJobs-after.buildJobs,afterEmits.setLimits-after.setLimits],page:[afterPage.buildJobs-beforePage.buildJobs,afterPage.setLimits-beforePage.setLimits,afterPage.readwrite],changed:afterPage.priority!==beforePage.priority},error:renderError?.message,errors};
 await context.close();return result;
}

try{
 await build({configFile:false,define:{__PLAYLIST_RPC_MS__:'0',__PLAYLIST_M1__:'false'},plugins:[tailwindcss(),mainProbe()],build:{outDir:bundle,sourcemap:false,rollupOptions:{input:['index.html','tests/integration/artwork-eviction-fixture.html']}}});
 await writeFile(resolve(bundle,'telegram-config.json'),JSON.stringify({api_id:12345,api_hash:'0'.repeat(32)}));
 server=await preview({configFile:false,build:{outDir:bundle},preview:{host:'127.0.0.1',port:0}});
 const origin='http://127.0.0.1:'+server.httpServer.address().port;
 for(const [engine,launcher] of [['chromium',chromium],['webkit',webkit]]){
  if(process.env.ARTWORK_EVICTION_ENGINE&&process.env.ARTWORK_EVICTION_ENGINE!==engine)continue;
  browser=await launcher.launch({headless:true,...(engine==='chromium'?{executablePath:'/usr/bin/chromium'}:{})});
  const u=process.env.ARTWORK_EVICTION_SKIP_U==='1'?{skipped:true,errors:[],first:{readProvider:0},second:{readProvider:0}}:await runU(origin);
  report.engines[engine]={U:u};
  try{report.engines[engine].B=await runB(engine,origin);}catch(error){report.engines[engine].B={status:'FAIL',error:String(error.stack??error)};}
  await browser.close();browser=undefined;
 }
 report.passed=Object.values(report.engines).every(value=>value.B.status==='PASS'&&value.U.errors.length===0&&value.U.second.readProvider<=600&&value.U.first.readProvider===value.U.second.readProvider);
}catch(error){report.error=String(error.stack??error);}
finally{
 if(browser)await browser.close();
 if(server)await new Promise(resolve=>server.httpServer.close(resolve));
 report.cleanup=await workspace.cleanup();
 await writeFile(resolve(evidenceRoot,'artwork-eviction-summary.json'),JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify({passed:report.passed,engines:Object.fromEntries(Object.entries(report.engines).map(([name,value])=>[name,{U:value.U?{reads:value.U.second.readProvider}:null,B:value.B?{status:value.B.status,checks:value.B.checks,reads:value.B.readProvider,m1:value.B.m1,m2:value.B.m2,m3:value.B.m3,cold:value.B.cold,priority:value.B.priority,error:value.B.error?.split('\n')[0]}:null}])),cleanup:report.cleanup,error:report.error?report.error.split('\n')[0]:undefined}));
 if(!report.passed)process.exitCode=1;
}
