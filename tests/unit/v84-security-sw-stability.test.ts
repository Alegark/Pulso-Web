import {test,type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {gzipSync} from 'node:zlib';
import {build,transform} from 'esbuild';
import {freshShellDocument} from '../../src/service-worker/shell-updates';
import {createContinuousCollectionController,type PlayerSnapshot} from '../../src/playback/continuous-collection';
import {Player,type Media} from '../../src/playback/player';
import {Activity,Ownership} from '../../src/playback/ownership';
import {TelegramSessionClient,type SessionWorker} from '../../src/telegram/session-client';
import {sessionErrorText} from '../../src/telegram/session-protocol';
import {createAccountController,type AccountProvider} from '../../src/accounts/account-controller';
import {ACTIVE_LIBRARY_ACCOUNT,applyAccountLibrary} from '../../src/accounts/library-local';
import {emptyLibrary} from '../../src/accounts/library-document.mjs';
import {ImportResponseReceipts} from '../../src/storage/import-response-receipts';

const origin='https://pulso.test';
const nextTurn=()=>new Promise<void>(resolve=>setImmediate(resolve));
function replaceGlobal(t:TestContext,name:string,value:unknown){
 const old=Object.getOwnPropertyDescriptor(globalThis,name);
 Object.defineProperty(globalThis,name,{configurable:true,value});
 t.after(()=>{if(old)Object.defineProperty(globalThis,name,old);else Reflect.deleteProperty(globalThis,name);});
}

test('T49-U1 SW validates the requesting client and recovers from legacy cache failures',async t=>{
 const handlers=new Map<string,(event:unknown)=>void>();
 const proof='pulso-web:local:owner:'+crypto.randomUUID();
 const client={id:'requester',url:origin};
 const asset='/assets/test.js';
 let precached=false,mode:'open'|'match'='open',network=0,legacyScans=0;
 replaceGlobal(t,'SHELL_FILES',[asset]);
 replaceGlobal(t,'self',{
  location:{origin},clients:{get:async()=>client},
  navigator:{locks:{query:async()=>({held:[
   {name:proof,clientId:'different-client'},{name:'pulso-web:local:playback',clientId:'different-client'},
  ]})}},
  addEventListener:(type:string,handler:(event:unknown)=>void)=>handlers.set(type,handler),
 });
 replaceGlobal(t,'caches',{
  open:async()=>{
   if(precached&&mode==='open')throw Error('cache open');
   return {addAll:async(files:string[])=>{assert.deepEqual(files,[asset]);precached=true;},match:async()=>{throw Error('cache match');}};
  },
  keys:async()=>{legacyScans++;throw Error('legacy enumeration');},
 });
 replaceGlobal(t,'fetch',async()=>{network++;return new Response('network');});
 await import('../../src/service-worker/sw');
 const [denied]=await new Promise<unknown[]>(resolve=>{
  const messages:unknown[]=[];
  handlers.get('message')!({source:client,data:{version:1,type:'fixture-tickets',ownerProof:proof},ports:[{postMessage:(value:unknown)=>messages.push(value),close(){}}],waitUntil:(life:Promise<void>)=>void life.then(()=>resolve(messages))});
 });
 assert.equal((denied as {status?:number}).status,403);
 await new Promise<void>((resolve,reject)=>handlers.get('install')!({waitUntil:(life:Promise<void>)=>void life.then(resolve,reject)}));
 assert.equal(precached,true);
 assert.equal(legacyScans,1);
 const load=()=>new Promise<Response>(resolve=>handlers.get('fetch')!({request:new Request(origin+asset),respondWith:resolve}));
 assert.equal(await (await load()).text(),'network');
 mode='match';
 assert.equal(await (await load()).text(),'network');
 assert.equal(network,2);
});

test('T49-U2 pending HTML body is cancelled and the cache supplies the shell',async()=>{
 let cancelled=false;
 const body=new ReadableStream<Uint8Array>({cancel(){cancelled=true;}});
 const html=()=>new Response(body,{headers:{'Content-Type':'text/html'}});
 const fallback=()=>Promise.resolve(new Response('cached shell',{headers:{'Content-Type':'text/html'}}));
 const response=await freshShellDocument(new Request(origin),fallback,async()=>html(),20);
 assert.equal(await response.text(),'cached shell');
 assert.equal(cancelled,true);
});

test('T49-U2 reconstructed decoded HTML drops encoding and compressed length',async t=>{
 const compressed=gzipSync('<title>Pulso</title>');
 const server=createServer((_request,response)=>response.writeHead(203,{'Content-Type':'text/html','Content-Encoding':'gzip','Content-Length':compressed.length,'Content-Security-Policy':"default-src 'self'"}).end(compressed));
 t.after(()=>new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve())));
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const endpoint=server.address();
 assert.ok(endpoint&&typeof endpoint==='object');
 const response=await freshShellDocument(new Request(`http://127.0.0.1:${endpoint.port}`),async()=>undefined);
 assert.equal(response.status,203);
 assert.equal(response.headers.get('content-type'),'text/html');
 assert.equal(response.headers.get('content-security-policy'),"default-src 'self'");
 assert.equal(response.headers.get('content-encoding'),null);
 assert.equal(response.headers.get('content-length'),null);
 assert.equal(await response.text(),'<title>Pulso</title>');
});

