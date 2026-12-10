import {validateArtwork} from '../imports/artwork';
import {artworkPriority} from '../cache/artwork-policy';
import {catalogArtwork} from './catalog-artwork';
import type {ProviderMiss} from '../cache/persistent-artwork';
import type {ValidatedArtwork} from '../cache/thumbnail';
import {isCompilationAlbumName,type PlayerArtworkProvider,type ProviderOutcome} from './player-artwork-provider';
import {PlayerArtworkCache} from './player-artwork-cache';
import {readArtworkStates} from './artwork';
import type {PrefetchJob} from './artwork-prefetch-jobs';
import {RateLimited} from '../http/rate-limit.mjs';
import {MAX_ARTWORK_CACHE_BYTES,MAX_ARTWORK_CACHE_ENTRIES,DEFAULT_ARTWORK_LIMITS,type ArtworkLimits} from '../cache/artwork-policy';

type LocalArtwork={state:string;manual?:boolean};
type Done='hit'|'miss'|'cached'|'skipped'|'exhausted';
interface PrefetchDependencies {
 cache:PlayerArtworkCache;
 provider:Pick<PlayerArtworkProvider,'loadDetailed'>;
 readLocal?:(trackId:string)=>Promise<LocalArtwork>;
 readLocalBatch?:(trackIds:readonly string[])=>Promise<Map<string,LocalArtwork>>;
 fetchCatalog?:(url:string,cache?:PlayerArtworkCache)=>Promise<Blob|null>;
 spotifyRelease?:(id:string,signal:AbortSignal)=>Promise<{title?:string;artworkUrl?:string}|null>;
 sleep?:(ms:number)=>Promise<void>;
 online?:()=>boolean;
 visible?:()=>boolean;
 idle?:()=>boolean;
 now?:()=>number;
}
const missTtl=7*24*60*60*1000;
const retries=[30_000,120_000,600_000];
// T56 · Spotify metadata gap and 429 pause. Writes only to the T26 artwork cache.
// The Worker allows 120 requests/min per IP and the playlist import shares that budget: stay well under it.
export const SPOTIFY_GAP_MS=1000,SPOTIFY_PAUSE_MS=60_000,SPOTIFY_FAILURES_BEFORE_PAUSE=3,SPOTIFY_BACKOFF_MIN_MS=60_000,SPOTIFY_BACKOFF_MAX_MS=600_000;
// A Spotify row also carries its track id: negative results saved by v89 (iTunes only) share the plain `v3:` signature.
export const jobSignature=(job:PrefetchJob):string|undefined=>job.query?'v3:'+JSON.stringify(job.query)+(job.spotifyTrackId?'|s:'+job.spotifyTrackId:''):job.spotifyTrackId?'v3s:'+job.spotifyTrackId:undefined;

export function artworkLimitsForJobs(jobs:readonly PrefetchJob[]):ArtworkLimits{
 const needed=new Set(jobs.flatMap(job=>[job.key,...job.aliasKeys])).size;
 const highCount=Math.min(MAX_ARTWORK_CACHE_ENTRIES,Math.max(DEFAULT_ARTWORK_LIMITS.high.count,Math.ceil(needed*1.25)+50));
 const highBytes=Math.min(MAX_ARTWORK_CACHE_BYTES,Math.max(DEFAULT_ARTWORK_LIMITS.high.bytes,highCount*96*1024));
 const lowCount=Math.floor(highCount*0.8),lowBytes=Math.floor(highBytes*0.8);
 return {high:{count:highCount,bytes:highBytes},low:{count:lowCount,bytes:lowBytes},providerHigh:highCount,providerLow:Math.floor(highCount*0.8)};
}

