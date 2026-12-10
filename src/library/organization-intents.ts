/**
 * Organization actions requested while a bot download is saving a song. The queue only remembers
 * the wanted final state; the owner replays it, in order, once the library accepts writes again.
 */
export type OrganizationIntent=
 |{kind:'favorite';trackId:string;value:boolean}
 |{kind:'playlist-add';playlistId:string;trackId:string}
 |{kind:'theme';value:string};
/** An action with the epoch milliseconds when it was requested (or last replaced). */
export interface StoredIntent{intent:OrganizationIntent;at:number}
/**
 * Actions the interface already showed as done survive a reload or the system closing the app, but not
 * forever: an action older than this is dropped instead of being applied to a library that moved on.
 */
export const ORGANIZATION_INTENT_MAX_AGE_MS=24*60*60*1000;
const STORAGE_PREFIX='pulso:organization-intents:v1:';
type StorageLike=Pick<Storage,'getItem'|'setItem'|'removeItem'>;
const validIntent=(value:unknown):value is OrganizationIntent=>{
 if(!value||typeof value!=='object')return false;
 const v=value as Record<string,unknown>;
 if(v.kind==='favorite')return typeof v.trackId==='string'&&typeof v.value==='boolean';
 if(v.kind==='playlist-add')return typeof v.playlistId==='string'&&typeof v.trackId==='string';
 return v.kind==='theme'&&typeof v.value==='string'&&['system','light','dark'].includes(v.value);
};
const validStored=(value:unknown):value is StoredIntent=>!!value&&typeof value==='object'&&Number.isFinite((value as StoredIntent).at)&&validIntent((value as StoredIntent).intent);
const isFresh=(at:number,now:number)=>now-at<ORGANIZATION_INTENT_MAX_AGE_MS&&at<=now+60_000;
/** One entry per account: another account never reads this account's queue. Storage failures are ignored. */
export function writeStoredIntents(account:string,items:readonly StoredIntent[],storage:StorageLike|undefined=typeof localStorage!=='undefined'?localStorage:undefined){
 try{
  if(!storage)return;
  if(!items.length)storage.removeItem(STORAGE_PREFIX+account);
  else storage.setItem(STORAGE_PREFIX+account,JSON.stringify({version:1,items}));
 }catch{/* optional: the in-memory queue keeps working */}
}
export function readStoredIntents(account:string,now:number,storage:StorageLike|undefined=typeof localStorage!=='undefined'?localStorage:undefined):StoredIntent[]{
 try{
  const raw=storage?.getItem(STORAGE_PREFIX+account);if(!raw)return [];
  const parsed=JSON.parse(raw) as {version?:unknown;items?:unknown};
  if(parsed?.version!==1||!Array.isArray(parsed.items))return [];
  return parsed.items.filter(validStored).filter(item=>isFresh(item.at,now)).slice(0,MAX_ORGANIZATION_INTENTS);
 }catch{return [];}
}
export const MAX_ORGANIZATION_INTENTS=50;
export type EnqueueResult='queued'|'merged'|'full'|'stale';

export const organizationIntentKey=(intent:OrganizationIntent)=>
 intent.kind==='favorite'?`favorite:${intent.trackId}`:intent.kind==='playlist-add'?`playlist-add:${intent.playlistId}:${intent.trackId}`:'theme';