for(const action of ['pause','resume','next'])test(
 `T49-U3 ${action} during deferred insertion preserves the latest playback intent`,
 async t=>{
 replaceGlobal(t,'location',new URL(origin));
 const audio=new ResolvingMedia(),player=new Player(audio);
 const entry=(id:string)=>({id,trackId:id,title:id,src:'/audio/'+id+'.mp3'});
 player.setQueue([entry('a')]);player.select(0);audio.dispatchEvent(new Event('loadedmetadata'));
 let finish!:()=>void,plays=0,insertions=0;
 const snapshot=():PlayerSnapshot=>({queueEpoch:player.queueEpoch,state:player.state,currentTrackId:player.current?.trackId??null,currentTime:audio.currentTime,duration:audio.duration,
  repeat:player.repeat,shuffled:!!player.shuffleOrder,hasFollowingInQueue:player.following()>=0,entryTrackIds:player.entries.map(e=>e.trackId)});
 const controller=createContinuousCollectionController({
  canStartPrefetch:()=>true,isTrackAvailable:()=>true,resolveSlotTrackId:slot=>slot.trackId,
  downloadSlot:async()=>{throw Error('unexpected download');},
  async insertNextTracks(ids,epoch){
   insertions++;await new Promise<void>(resolve=>{finish=resolve;});
   const result=player.insertQueue({intentId:crypto.randomUUID(),placement:'next',entries:ids.map(id=>entry(id)),afterEntryId:'a',
    expectedQueueRevision:player.queueRevision,expectedQueueEpoch:epoch},()=>true);
   return result.kind==='inserted'?'inserted':'rejected';
  },
 selectAndPlayTrack:id=>{plays++;player.select(player.entries.findIndex(entry=>entry.trackId===id),true);},pauseCurrent:()=>player.pause(),
  getPlayerSnapshot:snapshot,onStateChange:()=>{},
 });
 player.subscribe(controller.observePlayer);
 controller.activate({queueEpoch:player.queueEpoch,kind:'collection',slots:['a','b'].map(trackId=>({kind:'library-track',trackId,slotKey:trackId,title:trackId,artist:null}))});
 assert.equal(controller.requestNextPending(),true);
 controller.cancelPrefetch();
 player.pause();
 if(action==='resume'){await player.play();audio.dispatchEvent(new Event('playing'));}
 if(action==='next')assert.equal(controller.requestNextPending(),true);
 assert.equal(insertions,1);
 finish();
 await nextTurn();
 assert.equal(plays,action==='next'?1:0);
 assert.equal(player.current?.trackId,action==='next'?'b':'a');
 assert.deepEqual(player.entries.map(e=>e.trackId),['a','b']);
 assert.equal(insertions,1);
 controller.clear();player.pause();
});