export class ArtworkPrefetcher {
 readonly cache:PlayerArtworkCache;
 private readonly provider:PrefetchDependencies['provider'];
 private readonly readLocalBatch:NonNullable<PrefetchDependencies['readLocalBatch']>;
 private readonly readLocal?:PrefetchDependencies['readLocal'];
 private readonly fetchCatalog:NonNullable<PrefetchDependencies['fetchCatalog']>;
 private readonly spotifyRelease?:PrefetchDependencies['spotifyRelease'];
 private readonly sleep:NonNullable<PrefetchDependencies['sleep']>;
 private spotifyTried=new Set<string>();
 private lastSpotifyAt=0;
 private spotifyFailures=0;
 private spotifyPausedUntil=0;
 private readonly online:()=>boolean;
 private readonly visible:()=>boolean;
 private readonly idle:()=>boolean;
 private readonly now:()=>number;
 private jobs:PrefetchJob[]=[];
 private jobSignatures=new Map<string,string>();
 private done=new Map<string,Done>();
 private attempts=new Map<string,number>();
 private lookupAttempts=new Map<string,number>();
 private priorityCards=new Set<string>();
 private priorityTracks=new Set<string>();
 private priorityJobs:PrefetchJob[]=[];
 private retryAt=new Map<string,number>();
 private misses=new Map<string,ProviderMiss>();
 private spotifyImageFails=new Map<string,number>();
 private compilationChecks=new Map<string,ProviderMiss>();
 private querySignatures=new Map<string,string>();
 private jobTokens=new Map<string,AbortController>();
 private catalogUrls=new Map<string,string>();
 private missesReady:Promise<void>=Promise.resolve();
 private pausedUntil=0;
 private written=0;
 private fuzzy=0;
 private disposed=false;
 private active=false;
 private timer:ReturnType<typeof setTimeout>|undefined;
 private flight:Promise<void>|null=null;
 private missUntil(key:string):number|undefined{
  const miss=this.misses.get(key);
  return miss&&miss.signature===this.querySignatures.get(key)?miss.until:undefined;
 }
 private readonly onResume=()=>{void this.resume();};
 private readonly onAbort=()=>this.dispose();

 constructor(deps:PrefetchDependencies){
  this.cache=deps.cache;this.provider=deps.provider;this.readLocal=deps.readLocal;this.readLocalBatch=deps.readLocalBatch??readArtworkStates;
  this.spotifyRelease=deps.spotifyRelease;this.sleep=deps.sleep??(ms=>new Promise<void>(resolve=>setTimeout(resolve,ms)));
  this.fetchCatalog=deps.fetchCatalog??catalogArtwork;this.online=deps.online??(()=>globalThis.navigator?.onLine!==false);
  this.visible=deps.visible??(()=>globalThis.document?.visibilityState!=='hidden');this.idle=deps.idle??(()=>true);
  this.now=deps.now??Date.now;
  globalThis.addEventListener?.('online',this.onResume);
  globalThis.document?.addEventListener?.('visibilitychange',this.onResume);
  this.cache.signal.addEventListener('abort',this.onAbort,{once:true});
  if(this.cache.signal.aborted)this.dispose();
 }

 get stats(){
  return {written:this.written,fuzzy:this.fuzzy,pausedUntil:this.pausedUntil,running:this.active,
   outcomes:Object.fromEntries(this.done),attempts:Object.fromEntries(this.attempts),lookupAttempts:Object.fromEntries(this.lookupAttempts),retryAt:Object.fromEntries(this.retryAt)};
 }

