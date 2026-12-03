import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fixtures} from '../../src/fixtures';

test('B04 SW revalida el esquema existente tras el cierre anormal de IndexedDB',async()=>{
 const asset=fixtures[0],bytes=new Uint8Array(await readFile('public'+asset.file));
 const origin='http://localhost',token=crypto.randomUUID(),proof=`pulso-web:local:owner:${crypto.randomUUID()}`;
 const client={id:'sw-client',url:origin,postMessage(){}};
 const lockClientId='lock-client';
 const records:Record<string,unknown>={tickets:{namespace:'local',assetId:asset.id,owner:client.id,ownerProof:proof,lockClientId},
  assets:{id:asset.id,namespace:'local',storageKey:crypto.randomUUID(),mime:asset.mime,bytes:asset.bytes,sha256:asset.sha256,chunks:1,state:'complete',revision:1},chunks:bytes};
 let transport:((event:unknown)=>void)|undefined,closeNext=false,opens=0,versionChange:()=>void=()=>{};
 const descriptors=new Map<string,PropertyDescriptor|undefined>();
 function setGlobal(key:string,value:unknown){descriptors.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{value,configurable:true});}
 setGlobal('SHELL_FILES',[]);
 setGlobal('self',{location:{origin},clients:{get:async()=>client},navigator:{locks:{query:async()=>({held:[
  {name:proof,clientId:lockClientId,mode:'exclusive'},{name:'pulso-web:local:playback',clientId:lockClientId,mode:'exclusive'}]})}},
  addEventListener(type:string,handler:(event:unknown)=>void){if(type==='fetch')transport=handler;}});
 setGlobal('indexedDB',{open(){
  opens++;
  const connection=Object.assign(new EventTarget(),{close(){},onversionchange:()=>{},transaction(store:string){
   const tx=Object.assign(new EventTarget(),{oncomplete:()=>{},onabort:()=>{},abort(){tx.onabort();tx.dispatchEvent(new Event('abort'));},objectStore:()=>({get(){
    const req={result:records[store],onsuccess:()=>{}};
    queueMicrotask(()=>{
     if(closeNext){closeNext=false;connection.dispatchEvent(new Event('close'));}
     req.onsuccess();tx.oncomplete();tx.dispatchEvent(new Event('complete'));
    });
    return req;
   }})});
   return tx;
  }});
  versionChange=()=>connection.onversionchange();
  const req={result:connection,onsuccess:()=>{}};queueMicrotask(()=>req.onsuccess());return req;
 }});
 try{
  await import('../../src/service-worker/sw');
  const read=()=>new Promise<Response>(resolve=>transport!({request:new Request(`${origin}/_pulso/media/${token}`,{headers:{Range:'bytes=1-2'}}),clientId:client.id,respondWith:resolve}));
  closeNext=true;assert.equal((await read()).status,503);
  const recovered=await read();assert.equal(recovered.status,206);
  assert.deepEqual(new Uint8Array(await recovered.arrayBuffer()),bytes.slice(1,3));
  assert.equal(opens,4,'one failed open, the revalidation pair and the new media request');
  versionChange();const last=opens;
  assert.equal((await read()).status,503);assert.equal(opens,last);
 }finally{
  for(const [key,descriptor] of descriptors){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else Reflect.deleteProperty(globalThis,key);}
 }
});
