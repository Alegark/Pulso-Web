import assert from 'node:assert/strict';
import {test} from 'node:test';
import {PlayerArtworkCache,albumArtworkKey} from '../../src/library/player-artwork-cache';
import type {ValidatedArtwork} from '../../src/cache/thumbnail';

const cover=(bytes:number)=>({album:'Álbum de prueba',blob:new Blob([new Uint8Array(bytes)])});

test('la caché comparte un Blob y avisa también al retirar una entrada',()=>{
 const cache=new PlayerArtworkCache(),first=cover(1);
 const observed:(Blob|undefined)[]=[];
 const unsubscribe=cache.subscribe(()=>observed.push(cache.get('primera')?.blob));
 cache.set('primera',first);
 for(let i=0;i<256;i++)cache.set(String(i),cover(1));
 assert.equal(observed.at(0),first.blob);
 assert.equal(observed.at(-1),undefined);
 assert.equal(cache.get('primera'),undefined);
 assert.ok(cache.get('0'));
 assert.ok(cache.get('255'));
 unsubscribe();
 cache.set('fin',cover(1));
 assert.equal(observed.length,257);
});

test('U nueva · hidratar 300 claves T26 no avisa ni inicia lecturas repetidas',async t=>{
 t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.now()});
 const cache=new PlayerArtworkCache(),now=Date.now(),keys=Array.from({length:300},(_,i)=>`edition:${i}`);
 let diskReads=0,notifications=0,providerReads=0;
 const stored=new Map(keys.map(key=>[`provider:${key}`,{album:key,blob:new Blob([new Uint8Array([1])],{type:'image/png'}),sha256:'a'.repeat(64),fetchedAt:now,lastAccessedAt:now}]));
 (cache as unknown as {storage:{get:(key:string)=>Promise<unknown>}}).storage={get:async key=>{diskReads++;return stored.get(key)??null;}};
 const read=(key:string)=>{providerReads++;return cache.readProvider(key);};
 const subscriptions=keys.map(key=>{
  let last=cache.get(key)?.blob;
  return cache.subscribe(()=>{
   notifications++;
   const next=cache.get(key)?.blob;
   if(next===last)return;
   last=next;
   // Bound the control run so the old implementation cannot starve the test.
   if(providerReads<6_000)void read(key);
  });
 });
 const sample=async()=>{
  t.mock.timers.tick(1000);
  await new Promise(resolve=>setImmediate(resolve));
  return {providerReads,diskReads,notifications};
 };
 try{
  const hydrated=await Promise.all(keys.map(read));
  assert.deepEqual(await sample(),{providerReads:300,diskReads:300,notifications:0});
  assert.deepEqual(await sample(),{providerReads:300,diskReads:300,notifications:0});
  assert.equal(hydrated.filter(Boolean).length,300);
 }finally{subscriptions.forEach(unsubscribe=>unsubscribe());cache.retire();}
});

test('el presupuesto de bytes se aplica también al reemplazar una carátula',()=>{
 const cache=new PlayerArtworkCache(),mib=1024*1024;
 for(let i=0;i<4;i++)cache.set(String(i),cover(2*mib));
 cache.set('3',cover(mib));
 cache.set('4',cover(mib));
 assert.ok(cache.get('0'));
 cache.set('5',cover(2*mib));
 assert.equal(cache.get('0'),undefined);
 assert.ok(cache.get('1'));
 assert.ok(cache.get('5'));
 cache.set('demasiado grande',cover(9*mib));
 assert.equal(cache.get('demasiado grande'),undefined);
 assert.ok(cache.get('1'));
});

test('V64-05 · album tracks share the same memory hit',async()=>{
 const cache=new PlayerArtworkCache(),key=albumArtworkKey({artist:'Artist',album:'Album'})!;
 const first=cover(1);cache.set(key,first);
 assert.equal((await cache.readProvider(albumArtworkKey({artist:' artist ',album:'album'})!))?.blob,first.blob);
});
test('V64-07 · preload batches missing keys and hydrates memory',async()=>{
 const cache=new PlayerArtworkCache(),now=Date.now(),calls:string[][]=[];
 const storage={getMany:async(keys:readonly string[])=>{calls.push([...keys]);return new Map(keys.map(key=>[key,{...cover(2),fetchedAt:now,lastAccessedAt:now}]));}};
 (cache as unknown as {storage:unknown}).storage=storage;
 cache.set('existing',cover(1));
 await cache.preload(['provider:one','provider:two','provider:one','provider:existing']);
 assert.deepEqual(calls,[['provider:one','provider:two']]);
 assert.ok(cache.get('one'));assert.ok(cache.get('two'));
});

test('V75-U4 · saveProvider guarda una miniatura compartida y publica todas las claves juntas',async()=>{
 const cache=new PlayerArtworkCache();
 const writes:{keys:string[];image:ValidatedArtwork}[]=[],notifications:string[][]=[],keyNotifications:string[]=[];
 const keys=['album','fila-1','fila-2'];
 const storage={async putProvider(entries:readonly {artworkKey:string}[],image:ValidatedArtwork){
  writes.push({keys:entries.map(entry=>entry.artworkKey),image});
 }};
 Object.assign(cache,{storage});
 cache.subscribe(()=>notifications.push(keys.filter(key=>cache.get(key))));
 for(const key of keys)cache.subscribeKey(key,()=>keyNotifications.push(key));
 const image:ValidatedArtwork={state:'ready',blob:new Blob([new Uint8Array([1,2,3])],{type:'image/png'}),mime:'image/png',width:1,height:1,sha256:'a'.repeat(64)};
 try{
  const blob=await cache.saveProvider('album','Edición',image,['fila-1','fila-2','album','fila-1']);
  assert.equal(blob,image.blob);
  assert.deepEqual(writes,[{keys:keys.map(key=>'provider:'+key),image}]);
  assert.equal(writes[0].image,image);
  assert.deepEqual(keys.map(key=>cache.get(key)?.album),['Edición','Edición','Edición']);
  assert.deepEqual(notifications,[keys]);
  assert.deepEqual(keyNotifications,keys);
 }finally{cache.retire();}
});

test('T42 solo notifica la clave afectada y su expulsión',()=>{
 const cache=new PlayerArtworkCache();let a=0,b=0;const stop=cache.subscribeKey('a',()=>a++);cache.subscribeKey('b',()=>b++);
 cache.set('a',cover(1));assert.deepEqual([a,b],[1,0]);for(let i=0;i<256;i++)cache.set(String(i),cover(1));assert.deepEqual([a,b],[2,0]);
 stop();cache.set('a',cover(1));assert.equal(a,2);cache.retire();assert.equal(b,1);
});
