import {after,before,describe,test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {build} from 'esbuild';
import {chromium,type Browser,type Page} from 'playwright-core';
import {chromiumPath,chromiumSkipReason} from '../../scripts/chromium-path.mjs';

// Run the production entry points with native IDB, Web Locks and React. Inject
// failures at the operation boundary and give every case its own browser context.
const fixture=`
import {PlayerArtworkCache} from './src/library/player-artwork-cache';
import {ArtworkPrefetcher} from './src/library/artwork-prefetch';
import {createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {openDatabase,closeDatabase,readRecord,writeRecord,committed} from './src/storage/database';
import {registerDatabaseRealmHost} from './src/storage/database-realms';
import {WRITER_LOCK} from './src/storage/asset-reader';
import * as removal from './src/library/local-copy-removal';
import {identityKey} from './src/library/local-copy-removal-snapshot';
import {journalKey,markerKey} from './src/library/local-copy-removal-contract';
import {previewCollectionRemoval,confirmCollectionRemoval} from './src/library/collection-removal';
import {ACTIVE_LIBRARY_ACCOUNT} from './src/accounts/library-local';
import {albumTrackChoice} from './src/library/album-acquisition';
import {savedAlbumKey,savedAlbumGroupKey} from './src/library/saved-albums';
import {songChoiceKey} from './src/library/selected-song';
import {readInventoryInWorker} from './src/library/local-copy-inventory';
import {previewOrganization,applyOrganization,exportOrganization,startOrganizationRecovery} from './src/library/organization-backup';
import {editTrack} from './src/library/library';
import {libraryMembershipKey,makeLibraryMembership} from './src/library/library-membership';
import {Activity} from './src/playback/ownership';
import {COPY_REMOVAL_TRACKING_KEY,createCopyRemovalController,persistRemovalTracking,readRemovalTracking,scanCopyRemovalStartup} from './src/ui/local-copy-removal-state';
import {OrganizationPanel} from './src/ui/OrganizationPanel';
import {LibraryDownloadController} from './src/ui/LibraryDownloadController';
import {albumCoordinator} from './src/library/album-download';
import {collectionQueueStorageKey,createCollectionDownloadQueue} from './src/library/collection-download-queue';
import {readHeldLibraryDownload,readLibraryDownloadCheckpoint,writeHeldLibraryDownload,writeLibraryDownloadCheckpoint} from './src/library/library-download-checkpoint';

const assert=(condition,message)=>{if(!condition)throw Error(message);};
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const bytes=new Uint8Array([42]);
const sha='684888c0ebb17f374298b65ee2807526c066094c701bcc7ebbe1c1095f494fc1';
const fp={algorithm:'sha256',sha256:sha,bytes:1};
const asset={id:id(1),namespace:'local',storageKey:id(2),bytes:1,sha256:sha,mime:'audio/wav',chunks:1,state:'complete',revision:1,chunkSize:65536,retention:'kept',backend:'idb'};
const track={id:id(3),assetId:asset.id,title:'Synthetic',artist:null,album:null,duration:60,revision:1,favorite:false,createdAt:new Date(0).toISOString(),manualOverrides:{},audioFingerprint:fp};
const playlist={id:id(4),name:'Collection',revision:1,entries:[{id:id(5),trackId:track.id}]};
const tracking={incarnation:id(6),operationId:id(7)};
const consent={planRevision:1,declaration:'accept-possible-only-original-loss',confirmRemoveThisCopy:true};
const context={signal:new AbortController().signal,current:()=>true,runtimeProtectionCurrent:()=>true};
const organizationPrefix='organization-backup:v1:';
const libraryId=id(8);
const libraryKey=organizationPrefix+'library';
const placeholder={...track,assetId:null,audioFingerprint:null,duration:0};
const ref={libraryId,id:track.id};
const backupTrack={ref,title:'Backup title',artist:null,album:null,duration:60,createdAt:track.createdAt,manualOverrides:{},audio:fp,localAlbum:null,inLibrary:true};
const backup=(tracks=[])=>new File([JSON.stringify({format:'pulso-web-organization',version:3,libraryId,exportId:id(9),exportedAt:track.createdAt,tracks,favorites:[],playlists:[]})],'backup.json');

registerDatabaseRealmHost({capture:(_kind,current)=>current()?{current,onLifecycle:()=>{},end:()=>{}}:null});
async function transact(stores,callback){
 const db=await openDatabase();
 try{const tx=db.transaction(stores,'readwrite');const done=committed(tx);callback(tx);await done;}finally{closeDatabase(db);}
}
async function seedCopy({detached=false,present=true,withPlaylist=false}={}){
 await transact(['assets','tracks','chunks','jobs','settings','playlists'],tx=>{
  const settings=tx.objectStore('settings');
  if(!detached)tx.objectStore('assets').put(asset,asset.id);
  tx.objectStore('tracks').put(detached?{...track,assetId:null,revision:2}:track,track.id);
  if(present)tx.objectStore('chunks').put(bytes,[asset.storageKey,0]);
  tx.objectStore('jobs').put({version:1,operationId:id(10),owner:id(11),revision:2,state:'sealed',backend:'idb',storageKey:asset.storageKey,bytes:1,expectedBytes:1,asset,track,expectedAssetRevision:0,result:{track,duplicate:false}},id(10));
  settings.put({operationId:id(10),owner:id(11),everPublished:true},['asset-ownership','idb',asset.storageKey]);
  settings.put(makeLibraryMembership(track.id,false),libraryMembershipKey(track.id));
  if(withPlaylist)tx.objectStore('playlists').put(playlist,playlist.id);
 });
}
async function seedReceipt(state='detached'){
 const revision=state==='removed'?4:2;
 const journal={...tracking,version:1,namespace:'local',target:asset,revision,state,planRevision:1,planDigest:sha,detachedDigest:sha,consent,tracks:[{id:track.id,beforeRevision:1,afterRevision:2}],summary:{bytes:1,tracks:1,favorites:0,playlists:0,playlistEntries:0,persistedQueueOccurrences:0}};
 await transact('settings',tx=>{
  const store=tx.objectStore('settings');
  store.put({version:1,incarnation:tracking.incarnation},identityKey);
  store.put(journal,journalKey(tracking.operationId));
  store.put({version:1,...tracking,revision},markerKey(asset));
 });
}
async function previewCollection(){
 return previewCollectionRemoval({kind:'playlist',id:playlist.id,revision:1},context);
}
const confirmCollection=(preview,host)=>confirmCollectionRemoval(preview.token,{confirm:true,acceptPossibleOnlyCopyLoss:true},context,host);
const host={readContext:()=>context,reserve:async()=>({kind:'reserved',context,async release(){}}),record:async()=>true,forget:async()=>true};
async function until(predicate){
 for(let i=0;i<200;i++){const value=predicate();if(value)return value;await new Promise(resolve=>setTimeout(resolve,10));}
 throw Error('Timed out waiting for UI');
}
const button=text=>[...document.querySelectorAll('button')].find(button=>button.textContent===text);
const mount=()=>createRoot(document.body.appendChild(document.createElement('div')));
const lockFailure=async(work)=>{
 const original=navigator.locks.request;
 navigator.locks.request=function(name,options,callback){
  return name===WRITER_LOCK?Promise.resolve(callback(null)):original.apply(this,arguments);
 };
 try{return await work();}finally{navigator.locks.request=original;}
};

export async function replacedArtworkDuringWrite(inTransaction){
 const account=id(29),cache=new PlayerArtworkCache(account);
 let enter,release,requests=0;
 const entered=new Promise(resolve=>{enter=resolve;});
 const unblocked=new Promise(resolve=>{release=resolve;});
 class WaitingBlob extends Blob {
  async arrayBuffer(){enter();await unblocked;return super.arrayBuffer();}
 }
 const BlobType=inTransaction?Blob:WaitingBlob;
 const image={state:'ready',blob:new BlobType([bytes],{type:'image/png'}),mime:'image/png',width:1,height:1,sha256:sha};
 const prefetcher=new ArtworkPrefetcher({cache,online:()=>true,visible:()=>true,idle:()=>true,readLocalBatch:async()=>new Map(),
  provider:{loadDetailed:async()=>++requests===1?{state:'hit',album:'Old',image}:{state:'miss'}}});
 const job={key:'edition',aliasKeys:['old'],trackIds:[],fuzzy:false,tier:'rest',query:{title:'Tema',artist:'Artista',album:'Edición',durationSeconds:60,editionId:1,trackId:2}};
 const next={...job,aliasKeys:['new']};
 const put=IDBObjectStore.prototype.put;
 try{
  if(inTransaction)IDBObjectStore.prototype.put=function(value,...rest){
   const result=put.call(this,value,...rest);
   if(this.name==='catalog'&&value.cacheKey==='old'){enter();prefetcher.schedule([next]);}
   return result;
  };
  prefetcher.schedule([job]);const flight=prefetcher.resume();
  await Promise.race([entered,flight.then(()=>{throw Error('Expected blocked native cache save');})]);
  if(!inTransaction)prefetcher.schedule([next]);
  release();await flight;
  const cold=new PlayerArtworkCache(account);
  try{return [requests,!!cache.get(job.key),!!cache.get('old'),!!await cold.peekProvider(job.key),!!await cold.peekProvider('old')];}
  finally{cold.retire();}
 }finally{IDBObjectStore.prototype.put=put;release();prefetcher.dispose();cache.retire();}
}
export async function retainedFavorite(){
 await seedCopy({withPlaylist:true});
 const alias={...track,id:id(12),assetId:null,favorite:true};
 await writeRecord('tracks',alias.id,alias);
 await writeRecord('settings',libraryMembershipKey(alias.id),makeLibraryMembership(alias.id,false));
 const preview=await previewCollection();
 assert(preview.copiesEligible===0&&preview.retainedShared===1,'Favorite protected in preview');
 const original=navigator.locks.request;
 navigator.locks.request=async function(name,options,callback){
  const result=await original.apply(this,arguments);
  if(name===WRITER_LOCK&&result?.metadata==='committed')await editTrack(alias.id,alias.revision,{favorite:false});
  return result;
 };
 let reservations=0;
 try{
  const outcome=await confirmCollection(preview,{...host,async reserve(){reservations++;return host.reserve();}});
  const saved=await readRecord('tracks',track.id);
  return [outcome.metadata,outcome.removed,outcome.skipped,reservations,saved.assetId,(await readRecord('tracks',alias.id)).favorite];
 }finally{navigator.locks.request=original;}
}
export async function replacedCollectionAsset(){
 await seedCopy({withPlaylist:true});
 const preview=await previewCollection();
 const replacement={...asset,storageKey:id(24),revision:2};
 const original=navigator.locks.request;
 let reservations=0;
 try{
  navigator.locks.request=async function(){
   const result=await original.apply(this,arguments);
   if(result?.metadata==='committed')await transact(['assets','chunks','jobs','settings'],tx=>{
    tx.objectStore('assets').put(replacement,asset.id);
    tx.objectStore('chunks').put(bytes,[replacement.storageKey,0]);
    tx.objectStore('jobs').put({version:1,operationId:id(26),owner:id(11),revision:2,state:'sealed',backend:'idb',storageKey:replacement.storageKey,bytes:1,expectedBytes:1,asset:replacement,track,expectedAssetRevision:1,result:{track,duplicate:false}},id(26));
    tx.objectStore('settings').put({operationId:id(26),owner:id(11),everPublished:true},['asset-ownership','idb',replacement.storageKey]);
   });
   return result;
  };
  const result=await confirmCollection(preview,{...host,async reserve(){reservations++;return host.reserve();}});
  return [preview.copiesEligible,result.metadata,result.skipReasons,reservations,!!await readRecord('chunks',[replacement.storageKey,0])];
 }finally{navigator.locks.request=original;}
}
export async function receiptSettlement(mode){
 await seedCopy({withPlaylist:true});
 const preview=await previewCollection();
 const original=navigator.locks.request;
 let pointer=null,captured=null,records=0,forgot=false;
 navigator.locks.request=function(name,options,callback){
  return forgot&&name===WRITER_LOCK?Promise.resolve(callback(null)):original.apply(this,arguments);
 };
 try{
  const outcome=await confirmCollection(preview,{...host,
   settlementReadContext:()=>({...context,current:()=>mode!=='stale'}),
   async record(value){pointer=value;captured=value;records++;return true;},
   async forget(value){
    pointer=null;forgot=true;
    if(mode==='absent')await transact('settings',tx=>{
     tx.objectStore('settings').delete(journalKey(value.operationId));
     tx.objectStore('settings').delete(markerKey(asset));
    });
    return true;
   },
  });
  return [outcome.reason,records,!!pointer,!!(captured&&await readRecord('settings',journalKey(captured.operationId)))];
 }finally{navigator.locks.request=original;}
}
export async function scanLimit(mode){
 await transact('tracks',tx=>{
  const store=tx.objectStore('tracks');
  if(mode==='rows')for(let i=0;i<20002;i++)store.put(null,id(i));
  else store.put({...track,title:'x'.repeat(4*1024*1024)},track.id);
 });
 const getAll=IDBObjectStore.prototype.getAll,getKeys=IDBObjectStore.prototype.getAllKeys;
 let bulk=0,continued=0;
 IDBObjectStore.prototype.getAll=function(...args){bulk++;return getAll.apply(this,args);};
 IDBObjectStore.prototype.getAllKeys=function(...args){bulk++;return getKeys.apply(this,args);};
 const next=IDBCursor.prototype.continue;
 IDBCursor.prototype.continue=function(...args){continued++;return next.apply(this,args);};
 try{
  try{await previewCollection();}
  catch(error){return [error.message,bulk,continued];}
  throw Error('Expected snapshot to reject');
 }
 finally{IDBObjectStore.prototype.getAll=getAll;IDBObjectStore.prototype.getAllKeys=getKeys;IDBCursor.prototype.continue=next;}
}
export async function continuationAfterRename(related){
 await seedCopy();
 const unrelated={...playlist,entries:[]};
 await writeRecord('playlists',unrelated.id,unrelated);
 const found=await removal.discoverCopyRemoval({namespace:'local',trackId:track.id,expectedTrackRevision:1},context);
 assert(found.kind==='candidate','Find seeded asset');
 const plan=await removal.planCopyRemoval(found.candidate,context);
 assert(plan.kind==='ready','Plan ready: '+plan.reason);
 // Interrupt the physical delete after detach/deleting has committed.
 const remove=IDBObjectStore.prototype.delete;
 IDBObjectStore.prototype.delete=function(key){
  if(this.name==='chunks')throw new DOMException('Synthetic delete failure','UnknownError');
  return remove.call(this,key);
 };
 try{
  const result=await removal.confirmCopyRemoval(plan.plan,consent,context);
  assert(result.state==='deleting'&&result.recoveryRequired,'Durable deleting receipt');
 }finally{IDBObjectStore.prototype.delete=remove;}
 await writeRecord('playlists',unrelated.id,{...unrelated,name:'Renamed list',revision:2});
 if(related)await writeRecord('playlists',unrelated.id,{...playlist,revision:3});
 const inspected=await removal.inspectCopyRemoval(plan.tracking,context);
 assert(inspected.summary?.playlistEntries===(related?1:0),'Summary reflects the current references');
 assert(inspected.continuation,'Continue after independent edit: '+inspected.outcome.primary?.code);
 if(related)await writeRecord('playlists',unrelated.id,{...playlist,name:'Updated related list',revision:4});
 const result=await removal.continueCopyRemoval(inspected.continuation,{...consent,planRevision:inspected.planRevision},context);
 return [result.state,await removal.acknowledgeCopyRemoval(result,context),await readRecord('chunks',[asset.storageKey,0])===undefined];
}
export async function retryAcknowledgement(){
 await seedCopy();
 const found=await removal.discoverCopyRemoval({namespace:'local',trackId:track.id,expectedTrackRevision:1},context);
 assert(found.kind==='candidate','Find seeded asset');
 const plan=await removal.planUnreferencedCopyRemoval(found.candidate,context);
 assert(plan.kind==='ready','Plan ready: '+plan.reason);
 const result=await removal.confirmCopyRemoval(plan.plan,consent,context);
 assert(result.state==='removed','Terminal receipt');
 const ack=()=>removal.acknowledgeUnreferencedCopyRemoval(result,context);
 return [await lockFailure(ack),await ack(),await ack()];
}
function removalController(core=removal,blocking=()=>{}){
 const activity=new Activity();activity.open();
 return createCopyRemovalController({activity,changed(){},canStart:()=>true,canRecover:()=>true,captureRaw:()=>()=>true,
  reserve:()=>({kind:'reserved',reservation:{current:()=>true,release(){}}}),blocking,refresh:async()=>{}},
  core,async()=>({kind:'ready',runtime:{current:()=>true,release(){}}}));
}
export async function recoverPrunedReceipt(){
 await seedCopy({detached:true,present:false});
 await seedReceipt('removed');
 assert(persistRemovalTracking(tracking),'Persisted receipt');
 const original=Storage.prototype.removeItem;
 let blocked=false;
 const first=removalController(removal,value=>{blocked=value;});
 try{
  Storage.prototype.removeItem=function(key){
   if(key===COPY_REMOVAL_TRACKING_KEY)throw Error('Synthetic tracking cleanup failure');
   original.call(this,key);
  };
  first.initialize(await scanCopyRemovalStartup(context));
  await first.callbacks(first.getView()).inspect();
  assert(await readRecord('settings',journalKey(tracking.operationId))===undefined,'Acknowledgement pruned the journal');
  assert(readRemovalTracking().tracking&&blocked,'Failed cleanup left a blocking reference');
 }finally{Storage.prototype.removeItem=original;await first.dispose();}

 let failRead=true;
 const recovered=removalController({...removal,async readCopyRemovalReceiptTarget(...args){
  if(failRead)throw Error('Synthetic receipt read failure');
  return removal.readCopyRemovalReceiptTarget(...args);
 }},value=>{blocked=value;});
 try{
  recovered.initialize(await scanCopyRemovalStartup(context));
  assert(blocked,'Recreated controller gates mutations');
  await recovered.callbacks(recovered.getView()).inspect();
  assert(readRemovalTracking().tracking&&blocked,'Read failure preserves tracking and the gate');
  failRead=false;
  await recovered.callbacks(recovered.getView()).inspect();
  return [readRemovalTracking().tracking,recovered.getView().pendingCount,blocked];
 }finally{await recovered.dispose();}
}
export async function reconciledAcknowledgement(state,present,deny=false){
 await seedCopy({detached:true,present});
 await seedReceipt(state);
 assert(persistRemovalTracking(tracking),'Persisted receipt');
 const controller=removalController({...removal,acknowledgeCopyRemoval:(...args)=>deny?lockFailure(()=>removal.acknowledgeCopyRemoval(...args)):removal.acknowledgeCopyRemoval(...args)});
 controller.initialize(await scanCopyRemovalStartup(context));
 try{
  await controller.callbacks(controller.getView()).inspect();
  const view=controller.getView();
  return [view.outcome.state,view.outcome.physical,view.state,!!readRemovalTracking().tracking,!!await readRecord('settings',journalKey(tracking.operationId))];
 }finally{await controller.dispose();}
}
export async function viewBudget(shared){
 if(shared){
  const buffer=new ArrayBuffer(5*1024*1024);
  await writeRecord('settings','synthetic',{first:new Uint8Array(buffer,0,1),second:new DataView(buffer,1,1),buffer});
 }else{
  await writeRecord('settings','synthetic',new Uint8Array(new ArrayBuffer(9*1024*1024),0,1));
 }
 return (await readInventoryInWorker(context)).partial;
}
export async function mergedBudget(){
 await transact(['assets','settings'],tx=>{
  tx.objectStore('settings').put(libraryId,libraryKey);
  tx.objectStore('assets').put({retained:'x'.repeat(12*1024*1024-512)},id(20));
 });
 // Base metadata fits. The merged track, membership, export marker and receipt
 // together cross the snapshot cap while the portable JSON is still tiny.
 await exportOrganization();
 try{await previewOrganization(backup([{...backupTrack,title:'B'.repeat(300)}]));return null;}
 catch(error){return error.code;}
}
export async function durations(mode){
 await writeRecord('settings',libraryKey,libraryId);
 if(mode==='keep'){
  await writeRecord('tracks',track.id,placeholder);
 }else{
  await seedCopy();
  await writeRecord('settings',libraryMembershipKey(track.id),makeLibraryMembership(track.id,true));
 }
 const incoming=mode==='keep'?backupTrack:{...backupTrack,duration:0,audio:null};
 const options=mode==='keep'?{}:{['track:'+libraryId+'/'+track.id]:'use-backup'};
 const preview=await previewOrganization(backup([incoming]),options);
 const result=await applyOrganization(preview.planId);
 const saved=await readRecord('tracks',track.id);
 return [result.state,saved.title,saved.duration,!!saved.audioFingerprint,saved.assetId];
}
export async function archiveReceipt(mode){
 const operationId=libraryId+':'+id(13),key=organizationPrefix+'receipt:'+operationId;
 await writeRecord('settings',key,{version:1,operationId,exportId:id(14),digest:sha});
 await writeRecord('settings',organizationPrefix+'export:'+id(14),sha);
 const result=mode==='recovery'?await startOrganizationRecovery(operationId):null;
 const data=JSON.parse(await (await exportOrganization()).text());
 const preview=await previewOrganization(backup());
 return [result?.reason??null,data.libraryId!==libraryId,preview.canApply,await readRecord('settings',key)===undefined];
}
export async function queueRemoval(){
 const account=id(19),jobId=id(21),key='library:synthetic',title='Paused synthetic';
 const queue=createCollectionDownloadQueue(localStorage,account);
 const trackIds=[id(22),id(23)];
 queue.add({kind:'library',id:jobId,key,title,request:{id:jobId,trackIds,title,play:false}});
 writeLibraryDownloadCheckpoint(account,{id:id(24),trackIds,cursor:1,pending:null,collectionKey:key,queueId:jobId,title,autoResume:false});
 const root=mount();
 flushSync(()=>root.render(createElement(LibraryDownloadController,{accountId:account,libraryLoaded:true,tracks:trackIds.map(id=>({...placeholder,id})),client:null,bots:null,connected:false})));
 const original=Storage.prototype.removeItem;
 Storage.prototype.removeItem=function(key){
  if(key===collectionQueueStorageKey(account))throw new DOMException('Synthetic queue failure','QuotaExceededError');
  return original.call(this,key);
 };
 try{
  flushSync(()=>albumCoordinator.removeQueued(key));
  const preserved=[readLibraryDownloadCheckpoint(account)?.cursor,queue.read().length];
  Storage.prototype.removeItem=original;
  flushSync(()=>albumCoordinator.removeQueued(key));
  return [...preserved,readLibraryDownloadCheckpoint(account)===null,queue.read().length];
 }finally{Storage.prototype.removeItem=original;root.unmount();}
}
export async function sharedAliasBeyondLimit(){
 const account=id(19);
 const album=releaseId=>({version:1,savedAt:track.createdAt,failedTracks:[],
  edition:{id:releaseId,title:'Edition '+releaseId,artist:'Roster artist',trackCount:1,releaseDate:null},
  tracks:[{releaseId,trackId:100,disc:1,position:1,title:'Roster title',artist:'Roster artist',durationMs:60000}]});
 const selected=album(1000),shared=album(8000);
 const exactKey=record=>songChoiceKey(albumTrackChoice(record.tracks[0],record.edition.title));
 const selectedKey=exactKey(selected),sharedKey=exactKey(shared);
 const storedKey=key=>['music-catalog-alias',1,key];
 const original=IDBObjectStore.prototype.openCursor;
 await seedCopy();
 await transact(['tracks','settings'],tx=>{
  tx.objectStore('tracks').put({...track,accountId:account},track.id);
  const store=tx.objectStore('settings');
  store.put(account,ACTIVE_LIBRARY_ACCOUNT);
  store.put(makeLibraryMembership(track.id,true),libraryMembershipKey(track.id));
  for(const record of [selected,shared])store.put(record,savedAlbumKey(account,record.edition.id));
  const put=key=>store.put({version:1,key,trackId:track.id,sha256:sha,bytes:1},storedKey(key));
  put(selectedKey);put(sharedKey);
  for(let i=0;i<25000;i++)put(songChoiceKey(albumTrackChoice(
   {...album(i<1999?2000:9000).tracks[0],trackId:10000+i},'Unrelated')));
 });
 const db=await openDatabase();
 try{
  const range=IDBKeyRange.bound(['music-catalog-alias',1],storedKey(sharedKey),false,true);
  const count=db.transaction('settings').objectStore('settings').count(range);
  assert(await new Promise((resolve,reject)=>{count.onsuccess=()=>resolve(count.result);count.onerror=()=>reject(count.error);})===2000,'Shared alias is at row 2001');
 }finally{closeDatabase(db);}
 const reads=[];
 IDBObjectStore.prototype.openCursor=function(query){
  if(this.name==='settings')reads.push(query);
  return original.apply(this,arguments);
 };
 try{
  const preview=await previewCollectionRemoval({kind:'album',scope:'global-library',key:savedAlbumGroupKey(selected.edition.id)},context);
  assert(preview.tracks===1&&preview.copiesEligible===0&&preview.retainedShared===1,'Shared copy stays protected');
  const result=await confirmCollection(preview,host);
  const membership=await readRecord('settings',libraryMembershipKey(track.id));
  assert(result.metadata==='committed'&&result.removed===0&&membership.added===true,'Shared membership stays linked');
  const expected=[selectedKey,sharedKey,selectedKey,sharedKey].map(key=>JSON.stringify(storedKey(key)));
  return JSON.stringify(reads.map(key=>JSON.stringify(key)))===JSON.stringify(expected);
 }finally{IDBObjectStore.prototype.openCursor=original;}
}
export async function rejectedCheckpointDiscard(mode){
 const account=id(19),jobId=id(21),trackId=id(22),key='library:synthetic',title='Paused selection';
 const queue=createCollectionDownloadQueue(localStorage,account);
 const trackIds=[id(20),trackId];
 const request={id:jobId,trackIds,title,play:false};
 queue.add({kind:'library',id:jobId,key,title,request});
 const held=mode==='conflict'?{kind:'save',operationId:id(23)}:null;
 const pending={kind:'save',index:1,operationId:id(24)};
 if(held)writeHeldLibraryDownload(account,trackId,held);
 writeLibraryDownloadCheckpoint(account,{id:id(25),trackIds,cursor:1,saved:1,pending,collectionKey:key,queueId:jobId,title,autoResume:false});
 const queueBefore=localStorage.getItem(collectionQueueStorageKey(account));
 const checkpointBefore=JSON.stringify(readLibraryDownloadCheckpoint(account));
 const storageTarget=document.body.appendChild(document.createElement('div'));
 const root=mount();
 const original=Storage.prototype.removeItem;
 let queueWrites=0;
 try{
  flushSync(()=>root.render(createElement(LibraryDownloadController,{accountId:account,libraryLoaded:true,
   tracks:trackIds.map(id=>({...placeholder,id})),client:null,bots:null,connected:false,storageTarget})));
  const discard=await until(()=>button('Descartar selección pendiente'));
  const notice=document.querySelector('.pulso-visually-hidden[role="status"]');
  const noticeBefore=notice?.textContent;
  assert(noticeBefore?.includes('Descarga pendiente · 1 de 2 canciones guardadas'),'Pending notice before discard');
  Storage.prototype.removeItem=function(key){
   if(key===collectionQueueStorageKey(account)){
    queueWrites++;
    if(mode==='queue-failure')throw new DOMException('Synthetic queue failure','QuotaExceededError');
   }
   return original.call(this,key);
  };
  flushSync(()=>discard.click());
  const checkpoint=readLibraryDownloadCheckpoint(account);
  return [queueWrites,localStorage.getItem(collectionQueueStorageKey(account))===queueBefore,
   JSON.stringify(checkpoint)===checkpointBefore,checkpoint?.cursor,
   (readHeldLibraryDownload(account,trackId)?.operationId??null)===(held?.operationId??null),
   notice?.isConnected&&notice.textContent===noticeBefore,!!button('Descartar selección pendiente')];
 }finally{Storage.prototype.removeItem=original;root.unmount();storageTarget.remove();}
}
export async function rotatePending(){
 await seedCopy({detached:true});
 await seedReceipt();
 const orphan={...tracking,incarnation:id(25)};
 assert(persistRemovalTracking(orphan),'Persisted orphan');
 const controller=removalController();
 controller.initialize(await scanCopyRemovalStartup(context));
 try{
  await controller.callbacks(controller.getView()).inspect();
  const before=controller.getView().pendingCount;
  await controller.callbacks(controller.getView()).inspect();
  let view=controller.getView();
  assert(view.canContinue,'Real recovery continuation');
  controller.callbacks(view).declaration(consent.declaration);
  view=controller.getView();controller.callbacks(view).confirmed(true);
  view=controller.getView();await controller.callbacks(view).continue({...consent,planRevision:view.revision});
  return [before,controller.getView().outcome.state,controller.getView().pendingCount,readRemovalTracking().references,
   !!await readRecord('settings',journalKey(tracking.operationId)),!!await readRecord('chunks',[asset.storageKey,0])];
 }finally{await controller.dispose();}
}
export async function stalePanel(mode){
 const activity=new Activity();activity.open();
 const root=mount();
 let refreshes=0;
 const render=canWrite=>flushSync(()=>root.render(createElement(OrganizationPanel,{activity,canWrite,onStatus(){},onCommitted:async()=>{refreshes++;}})));
 render(true);
 const input=document.querySelector('input[type=file]'),transfer=new DataTransfer();
 transfer.items.add(backup());input.files=transfer.files;
 input.dispatchEvent(new Event('change',{bubbles:true}));
 const preview=await until(()=>button('Aplicar organización'));
 preview.click();
 const confirm=await until(()=>button('Confirmar restauración'));
 const original=navigator.locks.request;
 let entered,release;
 const applying=new Promise(resolve=>{entered=resolve;});
 const resume=new Promise(resolve=>{release=resolve;});
 navigator.locks.request=async function(name,options,callback){
  if(name===WRITER_LOCK){entered();await resume;if(mode==='error')return callback(null);}
  return original.apply(this,arguments);
 };
 try{
  confirm.click();await applying;
  assert(button('Cancelar restauración'),'Apply phase visible');
  render(false);release();
  await until(()=>activity.count===0);
  render(true);
  return [!!button('Cancelar restauración'),!!button('Crear nueva vista previa'),button('Preparar exportación').disabled,refreshes];
 }finally{release();navigator.locks.request=original;root.unmount();}
}
`;

type Cases={
 replacedArtworkDuringWrite(inTransaction:boolean):Promise<unknown>;
 replacedCollectionAsset():Promise<unknown>;
 retainedFavorite():Promise<unknown>;
 receiptSettlement(mode:string):Promise<unknown>;
 scanLimit(mode:string):Promise<[string,number,number]>;
 continuationAfterRename(related?:boolean):Promise<unknown>;
 retryAcknowledgement():Promise<unknown>;
 reconciledAcknowledgement(state:string,present:boolean,deny?:boolean):Promise<unknown>;
 recoverPrunedReceipt():Promise<unknown>;
 viewBudget(shared:boolean):Promise<boolean>;
 mergedBudget():Promise<unknown>;
 durations(mode:string):Promise<unknown>;
 archiveReceipt(mode:string):Promise<unknown>;
 queueRemoval():Promise<unknown>;
 sharedAliasBeyondLimit():Promise<boolean>;
 rejectedCheckpointDiscard(mode:'conflict'|'queue-failure'):Promise<unknown>;
 rotatePending():Promise<unknown>;
 stalePanel(mode:string):Promise<unknown>;
};
declare global {var v85Cases:Cases;}
describe('T50 Ronda 1B',{skip:chromiumPath?false:chromiumSkipReason},()=>{
let browser:Browser;
let base:string;
let server:ReturnType<typeof createServer>;
before(async()=>{
 const options={bundle:true,write:false,format:'esm',jsx:'automatic',loader:{'.css':'empty'},define:{'process.env.NODE_ENV':'"production"'}} as const;
 const [main,worker]=await Promise.all([
  build({...options,stdin:{contents:fixture,resolveDir:process.cwd(),sourcefile:'t50-fixture.js'}}),
  build({...options,entryPoints:['src/imports/local-copy.worker.ts']}),
 ]);
 const [fixtureFile]=main.outputFiles,[workerFile]=worker.outputFiles;
 assert.ok(fixtureFile&&workerFile);
 server=createServer((req,res)=>{
  if(req.url==='/fixture.js'||req.url==='/imports/local-copy.worker.ts'){
   res.setHeader('Content-Type','text/javascript');
   res.end((req.url==='/fixture.js'?fixtureFile:workerFile).text);
  }else{
   res.setHeader('Content-Type','text/html');
   res.end('<!doctype html><script type="module">import * as fixture from "/fixture.js";globalThis.v85Cases=fixture;</script>');
  }
 });
 await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 const address=server.address();assert.ok(address&&typeof address!=='string');
 base='http://127.0.0.1:'+address.port;
 browser=await chromium.launch({executablePath:chromiumPath,headless:true});
});
after(async()=>{
 try{await browser?.close();}finally{if(server?.listening)await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()));}
});
async function run<T>(work:(page:Page)=>Promise<T>):Promise<T>{
 const context=await browser.newContext();
 try{
  const page=await context.newPage();
  await page.goto(base);
  await page.waitForFunction(()=>!!globalThis.v85Cases,undefined,{timeout:10000});
  return await work(page);
 }finally{await context.close();}
}

test('T50-U2.13 replacing an artwork job during persistence publishes no stale cover or alias',async()=>{
 for(const inTransaction of [false,true]){
  assert.deepEqual(await run(page=>page.evaluate(mode=>v85Cases.replacedArtworkDuringWrite(mode),inTransaction)),[2,false,false,false,false]);
 }
});
test('T50-U3.15 favorite retained by preview stays out of cleanup after metadata commit',async()=>{
 assert.deepEqual(await run(page=>page.evaluate(()=>v85Cases.retainedFavorite())),['committed',0,1,0,'00000000-0000-4000-8000-000000000001',false]);
});
test('T50-U3.15 cleanup preserves the replacement generation published after metadata commit',async()=>{
 assert.deepEqual(await run(page=>page.evaluate(()=>v85Cases.replacedCollectionAsset())),[1,'committed',['changed'],0,true]);
});
test('T50-U3.16 settlement restores tracking after stale read and accepts confirmed absence',async()=>{
 for(const [mode,expected] of [['stale',['receipt-uncertain',2,true,true]],['absent',['acknowledgement-uncertain',1,false,false]]] as const){
  assert.deepEqual(await run(page=>page.evaluate(mode=>v85Cases.receiptSettlement(mode),mode)),expected);
 }
});
test('T50-U3.17 collection scan stops at the row and byte bounds without bulk cloning',async()=>{
 const rowLimit=await run(page=>page.evaluate(()=>v85Cases.scanLimit('rows')));
 assert.deepEqual(rowLimit,['collection-limit',0,20000]);
 const byteLimit=await run(page=>page.evaluate(()=>v85Cases.scanLimit('bytes')));
 assert.ok(byteLimit[0]);assert.deepEqual(byteLimit.slice(1),[0,0]);
});
test('T50-U3.18 unrelated playlist edit allows continuation from detached recovery',async()=>{
 assert.deepEqual(await run(page=>page.evaluate(()=>v85Cases.continuationAfterRename())),['removed',true,true]);
 assert.deepEqual(await run(page=>page.evaluate(()=>v85Cases.continuationAfterRename(true))),['deleting',false,false]);
});
test('T50-U3.19 strict terminal acknowledgement retries after writer lock refusal',async()=>{
 assert.deepEqual(await run(page=>page.evaluate(()=>v85Cases.retryAcknowledgement())),[false,true,false]);
});
test('T50-U3.20 inspection brands terminal receipts only after absence verification',async()=>{
 for(const state of ['detached','removed']){
  assert.deepEqual(await run(page=>page.evaluate(state=>v85Cases.reconciledAcknowledgement(state,false),state)),['removed','absent','result',false,false]);
 }
 assert.deepEqual(await run(page=>page.evaluate(()=>v85Cases.reconciledAcknowledgement('removed',true))),['removed','present','uncertain',true,true]);
 assert.deepEqual(await run(page=>page.evaluate(()=>v85Cases.reconciledAcknowledgement('removed',false,true))),['removed','absent','uncertain',true,true]);
});
test('T50-R5.2 inspection clears tracking after acknowledgement prunes the journal and cleanup fails',async()=>{
 assert.deepEqual(await run(page=>page.evaluate(()=>v85Cases.recoverPrunedReceipt())),[null,0,false]);
});
test('T50-U3.21 inventory charges the backing buffer exactly once',async()=>{
 assert.equal(await run(page=>page.evaluate(()=>v85Cases.viewBudget(false))),true);
 assert.equal(await run(page=>page.evaluate(()=>v85Cases.viewBudget(true))),false);
});
test('T50-U4.22 preview rejects a merged snapshot that exceeds 24 MiB',async()=>{
 assert.equal(await run(page=>page.evaluate(()=>v85Cases.mergedBudget())),'limits');
});
test('T50-U4.23 keep-local does not attach a fingerprint to a zero-duration placeholder',async()=>{
 assert.deepEqual(await run(page=>page.evaluate(()=>v85Cases.durations('keep'))),['committed','Synthetic',0,false,null]);
});
test('T50-U4.24 recovery and initial identity creation isolate previous receipts',async()=>{
 for(const [mode,reason] of [['recovery','original-library-unavailable'],['ensure',null]] as const){
  assert.deepEqual(await run(page=>page.evaluate(mode=>v85Cases.archiveReceipt(mode),mode)),[reason,true,true,true]);
 }
});
test('T50-U4.25 use-backup keeps the known duration for an existing local asset',async()=>{
 assert.deepEqual(await run(page=>page.evaluate(()=>v85Cases.durations('use'))),['committed','Backup title',60,true,'00000000-0000-4000-8000-000000000001']);
});
test('T50-U4.26 queue write failure preserves the paused download checkpoint',async()=>{
 assert.deepEqual(await run(page=>page.evaluate(()=>v85Cases.queueRemoval())),[1,1,true,0]);
});
test('T50-R7.1 alias at row 2001 protects shared audio and membership with only two alias reads per snapshot',async()=>{
 assert.equal(await run(page=>page.evaluate(()=>v85Cases.sharedAliasBeyondLimit())),true);
});
test('T50-R7.2 / T50-R9.1 discard button preserves the queue, both receipts and the pending notice on conflict',async()=>{
 assert.deepEqual(await run(page=>page.evaluate(()=>v85Cases.rejectedCheckpointDiscard('conflict'))),[0,true,true,1,true,true,true]);
});
test('T50-R9.2 discard button preserves the queue, cursor and pending notice when the queue write fails',async()=>{
 assert.deepEqual(await run(page=>page.evaluate(()=>v85Cases.rejectedCheckpointDiscard('queue-failure'))),[1,true,true,1,true,true,true]);
});
test('T50-U4.27 inspection advances past a pending reference with no target',async()=>{
 assert.deepEqual(await run(page=>page.evaluate(()=>v85Cases.rotatePending())),[2,'removed',1,[
  {incarnation:'00000000-0000-4000-8000-000000000025',operationId:'00000000-0000-4000-8000-000000000007'},
 ],false,false]);
});
test('T50-U4.28 stale apply leaves the applying phase after success or error',async()=>{
 for(const mode of ['success','error']){
  assert.deepEqual(await run(page=>page.evaluate(mode=>v85Cases.stalePanel(mode),mode)),[false,true,false,mode==='success'?1:0]);
 }
});

});
