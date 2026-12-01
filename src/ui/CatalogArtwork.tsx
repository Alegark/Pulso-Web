import React from 'react';
import {catalogArtwork} from '../library/catalog-artwork';
import {readArtwork} from '../library/artwork';
import {artworkPriority} from '../cache/artwork-policy';
import type {PlayerArtworkCache} from '../library/player-artwork-cache';

export const TrackCatalogArtwork=React.createContext<ReadonlyMap<string,string>>(new Map());
export const TrackArtworkIdentity=React.createContext<{keys:ReadonlyMap<string,string>;revision?:number}>({keys:new Map()});
export const PlayerArtworkCacheContext=React.createContext<PlayerArtworkCache|null>(null);
const noSubscription=()=>()=>{};
const emptySnapshot=()=>undefined;

export function CatalogArtwork({url,trackId,className,fallback='♪',enabled=true,preferUrl=false,sharedArtworkKey,refreshToken,fallbackTrackIds,allowFallbackOnUnavailable=false}:{
 url?:string|null;trackId?:string;className:string;fallback?:string|null;enabled?:boolean;preferUrl?:boolean;sharedArtworkKey?:string;refreshToken?:number;fallbackTrackIds?:readonly string[];allowFallbackOnUnavailable?:boolean;
}){
 const trackArtwork=React.useContext(TrackCatalogArtwork),storedUrl=trackId?trackArtwork.get(trackId):undefined;
 const {keys,revision}=React.useContext(TrackArtworkIdentity);
 const identity=sharedArtworkKey??(trackId?keys.get(trackId):undefined);
 const imageUrl=preferUrl?url??storedUrl:storedUrl??url;
 const cache=React.useContext(PlayerArtworkCacheContext);
 const observeProvider=enabled&&identity;
 const subscribe=React.useCallback((listener:()=>void)=>observeProvider&&cache?cache.subscribeKey(observeProvider,listener):noSubscription(),[cache,observeProvider]);
 const shared=React.useSyncExternalStore(subscribe,
  ()=>observeProvider?cache?.get(observeProvider):undefined,emptySnapshot);
 // Keep the dependency stable when an LRU eviction removes the snapshot.
 const lastShared=React.useRef<{cache:typeof cache;identity:typeof identity;blob?:Blob}>(undefined);
 if(lastShared.current?.cache!==cache||lastShared.current?.identity!==identity||shared?.blob){
  lastShared.current={cache,identity,blob:shared?.blob};
 }
 const sharedBlob=lastShared.current.blob;
 const objectUrls=React.useRef(new Set<string>());
 const revokeAll=React.useCallback(()=>{for(const url of objectUrls.current)URL.revokeObjectURL(url);objectUrls.current.clear();},[]);
 React.useEffect(()=>{
  cache?.signal.addEventListener('abort',revokeAll,{once:true});
  return()=>{cache?.signal.removeEventListener('abort',revokeAll);revokeAll();};
 },[cache,revokeAll]);
 const [view,setView]=React.useState<{key:string;anchor:string|null;url:string;cache:PlayerArtworkCache|null}|null>(null);
 const anchor=identity??imageUrl??trackId??null;
 const key=JSON.stringify([imageUrl,trackId,enabled,identity,refreshToken??revision,fallbackTrackIds?.join(',')??'']);
 React.useEffect(()=>{
  let alive=true,published=false;
  const active=()=>alive&&!cache?.signal.aborted;
  const publish=(blob:Blob)=>{
   if(!active())return;
   published=true;const objectUrl=URL.createObjectURL(blob);objectUrls.current.add(objectUrl);setView({key,anchor,url:objectUrl,cache});
  };
  const localWins=async()=>{
   if(trackId){
    const local=await readArtwork(trackId,!!(imageUrl||identity));
    if(!active())return true;
    if(local.state==='ready'){if(local.manual){publish(local.blob);return true;}if(!published)publish(local.blob);}
    if(artworkPriority(local)==='hidden'&&!(allowFallbackOnUnavailable&&!('manual' in local&&local.manual)&&local.state==='unavailable')){revokeAll();setView(null);return true;}
   }
   for(const candidateId of [...new Set(fallbackTrackIds??[])].filter(id=>id!==trackId).slice(0,6)){
    const candidate=await readArtwork(candidateId,true);
    if(!active())return true;
    if(candidate.state==='ready'){if(candidate.manual){publish(candidate.blob);return true;}if(!published)publish(candidate.blob);}
   }
   return false;
  };
  const publishRemote=async(blob:Blob)=>{
   if(active()&&!await localWins())publish(blob);
  };
  if(!enabled||cache?.signal.aborted){revokeAll();setView(null);return;}
  void (async()=>{try{
   if(await localWins()||!active())return;
   if(imageUrl){
    const blob=await catalogArtwork(imageUrl,cache??undefined,blob=>{
     void publishRemote(blob).catch(()=>{});
    });
    if(blob){await publishRemote(blob);return;}
   }
   if(identity&&cache&&active()){
    const provider=await cache.readProvider(identity);
    if(provider)await publishRemote(provider.blob);
   }
  }catch{/* Artwork is optional. */}finally{if(active()&&!published){revokeAll();setView(null);}}})();
  return()=>{alive=false;};
 },[key,sharedBlob,cache,revokeAll,allowFallbackOnUnavailable]);
 const shown=enabled&&!cache?.signal.aborted&&(view?.key===key||(allowFallbackOnUnavailable&&anchor!==null&&view?.anchor===anchor))&&view?.cache===cache?view:null;
 const shownUrl=React.useRef<string|null>(null);shownUrl.current=shown?.url??null;
 if(!shown&&fallback===null)return null;
 return <span className={className} aria-hidden="true">{shown?<img src={shown.url} alt="" onLoad={event=>{
  const image=event.currentTarget,url=shown.url;
  const release=()=>{if(shownUrl.current!==url)return;for(const old of objectUrls.current)if(old!==url){URL.revokeObjectURL(old);objectUrls.current.delete(old);}};
  if(typeof image.decode==='function')void image.decode().then(release,release);else release();
 }} onError={()=>setView(null)}/>:fallback}</span>;
}
