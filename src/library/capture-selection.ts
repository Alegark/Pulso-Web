import type {SongPlaybackAttempt} from './selected-song';

type Capture<A extends unknown[]=[]>=(...args:A)=>SongPlaybackAttempt|null;
export type CaptureSource={capture?:Capture;capturePlay?:Capture;captureBatch?:Capture<[recoverPending?:boolean]>};
/** Chooses the capturer for a download request. Play requests take no arguments, so
 * `captureSongPlayback`'s first parameter (`purpose`) keeps its 'playback' default
 * instead of receiving the `restore` boolean. */
export function pickCapture(p:CaptureSource,play:boolean|undefined,saveOnly:boolean|undefined,restore:boolean):SongPlaybackAttempt|null|undefined{
 return play?(saveOnly?p.capture?.():p.capturePlay?.()):p.captureBatch?p.captureBatch(restore):p.capture?.();
}
