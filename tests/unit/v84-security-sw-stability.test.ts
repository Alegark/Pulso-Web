import {test,type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {build} from 'esbuild';
import {freshShellDocument} from '../../src/service-worker/shell-updates';
import {createContinuousCollectionController,type PlayerSnapshot} from '../../src/playback/continuous-collection';
import {Player,type Media} from '../../src/playback/player';
import {Activity,Ownership} from '../../src/playback/ownership';
import {TelegramSessionClient,type SessionWorker} from '../../src/telegram/session-client';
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

test('T49-U3 an explicit pause during insertion prevents collection autoplay',async()=>{
 const snapshot:PlayerSnapshot={queueEpoch:1,state:'playing',currentTrackId:'a',currentTime:25,duration:30,
  repeat:'off',shuffled:false,hasFollowingInQueue:false,entryTrackIds:['a']};
 let finish!:(result:'inserted')=>void,plays=0;
 const controller=createContinuousCollectionController({
  canStartPrefetch:()=>true,isTrackAvailable:()=>true,resolveSlotTrackId:slot=>slot.trackId,
  downloadSlot:async()=>{throw Error('unexpected download');},
  insertNextTracks:()=>new Promise(resolve=>{finish=resolve;}),
  selectAndPlayTrack:()=>{plays++;},pauseCurrent:()=>{snapshot.state='paused';},
  getPlayerSnapshot:()=>snapshot,onStateChange:()=>{},
 });
 controller.activate({queueEpoch:1,kind:'collection',slots:['a','b'].map(trackId=>({kind:'library-track',trackId,slotKey:trackId,title:trackId,artist:null}))});
 assert.equal(controller.requestNextPending(),true);
 controller.observePlayer('pause');
 finish('inserted');
 await nextTurn();
 assert.equal(plays,0);
 assert.equal(controller.hasNextPending(),true);
 controller.clear();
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

test('T49-U4 idle suspend failure reaches the connected client before worker close and failed logout keeps the lease',async()=>{
 // Bundle the actual worker and SDK adapter. Only the Telegram transport, WASM
 // bootstrap and authorization storage are replaced with in-memory fixtures.
 const stubs:Record<string,string>={
  '@mtcute/core/client.js': `export class BaseTelegramClient {
   prepare(){} importSession(){} async destroy(){if(fixture.failSuspend)throw Error('disconnect');}
   async call(message){if(message._==='auth.logOut'){fixture.events.push('rpc');if(fixture.failLogout)throw Error('network');}}
  }`,
  '@mtcute/core/methods.js': `export const getMe=async()=>({type:'user',isSelf:true,isBot:false,id:1});
   export const sendCode=()=>{},resendCode=()=>{},signIn=()=>{},checkPassword=()=>{};`,
  '@mtcute/core/utils.js': 'export const LogManager={OFF:0};',
  '@mtcute/web': 'export class WebPlatform{} export class WebSocketTransport{} export class MemoryStorage{}',
  '@mtcute/wasm': 'export const getWasmUrl=()=>"/synthetic.wasm";',
  './crypto-provider': 'export const openCrypto=async()=>({});',
  './saved-session': `export const loadTelegramSession=async()=>fixture.saved,hasSavedTelegramSession=async()=>!!fixture.saved;
   export const clearSavedTelegramSession=async()=>{fixture.saved=null;};
   export const clearTelegramSessionLease=async lease=>{if(fixture.saved?.lease===lease){fixture.events.push('clear');fixture.saved=null;}};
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
 for(const scenario of ['suspend','logout-denied','logout-confirmed']){
  const saved={value:'synthetic',lease:crypto.randomUUID()};
  const fixture={saved,events:[] as string[],failSuspend:scenario==='suspend',failLogout:scenario==='logout-denied'};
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
  const client=new TelegramSessionClient(activity,()=>()=>true,()=>{},()=>worker);
  try{
   client.restore();
   for(let attempt=0;attempt<100&&client.snapshot().phase==='restoring';attempt++)await nextTurn();
   assert.equal(client.snapshot().phase,'connected',JSON.stringify({state:client.snapshot(),events:fixture.events}));
   if(scenario==='suspend'){
    // The worker already learned the session from the actual restore command.
    workerRealm.onmessage({data:{protocol:'pulso-telegram-connection',version:1,type:'suspend',session:workerSession}});
   }else client.logout();
   await nextTurn();
   assert.deepEqual(fixture.events,scenario==='suspend'?['connected','closed','close']:scenario==='logout-denied'?['connected','rpc','error','close']:['connected','rpc','clear','disconnected','close']);
   assert.equal(client.snapshot().phase,scenario==='logout-confirmed'?'disconnected':'error');
   assert.equal(client.snapshot().error,scenario==='suspend'?'network':scenario==='logout-denied'?'logout-unconfirmed':null);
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

test('T49-U5 import receipts are isolated by account, including late results',()=>{
 const receipts=new ImportResponseReceipts();
 receipts.mark('a','first');
 assert.equal(receipts.pending('b').size,0);
 receipts.mark('b','first');
 receipts.mark('a','late');
 receipts.confirm('a','first');
 assert.deepEqual([...receipts.pending('b')],['first']);
 assert.deepEqual([...receipts.pending('a')],['late']);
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
