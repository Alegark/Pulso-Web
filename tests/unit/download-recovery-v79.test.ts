import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {build,transformSync} from 'esbuild';
import {chromium} from 'playwright-core';
import {chromiumPath,chromiumSkipReason} from '../../scripts/chromium-path.mjs';
import {albumRunKey,runAlbumDownload,type AlbumCoordinator} from '../../src/library/album-download';
import {albumTrackChoice} from '../../src/library/album-acquisition';
import {downloadSong} from '../../src/library/download-song';
import type {AlbumDetail} from '../../src/library/album-catalog';
import type {SongPlaybackAttempt} from '../../src/library/selected-song';
import type {BotSearchTarget} from '../../src/telegram/bot-search-protocol';
import type {BotSearchSnapshot,TelegramSessionClient} from '../../src/telegram/session-client';
import type {ImportOperation} from '../../src/storage/import-operations';

const detail:AlbumDetail={edition:{id:1,title:'Album',artist:'Artist',trackCount:1,releaseDate:null},
 tracks:[{releaseId:1,trackId:10,disc:1,position:1,title:'Song',artist:'Artist',durationMs:2000}]};
const providers=[{providerRef:'one',label:'One'},{providerRef:'two',label:'Two'}];
const attempt:SongPlaybackAttempt={current:()=>true,lookup:async()=>null,save:async()=>({state:'saved',trackId:'saved-track'}),
 addToLibrary:async()=>true,play:async()=>{throw Error('Unexpected playback');}};

test('pausing during cache recovery revokes playback through reconciliation and refresh',async()=>{
 const main=readFileSync('src/main.tsx','utf8');
 const start=main.indexOf('function cancelSelectedSongIntent(');
 const end=main.indexOf('function captureSongDownload(',start);
 const {code}=transformSync(main.slice(start,end),{loader:'ts'});
 for(const stage of ['reconcile','refresh','none']){
  const owner=()=>true;
  let isLive:(()=>boolean)|undefined;
  const checks:boolean[]=[];
  const {recoverPendingCacheDownloads,cancelSelectedSongIntent}=runInNewContext(
   `let selectedSongIntent=0; ${code}; ({recoverPendingCacheDownloads,cancelSelectedSongIntent})`,{
    accountController:{getSnapshot:()=>({user:{id:'test'}})},captureForeignMutationCurrent:()=>owner,
    captureRemovalRaw:()=>owner,metadataRescanBlocked:false,copyRemovalPending:false,botImportActive:false,
    operations:[{libraryMode:'cache',accountId:'test',operationId:'pending'}],terminal:()=>false,
    importRecoveryPending:()=>false,songAdmissionIdle:owner,control:{activity:{begin:()=>({current:owner,end:()=>{}})}},
    busy:false,collectionBlocked:()=>false,queueForeignBlocked:()=>false,sourceReview:{hasReservation:()=>false},
    emit:()=>{},verifiedResponse:()=>{},
    reconcilePendingCacheDownloads:async(_account:unknown,_jobs:unknown,_signal:unknown,live:()=>boolean)=>{
     isLive=live;
     checks.push(live());
     if(stage==='reconcile'){
      await Promise.resolve();
      cancelSelectedSongIntent();
      checks.push(live());
     }
     return {resolvedIds:['pending'],remainingUncertain:[]};
    },
    refresh:async()=>{
     if(stage==='refresh'){
      await Promise.resolve();
      cancelSelectedSongIntent();
      checks.push(isLive?.()??true);
     }
    },
   });
  assert.equal(await recoverPendingCacheDownloads(new AbortController().signal,true),stage==='none',stage);
  assert.deepEqual(checks,stage==='none'?[true]:[true,false],stage);
 }
});

