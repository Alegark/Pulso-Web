import {RateLimited,rateLimitedMessage} from '../http/rate-limit.mjs';
import {readBoundedJson} from './bounded-body.mjs';
import {LibraryDocumentError,validateAccountLibrary,mergeAccountLibraries,type AccountLibraryDocument} from './library-document.mjs';
export interface AccountLibraryRemote {accountId:string;revision:number|null;document:AccountLibraryDocument}
export interface LibrarySyncHost {
 read(id:string,current:()=>boolean):Promise<{document:AccountLibraryDocument;base:AccountLibraryDocument;baseRevision?:number|null}>;
 apply(id:string,sent:AccountLibraryDocument,cloud:AccountLibraryDocument,current:()=>boolean,remoteRevision?:number|null):Promise<boolean|void|{changed:boolean;needsSync:boolean}>;
 remote(id:string,signal:AbortSignal):Promise<AccountLibraryRemote>;
 save(id:string,revision:number|null,document:AccountLibraryDocument,signal:AbortSignal):Promise<AccountLibraryRemote>;
 ready():boolean;changed():void;
}
export class LibrarySyncConflict extends Error{}
export class LibrarySyncAuthError extends Error{}
export type LibrarySyncReason='ok'|'noop'|'empty-remote-regression'|'stale-revision'|'http-401'|'http-5xx'|'network'|'conflict'|'rate-limited'|'offline'|'too-large'|'invalid'|'reload-required';
export interface LibrarySyncDiagnostics {
 readonly lastRevision:number|null;
 readonly lastReason:LibrarySyncReason|null;
 readonly blockedEmptyCount:number;
}
class LibrarySyncHttpError extends Error {
 readonly status:number;
 constructor(status:number){super('library-http');this.status=status;}
}
export class LibraryRevisionRegression extends Error {
 readonly reason:'empty-remote-regression'|'stale-revision';
 constructor(reason:LibraryRevisionRegression['reason']){super(reason);this.reason=reason;}
}
class UnrecognizedLibrary extends Error{}
/** A local operation closed the admission gate or held the writer lock: try again soon, without counting a failure. */
export class LibrarySyncDeferred extends Error{constructor(){super('sync-deferred');}}
const visibleFailureThreshold=2;
export const librarySyncMessage={idle:'Biblioteca guardada en este dispositivo.',syncing:'Sincronizando biblioteca…',saved:'Biblioteca sincronizada con tu cuenta.',pending:'Cambios guardados en este dispositivo. Se sincronizarán al recuperar la conexión.',conflict:'La biblioteca cambió en otro dispositivo. Pulsa Sincronizar para combinar los cambios.',unavailable:'No pudimos sincronizar. Tus datos locales se conservan.',rateLimited:rateLimitedMessage+' Tus cambios siguen guardados en este dispositivo.',tooLarge:'La biblioteca supera el límite de sincronización. Quita elementos de la biblioteca o de tus listas para volver a sincronizar.',invalid:'Algunos datos de la biblioteca no se pueden sincronizar. Tus cambios siguen guardados en este dispositivo.',reloadRequired:'Esta versión de Pulso no reconoce la biblioteca de tu cuenta. Recarga la app para volver a sincronizar.'};
const pollMs=20*60_000,debounceMs=700;
const offline=()=>typeof navigator!=='undefined'&&navigator.onLine===false;
const visible=()=>typeof document==='undefined'||document.visibilityState==='visible';

