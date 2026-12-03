import {planQueueInsertion, type QueueStructure, type InsertionRequest, type InsertionPlan, type InsertResult} from './queue-insertion';
import type {AdvanceTrace} from './advance-trace';
export type {Placement, QueueStructure, InsertionRequest, InsertionPlan, PlanResult, InsertResult} from './queue-insertion';
export interface Entry { id: string; trackId: string; title: string; src: string }
export type PlayerFailureCode = 'autoplay-denied'|'media-aborted'|'media-network'|'media-decode'|'media-unsupported'|'media-unknown'|'unknown';
export type FailureObserver = (phase:'play'|'read') => ((code:PlayerFailureCode)=>void)|undefined;
export type State = 'idle' | 'loading' | 'playing' | 'paused' | 'buffering' | 'ended' | 'error';
export type PlayerChange = 'state' | 'progress' | 'pause';
export interface Media {
  readonly error?: {readonly code:number}|null;
  src: string; currentTime: number; duration: number; ended: boolean;
  readonly readyState?:number; readonly networkState?:number; readonly paused?:boolean; readonly playbackRate?:number;
  play(): Promise<void>; pause(): void; load(): void;
  addEventListener(type: string, listener: EventListener): void;
  removeEventListener(type: string, listener: EventListener): void;
}
const stallTimeout=8000;
const maxPlayRetries=3;
const maxSkippedTracks=3;
type RecoveryCause='stalled'|'media-error';
type Recovery={endedAt:number|null;reloaded:boolean;skipped:ReadonlySet<string>;retries:number;pendingPlay:boolean;playingCall:boolean};
type Prewarm={entryId:string;rawSrc:string;url:string;state:'pending'|'ready'|'failed';controller:AbortController};
export type PlaybackContinuation={entryId:string;position:number;endedAt:number|null;advance:boolean};
export class Player {
  entries: Entry[] = [];
  index = -1;
  state: State = 'idle';
  error = '';
  lastFailure:PlayerFailureCode|null = null;
  generation = 0;
  private revision = 0;
  private epoch = 0;
  private inserting = false;
  get queueRevision() { return this.revision; }
  get queueEpoch() { return this.epoch; }
  repeat: 'off'|'one'|'all' = 'off';
  shuffleOrder: string[]|null = null;
  private listeners: [string, EventListener][] = [];
  private subscribers = new Set<(change:PlayerChange) => void>();
  private suspended = false;
  private endedConsumed = false;
  private restorePosition:number|null=null;
  private retryPassiveRead = false;
  private selectedSource:string|null=null;
  private playRequested=false;
  private lastDuration = NaN;
  private prewarm:Prewarm|null=null;
  private adoptedPrewarm:Prewarm|null=null;
  private recovery:Recovery|null=null;
  private deferredEnd:number|null=null;
  private deadline:number|null=null;
  private watchdog:ReturnType<typeof setTimeout>|null=null;
  private rejectedEntries=new Set<string>();
  get pendingRestorePosition() { return this.restorePosition; }
  get activeIntent():boolean { return this.playRequested; }
  get sourceForProtection() {
    return this.current && this.audio.src===this.selectedSource ? this.current.src : this.audio.src;
  }
  constructor(readonly audio: Media, private admitted: () => boolean = () => true,
    private failureObserver?:FailureObserver, private selectionUrl:(src:string)=>string=src=>src,
    private prewarmSource?:(url:string,signal:AbortSignal)=>Promise<boolean>,private trace:AdvanceTrace=()=>{}) {}
  private observe(phase:'play'|'read') {
    let notify:((code:PlayerFailureCode)=>void)|undefined;try{notify=this.failureObserver?.(phase);}catch{/* optional observer */}
    let used=false;return (code:PlayerFailureCode)=>{if(used)return;used=true;try{notify?.(code);}catch{/* diagnostics cannot affect engine */}};
  }
  suspend() {
    if (this.inserting) return;
    ++this.epoch;
    this.suspended = true; this.cancelPrewarm(); this.invalidate(); this.audio.pause();
    this.audio.src = ''; this.audio.load(); this.state = 'paused'; this.emit();
  }
  private get allowed() { return !this.inserting && !this.suspended && this.admitted(); }
  subscribe = (fn: (change:PlayerChange) => void) => { this.subscribers.add(fn); return () => { this.subscribers.delete(fn); }; };
  private emit(change:PlayerChange='state') { for(const fn of this.subscribers){try{fn(change);}catch{/* An observer cannot roll back player state. */}} }
  get current() { return this.entries[this.index]; }
  setQueue(entries: Entry[]) {
    if (this.inserting || !this.admitted()) return; this.suspended = false;
    ++this.revision; ++this.epoch;
    this.cancelPrewarm(); this.invalidate(); this.audio.pause(); this.entries = entries.map(e => ({...e}));
    this.rejectedEntries.clear();
    this.index = -1; this.shuffleOrder=null; this.state = 'idle'; this.emit();
  }
  /** Full effective order, including playback history and the current entry. */
  playbackOrder():readonly Readonly<Entry>[] {
    if(!this.shuffleOrder)return [...this.entries];
    const byId=new Map(this.entries.map(entry=>[entry.id,entry]));
    return this.shuffleOrder.map(id=>byId.get(id)!);
  }
  structure():QueueStructure {
    return Object.freeze({queueRevision:this.revision,queueEpoch:this.epoch,
      entries:Object.freeze(this.entries.map(e=>Object.freeze({...e}))),
      currentEntryId:this.current?.id??null,
      shuffleOrder:this.shuffleOrder===null?null:Object.freeze([...this.shuffleOrder])});
  }
  /** Private root/registry hook: synchronous, no external reentry, no UI or IO.
   * Validate before assigning the resource map; false/throw must leave that map intact.
   * After a true return only prepared Player assignments precede the single emission.
   */
  insertQueue(request:InsertionRequest,beforeEmit:(plan:InsertionPlan)=>boolean):InsertResult {
    if(this.inserting)return {kind:'rejected',reason:'protection-rejected'};
    const allowed=()=>{try{return this.allowed;}catch{return false;}};
    if(!allowed())return {kind:'rejected',reason:'not-admitted'};
    const revision=this.revision,epoch=this.epoch;
    const result=planQueueInsertion({queueRevision:revision,queueEpoch:epoch,entries:this.entries,
      currentEntryId:this.current?.id??null,shuffleOrder:this.shuffleOrder},request);
    if(result.kind==='rejected')return result;
    const {plan}=result;
    if(plan.expectedQueueRevision!==this.revision||plan.expectedQueueEpoch!==this.epoch)
      return {kind:'rejected',reason:'stale-queue'};
    if(typeof beforeEmit!=='function')return {kind:'rejected',reason:'invalid-input'};
    const entries=[...plan.entries],order=plan.shuffleOrder===null?null:[...plan.shuffleOrder];
    if(!allowed())return {kind:'rejected',reason:'not-admitted'};
    // Admission is injected code; perform CAS again at the commit frontier.
    if(revision!==this.revision||epoch!==this.epoch)return {kind:'rejected',reason:'stale-queue'};
    this.inserting=true;
    try {
      if(beforeEmit(plan)!==true)return {kind:'rejected',reason:'protection-rejected'};
      this.entries=entries;this.index=plan.index;this.shuffleOrder=order;++this.revision;
      this.cancelPrewarm();
      if(plan.currentEntryId===null)this.state='paused';
    } catch {return {kind:'rejected',reason:'protection-rejected'};}
    finally {this.inserting=false;}
    const inserted:InsertResult={kind:'inserted',queueRevision:this.revision,queueEpoch:this.epoch,addedEntryIds:plan.addedEntryIds};
    this.emit();return inserted;
  }
  private invalidate() {
    this.cancelPrewarm();
    this.adoptedPrewarm?.controller.abort();this.adoptedPrewarm=null;
    this.clearWatchdog();this.recovery=null;this.deferredEnd=null;
    this.restorePosition=null;
    this.retryPassiveRead=false;
    this.selectedSource=null;
    this.playRequested=false;
    this.lastDuration = NaN;
    ++this.generation;
    this.listeners.forEach(([type, fn]) => this.audio.removeEventListener(type, fn));
    this.listeners = [];
  }
  private cancelPrewarm(){this.prewarm?.controller.abort();this.prewarm=null;}
  private maybePrewarmNext(){
    const fetchWarm=this.prewarmSource;
    if(!fetchWarm||!this.allowed||this.state!=='playing'||!this.playRequested)return;
    const nextIndex=this.repeat==='one'?this.index:this.following(),entry=nextIndex>=0?this.entries[nextIndex]:undefined;
    if(!entry){if(this.prewarm)this.cancelPrewarm();return;}
    if(this.prewarm?.entryId===entry.id&&this.prewarm.rawSrc===entry.src)return;
    if(this.prewarm)this.cancelPrewarm();
    const item:Prewarm={entryId:entry.id,rawSrc:entry.src,url:this.selectionUrl(entry.src),state:'pending',controller:new AbortController()};
    this.prewarm=item;
    this.trace('prewarm-started');
    void (async()=>{
      for(let attempt=0;attempt<2&&!item.controller.signal.aborted;attempt++){
        if(attempt){if(this.prewarm!==item||!this.allowed)break;this.trace('prewarm-retried');}
        let ready=false;
        try{ready=await fetchWarm(item.url,item.controller.signal);}catch{/* Try at most once more. */}
        if(item.controller.signal.aborted)return;
        if(ready){item.state='ready';this.trace('prewarm-ready');return;}
      }
      item.state='failed';this.trace('prewarm-failed');
    })();
  }
  select(index: number, autoplay = false, restorePosition = 0) {
    if(!this.allowed){this.trace('discarded-select');return;}
    this.selectEntry(index,autoplay,restorePosition,autoplay?this.newRecovery():null);
  }
  private newRecovery(endedAt:number|null=null):Recovery {
    return {endedAt,reloaded:false,skipped:new Set(),retries:0,pendingPlay:false,playingCall:false};
  }
  private clearWatchdog(){
    if(this.watchdog!==null)clearTimeout(this.watchdog);
    this.watchdog=null;this.deadline=null;
  }
  private armWatchdog(){
    if(this.deadline!==null)return;
    this.deadline=Date.now()+stallTimeout;
    this.watchdog=setTimeout(()=>{this.watchdog=null;this.checkWatchdog();},stallTimeout);
    (this.watchdog as unknown as {unref?:()=>void}).unref?.();
  }
  private checkWatchdog(){
    if(this.deadline!==null&&Date.now()>=this.deadline&&this.allowed&&this.playRequested)this.recover('stalled');
  }
  private recover(cause:RecoveryCause){
    const entry=this.current,previous=this.recovery;
    if(!entry||!previous||!this.allowed||!this.playRequested)return;
    if(!previous.reloaded){
      this.trace(cause==='stalled'?'reload-stalled':'reload-media-error');
      this.selectEntry(this.index,true,this.restorePosition??this.audio.currentTime,{...previous,reloaded:true,pendingPlay:false,playingCall:false});
      return;
    }
    const skipped=new Set(previous.skipped).add(entry.id),next=this.following(skipped);
    if(skipped.size<=maxSkippedTracks&&next>=0){
      this.trace(cause==='stalled'?'skip-stalled':'skip-media-error');
      this.selectEntry(next,true,0,{...previous,skipped,reloaded:false,pendingPlay:false,playingCall:false});
      return;
    }
    this.clearWatchdog();this.recovery=null;this.playRequested=false;
    this.trace('recovery-exhausted');
    this.state='error';this.error='La reproducción se detuvo después de varios intentos. Pulsa Reproducir o elige otra pista.';
    this.audio.pause();this.emit();
  }
  retryAdvance(trigger:'canplay'|'visible'|'media-session'|'control'):boolean {
    const recovery=this.recovery;
    if(!recovery?.pendingPlay||trigger==='media-session'&&recovery.retries>=maxPlayRetries&&!recovery.playingCall)return false;
    if(this.allowed&&!recovery.playingCall&&recovery.retries<maxPlayRetries){
      recovery.retries++;this.trace(`retry-${trigger}`);this.armWatchdog();void this.play();
    }
    return true;
  }
  resumeAfterInterruption(trigger:'visible'|'control'){
    if(!this.allowed)return;
    if(this.deferredEnd!==null){this.trace('ended-resumed');this.advance(this.deferredEnd);return;}
    this.checkWatchdog();this.retryAdvance(trigger);
    this.maybePrewarmNext();
  }
  captureContinuation():PlaybackContinuation|null {
    const entry=this.current;
    if(!entry||!this.playRequested&&this.deferredEnd===null)return null;
    const ending=this.deferredEnd!==null||this.audio.ended&&!this.endedConsumed;
    return {entryId:entry.id,position:this.restorePosition??this.audio.currentTime,
      endedAt:this.deferredEnd??(ending?Date.now():this.recovery?.endedAt??null),advance:ending};
  }
  restoreContinuation(continuation:PlaybackContinuation){
    if(!this.allowed||this.current?.id!==continuation.entryId)return;
    if(continuation.advance){this.trace('ended-resumed');this.advance(continuation.endedAt??Date.now());return;}
    this.selectEntry(this.index,true,continuation.position,this.newRecovery(continuation.endedAt));
  }
  private advance(endedAt:number){
    this.deferredEnd=null;
    const next=this.repeat==='one'?this.index:this.following();
    if(next>=0)this.selectEntry(next,true,0,this.newRecovery(endedAt));
    else {this.clearWatchdog();this.recovery=null;this.playRequested=false;this.state='ended';this.emit();}
  }
  private selectEntry(index:number,autoplay:boolean,restorePosition:number,recovery:Recovery|null){
    const entry = this.entries[index]; if (!entry) return;
    const warm=autoplay&&recovery?.endedAt!=null&&!recovery.reloaded&&this.prewarm?.entryId===entry.id&&
      this.prewarm.rawSrc===entry.src&&this.prewarm.state!=='failed'?this.prewarm:null;
    if(warm){
      this.trace(warm.state==='ready'?'prewarm-used-ready':'prewarm-used-pending');
      if(warm.state==='pending')this.prewarm=null;
    }else if(recovery?.endedAt!=null)this.trace('prewarm-unused');
    this.invalidate(); if(!autoplay)this.audio.pause(); this.index = index; this.error = '';this.lastFailure=null;
    if(warm?.state==='pending')this.adoptedPrewarm=warm;
    this.recovery=recovery;
    this.rejectedEntries.delete(entry.id);
    const url=warm?.url??this.selectionUrl(entry.src);
    const base=globalThis.document?.baseURI??globalThis.location?.href;
    let src=url;
    if(base)try{src=new URL(url,base).href;}catch{/* The media element reports invalid URLs. */}
    const sameSrc=this.audio.src===src;
    this.selectedSource=src;
    this.playRequested=autoplay;
    this.state='loading';
    this.restorePosition=Number.isFinite(restorePosition)&&restorePosition>0?restorePosition:null;
    this.retryPassiveRead=!autoplay;
    const generation = this.generation; this.endedConsumed = false; const failed=this.observe('read');
    const on = (type: string, fn: () => void) => {
      const guarded: EventListener = () => {
        if(generation!==this.generation||this.audio.src!==src||this.rejectedEntries.has(entry.id)){if(type==='ended')this.trace('discarded-ended');return;}
        if(this.allowed||type==='ended')fn();
      };
      this.listeners.push([type, guarded]); this.audio.addEventListener(type, guarded);
    };
    on('playing', () => {
      if(this.recovery?.endedAt!=null)this.trace('playing-after-ended',Date.now()-this.recovery.endedAt);
      this.clearWatchdog();this.recovery=null;
      this.adoptedPrewarm?.controller.abort();this.adoptedPrewarm=null;
      this.playRequested=true;this.error='';this.lastFailure=null;this.state='playing';this.maybePrewarmNext();this.emit();
    });
    on('pause', () => {
      if(this.audio.paused===false||!this.audio.ended&&this.recovery&&this.playRequested)return;
      if(!this.audio.ended){this.playRequested=false;this.cancelPrewarm();}
      if(this.state!=='ended'&&this.state!=='error')this.state='paused';this.emit();
    });
    on('canplay',()=>this.retryAdvance('canplay'));
    const stalled=()=>{
      if(this.recovery?.pendingPlay)return;
      if(this.playRequested){this.recovery??=this.newRecovery();this.armWatchdog();}
      this.state='buffering';this.emit();
    };
    on('waiting',stalled);
    // A stalled network fetch can coexist with buffered audio still playing.
    on('stalled',()=>{if(this.playRequested&&(this.audio.paused!==false||(this.audio.readyState??0)<3))stalled();});
    on('timeupdate', () => {this.maybePrewarmNext();this.emit('progress');});
    on('loadedmetadata', () => { if(Number.isFinite(this.audio.duration)&&this.audio.duration>0)this.lastDuration=this.audio.duration;const position=this.restorePosition;this.restorePosition=null;if(position!==null)this.seek(position); if (this.state === 'loading'&&!this.playRequested) this.state = 'paused'; this.emit(); });
    on('durationchange', () => { if(Number.isFinite(this.audio.duration)&&this.audio.duration>0&&this.audio.duration!==this.lastDuration){this.lastDuration=this.audio.duration;this.emit();} });
    on('error', () => {
      let mediaError:Media['error'];try{mediaError=this.audio.error;}catch{/* unknown */}
      // A queued event can reach the new listener on the reused audio element.
      if(mediaError===null)return;
      if(mediaError&&this.retryPassiveRead){
        this.retryPassiveRead=false;
        const position=this.restorePosition??this.audio.currentTime;
        this.restorePosition=Number.isFinite(position)&&position>0?position:null;
        this.state='loading';
        this.audio.load();this.emit();return;
      }
      let code:PlayerFailureCode='media-unknown';
      switch(mediaError?.code){case 1:code='media-aborted';break;case 2:code='media-network';break;case 3:code='media-decode';break;case 4:code='media-unsupported';break;}
      failed(code);
      if(this.recovery&&this.playRequested){this.recover('media-error');return;}
      this.lastFailure=code;this.state='error';this.error='No se pudo leer el audio. Puedes reintentar o elegir la siguiente pista.';this.emit();
    });
    on('ended', () => {
      if(this.endedConsumed||!this.audio.ended){this.trace('discarded-ended');return;}
      this.endedConsumed=true;const endedAt=Date.now();this.trace('ended');
      if(!this.allowed){this.deferredEnd=endedAt;this.trace('ended-deferred');return;}
      this.advance(endedAt);
    });
    this.audio.src = src; if(!autoplay||sameSrc)this.audio.load(); this.emit();
    if(autoplay){this.armWatchdog();void this.play();}
  }
  rejectLocalSource(src:string) {
    const entry=this.current;
    if(!this.allowed||!entry||src!==this.selectedSource||src!==this.audio.src||this.rejectedEntries.has(entry.id))return;
    this.cancelPrewarm();
    this.rejectedEntries.add(entry.id);
    const next=this.following();
    if(next>=0){
      const recovery=this.recovery;
      this.selectEntry(next,this.playRequested,0,this.playRequested&&recovery?{...recovery,reloaded:false,pendingPlay:false,playingCall:false}:null);return;
    }
    this.clearWatchdog();this.recovery=null;
    this.playRequested=false;
    this.audio.pause();
    this.state='error';
    this.error='Se omitió el audio local dañado o ausente.';
    this.emit();
  }
  async play(fromSeconds?: number) {
    if(!this.allowed||(this.current&&this.rejectedEntries.has(this.current.id))){this.trace('discarded-play');return;}
    if (fromSeconds !== undefined) {
      // A lyric is an explicit play-at gesture; never run the replay-at-zero path.
      if (!this.current || !Number.isFinite(fromSeconds) || fromSeconds < 0 || !Number.isFinite(this.audio.duration) || this.audio.duration <= 0 || fromSeconds >= this.audio.duration) return;
    }
    let mediaError:Media['error'];try{mediaError=this.audio.error;}catch{/* Unknown media state. */}
    // A newly assigned source can briefly report NETWORK_NO_SOURCE before it starts loading.
    const freshSelection=this.state==='loading'&&this.selectedSource===this.audio.src;
    const sourceBroken=!!this.current&&!freshSelection&&((this.state==='error'&&!!this.lastFailure?.startsWith('media-'))||mediaError!=null||this.audio.networkState===3||!this.audio.src||(fromSeconds===undefined&&this.state==='paused'&&this.audio.readyState===0&&this.audio.networkState===0));
    if (sourceBroken) {
      this.select(this.index, false, fromSeconds ?? this.restorePosition ?? this.audio.currentTime);
      fromSeconds=undefined;
    } else if (fromSeconds === undefined) {
      if (!this.current) { this.select(this.following(), true); return; }
      if ((this.audio.ended&&this.state!=='loading')||this.state==='ended') {
        const next=this.following();this.select(next>=0?next:this.index);
      }
    }
    this.retryPassiveRead=false;
    const intentStarted=!this.playRequested;this.playRequested=true;
    if(intentStarted){if(this.state!=='playing'&&this.state!=='loading'&&this.state!=='buffering')this.state='loading';this.emit();}
    const generation = this.generation,src=this.audio.src,failed=this.observe('play');
    const recovery=this.recovery;
    if(recovery?.playingCall)return;
    if(recovery)recovery.playingCall=true;
    try { if (fromSeconds !== undefined) { this.audio.currentTime = fromSeconds; this.endedConsumed = false; } await this.audio.play(); if (generation !== this.generation && !this.allowed) this.audio.pause(); }
    catch(error){
      if(generation!==this.generation||this.audio.src!==src||this.lastFailure?.startsWith('media-')||!this.playRequested)return;
      let name='';try{if(error instanceof Error)name=error.name;}catch{/* Unknown rejection. */}
      const aborted=name==='AbortError',denied=name==='NotAllowedError';
      this.trace(denied?'play-denied':aborted?'play-aborted':'play-rejected');
      if(aborted&&this.audio.paused===false)return;
      if(recovery?.endedAt!=null&&recovery===this.recovery&&(denied||aborted)){
        this.clearWatchdog();recovery.pendingPlay=true;this.state='loading';
        this.error=denied?'El navegador está esperando permiso para continuar.':'El navegador interrumpió el avance. Se reintentará cuando esté disponible.';
        this.emit();return;
      }
      if(!this.allowed)return;
      failed(denied?'autoplay-denied':'unknown');
      if(recovery?.endedAt!=null&&recovery===this.recovery){this.recover('media-error');return;}
      this.lastFailure=denied?'autoplay-denied':'unknown';
      this.state='error';this.error=denied?'Toca Reproducir para continuar; el navegador requiere una interacción.':'El navegador no pudo abrir este audio. Prueba otra pista o vuelve a preparar la cola.';
      this.clearWatchdog();this.recovery=null;if(denied)this.playRequested=false;this.emit();
    }finally{
      if(recovery)recovery.playingCall=false;
    }
  }
  pause() { if(this.inserting)return; this.cancelPrewarm();this.adoptedPrewarm?.controller.abort();this.adoptedPrewarm=null;this.clearWatchdog();this.recovery=null;this.deferredEnd=null;this.playRequested=false; this.audio.pause(); this.state = 'paused'; this.emit('pause'); }
  following(excluded?:ReadonlySet<string>) {
    const order=this.shuffleOrder??this.entries.map(e=>e.id);const position=order.indexOf(this.current?.id??'');
    const canPlay=(id:string)=>!this.rejectedEntries.has(id)&&!excluded?.has(id);
    const next=order.slice(position+1).find(canPlay)??(this.repeat==='all'?order.slice(0,position+1).find(canPlay):undefined);
    return this.entries.findIndex(e=>e.id===next);
  }
  next() { if (!this.allowed) return; const next=this.following();if(next>=0)this.select(next,true); }
  previous() { if (!this.allowed) return;
    if(this.audio.currentTime>3){this.seek(0);return;}
    const order=this.shuffleOrder??this.entries.map(e=>e.id);const position=order.indexOf(this.current?.id??'');
    const id=order[Math.max(0,position-1)];this.select(this.entries.findIndex(e=>e.id===id),true);
  }
  setRepeat(mode:'off'|'one'|'all'){ if (!this.allowed) return;this.cancelPrewarm();this.repeat=mode;this.emit();}
  setShuffle(enabled:boolean,random= Math.random){ if (!this.allowed) return;
    this.cancelPrewarm();
    if(!enabled){if(this.shuffleOrder!==null)++this.revision;this.shuffleOrder=null;this.emit();return;}
    const ids=this.entries.filter(e=>e.id!==this.current?.id).map(e=>e.id);
    for(let i=ids.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[ids[i],ids[j]]=[ids[j],ids[i]];}
    const order=this.current?[this.current.id,...ids]:ids;
    if(!this.sameOrder(order))++this.revision;
    this.shuffleOrder=order;this.emit();
  }
  private sameOrder(order:readonly string[]|null) {
    return order===null?this.shuffleOrder===null:this.shuffleOrder!==null&&order.length===this.shuffleOrder.length&&order.every((id,i)=>id===this.shuffleOrder![i]);
  }
  restoreModes(repeat:unknown,order:unknown){
    if(this.inserting)return;
    this.cancelPrewarm();
    const previous=this.shuffleOrder;
    this.repeat=repeat==='one'||repeat==='all'?repeat:'off';
    this.shuffleOrder=null;
    if(Array.isArray(order)&&order.length===this.entries.length&&new Set(order).size===order.length&&order.every(id=>typeof id==='string'&&this.entries.some(e=>e.id===id)))this.shuffleOrder=[...order];
    const restored=this.shuffleOrder;this.shuffleOrder=previous;
    if(!this.sameOrder(restored))++this.revision;
    this.shuffleOrder=restored;this.emit();
  }
  moveEntry(id:string,delta:-1|1){ if (!this.allowed) return;
    this.cancelPrewarm();
    const current=this.current?.id;
    if(this.shuffleOrder){
      const order=this.shuffleOrder,position=order.indexOf(current??''),i=order.indexOf(id),j=i+delta;
      if(i<=position||j<=position||j>=order.length)return;
      ++this.revision;[order[i],order[j]]=[order[j],order[i]];this.emit();return;
    }
    const i=this.entries.findIndex(e=>e.id===id);const j=i+delta;
    if(i<0||j<0||j>=this.entries.length)return;
    ++this.revision;
    [this.entries[i],this.entries[j]]=[this.entries[j],this.entries[i]];this.index=this.entries.findIndex(e=>e.id===current);
    this.emit();
  }
  removeFuture(id:string){ if (!this.allowed) return;
    this.cancelPrewarm();
    if(id===this.current?.id)return;const current=this.current?.id;
    if(this.entries.some(e=>e.id===id))++this.revision;
    this.entries=this.entries.filter(e=>e.id!==id);this.index=this.entries.findIndex(e=>e.id===current);
    if(this.shuffleOrder)this.shuffleOrder=this.shuffleOrder.filter(e=>e!==id);this.emit();
  }
  seek(seconds: number) { if (!this.allowed) return; if (Number.isFinite(seconds) && Number.isFinite(this.audio.duration) && this.audio.duration > 0) { this.audio.currentTime = Math.max(0, Math.min(seconds, this.audio.duration)); this.emit(); } }
}