function botFixture(failFirst=false){
 let search={available:true,pending:false,cancelling:false,retryAt:null,retryBlocked:false,queryId:null,rows:[],
  error:failFirst?null:'uncertain',delivery:'uncertain',providerRevision:1} as unknown as BotSearchSnapshot;
 const calls:string[]=[];
 const client={
  snapshot:()=>({phase:'connected'}),botsSnapshot:()=>({revision:1,scopeKey:'test'}),
  searchSnapshot:()=>search,subscribeSearch:()=>()=>{},captureSearchActionCurrent:()=>()=>true,captureBotsCurrent:()=>()=>true,
  clearSearch(allowed:()=>boolean){assert.ok(allowed());calls.push('clear');search={...search,error:null};},
  searchBot(input:{providerRef:string;target:BotSearchTarget},allowed:()=>boolean,started:(value:{queryId:string;cancel:()=>void})=>void){
   assert.ok(allowed());calls.push(input.providerRef);
   const uncertain=failFirst&&input.providerRef==='one';
   search={...search,providerRef:input.providerRef,expectedTarget:input.target,queryId:input.providerRef,
    delivery:uncertain?'uncertain':'acknowledged',error:uncertain?'uncertain':null,
    rows:uncertain?[]:[{kind:'option',rowRef:'row',correlation:'reply',label:'Song — Artist'}]};
   started({queryId:input.providerRef,cancel:()=>{}});
  },
  async downloadBot(_row:string,allowed:()=>boolean,started:(value:{queryId:string;cancel:()=>void})=>void){
   assert.ok(allowed());assert.ok(search.queryId);
   started({queryId:search.queryId,cancel:()=>{}});
   return {blob:new Blob(['x']),bytes:1,mime:'audio/wav',sha256:'a'.repeat(64),target:search.expectedTarget};},
 } as unknown as TelegramSessionClient;
 return {client,calls};
}

test('explicit album retry clears the stale query and retries only the current edition',async()=>{
 const {client,calls}=botFixture();
 const coordinator:AlbumCoordinator={running:false,uncertainTracks:new Set([10,20]),remoteClock:{settledAt:0},listeners:new Set(),
  rows:new Map([[1,{key:albumRunKey(detail),rows:[{state:'uncertain',trackId:null,confirmed:false,message:'Pending'}]}]])};
 assert.equal(await runAlbumDownload({detail,scope:'test',coordinator,attempt,client,revision:1,provider:'one',providers,management:()=>null}),'completed');
 assert.deepEqual(calls,['clear','one']);
 assert.deepEqual([...coordinator.uncertainTracks],[20]);
 assert.equal(coordinator.rows.get(1)?.rows[0].state,'downloaded');
 assert.equal(coordinator.rows.get(1)?.rows[0].confirmed,true);
});

test('single-song saving falls back from uncertain delivery and reports save progress',async()=>{
 const {client,calls}=botFixture(true),progress:number[][]=[];
 const choice=albumTrackChoice(detail.tracks[0],detail.edition.title);
 const result=await downloadSong({client,providers,revision:1,signal:new AbortController().signal,current:()=>true,
  networkCurrent:()=>true,index:0,choice,attempt:{...attempt,save:async(audio,_choice,_signal,progress)=>{
   progress(audio.bytes);return {state:'saved',trackId:'saved-track'};
  }},mark:()=>{},message:()=>{},progress:()=>{},onSaveProgress:(bytes,total)=>progress.push([bytes,total])});
 assert.deepEqual(calls,['one','two']);
 assert.deepEqual(progress,[[0,1],[1,1]]);
 assert.equal(result.state,'downloaded');
});

