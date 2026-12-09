export type Row={key:IDBValidKey;value:unknown};
function compareKey(a:IDBValidKey,b:IDBValidKey):number{
 if(Array.isArray(a)&&Array.isArray(b)){
  for(let i=0;i<Math.min(a.length,b.length);i++){const part=compareKey(a[i],b[i]);if(part)return part;}
  return Math.sign(a.length-b.length);
 }
 if(typeof a==='number'&&typeof b==='number')return Math.sign(a-b);
 if(typeof a==='string'&&typeof b==='string')return a<b?-1:a>b?1:0;
 return JSON.stringify(a)<JSON.stringify(b)?-1:JSON.stringify(a)>JSON.stringify(b)?1:0;
}
export function installDatabase(rows:{tracks:Row[];playlists:Row[];settings:Row[]}){
 const calls:string[]=[];
 const keyOf=(key:IDBValidKey)=>JSON.stringify(key);
 const rangeMatches=(key:IDBValidKey,range?:{lower:IDBValidKey;upper:IDBValidKey})=>!range||compareKey(key,range.lower)>=0&&compareKey(key,range.upper)<=0;
 const schedule=(tx:{oncomplete?:()=>void})=>setTimeout(()=>tx.oncomplete?.(),5);
 const requestFor=(tx:{oncomplete?:()=>void},action:()=>unknown)=>{
  const req:{result?:unknown;onsuccess?:()=>void;onerror?:()=>void;error?:DOMException|null}={};
  queueMicrotask(()=>{try{req.result=action();req.onsuccess?.();schedule(tx);}catch(error){req.error=error as DOMException;req.onerror?.();}});
  return req;
 };
 const db={
  transaction:(_stores:string|string[],_mode?:IDBTransactionMode)=>{
   const tx:{oncomplete?:()=>void;onabort?:()=>void;addEventListener:()=>void;abort:()=>void;objectStore:(name:string)=>unknown}={
    addEventListener:()=>{},abort(){setTimeout(()=>this.onabort?.(),0);},
    objectStore(name){
     const bucket=rows[name as keyof typeof rows];
     return {
      get(key:IDBValidKey){calls.push(`${name}.get`);return requestFor(tx,()=>bucket.find(row=>keyOf(row.key)===keyOf(key))?.value);},
      getAll(query?:{lower:IDBValidKey;upper:IDBValidKey}){calls.push(`${name}.getAll`);return requestFor(tx,()=>bucket.filter(row=>rangeMatches(row.key,query)).sort((a,b)=>compareKey(a.key,b.key)).map(row=>row.value));},
      getAllKeys(query?:{lower:IDBValidKey;upper:IDBValidKey}){calls.push(`${name}.getAllKeys`);return requestFor(tx,()=>bucket.filter(row=>rangeMatches(row.key,query)).sort((a,b)=>compareKey(a.key,b.key)).map(row=>row.key));},
      put(value:unknown,key:IDBValidKey){calls.push(`${name}.put`);return requestFor(tx,()=>{const old=bucket.findIndex(row=>keyOf(row.key)===keyOf(key));if(old>=0)bucket[old]={key,value};else bucket.push({key,value});return key;});},
      add(value:unknown,key:IDBValidKey){calls.push(`${name}.add`);return requestFor(tx,()=>{if(bucket.some(row=>keyOf(row.key)===keyOf(key)))throw Error('ConstraintError');bucket.push({key,value});return key;});},
     };
    },
   };
   return tx;
  },close(){},addEventListener(){},
 };
 const idb={open:()=>{const req:{result?:unknown;onsuccess?:()=>void;onerror?:()=>void;onupgradeneeded?:()=>void;error?:DOMException|null}={};queueMicrotask(()=>{req.result=db;req.onsuccess?.();});return req;}};
 const previous={indexedDB:Object.getOwnPropertyDescriptor(globalThis,'indexedDB'),IDBKeyRange:Object.getOwnPropertyDescriptor(globalThis,'IDBKeyRange'),navigator:Object.getOwnPropertyDescriptor(globalThis,'navigator')};
 Object.defineProperty(globalThis,'indexedDB',{configurable:true,value:idb});
 Object.defineProperty(globalThis,'IDBKeyRange',{configurable:true,value:{bound:(lower:IDBValidKey,upper:IDBValidKey)=>({lower,upper})}});
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{locks:{request:(_name:string,callback:()=>Promise<unknown>)=>callback()}}});
 return {calls,restore(){for(const [name,descriptor] of Object.entries(previous)){if(descriptor)Object.defineProperty(globalThis,name,{...descriptor,configurable:true});else Reflect.deleteProperty(globalThis,name);}}};
}

