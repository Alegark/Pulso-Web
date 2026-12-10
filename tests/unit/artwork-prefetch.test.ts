import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readSpotifyRelease} from '../../src/playlists/spotify-catalog';
import {RateLimited} from '../../src/http/rate-limit.mjs';
import {ArtworkPrefetcher,artworkLimitsForJobs,SPOTIFY_GAP_MS} from '../../src/library/artwork-prefetch';
import {buildArtworkPrefetchJobs} from '../../src/library/artwork-prefetch-jobs';
import {sharedArtworkKey} from '../../src/library/artwork-identity';
import {PlayerArtworkCache} from '../../src/library/player-artwork-cache';
import {PlayerArtworkProvider,type PlayerArtworkQuery,type ProviderOutcome} from '../../src/library/player-artwork-provider';
import {MAX_ARTWORK_CACHE_ENTRIES,MAX_ARTWORK_CACHE_BYTES,selectArtworkEvictions} from '../../src/cache/artwork-policy';
import type {ProviderMiss} from '../../src/cache/persistent-artwork';
import type {ValidatedArtwork} from '../../src/cache/thumbnail';
import type {Track} from '../../src/library/library';

const image:ValidatedArtwork={state:'ready',blob:new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==','base64')],{type:'image/png'}),mime:'image/png',width:1,height:1,sha256:'a'.repeat(64)};
const query=(editionId:number,trackId:number,title=`Tema ${trackId}`):PlayerArtworkQuery=>({title,artist:'Artista',album:null,durationSeconds:215,editionId,trackId});
const day=24*60*60_000;
const job=(n:number,overrides:Partial<ReturnType<typeof makeJob>>={})=>({...makeJob(n),...overrides});
function makeJob(n:number){return {key:`edition:${n}`,aliasKeys:[] as string[],trackIds:[`track:${n}`],query:query(n,n+10000),fuzzy:false,tier:'rest' as const};}
function localUnrecorded(){return async()=>({state:'unrecorded' as const,revision:0});}
function fakeProvider(handler:(q:PlayerArtworkQuery)=>Promise<ProviderOutcome>|ProviderOutcome){
 let calls=0,active=0,maxActive=0;
 return {async loadDetailed(q:PlayerArtworkQuery){calls++;active++;maxActive=Math.max(maxActive,active);try{return await handler(q);}finally{active--;}},get calls(){return calls;},get maxActive(){return maxActive;}};
}

test('V75-U6 · 30 pistas en 6 ediciones hacen 6 lookups y guardan 6 imágenes con el proveedor real',async()=>{
 const originalNow=Date.now;let now=originalNow()-3*day;Date.now=()=>{now+=100_000;return now;};
 const tracks:Track[]=Array.from({length:30},(_,i)=>{
  const edition=9001+Math.floor(i/5),trackId=2001+Math.floor(i/5);
  return {id:`track:${i}`,assetId:null,title:`Tema ${trackId}`,artist:'Artista',album:'Etiqueta ID3',duration:215,favorite:false,revision:1,createdAt:new Date(0).toISOString(),manualOverrides:{},
   catalogChoice:{id:`itunes:${edition}:1:${i%5+1}:${trackId}`,source:'itunes',title:`Tema ${trackId}`,artist:'Artista',album:`Edición ${edition}`,duration:215,kind:'track'}} as unknown as Track;
 });
 const byEdition=new Map<string,Track>();for(const track of tracks){const edition=track.catalogChoice!.id.split(':')[1];if(!byEdition.has(edition))byEdition.set(edition,track);}
 const jobs=buildArtworkPrefetchJobs({cards:[],cardKey:()=>undefined,rowKeys:new Map(tracks.map(track=>[track.id,`edition:${track.catalogChoice!.id.split(':')[1]}`])),catalogCovers:new Map(),tracks:new Map(tracks.map(track=>[track.id,track])),looseTrackIds:tracks.map(track=>track.id),visibleCardKeys:new Set(),visibleTrackIds:new Set()});
 assert.equal(jobs.length,6);
 const originalBitmap=globalThis.createImageBitmap;globalThis.createImageBitmap=(async()=>({width:1,height:1,close(){}})) as typeof createImageBitmap;
 let lookup=0,images=0;
 const provider=new PlayerArtworkProvider(async input=>{
  const url=new URL(String(input));
  if(url.hostname==='itunes.apple.com'){
   lookup++;const track=byEdition.get(url.searchParams.get('id')!)!;const choice=track.catalogChoice!;
   const row={wrapperType:'track',kind:'song',trackName:choice.title,artistName:'Artista',collectionName:choice.album,collectionId:Number(url.searchParams.get('id')),trackId:Number(choice.id.split(':')[4]),trackTimeMillis:215000,artworkUrl100:'https://is1-ssl.mzstatic.com/image/thumb/Music/v75/300x300bb.png'};
   return Response.json({resultCount:1,results:[row]});
  }
  images++;return new Response(image.blob,{headers:{'content-type':'image/png'}});
 });
 const cache=new PlayerArtworkCache(),prefetcher=new ArtworkPrefetcher({cache,provider,readLocal:localUnrecorded(),fetchCatalog:async()=>null,online:()=>true,visible:()=>true,idle:()=>true});
 try{
  prefetcher.schedule(jobs);const completion=prefetcher.resume();
  await completion;
  assert.equal(lookup,6);assert.equal(images,6,'imágenes');assert.equal(prefetcher.stats.written,6,'claves escritas');
  assert.deepEqual(Object.values(Reflect.get(prefetcher.stats,'attempts')??{}),Array(6).fill(1));
  assert.deepEqual(Object.values(Reflect.get(prefetcher.stats,'lookupAttempts')??{}),Array(6).fill(1));
 }finally{prefetcher.dispose();cache.retire();globalThis.createImageBitmap=originalBitmap;Date.now=originalNow;}
});

test('V75-U6 · caché existente y portada local lista u oculta evitan red',async()=>{
 const originalBitmap=globalThis.createImageBitmap;globalThis.createImageBitmap=(async()=>({width:1,height:1,close(){}})) as typeof createImageBitmap;
 try{
 const cache=new PlayerArtworkCache(),saved=await cache.saveProvider('edition:1','Edición',image);
 const provider=fakeProvider(()=>({state:'miss'}));
 const prefetched=new ArtworkPrefetcher({cache,provider,readLocal:localUnrecorded(),fetchCatalog:async()=>null,online:()=>true,visible:()=>true,idle:()=>true});
 prefetched.schedule([job(1)]);await prefetched.resume();assert.equal(provider.calls,0);assert.equal(saved,image.blob);
 prefetched.dispose();cache.retire();
 for(const state of ['ready','hidden'] as const){
  const localCache=new PlayerArtworkCache(),localProvider=fakeProvider(()=>({state:'miss'}));
  const readLocal=async()=>state==='ready'?{state:'ready',revision:1,manual:false,provenance:'embedded-id3',blob:image.blob}:{state:'absent',revision:1,manual:true};
  const prefetcher=new ArtworkPrefetcher({cache:localCache,provider:localProvider,readLocal,fetchCatalog:async()=>null,online:()=>true,visible:()=>true,idle:()=>true});
  prefetcher.schedule([job(state==='ready'?2:3,{trackIds:['local-a','local-b']})]);await prefetcher.resume();assert.equal(localProvider.calls,state==='ready'?1:0);
  prefetcher.dispose();localCache.retire();
 }
 }finally{globalThis.createImageBitmap=originalBitmap;}
});

test('V75-U6 · offline suspende, online reanuda y una respuesta 429 pausa al menos 60 s',async t=>{
 t.mock.timers.enable({apis:['Date','setTimeout'],now:10_000});
 let online=false;const cache=new PlayerArtworkCache(),provider=fakeProvider(()=>({state:'hit',album:'Edición',image}));
 const prefetcher=new ArtworkPrefetcher({cache,provider,readLocal:localUnrecorded(),fetchCatalog:async()=>null,online:()=>online,visible:()=>true,idle:()=>true});
 prefetcher.schedule([job(10)]);await prefetcher.resume();assert.equal(provider.calls,0);
 online=true;await prefetcher.resume();assert.equal(provider.calls,1);prefetcher.dispose();cache.retire();
 let attempts=0;const pausedCache=new PlayerArtworkCache(),pausedProvider=fakeProvider(()=>++attempts===1?{state:'transient',retryAfterMs:1000}:{state:'hit',album:'Edición',image});
 const paused=new ArtworkPrefetcher({cache:pausedCache,provider:pausedProvider,readLocal:localUnrecorded(),fetchCatalog:async()=>null,online:()=>true,visible:()=>true,idle:()=>true});
 paused.schedule([job(11)]);await paused.resume();assert.ok(paused.stats.pausedUntil-Date.now()>=60_000);
 t.mock.timers.tick(59_999);await Promise.resolve();assert.equal(pausedProvider.calls,1);
 t.mock.timers.tick(1);await paused.resume();assert.equal(pausedProvider.calls,2);paused.dispose();pausedCache.retire();
});

test('V75-U6 · pestaña oculta o actividad ocupada pausan y reanudan la cola',async t=>{
 t.mock.timers.enable({apis:['Date','setTimeout'],now:50_000});
 let visible=false;const hiddenCache=new PlayerArtworkCache(),hiddenProvider=fakeProvider(()=>({state:'miss'}));
 const hidden=new ArtworkPrefetcher({cache:hiddenCache,provider:hiddenProvider,readLocal:localUnrecorded(),fetchCatalog:async()=>null,online:()=>true,visible:()=>visible,idle:()=>true});
 hidden.schedule([job(12)]);await hidden.resume();assert.equal(hiddenProvider.calls,0);
 visible=true;await hidden.resume();assert.equal(hiddenProvider.calls,1);hidden.dispose();hiddenCache.retire();
 let idle=false;const busyCache=new PlayerArtworkCache(),busyProvider=fakeProvider(()=>({state:'miss'}));
 const busy=new ArtworkPrefetcher({cache:busyCache,provider:busyProvider,readLocal:localUnrecorded(),fetchCatalog:async()=>null,online:()=>true,visible:()=>true,idle:()=>idle});
 busy.schedule([job(13)]);await busy.resume();assert.equal(busyProvider.calls,0);
 idle=true;await busy.resume();assert.equal(busyProvider.calls,1,'reanuda sin esperar cinco segundos');t.mock.timers.tick(5000);await Promise.resolve();assert.equal(busyProvider.calls,1);busy.dispose();busyCache.retire();
});

test('V75-U6 · reintenta 30 s, 2 min y 10 min tras el primer fallo; miss no reintenta',async t=>{
 t.mock.timers.enable({apis:['Date','setTimeout'],now:1000});
 const cache=new PlayerArtworkCache(),provider=fakeProvider(()=>({state:'transient'}));
 const prefetcher=new ArtworkPrefetcher({cache,provider,readLocal:localUnrecorded(),fetchCatalog:async()=>null,online:()=>true,visible:()=>true,idle:()=>true});
 prefetcher.schedule([job(20)]);await prefetcher.resume();assert.equal(provider.calls,1);assert.equal(prefetcher.stats.retryAt['edition:20'],31_000);
 t.mock.timers.tick(30_000);await prefetcher.resume();assert.equal(provider.calls,2);assert.equal(prefetcher.stats.retryAt['edition:20'],151_000);
 t.mock.timers.tick(120_000);await prefetcher.resume();assert.equal(provider.calls,3);assert.equal(prefetcher.stats.retryAt['edition:20'],751_000);
 t.mock.timers.tick(600_000);await prefetcher.resume();assert.equal(provider.calls,4);assert.equal(prefetcher.stats.outcomes['edition:20'],'exhausted');prefetcher.dispose();cache.retire();
 const missCache=new PlayerArtworkCache(),missProvider=fakeProvider(()=>({state:'miss'}));
 const miss=new ArtworkPrefetcher({cache:missCache,provider:missProvider,readLocal:localUnrecorded(),fetchCatalog:async()=>null,online:()=>true,visible:()=>true,idle:()=>true});
 miss.schedule([job(21)]);await miss.resume();await miss.resume();assert.equal(missProvider.calls,1);assert.equal(miss.stats.outcomes['edition:21'],'miss');miss.dispose();missCache.retire();
});

test('V75-U6 · 1.000 claves caben, no hay topes de escrituras ni fuzzy, serie, retiro e imports',async()=>{
 const cache=new PlayerArtworkCache(),provider=fakeProvider(()=>({state:'hit',album:'Edición',image}));let appliedLimits;
 const setLimits=cache.setLimits.bind(cache);cache.setLimits=limits=>{appliedLimits=limits;return setLimits(limits);};
 const prefetcher=new ArtworkPrefetcher({cache,provider,readLocal:localUnrecorded(),fetchCatalog:async()=>null,online:()=>true,visible:()=>true,idle:()=>true});
 const many=Array.from({length:1000},(_,i)=>job(1000+i));
 const limits=artworkLimitsForJobs(many);assert.ok(limits.high.count>=1000);assert.ok(limits.providerHigh>=1000);
 const entries=many.map((item,i)=>({artworkKey:item.key,providerKey:item.key,byteLength:50_000,lastAccessedAt:i}));
 assert.deepEqual(selectArtworkEvictions(entries,limits),[]);
 prefetcher.schedule(many);await prefetcher.resume();
 assert.deepEqual(appliedLimits,limits);assert.equal(provider.calls,1000);assert.equal(prefetcher.stats.written,1000);assert.equal(provider.maxActive,1);prefetcher.dispose();cache.retire();
 const fuzzyCache=new PlayerArtworkCache(),fuzzyProvider=fakeProvider(()=>({state:'miss'}));
 const fuzzy=new ArtworkPrefetcher({cache:fuzzyCache,provider:fuzzyProvider,readLocal:localUnrecorded(),fetchCatalog:async()=>null,online:()=>true,visible:()=>true,idle:()=>true});
 fuzzy.schedule(Array.from({length:61},(_,i)=>job(2000+i,{fuzzy:true})));await fuzzy.resume();assert.equal(fuzzyProvider.calls,61);assert.equal(fuzzy.stats.fuzzy,61);assert.equal(fuzzy.stats.outcomes['edition:2060'],'miss');fuzzy.dispose();fuzzyCache.retire();
 const retiredCache=new PlayerArtworkCache();let release!:(value:ProviderOutcome)=>void,started!:()=>void;const entered=new Promise<void>(resolve=>{started=resolve;});
 const held=fakeProvider(()=>new Promise<ProviderOutcome>(resolve=>{release=resolve;started();}));let writes=0;
 Object.assign(retiredCache,{storage:{put:async()=>{writes++;},setLimits:()=>{},setProtectedKeys:()=>{},matchingKeys:async()=>new Map()}});
 const retired=new ArtworkPrefetcher({cache:retiredCache,provider:held,readLocal:localUnrecorded(),fetchCatalog:async()=>null,online:()=>true,visible:()=>true,idle:()=>true});
 retired.schedule([job(3000)]);const running=retired.resume();await entered;retiredCache.retire();release({state:'hit',album:'Edición',image});await running;assert.equal(writes,0);assert.equal(retiredCache.get('edition:3000'),undefined);retired.dispose();
 const source=readFileSync('src/library/artwork-prefetch.ts','utf8')+'\n'+readFileSync('src/library/artwork-prefetch-jobs.ts','utf8');
 for(const forbidden of ['storage/database','library-local','library-membership','saved-albums','spotify-catalog','selected-song','import-operations','library-download','indexedDB','objectStore('])assert.equal(source.includes(forbidden),false,`importes/acceso prohibido: ${forbidden}`);
 assert.equal(source.includes('maxWritten'),false);assert.equal(source.includes('maxFuzzy'),false);
 const main=readFileSync('src/main.tsx','utf8'),schedule=main.indexOf('currentArtworkPrefetcher()?.schedule(prefetchJobs)'),effect=main.lastIndexOf('React.useEffect(()=>{',schedule),end=main.indexOf(']);',schedule);
 assert.ok(schedule>effect&&end>schedule,'efecto de precarga en main');
 const scheduleEffect=main.slice(effect,end);
 assert.match(scheduleEffect,/account\.status!==?'signed-in'/);assert.match(scheduleEffect,/databaseState!==?'ready'/);
 assert.equal(/\bpage\b/.test(scheduleEffect),false,'la precarga funciona desde cualquier pantalla');assert.match(scheduleEffect,/settingsOpen\|\|collectionGate/,'la precarga se pausa durante configuración y borrado');
});

test('M1 · schedule idéntico no fija límites ni reabre trabajos',async()=>{
 const cache=new PlayerArtworkCache(),originalSetLimits=cache.setLimits.bind(cache);let limitCalls=0,localReads=0,providerCalls=0;
 cache.setLimits=limits=>{limitCalls++;return originalSetLimits(limits);};
 const prefetcher=new ArtworkPrefetcher({cache,provider:{async loadDetailed(){providerCalls++;return {state:'miss'};}},
  readLocal:async()=>{localReads++;return {state:'unrecorded',revision:0};},fetchCatalog:async()=>null,online:()=>true,visible:()=>true,idle:()=>true});
 const first=job(8800);prefetcher.schedule([first]);await prefetcher.resume();
 const counts=[limitCalls,localReads,providerCalls];
 prefetcher.schedule([{...first,aliasKeys:[...first.aliasKeys],trackIds:[...first.trackIds],query:first.query?{...first.query}:null}]);await prefetcher.resume();
 assert.deepEqual([limitCalls,localReads,providerCalls],counts);
 prefetcher.dispose();cache.retire();
});

test('M2 · primary y alias completos en T26 evitan readLocal, validación, SHA, escrituras y notificaciones',async()=>{
 const cache=new PlayerArtworkCache(),now=Date.now(),blob=image.blob,originalBitmap=globalThis.createImageBitmap;
 globalThis.createImageBitmap=(async()=>({width:1,height:1,close(){}})) as typeof createImageBitmap;
 const catalogUrl='https://is1-ssl.mzstatic.com/image/thumb/Music/300x300bb.jpg';
 const disk=new Map([
  [catalogUrl,{album:'',blob,sha256:'a'.repeat(64),fetchedAt:now,lastAccessedAt:now-2*60*60*1000}],
  ['provider:edition:8801',{album:'Edición',blob,sha256:'a'.repeat(64),fetchedAt:now,lastAccessedAt:now-2*60*60*1000}],
  ['provider:row:8801',{album:'Edición',blob,sha256:'a'.repeat(64),fetchedAt:now,lastAccessedAt:now-2*60*60*1000}],
 ]);
 let diskReads=0,writes=0,touches=0,localReads=0,providerCalls=0,notifications=0;
 Object.assign(cache,{storage:{
  get:async(key:string)=>{diskReads++;return disk.get(key)??null;},
  matchingKeys:async(keys:readonly string[],matches:(row:NonNullable<ReturnType<typeof disk.get>>)=>boolean)=>new Map(keys.flatMap(key=>{
   diskReads++;const row=disk.get(key);return row&&matches(row)?[[key,row.sha256]]:[];
  })),
  touch:async()=>{touches++;},put:async()=>{writes++;},setLimits:async()=>{},setProtectedKeys:()=>{},
 }});
 cache.subscribe(()=>notifications++);
 const originalDigest=globalThis.crypto.subtle.digest;let digestCalls=0;
 globalThis.crypto.subtle.digest=((...args:Parameters<SubtleCrypto['digest']>)=>{digestCalls++;return originalDigest.apply(globalThis.crypto.subtle,args);}) as SubtleCrypto['digest'];
 const prefetcher=new ArtworkPrefetcher({cache,provider:{async loadDetailed(){providerCalls++;return {state:'miss'};}},
  readLocal:async()=>{localReads++;return {state:'unrecorded',revision:0};},fetchCatalog:async()=>null,online:()=>true,visible:()=>true,idle:()=>true});
 try{
  prefetcher.schedule([job(8801,{aliasKeys:['row:8801']}),{...job(8802),catalogUrl}]);await prefetcher.resume();
  assert.deepEqual({diskReads,localReads,providerCalls,writes,touches,digestCalls,notifications},
   {diskReads:4,localReads:0,providerCalls:0,writes:0,touches:0,digestCalls:0,notifications:0});
 }finally{
  globalThis.crypto.subtle.digest=originalDigest;globalThis.createImageBitmap=originalBitmap;prefetcher.dispose();cache.retire();
 }
});

test('M3 · schedule([]) conserva límites altos y no llama a setLimits',async()=>{
 const cache=new PlayerArtworkCache(),originalSetLimits=cache.setLimits.bind(cache);let limitCalls=0;
 cache.setLimits=limits=>{limitCalls++;return originalSetLimits(limits);};
 const prefetcher=new ArtworkPrefetcher({cache,provider:fakeProvider(()=>({state:'miss'})),readLocal:localUnrecorded(),
  fetchCatalog:async()=>null,online:()=>false,visible:()=>true,idle:()=>true});
 const jobs=Array.from({length:760},(_,i)=>job(9000+i));
 prefetcher.schedule(jobs);
 const getLimits=(cache as unknown as {getLimits?:()=>Promise<{high:{count:number};providerHigh:number}>}).getLimits;
 const limits=async()=>getLimits?getLimits.call(cache):(cache as unknown as {limits:{high:{count:number};providerHigh:number}}).limits;
 const before=await limits();assert.equal(before.high.count,1000);assert.equal(before.providerHigh,1000);
 const calls=limitCalls;prefetcher.schedule([]);
 const after=await limits();assert.equal(after.high.count,1000);assert.equal(after.providerHigh,1000);assert.equal(limitCalls,calls);
 prefetcher.dispose();cache.retire();
});

test('T40 R3 · la expulsión conserva claves protegidas hasta el techo de seguridad',()=>{
 const limits={high:{count:3,bytes:300},low:{count:2,bytes:200},providerHigh:3,providerLow:2};
 const row=(i:number,byteLength=1)=>({artworkKey:String(i),byteLength,lastAccessedAt:i,providerKey:String(i)});
 const protectedKeys=new Set(['0','1','2']);
 assert.deepEqual(Reflect.apply(selectArtworkEvictions,null,[[0,1,2,3,4].map(i=>row(i)),limits,protectedKeys]),['3','4']);
 const overCount=Array.from({length:MAX_ARTWORK_CACHE_ENTRIES+1},(_,i)=>row(i));
 assert.deepEqual(Reflect.apply(selectArtworkEvictions,null,[overCount,limits,new Set(overCount.map(entry=>entry.artworkKey))]),['0']);
 const overBytes=[row(0,1),row(1,MAX_ARTWORK_CACHE_BYTES)];
 assert.deepEqual(Reflect.apply(selectArtworkEvictions,null,[overBytes,limits,protectedKeys]),['0']);
});

test('T40 R3 · las pistas locales se leen en serie hasta la primera sin portada',async()=>{
 for(const allReady of [false,true]){
  const cache=new PlayerArtworkCache();let active=0,peak=0;
  const reads:string[]=[];
  const provider=fakeProvider(()=>({state:'miss'}));
  const prefetcher=new ArtworkPrefetcher({cache,provider,readLocal:async id=>{
   reads.push(id);peak=Math.max(peak,++active);
   await Promise.resolve();active--;
   return !allReady&&id==='2'?{state:'unrecorded'}:{state:'ready',manual:true};
  }});
  try{
   prefetcher.schedule([job(8830,{trackIds:['1','2','3','4','5']})]);await prefetcher.resume();
   assert.deepEqual({reads,peak,outcome:prefetcher.stats.outcomes['edition:8830']},
    {reads:allReady?['1','2','3','4','5']:['1','2'],peak:1,outcome:allReady?'skipped':'miss'});
  }finally{prefetcher.dispose();cache.retire();}
 }
});

test('T40 R3 · cambiar solo la prioridad adelanta la pista visible sin fijar límites',async()=>{
 const cache=new PlayerArtworkCache(),setLimits=cache.setLimits.bind(cache);
 const calls:number[]=[];let online=false,limitCalls=0;
 cache.setLimits=limits=>{limitCalls++;return setLimits(limits);};
 const provider=fakeProvider(q=>{calls.push(q.editionId!);return {state:'miss'};});
 const prefetcher=new ArtworkPrefetcher({cache,provider,readLocal:localUnrecorded(),online:()=>online});
 try{
  prefetcher.schedule([job(8840),job(8841)]);await prefetcher.resume();
  const setPriority=Reflect.get(prefetcher,'setPriority');
  assert.equal(typeof setPriority,'function');
  setPriority.call(prefetcher,[],['track:8841']);
  online=true;await prefetcher.resume();
  assert.deepEqual(calls,[8841,8840]);
  assert.equal(limitCalls,1);
 }finally{prefetcher.dispose();cache.retire();}
});

test('T41 · la identidad por pista se guarda, protege y cuenta para los límites',async()=>{
 const cache=new PlayerArtworkCache(),provider=fakeProvider(()=>({state:'hit',album:'Edición',image}));
 const track:Track={id:'track:1',assetId:null,title:'Tema',artist:'Artista',album:null,duration:0,favorite:false,revision:0,createdAt:new Date(0).toISOString(),manualOverrides:{}};
 const key=sharedArtworkKey(track);
 const loose=buildArtworkPrefetchJobs({cards:[],cardKey:()=>undefined,rowKeys:new Map([[track.id,key]]),
  catalogCovers:new Map(),tracks:new Map([[track.id,track]]),looseTrackIds:[track.id],visibleCardKeys:new Set(),visibleTrackIds:new Set()});
 const others=Array.from({length:600},(_,index)=>({...job(1000+index),query:null}));
 const protectedKeys:string[][]=[];
 cache.setProtectedKeys=keys=>{protectedKeys.push([...keys]);};
 const prefetcher=new ArtworkPrefetcher({cache,provider,readLocal:localUnrecorded()});
 try{
  prefetcher.schedule([...loose,...others]);await prefetcher.resume();
  assert.equal(cache.get(key)?.album,'Edición');
  assert.ok(protectedKeys[0].includes(key));
  assert.equal((await cache.getLimits()).high.count,802);
 }finally{prefetcher.dispose();cache.retire();}
});

test('T41 · los misses sobreviven otra cola y otra sesión hasta los siete días',async()=>{
 const key=JSON.stringify(['track:2',null]);
 const jobs=[job(2,{key}),job(3)];
 const stored=new Map<string,ProviderMiss>(),ttl=7*24*60*60*1000;
 let now=1000,writes=0;
 const provider=fakeProvider(q=>q.editionId===2?{state:'miss',definitive:true}:{state:'transient'});
 const open=()=>{
  const cache=new PlayerArtworkCache();
  cache.providerMisses=async(keys,time)=>{
   const pruned=[...stored].filter(([,miss])=>miss.until<=time);
   if(pruned.length)writes++;
   for(const [key] of pruned)stored.delete(key);
   return new Map([...stored].filter(([key])=>keys.has(key)));
  };
  cache.saveProviderMiss=async(key,until)=>{writes++;stored.set(key,until);};
  const prefetcher=new ArtworkPrefetcher({cache,provider,now:()=>now,readLocal:localUnrecorded()});
  return {prefetcher,close(){prefetcher.dispose();cache.retire();}};
 };
 let session=open();
 try{
  session.prefetcher.schedule(jobs);await session.prefetcher.resume();
  assert.deepEqual([...stored],[[key,{until:now+ttl,signature:'v3:'+JSON.stringify(jobs[0].query)}]]);
  assert.equal(writes,1);
  session.prefetcher.schedule([...jobs].reverse());await session.prefetcher.resume();
  assert.equal(provider.calls,2);
  assert.equal(writes,1);
  session.close();session=open();now+=ttl-1;
  session.prefetcher.schedule(jobs);await session.prefetcher.resume();
  assert.equal(provider.calls,3,'solo el resultado transitorio vuelve a consultarse');
  assert.equal(writes,1);
  session.close();session=open();now++;
  session.prefetcher.schedule(jobs);await session.prefetcher.resume();
  assert.equal(provider.calls,5);
  assert.deepEqual([...stored],[[key,{until:now+ttl,signature:'v3:'+JSON.stringify(jobs[0].query)}]]);
  session.prefetcher.schedule([]);await session.prefetcher.resume();
  assert.equal(stored.size,1);
 }finally{session.close();}
});

test('T41 · descargar cambia la protección y consulta la duración solo sin portada local',async()=>{
 for(const embedded of [true,false]){
  const track:Track={id:'track:4',assetId:null,title:'Tema',artist:'Artista',album:null,duration:0,favorite:false,revision:0,createdAt:new Date(0).toISOString(),manualOverrides:{}};
  const cache=new PlayerArtworkCache(),durations:(number|null)[]=[];
  const provider=fakeProvider(q=>{durations.push(q.durationSeconds);return {state:'miss'};});
  const protectedKeys:string[][]=[];
  cache.setProtectedKeys=keys=>{protectedKeys.push([...keys]);};
  let downloaded=false;
  const prefetcher=new ArtworkPrefetcher({cache,provider,readLocal:async()=>({state:downloaded&&embedded?'ready':'unrecorded'})});
  const build=(track:Track)=>buildArtworkPrefetchJobs({
   cards:[],cardKey:()=>undefined,rowKeys:new Map([[track.id,sharedArtworkKey(track)]]),
   catalogCovers:new Map(),tracks:new Map([[track.id,track]]),looseTrackIds:[track.id],
   visibleCardKeys:new Set(),visibleTrackIds:new Set(),
  });
  try{
   prefetcher.schedule(build(track));await prefetcher.resume();
   assert.deepEqual(durations,[null]);durations.length=0;
   downloaded=true;
   const updated={...track,assetId:'asset:4',duration:215};
   prefetcher.schedule(build(updated));await prefetcher.resume();
   assert.deepEqual(durations,[215]);
   assert.deepEqual(protectedKeys,[[sharedArtworkKey(track)],[sharedArtworkKey(updated)]]);
   assert.equal(prefetcher.stats.outcomes[sharedArtworkKey(updated)],'miss');
  }finally{prefetcher.dispose();cache.retire();}
 }
});

test('T41-B4 · la precarga guarda la misma imagen de tarjeta bajo las claves de dos pistas restauradas',async()=>{
 const tracks=[1,2].map(n=>({id:'restored:'+n,title:'Tema '+n,artist:'Artista',album:null,duration:215} as Track));
 const key='album:artista:disco',ids=tracks.map(track=>track.id);
 const rowKeys=new Map(tracks.map(track=>[track.id,sharedArtworkKey(track)]));
 const jobs=buildArtworkPrefetchJobs({cards:[{key,saved:false,label:'Disco',artist:'Artista',trackIds:ids}],cardKey:card=>card.key,
  rowKeys,catalogCovers:new Map(),tracks:new Map(tracks.map(track=>[track.id,track])),looseTrackIds:ids,visibleCardKeys:new Set(),visibleTrackIds:new Set()});
 const now=Date.now,bitmap=globalThis.createImageBitmap;
 let time=now()-2*day,lookups=0,images=0;Date.now=()=>time+=100_000;
 globalThis.createImageBitmap=(async()=>({width:1,height:1,close(){}})) as typeof createImageBitmap;
 const provider=new PlayerArtworkProvider(async input=>{
  if(new URL(String(input)).hostname==='itunes.apple.com'){
   lookups++;
   return Response.json({resultCount:1,results:[{wrapperType:'track',kind:'song',trackName:'Tema 1',artistName:'Artista',collectionName:'Disco',collectionId:1,trackTimeMillis:215000,artworkUrl100:'https://is1-ssl.mzstatic.com/disco.png'}]});
  }
  images++;return new Response(image.blob,{headers:{'content-type':'image/png'}});
 });
 const cache=new PlayerArtworkCache(),prefetcher=new ArtworkPrefetcher({cache,provider,readLocal:localUnrecorded()});
 try{
  prefetcher.schedule(jobs);await prefetcher.resume();
  assert.deepEqual([lookups,images],[1,1]);
  assert.deepEqual(jobs.map(job=>[job.key,job.aliasKeys]),[[key,[...rowKeys.values()]]]);
  const saved=await cache.readProvider(key);
  assert.ok(saved);
  for(const alias of rowKeys.values())assert.equal((await cache.readProvider(alias))?.sha256,saved.sha256);
  const staleAlias=rowKeys.get(ids[0])!;
  cache.set(staleAlias,{album:'Single',blob:image.blob},Date.now(),image.sha256);
  prefetcher.schedule([]);
  prefetcher.schedule(jobs);await prefetcher.resume();
  assert.equal((await cache.readProvider(staleAlias))?.sha256,saved.sha256);
  assert.deepEqual([lookups,images],[1,1]);
 }finally{prefetcher.dispose();cache.retire();Date.now=now;globalThis.createImageBitmap=bitmap;}
});

test('T41-B1 · un miss se reutiliza solo con la misma consulta',async()=>{
 const key='album:artista:disco',query={title:'Tema',artist:'Artista',album:'Disco',durationSeconds:null};
 const cache=new PlayerArtworkCache();
 const provider=fakeProvider(()=>({state:'miss',definitive:true}));
 const open=()=>new ArtworkPrefetcher({cache,provider,readLocal:localUnrecorded()});
 const initial={...job(1,{key,fuzzy:true}),query};
 const stored=new Map<string,ProviderMiss>();
 cache.providerMisses=async()=>new Map(stored);
 cache.saveProviderMiss=async(key,miss)=>{stored.set(key,miss);};
 let prefetcher=open();
 try{
  prefetcher.schedule([initial]);await prefetcher.resume();
  prefetcher.dispose();prefetcher=open();
  prefetcher.schedule([initial]);await prefetcher.resume();
  assert.equal(provider.calls,1);
  prefetcher.schedule([{...initial,query:{...initial.query,durationSeconds:200}}]);await prefetcher.resume();
  assert.equal(provider.calls,2);
 }finally{prefetcher.dispose();cache.retire();}
});

test('T41-B2 · solo la búsqueda válida sin candidatos escribe un miss',async()=>{
 const now=Date.now;let time=now()-day;Date.now=()=>time+=100_000;
 let writes=0;
 try{
  for(const [response,expected] of [[()=>new Response(null,{status:404}),0],[()=>Response.json({resultCount:0,results:[]}),1]] as const){
   const cache=new PlayerArtworkCache();
   cache.saveProviderMiss=async()=>{writes++;};
   const prefetcher=new ArtworkPrefetcher({cache,provider:new PlayerArtworkProvider(async()=>response()),readLocal:localUnrecorded()});
   try{
    prefetcher.schedule([job(1)]);await prefetcher.resume();
    assert.equal(prefetcher.stats.outcomes['edition:1'],'miss');
    assert.equal(writes,expected);
   }finally{prefetcher.dispose();cache.retire();}
  }
 }finally{Date.now=now;}
});

test('T41-B3 · la cola vacía no lee ni poda el miss vigente',async()=>{
 const pending=job(1),cachedUntil=Date.now()+60_000;
 let reads=0;
 const cache=new PlayerArtworkCache(),provider=fakeProvider(()=>({state:'hit',album:'Disco',image}));
 const misses=new Map([[pending.key,{until:cachedUntil,signature:'v3:'+JSON.stringify(pending.query)}]]);
 cache.providerMisses=async keys=>{
  reads++;
  if(!keys.size)misses.clear();
  return new Map(misses);
 };
 const prefetcher=new ArtworkPrefetcher({cache,provider,readLocal:localUnrecorded()});
 try{
  prefetcher.schedule([pending]);await prefetcher.resume();
  prefetcher.schedule([]);await prefetcher.resume();
  assert.equal(reads,1);
  prefetcher.schedule([pending]);await prefetcher.resume();
  assert.equal(provider.calls,0);
 }finally{prefetcher.dispose();cache.retire();}
});

for(const mismatched of [false,true]){
 test(`T41 · arranque con alias de fila ${mismatched?'con un SHA distinto':'con el mismo SHA'}`,async()=>{
  const key='album:artista:disco',aliases=['["restored:1"]','["restored:2"]'];
  const sha256=Buffer.from(await crypto.subtle.digest('SHA-256',await image.blob.arrayBuffer())).toString('hex');
  const now=Date.now();
  const disk=new Map([key,...aliases].map(value=>['provider:'+value,{
   album:'Disco',blob:image.blob,sha256:mismatched&&value===aliases[0]?image.sha256:sha256,
   fetchedAt:now,lastAccessedAt:now-2*60*60*1000,
  }]));
  const cache=new PlayerArtworkCache(),touches:string[]=[],puts:string[]=[];
  let readwrite=0;
  Object.assign(cache,{storage:{
   get:async(key:string)=>disk.get(key)??null,
   matchingKeys:async(keys:readonly string[],matches:(row:NonNullable<ReturnType<typeof disk.get>>)=>boolean)=>new Map(keys.flatMap(key=>{
    const row=disk.get(key);return row&&matches(row)?[[key,row.sha256]]:[];
   })),
   touch:async(key:string)=>{touches.push(key);readwrite++;},
   putProvider:async(entries:readonly {artworkKey:string}[],artwork:ValidatedArtwork)=>{
    readwrite++;
    for(const {artworkKey} of entries){
     puts.push(artworkKey);
     disk.set(artworkKey,{...disk.get(artworkKey)!,blob:artwork.blob,sha256:artwork.sha256});
    }
   },
   setLimits:async()=>{},setProtectedKeys:()=>{},providerMisses:async()=>new Map(),
  }});
  const bitmap=globalThis.createImageBitmap;
  globalThis.createImageBitmap=(async()=>({width:1,height:1,close(){}})) as typeof createImageBitmap;
  const provider=fakeProvider(()=>({state:'miss'}));
  const prefetcher=new ArtworkPrefetcher({cache,provider,readLocal:localUnrecorded()});
  try{
   prefetcher.schedule([job(1,{key,aliasKeys:aliases})]);await prefetcher.resume();
   assert.deepEqual({touches,puts,readwrite,requests:provider.calls},{
    touches:[],puts:mismatched?['provider:'+aliases[0]]:[],readwrite:mismatched?1:0,requests:0,
   });
   assert.equal(disk.get('provider:'+aliases[0])?.sha256,sha256);
   assert.equal(prefetcher.stats.outcomes[key],'cached');
  }finally{prefetcher.dispose();cache.retire();globalThis.createImageBitmap=bitmap;}
 });
}

test('T42 · lectura local por lote respeta portadas manuales listas y omitidas',async()=>{
 const cache=new PlayerArtworkCache(),provider=fakeProvider(()=>({state:'miss'}));let calls=0;
 const prefetcher=new ArtworkPrefetcher({cache,provider,readLocalBatch:async ids=>{calls++;assert.deepEqual(ids,['ready','hidden']);return new Map([['ready',{state:'ready' as const,manual:true}],['hidden',{state:'omitted' as const,manual:true}]]);},fetchCatalog:async()=>null,online:()=>true,visible:()=>true,idle:()=>true});
 try{prefetcher.schedule([job(99,{trackIds:['ready','hidden']})]);await prefetcher.resume();assert.equal(calls,1);assert.equal(provider.calls,0);}finally{prefetcher.dispose();cache.retire();}
});


test('recopilatorio comprobado una vez conserva alias y respeta identidad explícita',async()=>{
 const originalBitmap=globalThis.createImageBitmap;globalThis.createImageBitmap=(async()=>({width:1,height:1,close(){}})) as typeof createImageBitmap;
 const stored=new Map<string,ProviderMiss>(),cache=new PlayerArtworkCache();
 cache.providerMisses=async keys=>new Map([...stored].filter(([key])=>keys.has(key)));
 cache.saveProviderMiss=async(key,value)=>{stored.set(key,value);};
 const provider=fakeProvider(()=>({state:'hit',album:'Greatest Hits',image}));
 const q:PlayerArtworkQuery={title:'Song',artist:'Artist',album:null,durationSeconds:100};
 const first=job(999,{query:q,aliasKeys:['alias']});
 const open=()=>new ArtworkPrefetcher({cache,provider,readLocal:localUnrecorded()});
 let prefetcher=open();
 try{
  await cache.saveProvider(first.key,'Greatest Hits',image);prefetcher.schedule([first]);await prefetcher.resume();
  assert.equal(provider.calls,1);assert.ok(await cache.peekProvider('alias'));
  prefetcher.dispose();prefetcher=open();prefetcher.schedule([first]);await prefetcher.resume();assert.equal(provider.calls,1);
  for(const explicit of [{...q,album:'Greatest Hits'},{...q,editionId:3,trackId:4}]){
   prefetcher.dispose();prefetcher=open();prefetcher.schedule([{...first,query:explicit}]);await prefetcher.resume();assert.equal(provider.calls,1);
  }
 }finally{prefetcher.dispose();cache.retire();globalThis.createImageBitmap=originalBitmap;}
});

function spotifyJob(n:number,withQuery:boolean){
 return {key:`[spotify:${n}]`,aliasKeys:[] as string[],trackIds:[`track:s${n}`],query:withQuery?{title:`Tema ${n}`,artist:'Artista',album:null,durationSeconds:215}:null,spotifyTrackId:String(n).padStart(22,'0'),fuzzy:withQuery,tier:'rest' as const};
}
async function withSpotifyHarness<T>(run:(h:{clock:()=>number;advance:(ms:number)=>void;calls:{id:string;at:number}[];misses:{key:string;signature:string}[];sleeps:number[]})=>Promise<T>){
 const originalBitmap=globalThis.createImageBitmap,descriptor=Object.getOwnPropertyDescriptor(globalThis,'indexedDB');
 let t=1_000_000,idbTouched=0;
 globalThis.createImageBitmap=(async()=>({width:1,height:1,close(){}})) as typeof createImageBitmap;
 Object.defineProperty(globalThis,'indexedDB',{configurable:true,get(){idbTouched++;throw Error('pulso-web-local-v1 no se toca');}});
 try{
  const result=await run({clock:()=>t,advance:ms=>{t+=ms;},calls:[],misses:[],sleeps:[]});
  assert.equal(idbTouched,0,'0 accesos a pulso-web-local-v1');
  return result;
 }finally{globalThis.createImageBitmap=originalBitmap;if(descriptor)Object.defineProperty(globalThis,'indexedDB',descriptor);else delete (globalThis as {indexedDB?:unknown}).indexedDB;}
}

test('T56-C1-U3 · Spotify: 600 ms entre pedidos, un 429 pausa 60 s sin perder la cola y solo escribe en T26',async()=>{
 await withSpotifyHarness(async h=>{
  const cache=new PlayerArtworkCache();let limitedOnce=false;
  const saved:string[]=[];const original=cache.saveProvider.bind(cache);
  cache.saveProvider=async(key,...rest)=>{saved.push(key);return original(key,...rest);};
  const prefetcher=new ArtworkPrefetcher({cache,provider:fakeProvider(()=>({state:'miss'})),readLocal:localUnrecorded(),online:()=>true,visible:()=>true,idle:()=>true,now:h.clock,
   sleep:async ms=>{h.sleeps.push(ms);h.advance(ms);},
   fetchCatalog:async()=>image.blob,
   spotifyRelease:async id=>{
    h.calls.push({id,at:h.clock()});
    if(id.endsWith('0003')&&!limitedOnce){limitedOnce=true;throw new RateLimited(new Response(null,{status:429}));}
    return {title:'Álbum '+id,artworkUrl:`https://i.scdn.co/image/${id}`};
   }});
  const jobs=Array.from({length:6},(_,i)=>spotifyJob(i+1,i%2===0));
  prefetcher.schedule(jobs);await prefetcher.resume();
  assert.equal(h.calls.length,3,'se detiene en el 429');
  const until=prefetcher.stats.pausedUntil;assert.ok(until>=h.clock()+59_000&&until<=h.clock()+60_000,'pausa de 60 s');
  assert.equal(Object.keys(prefetcher.stats.outcomes).length,2,'la pista limitada no se marca como hecha');
  for(let i=1;i<h.calls.length;i++)assert.ok(h.calls[i].at-h.calls[i-1].at>=600,'al menos 600 ms entre pedidos');
  h.advance(60_001);await prefetcher.resume();
  assert.equal(h.calls.length,7,'la cola se reanuda y repite solo la pista limitada');
  assert.deepEqual(saved.sort(),jobs.map(job=>job.key).sort(),'una portada por fila, en la clave de fila');
  for(let i=1;i<h.calls.length;i++)if(i!==3)assert.ok(h.calls[i].at-h.calls[i-1].at>=600);
  assert.ok(jobs.every(job=>prefetcher.stats.outcomes[job.key]==='hit'));
  prefetcher.dispose();cache.retire();
 });
});

test('T57-H4-U2 · un fallo de red de Spotify no escribe la caché negativa y se reintenta; un 404 sí',async()=>{
 await withSpotifyHarness(async h=>{
  const cache=new PlayerArtworkCache();
  cache.saveProviderMiss=async(key,miss)=>{h.misses.push({key,signature:miss.signature});};
  let failing=true;
  const provider=fakeProvider(()=>({state:'miss',definitive:true}));
  const prefetcher=new ArtworkPrefetcher({cache,provider,readLocal:localUnrecorded(),online:()=>true,visible:()=>true,idle:()=>true,now:h.clock,sleep:async ms=>{h.advance(ms);},
   fetchCatalog:async()=>null,spotifyRelease:async id=>{h.calls.push({id,at:h.clock()});if(failing)throw new Error('network');return null;}});
  const job=spotifyJob(1,false);
  try{
  prefetcher.schedule([job]);await prefetcher.resume();
  assert.equal(h.misses.length,0,'el fallo de red no se guarda 7 días');
  assert.notEqual(prefetcher.stats.outcomes[job.key],'miss');
  failing=false;h.advance(31_000);await prefetcher.resume();
  assert.equal(h.calls.length,2,'se reintenta');
  assert.deepEqual(h.misses.map(m=>m.key),[job.key],'una respuesta sin portada sí entra en la caché negativa');
  }finally{prefetcher.dispose();cache.retire();}
 });
});

test('T56-C1-U4 · Spotify sin portada prueba iTunes y, si falla, registra el fallo en la caché negativa',async()=>{
 await withSpotifyHarness(async h=>{
  const cache=new PlayerArtworkCache();
  cache.saveProviderMiss=async(key,miss)=>{h.misses.push({key,signature:miss.signature});};
  const provider=fakeProvider(()=>({state:'miss',definitive:true}));
  const prefetcher=new ArtworkPrefetcher({cache,provider,readLocal:localUnrecorded(),online:()=>true,visible:()=>true,idle:()=>true,now:h.clock,sleep:async ms=>{h.advance(ms);},
   fetchCatalog:async()=>null,spotifyRelease:async id=>{h.calls.push({id,at:h.clock()});return null;}});
  const withQuery=spotifyJob(1,true),withoutQuery=spotifyJob(2,false);
  prefetcher.schedule([withQuery,withoutQuery]);await prefetcher.resume();
  assert.equal(provider.calls,1,'iTunes solo con la consulta de v76 (duración > 0)');
  assert.equal(h.calls.length,2);
  assert.equal(prefetcher.stats.outcomes[withQuery.key],'miss');assert.equal(prefetcher.stats.outcomes[withoutQuery.key],'miss');
  assert.deepEqual(h.misses.map(m=>m.key).sort(),[withQuery.key,withoutQuery.key].sort(),'ambos fallos quedan registrados');
  assert.ok(h.misses.find(m=>m.key===withoutQuery.key)!.signature.startsWith('v3s:'));
  prefetcher.dispose();cache.retire();
 });
});

const worker502=(upstreamStatus:number|undefined,reason='upstream-response')=>new Response(JSON.stringify({error:'unavailable',reason,upstreamStatus}),{status:502,headers:{'content-type':'application/json'}});
async function withWorker<T>(answer:(id:string)=>Response,run:()=>Promise<T>){
 const original=globalThis.fetch;globalThis.fetch=(async(input:RequestInfo|URL)=>answer(String(input).split('/').pop()!)) as typeof fetch;
 try{return await run();}finally{globalThis.fetch=original;}
}
const openSpotify=(h:{clock:()=>number;advance:(ms:number)=>void;calls:{id:string;at:number}[]},cache:PlayerArtworkCache,extra:Record<string,unknown>={})=>new ArtworkPrefetcher({cache,provider:fakeProvider(()=>({state:'miss',definitive:true})),readLocal:localUnrecorded(),online:()=>true,visible:()=>true,idle:()=>true,now:h.clock,sleep:async (ms:number)=>{h.advance(ms);},
 fetchCatalog:async()=>image.blob,spotifyRelease:async (id:string)=>{h.calls.push({id,at:h.clock()});return readSpotifyRelease(id,new AbortController().signal);},...extra} as never);

test('T57-H4-U3 · el 502 real con upstreamStatus 404 entra en la caché negativa; con 429 es transitorio',async()=>{
 await withSpotifyHarness(async h=>{
  const cache=new PlayerArtworkCache();cache.saveProviderMiss=async(key,miss)=>{h.misses.push({key,signature:miss.signature});};
  const prefetcher=openSpotify(h,cache);
  try{
   await withWorker(()=>worker502(404),async()=>{prefetcher.schedule([spotifyJob(1,false)]);await prefetcher.resume();});
   assert.deepEqual(h.misses.map(m=>m.key),['[spotify:1]'],'404 de Spotify: caché negativa');
   await withWorker(()=>worker502(429),async()=>{prefetcher.schedule([spotifyJob(1,false),spotifyJob(2,false)]);await prefetcher.resume();});
   assert.equal(h.misses.length,1,'429 de Spotify: nada nuevo en la caché negativa');
   assert.notEqual(prefetcher.stats.outcomes['[spotify:2]'],'miss');
  }finally{prefetcher.dispose();cache.retire();}
 });
});

test('T57-H4-U4 · tras 3 fallos seguidos de Spotify se pausa solo Spotify: la pista con consulta pasa a iTunes y el resto espera',async()=>{
 await withSpotifyHarness(async h=>{
  const cache=new PlayerArtworkCache(),misses:string[]=[];cache.saveProviderMiss=async key=>{misses.push(key);};
  const provider=fakeProvider(()=>({state:'hit',album:'Edición',image}));
  const prefetcher=openSpotify(h,cache,{provider});
  const jobs=[spotifyJob(1,false),spotifyJob(2,false),spotifyJob(3,false),spotifyJob(4,true),spotifyJob(5,false)];
  try{
   await withWorker(()=>worker502(429),async()=>{
    prefetcher.schedule(jobs);await prefetcher.resume();
    assert.equal(h.calls.length,3,'3 fallos y Spotify se pausa');
    assert.equal(provider.calls,1,'la pista con consulta prueba iTunes mientras tanto');
    assert.equal(prefetcher.stats.outcomes[jobs[3].key],'hit');
    assert.equal(prefetcher.stats.outcomes[jobs[4].key],undefined,'la pista sin consulta espera');
    assert.deepEqual(misses.filter(key=>!key.startsWith('compilation:')),[],'ningún fallo se guarda 7 días');
    h.advance(61_000);await prefetcher.resume();
    assert.ok(h.calls.length>3,'Spotify se reanuda tras el backoff');
   });
  }finally{prefetcher.dispose();cache.retire();}
 });
});

test('T57-R2-U3 · un fallo negativo `v3:` heredado de v89 no bloquea la consulta a Spotify',async()=>{
 await withSpotifyHarness(async h=>{
  const cache=new PlayerArtworkCache(),row=spotifyJob(1,true);
  cache.providerMisses=async keys=>new Map([...new Map([[row.key,{until:h.clock()+day,signature:'v3:'+JSON.stringify(row.query)}]])].filter(([key])=>keys.has(key)));
  const saved:string[]=[],original=cache.saveProvider.bind(cache);cache.saveProvider=async(key,...rest)=>{saved.push(key);return original(key,...rest);};
  const prefetcher=new ArtworkPrefetcher({cache,provider:fakeProvider(()=>({state:'miss'})),readLocal:localUnrecorded(),online:()=>true,visible:()=>true,idle:()=>true,now:h.clock,sleep:async ms=>{h.advance(ms);},
   fetchCatalog:async()=>image.blob,spotifyRelease:async id=>{h.calls.push({id,at:h.clock()});return {title:'Álbum',artworkUrl:'https://i.scdn.co/image/'+'a'.repeat(40)};}});
  try{prefetcher.schedule([row]);await prefetcher.resume();assert.equal(h.calls.length,1,'Spotify se consulta');assert.deepEqual(saved,[row.key]);}
  finally{prefetcher.dispose();cache.retire();}
 });
});

test('T57-R2-U4 · un fallo puntual de la imagen suma un intento y se reintenta, sin fallo negativo ni spotifyTried',async()=>{
 await withSpotifyHarness(async h=>{
  const cache=new PlayerArtworkCache(),misses:string[]=[];cache.saveProviderMiss=async key=>{misses.push(key);};
  let imageFails=true;const row=spotifyJob(1,true),itunes=fakeProvider(()=>({state:'miss',definitive:true}));
  const prefetcher=new ArtworkPrefetcher({cache,provider:itunes,readLocal:localUnrecorded(),online:()=>true,visible:()=>true,idle:()=>true,now:h.clock,sleep:async ms=>{h.advance(ms);},
   fetchCatalog:async()=>imageFails?null:image.blob,spotifyRelease:async id=>{h.calls.push({id,at:h.clock()});return {title:'Álbum',artworkUrl:'https://i.scdn.co/image/'+'b'.repeat(40)};}});
  try{
   prefetcher.schedule([row]);await prefetcher.resume();
   assert.equal(misses.length,0,'sin fallo negativo');assert.equal(itunes.calls,0,'sin iTunes: la fila no se da por perdida');
   assert.equal(prefetcher.stats.attempts[row.key],1);assert.ok(prefetcher.stats.retryAt[row.key]>h.clock(),'reintento programado');
   imageFails=false;h.advance(31_000);await prefetcher.resume();
   assert.equal(prefetcher.stats.outcomes[row.key],'hit');assert.equal(h.calls.length,2,'Spotify se vuelve a consultar');
  }finally{prefetcher.dispose();cache.retire();}
 });
});

test('T57-R2-U5 · el precargador espera a la importación (0 pedidos) y mantiene ≥1 s entre pedidos',async()=>{
 await withSpotifyHarness(async h=>{
  assert.ok(SPOTIFY_GAP_MS>=1000);
  const cache=new PlayerArtworkCache();let importing=true;
  const prefetcher=new ArtworkPrefetcher({cache,provider:fakeProvider(()=>({state:'miss'})),readLocal:localUnrecorded(),online:()=>true,visible:()=>true,idle:()=>!importing,now:h.clock,sleep:async ms=>{h.advance(ms);},
   fetchCatalog:async()=>image.blob,spotifyRelease:async id=>{h.calls.push({id,at:h.clock()});return {title:'Álbum',artworkUrl:'https://i.scdn.co/image/'+'c'.repeat(40)};}});
  try{
   prefetcher.schedule([1,2,3].map(n=>spotifyJob(n,false)));await prefetcher.resume();
   assert.equal(h.calls.length,0,'con una importación activa: 0 pedidos');
   importing=false;await prefetcher.resume();assert.equal(h.calls.length,3);
   for(let i=1;i<3;i++)assert.ok(h.calls[i].at-h.calls[i-1].at>=1000,'≥1 s entre pedidos');
  }finally{prefetcher.dispose();cache.retire();}
 });
});

test('T57-R2-U6 · cada portada de Spotify se guarda una sola vez, en la fila, sin copia de catálogo',async()=>{
 await withSpotifyHarness(async h=>{
  const cache=new PlayerArtworkCache(),saved:string[]=[],args:number[]=[];
  const original=cache.saveProvider.bind(cache);cache.saveProvider=async(key,...rest)=>{saved.push(key);return original(key,...rest);};
  let catalogWrites=0;const loadCatalog=cache.loadCatalog.bind(cache);cache.loadCatalog=((...rest:Parameters<typeof loadCatalog>)=>{catalogWrites++;return loadCatalog(...rest);}) as typeof cache.loadCatalog;
  const prefetcher=new ArtworkPrefetcher({cache,provider:fakeProvider(()=>({state:'miss'})),readLocal:localUnrecorded(),online:()=>true,visible:()=>true,idle:()=>true,now:h.clock,sleep:async ms=>{h.advance(ms);},
   fetchCatalog:(async(...a:unknown[])=>{args.push(a.length);return image.blob;}) as never,spotifyRelease:async id=>({title:'Álbum '+id,artworkUrl:'https://i.scdn.co/image/'+'d'.repeat(40)})});
  try{
   const jobs=[1,2,3].map(n=>spotifyJob(n,false));prefetcher.schedule(jobs);await prefetcher.resume();
   assert.deepEqual(saved.sort(),jobs.map(job=>job.key).sort(),'1 escritura por portada');
   assert.deepEqual(args,[1,1,1],'se descarga con la caché transitoria por defecto');assert.equal(catalogWrites,0);
  }finally{prefetcher.dispose();cache.retire();}
 });
});

test('T56-R3-U1 · una fila de Spotify ya guardada no vuelve a Spotify ni a la imagen en las sesiones siguientes',async()=>{
 await withSpotifyHarness(async h=>{
  const cache=new PlayerArtworkCache(),stored=new Map<string,ProviderMiss>();
  cache.providerMisses=async keys=>new Map([...stored].filter(([key])=>keys.has(key)));
  cache.saveProviderMiss=async(key,value)=>{stored.set(key,value);};
  const row=spotifyJob(1,true);let images=0;
  const open=()=>new ArtworkPrefetcher({cache,provider:fakeProvider(()=>({state:'miss'})),readLocal:localUnrecorded(),online:()=>true,visible:()=>true,idle:()=>true,now:h.clock,sleep:async ms=>{h.advance(ms);},
   fetchCatalog:async()=>{images++;return image.blob;},spotifyRelease:async id=>{h.calls.push({id,at:h.clock()});return {title:'Álbum',artworkUrl:'https://i.scdn.co/image/'+'d'.repeat(40)};}});
  for(let session=0;session<3;session++){const prefetcher=open();try{prefetcher.schedule([row]);await prefetcher.resume();}finally{prefetcher.dispose();}}
  try{assert.equal(h.calls.length,1,'1 pedido a Spotify en 3 sesiones');assert.equal(images,1,'1 imagen en 3 sesiones');}finally{cache.retire();}
 });
});

test('T56-R3-U2 · tras 2 fallos de imagen de Spotify en la misma fila, la fila con consulta prueba iTunes',async()=>{
 await withSpotifyHarness(async h=>{
  const cache=new PlayerArtworkCache(),itunes=fakeProvider(()=>({state:'hit',album:'Álbum',image}));let imageCalls=0;
  const row=spotifyJob(1,true);
  const prefetcher=new ArtworkPrefetcher({cache,provider:itunes,readLocal:localUnrecorded(),online:()=>true,visible:()=>true,idle:()=>true,now:h.clock,sleep:async ms=>{h.advance(ms);},
   fetchCatalog:async()=>{imageCalls++;return null;},spotifyRelease:async id=>{h.calls.push({id,at:h.clock()});return {title:'Álbum',artworkUrl:'https://i.scdn.co/image/'+'e'.repeat(40)};}});
  try{
   prefetcher.schedule([row]);await prefetcher.resume();
   assert.equal(itunes.calls,0,'el primer fallo solo se reintenta');
   h.advance(31_000);await prefetcher.resume();
   assert.equal(imageCalls,2);assert.equal(itunes.calls,1,'al segundo fallo prueba iTunes');assert.equal(prefetcher.stats.outcomes[row.key],'hit');
  }finally{prefetcher.dispose();cache.retire();}
 });
});
