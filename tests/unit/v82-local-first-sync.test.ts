import assert from 'node:assert/strict';
import test,{type TestContext} from 'node:test';
import {createAccountController,type AccountProvider} from '../../src/accounts/account-controller';
import {accountLibraryRequest,createLibrarySync,type AccountLibraryRemote,type LibrarySyncHost} from '../../src/accounts/library-sync';
import {emptyLibrary,type AccountLibraryDocument} from '../../src/accounts/library-document.mjs';

const id='11111111-1111-4111-8111-111111111111';
const empty=emptyLibrary();
const base:AccountLibraryDocument={...empty,playlists:[{id,name:'Fixture',entries:[]}]};

function fixture(t:TestContext,revision:number|null,baseRevision?:number,local=base,checkpoint=base,document=empty){
 const calls={remote:0,apply:[] as (number|null|undefined)[],save:0};
 let remote:LibrarySyncHost['remote']=async()=>({accountId:id,revision,document});
 const sync=createLibrarySync({
  read:async()=>({document:local,base:checkpoint,baseRevision}),
  remote:(...args)=>{calls.remote++;return remote(...args);},
  save:async(accountId,revision,document)=>{calls.save++;return {accountId,revision,document};},
  apply:async(_id,_sent,_cloud,_current,revision)=>{calls.apply.push(revision);return false;},
  ready:()=>true,changed:()=>{},
 });
 t.after(()=>sync.dispose());
 sync.account(id);
 return {sync,calls,setRemote:(next:typeof remote)=>{remote=next;}};
}

test('T47-U1 blocks null revision with a numbered or legacy checkpoint',async t=>{
 for(const [revision,checkpoint] of [[5,empty],[undefined,base]] as const){
  const {sync,calls}=fixture(t,null,revision,checkpoint,checkpoint);
  await sync.sync();
  assert.deepEqual(calls,{remote:1,apply:[],save:0});
  assert.equal(sync.getSnapshot(),'unavailable');
  const diagnostics=sync.getDiagnostics();
  assert.deepEqual(diagnostics,{lastRevision:revision??null,lastReason:'empty-remote-regression',blockedEmptyCount:1});
  assert.equal(sync.getDiagnostics(),diagnostics);
  assert.ok(Object.isFrozen(diagnostics));
  sync.account(null);
  assert.deepEqual(sync.getDiagnostics(),{lastRevision:null,lastReason:null,blockedEmptyCount:0});
 }
});

test('T47-U2 blocks a stale revision',async t=>{
 const {sync,calls}=fixture(t,3,5);
 await sync.sync();
 assert.deepEqual(calls,{remote:1,apply:[],save:0});
 assert.equal(sync.getSnapshot(),'unavailable');
 assert.deepEqual(sync.getDiagnostics(),{lastRevision:5,lastReason:'stale-revision',blockedEmptyCount:1});
});

test('T47-U3 applies a newer revision that intentionally deletes a playlist',async t=>{
 const {sync,calls}=fixture(t,6,5);
 await sync.sync();
 assert.deepEqual(calls,{remote:1,apply:[6],save:0});
 assert.equal(sync.getSnapshot(),'saved');
 assert.deepEqual(sync.getDiagnostics(),{lastRevision:6,lastReason:'ok',blockedEmptyCount:0});
});

test('T47-U4 skips rewrites at the same revision with unchanged local data',async t=>{
 const {sync,calls}=fixture(t,5,5,structuredClone(base),base,base);
 await sync.sync();
 assert.deepEqual(calls,{remote:1,apply:[],save:0});
 assert.equal(sync.getSnapshot(),'saved');
 assert.equal(sync.getDiagnostics().lastReason,'noop');
});