class ResolvingMedia extends EventTarget implements Media {
 private source='';
 currentTime=0;
 duration=5;
 ended=false;
 get src(){return this.source;}
 set src(url:string){this.source=url?new URL(url,origin).href:'';this.ended=false;}
 play(){return Promise.resolve();}
 pause(){}
 load(){}
}

test('T49-U3 relative audio events survive URL normalization and listeners cannot interrupt queue commit',t=>{
 replaceGlobal(t,'location',new URL(origin));
 const audio=new ResolvingMedia(),player=new Player(audio);
 const entry=(id:string)=>({id,trackId:id,title:id,src:'/audio/'+id+'.mp3'});
 player.setQueue([entry('a')]);
 player.select(0);
 audio.dispatchEvent(new Event('loadedmetadata'));
 assert.equal(player.state,'paused');
 audio.dispatchEvent(new Event('playing'));
 assert.equal(player.state,'playing');
 audio.ended=true;
 audio.dispatchEvent(new Event('ended'));
 assert.equal(player.state,'ended');
 let notified=0;
 player.subscribe(()=>{throw Error('observer');});
 player.subscribe(()=>{notified++;});
 const inserted=player.insertQueue({intentId:'insert',placement:'next',entries:[entry('b')],afterEntryId:'a',
  expectedQueueRevision:player.queueRevision,expectedQueueEpoch:player.queueEpoch},()=>true);
 assert.equal(inserted.kind,'inserted');
 assert.deepEqual(player.entries.map(({id})=>id),['a','b']);
 assert.equal(notified,1);
});

test('T49-U3 unanswered handoff rechecks a newly free lock once',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 replaceGlobal(t,'BroadcastChannel',class{postMessage(){}});
 let checks=0;
 const locks={request(name:string,options:LockOptions|LockGrantedCallback<unknown>,handler?:LockGrantedCallback<unknown>){
  const callback=typeof options==='function'?options:handler!;
  return Promise.resolve().then(()=>callback(name==='pulso-web:local:playback'&&++checks===1?null:{name,mode:'exclusive'}));
 }} as unknown as LockManager;
 const control=new Ownership(()=>{},async()=>{},locks);
 await control.useHere();
 assert.equal(control.transferState,'pending');
 t.mock.timers.tick(5000);
 await nextTurn();
 assert.equal(checks,2);
 assert.equal(control.transferState,'acquired');
 await control.hide(async()=>{},()=>false);
});

