/// <reference lib="webworker" />
import {readRecordFrom, openDatabase, committed, request, registerDatabaseAdmissionPolicy, revalidateDatabaseRealm, subscribeDatabaseLifecycle, retireDatabaseRealm, admittedTransaction, assertDatabaseUse, closeDatabase, type DatabaseLifecycleState} from '../storage/database';
import {copyRealmControl} from '../storage/database-realm-protocol';
import type {Manifest} from '../storage/assets';
import {openAssetReader,verificationFailure} from '../storage/asset-reader';
import {validAsset} from '../library/library';
import {fixtures} from '../fixtures';
import {validManifest} from '../storage/manifest';
import {sha256} from '@noble/hashes/sha2.js';
import {bytesToHex} from '@noble/hashes/utils.js';
import {resolveRange} from './ranges';
import {cachedShellResponse} from './shell-response';
import {appDocumentPath,cachedAppDocument,freshShellDocument,migrateLegacyShells,pruneShellCaches} from './shell-updates';
import {copySourceAsset,copySourceRequest,sameSourceAsset,sourceUUID,sourceProof,type SourceCause,type PinnedRequest,type ReleaseRequest} from '../playback/local-source-protocol';
import {bindingLockPrefix,playbackLock} from '../playback/owner-binding';
import type {LocalAsset} from '../library/library';
import type {MediaTraceCode} from '../playback/advance-trace';
declare const self: ServiceWorkerGlobalScope;
interface Ticket { assetId: string; namespace: 'local'; owner: string; generation: string; ownerProof: string; lockClientId: string; version?:2; asset?:LocalAsset }
const PROTOCOL='pulso-idb-realm';
let lifecycle:DatabaseLifecycleState|null=null;
let schemaNotReady=false;
let revalidating:Promise<void>|null=null;
let epoch=0;
// Proofs belong to a specific media selection. Subsequent range requests may
// reuse the completed scan, but must still serve the exact bytes it verified.
const verifiedAssets=new Map<string,Uint8Array>();
type Verification={promise:Promise<Uint8Array|'unknown'|'invalid'>;abort:AbortController;users:number};
const verifyingAssets=new Map<string,Verification>();
function rememberVerified(key:string,proof:Uint8Array){
 if(verifiedAssets.has(key))return;
 if(verifiedAssets.size>=16)verifiedAssets.delete(verifiedAssets.keys().next().value!);
 verifiedAssets.set(key,proof);
}
type ActiveRead={client:Client;invalidate:()=>void};
// Only events currently owned by this worker; no subscription/history survives restart.
const active=new Set<ActiveRead>();
const fatal=()=>lifecycle==='versionchange'||lifecycle==='version-incompatible';
const notice=()=>lifecycle?{protocol:PROTOCOL,version:1,type:'sw-anomaly',state:lifecycle}:null;
function check(){if(lifecycle||schemaNotReady)throw new Error('storage-unavailable');assertDatabaseUse('read');}
function tell(client:Client){const message=notice();if(message)try{client.postMessage(message);}catch{/* Client may have closed. */}}
function trace(client:Client,code:MediaTraceCode){
 try{client.postMessage({version:1,type:'local-media-status',code});}catch{/* Client may have closed. */}
}
function revalidate(){
 if(fatal())return Promise.reject(new Error('storage-unavailable'));
 if(revalidating)return revalidating;
 const observed=epoch;
 revalidating=Promise.resolve().then(async()=>{
  await revalidateDatabaseRealm();const db=await openDatabase();
  try{
   const tx=admittedTransaction(db,'settings');const done=committed(tx);void done.catch(()=>{});
   await request(tx.objectStore('settings').get('queue'));await done;
   if(epoch!==observed)throw new Error('storage-unavailable');
   lifecycle=null;schemaNotReady=false;
  }finally{closeDatabase(db);}
 }).finally(()=>{revalidating=null;});
 return revalidating;
}
// Install before any event handler. Work permission never includes schema authority.
registerDatabaseAdmissionPolicy({open:phase=>{
 if(phase==='upgrade'){schemaNotReady=true;return false;}
 return revalidating!==null&&!fatal()||!lifecycle&&!schemaNotReady;
},use:()=>revalidating!==null&&!fatal()||!lifecycle&&!schemaNotReady,revalidate:()=>revalidating!==null&&!fatal()});
subscribeDatabaseLifecycle(state=>{
 if(!fatal())lifecycle=state;
 epoch++;verifiedAssets.clear();
 for(const item of verifyingAssets.values())item.abort.abort();
 verifyingAssets.clear();
 for(const item of [...active]){try{item.invalidate();}finally{tell(item.client);}}
 retireDatabaseRealm();
});
let binding:{swClientId:string;lockClientId:string;ownerProof:string}|undefined;
function holdsPlayback(held:readonly LockInfo[],lockClientId:string,ownerProof:string):boolean{
 return held.some(lock=>lock.name===playbackLock&&lock.mode==='exclusive'&&lock.clientId===lockClientId)
  &&held.some(lock=>lock.name===ownerProof&&lock.mode==='exclusive'&&lock.clientId===lockClientId);
}
async function ownerLockClient(ownerProof:unknown,swClientId:string):Promise<string|null>{
 const bound=binding;
 if(!bound||bound.swClientId!==swClientId||bound.ownerProof!==ownerProof)return null;
 const {held=[]}=await self.navigator.locks.query();
 return holdsPlayback(held,bound.lockClientId,bound.ownerProof)?bound.lockClientId:null;
}
async function ticketOwnerAllowed(ticket:Ticket):Promise<boolean>{
 if(!ticket.lockClientId||!sourceProof(ticket.ownerProof))return false;
 const {held=[]}=await self.navigator.locks.query();
 return holdsPlayback(held,ticket.lockClientId,ticket.ownerProof);
}
async function bindOwner(source:Client,port:MessagePort,ownerProof:unknown):Promise<void>{
 let bound=false;
 try{
  if(!sourceProof(ownerProof)||!await actualClient(source.id))return;
  const nonce=crypto.randomUUID();
  const confirmed=await new Promise<boolean>(resolve=>{
   const timer=setTimeout(()=>resolve(false),5000);
   port.onmessage=event=>{clearTimeout(timer);resolve(event.data?.confirm===true);};
   port.postMessage({nonce});
  });
  if(!confirmed)return;
  const {held=[]}=await self.navigator.locks.query();
  const lockClientId=held.find(lock=>lock.name===bindingLockPrefix+nonce&&lock.mode==='exclusive')?.clientId;
  if(!lockClientId||!holdsPlayback(held,lockClientId,ownerProof))return;
  binding={swClientId:source.id,lockClientId,ownerProof};
  bound=true;
 }catch{/* Failure to inspect locks leaves the requester unauthorized. */}
 finally{try{port.postMessage({bound});}finally{port.close();}}
}
async function actualClient(id:string):Promise<Client|null>{
 if(!id)return null;const client=await self.clients.get(id);
 return client?.id===id&&new URL(client.url).origin===self.location.origin?client:null;
}
const SHELL = 'pulso-shell-BUILD_ID';
const FILES: string[] = SHELL_FILES;
self.addEventListener('install', event => { event.waitUntil((async()=>{
 await (await caches.open(SHELL)).addAll(FILES);
 // Migrate navigation entries only after the new complete shell was cached.
 // The older worker remains active, including its audio readers and tickets.
 try{await migrateLegacyShells(caches,SHELL);}catch{/* The current shell is already complete. */}
})()); });
self.addEventListener('activate',event=>{event.waitUntil((async()=>{
 try{await pruneShellCaches(caches,SHELL);}catch{/* Cache cleanup must not prevent activation. */}
 await self.clients.claim();
})());});
// No skipWaiting: una versión nueva espera el cierre de clientes anteriores.
self.addEventListener('message',event=>{
 const source=event.source as Client|null;const port=event.ports[0];const m=event.data;
 if(!source?.id||!source.url||!port||new URL(source.url).origin!==self.location.origin||m?.version!==1)return;
 if(m.type==='transport-capabilities'){
 port.postMessage({version:1,type:'transport-capabilities',readerProtocol:'local-assets-v1',backends:['idb','opfs'],idbLifecycle:1,physicalSources:1,verifyOnRead:1,ownerBinding:1});port.close();return;
 }
 if(m.type==='bind-playback-owner'){event.waitUntil(bindOwner(source,port,m.ownerProof));return;}
 if(m.type==='pinned-local-sources'||m.type==='release-local-sources'){event.waitUntil(physicalSources(source,port,m));return;}
 if(m.type!=='fixture-tickets'&&!(m.protocol===PROTOCOL&&m.type==='revalidate'))return;
 if(m.type==='revalidate'&&copyRealmControl(m)?.type!=='revalidate'){port.postMessage({version:1,error:'No se pudo autorizar la lectura local.',status:403});port.close();return;}
 event.waitUntil((async()=>{
 const client=await actualClient(source.id);if(!client){port.close();return;}
 let db:IDBDatabase|undefined;
 const item:ActiveRead={client,invalidate:()=>{}};active.add(item);
 try{
 const lockClientId=await ownerLockClient(m.ownerProof,client.id);
 if(!lockClientId){port.postMessage({version:1,error:'No se pudo autorizar la lectura local.',status:403});return;}
 if(m.type==='revalidate'){
 if(typeof m.requestId!=='string'||!/^[a-f0-9-]{36}$/.test(m.requestId))return;
 if(!fatal()){
  const observed=epoch;await revalidate();
  if(await ownerLockClient(m.ownerProof,client.id)!==lockClientId||epoch!==observed)throw new Error('storage-unavailable');
 }
 port.postMessage({protocol:PROTOCOL,version:1,type:'revalidated',requestId:m.requestId,state:lifecycle??(schemaNotReady?'schema-not-ready':'ready')});return;
 }
 const ids=m.assetIds as unknown;
 if(!Array.isArray(ids)||ids.length>1000||ids.some(id=>typeof id!=='string'||!/^(fixture-[ABC]|[a-f0-9-]{36})$/.test(id)))throw new Error('invalid-request');
 check();db=await openDatabase();check();
 if(await ownerLockClient(m.ownerProof,client.id)!==lockClientId)throw new Error('owner-required');check();
 const generation=crypto.randomUUID();const tokens=ids.map(()=>crypto.randomUUID());
 const tx=admittedTransaction(db,'tickets','readwrite');const done=committed(tx);const store=tx.objectStore('tickets');
 const cursor=store.openCursor();cursor.onsuccess=()=>{const c=cursor.result;if(c){if((c.value as Ticket).version!==2&&(c.value as Ticket).owner===client.id&&(c.value as Ticket).generation!==generation)c.delete();c.continue();}};
 ids.forEach((assetId,i)=>store.put({assetId,namespace:'local',owner:client.id,generation,ownerProof:m.ownerProof,lockClientId} satisfies Ticket,tokens[i]));
 await done;check();if(await ownerLockClient(m.ownerProof,client.id)!==lockClientId)throw new Error('owner-required');check();
 port.postMessage({version:1,tokens});
 }catch{
 tell(client);
 if(m.type==='revalidate'&&(lifecycle||schemaNotReady))port.postMessage({protocol:PROTOCOL,version:1,type:'revalidated',requestId:m.requestId,state:lifecycle??'schema-not-ready'});
 else port.postMessage({version:1,error:'No se pudo autorizar la lectura local.',status:503,...(notice()?{notice:notice()}:{})});
 }finally{if(db)closeDatabase(db);active.delete(item);port.close();}
 })());
});
// These RPCs own ticket metadata only. They never delete assets or other bundles.
async function physicalSources(source:Client,port:MessagePort,value:unknown):Promise<void> {
 const m=copySourceRequest(value);const observed=epoch;
 let db:IDBDatabase|undefined;let client:Client|null=null;
 let cause:SourceCause='storage-unavailable';
 const respondFailure=()=>port.postMessage({version:1,type:m?.type??(value as {type?:unknown})?.type,requestId:m?.requestId??(value as {requestId?:unknown})?.requestId,status:cause==='owner-unavailable'?403:['asset-changed','asset-missing','local-corrupt'].includes(cause)?409:503,cause,...(notice()?{notice:notice()}:{})});
 try{
 if(!m){cause='worker-protocol';respondFailure();return;}
 client=await actualClient(source.id);if(!client){cause='owner-unavailable';respondFailure();return;}
 const current=()=>{check();if(epoch!==observed)throw new Error('storage-unavailable');};
 current();
 // Release may run after the proof lock was dropped: exact stored proof + client
 // + request + token identify only that resource. It grants no media authority.
 const lockClientId=m.type==='pinned-local-sources'?await ownerLockClient(m.ownerProof,client.id):null;
 if(m.type==='pinned-local-sources'&&!lockClientId){cause='owner-unavailable';respondFailure();return;}
 current();db=await openDatabase();current();
 const result=await ticketTransaction(db,m,client.id,current,lockClientId);
 if(result){cause=result;respondFailure();return;}
 current();
 if(m.type==='pinned-local-sources'){
 if(await ownerLockClient(m.ownerProof,client.id)!==lockClientId){cause='owner-unavailable';respondFailure();return;}current();
 port.postMessage({version:1,type:m.type,requestId:m.requestId,tokens:m.tokens,assets:m.expected});
 }else port.postMessage({version:1,type:m.type,requestId:m.requestId,released:true});
 }catch{if(client)tell(client);respondFailure();}
 finally{if(db)closeDatabase(db);port.close();}
}
async function departedTicketOwners(db:IDBDatabase,clientId:string):Promise<Set<string>> {
 const owners=new Set<string>();
 const tx=admittedTransaction(db,'tickets');const done=committed(tx);
 const cursor=tx.objectStore('tickets').openCursor();
 cursor.onsuccess=()=>{
  const row=cursor.result;if(!row)return;
  const ticket=row.value as Ticket|undefined;
  if(ticket?.version===2&&typeof ticket.owner==='string'&&ticket.owner!==clientId)owners.add(ticket.owner);
  row.continue();
 };
 await done;
 const departed=new Set<string>();
 // Check outside IDB transactions. A client ID belongs to one document,
 // so a concurrently pinned ticket for a different client is never affected.
 await Promise.all([...owners].map(async id=>{
  try{if(!await self.clients.get(id))departed.add(id);}catch{/* Uncertain clients keep their tickets. */}
 }));
 return departed;
}
async function ticketTransaction(db:IDBDatabase,m:PinnedRequest|ReleaseRequest,clientId:string,current:()=>void,lockClientId:string|null):Promise<SourceCause|null> {
 const departed=m.type==='pinned-local-sources'?await departedTicketOwners(db,clientId):null;
 current();
 const tx=admittedTransaction(db,m.type==='pinned-local-sources'?['assets','tickets']:['tickets'],'readwrite');
 const done=committed(tx);void done.catch(()=>{});const tickets=tx.objectStore('tickets');let failure:SourceCause|null=null;
 try{
 // Queue all native requests synchronously. No locks, hashing or other async IO
 // inside the transaction; success is exposed only after its oncomplete.
 if(m.type==='pinned-local-sources'){
 if(!lockClientId)throw Error('owner-required');
 if(departed?.size){
  const cursor=tickets.openCursor();
  cursor.onsuccess=()=>{
   const row=cursor.result;if(!row)return;
   try{
    current();const ticket=row.value as Ticket|undefined;
    if(ticket?.version===2&&departed.has(ticket.owner))row.delete();
    row.continue();
   }catch{try{tx.abort();}catch{/* already terminal */}}
  };
 }
 const assets=tx.objectStore('assets');
 m.expected.forEach((expected,i)=>{
 const get=assets.get(expected.id);get.onsuccess=()=>{
 try{
 current();const actual=copySourceAsset(get.result);
 if(!actual||!sameSourceAsset(actual,expected)){failure=get.result===undefined?'asset-missing':!actual?'local-corrupt':'asset-changed';tx.abort();return;}
 tickets.add({version:2,assetId:actual.id,asset:actual,namespace:'local',owner:clientId,generation:m.requestId,ownerProof:m.ownerProof,lockClientId} satisfies Ticket,m.tokens[i]);
 }catch{try{tx.abort();}catch{/* already terminal */}}
 };
 });
 }else m.tokens.forEach(token=>{
 const get=tickets.get(token);get.onsuccess=()=>{
 try{current();const ticket=get.result as Ticket|undefined;
 if(ticket?.version===2&&ticket.owner===clientId&&ticket.ownerProof===m.ownerProof&&ticket.generation===m.requestId)tickets.delete(token);
 }catch{try{tx.abort();}catch{/* already terminal */}}
 };
 });
 await done;current();return null;
 }catch(error){if(failure)return failure;throw error;}
}
async function sharedVerification(key:string,asset:LocalAsset,pinned:boolean,signal:AbortSignal){
 let item=verifyingAssets.get(key);
 if(!item){
  const abort=new AbortController(),observed=epoch;
  const current=()=>{check();if(epoch!==observed||abort.signal.aborted)throw new Error('storage-unavailable');};
  const created:Verification={abort,users:0,promise:Promise.resolve().then(async()=>{
   let reader:Awaited<ReturnType<typeof openAssetReader>>|undefined;
   try{
    current();reader=await openAssetReader(asset,!pinned,{signal:abort.signal});current();
    const hashes=new Uint8Array(asset.chunks*32);
    let offset=0;
    const result=await reader.verifyDetailed(true,{check:current,onChunk:chunk=>{hashes.set(sha256(chunk),offset);offset+=32;}});
    current();
    return result.state==='valid'?hashes:result.state==='unknown'?'unknown':'invalid';
   }catch(error){return abort.signal.aborted||epoch!==observed||verificationFailure(error,asset.backend).state==='unknown'?'unknown':'invalid';}
   finally{reader?.release();if(verifyingAssets.get(key)===created)verifyingAssets.delete(key);}
  })};
  item=created;verifyingAssets.set(key,item);
 }
 const verification=item;
 verification.users++;
 return new Promise<Uint8Array|'unknown'|'invalid'>(resolve=>{
  let settled=false;
  const finish=(value:Uint8Array|'unknown'|'invalid')=>{
   if(settled)return;settled=true;
   signal.removeEventListener('abort',cancel);
   if(--verification.users===0&&verifyingAssets.get(key)===verification){verifyingAssets.delete(key);verification.abort.abort();}
   resolve(value);
  };
  const cancel=()=>finish('unknown');
  signal.addEventListener('abort',cancel,{once:true});
  if(signal.aborted){cancel();return;}
  void verification.promise.then(finish,()=>finish('unknown'));
 });
}
async function media(event: FetchEvent): Promise<Response> {
  const req = event.request; const url = new URL(req.url);
  let client:Client|null=null;
  const fail = (status:403|404|409|416|503) => {
   if(client)trace(client,`sw-${status}`);
   return new Response(null,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
  };
  if (req.mode === 'navigate' || !['GET','HEAD'].includes(req.method)) return fail(403);
  const token = url.pathname.slice('/_pulso/media/'.length);
  if (!/^[a-f0-9-]{36}$/.test(token)) return fail(403);
  const selection=url.searchParams.get('selection');
  const selectionId=sourceUUID(selection)?selection:null;
  client=await actualClient(event.clientId);if(!client)return fail(403);
  const requester=client;
  if(lifecycle==='connection-closed'){
   try{await revalidate();trace(requester,'sw-idb-revalidated');}
   catch{tell(requester);return fail(503);}
  }
  const notifyInvalid=()=>{
   if(req.signal.aborted||req.method!=='GET'||selectionId===null)return;
   try{requester.postMessage({version:1,type:'local-media-invalid',url:url.href});}catch{/* Client may have closed. */}
  };
  const invalid=()=>{notifyInvalid();return fail(409);};
  let db:IDBDatabase|undefined;let streamOwns=false;let released=false;let readerRelease=()=>{};
  let streamController:ReadableStreamDefaultController<Uint8Array>|null=null;
  const readerAbort=new AbortController();
  const release=()=>{if(released)return;released=true;readerAbort.abort();req.signal.removeEventListener('abort',abort);readerRelease();if(db)closeDatabase(db);active.delete(item);};
  const invalidate=()=>{if(streamController)try{streamController.error(new Error('storage-unavailable'));}catch{/* terminal */}release();};
  const abort=()=>invalidate();
  const item:ActiveRead={client:requester,invalidate};active.add(item);
  req.signal.addEventListener('abort',abort,{once:true});
  const current=()=>{check();if(released||req.signal.aborted)throw new Error('storage-unavailable');};
  try{
  current();const connection=await openDatabase();
  if(released){closeDatabase(connection);return fail(503);}
  db=connection;current();
  const ticket = await readRecordFrom<Ticket>(db,'tickets',token);
  if (!ticket || ticket.namespace !== 'local' || (!event.clientId || event.clientId !== ticket.owner)) return fail(403);
  current();const owner = await self.clients.get(ticket.owner);
  if (!owner || new URL(owner.url).origin !== self.location.origin) return fail(403);
  if(!await ticketOwnerAllowed(ticket))return fail(403);
  if(ticket.version!==undefined&&ticket.version!==2||ticket.version!==2&&Object.hasOwn(ticket,'asset'))return fail(403);
  const pinned=ticket.version===2?copySourceAsset(ticket.asset):null;
  if(ticket.version===2&&(!pinned||pinned.id!==ticket.assetId||!sourceUUID(ticket.generation)||!sourceProof(ticket.ownerProof)))return fail(403);
  current();const asset = await readRecordFrom<Manifest>(db,'assets',ticket.assetId);current();
  if(pinned){const actual=copySourceAsset(asset);if(!actual||!sameSourceAsset(actual,pinned))return invalid();}
  const fixture = fixtures.find(f => f.id === ticket.assetId);
  if (!fixture) {
    if (!validAsset(asset)) return fail(409);
    const range = resolveRange(req.method === 'HEAD' ? null : req.headers.get('Range'), asset.bytes);
    if(!range){trace(requester,'sw-416');return new Response(null,{status:416,headers:{'Content-Range':`bytes */${asset.bytes}`,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});}
    const headers = new Headers({'Content-Type':asset.mime,'Content-Length':String(range.end-range.start),'Accept-Ranges':'bytes','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'"});
    if(range.partial)headers.set('Content-Range',`bytes ${range.start}-${range.end-1}/${asset.bytes}`);
    if(req.method==='HEAD')return new Response(null,{status:200,headers});
    // A fresh selection owns its own scan, even while the previous one finishes.
    const key=JSON.stringify([token,selectionId,asset.backend,asset.storageKey,asset.revision,asset.sha256,asset.bytes]);
    let proof=verifiedAssets.get(key);
    if(!proof){
      const verification=await sharedVerification(key,asset,!!pinned,readerAbort.signal);
      current();
      if(typeof verification==='string')return verification==='unknown'?fail(503):invalid();
      proof=verification;
    }
    let reader:Awaited<ReturnType<typeof openAssetReader>>;
    try{reader=await openAssetReader(asset,!pinned,{signal:readerAbort.signal,database:db});}catch(error){const verification=verificationFailure(error,asset.backend);return verification.state==='unknown'?fail(503):invalid();}
    readerRelease=()=>reader.release();current();
    if(!await ticketOwnerAllowed(ticket))return fail(403);
    current();
    if(pinned){const actual=copySourceAsset(await readRecordFrom<unknown>(db,'assets',pinned.id));current();if(!actual||!sameSourceAsset(actual,pinned))return invalid();}
    rememberVerified(key,proof);
    const verifiedChunks=proof;
    let position=range.start;
    const stream=new ReadableStream<Uint8Array>({start(controller){streamController=controller;},async pull(controller){
      try{
        current();
        if(position>=range.end){release();controller.close();return;}
        const index=Math.floor(position/65536),start=index*65536;
        const bytes=await reader.readRange(start,Math.min(start+65536,asset.bytes));current();
        if(!sha256(bytes).every((byte,i)=>byte===verifiedChunks[index*32+i])){
          notifyInvalid();throw new Error('local-corrupt');
        }
        const end=Math.min(start+bytes.length,range.end);
        controller.enqueue(bytes.subarray(position-start,end-start));position=end;
        if(position>=range.end){release();controller.close();}
      }catch(error){
        if(!released&&!req.signal.aborted){
          verifiedAssets.delete(key);
          trace(requester,'sw-stream-failed');
          if(verificationFailure(error,asset.backend).state!=='unknown')notifyInvalid();
        }
        release();controller.error(error);
      }
    },cancel(){release();}});
    streamOwns=true;return new Response(stream,{status:range.partial?206:200,headers});
  }
  if (!validManifest(asset, fixture)) return fail(404);
  const range = resolveRange(req.method === 'HEAD' ? null : req.headers.get('Range'), asset.bytes);
  if(!range){trace(requester,'sw-416');return new Response(null,{status:416,headers:{'Content-Range':`bytes */${asset.bytes}`,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});}
  const headers = new Headers({'Content-Type': asset.mime, 'Content-Length': String(range.end-range.start), 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'"});
  if (range.partial) headers.set('Content-Range', `bytes ${range.start}-${range.end-1}/${asset.bytes}`);
  if (req.method === 'HEAD') return new Response(null, {status: 200, headers});
  // Las fixtures son pequeñas; lectura acotada por chunk. No depende de una ventana Telegram viva.
  const hash = sha256.create();
  let offset = 0; const selected: Uint8Array[] = [];
  for (let i=0; i<asset.chunks; i++) {
    current();const chunk = await readRecordFrom<Uint8Array>(db,'chunks',[asset.storageKey,i]);current(); if (!(chunk instanceof Uint8Array) || !chunk.length || chunk.length > 65536 || offset + chunk.length > asset.bytes) return fail(409);
    hash.update(chunk);
    const from = Math.max(0, range.start-offset); const to = Math.min(chunk.length, range.end-offset);
    if (to > from) selected.push(chunk.slice(from,to)); offset += chunk.length;
  }
  if (offset !== asset.bytes || bytesToHex(hash.digest()) !== asset.sha256) return fail(409);
  current();return new Response(new Blob(selected as BlobPart[], {type: asset.mime}), {status: range.partial ? 206 : 200, headers});
  }catch{tell(requester);return fail(503);}finally{if(!streamOwns)release();}
}
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/_pulso/media/')) { event.respondWith(media(event).catch(() => new Response(null, {status: 503}))); return; }
  if(event.request.method==='GET'&&event.request.mode==='navigate'&&appDocumentPath(url.pathname)){
    event.respondWith(freshShellDocument(event.request,async()=> cachedAppDocument(await caches.open(SHELL),url.pathname,FILES)));return;
  }
  if (event.request.method === 'GET' && FILES.includes(url.pathname)) {
    event.respondWith(caches.open(SHELL).then(cache=>cache.match(url.pathname,{ignoreVary:true})).catch(()=>undefined).then(cached=>cached?cachedShellResponse(cached):fetch(event.request)));
  }
});
declare const SHELL_FILES: string[];

// Only our own download notifications can focus/open Pulso. Never start audio
// or accept a navigation URL from notification payload data.
self.addEventListener('notificationclick',event=>{
 if(event.notification.data?.kind!=='pulso-download'||event.notification.data?.version!==1)return;
 event.notification.close();
 event.waitUntil((async()=>{
  const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  const client=windows.find(client=>new URL(client.url).origin===self.location.origin);
  if(client){await (client as WindowClient).focus();return;}
  await self.clients.openWindow(new URL('/',self.location.origin).href);
 })());
});
