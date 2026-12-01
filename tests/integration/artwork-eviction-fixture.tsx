import React from 'react';
import {createRoot, type Root} from 'react-dom/client';
import {PlayerArtworkCache} from '../../src/library/player-artwork-cache';
import {CatalogArtwork,PlayerArtworkCacheContext} from '../../src/ui/CatalogArtwork';

const owner='33333333-3333-4333-8333-333333333333';
const png=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg=='),c=>c.charCodeAt(0));
let root:Root|undefined,cache:PlayerArtworkCache|undefined,reads=0;

async function seed(){
 const db=await new Promise<IDBDatabase>((resolve,reject)=>{
  const request=indexedDB.open('pulso-web-cache-v1',1);
  request.onupgradeneeded=()=>{
   const artwork=request.result.createObjectStore('artwork',{keyPath:['accountId','artworkKey']});
   artwork.createIndex('by_account','accountId');artwork.createIndex('by_account_lru',['accountId','lastAccessedAt']);
   request.result.createObjectStore('catalog',{keyPath:['accountId','kind','cacheKey']}).createIndex('by_account','accountId');
   request.result.createObjectStore('meta',{keyPath:'accountId'});
  };
  request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
 });
 try{
  await new Promise<void>((resolve,reject)=>{
   const tx=db.transaction(['artwork','catalog'],'readwrite'),artwork=tx.objectStore('artwork'),catalog=tx.objectStore('catalog'),now=Date.now();
   for(let i=0;i<300;i++){
    const key=`edition:u-${i}`,artworkKey=`provider:${key}`;
    artwork.put({version:1,accountId:owner,artworkKey,providerKey:key,album:`U ${i}`,bytes:png.buffer.slice(0),mime:'image/png',width:200,height:200,
     sha256:'a'.repeat(64),byteLength:png.byteLength,fetchedAt:now,lastAccessedAt:now});
    catalog.put({accountId:owner,kind:'track-artwork-link',cacheKey:key,artworkKey});
   }
   tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error);tx.onerror=()=>reject(tx.error);
  });
 }finally{db.close();}
}

async function mountU(){
 await seed();cache=new PlayerArtworkCache(owner);reads=0;
 const read=cache.readProvider.bind(cache);
 cache.readProvider=async key=>{reads++;if(reads>=10_000&&!cache!.signal.aborted)cache!.retire();return read(key);};
 root=createRoot(document.getElementById('root')!);
 root.render(<PlayerArtworkCacheContext.Provider value={cache}>
  <div className="test-grid">{Array.from({length:300},(_,i)=>
   <CatalogArtwork key={i} sharedArtworkKey={`edition:u-${i}`} className="cover" fallback={null}/>)}</div>
 </PlayerArtworkCacheContext.Provider>);
}

function counts(){return {readProvider:reads,visible:document.querySelectorAll('.cover img').length,
  decoded:[...document.querySelectorAll<HTMLImageElement>('.cover img')].filter(image=>image.complete&&image.naturalWidth>0).length};}
function cleanup(){root?.unmount();root=undefined;cache?.retire();cache=undefined;}
Object.assign(window,{testMountArtworkU:mountU,testArtworkUCounts:counts,testCleanupArtworkU:cleanup});