test('T49-U3 a release after the occupied five-second recheck completes the original Play gesture',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 let channel!:{onmessage:(event:{data:object})=>void},request!:object;
 replaceGlobal(t,'BroadcastChannel',class {
  onmessage=(_event:{data:object})=>{};
  constructor(){channel=this;}
  postMessage(message:object){request=message;}
 });
 let checks=0;
 const locks={request(name:string,options:LockOptions|LockGrantedCallback<unknown>,handler?:LockGrantedCallback<unknown>){
  const callback=typeof options==='function'?options:handler!;
  return Promise.resolve().then(()=>callback(name==='pulso-web:local:playback'&&++checks<=2?null:{name,mode:'exclusive'}));
 }} as unknown as LockManager;
 const source=await readFile('src/main.tsx','utf8');
 const {code}=await transform(source.slice(source.indexOf('function finishTransferPlay()'),source.indexOf('function cancelTabTransfer()')),{loader:'ts'});
 const playback=new Function('control',`
  let transferPlayIntent=null,status='';
  const databaseGeneration=1,databaseState='ready',document={visibilityState:'visible'},busy=false,startupQueueAttempt=null,deferredQueueRestore=null;
  const copyRemovalBlocked=()=>false,queueForeignBlocked=()=>false,player={entries:['a']};
  const captureRemovalRaw=()=>()=>true,emit=()=>finishTransferPlay();
  const played=[],resumeMediaAction=(action,transferred)=>played.push({action,transferred});
  ${code}
  return {emit,useThisTab,played,pending:()=>!!transferPlayIntent};
 `);
 const control=new Ownership(()=>view.emit(),async()=>{},locks);
 const view=playback(control);
 await view.useThisTab(true);
 t.mock.timers.tick(5000);await nextTurn();
 assert.equal(checks,2);assert.equal(control.transferState,'pending');
 assert.equal(view.pending(),true);
 assert.deepEqual(view.played,[]);
 channel.onmessage({data:{...request,type:'released',sender:'previous-owner'}});
 await nextTurn();
 assert.equal(checks,3);assert.equal(control.transferState,'acquired');
 assert.equal(view.pending(),false);
 assert.deepEqual(view.played,[{action:'play',transferred:true}]);
 await control.hide(async()=>{},()=>false);
});

