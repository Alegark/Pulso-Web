import {AppFailure,makeFailure} from '../errors/app-failure';
import {sourceUUID} from './local-source-protocol';

export const playbackLock='pulso-web:local:playback';
export const bindingLockPrefix=playbackLock+':bind:';

export function bindPlaybackOwner(controller:ServiceWorker,ownerProof:string,current:()=>boolean):Promise<void>{
 const failure=()=>AppFailure.create(makeFailure('transport','internal','owner-unavailable','none'));
 const valid=()=>{try{return controller===navigator.serviceWorker.controller&&current();}catch{return false;}};
 return new Promise((resolve,reject)=>{
  const channel=new MessageChannel();
  let release:(()=>void)|undefined,finished=false;
  const finish=(ok=false)=>{
   if(finished)return;
   finished=true;clearTimeout(timer);release?.();channel.port1.close();channel.port2.close();
   if(ok)resolve();else reject(failure());
  };
  const timer=setTimeout(finish,5000);
  channel.port1.onmessage=event=>{
   const message=event.data;
   if(!valid()||!sourceUUID(message?.nonce)||!navigator.locks){finish();return;}
   channel.port1.onmessage=reply=>finish(reply.data?.bound===true&&!!release&&valid());
   void navigator.locks.request(bindingLockPrefix+message.nonce,{ifAvailable:true},async lock=>{
    if(!lock||finished||!valid()){finish();return;}
    const held=new Promise<void>(resolveHeld=>{release=resolveHeld;});
    try{channel.port1.postMessage({confirm:true});}catch{finish();}
    await held;
   }).catch(()=>finish());
  };
  try{controller.postMessage({version:1,type:'bind-playback-owner',ownerProof},[channel.port2]);}
  catch{finish();}
 });
}