test('T47-U5 confirms a remembered profile only from a live session and recovers HTTP 401',async t=>{
 const user={id,name:'Fixture',email:'fixture@example.test',verified:true};
 let reachable=false;
 const noop=async()=>{};
 const provider:AccountProvider={
  session:async()=>{if(!reachable)throw Error('network');return {...user};},
  signIn:noop,signUp:noop,google:noop,signOut:noop,requestReset:noop,reset:noop,verify:noop,resend:noop,
 };
 const account=createAccountController({config:async()=>({enabled:true,google:false}),provider:async()=>provider,initialSession:()=>user});
 const observed:boolean[]=[];
 account.subscribe(()=>observed.push(account.getSnapshot().confirmed));
 assert.equal(account.getSnapshot().confirmed,false);
 await account.load();
 assert.equal(account.getSnapshot().confirmed,false);
 reachable=true;
 await account.load();
 assert.deepEqual(observed,[true]);
 assert.equal(account.getSnapshot().confirmed,true);

 const {sync,calls,setRemote}=fixture(t,5,5,base,base,base);
 const confirmations:boolean[]=[];
 account.subscribeConfirmed(confirmedUser=>{
  if(confirmedUser.id!==id)return;
  confirmations.push(account.getSnapshot().confirmed);
  sync.sessionConfirmed();
 });
 const now=Date.now();
 t.mock.method(Date,'now',()=>now);
 let response=new Response(null,{status:401});
 setRemote((id,signal)=>accountLibraryRequest(id,signal,undefined,async()=>response));
 await sync.sync();
 assert.equal(sync.getSnapshot(),'idle');
 await sync.retry();
 assert.equal(sync.getSnapshot(),'unavailable');
 assert.equal(sync.getDiagnostics().lastReason,'http-401');
 await sync.sync();
 assert.equal(calls.remote,2);
 const remote:AccountLibraryRemote={accountId:id,revision:5,document:base};
 response=Response.json(remote);
 const stateBefore=account.getSnapshot();
 const notificationsBefore=observed.length;
 await account.load();
 assert.equal(account.getSnapshot(),stateBefore);
 assert.equal(observed.length,notificationsBefore);
 assert.deepEqual(confirmations,[true]);
 assert.equal(sync.getSnapshot(),'syncing');
 await sync.sync();
 assert.equal(calls.remote,3);
 assert.equal(sync.getSnapshot(),'saved');
 await account.load();
 assert.equal(observed.length,notificationsBefore);
 assert.deepEqual(confirmations,[true,true]);
 assert.equal(calls.remote,3);

 response=new Response(null,{status:429,headers:{'Retry-After':'37'}});
 await sync.sync();
 assert.equal(sync.getSnapshot(),'rateLimited');
 sync.sessionConfirmed();
 t.mock.method(Date,'now',()=>now+36_999);
 await sync.sync();
 assert.equal(calls.remote,4);
 t.mock.method(Date,'now',()=>now+37_000);
 response=Response.json(remote);
 await sync.sync();
 assert.equal(calls.remote,5);
 assert.equal(sync.getSnapshot(),'saved');

 const reconfirmed=new Promise<void>(resolve=>{
  const unsubscribe=account.subscribeConfirmed(()=>{unsubscribe();resolve();});
 });
 account.invalidate();
 assert.equal(account.getSnapshot().confirmed,false);
 await reconfirmed;
 assert.equal(account.getSnapshot().confirmed,true);
});

test('R2-A1 a confirmed session retries at once after a first silent 401',async t=>{
 const {sync,calls,setRemote}=fixture(t,5,5,base,base,base);
 const now=Date.now();
 t.mock.method(Date,'now',()=>now);
 setRemote((accountId,signal)=>accountLibraryRequest(accountId,signal,undefined,async()=>new Response(null,{status:401})));
 await sync.sync();
 assert.equal(sync.getSnapshot(),'idle');
 assert.equal(calls.remote,1);
 setRemote(async()=>({accountId:id,revision:5,document:base}));
 sync.sessionConfirmed();
 await sync.sync();
 assert.equal(calls.remote,2);
 assert.equal(sync.getSnapshot(),'saved');
});