test('T49-U4 idle suspend failure reaches the connected client before worker close and failed logout keeps the lease',async()=>{
 // Bundle the actual worker and SDK adapter. Only the Telegram transport, WASM
 // bootstrap and authorization storage are replaced with in-memory fixtures.
 const stubs:Record<string,string>={
  '@mtcute/core/client.js': `export class BaseTelegramClient {
   prepare(){} importSession(){} async destroy(){if(fixture.failSuspend)throw Error('disconnect');}
   async call(message){if(message._==='auth.logOut'){fixture.events.push('rpc');if(fixture.hangLogout)await new Promise(()=>{});if(fixture.failLogout)throw Error('network');}}
  }`,
  '@mtcute/core/methods.js': `export const getMe=async()=>({type:'user',isSelf:true,isBot:false,id:1});
   export const sendCode=()=>{},resendCode=()=>{},signIn=()=>{},checkPassword=()=>{};`,
  '@mtcute/core/utils.js': 'export const LogManager={OFF:0};',
  '@mtcute/web': 'export class WebPlatform{} export class WebSocketTransport{} export class MemoryStorage{}',
  '@mtcute/wasm': 'export const getWasmUrl=()=>"/synthetic.wasm";',
  './crypto-provider': 'export const openCrypto=async()=>({});',
  './saved-session': `export const loadTelegramSession=async()=>fixture.saved,hasSavedTelegramSession=async()=>!!fixture.saved;
   export const clearSavedTelegramSession=async()=>{fixture.saved=null;};
   export const clearTelegramSessionLease=async lease=>{if(fixture.saved?.lease===lease){fixture.events.push('clear');if(fixture.failClear)throw Error('session-storage');fixture.saved=null;}};
   export const telegramSessionLeaseCurrent=async lease=>fixture.saved?.lease===lease;
   export const loadTelegramBotSelection=async()=>({bots:[],revision:1,initialized:true});
   export const parseSavedBots=()=>[]; export const sessionLease=()=>{},saveTelegramSession=()=>{},saveTelegramBots=()=>{};`,
 };
 const bundle=await build({entryPoints:['src/telegram/session.worker.ts'],bundle:true,platform:'node',format:'cjs',write:false,
  plugins:[{name:'telegram-fixtures',setup(plugin){
   plugin.onResolve({filter:/./},args=>Object.hasOwn(stubs,args.path)?{path:args.path,namespace:'fixture'}:null);
   plugin.onLoad({filter:/./,namespace:'fixture'},args=>({contents:stubs[args.path]}));
  }}],
 });
 const instantiate=new Function('self','fetch','fixture','require',bundle.outputFiles[0].text);
 const require=createRequire(import.meta.url);
 for(const scenario of ['suspend','logout-denied','logout-confirmed','logout-interrupted','logout-local-cleanup'] as const){
  const saved={value:'synthetic',lease:crypto.randomUUID()};
  const fixture={saved,events:[] as string[],failSuspend:scenario==='suspend',failLogout:scenario==='logout-denied',hangLogout:scenario==='logout-interrupted',failClear:scenario==='logout-local-cleanup'};
  const workerRealm={onmessage:(_event:{data:unknown})=>{},postMessage(data:{type?:string;phase?:string}){
   fixture.events.push(data.type??data.phase??'message');
   worker.onmessage?.(new MessageEvent('message',{data}));
  },close(){fixture.events.push('close');}};
  let workerSession='';
  const worker:SessionWorker={onmessage:null,onerror:null,onmessageerror:null,postMessage(data){if('session' in data)workerSession=data.session;workerRealm.onmessage({data});},terminate(){}};
  instantiate(workerRealm,async (url:string)=>url==='/telegram-config.json'
   ?Response.json({api_id:1,api_hash:'0'.repeat(32)})
   :new Response(Uint8Array.of(0,97,115,109,1,0,0,0)),fixture,require);
  const activity=new Activity();activity.open();
  let restored!:()=>void;
  const ready=new Promise<void>(resolve=>{restored=resolve;});
  const client=new TelegramSessionClient(activity,()=>()=>true,state=>{if(state.phase!=='restoring')restored();},()=>worker,2000);
  try{
   client.restore();
   await ready;
   assert.equal(client.snapshot().phase,'connected',JSON.stringify({state:client.snapshot(),events:fixture.events}));
   if(scenario==='suspend'){
    // The worker already learned the session from the actual restore command.
    workerRealm.onmessage({data:{protocol:'pulso-telegram-connection',version:1,type:'suspend',session:workerSession}});
   }else client.logout();
   await nextTurn();
   if(scenario==='logout-interrupted')workerRealm.postMessage({protocol:'pulso-telegram-connection',version:1,session:workerSession,type:'closed'} as {type:string});
   const expected={
    suspend:['connected','closed','close'],
    'logout-denied':['connected','rpc','error','close'],
    'logout-interrupted':['connected','rpc','closed'],
    'logout-confirmed':['connected','rpc','clear','disconnected','close'],
    'logout-local-cleanup':['connected','rpc','clear','error','close'],
   };
   assert.deepEqual(fixture.events,expected[scenario]);
   assert.equal(client.snapshot().phase,scenario==='logout-confirmed'?'disconnected':'error');
   assert.equal(client.snapshot().error,scenario==='suspend'?'network':scenario==='logout-confirmed'?null:scenario==='logout-local-cleanup'?scenario:'logout-unconfirmed');
   if(scenario==='logout-local-cleanup')assert.match(sessionErrorText[scenario],/Telegram confirmó la revocación. Falta eliminar la sesión guardada/);
   assert.equal(fixture.saved,scenario==='logout-confirmed'?null:saved);
  }finally{client.dispose();}
 }
});

test('T49-U5 sign-out clears the verified offline account when the session lookup fails',async()=>{
 const user={id:'user',name:'Test',email:'test@example.test',verified:true};
 let signedOut=false;
 const provider={signOut:async()=>{signedOut=true;},session:async()=>{if(signedOut)throw Error('network');return user;}} as AccountProvider;
 const confirmed:unknown[]=[];
 const account=createAccountController({config:async()=>({enabled:true,google:false}),provider:async()=>provider,confirmed:value=>confirmed.push(value)});
 await account.load();
 assert.equal(await account.signOut(),true);
 assert.equal(account.getSnapshot().status,'signed-out');
 assert.equal(account.getSnapshot().user,null);
 assert.equal(account.getSnapshot().confirmed,false);
 assert.deepEqual(confirmed,[user,null]);
});