export function createLibrarySync(host:LibrarySyncHost){
 let account:string|null=null,epoch=0,run:Promise<void>|null=null,abort:AbortController|null=null;
 let timer:ReturnType<typeof setTimeout>|null=null,poll:ReturnType<typeof setInterval>|null=null;
 let queued=false,failures=0,retryAt=0,readinessRetries=0;
 let status:keyof typeof librarySyncMessage='idle';const listeners=new Set<()=>void>();
 let lastRevision:number|null=null,lastReason:LibrarySyncReason|null=null,blockedEmptyCount=0;
 let diagnostics:LibrarySyncDiagnostics=Object.freeze({lastRevision,lastReason,blockedEmptyCount});
 const publish=(s:keyof typeof librarySyncMessage)=>{
  status=s;
  if(diagnostics.lastRevision!==lastRevision||diagnostics.lastReason!==lastReason||diagnostics.blockedEmptyCount!==blockedEmptyCount){
   diagnostics=Object.freeze({lastRevision,lastReason,blockedEmptyCount});
  }
  for(const fn of listeners)fn();
 };
 const rejected=()=>status==='tooLarge'||status==='invalid';
 function clearTimer(){if(timer!==null)clearTimeout(timer);timer=null;}
 function schedule(delay=debounceMs){
  clearTimer();
  if(!account||run||rejected()||status==='reloadRequired'||!visible()||offline())return;
  timer=setTimeout(()=>{
   timer=null;
   if(!visible()||offline())return;
   if(host.ready()){readinessRetries=0;void sync();}
   else schedule([1000,2500,5000][Math.min(readinessRetries++,2)]);
  },Math.max(delay,retryAt-Date.now()));
 }
 async function sync(){
  if(run)return run;
  if(!account||rejected()||status==='reloadRequired'||!host.ready()||Date.now()<retryAt)return;
  if(offline()){lastReason='offline';publish('pending');return;}
  clearTimer();queued=false;readinessRetries=0;
  const id=account,generation=epoch;abort=new AbortController();const signal=abort.signal;
  const sameAccount=()=>generation===epoch&&!signal.aborted;
  const current=()=>sameAccount()&&host.ready();publish('syncing');
  run=(async()=>{try{
   const {document:local,base,baseRevision=null}=await host.read(id,current);if(!current())return;
   if(baseRevision!==null&&(lastRevision===null||baseRevision>lastRevision))lastRevision=baseRevision;
   const remote=await host.remote(id,signal);if(!sameAccount())return;if(remote.accountId!==id)throw Error('account');
   const hadSyncedData=baseRevision!==null||base.tracks.length>0||base.playlists.length>0;
   if(hadSyncedData&&remote.revision===null)throw new LibraryRevisionRegression('empty-remote-regression');
   if(baseRevision!==null&&remote.revision!==null&&remote.revision<baseRevision)throw new LibraryRevisionRegression('stale-revision');
   if(remote.revision!==null&&remote.revision===baseRevision&&JSON.stringify(local)===JSON.stringify(base)){
    lastRevision=remote.revision;lastReason='noop';failures=0;retryAt=0;publish('saved');return;
   }
   const merged=mergeAccountLibraries(base,local,remote.document);
   const next=JSON.stringify(merged)===JSON.stringify(remote.document)?remote:await host.save(id,remote.revision,merged,signal);
   if(!sameAccount())return;if(next.accountId!==id||JSON.stringify(next.document)!==JSON.stringify(merged))throw Error('response');
   if(!current())return;
   const result=await host.apply(id,local,next.document,current,next.revision);if(!sameAccount())return;
   if(next.revision!==null)lastRevision=next.revision;
   lastReason='ok';failures=0;retryAt=0;publish('saved');if(typeof result==='object'&&result.needsSync)queued=true;if(typeof result==='object'?result.changed:result!==false)host.changed();
  }catch(error){
   if(!sameAccount())return;
   if(error instanceof UnrecognizedLibrary){
    lastReason='reload-required';publish('reloadRequired');
   }else if(error instanceof LibraryDocumentError){
    const tooLarge=error.code==='LIBRARY_TOO_LARGE';
    lastReason=tooLarge?'too-large':'invalid';publish(tooLarge?'tooLarge':'invalid');
   }else if(error instanceof RateLimited){
    lastReason='rate-limited';retryAt=Date.now()+error.retryAfterMs;publish('rateLimited');
   }else if(error instanceof LibrarySyncDeferred){
    queued=true;readinessRetries=0;
   }else if(!(error instanceof LibraryRevisionRegression)&&offline()){
    lastReason='offline';retryAt=0;publish('pending');
   }else{
    retryAt=Date.now()+Math.min(60_000*2**failures,pollMs);
    failures=Math.min(failures+1,5);
    if(error instanceof LibraryRevisionRegression){
     blockedEmptyCount++;
     lastReason=error.reason;
    }else if(error instanceof LibrarySyncConflict)lastReason='conflict';
    else if(error instanceof LibrarySyncAuthError)lastReason='http-401';
    else if(error instanceof LibrarySyncHttpError&&error.status>=500)lastReason='http-5xx';
    else lastReason='network';
    // Network, 5xx and 401 only warn after consecutive real failures; the first one retries quietly.
    const real=lastReason==='network'||lastReason==='http-5xx'||lastReason==='http-401';
    if(real&&failures<visibleFailureThreshold){queued=true;publish('idle');}
    else publish(lastReason==='conflict'?'conflict':'unavailable');
   }
  }})().finally(()=>{
   run=null;
   if(queued&&rejected())publish('idle');
   if(status==='syncing'){queued=true;publish('idle');}
   if(queued||retryAt!==0)schedule();
  });
  return run;
 }
 function nudge(){
  const pendingRetry=status==='pending'||retryAt!==0&&(status==='unavailable'||status==='conflict'||status==='rateLimited');
  if(!account||run||(!queued&&!pendingRetry)||rejected()||status==='reloadRequired'||!visible()||offline())return;
  if(Date.now()<retryAt){schedule();return;}
  if(host.ready()){readinessRetries=0;void sync();}
  else schedule();
 }
 return {getSnapshot:()=>status,getDiagnostics:()=>diagnostics,subscribe(fn:()=>void){listeners.add(fn);return()=>{listeners.delete(fn);};},
  account(id:string|null){
   if(id===account)return;
   account=id;lastRevision=null;lastReason=null;blockedEmptyCount=0;readinessRetries=0;epoch++;abort?.abort();failures=0;retryAt=0;queued=id!==null;publish('idle');schedule();
  },
  changed(){if(!account)return;queued=true;if(rejected())publish('idle');schedule();},
  retry(){if(status==='conflict'||status==='unavailable'||failures>0)retryAt=0;return sync();},
  startPolling(){if(poll===null)poll=setInterval(()=>{if(visible())void sync();},pollMs);},
  nudge,
  sessionConfirmed(){
   if(lastReason==='http-401'&&(status==='unavailable'||failures>0)){
    retryAt=0;failures=0;queued=true;
   }
   nudge();
  },
  sync,
  dispose(){account=null;epoch++;abort?.abort();clearTimer();if(poll!==null)clearInterval(poll);poll=null;listeners.clear();},
 };
}
export async function accountLibraryRequest(id:string,signal:AbortSignal,update?:{revision:number|null;document:AccountLibraryDocument},fetcher:typeof fetch=fetch):Promise<AccountLibraryRemote>{
 const abort=new AbortController(),stop=()=>abort.abort();signal.addEventListener('abort',stop,{once:true});if(signal.aborted)stop();const timer=setTimeout(stop,18000);
 try{
  const response=await fetcher('/api/account-library',{method:update?'PUT':'GET',credentials:'same-origin',cache:'no-store',signal:abort.signal,headers:update?{'Content-Type':'application/json'}:undefined,body:update?JSON.stringify({accountId:id,...update}):undefined});
  if(response.status===401)throw new LibrarySyncAuthError();
  if(response.status===429)throw new RateLimited(response);
  if(response.status===409)throw new LibrarySyncConflict();
  if(response.status===400||response.status===422){
   const problem=await readBoundedJson(response,1024,abort.signal) as {code?:unknown}|null;
   if(response.status===422&&problem?.code==='LIBRARY_UNRECOGNIZED')throw new UnrecognizedLibrary();
   if(response.status===400&&(problem?.code==='LIBRARY_TOO_LARGE'||problem?.code==='LIBRARY_INVALID'))throw new LibraryDocumentError('library-http',problem.code);
  }
  if(!response.ok)throw new LibrarySyncHttpError(response.status);
  const row=await readBoundedJson(response,2200000,abort.signal) as {accountId?:unknown;revision:number|null;document?:unknown}|null;
  if(!row||row.accountId!==id||row.revision!==null&&(!Number.isSafeInteger(row.revision)||row.revision<1))throw Error('response');
  try{return {accountId:id,revision:row.revision,document:validateAccountLibrary(row.document)};}
  catch(error){if(error instanceof LibraryDocumentError)throw new UnrecognizedLibrary();throw error;}
 }finally{clearTimeout(timer);signal.removeEventListener('abort',stop);}
}
