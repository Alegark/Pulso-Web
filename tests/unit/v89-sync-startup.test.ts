import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';
import {createLibrarySync,LibrarySyncDeferred,type LibrarySyncHost} from '../../src/accounts/library-sync';
import type {AccountLibraryDocument} from '../../src/accounts/library-document.mjs';
import {freshShellDocument,SHELL_NETWORK_WAIT_MS} from '../../src/service-worker/shell-updates';
import {requestPersistenceOnce} from '../../src/storage/persistence-request';
import {saveThemeCopy} from '../../src/ui/theme-copy';

const accountId='11111111-1111-4111-8111-111111111111';
const empty:AccountLibraryDocument={version:1,tracks:[],playlists:[]};
const local={...empty,playlists:[{id:accountId,name:'Local',entries:[]}]};
const response={accountId,revision:1,document:empty};
function fixture(overrides:Partial<LibrarySyncHost>={}){
 const events:string[]=[];
 const host:LibrarySyncHost={read:async()=>({document:empty,base:empty}),remote:async()=>response,save:async(id,revision,document)=>({accountId:id,revision,document}),apply:async()=>({changed:true,needsSync:false}),ready:()=>true,changed:()=>{},...overrides};
 const sync=createLibrarySync(host);
 sync.subscribe(()=>events.push(sync.getSnapshot()));
 sync.account(accountId);
 return {sync,events};
}

test('A1-U1 deferred local apply: no failure, no unavailable, quiet retry within 5 s',async t=>{
 t.mock.timers.enable({apis:['Date','setTimeout','setInterval']});
 let applies=0;
 const {sync,events}=fixture({read:async()=>({document:local,base:empty}),apply:async()=>{if(++applies===1)throw new LibrarySyncDeferred();return {changed:false,needsSync:false};}});
 t.after(()=>sync.dispose());
 await sync.sync();
 assert.ok(!events.includes('unavailable'));
 assert.notEqual(sync.getSnapshot(),'unavailable');
 assert.equal(sync.getDiagnostics().lastReason,null);
 t.mock.timers.tick(5_000);
 await new Promise(r=>setImmediate(r));
 assert.equal(applies,2);
 assert.equal(sync.getSnapshot(),'saved');
 assert.ok(!events.includes('unavailable'));
});
test('A1-U2 gate closed by a local operation (account-changed while ready=false) stays quiet',async t=>{
 t.mock.timers.enable({apis:['Date','setTimeout','setInterval']});
 let ready=true,reads=0;
 const {sync,events}=fixture({ready:()=>ready,read:async(_id,current)=>{if(++reads===1){ready=false;if(!current())throw new LibrarySyncDeferred();}return {document:empty,base:empty};}});
 t.after(()=>sync.dispose());
 await sync.sync();
 assert.ok(!events.includes('unavailable'));
 ready=true;t.mock.timers.tick(5_000);await new Promise(r=>setImmediate(r));
 assert.equal(reads,2);
});
test('A1-U3 real network errors keep the backoff and warn only after 2 consecutive failures',async t=>{
 t.mock.timers.enable({apis:['Date','setTimeout','setInterval']});
 let calls=0;
 const {sync,events}=fixture({remote:async()=>{calls++;throw Error('network');}});
 t.after(()=>sync.dispose());
 await sync.sync();
 assert.equal(calls,1);assert.ok(!events.includes('unavailable'));assert.equal(sync.getSnapshot(),'idle');
 await sync.sync();assert.equal(calls,1,'backoff still applies');
 t.mock.timers.tick(61_000);await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));
 assert.equal(calls,2);assert.equal(sync.getSnapshot(),'unavailable');
});