test('T49-U5 switching A to B during the removal startup scan opens B and ignores the obsolete A scan',async()=>{
 const source=await readFile('src/main.tsx','utf8');
 const between=(start:string,end:string)=>source.slice(source.indexOf(start),source.indexOf(end));
 const functions=between('async function openLibrary()', 'let databaseState')
  +between('async function readRemovalStartup(', 'let deferredQueueRestore')
  +between('function accountBoundary()', 'accountController.subscribe(accountBoundary)');
 const {code}=await transform(functions,{loader:'ts'});
 const run=new Function('Activity',`
  const organizationIntents={cancel(){}};let activeAccount='a',next='a',accountEpoch=0,scopeId=0,libraryOpening=null;
  let status='',startupStatus='',startupQueueAttempt=null,deferredQueueRestore=null,suspendedSnapshot,configuring=false;
  let copyRemovalPending=true,copyRemovalStartup=null,metadataRescanBlocked=true,databaseState='ready';
  let libraryLoadedFor,libraryRevision,preparedLibraryAccount,lastLibrarySyncSignature,savedArtists,savedArtistRevision=0;
  let savedAlbums,savedAlbumRevision=0,songAliases,tracks=[],playlists,addedTrackIds,availability,operations;
  let accountQueue,accountQueueOwner,transferPlayIntent,playbackContinuation,pendingCollectionContext;
  const queueFailure={clear(){}};
  const noop=()=>{},activity=new Activity(),control={state:'con-control',proof:'proof',activity,get owner(){return activity.admitted;},cancelTransfer:noop};
  activity.open();
  const accountAvailable=()=>!!activeAccount,accountController={getSnapshot:()=>({user:{id:next},status:'signed-in'})};
  const continuousCollection={clear:noop},artworkAccountBoundary=noop,playbackCheckpointKey=()=>'',librarySync={account:noop,nudge:noop};
  const snapshot=()=>undefined,cancelSelectedSongIntent=noop,queueInsertions={cancelAll:noop},audio={pause:noop};
  const player={suspend:noop,setQueue:noop},clearMediaSession=noop,installMediaSession=noop,syncImportTransportBlock=noop;
  const diagnostics={resetScope:noop,finish:noop,complete:()=>{throw Error('unexpected open failure');}},beginDiagnostic=noop;
  const sourceProtection={invalidateScope:noop,releaseUnused:async()=>{}},emit=noop,resumeStartupQueue=noop;
  const readRecord=async()=>undefined,queuePositionKey='',removalScopeKey=()=>String(scopeId);
  const setCopyRemovalBlocking=(_key,blocked)=>{copyRemovalPending=blocked;};
  const scans=[],waiters=new Map();
  const refresh=async()=>{};
  const scanCopyRemovalStartup=({current})=>new Promise(resolve=>{scans.push(activeAccount);waiters.set(activeAccount,{resolve,current});});
  ${code}
  return {openLibrary,switchToB:()=>{next='b';accountBoundary();},scans,waiters,state:()=>({account:activeAccount,pending:copyRemovalPending,snapshot:copyRemovalStartup?.snapshot})};
 `);
 const fixture=run(Activity);
 const openingA=fixture.openLibrary();
 await nextTurn();
 assert.deepEqual(fixture.scans,['a']);
 fixture.switchToB();
 await nextTurn();
 assert.deepEqual(fixture.scans,['a','b']);
 assert.equal(fixture.waiters.get('a').current(),false);
 assert.equal(fixture.waiters.get('b').current(),true);
 const snapshot={unknown:false,pending:[]};
 fixture.waiters.get('b').resolve(snapshot);
 await nextTurn();
 fixture.waiters.get('a').resolve({unknown:true,pending:[]});
 await openingA;
 assert.deepEqual(fixture.state(),{account:'b',pending:false,snapshot});
});

