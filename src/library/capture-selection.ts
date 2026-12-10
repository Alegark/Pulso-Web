import type {SongPlaybackAttempt} from './selected-song';

type Capture<A extends unknown[]=[]>=(...args:A)=>SongPlaybackAttempt|null;
export type CaptureSource={capture?:Capture;capturePlay?:Capture;captureBatch?:Capture<[recoverPending?:boolean]>};
/** Chooses the capturer for a download request. Play requests take no arguments, so
 * `captureSongPlayback`'s first parameter (`purpose`) keeps its 'playback' default
 * instead of receiving the `restore` boolean. */
export function pickCapture(p:CaptureSource,play:boolean|undefined,saveOnly:boolean|undefined,restore:boolean):SongPlaybackAttempt|null|undefined{
 return play?(saveOnly?p.capture?.():p.capturePlay?.()):p.captureBatch?p.captureBatch(restore):p.capture?.();
}

/** A play request that ended without reaching playback drops the pending playlist context it left behind. */
let abandonHandler:(()=>void)|undefined;
export function setPlayAbandonedHandler(handler:(()=>void)|undefined){abandonHandler=handler;}
export function notifyPlayAbandoned(){abandonHandler?.();}
/** Called when a download request settles: a play request that never reached `attempt.play` clears the context it left. */
export function settlePlayRequest(request:{id:string;play?:boolean},reached:Set<string>,saveOnly:boolean,automatic:boolean){
 const played=reached.delete(request.id);
 if(request.play&&!played&&!saveOnly&&!automatic)notifyPlayAbandoned();
}
/** A request still parked (waiting for Telegram to start) keeps its playlist context: it settles when it runs again or is dropped. */
export function settleUnlessParked(request:{id:string;play?:boolean},parkedId:string|undefined,reached:Set<string>,saveOnly:boolean,automatic:boolean){
 if(parkedId!==request.id)settlePlayRequest(request,reached,saveOnly,automatic);
}
