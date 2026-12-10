import React from 'react';

/** A failed deferred chunk (for example after an update with no network) must not unmount the whole app. */
export class DeferredBoundary extends React.Component<{children?:React.ReactNode;onFail?:()=>void},{failed:boolean}>{
 state={failed:false};
 static getDerivedStateFromError(){return {failed:true};}
 componentDidCatch(){/* The empty slot is the presentation; reopening the app retries the import. `onFail` lets the caller stop waiting for it. */try{this.props.onFail?.();}catch{/* the slot stays empty */}}
 render(){return this.state.failed?null:this.props.children;}
}
/** Suspense with an empty fallback inside an error boundary that leaves an empty slot. */
export function Deferred({children,onFail}:{children?:React.ReactNode;onFail?:()=>void}){
 return <DeferredBoundary onFail={onFail}><React.Suspense fallback={null}>{children}</React.Suspense></DeferredBoundary>;
}
const loaders:(()=>Promise<unknown>)[]=[];
/** React.lazy that also registers its loader so every chunk can be fetched once the app is idle. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function deferred<T extends React.ComponentType<any>>(load:()=>Promise<{default:T}>){
 loaders.push(load);
 return React.lazy(load);
}
export function registerDeferredLoader<T>(load:()=>Promise<T>){loaders.push(load);return load;}
/** Fetches every deferred chunk without waiting for it; failures are ignored (offline, retried on the next open). */
export function preloadDeferred(){for(const load of loaders)void Promise.resolve().then(load).catch(()=>{});}
export function preloadDeferredWhenIdle(){
 const run=()=>preloadDeferred();
 const start=()=>{const idle=(globalThis as {requestIdleCallback?:(fn:()=>void,o?:{timeout:number})=>number}).requestIdleCallback;if(idle)idle(run,{timeout:5000});else setTimeout(run,3000);};
 if(document.readyState==='complete')start();else window.addEventListener('load',start,{once:true});
}