test('T49-U5 the recovery flow records a late failure for its original account and skips stale UI',async()=>{
 const source=await readFile('src/main.tsx','utf8');
 const between=(start:string,end:string)=>source.slice(source.indexOf(start),source.indexOf(end));
 const functions=between('async function invokeDomainWorker(', '/** A user-chosen Telegram file')
  +between('async function recoverWork(', 'async function retainProblemWork(').replace(/new Worker\([^\n]+/, 'new Worker();');
 const {code}=await transform(functions,{loader:'ts'});
 const run=new Function('importResponseReceipts',`
  let activeAccount='a',accountEpoch=0,status='',scopeId=1,owner=true,busy=false,databaseState='ready',copyRemovalPending=false;
  let dispatched,worker,blocks=0,refreshes=0;
  const control={proof:'unchanged',owner:true,activity:{begin:()=>({current:()=>true,end(){}})}};
  const beginDiagnostic=()=>null,diagnostics={finish(){}},emit=()=>{},startBusy=()=>()=>{};
  const syncImportTransportBlock=()=>{blocks++;};
  const refresh=async()=>{refreshes++;};
  const workerFailureOutcome=()=>({recoveryRequired:true});
  const outcomeDiagnostic=()=>null;
  const createResponseGate=()=>()=>{throw Error('unexpected response');};
  const beginWorkerAttempt=async()=>({current:()=>true,onTransportFailure:()=>()=>{},closeAfterSettlement(){}});
  class Worker {
   constructor(){worker=this;}
   postMessage(){dispatched();}
   terminate(){}
  }
  ${code}
  return async account=>{
   const posted=new Promise(resolve=>{dispatched=resolve;});
   const result=recoverWork({operationId:'job',revision:1},'resume');
   await posted;
   activeAccount='b';accountEpoch++;status='vista B';
   if(account==='a'){activeAccount='a';accountEpoch++;status='vista A nueva';}
   worker.onerror({preventDefault(){}});
   await result;
   return {status,blocks,refreshes};
  };
 `);
 for(const [account,status] of [['b','vista B'],['a','vista A nueva']]){
  const receipts=new ImportResponseReceipts();
  assert.deepEqual(await run(receipts)(account),{status,blocks:account==='a'?1:0,refreshes:0});
  assert.deepEqual([...receipts.pending('a')],['job']);
  assert.equal(receipts.pending('b').size,0);
 }
});

test('T49-U5 a stale remote revision cannot commit after another writer advances the checkpoint',async t=>{
 const accountId=crypto.randomUUID(),document=emptyLibrary();
 let revision=2,insideLock=false,writes=0,reads=0;
 replaceGlobal(t,'navigator',{locks:{request:async(name:string,operation:()=>Promise<unknown>)=>{
  assert.equal(name,'pulso-web:local:asset-writer');
  revision=4;insideLock=true;
  try{return await operation();}finally{insideLock=false;}
 }}});
 replaceGlobal(t,'indexedDB',{open(){
  const request={onsuccess:()=>{},result:Object.assign(new EventTarget(),{close(){},transaction(){
   const tx=Object.assign(new EventTarget(),{onabort:()=>{},abort(){tx.onabort();tx.dispatchEvent(new Event('abort'));},objectStore(){
    return {get(key:unknown){
     assert.equal(insideLock,true);
     const value=key===ACTIVE_LIBRARY_ACCOUNT?accountId:revision;
     if(key!==ACTIVE_LIBRARY_ACCOUNT)reads++;
     const req={result:value,onsuccess:()=>{}};
     queueMicrotask(()=>req.onsuccess());
     return req;
    },getAll(){throw Error('stale revision reached snapshot');},put(){writes++;}};
   }});
   return tx;
  }})};
  queueMicrotask(()=>request.onsuccess());
  return request;
 }});
 await assert.rejects(applyAccountLibrary(accountId,document,document,()=>true,3),/stale-revision/);
 assert.equal(reads,1);
 assert.equal(writes,0);
 assert.equal(revision,4);
});
