import {useEffect,useState} from 'react';
import {ErrorBubble,type ErrorNotice} from './ErrorBubble';

export interface PlaybackNoticeInput {
  /** Player state and message; only the "error" state, or the pending tap, is visible. */
  playerState: string;
  playerError: string;
  /** Message from the continuous-playback controller when it gave up preparing the next song. */
  continuousError: string|null;
  /** Failure preparing a queue the user asked for. */
  queueFailure: string|null;
  /** An action the user asked for (favorite, playlist) that could not be saved. */
  saveFailure?: string|null;
}

const QUEUE_FAILURE_TITLE='No se pudo preparar la cola';
export const SAVE_FAILURE_TITLE='No se pudo guardar';
const TAP_TO_CONTINUE:ErrorNotice={title:'Falta un toque',message:'Toca Reproducir para continuar.'};

/**
 * Only two kinds of message deserve to be seen on screen: a failure that stopped playback
 * or the preparation of a queue or song, and the pending "tap Play" action.
 * Every informational state stays in the screen-reader regions.
 */
export function visiblePlaybackNotice(input:PlaybackNoticeInput):ErrorNotice|null {
  const {playerState,playerError,continuousError,queueFailure,saveFailure}=input;
  if(playerError&&/Toca Reproducir|esperando permiso para continuar/.test(playerError))return TAP_TO_CONTINUE;
  if(playerState==='error'&&playerError)return {title:'La reproducción se detuvo',message:playerError};
  if(continuousError)return {title:'No se pudo continuar',message:continuousError};
  if(saveFailure)return {title:SAVE_FAILURE_TITLE,message:saveFailure};
  // Lowest priority, and stale once playback is running: it must never hide newer notices.
  if(queueFailure&&playerState!=='playing')return {title:QUEUE_FAILURE_TITLE,message:queueFailure};
  return null;
}

/**
 * Holds the failure of a queue the user asked for. It is cleared as soon as the player plays
 * (the failure is stale) or the user closes the notice, so a later pause never brings it back.
 */
export function createQueueFailureNotice(){
  let message:string|null=null;
  return {
    get message(){return message;},
    fail(text:string){message=text;},
    clear(){message=null;},
    observePlayerState(state:string){if(state==='playing')message=null;},
    /** Returns true when the closed notice was this failure. */
    dismissed(notice:ErrorNotice|null){if(message!==null&&notice?.title===QUEUE_FAILURE_TITLE){message=null;return true;}return false;},
  };
}

/** Holds the message of a user action that could not be saved; closed by the notice itself, never informational. */
export function createSaveFailureNotice(){
  let message:string|null=null;
  return {
    get message(){return message;},
    fail(text:string){message=text;},
    clear(){message=null;},
    dismissed(notice:ErrorNotice|null){if(message!==null&&notice?.title===SAVE_FAILURE_TITLE){message=null;return true;}return false;},
  };
}

function dockHeight():number {
  if(typeof document==='undefined')return 0;
  const read=(name:string)=>{const value=parseFloat(document.documentElement.style.getPropertyValue(name));return Number.isFinite(value)?value:0;};
  return read('--nav-height')+read('--mini-height');
}

/** Discreet visible notice: closes by itself or when tapped, and sits above the player controls, or at the top while the full player is open. */
export function PlaybackNotice({notice,autoDismissMs=8000,top=false,onDismiss}:{notice:ErrorNotice|null;autoDismissMs?:number;top?:boolean;onDismiss?:(notice:ErrorNotice)=>void}) {
  const key=notice?notice.title+'\u0001'+notice.message:null;
  const [dismissed,setDismissed]=useState<string|null>(null);
  useEffect(()=>{
    if(key===null){setDismissed(null);return;}
    if(key===dismissed)return;
    const timer=setTimeout(()=>{setDismissed(key);if(notice)onDismiss?.(notice);},autoDismissMs);
    return()=>clearTimeout(timer);
  },[key,dismissed,autoDismissMs]);
  if(!notice||key===dismissed)return null;
  return <ErrorBubble notice={notice} dismissOnTap bottomOffset={top?0:dockHeight()} placement={top?'top':'bottom'} onDismiss={()=>{setDismissed(key);onDismiss?.(notice);}}/>;
}
