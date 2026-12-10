import type {AccountUser} from './account-controller';

const cacheKey='pulso-account:confirmed-profile:v1',noticeKey='pulso-account:changed:v1';
type Store=Pick<Storage,'getItem'|'setItem'|'removeItem'>;
/** A local offline hint, never a credential or authority for an HTTP request. */
export function offlineAccountCache(store:Store,now=Date.now){
 return {
  save(user:AccountUser|null){try{if(!user){store.removeItem(cacheKey);return;}if(!Number.isFinite(user.expiresAt)||user.expiresAt!<=now()){store.removeItem(cacheKey);return;}store.setItem(cacheKey,JSON.stringify({version:1,user,until:Math.min(user.expiresAt!,now()+7*86400000)}));}catch{/* Browser storage may be unavailable. */}},
  read():AccountUser|null{try{const raw=store.getItem(cacheKey);if(!raw||raw.length>2048)return null;const value=JSON.parse(raw),u=value.user;if(value.version!==1||!Number.isFinite(value.until)||value.until<=now()||value.until>now()+7*86400000||!u||typeof u.id!=='string'||!u.id||u.id.length>100||typeof u.name!=='string'||u.name.length>200||typeof u.email!=='string'||u.email.length>254||typeof u.verified!=='boolean')return null;return {id:u.id,name:u.name,email:u.email,verified:u.verified,expiresAt:value.until};}catch{return null;}},
 };
}
const ownerKey='pulso-account:local-owner:v1';
/** Who owns the library already on this device. Public profile only (id and name): never an e-mail, a token or a session. */
export function localOwnerRecord(store:Store){
 return {
  read():{id:string;name:string}|null{try{const raw=store.getItem(ownerKey);if(!raw||raw.length>512)return null;const v=JSON.parse(raw);if(!v||v.version!==1||typeof v.id!=='string'||!v.id||v.id.length>100||typeof v.name!=='string'||v.name.length>200)return null;return {id:v.id,name:v.name};}catch{return null;}},
  save(owner:{id:string;name:string}){try{store.setItem(ownerKey,JSON.stringify({version:1,id:owner.id,name:owner.name}));}catch{/* Browser storage may be unavailable. */}},
  clear(){try{store.removeItem(ownerKey);}catch{/* Browser storage may be unavailable. */}},
 };
}
export function accountNotice(value:unknown):value is {version:1;type:'changed';source:string}{
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const v=value as Record<string,unknown>;return Object.keys(v).length===3&&v.version===1&&v.type==='changed'&&typeof v.source==='string'&&v.source.length>0&&v.source.length<=100;
}
export function coordinateAccountSessions(controller:{invalidate():void;load():Promise<void>},host:{window:Window;document:Document;channel:BroadcastChannel|null;store:Store|null;resumeCooldownMs?:number}){
 let live=true,lastResume=Date.now();const seen=new Set<string>();
 const remember=(id:string)=>{seen.add(id);if(seen.size>128)seen.delete(seen.values().next().value!);};
 const receive=(value:unknown)=>{if(live&&accountNotice(value)&&!seen.has(value.source)){remember(value.source);controller.invalidate();}};
 const message=(event:MessageEvent)=>receive(event.data);
 const storage=(event:StorageEvent)=>{if(event.key!==noticeKey||!event.newValue)return;try{receive(JSON.parse(event.newValue));}catch{/* Not an account hint. */}};
 const online=()=>{if(live)void controller.load();};
 const resume=()=>{if(!live||host.document.visibilityState==='hidden'||Date.now()-lastResume<(host.resumeCooldownMs??5*60_000))return;lastResume=Date.now();void controller.load();};
 host.channel?.addEventListener('message',message);host.window.addEventListener('storage',storage);host.window.addEventListener('focus',resume);host.window.addEventListener('pageshow',resume);host.window.addEventListener('online',online);
 // Visibility is only a session check, never playback or download permission.
 host.document.addEventListener('visibilitychange',resume);
 return {
  notify(){if(!live)return;const notice={version:1,type:'changed',source:crypto.randomUUID()};remember(notice.source);try{host.channel?.postMessage(notice);}catch{/* Storage/focus fallback. */}try{host.store?.setItem(noticeKey,JSON.stringify(notice));host.store?.removeItem(noticeKey);}catch{/* Focus still revalidates. */}},
  dispose(){live=false;host.channel?.removeEventListener('message',message);host.channel?.close();host.window.removeEventListener('storage',storage);host.window.removeEventListener('focus',resume);host.window.removeEventListener('pageshow',resume);host.window.removeEventListener('online',online);host.document.removeEventListener('visibilitychange',resume);},
 };
}