 schedule(jobs:readonly PrefetchJob[]){
  if(this.disposed)return;
  const byKey=new Map<string,PrefetchJob>();for(const job of jobs)if(!byKey.has(job.key))byKey.set(job.key,job);
  const nextJobs=[...byKey.values()],nextSignatures=new Map(nextJobs.map(job=>[job.key,JSON.stringify(job)]));
  if(this.jobs.length===nextJobs.length&&this.jobs.every((job,index)=>job.key===nextJobs[index]?.key&&this.jobSignatures.get(job.key)===nextSignatures.get(job.key)))return;
  const queries=new Map(nextJobs.filter(job=>jobSignature(job)&&!job.catalogUrl).map(job=>[job.key,jobSignature(job)!]));
  const catalogUrls=new Map(nextJobs.flatMap(job=>job.catalogUrl?[[job.key,job.catalogUrl] as const]:[]));
  const jobTokens=new Map(nextJobs.map(job=>[job.key,
   this.jobSignatures.get(job.key)===nextSignatures.get(job.key)?this.jobTokens.get(job.key)!:new AbortController()]));
  for(const key of this.jobSignatures.keys()){
   if(nextSignatures.has(key)&&queries.get(key)===this.querySignatures.get(key)&&catalogUrls.get(key)===this.catalogUrls.get(key))continue;
   this.done.delete(key);this.attempts.delete(key);this.lookupAttempts.delete(key);this.retryAt.delete(key);this.spotifyTried.delete(key);
  }
  for(const [key,miss] of this.misses)if(miss.signature!==queries.get(key))this.misses.delete(key);
  this.jobs=nextJobs;this.jobSignatures=nextSignatures;this.querySignatures=queries;
  for(const [key,previous] of this.jobTokens)if(jobTokens.get(key)!==previous)previous.abort();
  this.jobTokens=jobTokens;this.catalogUrls=catalogUrls;
  if(queries.size)this.missesReady=this.missesReady.then(async()=>{
   if(this.jobSignatures!==nextSignatures||!this.current())return;
   const now=this.now(),saved=await this.cache.providerMisses(new Set([...queries.keys(),...[...queries.keys()].map(key=>`compilation:${key}`)]),now);
   if(this.jobSignatures!==nextSignatures||!this.current())return;
   for(const [key,miss] of saved){
    if(key.startsWith('compilation:')){const actual=key.slice('compilation:'.length);if(miss.signature===queries.get(actual))this.compilationChecks.set(actual,miss);continue;}
    if(miss.signature!==queries.get(key))continue;
    const local=this.misses.get(key);
    if(local?.signature!==miss.signature||local.until<miss.until)this.misses.set(key,miss);
   }
  }).catch(()=>{});
  this.updatePriorityJobs();
  this.cache.setProtectedKeys(
   this.jobs.flatMap(job=>[job.key,...job.aliasKeys]),
   this.jobs.flatMap(job=>job.catalogUrl?[job.catalogUrl]:[]),
  );
  if(!this.jobs.length)return;
  void Promise.resolve(this.cache.setLimits(artworkLimitsForJobs(this.jobs))).catch(()=>{});
  void this.resume();
 }

 setPriority(cardKeys:readonly string[],trackIds:readonly string[]){
  this.priorityCards=new Set(cardKeys);
  this.priorityTracks=new Set(trackIds);
  this.updatePriorityJobs();
 }

 private updatePriorityJobs(){
  const tracks=[...this.priorityTracks],cards=[...this.priorityCards];
  const rank=(job:PrefetchJob)=>{const positions=job.trackIds.map(id=>tracks.indexOf(id)).filter(n=>n>=0);const card=cards.indexOf(job.key);return positions.length?Math.min(...positions):card>=0?tracks.length+card:Infinity;};
  this.priorityJobs=this.jobs.filter(job=>job.tier==='visible'||this.priorityCards.has(job.key)||
   job.trackIds.some(id=>this.priorityTracks.has(id))).sort((a,b)=>{const ra=rank(a),rb=rank(b);return ra===rb?0:ra-rb;});
 }

 resume():Promise<void>{
  if(this.disposed)return Promise.resolve();
  if(this.timer!==undefined){clearTimeout(this.timer);this.timer=undefined;}
  if(this.flight)return this.flight;
  this.flight=this.run().finally(()=>{this.flight=null;});
  return this.flight;
 }

 dispose(){
  if(this.disposed)return;
  this.disposed=true;
  for(const token of this.jobTokens.values())token.abort();
  if(this.timer!==undefined)clearTimeout(this.timer);
  this.timer=undefined;
  globalThis.removeEventListener?.('online',this.onResume);
  globalThis.document?.removeEventListener?.('visibilitychange',this.onResume);
  this.cache.signal.removeEventListener('abort',this.onAbort);
 }

