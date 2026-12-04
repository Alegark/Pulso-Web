import {ARTWORK_TOUCH_INTERVAL,DEFAULT_ARTWORK_LIMITS,artworkFreshness,type ArtworkLimits} from '../cache/artwork-policy';
import {PersistentArtwork,type ProviderMiss,type StoredArtwork} from '../cache/persistent-artwork';
import {musicCatalogKey} from './music-search-catalog';
import {artworkThumbnail,type ValidatedArtwork} from '../cache/thumbnail';

export function albumArtworkKey(metadata:{editionId?:string|number|null;album?:string|null;artist?:string|null;albumArtist?:string|null}):string|undefined{
 if(metadata.editionId!==undefined&&metadata.editionId!==null&&String(metadata.editionId).trim())return `edition:${String(metadata.editionId)}`;
 const artist=musicCatalogKey(metadata.albumArtist?.trim()||metadata.artist?.trim()||'');
 const album=musicCatalogKey(metadata.album?.trim()||'');
 return artist&&album?`album:${artist}:${album}`:undefined;
}

export interface CachedPlayerArtwork {
 readonly blob:Blob;
 readonly album:string;
}
type Entry=StoredArtwork & {readonly stamp:symbol};
type ProviderEntry=Entry & CachedPlayerArtwork;
const maxEntries=256;
const maxBytes=8*1024*1024;
const providerKey=(key:string)=>'provider:'+key;
const online=()=>globalThis.navigator?.onLine!==false;
const canRefresh=()=>online()&&globalThis.document?.visibilityState!=='hidden';

export class PlayerArtworkCache {
 private controller=new AbortController();
 readonly signal=this.controller.signal;
 private storage?:PersistentArtwork;
 private entries=new Map<string,Entry>();
 private bytes=0;
 private listeners=new Set<()=>void>();
 private keyListeners=new Map<string,Set<()=>void>>();
 private notifyKey(key:string){for(const fn of this.keyListeners.get(key)??[])fn();}
 private reads=new Map<string,Promise<Entry|undefined>>();
 private flights=new Map<string,Promise<Blob|null>>();
 private limits:ArtworkLimits={high:{...DEFAULT_ARTWORK_LIMITS.high},low:{...DEFAULT_ARTWORK_LIMITS.low},providerHigh:DEFAULT_ARTWORK_LIMITS.providerHigh,providerLow:DEFAULT_ARTWORK_LIMITS.providerLow};
 private limitsChanged=false;

 constructor(accountId?:string){
  if(accountId)this.storage=new PersistentArtwork(accountId,this.signal);
 }

 setLimits(limits:ArtworkLimits):Promise<void>{
  this.limitsChanged=true;
  this.limits={high:{...limits.high},low:{...limits.low},providerHigh:limits.providerHigh,providerLow:limits.providerLow};
  return this.storage?.setLimits(this.limits)??Promise.resolve();
 }

 setProtectedKeys(providerKeys:readonly string[],catalogKeys:readonly string[]){
  this.storage?.setProtectedKeys(new Set([...providerKeys.map(providerKey),...catalogKeys]));
 }

 providerMisses(keys:ReadonlySet<string>,now:number):Promise<Map<string,ProviderMiss>>{
  return this.storage?.providerMisses(keys,now)??Promise.resolve(new Map());
 }

 saveProviderMiss(key:string,miss:ProviderMiss,now:number):Promise<void>{
  return this.storage?.saveProviderMiss(key,miss,now)??Promise.resolve();
 }

 async getLimits():Promise<ArtworkLimits>{
  if(this.storage&&!this.limitsChanged){
   const saved=await this.storage.getLimits();
   if(!this.limitsChanged&&!this.signal.aborted)this.limits={high:{...saved.high},low:{...saved.low},providerHigh:saved.providerHigh,providerLow:saved.providerLow};
  }
  return {high:{...this.limits.high},low:{...this.limits.low},providerHigh:this.limits.providerHigh,providerLow:this.limits.providerLow};
 }

 get(key:string):ProviderEntry|undefined{
  const entry=this.entries.get(providerKey(key));
  if(entry?.album&&artworkFreshness(entry.fetchedAt,Date.now(),online())!=='expired')return entry as ProviderEntry;
 }

 subscribe=(listener:()=>void)=>{
  this.listeners.add(listener);
  return ()=>{this.listeners.delete(listener);};
 };

 subscribeKey=(key:string,listener:()=>void)=>{const listeners=this.keyListeners.get(key)??new Set<()=>void>();listeners.add(listener);this.keyListeners.set(key,listeners);return()=>{listeners.delete(listener);if(!listeners.size)this.keyListeners.delete(key);};};

