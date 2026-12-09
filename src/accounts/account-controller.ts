import {rateLimitedMessage} from '../http/rate-limit.mjs';

export interface AccountUser { readonly id:string; readonly name:string; readonly email:string; readonly verified:boolean; readonly expiresAt?:number }
export interface AccountProvider {
 session():Promise<AccountUser|null>;
 signIn(email:string,password:string):Promise<void>;
 signUp(name:string,email:string,password:string):Promise<void>;
 google():Promise<void>;
 signOut():Promise<void>;
 requestReset(email:string):Promise<void>;
 reset(token:string,password:string):Promise<void>;
 verify(email:string,code:string):Promise<void>;
 resend(email:string):Promise<void>;
}
export type AccountStatus='initial'|'checking'|'disabled'|'signed-out'|'signed-in'|'offline'|'local'|'unavailable';
/** Only who owns the data already on this device: no e-mail, no token, no authority for any server request. */
export interface LocalOwner {readonly id:string;readonly name:string}
export interface LocalOwnerStore {read():LocalOwner|null;save(owner:LocalOwner):void;clear():void;active(id:string):Promise<boolean>}
export interface AccountState {readonly status:AccountStatus;readonly pending:boolean;readonly confirmed:boolean;readonly google:boolean;readonly turnstileSiteKey?:string;readonly user:AccountUser|null;readonly error:string|null}
export class AccountFailure extends Error {constructor(readonly code:string){super(code);}}
export function accountError(error:unknown):string {
 // Neon throws HTTP errors as well as returning {error}; its nested .error
 // retains the original Better Auth code. Never use either raw message.
 const record=error&&typeof error==='object'?error as {code?:unknown;error?:{code?:unknown}}:null;
 const value=error instanceof AccountFailure?error.code:record?.error?.code??record?.code;
 const code=typeof value==='string'&&value.length<=80?value.toUpperCase():'';
 if(['INVALID_EMAIL_OR_PASSWORD','INVALID_PASSWORD','USER_NOT_FOUND','INVALID_CREDENTIALS'].includes(code))return 'El correo o la contraseña no son correctos.';
 if(code==='EMAIL_NOT_VERIFIED')return 'Verifica tu correo antes de iniciar sesión.';
 if(code==='USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL'||code==='USER_ALREADY_EXISTS')return 'No se pudo crear la cuenta con ese correo. Prueba iniciar sesión o recuperar tu contraseña.';
 if(['RATE_LIMITED','TOO_MANY_REQUESTS','TOO_MANY_ATTEMPTS'].includes(code))return rateLimitedMessage;
 if(code==='TURNSTILE_REQUIRED')return 'Completa la verificación de seguridad para continuar.';
 if(code==='TURNSTILE_INVALID')return 'La verificación de seguridad ya no es válida. Completa una nueva.';
 if(code==='TURNSTILE_UNAVAILABLE')return 'No pudimos comprobar la verificación de seguridad. Inténtalo de nuevo.';
 if(code==='INVALID_TOKEN'||code==='TOKEN_EXPIRED')return 'El enlace ya no es válido. Solicita otro para recuperar tu contraseña.';
 if(code==='INVALID_OTP')return 'El código no es válido o ha caducado.';
 if(code==='DISABLED')return 'El acceso a cuentas todavía no está habilitado.';
 return 'No pudimos completar la conexión. Comprueba tu conexión e inténtalo de nuevo.';
}
export interface AccountHost {config():Promise<{enabled:boolean;google:boolean;turnstileSiteKey?:string}>;provider():Promise<AccountProvider>;initialSession?():AccountUser|null;offlineSession?():AccountUser|null;invalidateConfirmed?():void;confirmed?(user:AccountUser|null):void;localOwner?:LocalOwnerStore}
/** Only public profile data lives here. Passwords, codes and tokens are never
 * persisted, logged or passed to the music/Telegram controllers. */
