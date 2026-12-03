import {ARTWORK_TOUCH_INTERVAL,DEFAULT_ARTWORK_LIMITS,MAX_ARTWORK_CACHE_BYTES,MAX_ARTWORK_CACHE_ENTRIES,artworkAccountBounds,artworkOverHighWater,fitsThumbnail,selectArtworkEvictions,type ArtworkLimits,type ArtworkUsage} from './artwork-policy';
import type {ValidatedArtwork} from './thumbnail';

export const ARTWORK_DATABASE='pulso-web-cache-v1';
const linkKind='track-artwork-link';
const artworkStores=['artwork','catalog','meta'];
interface ArtworkRow {
 version:1;accountId:string;artworkKey:string;providerKey?:string;album?:string;
 bytes:ArrayBuffer;mime:ValidatedArtwork['mime'];width:number;height:number;sha256:string;
 byteLength:number;fetchedAt:number;lastAccessedAt:number;
}
interface Stats {accountId:string;artworkCount:number;artworkBytes:number;providerCount:number;artworkLimits?:ArtworkLimits;providerMisses?:Map<string,ProviderMiss|number>}
export interface ProviderMiss {until:number;signature:string}
const maxProviderMisses=5000;
const missExpiry=(miss:ProviderMiss|number)=>typeof miss==='number'?miss:miss.until;
function pruneProviderMisses(misses:Map<string,ProviderMiss|number>,now:number){
 const kept=new Map<string,ProviderMiss|number>();
 for(const [key,miss] of misses)if(missExpiry(miss)>now)kept.set(key,miss);
 if(kept.size<=maxProviderMisses)return kept;
 return new Map([...kept].sort(([,a],[,b])=>missExpiry(b)-missExpiry(a)).slice(0,maxProviderMisses));
}
interface ArtworkLink {accountId:string;kind:typeof linkKind;cacheKey:string;artworkKey:string}
export interface StoredArtwork {blob:Blob;album?:string;sha256?:string;fetchedAt:number;lastAccessedAt:number}

let database:Promise<IDBDatabase>|undefined;
function openArtworkDatabase(){
 if(database)return database;
 database=new Promise<IDBDatabase>((resolve,reject)=>{
  const open=indexedDB.open(ARTWORK_DATABASE,1);
  let abandoned=false;
  const fail=(error:unknown)=>{clearTimeout(timer);abandoned=true;reject(error);};
  const timer=setTimeout(()=>fail(Error('Artwork cache open timed out')),1200);
  open.onblocked=()=>fail(Error('Artwork cache open blocked'));
  open.onerror=()=>fail(open.error);
  open.onupgradeneeded=()=>{
   if(abandoned){open.transaction?.abort();return;}
   const db=open.result;
   const artwork=db.createObjectStore('artwork',{keyPath:['accountId','artworkKey']});
   artwork.createIndex('by_account','accountId');
   artwork.createIndex('by_account_lru',['accountId','lastAccessedAt']);
   db.createObjectStore('catalog',{keyPath:['accountId','kind','cacheKey']}).createIndex('by_account','accountId');
   db.createObjectStore('meta',{keyPath:'accountId'});
  };
  open.onsuccess=()=>{
   clearTimeout(timer);
   const db=open.result;
   if(abandoned){db.close();return;}
   const close=()=>{db.close();database=undefined;};
   db.onversionchange=close;db.onclose=close;resolve(db);
  };
 }).catch(error=>{database=undefined;throw error;});
 return database;
}

