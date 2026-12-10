import test from 'node:test';import assert from 'node:assert/strict';
import {createAccountController,type AccountProvider,type AccountUser} from '../../src/accounts/account-controller';
import {offlineAccountCache,localOwnerRecord} from '../../src/accounts/session-coordination';

// T59 D1: lo descargado se escucha aunque pasen mas de 7 dias sin red.
const DAY=86400000,A:AccountUser={id:'cuenta-a',name:'Ana',email:'ana@example.test',verified:true,expiresAt:Date.now()+30*DAY},B:AccountUser={id:'cuenta-b',name:'Beto',email:'beto@example.test',verified:true,expiresAt:Date.now()+30*DAY};
function profile(active:{id:string|undefined}){
 const map=new Map<string,string>(),store={getItem:(k:string)=>map.get(k)??null,setItem:(k:string,v:string)=>{map.set(k,v);},removeItem:(k:string)=>{map.delete(k);}};
 let clock=Date.now();const now=()=>clock;
 const cache=offlineAccountCache(store,now),owner=localOwnerRecord(store);
 /** One page load: a fresh controller over the same browser storage. */
 function page(provider:()=>Promise<AccountProvider>,config:()=>Promise<{enabled:boolean;google:boolean}>=async()=>({enabled:true,google:false})){
  return createAccountController({config,provider,initialSession:()=>cache.read(),invalidateConfirmed:()=>cache.save(null),confirmed:u=>cache.save(u),localOwner:{...owner,active:async id=>active.id===id}});
 }
 return {map,page,owner,advance(ms:number){clock+=ms;}};
}
const provider=(session:()=>Promise<AccountUser|null>,signOut:()=>Promise<void>=async()=>{}):(()=>Promise<AccountProvider>)=>async()=>({session,signOut,signIn:async()=>{},signUp:async()=>{},google:async()=>{},requestReset:async()=>{},reset:async()=>{},verify:async()=>{},resend:async()=>{}});
const down=async()=>{throw Error('network');};

test('T59 D1 con el reloj a +8 dias y sin red el estado es local, no unavailable',async()=>{
 const p=profile({id:A.id});
 const first=p.page(provider(async()=>A));await first.load();assert.equal(first.getSnapshot().status,'signed-in');
 p.advance(8*DAY);
 const second=p.page(provider(down),down);assert.equal(second.getSnapshot().user,null,'la pista de 7 dias ya caduco');
 await second.load();const s=second.getSnapshot();
 assert.equal(s.status,'local');assert.equal(s.user?.id,A.id);assert.equal(s.user?.name,'Ana');assert.equal(s.user?.email,'');assert.equal(s.confirmed,false);assert.equal(s.error,null);
});
test('T59 D1 el registro local-owner guarda solo id y nombre',()=>{
 const p=profile({id:A.id});p.owner.save({id:A.id,name:A.name});
 const raw=[...p.map.entries()].find(([k])=>k.includes('local-owner'))![1];
 assert.deepEqual(Object.keys(JSON.parse(raw)).sort(),['id','name','version']);assert.ok(!raw.includes('@'));
});
test('T59 D1 sin sesion con red se ofrece iniciar sesion y lo local se conserva; al validarse vuelve a signed-in',async()=>{
 const p=profile({id:A.id});let session:AccountUser|null=A;
 const first=p.page(provider(async()=>session));await first.load();
 session=null;p.advance(8*DAY);
 const second=p.page(provider(async()=>session));await second.load();
 assert.equal(second.getSnapshot().status,'local');assert.equal(second.getSnapshot().user?.id,A.id);assert.notEqual(p.owner.read(),null,'no se borra nada');
 session=A;await second.load();assert.equal(second.getSnapshot().status,'signed-in');assert.equal(second.getSnapshot().confirmed,true);
});
test('T59 D1 una caida posterior no degrada local a signed-in',async()=>{
 const p=profile({id:A.id});let session:AccountUser|null=A;
 await p.page(provider(async()=>session)).load();session=null;p.advance(8*DAY);
 const c=p.page(provider(async()=>session));await c.load();assert.equal(c.getSnapshot().status,'local');
 const offline=p.page(provider(down),down);await offline.load();await offline.load();assert.equal(offline.getSnapshot().status,'local');
});
test('T59 D1 cerrar sesion borra local-owner y otra cuenta no lo hereda',async()=>{
 const active={id:A.id as string|undefined},p=profile(active);
 const first=p.page(provider(async()=>A));await first.load();assert.equal(p.owner.read()?.id,A.id);
 p.advance(8*DAY);
 const local=p.page(provider(down),down);await local.load();assert.equal(local.getSnapshot().status,'local');
 assert.equal(await local.signOut(),true,'cerrar sesion funciona sin red');assert.equal(p.owner.read(),null);assert.equal(local.getSnapshot().status,'signed-out');assert.equal(local.getSnapshot().user,null);
 const after=p.page(provider(down),down);await after.load();assert.equal(after.getSnapshot().status,'unavailable','sin registro no hay modo local');
 // Otra cuenta confirmada sustituye al propietario; si la biblioteca activa es otra, tampoco hay modo local.
 await p.page(provider(async()=>B)).load();assert.equal(p.owner.read()?.id,B.id);
 p.advance(8*DAY);const other=p.page(provider(down),down);await other.load();assert.equal(other.getSnapshot().status,'unavailable','B no es la cuenta activa en IndexedDB');
 active.id=B.id;const ok=p.page(provider(down),down);await ok.load();assert.equal(ok.getSnapshot().user?.id,B.id);assert.notEqual(ok.getSnapshot().user?.id,A.id);
});
test('T59 D1 una revocacion confirmada por el servidor (cerrar sesion con red) tambien borra el registro',async()=>{
 const p=profile({id:A.id});let session:AccountUser|null=A;
 const c=p.page(provider(async()=>session,async()=>{session=null;}));await c.load();assert.equal(await c.signOut(),true);assert.equal(p.owner.read(),null);
});
test('T58 R2 invalidate() durante el cierre de sesion no deja vivo local-owner (con y sin modo local)',async()=>{
 for(const offline of [false,true]){
  const p=profile({id:A.id});await p.page(provider(async()=>A)).load();assert.equal(p.owner.read()?.id,A.id);
  let c=p.page(provider(async()=>A));
  if(offline){p.advance(8*DAY);c=p.page(provider(down),down);}
  await c.load();
  let release=()=>{};const gate=new Promise<void>(r=>{release=r;});
  const closing=p.page(provider(async()=>A,async()=>{await gate;}),async()=>({enabled:true,google:false}));
  const target=offline?c:closing;
  if(!offline){await target.load();}
  const pending=target.signOut();
  if(offline){/* el proveedor fallido ya termina rapido: invalida antes de que se resuelva */}
  target.invalidate();release();await pending;
  assert.equal(p.owner.read(),null,offline?'modo local':'con red');
 }
});
