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
}

const TAP_TO_CONTINUE:ErrorNotice={title:'Falta un toque',message:'Toca Reproducir para continuar.'};

/**
 * Only two kinds of message deserve to be seen on screen: a failure that stopped playback
 * or the preparation of a queue or song, and the pending "tap Play" action.
 * Every informational state stays in the screen-reader regions.
 */
export function visiblePlaybackNotice(input:PlaybackNoticeInput):ErrorNotice|null {
  const {playerState,playerError,continuousError,queueFailure}=input;
  if(playerError&&/Toca Reproducir|esperando permiso para continuar/.test(playerError))return TAP_TO_CONTINUE;
  if(playerState==='error'&&playerError)return {title:'La reproducción se detuvo',message:playerError};
  if(continuousError)return {title:'No se pudo continuar',message:continuousError};
  // Lowest priority, and stale once playback is running: it must never hide newer notices.
  if(queueFailure&&playerState!=='playing')return {title:'No se pudo preparar la cola',message:queueFailure};
  return null;
}

function dockHeight():number {
  if(typeof document==='undefined')return 0;
  const read=(name:string)=>{const value=parseFloat(document.documentElement.style.getPropertyValue(name));return Number.isFinite(value)?value:0;};
  return read('--nav-height')+read('--mini-height');
}

/** Discreet visible notice: closes by itself or when tapped, and sits above the player controls, or at the top while the full player is open. */
export function PlaybackNotice({notice,autoDismissMs=8000,top=false}:{notice:ErrorNotice|null;autoDismissMs?:number;top?:boolean}) {
  const key=notice?notice.title+'\u0001'+notice.message:null;
  const [dismissed,setDismissed]=useState<string|null>(null);
  useEffect(()=>{
    if(key===null){setDismissed(null);return;}
    if(key===dismissed)return;
    const timer=setTimeout(()=>setDismissed(key),autoDismissMs);
    return()=>clearTimeout(timer);
  },[key,dismissed,autoDismissMs]);
  if(!notice||key===dismissed)return null;
  return <ErrorBubble notice={notice} dismissOnTap bottomOffset={top?0:dockHeight()} placement={top?'top':'bottom'} onDismiss={()=>setDismissed(key)}/>;
}