function read<T>(request:IDBRequest<T>):Promise<T>{
 return new Promise((resolve,reject)=>{request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
}

async function transact<T>(stores:string[],mode:IDBTransactionMode,work:(tx:IDBTransaction)=>Promise<T>,signal?:AbortSignal):Promise<T>{
 const db=await openArtworkDatabase();
 signal?.throwIfAborted();
 const tx=db.transaction(stores,mode);
 const abort=()=>{try{tx.abort();}catch{/* Already settled. */}};
 const committed=new Promise<void>((resolve,reject)=>{
  let error:unknown;
  tx.addEventListener('error',event=>{if(event.target instanceof IDBRequest)error??=event.target.error;});
  tx.oncomplete=()=>resolve();tx.onabort=()=>reject(error??tx.error);
 });
 void committed.catch(()=>{});
 signal?.addEventListener('abort',abort,{once:true});
 try{const result=await work(tx);await committed;return result;}
 catch(error){abort();await committed.catch(()=>{});throw error;}
 finally{signal?.removeEventListener('abort',abort);}
}

function deleteAccount(tx:IDBTransaction,accountId:string){
 const keys=IDBKeyRange.bound(...artworkAccountBounds(accountId));
 tx.objectStore('artwork').delete(keys);
 tx.objectStore('catalog').delete(keys);
 tx.objectStore('meta').delete(accountId);
}

export async function purgeArtworkAccount(accountId:string):Promise<boolean>{
 try{await transact(artworkStores,'readwrite',async tx=>deleteAccount(tx,accountId));return true;}
 catch{return false;}
}

export async function retainArtworkAccount(accountId:string,signal:AbortSignal){
 try{
  await transact(artworkStores,'readwrite',async tx=>{
   const keys=await read(tx.objectStore('meta').getAllKeys());
   for(const key of keys)if(typeof key==='string'&&key!==accountId)deleteAccount(tx,key);
  },signal);
 }catch{/* Other accounts remain unreadable by this session even if storage is unavailable. */}
}

function validRow(row:ArtworkRow|undefined):row is ArtworkRow{
 return !!row&&row.version===1&&row.bytes instanceof ArrayBuffer&&row.bytes.byteLength===row.byteLength&&fitsThumbnail(row)&&
  ['image/png','image/jpeg','image/webp'].includes(row.mime)&&/^[a-f0-9]{64}$/.test(row.sha256)&&
  Number.isFinite(row.fetchedAt)&&Number.isFinite(row.lastAccessedAt);
}

export class PersistentArtwork {
 private limits:ArtworkLimits={high:{...DEFAULT_ARTWORK_LIMITS.high},low:{...DEFAULT_ARTWORK_LIMITS.low},providerHigh:DEFAULT_ARTWORK_LIMITS.providerHigh,providerLow:DEFAULT_ARTWORK_LIMITS.providerLow};
 private limitsWereSet=false;
 private savedLimits?:ArtworkLimits;
 private protectedKeys=new Set<string>();
 private limitsReady?:Promise<void>;
 private limitsWrite:Promise<void>=Promise.resolve();
 constructor(private accountId:string,private signal:AbortSignal){}

 private ensureLimitsReady(){return this.limitsReady??(this.limitsReady=this.restoreLimits());}

 async getLimits():Promise<ArtworkLimits>{
  await this.ensureLimitsReady();
  return this.copyLimits(this.limits);
 }

 setLimits(limits:ArtworkLimits):Promise<void>{
  this.limits=this.copyLimits(limits);
  this.limitsWereSet=true;
  const saved=this.limits;
  this.limitsWrite=this.limitsWrite.then(async()=>{
   await this.ensureLimitsReady();
   const previous=this.savedLimits;
   if(previous&&previous.high.count===saved.high.count&&previous.high.bytes===saved.high.bytes&&
    previous.low.count===saved.low.count&&previous.low.bytes===saved.low.bytes&&
    previous.providerHigh===saved.providerHigh&&previous.providerLow===saved.providerLow)return;
   await transact(artworkStores,'readwrite',async tx=>{
    const store=tx.objectStore('meta'),current=await read<Stats|undefined>(store.get(this.accountId));
    if(current)store.put({...current,artworkLimits:saved} satisfies Stats);
    else this.stats(tx,await this.accountRows(tx),undefined,saved);
   },this.signal);
   this.savedLimits=saved;
  }).catch(()=>{});
  return this.limitsWrite;
 }

 async providerMisses(keys:ReadonlySet<string>,now:number):Promise<Map<string,ProviderMiss>>{
  if(!keys.size)return new Map();
  try{
   const current=await transact(['meta'],'readonly',async tx=>read<Stats|undefined>(tx.objectStore('meta').get(this.accountId)),this.signal);
   const misses=current?.providerMisses??new Map();
   let kept=pruneProviderMisses(misses,now);
   if(kept.size!==misses.size)kept=await transact(['meta'],'readwrite',async tx=>{
    const store=tx.objectStore('meta'),latest=await read<Stats|undefined>(store.get(this.accountId));
    const saved=latest?.providerMisses??new Map(),next=pruneProviderMisses(saved,now);
    if(latest&&next.size!==saved.size)store.put({...latest,providerMisses:next});
    return next;
   },this.signal);
   const matching=new Map<string,ProviderMiss>();
   for(const [key,miss] of kept)if(keys.has(key)&&typeof miss!=='number')matching.set(key,miss);
   return matching;
  }catch{return new Map();}
 }

 async saveProviderMiss(key:string,miss:ProviderMiss,now:number){
  try{
   await transact(['meta'],'readwrite',async tx=>{
    const store=tx.objectStore('meta');
    const current=await read<Stats|undefined>(store.get(this.accountId))??{accountId:this.accountId,artworkCount:0,artworkBytes:0,providerCount:0};
    const misses=current.providerMisses??new Map<string,ProviderMiss|number>();
    const previous=misses.get(key);
    if(typeof previous==='object'&&previous.signature===miss.signature&&previous.until>=miss.until)return;
    misses.set(key,miss);
    store.put({...current,providerMisses:pruneProviderMisses(misses,now)});
   },this.signal);
  }catch{/* This pass can still remember the miss in memory. */}
 }

 setProtectedKeys(keys:ReadonlySet<string>){
  if(keys.size===this.protectedKeys.size&&[...keys].every(key=>this.protectedKeys.has(key)))return;
  this.protectedKeys=new Set(keys);
 }

 private copyLimits(limits:ArtworkLimits):ArtworkLimits{
  return {high:{...limits.high},low:{...limits.low},providerHigh:limits.providerHigh,providerLow:limits.providerLow};
 }

 private async restoreLimits(){
  try{
   const current=await transact(['meta'],'readonly',async tx=>read<Stats|undefined>(tx.objectStore('meta').get(this.accountId)),this.signal);
   const value=current?.artworkLimits;
   this.savedLimits=validArtworkLimits(value)?value:DEFAULT_ARTWORK_LIMITS;
   if(!this.limitsWereSet)this.limits=this.copyLimits(this.savedLimits);
  }catch{/* Missing or unavailable T26 metadata keeps the conservative defaults. */}
 }

 async get(artworkKey:string,providerKey?:string):Promise<StoredArtwork|null>{
  try{
   const row=await transact(providerKey?['artwork','catalog']:['artwork'],'readonly',async tx=>{
    if(providerKey){
     const link=await read<ArtworkLink|undefined>(tx.objectStore('catalog').get([this.accountId,linkKind,providerKey]));
     if(link?.artworkKey!==artworkKey)return undefined;
    }
    return await read<ArtworkRow|undefined>(tx.objectStore('artwork').get([this.accountId,artworkKey]));
   },this.signal);
   if(!validRow(row)||this.signal.aborted)return null;
   return {blob:new Blob([row.bytes],{type:row.mime}),album:row.album,sha256:row.sha256,fetchedAt:row.fetchedAt,lastAccessedAt:row.lastAccessedAt};
  }catch{return null;}
 }

 async getMany(artworkKeys:readonly string[]):Promise<Map<string,StoredArtwork>>{
  const keys=[...new Set(artworkKeys)].slice(0,64);
  if(!keys.length)return new Map();
  try{
   const rows=await transact(['artwork'],'readonly',async tx=>{
    const store=tx.objectStore('artwork');
    return Promise.all(keys.map(key=>read<ArtworkRow|undefined>(store.get([this.accountId,key]))));
   },this.signal);
   if(this.signal.aborted)return new Map();
   const result=new Map<string,StoredArtwork>();
   rows.forEach((row,i)=>{if(validRow(row))result.set(keys[i],{blob:new Blob([row.bytes],{type:row.mime}),album:row.album,sha256:row.sha256,fetchedAt:row.fetchedAt,lastAccessedAt:row.lastAccessedAt});});
   return result;
  }catch{return new Map();}
 }

 async matchingKeys(keys:readonly string[],matches:(row:Pick<ArtworkRow,'album'|'fetchedAt'>)=>boolean,provider=false):Promise<Map<string,string>>{
  if(!keys.length)return new Map();
  try{
   return await transact(provider?['artwork','catalog']:['artwork'],'readonly',async tx=>{
    const artwork=tx.objectStore('artwork'),catalog=provider?tx.objectStore('catalog'):undefined;
    const found=await Promise.all(keys.map(async key=>{
     if(catalog){
      const link=await read<ArtworkLink|undefined>(catalog.get([this.accountId,linkKind,key.slice('provider:'.length)]));
      if(link?.artworkKey!==key)return undefined;
     }
     const row=await read<ArtworkRow|undefined>(artwork.get([this.accountId,key]));
     return validRow(row)&&matches(row)?[key,row.sha256] as const:undefined;
    }));
    return new Map(found.filter(entry=>entry!==undefined));
   },this.signal);
  }catch{return new Map();}
 }

 async touch(artworkKey:string,now:number){
  try{
   await transact(['artwork'],'readwrite',async tx=>{
    const store=tx.objectStore('artwork');
    const row=await read<ArtworkRow|undefined>(store.get([this.accountId,artworkKey]));
    if(row&&now-row.lastAccessedAt>=ARTWORK_TOUCH_INTERVAL)store.put({...row,lastAccessedAt:now});
   },this.signal);
  }catch{/* A failed touch only affects LRU order. */}
 }

 async put(artworkKey:string,image:ValidatedArtwork,now:number){
  await this.putImages([{artworkKey}],image,now,this.signal);
 }

 async putProvider(entries:readonly {artworkKey:string;providerKey:string;album:string}[],image:ValidatedArtwork,now:number,signal=this.signal){
  await this.putImages(entries,image,now,signal);
 }

 private async putImages(entries:readonly Pick<ArtworkRow,'artworkKey'|'providerKey'|'album'>[],image:ValidatedArtwork,now:number,signal:AbortSignal|undefined){
  if(!entries.length)return;
  await this.ensureLimitsReady();
  await this.limitsWrite;
  try{
   signal?.throwIfAborted();
   const {blob,mime,width,height,sha256}=image;
   const bytes=await blob.arrayBuffer();
   if(!fitsThumbnail({width,height,byteLength:bytes.byteLength}))return;
   const rows=entries.map(entry=>({version:1 as const,accountId:this.accountId,bytes,mime,width,height,sha256,
    byteLength:bytes.byteLength,fetchedAt:now,lastAccessedAt:now,...entry}));
   const write=()=>transact(artworkStores,'readwrite',async tx=>{
    for(const row of rows)await this.write(tx,row);
   },signal);
   try{await write();}
   catch(error){
    if(!(error instanceof DOMException)||error.name!=='QuotaExceededError')return;
    await transact(artworkStores,'readwrite',async tx=>{
     const old=await this.accountRows(tx);
     const victims=new Set(old.filter(row=>!this.protectedKeys.has(row.artworkKey)).slice(0,Math.ceil(old.length/2)).map(row=>row.artworkKey));
     if(!victims.size)return;
     this.remove(tx,old.filter(row=>victims.has(row.artworkKey)));
     const stats=await read<Stats|undefined>(tx.objectStore('meta').get(this.accountId));
     this.stats(tx,old.filter(row=>!victims.has(row.artworkKey)),stats);
    },signal);
    await write();
   }
  }catch{/* Keep validated artwork in memory if IndexedDB is unavailable or full. */}
 }

 private accountRows(tx:IDBTransaction):Promise<ArtworkRow[]>{
  return read(tx.objectStore('artwork').index('by_account_lru').getAll(IDBKeyRange.bound(...artworkAccountBounds(this.accountId))));
 }

 private remove(tx:IDBTransaction,rows:ArtworkRow[]){
  for(const row of rows){
   tx.objectStore('artwork').delete([this.accountId,row.artworkKey]);
   if(row.providerKey)tx.objectStore('catalog').delete([this.accountId,linkKind,row.providerKey]);
  }
 }

 private stats(tx:IDBTransaction,rows:ArtworkRow[],current?:Stats,limits?:ArtworkLimits){
  const usage=rows.reduce<ArtworkUsage>((sum,row)=>{
   sum.count++;sum.bytes+=row.byteLength;if(row.providerKey)sum.providers++;return sum;
  },{count:0,bytes:0,providers:0});
  this.recordUsage(tx,usage,current,limits);
 }

 private recordUsage(tx:IDBTransaction,usage:ArtworkUsage,current?:Stats,limits?:ArtworkLimits){
  const artworkLimits=limits??(validArtworkLimits(current?.artworkLimits)?current.artworkLimits:undefined);
  tx.objectStore('meta').put({accountId:this.accountId,artworkCount:usage.count,artworkBytes:usage.bytes,providerCount:usage.providers,
   ...(artworkLimits?{artworkLimits:this.copyLimits(artworkLimits)}:{}),
   ...(current?.providerMisses?{providerMisses:current.providerMisses}:{})} satisfies Stats);
 }

 private async write(tx:IDBTransaction,row:ArtworkRow){
  const store=tx.objectStore('artwork');
  const [old,stats]=await Promise.all([
   read<ArtworkRow|undefined>(store.get([this.accountId,row.artworkKey])),
   read<Stats|undefined>(tx.objectStore('meta').get(this.accountId)),
  ]);
  if(old&&old.fetchedAt>row.fetchedAt)return;
  store.put(row);
  if(row.providerKey){
   tx.objectStore('catalog').put({accountId:this.accountId,kind:linkKind,cacheKey:row.providerKey,artworkKey:row.artworkKey} satisfies ArtworkLink);
  }
  const limits=!this.limitsWereSet&&validArtworkLimits(stats?.artworkLimits)?stats.artworkLimits:this.limits;
  if(stats){
   const usage:ArtworkUsage={count:stats.artworkCount+(old?0:1),bytes:stats.artworkBytes-(old?.byteLength??0)+row.byteLength,
    providers:(stats.providerCount??0)+Number(!!row.providerKey)-Number(!!old?.providerKey)};
   if(!artworkOverHighWater(usage,limits)){this.recordUsage(tx,usage,stats);return;}
  }
  const entries=await this.accountRows(tx);
  const victims=new Set(selectArtworkEvictions(entries,limits,this.protectedKeys));
  this.remove(tx,entries.filter(entry=>victims.has(entry.artworkKey)));
  this.stats(tx,entries.filter(entry=>!victims.has(entry.artworkKey)),stats);
 }
}

function validArtworkLimits(value:unknown):value is ArtworkLimits{
 if(!value||typeof value!=='object')return false;
 const limits=value as Partial<ArtworkLimits>,high=limits.high,low=limits.low;
 return !!high&&!!low&&[high.count,high.bytes,low.count,low.bytes,limits.providerHigh,limits.providerLow].every(Number.isSafeInteger)&&
  high.count>0&&high.count<=MAX_ARTWORK_CACHE_ENTRIES&&high.bytes>0&&high.bytes<=MAX_ARTWORK_CACHE_BYTES&&
  low.count>0&&low.count<=high.count&&low.bytes>0&&low.bytes<=high.bytes&&
  Number(limits.providerHigh)>0&&Number(limits.providerHigh)<=MAX_ARTWORK_CACHE_ENTRIES&&
  Number(limits.providerLow)>0&&Number(limits.providerLow)<=Number(limits.providerHigh);
}
