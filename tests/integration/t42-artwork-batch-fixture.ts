import {openDatabase,closeDatabase} from '../../src/storage/database';
import {registerDatabaseRealmHost} from '../../src/storage/database-realms';
import {readArtworkStates} from '../../src/library/artwork';
import {PlayerArtworkCache} from '../../src/library/player-artwork-cache';
registerDatabaseRealmHost({capture:(_kind,current)=>current()?{current,onLifecycle:()=>{},end:()=>{}}:null});
export async function checkBatch(){
 const ids=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222'];
 const assets=['33333333-3333-4333-8333-333333333333','44444444-4444-4444-8444-444444444444'];const hash='a'.repeat(64);
 const db=await openDatabase();try{const tx=db.transaction(['tracks','assets','settings'],'readwrite');
  ids.forEach((id,i)=>{tx.objectStore('tracks').put({id,assetId:assets[i]},id);tx.objectStore('assets').put({id:assets[i],namespace:'local',storageKey:assets[i],bytes:1,sha256:hash,mime:'audio/wav',chunks:1,state:'complete',revision:1,chunkSize:65536,retention:'kept',backend:'idb'},assets[i]);tx.objectStore('settings').put({version:1,trackId:id,assetId:assets[i],audioSha256:hash,provenance:'manual',manual:true,updatedAt:'2026-01-01T00:00:00.000Z',revision:1,state:i?'omitted':'ready'},'artwork:v1:'+id);});
  await new Promise<void>((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error);});
 }finally{closeDatabase(db);}
 const states=await readArtworkStates(ids);const cache=new PlayerArtworkCache();let a=0,b=0;cache.subscribeKey('a',()=>a++);cache.subscribeKey('b',()=>b++);
 cache.set('a',{blob:new Blob(['x']),album:'A'} as never);const notifications=[a,b];cache.retire();return {states:ids.map(id=>states.get(id)),notifications};
}
