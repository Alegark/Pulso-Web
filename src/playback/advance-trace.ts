const key='pulso-web:advance-trace:v1';
const limit=64;
const codes=[
 'visible','hidden','pagehide','pagehide-persisted','pageshow-persisted',
 'lock-acquired','lock-occupied','lock-lost','lock-retry','lock-cede-start','lock-cede','lock-cede-cancelled','lock-hide','lock-restore-failed',
 'idb-blocked','idb-versionchange','idb-version-incompatible','idb-connection-closed','sw-idb-revalidated',
 'sw-403','sw-404','sw-409','sw-416','sw-503','sw-stream-failed',
 'ended','playing-after-ended','ended-deferred','ended-resumed','discarded-ended','discarded-select','discarded-play',
 'discarded-media-action','prewarm-started','prewarm-retried','prewarm-ready','prewarm-failed',
 'prewarm-used-pending','prewarm-used-ready','prewarm-unused','play-denied','play-aborted','play-rejected',
 'retry-canplay','retry-visible','retry-media-session','retry-control','reload-stalled','reload-media-error',
 'skip-stalled','skip-media-error','recovery-exhausted',
] as const;
type TraceCode=typeof codes[number];
export type AdvanceTrace=(code:TraceCode,ms?:number)=>void;
type TraceEntry=readonly [TraceCode,number?];
const known=new Set<string>(codes);
const validDuration=(value:unknown):value is number=>typeof value==='number'&&Number.isInteger(value)&&value>=0&&value<=86400000;
const validEntry=(value:unknown):value is TraceEntry=>Array.isArray(value)&&known.has(value[0])&&
 (value.length===1||value.length===2&&value[0]==='playing-after-ended'&&validDuration(value[1]));

export function createAdvanceTrace(storage:Pick<Storage,'getItem'|'setItem'|'removeItem'>){
 let enabled=false,entries:readonly TraceEntry[]=[];
 try{
  const raw=storage.getItem(key);
  if(raw&&raw.length<=8192){const value:unknown=JSON.parse(raw);if(Array.isArray(value))entries=value.filter(validEntry).slice(-limit);}
 }catch{/* Storage can be unavailable in private contexts. */}
 const listeners=new Set<()=>void>();
 const notify=()=>{for(const listener of listeners)listener();};
 const record:AdvanceTrace=(code,ms)=>{
  if(!enabled||!known.has(code))return;
  const elapsed=ms===undefined?undefined:Math.min(86400000,Math.max(0,Math.round(ms)));
  const entry:TraceEntry=code==='playing-after-ended'&&validDuration(elapsed)?[code,elapsed]:[code];
  entries=[...entries.slice(1-limit),entry];
  try{storage.setItem(key,JSON.stringify(entries));}catch{/* Keep the in-memory trace usable. */}
  notify();
 };
 return {record,getSnapshot:()=>entries,subscribe(listener:()=>void){listeners.add(listener);return()=>{listeners.delete(listener);};},
  clear(){entries=[];try{storage.removeItem(key);}catch{/* Best effort. */}notify();},
  setEnabled(value:boolean){enabled=value;},get enabled(){return enabled;}};
}

export type AdvanceTraceStore=ReturnType<typeof createAdvanceTrace>;
export type MediaTraceCode='sw-403'|'sw-404'|'sw-409'|'sw-416'|'sw-503'|'sw-stream-failed'|'sw-idb-revalidated';
