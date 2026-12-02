export const THUMBNAIL_PIXELS=300;
export const THUMBNAIL_BYTES=256*1024;
export const ARTWORK_TOUCH_INTERVAL=60_000;
const day=86_400_000;

export function fitsThumbnail({width,height,byteLength}:{width:number;height:number;byteLength:number}){
 return [width,height,byteLength].every(n=>Number.isSafeInteger(n)&&n>0)&&
  width<=THUMBNAIL_PIXELS&&height<=THUMBNAIL_PIXELS&&byteLength<=THUMBNAIL_BYTES;
}

export function artworkFreshness(fetchedAt:number,now:number,online:boolean):'fresh'|'stale'|'expired'{
 const age=now-fetchedAt;
 if(!online||age<30*day)return 'fresh';
 return age<90*day?'stale':'expired';
}

export function artworkPriority(local:{state:string;manual?:boolean}):'local'|'hidden'|'fallback'|'remote'{
 if(local.manual)return local.state==='ready'?'local':'hidden';
 if(local.state==='unavailable')return 'hidden';
 return local.state==='ready'?'fallback':'remote';
}

export function artworkAccountBounds(accountId:string):[IDBValidKey[],IDBValidKey[]]{
 return [[accountId],[accountId,[]]];
}

export interface ArtworkLimits {
 high:{count:number;bytes:number};
 low:{count:number;bytes:number};
 providerHigh:number;
 providerLow:number;
}
export const DEFAULT_ARTWORK_LIMITS:ArtworkLimits={
 high:{count:800,bytes:30*1024*1024},low:{count:640,bytes:24*1024*1024},providerHigh:500,providerLow:400,
};
export const artworkHighWater=DEFAULT_ARTWORK_LIMITS.high;
export const artworkLowWater=DEFAULT_ARTWORK_LIMITS.low;
export const providerHighWater=DEFAULT_ARTWORK_LIMITS.providerHigh;
export const providerLowWater=DEFAULT_ARTWORK_LIMITS.providerLow;
export const MAX_ARTWORK_CACHE_ENTRIES=10_000;
export const MAX_ARTWORK_CACHE_BYTES=600*1024*1024;
export interface ArtworkUsage {count:number;bytes:number;providers:number}
export interface ArtworkUsageEntry {artworkKey:string;byteLength:number;lastAccessedAt:number;providerKey?:string}

export function artworkOverHighWater(usage:ArtworkUsage,limits:ArtworkLimits=DEFAULT_ARTWORK_LIMITS){
 return usage.count>MAX_ARTWORK_CACHE_ENTRIES||usage.bytes>MAX_ARTWORK_CACHE_BYTES||usage.count>limits.high.count||usage.bytes>limits.high.bytes||usage.providers>limits.providerHigh;
}

export function selectArtworkEvictions(entries:readonly ArtworkUsageEntry[],limits:ArtworkLimits=DEFAULT_ARTWORK_LIMITS,protectedKeys?:ReadonlySet<string>):string[]{
 const remaining=entries.reduce((total,row)=>({
  count:total.count+1,bytes:total.bytes+row.byteLength,providers:total.providers+Number(!!row.providerKey),
 }),{count:0,bytes:0,providers:0});
 if(!artworkOverHighWater(remaining,limits))return [];
 const overSafetyCeiling=()=>remaining.count>MAX_ARTWORK_CACHE_ENTRIES||remaining.bytes>MAX_ARTWORK_CACHE_BYTES;
 const artworkOver=remaining.count>limits.high.count||remaining.bytes>limits.high.bytes;
 const providerOver=remaining.providers>limits.providerHigh;
 const victims:string[]=[];
 const oldestFirst=[...entries].sort((a,b)=>a.lastAccessedAt-b.lastAccessedAt);
 const remove=(row:ArtworkUsageEntry)=>{
  victims.push(row.artworkKey);remaining.count--;remaining.bytes-=row.byteLength;
  if(row.providerKey)remaining.providers--;
 };
 for(const row of oldestFirst){
  if(protectedKeys?.has(row.artworkKey))continue;
  const trimArtwork=artworkOver&&(remaining.count>limits.low.count||remaining.bytes>limits.low.bytes);
  const trimProviders=providerOver&&remaining.providers>limits.providerLow;
  if(!trimArtwork&&!trimProviders&&!overSafetyCeiling())break;
  if(!overSafetyCeiling()&&!trimArtwork&&!row.providerKey)continue;
  remove(row);
 }
 if(overSafetyCeiling()&&protectedKeys){
  for(const row of oldestFirst){
   if(!overSafetyCeiling())break;
   if(protectedKeys.has(row.artworkKey))remove(row);
  }
 }
 return victims;
}