 retire(){
  this.controller.abort();
  this.entries.clear();this.bytes=0;this.reads.clear();this.flights.clear();
  for(const listener of this.listeners)listener();
  for(const listeners of this.keyListeners.values())for(const listener of listeners)listener();
  this.listeners.clear();this.keyListeners.clear();
 }

 async preload(keys:readonly string[]):Promise<void>{
  if(this.signal.aborted||!this.storage)return;
  const missing=[...new Set(keys)].filter(key=>!this.entries.has(key)).slice(0,maxEntries);
  if(!missing.length)return;
  const stored=await this.storage.getMany(missing);
  if(this.signal.aborted)return;
  for(const [key,entry] of stored)if(!this.entries.has(key))this.remember(key,entry,false);
 }

 async readCatalog(key:string):Promise<Blob|undefined>{
  const entry=await this.read(key);
  return !this.signal.aborted&&entry&&artworkFreshness(entry.fetchedAt,Date.now(),online())!=='expired'?entry.blob:undefined;
 }

 async readProvider(key:string):Promise<ProviderEntry|undefined>{
  const entry=await this.read(providerKey(key),key);
  if(!this.signal.aborted&&entry?.album&&artworkFreshness(entry.fetchedAt,Date.now(),online())!=='expired')return entry as ProviderEntry;
 }

 async matchingProviderKeys(keys:readonly string[]):Promise<Map<string,string|undefined>>{
  if(this.signal.aborted)return new Map();
  const now=Date.now(),connected=online();
  const matches=(row:Pick<StoredArtwork,'album'|'fetchedAt'>)=>!!row.album&&artworkFreshness(row.fetchedAt,now,connected)!=='expired';
  const found=new Map<string,string|undefined>(),missing:string[]=[];
  for(const key of new Set(keys)){
   const storedKey=providerKey(key),entry=this.entries.get(storedKey);
   if(!entry)missing.push(storedKey);
   else if(matches(entry))found.set(key,entry.sha256);
  }
  const stored=await this.storage?.matchingKeys(missing,matches,true);
  if(this.signal.aborted)return new Map();
  for(const [key,sha256] of stored??[])found.set(key.slice('provider:'.length),sha256);
  return found;
 }

 async peekProvider(key:string):Promise<(StoredArtwork & CachedPlayerArtwork)|undefined>{
  if(this.signal.aborted)return;
  const entry=this.entries.get(providerKey(key))??await this.storage?.get(providerKey(key),key);
  if(!this.signal.aborted&&entry?.album&&artworkFreshness(entry.fetchedAt,Date.now(),online())!=='expired')return {...entry,album:entry.album};
 }

 set(key:string,artwork:CachedPlayerArtwork,now=Date.now(),sha256?:string){
  return this.remember(providerKey(key),{...artwork,sha256,fetchedAt:now,lastAccessedAt:now}).blob;
 }

 async saveProvider(key:string,album:string,image:ValidatedArtwork,aliases:readonly string[]=[],signal?:AbortSignal):Promise<Blob|null>{
  return this.saveProviderKeys(key,album,image,aliases,signal);
 }

 async saveProviderAliases(album:string,image:ValidatedArtwork,aliases:readonly string[],signal?:AbortSignal):Promise<void>{
  await this.saveProviderKeys(undefined,album,image,aliases,signal);
 }

 private async saveProviderKeys(key:string|undefined,album:string,image:ValidatedArtwork,aliases:readonly string[],signal?:AbortSignal):Promise<Blob|null>{
  const thumbnail=await artworkThumbnail(image);
  if(this.signal.aborted||signal?.aborted)return null;
  const now=Date.now(),blob=thumbnail?.blob??image.blob;
  const keys=[...(key?[key]:[]),...new Set(aliases)].filter((value,index)=>index===0||value!==key);
  if(thumbnail)await this.storage?.putProvider(keys.map(value=>({artworkKey:providerKey(value),providerKey:value,album})),thumbnail,now,signal);
  if(this.signal.aborted||signal?.aborted)return null;
  const changed=new Set<string>();
  for(const value of keys){
   this.remember(providerKey(value),{blob,album,sha256:(thumbnail??image).sha256,fetchedAt:now,lastAccessedAt:now},false,changed);
  }
  if(changed.size)for(const listener of this.listeners)listener();
  for(const value of changed)this.notifyKey(value);
  return key?this.get(key)?.blob??null:null;
 }

