import test, {type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {MessageChannel,Worker} from 'node:worker_threads';
import {audioMetadataView} from '../../src/imports/artwork';
import {importFileDetailed} from '../../src/imports/import-file';
import {cleanupOperation,type ImportOperation} from '../../src/storage/import-operations';
import {assertDatabaseUse,closeDatabase,openDatabase,registerDatabaseAdmissionPolicy,revalidateDatabaseRealm,admittedTransaction,committed} from '../../src/storage/database';
import {realmControl} from '../../src/storage/database-realm-protocol';
import {FixtureStore,CHUNK_SIZE} from '../../src/storage/assets';
import {readSongAliasesFrom,readSongAliasKeys,readSongDisplayArtist,rememberSongAlias,songChoiceKey,type SongChoice,type SongPlaybackAttempt} from '../../src/library/selected-song';
import {downloadLibrarySelection} from '../../src/library/library-download';
import {readLibraryDownloadCheckpoint,writeLibraryDownloadCheckpoint} from '../../src/library/library-download-checkpoint';
import {waitForSongAdmission} from '../../src/library/song-admission';
import {runAlbumDownload,type AlbumCoordinator} from '../../src/library/album-download';
import {downloadNotifications} from '../../src/pwa/download-notifications';
import {PlayerArtworkProvider,type PlayerArtworkQuery} from '../../src/library/player-artwork-provider';
import {PlayerArtworkCache} from '../../src/library/player-artwork-cache';
import {ArtworkPrefetcher} from '../../src/library/artwork-prefetch';
import type {LocalAsset,LinkedTrack} from '../../src/library/library';
import type {ValidatedArtwork} from '../../src/cache/thumbnail';

const uuid=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const sha='a'.repeat(64);
const asset:LocalAsset={id:uuid(1),namespace:'local',storageKey:uuid(2),bytes:1,sha256:sha,mime:'audio/wav',chunks:1,state:'complete',revision:1,chunkSize:65536,retention:'kept',backend:'idb'};
const track:LinkedTrack={id:uuid(3),assetId:asset.id,title:'Tema',artist:'Artista',album:'Edición',duration:60,revision:1,favorite:false,createdAt:new Date(0).toISOString(),manualOverrides:{},audioFingerprint:{algorithm:'sha256',sha256:sha,bytes:1}};
const job:ImportOperation={version:1,operationId:uuid(4),owner:uuid(5),revision:1,state:'publishing',backend:asset.backend,storageKey:asset.storageKey,bytes:1,expectedBytes:1,asset,track,expectedAssetRevision:0};
const current=()=>true;
const nextTurn=()=>new Promise<void>(resolve=>setImmediate(resolve));
function installGlobal(t:TestContext,key:string,value:unknown){
 const saved=Object.getOwnPropertyDescriptor(globalThis,key);
 Object.defineProperty(globalThis,key,{value,configurable:true});
 t.after(()=>{if(saved)Object.defineProperty(globalThis,key,saved);else Reflect.deleteProperty(globalThis,key);});
}
function deferred<T>(){
 let resolve!:(value:T)=>void;
 const promise=new Promise<T>(done=>{resolve=done;});
 return {resolve,promise};
}
type Rows=Record<string,[IDBValidKey,unknown][]>;
const keyOf=(key:IDBValidKey)=>JSON.stringify(key);
function installDatabase(t:TestContext,rows:Rows={},cursorRead=()=>{}){
 // Control native request delivery and clone each value at the IDB boundary.
 const writes:{store:string;value:unknown}[]=[];
 const respond=<T>(result:T)=>{
  const req={result,onsuccess:()=>{}};
  queueMicrotask(()=>req.onsuccess());
  return req;
 };
 installGlobal(t,'indexedDB',{open:()=>respond(Object.assign(new EventTarget(),{close(){},transaction(){
  let aborted=false;
  const tx=Object.assign(new EventTarget(),{oncomplete:()=>{},onabort:()=>{},abort(){aborted=true;tx.onabort();tx.dispatchEvent(new Event('abort'));},objectStore(name:string){
   const table=rows[name]??=[];
   const find=(key:IDBValidKey)=>table.findIndex(([stored])=>keyOf(stored)===keyOf(key));
   const select=(range?:{lower:IDBValidKey},count?:number)=>table.filter(([key])=>!range||
    Array.isArray(key)&&Array.isArray(range.lower)&&range.lower.every((part,i)=>key[i]===part)).slice(0,count);
   return {
    get:(key:IDBValidKey)=>respond(structuredClone(table[find(key)]?.[1])),
    openCursor(range:{lower:IDBValidKey}){
     const entries=select(range);let index=0;
     const req=respond<unknown>(null);
     const next=()=>{
      const entry=entries[index++];
      if(entry)cursorRead();
      req.result=entry?{key:entry[0],value:structuredClone(entry[1]),continue:()=>queueMicrotask(()=>{next();req.onsuccess();})}:null;
     };
     next();return req;
    },
    count:(range:{lower:IDBValidKey})=>respond(select(range).length),
    getAll:(range?:{lower:IDBValidKey},count?:number)=>respond(structuredClone(select(range,count).map(([,value])=>value))),
    getAllKeys:(range?:{lower:IDBValidKey},count?:number)=>respond(structuredClone(select(range,count).map(([key])=>key))),
    put(value:unknown,key:IDBValidKey){
     const index=find(key),entry:[IDBValidKey,unknown]=structuredClone([key,value]);
     if(index<0)table.push(entry);else table[index]=entry;
     writes.push({store:name,value:entry[1]});
    },
   };
  }});
  setImmediate(()=>{if(!aborted){tx.oncomplete();tx.dispatchEvent(new Event('complete'));}});
  return tx;
 }}))});
 installGlobal(t,'IDBKeyRange',{bound:(lower:IDBValidKey,upper:IDBValidKey)=>({lower,upper})});
 return writes;
}
const owned=(operation:ImportOperation):Rows=>({
 jobs:[[operation.operationId,operation]],
 settings:[[['asset-ownership',operation.backend,operation.storageKey],{operationId:operation.operationId,owner:operation.owner,everPublished:false}]],
});

test('T50-U1.1 returns uncertain for a durable publishing replay',async t=>{
 installDatabase(t,owned(job));
 installGlobal(t,'navigator',{locks:{request:(_name:string,run:()=>unknown)=>run()}});
 const result=await importFileDetailed(new File([],'unused.wav'),new AbortController().signal,undefined,{operationId:job.operationId});
 assert.equal(result.outcome.primary?.code,'imports-unresolved');
 assert.equal(result.outcome.status,'uncertain');
 assert.equal(result.outcome.writeState,'unknown');
 assert.equal(result.outcome.recoveryRequired,true);
});

test('T50-U1.2 validates 50,000 MP4 sample descriptions with bounded Blob reads',async()=>{
 const entries=50_000,raw=Buffer.alloc(16+entries*8);
 raw.writeUInt32BE(raw.length);raw.write('stsd',4);raw.writeUInt32BE(entries,12);
 for(let offset=16;offset<raw.length;offset+=8){raw.writeUInt32BE(8,offset);raw.write('mp4a',offset+4);}
 let slices=0;
 class CountedFile extends File {
  override slice(start?:number,end?:number,type?:string){
   slices++;
   return super.slice(start,end,type);
  }
 }
 const file=new CountedFile([raw],'table.m4a');
 assert.equal(await audioMetadataView(file,'audio/mp4'),file);
 assert.ok(slices<=5);
 slices=0;
 raw.writeUInt32BE(16,raw.length-8);
 await assert.rejects(audioMetadataView(new CountedFile([raw],'invalid.m4a'),'audio/mp4'),{name:'Error',message:'tag-invalid'});
 assert.ok(slices<=5);
});

test('T50-U1.3 the first terminal cleanup write seals a confirmed duplicate',async t=>{
 const staging:ImportOperation={...job,backend:'opfs',state:'cleanup',asset:{...asset,backend:'opfs'},result:{track,duplicate:true}};
 const writes=installDatabase(t,owned(staging));
 const removed:string[]=[];
 installGlobal(t,'navigator',{
  locks:{request:(_name:string,run:()=>unknown)=>run()},
  storage:{getDirectory:async()=>({getDirectoryHandle:async()=>({removeEntry:async(key:string)=>{removed.push(key);}})})},
 });
 const result=await cleanupOperation(staging);
 assert.deepEqual(removed,[staging.storageKey]);
 assert.deepEqual(writes.map(write=>write.value),[result]);
 assert.equal(result.state,'sealed');
 assert.deepEqual(result.result,staging.result);
});

test('T50-U1.6 one-byte stream reads persist full chunks plus one partial chunk',async t=>{
 const writes=installDatabase(t);
 const raw=new Uint8Array(CHUNK_SIZE+3).map((_,i)=>i%251);
 const fixture={id:'synthetic',file:'test.mp3',mime:'audio/mpeg',bytes:raw.length,sha256:createHash('sha256').update(raw).digest('hex')};
 let offset=0;
 const source=new ReadableStream<Uint8Array>({pull(controller){
  if(offset===raw.length)controller.close();
  else controller.enqueue(raw.subarray(offset,++offset));
 }});
 const store=new FixtureStore();
 const manifest=await store.save(fixture,source,new AbortController().signal);
 assert.equal(manifest.chunks,2);
 assert.deepEqual(writes.filter(write=>write.store==='chunks').map(write=>(write.value as Uint8Array).length),[CHUNK_SIZE,3]);
 assert.deepEqual(await store.verify(fixture),manifest);
});

test('T50-U1.7 delivery after the last revalidation policy is removed keeps admission closed',async t=>{
 const db=Object.assign(new EventTarget(),{close(){}});
 const requests:{result:typeof db;onblocked?:()=>void;onsuccess?:()=>void}[]=[];
 installGlobal(t,'indexedDB',{open(){const req={result:db};requests.push(req);return req;}});
 const blocked=openDatabase();requests[0].onblocked?.();await assert.rejects(blocked);
 requests[0].onsuccess?.();
 const policy={open:current,use:current,revalidate:current};
 const remove=registerDatabaseAdmissionPolicy(policy);
 const retry=revalidateDatabaseRealm();remove();requests[1].onsuccess?.();
 await assert.rejects(retry);
 assert.throws(()=>assertDatabaseUse('read'));
 const restore=registerDatabaseAdmissionPolicy(policy);
 try{const recovered=revalidateDatabaseRealm();requests[2].onsuccess?.();await recovered;}
 finally{restore();}
});

test('T50-U2.8 bulk alias reads visit and retain at most 2,000 of 2,500 existing rows',async t=>{
 const choice=(n:number):SongChoice=>({source:'itunes',id:'itunes:1:1:1:'+n,title:track.title,artist:track.artist,album:track.album,duration:track.duration});
 const keys=Array.from({length:2500},(_,i)=>songChoiceKey(choice(i+1))!);
 let visited=0;
 assert.ok(keys.every(Boolean));
 installDatabase(t,{tracks:[[track.id,{...track,catalogChoice:choice(1)}]],assets:[[asset.id,asset]],
  settings:keys.map(key=>[['music-catalog-alias',1,key],{version:1,key,trackId:track.id,sha256:sha,bytes:1}]),
 },()=>{visited++;});
 assert.equal(await rememberSongAlias(choice(2501),track.id,sha,1,current),false);
 const db=await openDatabase();
 try{
  const tx=admittedTransaction(db,'settings'),done=committed(tx);
  const aliases=await readSongAliasesFrom(tx.objectStore('settings'));await done;
  assert.deepEqual([...aliases.keys()],keys.slice(0,2000));
  assert.equal(visited,2000);
 }finally{closeDatabase(db);}
 assert.equal((await readSongAliasKeys(track,current)).size,2000);
 assert.equal(await readSongDisplayArtist(track,current),track.artist);
});

const attempt:SongPlaybackAttempt={current,lookup:async()=>null,
 save:async()=>{throw Error('unexpected save');},addToLibrary:async()=>false,play:async()=>'failed'};

test('T50-U2.9 closing before retry preserves the missing receipt and candidates across starts',async t=>{
 const data=new Map<string,string>();
 installGlobal(t,'localStorage',{getItem:(key:string)=>data.get(key)??null,setItem:(key:string,value:string)=>data.set(key,value)});
 const account=uuid(6),pending={kind:'save' as const,index:0,operationId:job.operationId,attempts:[{digest:sha,rowKey:'b'.repeat(64)}]};
 writeLibraryDownloadCheckpoint(account,{id:uuid(7),trackIds:[track.id],cursor:0,pending});
 let reconciled=0;
 for(let run=0;run<2;run++){
  const abort=new AbortController();
  const outcome=await downloadLibrarySelection({tracks:[track],attempt:{...attempt,
   reconcileDownload:async id=>{assert.equal(id,job.operationId);reconciled++;return {state:'missing',trackId:null};},
   waitForDownload:async()=>{abort.abort();return false;},
  },client:{searchSnapshot:()=>({available:false})} as never,providers:[],revision:1,current,signal:abort.signal,update:()=>{},
   checkpoint:readLibraryDownloadCheckpoint(account)!,saveCheckpoint:value=>writeLibraryDownloadCheckpoint(account,value)});
  assert.equal(outcome,'stopped');
  const saved=readLibraryDownloadCheckpoint(account);
  assert.equal(saved?.pending,null);
  assert.deepEqual(saved?.candidateHistory,[[track.id,pending.attempts]]);
 }
 assert.equal(reconciled,1);
});

test('T50-U2.10 abort settles admission even when unsubscribe throws',async t=>{
 const abort=new AbortController(),remove=t.mock.method(abort.signal,'removeEventListener');
 const waiting=waitForSongAdmission({current,ready:()=>false,signal:abort.signal,subscribe:()=>()=>{throw Error('cleanup');}});
 abort.abort();
 assert.equal(await waiting,false);
 assert.equal(remove.mock.calls.length,1);
});

test('T50-U2.11 album coordination releases after listener, unsubscribe and final notification exceptions',async t=>{
 let finalFailure=false;
 t.mock.method(downloadNotifications,'notify',(_type:unknown,_run:unknown,_title:unknown,_message:unknown,final:boolean)=>{
  if(final&&finalFailure)throw Error('final notification');
 });
 const detail={edition:{id:1,title:'Álbum',artist:'Artista',trackCount:0,releaseDate:null},tracks:[]};
 for(const stage of ['listener','unsubscribe','notification']){
  const coordinator:AlbumCoordinator={running:false,uncertainTracks:new Set(),remoteClock:{settledAt:0},rows:new Map(),listeners:new Set()};
  if(stage==='listener')coordinator.listeners.add(()=>{throw Error('initial listener');});
  finalFailure=stage==='notification';
  const params={detail,coordinator,attempt,client:{snapshot:()=>({phase:'disconnected'}),subscribeSearch:()=>()=>{
   if(stage==='unsubscribe')throw Error('unsubscribe');
  }} as never,scope:'test',revision:undefined,provider:null,providers:[],management:()=>null};
  await assert.rejects(runAlbumDownload(params),/initial listener|unsubscribe|final notification/);
  assert.equal(coordinator.running,false);
  assert.equal(coordinator.active,undefined);
  finalFailure=false;coordinator.listeners.clear();
  assert.notEqual(await runAlbumDownload({...params,client:null}),'deferred');
 }
});

const query:PlayerArtworkQuery={title:'Tema',artist:'Artista',album:'Edición',durationSeconds:60,editionId:1,trackId:2};
test('T50-U2.12 a cancelled middle request cannot bypass a newly established iTunes cooldown',async t=>{
 t.mock.timers.enable({apis:['Date','setTimeout'],now:100_000});
 const first=deferred<Response>(),entered=deferred<void>();
 const calls:number[]=[];
 const provider=new PlayerArtworkProvider(async()=>{
  calls.push(Date.now());
  if(calls.length===1){entered.resolve();return first.promise;}
  return new Response(null,{status:404});
 });
 const a=provider.loadDetailed(query,{signal:new AbortController().signal,current});
 await entered.promise;
 const abortB=new AbortController(),abortC=new AbortController();
 const b=provider.loadDetailed(query,{signal:abortB.signal,current});
 const c=provider.loadDetailed(query,{signal:abortC.signal,current});
 abortB.abort();await b;await nextTurn();
 t.mock.timers.tick(1000);
 first.resolve(new Response(null,{status:429}));
 assert.deepEqual(await a,{state:'transient',retryAfterMs:60000});
 t.mock.timers.tick(2200);await nextTurn();
 assert.deepEqual(calls,[100_000]);
 abortC.abort();await c;
 t.mock.timers.tick(61_000);
 assert.equal((await provider.loadDetailed(query,{signal:new AbortController().signal,current})).state,'miss');
 assert.deepEqual(calls,[100_000,164_200]);
});

const baseJob={key:'edition',aliasKeys:[],trackIds:[],fuzzy:false,tier:'rest' as const,query:null};
const image:ValidatedArtwork={state:'ready',blob:new Blob(['synthetic']),mime:'image/png',width:1,height:1,sha256:sha};
const environment={online:current,visible:current,idle:current,readLocalBatch:async()=>new Map()};

test('T50-U2.13 ignores replaced catalog work that returns after the new URL is scheduled',async()=>{
 const cache=new PlayerArtworkCache(),a=deferred<Blob>(),enteredA=deferred<void>(),b=deferred<Blob>(),enteredB=deferred<void>();
 const prefetcher=new ArtworkPrefetcher({...environment,cache,provider:{loadDetailed:async()=>({state:'miss'})},
  fetchCatalog:url=>{if(url==='A'){enteredA.resolve();return a.promise;}enteredB.resolve();return b.promise;}});
 try{
  prefetcher.schedule([{...baseJob,catalogUrl:'A'}]);
  const run=prefetcher.resume();await enteredA.promise;
  prefetcher.schedule([{...baseJob,catalogUrl:'B'}]);
  a.resolve(image.blob);
  await Promise.race([run,enteredB.promise]);
  assert.equal(prefetcher.stats.outcomes.edition,undefined);
  b.resolve(image.blob);await run;
  assert.equal(prefetcher.stats.outcomes.edition,'hit');
 }finally{prefetcher.dispose();cache.retire();}
});

test('T50-U2.13 ignores provider work replaced while reading aliases for the same query',async t=>{
 const cache=new PlayerArtworkCache(),aliases=deferred<Map<string,string>>(),entered=deferred<void>();
 const keys=cache.matchingProviderKeys.bind(cache);
 t.mock.method(cache,'matchingProviderKeys',(ids:readonly string[])=>{
  if(ids.length===1&&ids[0]==='A'){entered.resolve();return aliases.promise;}
  return keys(ids);
 });
 const save=t.mock.method(cache,'saveProvider',async()=>image.blob);
 let requests=0;
 const prefetcher=new ArtworkPrefetcher({...environment,cache,provider:{loadDetailed:async()=>++requests===1?{state:'hit',album:'A',image}:{state:'miss'}}});
 try{
  prefetcher.schedule([{...baseJob,query,aliasKeys:['A']}]);
  const run=prefetcher.resume();await entered.promise;
  prefetcher.schedule([{...baseJob,query,aliasKeys:['B']}]);
  aliases.resolve(new Map());await run;
  assert.equal(save.mock.calls.length,0);
  assert.equal(requests,2);
  assert.equal(prefetcher.stats.outcomes.edition,'miss');
 }finally{prefetcher.dispose();cache.retire();}
});

test('T50-U2.13 an invalid cached compilation falls back to the provider hit',async()=>{
 const cache=new PlayerArtworkCache();
 cache.set(baseJob.key,{album:'Greatest Hits',blob:new Blob(['invalid cached image'])});
 const prefetcher=new ArtworkPrefetcher({...environment,cache,provider:{loadDetailed:async()=>({state:'hit',album:'Greatest Hits',image})}});
 try{
  prefetcher.schedule([{...baseJob,query:{...query,album:null,editionId:undefined},aliasKeys:['alias']}]);
  await prefetcher.resume();
  assert.equal(prefetcher.stats.outcomes.edition,'hit');
  assert.equal(cache.get('alias')?.blob,image.blob);
 }finally{prefetcher.dispose();cache.retire();}
});

test('T50-U2.14 changing the completed catalog URL runs the replacement',async()=>{
 const cache=new PlayerArtworkCache(),requests:string[]=[];
 const prefetcher=new ArtworkPrefetcher({...environment,cache,provider:{loadDetailed:async()=>({state:'miss'})},
  fetchCatalog:async url=>{requests.push(url);return image.blob;}});
 try{
  prefetcher.schedule([{...baseJob,catalogUrl:'A'}]);await prefetcher.resume();
  prefetcher.schedule([{...baseJob,catalogUrl:'B'}]);await prefetcher.resume();
  assert.deepEqual(requests,['A','B']);
 }finally{prefetcher.dispose();cache.retire();}
});

for(const [point,module,type] of [[4,'metadata-rescan','inspect'],[5,'local-copy','verify']] as const){
 test(`T50-U1.${point} ${module} releases the generation lock granted after cancellation`,{timeout:30_000},async()=>{
  const identity={version:1,requestId:uuid(9),token:uuid(10)};
  const worker=new Worker(`
   const {parentPort,workerData:data}=require('node:worker_threads');
   require('tsx/cjs');
   globalThis.postMessage=()=>{};
   const response=result=>{
    const request={result};
    queueMicrotask(()=>request.onsuccess());
    return request;
   };
   globalThis.indexedDB={open:()=>response(Object.assign(new EventTarget(),{
    close(){},transaction(){
     const tx=Object.assign(new EventTarget(),{objectStore:()=>({get:()=>response(data.asset)})});
     setImmediate(()=>tx.oncomplete());
     return tx;
    },
   }))};
   Object.defineProperty(globalThis,'navigator',{value:{locks:{request:async(_key,options,hold)=>{
    if(options.mode!=='shared')throw Error('expected shared lock');
    parentPort.postMessage('requested');
    globalThis.onmessage({data:data.cancel,ports:[]});
    await hold();
    parentPort.postMessage('released');
   }}}});
   require('./src/imports/'+data.module+'.worker.ts');
   parentPort.on('message',port=>{
    globalThis.onmessage({data:data.bind,ports:[port]});
    globalThis.onmessage({data:data.start,ports:[]});
   });
  `,{eval:true,workerData:{asset,module,bind:realmControl({type:'bind',attempt:uuid(8),kind:'copies'}),
   start:{...identity,type,asset},cancel:{...identity,type:'cancel',...(type==='verify'?{offset:0}:{})}}});
  const channel=new MessageChannel();
  let timeout:ReturnType<typeof setTimeout>|undefined;
  try{
   const settled=new Promise<unknown>((resolve,reject)=>{
    worker.once('error',reject);
    timeout=setTimeout(()=>reject(Error('Generation lock was not requested')),20_000);
    worker.on('message',message=>{
     clearTimeout(timeout);
     if(message==='requested')timeout=setTimeout(()=>reject(Error('Generation lock was not released')),3000);
     else resolve(message);
    });
   });
   worker.postMessage(channel.port1,[channel.port1]);
   assert.equal(await settled,'released');
  }finally{clearTimeout(timeout);channel.port2.close();await worker.terminate();}
 });
}