test('A2-U1 slow network falls back to the saved shell within ~1.5 s; offline is immediate; fast network wins',async()=>{
 const html=(body:string)=>new Response(body,{headers:{'content-type':'text/html'}});
 const request=()=>new Request('https://pulso.test/');
 let started=Date.now();
 const slow=await freshShellDocument(request(),async()=>html('cached'),(_u,init)=>new Promise((_,reject)=>{setTimeout(()=>reject(new Error('late')),5000).unref();(init?.signal as AbortSignal).addEventListener('abort',()=>reject(new DOMException('x','AbortError')));}));
 assert.equal(await slow.text(),'cached');assert.equal(SHELL_NETWORK_WAIT_MS,1500);assert.ok(Date.now()-started<2500,String(Date.now()-started)); // 1.5 s wait plus slack for loaded runners; the base waits 5 s
 let fetches=0;started=Date.now();
 const off=await freshShellDocument(request(),async()=>html('cached'),async()=>{fetches++;return html('net');},undefined,()=>false);
 assert.equal(await off.text(),'cached');assert.equal(fetches,0);assert.ok(Date.now()-started<200);
 const fast=await freshShellDocument(request(),async()=>html('cached'),async()=>html('net'));
 assert.equal(await fast.text(),'net');
});

test('A3-U1 persist is requested once after the first saved download',async()=>{
 let persists=0,stored=false;
 const host={storage:{persisted:async()=>false,persist:async()=>{persists++;return true;}},flag:{get:()=>stored,set:()=>{stored=true;}}};
 assert.equal(await requestPersistenceOnce(host),'requested');
 assert.equal(await requestPersistenceOnce(host),'skipped');
 assert.equal(persists,1);
});
test('A3-U2 already persisted storage is never asked',async()=>{
 let persists=0,stored=false;
 const host={storage:{persisted:async()=>true,persist:async()=>{persists++;return true;}},flag:{get:()=>stored,set:()=>{stored=true;}}};
 assert.equal(await requestPersistenceOnce(host),'skipped');assert.equal(persists,0);
});

test('A4-U1 the boot script applies the saved light theme before React mounts; invalid or missing storage is harmless',()=>{
 const script=readFileSync('public/theme-boot.js','utf8');
 const run=(store:()=>Storage|undefined)=>{
  const attrs:Record<string,string>={};const meta:Record<string,string>={};
  const context={localStorage:undefined as unknown,window:{matchMedia:()=>({matches:false})},document:{documentElement:{setAttribute:(k:string,v:string)=>{attrs[k]=v;}},querySelector:()=>({setAttribute:(_k:string,v:string)=>{meta.c=v;}})}};
  Object.defineProperty(context,'localStorage',{get:()=>{const s=store();if(!s)throw Error('blocked');return s;}});
  vm.runInNewContext(script,context);return {attrs,meta};
 };
 const mk=(v:string|null)=>({getItem:()=>v}) as unknown as Storage;
 assert.deepEqual(run(()=>mk('light')).attrs,{'data-theme':'light'});
 assert.equal(run(()=>mk('light')).meta.c,'#faf7f8');
 assert.deepEqual(run(()=>mk('bogus')).attrs,{});
 assert.deepEqual(run(()=>undefined).attrs,{});
 const saved:string[]=[];saveThemeCopy('light',{setItem:(_k,v)=>{saved.push(v);}});saveThemeCopy('nope',{setItem:(_k,v)=>{saved.push(v);}});
 assert.deepEqual(saved,['light']);
 assert.match(readFileSync('index.html','utf8'),/<script src="\/theme-boot\.js"><\/script>/);
});

test('A5-U1 dark control border has at least 3:1 against every dark background',()=>{
 const css=readFileSync('src/ui/design-tokens.css','utf8');
 const dark=css.slice(0,css.indexOf('html[data-theme="light"]'));
 const token=(n:string)=>dark.match(new RegExp(`--pulso-${n}:\\s*(#[0-9a-f]{6})`))![1];
 const lum=(h:string)=>{const c=[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255).map(x=>x<=0.03928?x/12.92:((x+0.055)/1.055)**2.4);return 0.2126*c[0]+0.7152*c[1]+0.0722*c[2];};
 const ratio=(a:string,b:string)=>{const [x,y]=[lum(a),lum(b)].sort((p,q)=>q-p);return (x+0.05)/(y+0.05);};
 for(const bg of ['canvas','surface','surface-elevated'])assert.ok(ratio(token('control-border'),token(bg))>=3,bg);
});