 async hasFreshCatalog(key:string):Promise<boolean>{
  if(this.signal.aborted)return false;
  const now=Date.now(),connected=online();
  const fresh=(row:Pick<StoredArtwork,'fetchedAt'>)=>artworkFreshness(row.fetchedAt,now,connected)==='fresh';
  const entry=this.entries.get(key);
  if(entry)return fresh(entry);
  const stored=await this.storage?.matchingKeys([key],fresh);
  return !this.signal.aborted&&!!stored?.has(key);
 }

 async loadCatalog(key:string,fetchImage:()=>Promise<ValidatedArtwork|null>,onRefresh?:(blob:Blob)=>void):Promise<Blob|null>{
  const entry=await this.read(key);
  if(this.signal.aborted)return null;
  const freshness=entry&&artworkFreshness(entry.fetchedAt,Date.now(),online());
  if(entry&&freshness==='fresh')return entry.blob;
  if(entry&&freshness==='stale'){
   if(canRefresh())void this.refreshCatalog(key,fetchImage).then(blob=>{
    if(blob&&blob!==entry.blob&&!this.signal.aborted)onRefresh?.(blob);
   }).catch(()=>{});
   return entry.blob;
  }
  if(!online())return entry?.blob??null;
  return this.refreshCatalog(key,fetchImage);
 }

 private refreshCatalog(key:string,fetchImage:()=>Promise<ValidatedArtwork|null>){
  const pending=this.flights.get(key);
  if(pending)return pending;
  if(this.flights.size>=80)return Promise.resolve(null);
  const flight=(async()=>{
   const image=await fetchImage();
   if(!image||this.signal.aborted)return null;
   const thumbnail=await artworkThumbnail(image);
   if(this.signal.aborted)return null;
   const now=Date.now(),blob=thumbnail?.blob??image.blob;
   if(thumbnail)await this.storage?.put(key,thumbnail,now);
   if(this.signal.aborted)return null;
   return this.remember(key,{blob,sha256:(thumbnail??image).sha256,fetchedAt:now,lastAccessedAt:now}).blob;
  })().catch(()=>null).finally(()=>{this.flights.delete(key);});
  this.flights.set(key,flight);
  return flight;
 }

 private async read(key:string,provider?:string):Promise<Entry|undefined>{
  if(this.signal.aborted)return undefined;
  const memory=this.entries.get(key);
  if(memory){this.access(key,memory);return memory;}
  const pending=this.reads.get(key);
  if(pending)return pending;
  if(!this.storage)return undefined;
  const hydration=this.storage.get(key,provider).then(stored=>{
   if(!stored||this.signal.aborted)return undefined;
   const entry=this.entries.get(key)??this.remember(key,stored,false);
   this.access(key,entry);
   return entry;
  }).finally(()=>{this.reads.delete(key);});
  this.reads.set(key,hydration);
  return hydration;
 }

 private access(key:string,entry:Entry){
  this.entries.delete(key);
  this.entries.set(key,entry);
  const now=Date.now();
  if(now-entry.lastAccessedAt<ARTWORK_TOUCH_INTERVAL)return;
  entry.lastAccessedAt=now;
  void this.storage?.touch(key,now);
 }

 private remember(key:string,artwork:StoredArtwork,notify=true,batch?:Set<string>){
  const entry={...artwork,stamp:Symbol()};
  if(this.signal.aborted||artwork.blob.size>maxBytes)return entry;
  const previous=this.entries.get(key);
  if(previous&&previous.album===artwork.album&&
   (previous.blob===artwork.blob||artwork.sha256&&previous.sha256===artwork.sha256)){
   previous.fetchedAt=artwork.fetchedAt;this.access(key,previous);return previous;
  }
  if(previous){
   this.bytes-=previous.blob.size;
   this.entries.delete(key);
  }
  this.entries.set(key,entry);
  this.bytes+=artwork.blob.size;
  let changed=!!entry.album;const changedKeys=batch??new Set<string>();if((notify||batch)&&entry.album&&key.startsWith('provider:'))changedKeys.add(key.slice(9));
  for(const [oldest,old] of this.entries){
   if(this.entries.size<=maxEntries&&this.bytes<=maxBytes)break;
   this.entries.delete(oldest);
   this.bytes-=old.blob.size;
   changed||=!!old.album;if(old.album&&oldest.startsWith('provider:'))changedKeys.add(oldest.slice(9));
  }
  if(changed&&notify)for(const listener of this.listeners)listener();
  if(!batch)for(const changedKey of changedKeys)this.notifyKey(changedKey);
  return entry;
 }
}