 private current(){return !this.disposed&&!this.cache.signal.aborted;}
 private scheduleWake(at:number){
  if(!this.current())return;
  if(this.timer!==undefined)clearTimeout(this.timer);
  const delay=Math.max(0,at-this.now());
  this.timer=setTimeout(()=>{this.timer=undefined;void this.resume();},delay);
 }
 private transient(job:PrefetchJob,retryAfterMs?:number){
  if(!this.current())return;
  const attempt=this.attempts.get(job.key)??1;
  if(retryAfterMs!==undefined)this.pausedUntil=Math.max(this.pausedUntil,this.now()+Math.max(60_000,retryAfterMs));
  if(attempt>=retries.length+1){this.done.set(job.key,'exhausted');this.retryAt.delete(job.key);return;}
  this.retryAt.set(job.key,this.now()+retries[attempt-1]);
 }
 private async run(){
  if(this.active||!this.current())return;
  this.active=true;
  try{
   jobs: while(this.current()){
    if(!this.online()||!this.visible()){return;}
    if(this.now()<this.pausedUntil){this.scheduleWake(this.pausedUntil);return;}
    let isIdle=false;try{isIdle=this.idle();}catch{/* A failed idle probe pauses this pass. */}
    if(!isIdle){this.scheduleWake(this.now()+5000);return;}
    const missesReady=this.missesReady;
    await missesReady;
    if(missesReady!==this.missesReady)continue;
    if(!this.current()||!this.online()||!this.visible())return;
    const now=this.now();
    const pending=(item:PrefetchJob)=>{
     const state=this.done.get(item.key),until=this.missUntil(item.key);
     return (!state||state==='miss'&&until!==undefined&&until<=now)&&(this.retryAt.get(item.key)??0)<=now;
    };
    const job=this.priorityJobs.find(pending)??this.jobs.find(pending);
    if(!job){
     const next=this.jobs.filter(item=>!this.done.has(item.key)).map(item=>Math.max(this.retryAt.get(item.key)??0,this.pausedUntil)).filter(value=>value>this.now()).sort((a,b)=>a-b)[0];
     let wake=next??Infinity;
     for(const {until} of this.misses.values())if(until>now)wake=Math.min(wake,until);
     if(Number.isFinite(wake))this.scheduleWake(wake);
     return;
    }
    const token=this.jobTokens.get(job.key);
    if(!token)continue;
    const sameJob=()=>!token.signal.aborted;
    const live=()=>this.current()&&sameJob();
    const missUntil=this.missUntil(job.key);
    if(missUntil!==undefined&&missUntil<=now){this.misses.delete(job.key);this.done.delete(job.key);this.attempts.delete(job.key);}
    let missingAliases:string[]=[],refreshCompilation=false;
    try{
     if(job.catalogUrl){
      if(await this.cache.hasFreshCatalog(job.catalogUrl)){
       if(!this.current())return;
       if(!sameJob())continue;
       this.done.set(job.key,'cached');this.retryAt.delete(job.key);continue;
      }
     }else{
      const keys=await this.cache.matchingProviderKeys([job.key,...job.aliasKeys]);
      if(!this.current())return;
      if(!sameJob())continue;
      if(keys.has(job.key)){
       const sharedSha=keys.get(job.key);
       missingAliases=job.aliasKeys.filter(alias=>!keys.has(alias)||
        (alias.startsWith('[')&&!!sharedSha&&keys.get(alias)!==sharedSha));
       const existing=await this.cache.peekProvider(job.key);
       if(!this.current())return;
       if(!sameJob())continue;
       if(existing&&!(job.spotifyTrackId&&this.spotifyRelease)&&job.query?.album===null&&job.query.editionId===undefined&&this.compilationChecks.get(job.key)?.signature!==this.querySignatures.get(job.key)){refreshCompilation=true;}
       else if(!missingAliases.length){this.done.set(job.key,'cached');this.retryAt.delete(job.key);continue;}
      }
     }
    }catch{/* The provider may still recover a transient cache read. */}
    if(!this.current())return;
    if(!sameJob())continue;
    let covered=job.trackIds.length>0;
    try{
     const rows=this.readLocal?null:await this.readLocalBatch(job.trackIds);
     for(const id of job.trackIds){
      const row=this.readLocal?await this.readLocal(id):rows?.get(id)??{state:'unavailable'};
      if(!this.current())return;
      if(!sameJob())continue jobs;
      if(artworkPriority(row)!=='local'&&artworkPriority(row)!=='hidden'){covered=false;break;}
     }
    }catch{covered=false;}
    if(!this.current())return;
    if(!sameJob())continue;
    if(covered){
     this.done.set(job.key,'skipped');this.retryAt.delete(job.key);continue;
    }
    if(job.catalogUrl){
     this.attempts.set(job.key,(this.attempts.get(job.key)??0)+1);
     let blob:Blob|null=null;try{blob=await this.fetchCatalog(job.catalogUrl,this.cache);}catch{/* A catalog miss is transient for this pass. */}
     if(!this.current())return;
     if(!sameJob())continue;
     if(blob){this.done.set(job.key,'hit');this.retryAt.delete(job.key);continue;}
     this.transient(job);continue;
    }
    if(missingAliases.length&&!refreshCompilation){
     try{
      const existing=await this.cache.peekProvider(job.key);
      if(!this.current())return;
      if(!sameJob())continue;
      if(existing){
       const validated:ValidatedArtwork=await validateArtwork(existing.blob);
       if(!this.current())return;
       if(!sameJob())continue;
       await this.cache.saveProviderAliases(existing.album,validated,missingAliases,token.signal);
       if(!this.current())return;
       if(!sameJob())continue;
       this.written+=missingAliases.length;
       this.done.set(job.key,'cached');this.retryAt.delete(job.key);continue;
      }
     }catch{/* Invalid cache data does not block a fresh provider result. */}
    }
    if(!live())continue;
    const signature=jobSignature(job);
    if(!this.jobSignatures.has(job.key)||signature!==this.querySignatures.get(job.key))continue;
    if(job.spotifyTrackId&&this.spotifyRelease&&!this.spotifyTried.has(job.key)&&(this.missUntil(job.key)??0)<=this.now()){
     if(this.now()<this.spotifyPausedUntil){
      // Spotify alone is paused: a row with a query goes to iTunes meanwhile, any other waits for the pause to end.
      if(!job.query){this.retryAt.set(job.key,this.spotifyPausedUntil);continue;}
     }else{
     const wait=this.lastSpotifyAt+SPOTIFY_GAP_MS-this.now();
     if(wait>0){await this.sleep(wait);if(!this.current())return;if(!sameJob())continue;}
     this.lastSpotifyAt=this.now();
     let release:{title?:string;artworkUrl?:string}|null=null,limited:RateLimited|null=null,unknown=false;
     try{release=await this.spotifyRelease!(job.spotifyTrackId,token.signal);}
     catch(error){if(error instanceof RateLimited)limited=error;else unknown=true;}
     if(!this.current())return;
     if(!sameJob())continue;
     if(limited){this.pausedUntil=Math.max(this.pausedUntil,this.now()+Math.max(SPOTIFY_PAUSE_MS,limited.retryAfterMs));continue;}
     // A network failure or 5xx says nothing about the release: retry later, never write the negative cache.
     if(unknown){
      this.spotifyFailures++;
      if(this.spotifyFailures>=SPOTIFY_FAILURES_BEFORE_PAUSE){
       const backoff=Math.min(SPOTIFY_BACKOFF_MAX_MS,SPOTIFY_BACKOFF_MIN_MS*2**(this.spotifyFailures-SPOTIFY_FAILURES_BEFORE_PAUSE));
       this.spotifyPausedUntil=this.now()+backoff;
      }
      this.attempts.set(job.key,(this.attempts.get(job.key)??0)+1);this.transient(job);continue;
     }
     this.spotifyFailures=0;
     if(release?.artworkUrl){
      // Download without a catalog copy (transient default cache): the cover is stored once, under the row key.
      let blob:Blob|null=null;try{blob=await this.fetchCatalog(release.artworkUrl);}catch{/* Treated like a null image below. */}
      if(!this.current())return;
      if(!sameJob())continue;
      // A network failure, timeout or the download cap says nothing about the release: retry, never record a miss.
      if(!blob){
       const fails=(this.spotifyImageFails.get(job.key)??0)+1;this.spotifyImageFails.set(job.key,fails);
       // Two image failures on one row: stop hammering the relay and let iTunes try, when the row has a query.
       if(fails<2||!job.query){this.attempts.set(job.key,(this.attempts.get(job.key)??0)+1);this.transient(job);continue;}
       this.spotifyTried.add(job.key);
      }else{
      this.spotifyTried.add(job.key);
      if(blob){
       try{
        const validated=await validateArtwork(blob);
        if(!live())continue;
        const saved=await this.cache.saveProvider(job.key,release.title??'',validated,job.aliasKeys,token.signal);
        if(!live())continue;
        if(!saved)return;
        this.written+=1+job.aliasKeys.length;this.done.set(job.key,'hit');this.retryAt.delete(job.key);continue;
       }catch{/* Invalid image: fall back to iTunes. */}
       if(!this.current())return;
       if(!sameJob())continue;
      }
      }
     }else this.spotifyTried.add(job.key);
     }
    }
    if(!job.query||signature===undefined){
     this.done.set(job.key,'miss');this.retryAt.delete(job.key);
     if(job.spotifyTrackId&&signature!==undefined&&this.spotifyTried.has(job.key)&&(this.missUntil(job.key)??0)<=this.now()){
      const time=this.now(),miss={until:time+missTtl,signature};
      this.misses.set(job.key,miss);
      const save=this.cache.saveProviderMiss(job.key,miss,time);
      this.missesReady=Promise.all([this.missesReady,save]).then(()=>{});
      await save;
     }
     continue;
    }
    if((this.missUntil(job.key)??0)>this.now()){
     this.done.set(job.key,'miss');this.retryAt.delete(job.key);continue;
    }
    if(job.fuzzy)this.fuzzy++;
    let outcome:ProviderOutcome;
    this.attempts.set(job.key,(this.attempts.get(job.key)??0)+1);
    try{outcome=await this.provider.loadDetailed(job.query,{
     signal:this.cache.signal,current:live,
     onLookup:()=>{if(live())this.lookupAttempts.set(job.key,(this.lookupAttempts.get(job.key)??0)+1);},
    });}
    catch{outcome={state:'transient'};}
    if(!this.current())return;
    if(!sameJob())continue;
    const markChecked=async()=>{
     const time=this.now(),checked={until:Number.MAX_SAFE_INTEGER,signature};
     this.compilationChecks.set(job.key,checked);
     await this.cache.saveProviderMiss(`compilation:${job.key}`,checked,time);
    };
    const fillCompilationAliases=async()=>{
     if(!missingAliases.length)return true;
     if(!live())return false;
     const existing=await this.cache.peekProvider(job.key);
     if(!existing||!live())return false;
     try{
      const validated=await validateArtwork(existing.blob);
      if(live())await this.cache.saveProviderAliases(existing.album,validated,missingAliases,token.signal);
      return live();
     }catch{return false;}
    };
    if(outcome.state==="hit"){
     if(refreshCompilation&&isCompilationAlbumName(outcome.album)){
      if(!outcome.collectionLookupDegraded)await markChecked();
      const filled=await fillCompilationAliases();
      if(!live())continue;
      if(filled){this.done.set(job.key,outcome.collectionLookupDegraded?'hit':'cached');this.retryAt.delete(job.key);continue;}
     }
     const present=await this.cache.matchingProviderKeys(job.aliasKeys);
     const aliases=job.aliasKeys.filter(alias=>alias.startsWith('[')||!present.has(alias));
     if(!this.current())return;
     if(!sameJob())continue;
     const saved=await this.cache.saveProvider(job.key,outcome.album,outcome.image,aliases,token.signal);
     if(!live())continue;
     if(!saved)return;
     if(!outcome.collectionLookupDegraded&&job.query.album===null&&job.query.editionId===undefined)await markChecked();
     if(!live())continue;
     this.written+=1+aliases.length;this.done.set(job.key,'hit');this.retryAt.delete(job.key);continue;
    }
    if(outcome.state==='miss'){
     if(refreshCompilation)await markChecked();
     if(refreshCompilation)await fillCompilationAliases();
     if(!live())continue;
     this.done.set(job.key,'miss');this.retryAt.delete(job.key);
     if(outcome.definitive&&!refreshCompilation&&!(job.spotifyTrackId&&this.spotifyRelease&&!this.spotifyTried.has(job.key))){
      const time=this.now(),miss={until:time+missTtl,signature};
      this.misses.set(job.key,miss);
      const save=this.cache.saveProviderMiss(job.key,miss,time);
      this.missesReady=Promise.all([this.missesReady,save]).then(()=>{});
      await save;
     }
     continue;
    }
    this.transient(job,outcome.retryAfterMs);
   }
  }finally{this.active=false;}
 }
}
