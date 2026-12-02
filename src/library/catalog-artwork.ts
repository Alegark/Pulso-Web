import {musicBrainzArtworkUrl,spotifyArtworkUrl} from './catalog-id';
import {catalogFetch} from './catalog-fetch';
import {MAX_ARTWORK_BYTES,validateArtwork} from '../imports/artwork';
import {annotateArtworkCollections,artworkCollections,artworkImageUrl,clearCollectionLookupCache,fetchArtworkVariant,lookupArtworkCollections,selectPlayerArtwork,type PlayerArtworkQuery} from './player-artwork-provider';
import {musicCatalogKey} from "./music-search-catalog";
import {PlayerArtworkCache} from './player-artwork-cache';
import type {ValidatedArtwork} from '../cache/thumbnail';

// The catalog returns all candidate tracks in one request for a search, not one
// search per row. Ambiguous editions are intentionally left without artwork.
const searchCache=new Map<string,{data:unknown;expires:number}>();
let searchTail:Promise<void>=Promise.resolve(),nextSearch=0;
const online=()=>globalThis.navigator?.onLine!==false;
const fetchOnline:typeof fetch=async(...args)=>{
 if(!online())throw Error('offline');
 return fetch(...args);
};
function competingSongCollectionIds(data:object):number[]{
 const {results,resultCount}=data as Record<string,unknown>;
 if(!Array.isArray(results)||results.length>200||resultCount!==results.length)return [];
 const recordings=new Map<string,Set<number>>();
 const ordered:{key:string;id:number}[]=[];
 for(const row of results){
  if(!row||typeof row!=="object"||Array.isArray(row))return [];
  const {wrapperType,kind,trackName,artistName,collectionId}=row;
  if(wrapperType!=="track"||kind!=="song"||typeof trackName!=="string"||typeof artistName!=="string"||
   trackName.length>300||artistName.length>300||!Number.isSafeInteger(collectionId)||collectionId<=0)continue;
  const title=musicCatalogKey(trackName),artist=musicCatalogKey(artistName);
  if(!title||!artist)continue;
  const key=JSON.stringify([title,artist]),ids=recordings.get(key)??new Set<number>();
  ids.add(collectionId);recordings.set(key,ids);
  ordered.push({key,id:collectionId});
 }
 return [...new Set(ordered.filter(({key})=>recordings.get(key)!.size>1).map(({id})=>id))].slice(0,20);
}
export async function searchArtwork(query:string,signal:AbortSignal):Promise<unknown|null>{
 if(query.trim().length<3||query.length>160)return null;
 const hit=searchCache.get(query);if(hit&&hit.expires>Date.now())return signal.aborted?null:hit.data;if(hit)searchCache.delete(query);
 if(!online())return null;
 const previous=searchTail;let releaseSearch!:()=>void;searchTail=new Promise<void>(resolve=>{releaseSearch=resolve;});
 const controller=new AbortController(),abort=()=>controller.abort(),timer=setTimeout(abort,15000);signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();
 try{
  await previous;if(controller.signal.aborted)return null;
  const delay=Math.max(0,nextSearch-Date.now());if(delay)await new Promise<void>(resolve=>{const done=()=>{clearTimeout(wait);controller.signal.removeEventListener('abort',done);resolve();};const wait=setTimeout(done,delay);controller.signal.addEventListener('abort',done,{once:true});if(controller.signal.aborted)done();});
  if(controller.signal.aborted||!online())return null;nextSearch=Date.now()+3100;
  const params=new URLSearchParams({term:query,country:'US',media:'music',entity:'song',limit:'200'});
  const r=await fetchResponse(`https://itunes.apple.com/search?${params}`,controller.signal);
  if(r.status===429||r.status===503)nextSearch=Math.max(nextSearch,Date.now()+60000);
  if(!r.ok){await r.body?.cancel();return null;}
  const raw=await limited(r,1048576,controller.signal);const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw)) as unknown;if(controller.signal.aborted)return null;
  if(data&&typeof data==="object"){
   const ids=competingSongCollectionIds(data);
   const {collections}=await lookupArtworkCollections(ids,url=>fetchResponse(url,controller.signal),controller.signal,
    ()=>!controller.signal.aborted&&online(),()=>{nextSearch=Math.max(nextSearch,Date.now()+60000);});
   if(controller.signal.aborted)return null;
   annotateArtworkCollections(data,collections);
  }
  searchCache.set(query,{data,expires:Date.now()+300000});while(searchCache.size>30)searchCache.delete(searchCache.keys().next().value!);return data;
 }catch{return null;}finally{clearTimeout(timer);signal.removeEventListener('abort',abort);releaseSearch();}
}
export function songArtwork(data:unknown,query:PlayerArtworkQuery):string|null{return selectPlayerArtwork(data,query,200,artworkCollections(data))?.url??null;}
async function fetchResponse(url:string,signal:AbortSignal):Promise<Response>{
 if(!online())throw Error('offline');
 // The relay capability probe may settle after connectivity changes.
 const work=catalogFetch(url,{signal,credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',cache:'no-store'},fetchOnline).then(response=>{if(signal.aborted)void response.body?.cancel().catch(()=>{});return response;});
 return abortable(work,signal);
}
async function abortable<T>(work:Promise<T>,signal:AbortSignal):Promise<T>{
 if(signal.aborted)throw Error('aborted');let abort!:()=>void;const cancelled=new Promise<never>((_,reject)=>{abort=()=>reject(Error('aborted'));signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();});
 try{return await Promise.race([work,cancelled]);}finally{signal.removeEventListener('abort',abort);}
}
async function limited(r:Response,max:number,signal:AbortSignal):Promise<Uint8Array>{
 if(!r.ok||!r.body||Number(r.headers.get('content-length'))>max)throw Error('response');
 const reader=r.body.getReader(),chunks:Uint8Array[]=[];let size=0,done=false;const cancel=()=>{void reader.cancel().catch(()=>{});};signal.addEventListener('abort',cancel,{once:true});
 try{while(true){if(signal.aborted)throw Error('aborted');const part=await abortable(reader.read(),signal);if(signal.aborted)throw Error('aborted');if(part.done){done=true;break;}size+=part.value.length;if(size>max||chunks.length>=8192)throw Error('size');chunks.push(part.value);}const out=new Uint8Array(size);let offset=0;for(const chunk of chunks){out.set(chunk,offset);offset+=chunk.length;}return out;}
 finally{signal.removeEventListener('abort',cancel);if(!done)cancel();try{reader.releaseLock();}catch{/* An outstanding read can settle later. */}}
}
let transientArtwork=new PlayerArtworkCache();
export function clearCatalogArtworkCaches(){searchCache.clear();clearCollectionLookupCache();transientArtwork.retire();transientArtwork=new PlayerArtworkCache();}
let running=0;const queue:(()=>void)[]=[];
async function acquire(){if(running>=2){await new Promise<void>(resolve=>queue.push(resolve));return;}running++;}
function release(){const next=queue.shift();if(next)next();else running--;}
/** Shared, bounded, anonymous image transport. Only decoded validated blobs leave it. */
export function catalogArtworkKey(url:string):string|null{
 const spotify=spotifyArtworkUrl(url);
 return spotify?new URL('/catalog/artwork?'+new URLSearchParams({u:spotify}),location.origin).href:musicBrainzArtworkUrl(url)??artworkImageUrl(url,300);
}
export async function catalogArtwork(url:string,cache=transientArtwork,onRefresh?:(blob:Blob)=>void):Promise<Blob|null>{
 const safe=catalogArtworkKey(url);if(!safe)return null;
 return cache.loadCatalog(safe,async():Promise<ValidatedArtwork|null>=>{
  await acquire();
  const controller=new AbortController(),abort=()=>controller.abort();
  cache.signal.addEventListener('abort',abort,{once:true});
  const timer=setTimeout(abort,15000);
  try{
  if(cache.signal.aborted||!online())return null;
  const response=await fetchArtworkVariant(safe,source=>fetchResponse(source,controller.signal));
  const mime=response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()??'';
  if(!['image/png','image/jpeg','image/webp'].includes(mime)){await response.body?.cancel();return null;}
  const raw=await limited(response,MAX_ARTWORK_BYTES,controller.signal);
  return await validateArtwork(new Blob([new Uint8Array(raw)],{type:mime}));
  }catch{return null;}finally{clearTimeout(timer);cache.signal.removeEventListener('abort',abort);release();}
 },onRefresh);
}
