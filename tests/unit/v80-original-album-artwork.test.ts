import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ArtworkPrefetcher} from '../../src/library/artwork-prefetch';
import {PlayerArtworkCache} from '../../src/library/player-artwork-cache';
import {lookupArtworkCollections,PlayerArtworkProvider} from '../../src/library/player-artwork-provider';
import {clearCatalogArtworkCaches,searchArtwork,songArtwork} from '../../src/library/catalog-artwork';
import {catalogSongsFromBatch} from '../../src/library/album-catalog';
import {musicSearchCatalog} from '../../src/library/music-search-catalog';
import {validateArtwork} from '../../src/imports/artwork';
import type {ProviderMiss} from '../../src/cache/persistent-artwork';

const png=new Blob([readFileSync('public/icons/pulso-192.png')],{type:'image/png'});
const title='Te Llevo para Que Me Lleves',artist='Gustavo Cerati';
const query=(title:string,artist:string)=>({title,artist,album:null,durationSeconds:240});
const song=(id:number,collectionName:string,trackName=title,artistName=artist,collectionArtistName=artistName)=>({
 wrapperType:'track',kind:'song',collectionId:id,trackId:id+50,discNumber:1,trackNumber:1,collectionName,
 trackName,artistName,collectionArtistName,trackTimeMillis:240000,releaseDate:'1993-11-01',
 artworkUrl100:`https://is1-ssl.mzstatic.com/image/thumb/v80/${id}/100x100bb.png`,
});
const collection=(collectionId:number,releaseDate:string,copyright='')=>({wrapperType:'collection',collectionId,releaseDate,copyright});
const batch=(results:unknown[])=>Response.json({results,resultCount:results.length});
const cerati=[song(997813556,'Infinito'),song(50,'Otra canción','Otro tema'),song(325221745,'Amor Amarillo')];
const dates=[collection(997813556,'2015-06-02','℗ esta Compilación'),collection(325221745,'1993-11-01')];
const request=()=>({signal:new AbortController().signal,current:()=>true});

