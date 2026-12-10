/**
 * Organization actions requested while a bot download is saving a song. The queue only remembers
 * the wanted final state; the owner replays it, in order, once the library accepts writes again.
 */
export type OrganizationIntent=
 |{kind:'favorite';trackId:string;value:boolean}
 |{kind:'playlist-add';playlistId:string;trackId:string}
 |{kind:'theme';value:string};
export const MAX_ORGANIZATION_INTENTS=50;
export type EnqueueResult='queued'|'merged'|'full'|'stale';

export const organizationIntentKey=(intent:OrganizationIntent)=>
 intent.kind==='favorite'?`favorite:${intent.trackId}`:intent.kind==='playlist-add'?`playlist-add:${intent.playlistId}:${intent.trackId}`:'theme';

export class OrganizationIntentQueue{
 #context:string|null=null;
 #items:OrganizationIntent[]=[];
 #listeners=new Set<()=>void>();
 #running=false;
 get size(){return this.#items.length;}
 get context(){return this.#context;}
 snapshot():readonly OrganizationIntent[]{return this.#items;}
 subscribe(listener:()=>void){this.#listeners.add(listener);return()=>{this.#listeners.delete(listener);};}
 #emit(){for(const listener of [...this.#listeners])listener();}
 /** A different account or context drops everything that was waiting; returns whether anything was dropped. */
 bind(context:string){
  if(this.#context===context)return false;
  const dropped=this.#items.length>0;
  this.#context=context;this.#items=[];
  if(dropped)this.#emit();
  return dropped;
 }
 cancel(){if(!this.#items.length)return;this.#items=[];this.#emit();}
 /** Final-state semantics: a repeated action replaces the earlier one in place instead of stacking. */
 enqueue(context:string,intent:OrganizationIntent):EnqueueResult{
  if(this.#context!==null&&this.#context!==context)return 'stale';
  this.#context=context;
  const key=organizationIntentKey(intent),index=this.#items.findIndex(item=>organizationIntentKey(item)===key);
  if(index>=0){
   const next=this.#items.slice();next[index]=intent;this.#items=next;this.#emit();return 'merged';
  }
  if(this.#items.length>=MAX_ORGANIZATION_INTENTS)return 'full';
  this.#items=[...this.#items,intent];this.#emit();return 'queued';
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
    if(this.#items[0]===head)this.#items=this.#items.slice(1);
    this.#emit();
   }
  }finally{this.#running=false;}
 }
}