export function createAccountController(host:AccountHost){
 let remembered:AccountUser|null=null;try{remembered=host.initialSession?.()??null;}catch{/* Unavailable local storage. */}
 let state:AccountState={status:remembered?(globalThis.navigator?.onLine===false?'offline':'signed-in'):'initial',pending:false,confirmed:false,google:false,user:remembered,error:null};
 let generation=0,provider:AccountProvider|null=null,loading:Promise<void>|null=null,refreshRequested=false,pendingAttempt:number|null=null;
 const listeners=new Set<()=>void>();
 const confirmedListeners=new Set<(user:AccountUser)=>void>();
 const publish=(next:AccountState)=>{const a=state.user,b=next.user;if(state.status===next.status&&state.pending===next.pending&&state.confirmed===next.confirmed&&state.google===next.google&&state.turnstileSiteKey===next.turnstileSiteKey&&state.error===next.error&&(a===b||!!a&&!!b&&a.id===b.id&&a.name===b.name&&a.email===b.email&&a.verified===b.verified&&a.expiresAt===b.expiresAt))return;state=next;for(const fn of listeners){try{fn();}catch{/* Observation cannot grant a session. */}}};
 const confirmed=(user:AccountUser|null)=>{try{host.confirmed?.(user);}catch{/* Optional local hint, never authority for the server. */}if(user){try{host.localOwner?.save({id:user.id,name:user.name});}catch{/* Optional local hint. */}}};
 /** The data of the last confirmed account, readable without a session, only while that account is the active library of this browser profile. */
 async function localUser():Promise<AccountUser|null>{
  try{const owner=host.localOwner?.read();if(!owner||!await host.localOwner!.active(owner.id))return null;return {id:owner.id,name:owner.name,email:'',verified:false};}catch{return null;}
 }
 function notifyConfirmed(user:AccountUser){
  for(const fn of confirmedListeners){try{fn(user);}catch{}}
 }
 function settled(attempt:number){
  if(pendingAttempt===attempt){pendingAttempt=null;if(state.pending)publish({...state,pending:false});}
  if(refreshRequested){refreshRequested=false;queueMicrotask(()=>{void load();});}
 }
 async function load(){
  if(state.pending)return;
  if(loading)return loading;
  const attempt=++generation;if(!state.user){pendingAttempt=attempt;publish({...state,status:'checking',pending:true,error:null});}
  loading=(async()=>{try{
   const config=await host.config();if(attempt!==generation)return;
   if(!config.enabled){confirmed(null);publish({status:'disabled',pending:false,confirmed:false,google:false,user:null,error:null});return;}
   provider??=await host.provider();const user=await provider.session();if(attempt!==generation)return;
   confirmed(user);
   const local=user?null:await localUser();if(attempt!==generation)return;
   publish({status:user?'signed-in':local?'local':'signed-out',pending:false,confirmed:!!user,google:config.google,turnstileSiteKey:config.turnstileSiteKey,user:user??local,error:null});
   if(user)notifyConfirmed(user);
  }catch(error){if(attempt===generation){let remembered:AccountUser|null=null;try{remembered=host.offlineSession?.()??null;}catch{/* Missing local hint. */}const current=state.status!=='local'&&state.user&&(state.user.expiresAt===undefined||state.user.expiresAt>Date.now())?state.user:null;const user=remembered??current;const local=user?null:await localUser();if(attempt!==generation)return;publish({...state,status:user?(globalThis.navigator?.onLine===false?'offline':current?'signed-in':'offline'):local?'local':'unavailable',pending:false,confirmed:state.confirmed&&state.user?.id===user?.id,user:user??local,error:user||local?null:accountError(error)});}}
  finally{loading=null;settled(attempt);}})();await loading;
 }
 async function perform(action:(p:AccountProvider)=>Promise<void>,refresh:boolean|'sign-out'=false):Promise<boolean>{
  if(state.pending||!['signed-in','signed-out','local'].includes(state.status))return false;
  const attempt=++generation;pendingAttempt=attempt;publish({...state,pending:true,error:null});
  try{if(!provider){const config=await host.config();if(attempt!==generation)return false;if(!config.enabled){confirmed(null);publish({status:'disabled',pending:false,confirmed:false,google:false,user:null,error:null});return false;}publish({...state,google:config.google,turnstileSiteKey:config.turnstileSiteKey});provider=await host.provider();if(attempt!==generation)return false;}await action(provider);if(attempt!==generation)return false;if(refresh==='sign-out'){try{host.localOwner?.clear();}catch{/* Local record only. */}}let user=state.user;
   if(refresh){try{user=await provider.session();}catch(error){if(refresh!=='sign-out')throw error;user=null;}}
   if(attempt!==generation)return false;
   if(refresh)confirmed(user);
   publish({...state,status:user?'signed-in':'signed-out',user,pending:false,confirmed:refresh?!!user:state.confirmed});
   if(refresh&&user)notifyConfirmed(user);
   return true;
  }catch(error){if(attempt===generation)publish({...state,pending:false,error:accountError(error)});return false;}
  finally{settled(attempt);}
 }
 return {
  getSnapshot:()=>state,
  subscribe(fn:()=>void){listeners.add(fn);return()=>{listeners.delete(fn);};},
  subscribeConfirmed(fn:(user:AccountUser)=>void){confirmedListeners.add(fn);return()=>{confirmedListeners.delete(fn);};},
  load,
  invalidate(){++generation;try{host.invalidateConfirmed?.();}catch{/* Local storage is optional. */}refreshRequested=state.pending||!!loading;publish({...state,user:null,status:'checking',confirmed:false});if(!state.pending&&!loading)void load();},
  signIn:(email:string,password:string)=>perform(p=>p.signIn(email,password),true),
  signUp:(name:string,email:string,password:string)=>perform(p=>p.signUp(name,email,password),true),
  google:()=>state.google?perform(p=>p.google()):Promise.resolve(false),
  /** In local mode the server may be unreachable: closing the session on this device must still work and forget the local owner. */
  async signOut(){
   if(state.status!=='local')return perform(p=>p.signOut(),'sign-out');
   if(state.pending)return false;
   const attempt=++generation;pendingAttempt=attempt;publish({...state,pending:true,error:null});
   try{try{provider??=await host.provider();await Promise.race([provider.signOut(),new Promise<void>((_,no)=>setTimeout(()=>no(Error('timeout')),5000))]);}catch{/* Offline or expired: the local record goes anyway. */}
    if(attempt!==generation)return false;
    try{host.localOwner?.clear();}catch{/* Local record only. */}
    confirmed(null);publish({...state,status:'signed-out',user:null,pending:false,confirmed:false,error:null});return true;
   }finally{settled(attempt);}
  },
  requestReset:(email:string)=>perform(p=>p.requestReset(email)),
  reset:(token:string,password:string)=>perform(p=>p.reset(token,password)),
  verify:(email:string,code:string)=>perform(p=>p.verify(email,code),true),
  resend:(email:string)=>perform(p=>p.resend(email)),
 };
}