test('T45-U1–U8 · fechas reales, caché en memoria y fallback del proveedor',async t=>{
 const originalNow=Date.now,originalBitmap=globalThis.createImageBitmap,originalFetch=globalThis.fetch;
 let now=2_000_000_000_000;Date.now=()=>now;
 globalThis.createImageBitmap=(async()=>({width:192,height:192,close(){}})) as typeof createImageBitmap;
 t.after(()=>{Date.now=originalNow;globalThis.createImageBitmap=originalBitmap;globalThis.fetch=originalFetch;clearCatalogArtworkCaches();});
 async function providerCase(q:ReturnType<typeof query>,songs:unknown[],lookup:()=>Response,expected:string,count=1){
  now+=61_000;
  let calls=0;
  const provider=new PlayerArtworkProvider(async input=>{
   const url=new URL(String(input));
   if(url.pathname==='/search')return batch(songs);
   if(url.pathname==='/lookup'){calls++;return lookup();}
   return new Response(png);
  });
  const result=await provider.loadDetailed(q,request());
  assert.equal(result.state==='hit'?result.album:result.state,expected);
  assert.equal(calls,count);
 }
 await t.test('U1 · Cerati en Player y Buscar, con un lote compartido',async()=>{
  const q=query(title,artist);
  await providerCase(q,cerati,()=>batch(dates),'Amor Amarillo');
  const calls:string[]=[];
  globalThis.fetch=async input=>{const url=new URL(String(input));calls.push(url.pathname);return url.pathname==='/lookup'?batch(dates):batch(cerati);};
  const data=await searchArtwork(title,request().signal);
  assert.deepEqual(calls,['/search']);
  const track=musicSearchCatalog(title,[],[],[],[],[],catalogSongsFromBatch(data)).find(item=>item.kind==='track'&&item.title===title);
  assert.equal(track?.album,'Amor Amarillo');
  assert.match(track?.artworkUrl??'',/\/325221745\//);
  assert.match(songArtwork(data,q)??'',/\/325221745\//);
 });
 await t.test('U2 · Queen: álbum estándar de 1975',()=>providerCase(query('Bohemian Rhapsody','Queen'),
  ['Bohemian Rhapsody (The Original Soundtrack)','A Night At The Opera (Deluxe Edition)','Greatest Hits','A Night At The Opera'].map((album,i)=>song(100+i,album,'Bohemian Rhapsody','Queen')),
  ()=>batch([collection(100,'2018-10-19'),collection(101,'1975-11-21'),collection(103,'1975-11-21')]),'A Night At The Opera'));
 await t.test('U3 · Elton John: fecha anterior al copyright de compilación',()=>providerCase(query('Rocket Man','Elton John'),
  [song(200,'To Be Continued','Rocket Man','Elton John'),song(201,'Honky Château (Bonus Track Version)','Rocket Man','Elton John')],
  ()=>batch([collection(200,'1990-11-08'),collection(201,'1972-05-19','This Compilation')]),'Honky Château (Bonus Track Version)'));
 await t.test('U4 · Prince y el crédito de The Revolution',()=>providerCase(query('Purple Rain','Prince'),
  [song(300,'The Hits','Purple Rain','Prince'),song(301,'Purple Rain (Deluxe)','Purple Rain','Prince','Prince & The Revolution'),song(302,'Purple Rain','Purple Rain','Prince','Prince & The Revolution')],
  ()=>batch([collection(301,'1984-06-25'),collection(302,'1984-06-25')]),'Purple Rain'));
 for(const status of [503,429,'network'] as const)await t.test(`U5–U7 · fallback ${status}`,async()=>{
  clearCatalogArtworkCaches();
  await providerCase(query(title,artist),cerati,()=>{
   if(status==='network')throw Error('fixture network');
   return new Response(null,{status});
  },'Infinito');
 });
 await t.test('U8 · una sola colección hace cero lookups',()=>providerCase(query(title,artist),[cerati[2]],()=>batch([]),'Amor Amarillo',0));
});

test('T45-U9 · T26 actualiza Infinito una vez y conserva aliases tras recarga',async t=>{
 const originalBitmap=globalThis.createImageBitmap;
 globalThis.createImageBitmap=(async()=>({width:192,height:192,close(){}})) as typeof createImageBitmap;
 t.after(()=>{globalThis.createImageBitmap=originalBitmap;});
 const image=await validateArtwork(png),marks=new Map<string,ProviderMiss>();
 const key='old-cerati',alias='new-cerati-alias',q=query(title,artist);
 const makeCache=()=>{
  const cache=new PlayerArtworkCache();
  cache.providerMisses=async keys=>new Map([...marks].filter(([key])=>keys.has(key)));
  cache.saveProviderMiss=async(key,mark)=>{marks.set(key,mark);};
  return cache;
 };
 let calls=0;
 const run=async(cache:PlayerArtworkCache)=>{
  const prefetcher=new ArtworkPrefetcher({cache,provider:{async loadDetailed(){calls++;return {state:'hit',album:'Amor Amarillo',image};}},
   readLocal:async()=>({state:'unrecorded',revision:0}),online:()=>true,visible:()=>true,idle:()=>true});
  try{
   prefetcher.schedule([{key,aliasKeys:[alias],trackIds:['cerati'],query:q,fuzzy:true,tier:'visible'}]);
   await prefetcher.resume();
  }finally{prefetcher.dispose();}
 };
 const cache=makeCache(),reopened=makeCache();
 try{
  await cache.saveProvider(key,'Infinito',image);
  await run(cache);
  assert.equal(cache.get(key)?.album,'Amor Amarillo');
  assert.equal(cache.get(alias)?.album,'Amor Amarillo');
  assert.deepEqual(marks.get(`compilation:${key}`),{until:Number.MAX_SAFE_INTEGER,signature:'v3:'+JSON.stringify(q)});
  await reopened.saveProvider(key,cache.get(key)!.album,image);
  await run(reopened);
  assert.equal(reopened.get(alias)?.album,'Amor Amarillo');
  assert.equal(calls,1);
 }finally{cache.retire();reopened.retire();}
});

test('T45-U10 · un lookup 503 guarda la portada sin sellar la comprobación en T26',async t=>{
 const originalNow=Date.now,originalBitmap=globalThis.createImageBitmap;
 let now=2_000_001_000_000;
 Date.now=()=>now;
 globalThis.createImageBitmap=(async()=>({width:192,height:192,close(){}})) as typeof createImageBitmap;
 t.after(()=>{Date.now=originalNow;globalThis.createImageBitmap=originalBitmap;clearCatalogArtworkCaches();});
 const key='cerati',alias=JSON.stringify([title,artist]),q=query(title,artist);
 const marks=new Map<string,ProviderMiss>(),calls:string[]=[];
 let lookupStatus=503;
 const provider=new PlayerArtworkProvider(async input=>{
  const {pathname}=new URL(String(input));
  calls.push(pathname);
  if(pathname==='/search')return batch(cerati);
  if(pathname==='/lookup')return lookupStatus===503?new Response(null,{status:503}):batch(dates);
  return new Response(png);
 });
 const job={key,aliasKeys:[alias],trackIds:['cerati'],query:q,fuzzy:true,tier:'visible' as const};
 const open=async(previous?:PlayerArtworkCache)=>{
  const cache=new PlayerArtworkCache();
  t.after(()=>cache.retire());
  cache.providerMisses=async keys=>new Map([...marks].filter(([key])=>keys.has(key)));
  cache.saveProviderMiss=async(key,mark)=>{marks.set(key,mark);};
  const existing=previous?.get(key);
  if(existing)await cache.saveProvider(key,existing.album,await validateArtwork(existing.blob),[alias]);
  const prefetcher=new ArtworkPrefetcher({cache,provider:{
   async loadDetailed(...args){
    const result=await provider.loadDetailed(...args);
    if(lookupStatus===503){
     assert.equal(result.state,'hit');
     assert.equal(result.collectionLookupDegraded,true);
    }
    return result;
   },
  },readLocal:async()=>({state:'unrecorded',revision:0}),online:()=>true,visible:()=>true,idle:()=>true});
  try{
   prefetcher.schedule([job]);
   await prefetcher.resume();
   const count=calls.length;
   prefetcher.schedule([job]);
   await prefetcher.resume();
   assert.equal(calls.length,count);
  }finally{prefetcher.dispose();}
  return cache;
 };
 const fallback=await open();
 assert.equal(fallback.get(key)?.album,'Infinito');
 assert.equal(fallback.get(alias)?.album,'Infinito');
 assert.equal(marks.has(`compilation:${key}`),false);
 assert.equal(calls.filter(path=>path==='/lookup').length,1);

 now+=61_000;
 lookupStatus=200;
 const updated=await open(fallback);
 assert.equal(updated.get(key)?.album,'Amor Amarillo');
 assert.equal(updated.get(alias)?.album,'Amor Amarillo');
 assert.deepEqual(marks.get(`compilation:${key}`),{until:Number.MAX_SAFE_INTEGER,signature:'v3:'+JSON.stringify(q)});
 assert.equal(calls.filter(path=>path==='/lookup').length,2);

 now+=61_000;
 calls.length=0;
 const reopened=await open(updated);
 assert.equal(reopened.get(key)?.album,'Amor Amarillo');
 assert.deepEqual(calls,[]);
});

test('T45-U11 · el lookup filtra IDs inválidos, elimina duplicados y limita el lote a 20',async t=>{
 clearCatalogArtworkCaches();
 t.after(clearCatalogArtworkCaches);
 const ids=Array.from({length:21},(_,index)=>index+1);
 const {collections,degraded}=await lookupArtworkCollections(
  [0,-1,1.5,Number.MAX_SAFE_INTEGER+1,1,1,...ids],
  async url=>{
   assert.equal(new URL(url).searchParams.get('id'),ids.slice(0,20).join(','));
   return batch(ids.slice(0,19).map(id=>collection(id,'1993-11-01')));
  },
  request().signal,()=>true,()=>{},
 );
 assert.deepEqual([...collections.keys()],ids.slice(0,19));
 assert.equal(degraded,true);
});
