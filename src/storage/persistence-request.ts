const KEY='pulso-storage-persist-requested';
export interface PersistenceRequestHost{
 storage?:Pick<StorageManager,'persist'|'persisted'>;
 flag?:{get():boolean;set():void};
}
let askedHere=false;
function browserFlag(){
 return {
  get:()=>{if(askedHere)return true;try{return localStorage.getItem(KEY)==='1';}catch{return false;}},
  set:()=>{askedHere=true;try{localStorage.setItem(KEY,'1');}catch{/* Without storage the request may repeat, which is harmless. */}},
 };
}
let inFlight=false;
/** Asks the browser once, after the first saved download on this device, not to evict site data.
 * Silent: no dialog or message. Later calls do nothing. */
export async function requestPersistenceOnce(host:PersistenceRequestHost={}):Promise<'requested'|'skipped'>{
 const flag=host.flag??browserFlag();
 const storage=host.storage??(typeof navigator!=='undefined'?navigator.storage:undefined);
 if(inFlight||flag.get()||typeof storage?.persist!=='function')return 'skipped';
 inFlight=true;
 try{
  if(typeof storage.persisted==='function'&&await storage.persisted()===true){flag.set();return 'skipped';}
  flag.set();
  await storage.persist();
  return 'requested';
 }catch{return 'skipped';}
 finally{inFlight=false;}
}