export class OrganizationIntentQueue{
 #context:string|null=null;
 #items:OrganizationIntent[]=[];
 #listeners=new Set<()=>void>();
 #running=false;
 /** Called after the owner changed the list (enqueue or applied action), never on cancel/bind. */
 onPersist:((items:readonly StoredIntent[])=>void)|null=null;
 /** Called with the actions that a context change or a cancel threw away (they were not applied). */
 onDrop:((dropped:readonly StoredIntent[])=>void)|null=null;
 #times=new Map<string,number>();
 /** The queued actions with their request times, for saving. */
 stored():StoredIntent[]{return this.#items.map(intent=>({intent,at:this.#times.get(organizationIntentKey(intent))??Date.now()}));}
 get size(){return this.#items.length;}
 get context(){return this.#context;}
 snapshot():readonly OrganizationIntent[]{return this.#items;}
 subscribe(listener:()=>void){this.#listeners.add(listener);return()=>{this.#listeners.delete(listener);};}
 #emit(){for(const listener of [...this.#listeners])listener();}
 /** A different account or context drops everything that was waiting; returns whether anything was dropped. */
 bind(context:string){
  if(this.#context===context)return false;
  const lost=this.stored();
  this.#context=context;this.#items=[];this.#times.clear();
  if(lost.length){this.onDrop?.(lost);this.#emit();}
  return lost.length>0;
 }
 /** Puts back actions that were saved for this context (a reload); actions already queued win. */
 restore(context:string,items:readonly StoredIntent[]){
  if(this.#context!==null&&this.#context!==context)return;
  this.#context=context;
  const known=new Set(this.#items.map(organizationIntentKey));
  const add=items.filter(item=>!known.has(organizationIntentKey(item.intent))).slice(0,MAX_ORGANIZATION_INTENTS-this.#items.length);
  if(!add.length)return;
  for(const item of add)this.#times.set(organizationIntentKey(item.intent),item.at);
  this.#items=[...add.map(item=>item.intent),...this.#items];this.#emit();
 }
 /** Removes actions older than the age limit; returns the dropped ones. */
 expire(now:number){
  const kept=this.#items.filter(item=>isFresh(this.#times.get(organizationIntentKey(item))??now,now));
  if(kept.length===this.#items.length)return [];
  const dropped=this.#items.filter(item=>!kept.includes(item));
  for(const item of dropped)this.#times.delete(organizationIntentKey(item));
  this.#items=kept;this.onPersist?.(this.stored());this.#emit();return dropped;
 }
 cancel(){if(!this.#items.length)return;const lost=this.stored();this.#items=[];this.#times.clear();this.onDrop?.(lost);this.#emit();}
 /** Final-state semantics: a repeated action replaces the earlier one in place instead of stacking. */
 enqueue(context:string,intent:OrganizationIntent,now=Date.now()):EnqueueResult{
  if(this.#context!==null&&this.#context!==context)return 'stale';
  this.#context=context;
  const key=organizationIntentKey(intent);this.#times.set(key,now);const index=this.#items.findIndex(item=>organizationIntentKey(item)===key);
  if(index>=0){
   const next=this.#items.slice();next[index]=intent;this.#items=next;this.onPersist?.(this.stored());this.#emit();return 'merged';
  }
  if(this.#items.length>=MAX_ORGANIZATION_INTENTS)return 'full';
  this.#items=[...this.#items,intent];this.onPersist?.(this.stored());this.#emit();return 'queued';
 }
 pendingFavorite(trackId:string){const item=this.#items.find(i=>i.kind==='favorite'&&i.trackId===trackId);return item?.kind==='favorite'?item.value:undefined;}
 pendingPlaylistAdd(playlistId:string,trackId:string){return this.#items.some(i=>i.kind==='playlist-add'&&i.playlistId===playlistId&&i.trackId===trackId);}
 pendingTheme(){const item=this.#items.find(i=>i.kind==='theme');return item?.kind==='theme'?item.value:undefined;}
 /**
  * Replays the queue in order. `run` returns false when the library still refuses writes: the action
  * stays queued and draining stops. The context is rechecked before every action.
  */
 async drain(context:string,run:(intent:OrganizationIntent)=>Promise<boolean>){
  if(this.#running||this.#context!==context)return;
  this.#running=true;
  try{
   while(this.#items.length&&this.#context===context){
    const head=this.#items[0];
    const done=await run(head);
    if(this.#context!==context)return;
    if(!done)return;
    // A newer request for the same target may have replaced the head while it ran; only drop what ran.
    if(this.#items[0]===head){this.#items=this.#items.slice(1);this.#times.delete(organizationIntentKey(head));this.onPersist?.(this.stored());}
    this.#emit();
   }
  }finally{this.#running=false;}
 }
}

/**
 * A write aborts when the record's revision moved after it was read (for example a just-imported song is being
 * attached to its track): the real `editTrack`/`changePlaylist` reject then. Reads the live record, writes with its
 * revision and, when the change did not land (rejected or silently ignored), reads again and retries once.
 * Returns whether the wanted state holds; false means the action was discarded.
 */
export async function applyWithLiveRevision<T>(read:()=>Promise<T|undefined>,done:(item:T)=>boolean,write:(item:T)=>Promise<void>,current:()=>boolean,attempts=2):Promise<boolean>{
 for(let attempt=0;attempt<attempts&&current();attempt++){
  const item=await read();
  if(item===undefined||done(item))return true;
  try{await write(item);}catch{if(!current())return false;/* moved revision: read the live one again */}
 }
 if(!current())return false;
 const item=await read();
 return item===undefined||done(item);
}

/**
 * Queues an action whose context moved on: the old context is rebound and the actions that were saved for this
 * account are put back first, so the next save keeps them instead of leaving only the new action.
 */
export function enqueueRebinding(queue:OrganizationIntentQueue,context:string,intent:OrganizationIntent,readSaved:()=>readonly StoredIntent[]):EnqueueResult{
 queue.bind(context);
 queue.restore(context,readSaved());
 return queue.enqueue(context,intent);
}
