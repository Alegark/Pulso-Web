import type {State} from './player';

export function mediaSessionPlaybackState(state:State,activeIntent:boolean,hasCurrent:boolean):MediaSessionPlaybackState {
 if(!hasCurrent)return 'none';
 if(state==='playing'||(activeIntent&&(state==='loading'||state==='buffering')))return 'playing';
 return 'paused';
}

export function syncMediaSessionPosition(mediaSession:MediaSession|undefined,duration:number,position:number,playbackRate:number,hasCurrent:boolean):boolean {
 if(typeof mediaSession?.setPositionState!=='function')return false;
 try{
  if(!hasCurrent||!Number.isFinite(duration)||duration<=0){mediaSession.setPositionState();return false;}
  const clamped=Number.isFinite(position)?Math.max(0,Math.min(position,duration)):0;
  const rate=Number.isFinite(playbackRate)&&playbackRate>0?playbackRate:1;
  mediaSession.setPositionState({duration,playbackRate:rate,position:clamped});
  return true;
 }catch{return false;/* Media Session is optional and browser controlled. */}
}

type BoundAction='play'|'pause'|'nexttrack'|'previoustrack'|'seekto';
const actions:readonly BoundAction[]=['play','pause','nexttrack','previoustrack','seekto'];

export function bindMediaSessionHandlers(mediaSession:MediaSession|undefined,handlers:Partial<Record<'play'|'pause'|'nexttrack'|'previoustrack'|'seekto',MediaSessionActionHandler>>):void {
 if(!mediaSession)return;
 for(const action of ['seekbackward','seekforward'] as const){try{mediaSession.setActionHandler(action,null);}catch{/* Unsupported action. */}}
 for(const action of actions){try{mediaSession.setActionHandler(action,handlers[action]??null);}catch{/* Unsupported action. */}}
}

export function clearMediaSessionState(mediaSession:MediaSession|undefined):void {
 if(!mediaSession)return;
 try{mediaSession.metadata=null;}catch{/* Optional property. */}
 try{mediaSession.playbackState='none';}catch{/* Optional property. */}
 if(typeof mediaSession.setPositionState==='function')try{mediaSession.setPositionState();}catch{/* Optional API. */}
 for(const action of ['play','pause','nexttrack','previoustrack','seekto','seekbackward','seekforward'] as const){
  try{mediaSession.setActionHandler(action,null);}catch{/* Unsupported action. */}
 }
}