test('cache reconciliation and the explicit Retry control',{skip:chromiumPath?false:chromiumSkipReason},async t=>{
 const bundle=await build({stdin:{resolveDir:process.cwd(),contents:`
  export {reconcilePendingCacheDownloads} from "./src/library/library-download-recovery.ts";
  export {createOperation,updateOperation} from "./src/storage/import-operations.ts";
  export {readRecord,writeRecord} from "./src/storage/database.ts";
  import React from "react";
  import {createRoot} from "react-dom/client";
  import {flushSync} from "react-dom";
  import {SelectedSongActions} from "./src/ui/SelectedSongActions.tsx";
  export function retryControl(){
   const host=document.createElement("div");document.body.append(host);
   const root=createRoot(host);let retries=0,active=true;
   const noop=()=>{};
   const render=pending=>flushSync(()=>root.render(React.createElement(SelectedSongActions,{
    title:"Synthetic",artist:null,status:null,error:"Delivery uncertain",pending,inLibrary:false,canAdd:false,canPlay:false,
    playlists:[],canAddToPlaylist:false,onAdd:noop,onPlay:noop,onAddToPlaylist:noop,onCancel:noop,
    current:()=>active,onRetry:()=>retries++,
   })));
   render(true);const hiddenWhilePending=!host.querySelector(".song-load-retry");
   render(false);const button=host.querySelector(".song-load-retry");
   button.click();active=false;button.click();const label=button.textContent;
   root.unmount();host.remove();return {retries,label,hiddenWhilePending};
  }
 `},bundle:true,format:'iife',globalName:'v79',loader:{'.css':'empty'},write:false});
 const server=createServer((_req,res)=>{res.setHeader('Content-Type','text/html');res.end('<!doctype html>');});
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve())));
 const address=server.address();if(!address||typeof address==='string')throw Error('server unavailable');
 const browser=await chromium.launch({executablePath:chromiumPath,headless:true});
 try{
  const page=await browser.newPage();
  await page.goto(`http://127.0.0.1:${address.port}`);
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  const result=await page.evaluate(async()=>{
   const {createOperation,updateOperation,readRecord,writeRecord,reconcilePendingCacheDownloads,retryControl}=(globalThis as unknown as {v79:{
    createOperation:typeof import('../../src/storage/import-operations').createOperation;
    updateOperation:typeof import('../../src/storage/import-operations').updateOperation;
    writeRecord:typeof import('../../src/storage/database').writeRecord;
    readRecord:typeof import('../../src/storage/database').readRecord;
    reconcilePendingCacheDownloads:typeof import('../../src/library/library-download-recovery').reconcilePendingCacheDownloads;
    retryControl():unknown;
   }}).v79;
   const accountId=crypto.randomUUID(),bytes=new Uint8Array([11,22,33]);
   const jobsToSeed=await Promise.all([0,1,2,3].map(async index=>{
    const job:ImportOperation={accountId:index===3?crypto.randomUUID():accountId,operationId:crypto.randomUUID(),storageKey:crypto.randomUUID(),owner:crypto.randomUUID(),
     version:1,revision:1,backend:'idb',state:'writing',bytes:0,expectedBytes:bytes.length,...(index===2?{}:{libraryMode:'cache'})};
    await navigator.locks.request('pulso-web:local:asset-writer',()=>createOperation(job));
    await writeRecord('chunks',[job.storageKey,0],index===0?bytes:bytes.slice(0,1));
    return job;
   }));
   const [complete,partial,manual,foreign]=jobsToSeed;
   const sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),byte=>byte.toString(16).padStart(2,'0')).join('');
   const asset={id:crypto.randomUUID(),namespace:'local',storageKey:complete.storageKey,bytes:bytes.length,sha256,mime:'audio/wav',
    chunks:1,state:'complete',revision:1,chunkSize:65536,retention:'kept',backend:'idb'} as const;
   const track={id:crypto.randomUUID(),accountId,assetId:asset.id,title:'Synthetic',artist:'Artist',album:null,duration:2,
    favorite:false,revision:1,createdAt:new Date().toISOString(),manualOverrides:{},audioFingerprint:{algorithm:'sha256' as const,sha256,bytes:bytes.length}};
   const ready=await updateOperation(complete,{state:'ready',bytes:bytes.length,asset,track,expectedAssetRevision:0});
   const reconciliation=await reconcilePendingCacheDownloads(accountId,[ready,partial,manual,foreign],new AbortController().signal,()=>true);
   const jobs=await Promise.all([complete,partial,manual,foreign].map(job=>readRecord<ImportOperation>('jobs',job.operationId)));
   const chunks=await Promise.all([complete,partial,manual,foreign].map(async job=>Array.from(await readRecord<Uint8Array>('chunks',[job.storageKey,0])??[])));
   return {reconciliation,expectedIds:[complete.operationId,partial.operationId],states:jobs.map(job=>job?.state),chunks,
    published:(await readRecord<typeof asset>('assets',asset.id))?.sha256===sha256,control:retryControl()};
  });
  assert.deepEqual(result.reconciliation,{resolvedIds:result.expectedIds,remainingUncertain:[]});
  assert.deepEqual(result.states,['sealed','discarded','writing','writing']);
  assert.deepEqual(result.chunks,[[11,22,33],[],[11],[11]]);
  assert.equal(result.published,true);
  assert.deepEqual(result.control,{retries:1,label:'Reintentar',hiddenWhilePending:true});
 }finally{await browser.close();}
});
