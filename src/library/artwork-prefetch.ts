import {validateArtwork} from '../imports/artwork';
import {artworkPriority} from '../cache/artwork-policy';
import {catalogArtwork} from './catalog-artwork';
import type {ValidatedArtwork} from '../cache/thumbnail';
import type {PlayerArtworkProvider,ProviderOutcome} from './player-artwork-provider';
import {PlayerArtworkCache} from './player-artwork-cache';
import {readArtwork} from './artwork';
import type {PrefetchJob} from './artwork-prefetch-jobs';
import {MAX_ARTWORK_CACHE_BYTES,MAX_ARTWORK_CACHE_ENTRIES,DEFAULT_ARTWORK_LIMITS,type ArtworkLimits} from '../cache/artwork-policy';

type LocalArtwork={state:string;manual?:boolean};
type Done='hit'|'miss'|'cached'|'skipped'|'exhausted';
interface PrefetchDependencies {
 cache:PlayerArtworkCache;
 provider:Pick<PlayerArtworkProvider,'loadDetailed'>;
 readLocal?:(trackId:string,allowMetadataOnly?:boolean)=>Promise<LocalArtwork>;
 fetchCatalog?:(url:string,cache:PlayerArtworkCache)=>Promise<Blob|null>;
 online?:()=>boolean;
 visible?:()=>boolean;
 idle?:()=>boolean;
 now?:()=>number;
}
const retries=[30_000,120_000,600_000];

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
 private readonly readLocal:NonNullable<PrefetchDependencies['readLocal']>;
 private readonly fetchCatalog:NonNullable<PrefetchDependencies['fetchCatalog']>;
 private readonly online:()=>boolean;
 private readonly visible:()=>boolean;
 private readonly idle:()=>boolean;
 private readonly now:()=>number;
 private jobs:PrefetchJob[]=[];
 private jobSignatures=new Map<string,string>();
 private done=new Map<string,Done>();
 private attempts=new Map<string,number>();
 private retryAt=new Map<string,number>();
 private pausedUntil=0;
 private written=0;
 private fuzzy=0;
 private disposed=false;
 private active=false;
 private timer:ReturnType<typeof setTimeout>|undefined;
 private flight:Promise<void>|null=null;
 private readonly onResume=()=>{void this.resume();};
 private readonly onAbort=()=>this.dispose();

 constructor(deps:PrefetchDependencies){
  this.cache=deps.cache;this.provider=deps.provider;this.readLocal=deps.readLocal??readArtwork;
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
   outcomes:Object.fromEntries(this.done),retryAt:Object.fromEntries(this.retryAt)};
 }

 schedule(jobs:readonly PrefetchJob[]){
  if(this.disposed)return;
  const byKey=new Map<string,PrefetchJob>();for(const job of jobs)if(!byKey.has(job.key))byKey.set(job.key,job);
  const nextJobs=[...byKey.values()],nextSignatures=new Map(nextJobs.map(job=>[job.key,JSON.stringify(job)]));
  if(this.jobs.length===nextJobs.length&&this.jobs.every((job,index)=>job.key===nextJobs[index]?.key&&this.jobSignatures.get(job.key)===nextSignatures.get(job.key)))return;
  this.jobs=nextJobs;this.jobSignatures=nextSignatures;
  if(!this.jobs.length)return;
  void Promise.resolve(this.cache.setLimits(artworkLimitsForJobs(this.jobs))).catch(()=>{});
  void this.resume();
 }

 resume():Promise<void>{
  if(this.disposed)return Promise.resolve();
  if(this.flight)return this.flight;
  this.flight=this.run().finally(()=>{this.flight=null;});
  return this.flight;
 }

 dispose(){
  if(this.disposed)return;
  this.disposed=true;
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
  const attempt=(this.attempts.get(job.key)??0)+1;this.attempts.set(job.key,attempt);
  if(retryAfterMs!==undefined)this.pausedUntil=Math.max(this.pausedUntil,this.now()+Math.max(60_000,retryAfterMs));
  if(attempt>=retries.length+1){this.done.set(job.key,'exhausted');this.retryAt.delete(job.key);return;}
  this.retryAt.set(job.key,this.now()+retries[attempt-1]);
 }
 private async run(){
  if(this.active||!this.current())return;
  this.active=true;
  try{
   while(this.current()){
    if(!this.online()||!this.visible()){return;}
    if(this.now()<this.pausedUntil){this.scheduleWake(this.pausedUntil);return;}
    let isIdle=false;try{isIdle=this.idle();}catch{/* A failed idle probe pauses this pass. */}
    if(!isIdle){this.scheduleWake(this.now()+5000);return;}
    const job=this.jobs.find(item=>!this.done.has(item.key)&&(this.retryAt.get(item.key)??0)<=this.now());
    if(!job){
     const next=this.jobs.filter(item=>!this.done.has(item.key)).map(item=>Math.max(this.retryAt.get(item.key)??0,this.pausedUntil)).filter(value=>value>this.now()).sort((a,b)=>a-b)[0];
     if(next!==undefined)this.scheduleWake(next);
     return;
    }
    let existing;
    let missingAliases:string[]=[];
    try{
     if(job.catalogUrl){
      if(await this.cache.hasFreshCatalog(job.catalogUrl)){
       if(!this.current())return;
       this.done.set(job.key,'cached');this.retryAt.delete(job.key);continue;
      }
     }else existing=await this.cache.readProvider(job.key);
     if(existing){
      for(const alias of job.aliasKeys){if(!this.current())return;if(!await this.cache.readProvider(alias))missingAliases.push(alias);}
      if(!missingAliases.length){this.done.set(job.key,'cached');this.retryAt.delete(job.key);continue;}
     }
    }catch{/* The provider may still recover a transient cache read. */}
    if(!this.current())return;
    let local:LocalArtwork[]=[];
    try{local=await Promise.all(job.trackIds.map(id=>this.readLocal(id,true)));}catch{/* A local read failure must not prevent optional artwork. */}
    if(!this.current())return;
    if(local.length===job.trackIds.length&&local.length>0&&local.every(row=>row.state==='ready'||artworkPriority(row)==='hidden')){
     this.done.set(job.key,'skipped');this.retryAt.delete(job.key);continue;
    }
    if(job.catalogUrl){
     let blob:Blob|null=null;try{blob=await this.fetchCatalog(job.catalogUrl,this.cache);}catch{/* A catalog miss is transient for this pass. */}
     if(!this.current())return;
     if(blob){this.done.set(job.key,'hit');this.retryAt.delete(job.key);continue;}
     this.transient(job);continue;
    }
    if(existing){
     try{
      const validated:ValidatedArtwork=await validateArtwork(existing.blob);
      if(!this.current())return;
      if(missingAliases.length){await this.cache.saveProviderAliases(existing.album??'',validated,missingAliases);if(!this.current())return;this.written+=missingAliases.length;}
      this.done.set(job.key,'cached');this.retryAt.delete(job.key);continue;
     }catch{/* Invalid cache data does not block a fresh provider result. */}
    }
    if(!job.query){this.done.set(job.key,'miss');this.retryAt.delete(job.key);continue;}
    if(job.fuzzy)this.fuzzy++;
    let outcome:ProviderOutcome;
    try{outcome=await this.provider.loadDetailed(job.query,{signal:this.cache.signal,current:()=>this.current()});}
    catch{outcome={state:'transient'};}
    if(!this.current())return;
    if(outcome.state==='hit'){
     const aliases:string[]=[];
     for(const alias of job.aliasKeys){if(!this.current())return;if(!await this.cache.readProvider(alias))aliases.push(alias);}
     if(!this.current())return;
     const saved=await this.cache.saveProvider(job.key,outcome.album,outcome.image,aliases);
     if(!saved)return;
     this.written+=1+aliases.length;this.done.set(job.key,'hit');this.retryAt.delete(job.key);continue;
    }
    if(outcome.state==='miss'){this.done.set(job.key,'miss');this.retryAt.delete(job.key);continue;}
    this.transient(job,outcome.retryAfterMs);
   }
  }finally{this.active=false;}
 }
}
