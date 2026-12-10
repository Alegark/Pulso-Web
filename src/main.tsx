import {requestPersistenceOnce} from './storage/persistence-request';
import {setPlayAbandonedHandler} from './library/capture-selection';
import {ImportResponseReceipts} from './storage/import-response-receipts';
import {clearCatalogArtworkCaches} from './library/catalog-artwork';
import {readArtwork} from './library/artwork';
import {MediaSessionArtworkWindow,mediaSessionImages,resolveWindowArtwork} from './playback/media-session-artwork';
import {clearSearchCaches} from './library/search-caches';
import type {TrackMenuHost} from './ui/track-menu-host';
import {albumCoordinator} from './library/album-download';
import {albumDownloadKey,libraryDownloadKey} from './library/collection-download-queue';
import {libraryAlbumCards,resolvedAlbumTracks,readSavedAlbumsFrom,saveAlbumRecord,savedAlbumGroupKey,SavedAlbumLimitError,type SaveAlbumResult,type SavedAlbum,type SavedAlbumFailures} from './library/saved-albums';
import type {AlbumDetail} from './library/album-catalog';
import type {LibraryAlbumPage} from './ui/MusicSearchController';
import type {SongImportRejection} from './library/selected-song';
import {elapsedMs} from './diagnostics/download-timing';
import {songTiming} from './diagnostics/song-timing';
import {RateLimited,rateLimitedMessage} from './http/rate-limit.mjs';
import {queuePositionKey,queuePositionRecord,withQueuePosition,type QueuePosition} from './ui/queue-position';
import {readSavedArtistsFrom,setSavedArtist} from './library/saved-artists';
import type {CatalogArtist} from './library/album-catalog';
import {createDownloadRemovalController} from './ui/download-removal-state';
import {enrichSpotifyPlaylist,readSpotifyRelease,tracksWithSpotifyReleases,type SpotifyCatalogProgress} from './playlists/spotify-catalog';
import {catalogRecordingId,displayTrackAlbum,trackCatalogRelease} from './library/catalog-release';
import type {importSpotifyPlaylist} from './playlists/spotify-import';
import type {importYoutubePlaylist} from './playlists/youtube-import';
import {groupStorageDownloads} from './library/storage-groups';
import './ui/settings-layout.css';
import {prepareAccountLibrary,readAccountLibrary,readAccountLibraryRevisionFrom,applyAccountLibrary,attachRestoredAccountTrack} from './accounts/library-local';
import {createLibrarySync,accountLibraryRequest,librarySyncMessage,type LibrarySyncReason} from './accounts/library-sync';
import {requestLibraryDownload,requestLibraryTrackReview} from './library/library-download';
import {TrackActionsMenu,trackActionOpener} from './ui/TrackActionsMenu';
import {AccountAccess} from './ui/AccountAccess';
import {AccountRequired} from './ui/AccountRequired';
import {MobileInstallNotice} from './ui/MobileInstallNotice';
import {reuseInstalledWindow} from './pwa/launch-reuse';
import {accountController} from './accounts/neon-provider';
import {formatStorageMB,formatStorageProgress} from './library/storage-format';
import {AUDIO_FILE_MAX_BYTES,AUDIO_BLOB_TOTAL_MAX_BYTES} from './storage/audio-limits';
import {installDownloadUpdates,pendingDownloadAfterUpdate} from './service-worker/download-update';
import {announceDownloadMessage} from './ui/DownloadDock';
import {runningBundle,startAutomaticUpdates,type UpdateState} from './service-worker/automatic-update';
import {updateWorkPending} from './service-worker/update-blockers';
import {createCollectionRemovalController} from './ui/collection-removal-state';
import {listeningCacheAssets,summarizeListeningCache} from './library/listening-cache';
import {summarizeStorage} from './library/storage-summary';
import {waitForSongAdmission} from './library/song-admission';
import {readSongCopyStatus,type SongCopyInspection} from './library/song-copy-status';
import {readLibraryTrackIds,addTrackToLibrary} from './library/library-membership';
import type {BotDownloadedAudio} from './telegram/bot-search-protocol';
import {createSongResolver,readSongAlias,readSongAliasesFrom,readSongDisplayArtist,rememberSongAlias,type SongAliases,type SongPlaybackAttempt,type SongChoice,type SongManagement} from './library/selected-song';
import React from 'react';
import {createRoot} from 'react-dom/client';
import {Ownership} from './playback/ownership';
import {reuseRows,reuseMap,reuseSet,reuseValue,sameForGrouping,stableList} from './library/stable-rows';
import {countRender} from './diagnostics/render-stats';
import {albumSelectionInLocalMode} from './library/album-local-mode';
import {createInsertionPresentations,endsInsertionPresentation} from './playback/insertion-presentations';
import {Player,type PlaybackContinuation} from './playback/player';
import {createAdvanceTrace,type AdvanceTrace} from './playback/advance-trace';
import {bindMediaSessionHandlers,clearMediaSessionState,mediaSessionPlaybackState,syncMediaSessionPosition} from './playback/media-session';
import {normalizeSnapshot,planQueueRestore,restoreAssetAvailable,type Snapshot} from './playback/queue-restore';
import {all,createPlaylist,changePlaylist,editTrack,verifiedAssetDetailed,checkIdbAssetPresence,validAsset,validAudioFingerprint,type LocalAsset,type Track,type Playlist} from './library/library';
import {importOperations,importIssues,retainImportIssue,terminal,type ImportOperation,type ImportIssue} from './storage/import-operations';
import {inspectLibraryTrackDownload,prepareBatchCopyReplacement,reconcileLibraryDownload,reconcilePendingCacheDownloads,repairBatchLibraryDownload} from './library/library-download-recovery';
import {readRecord,writeRecord,openExistingDatabase,admittedTransaction,request,closeDatabase,subscribeDatabaseLifecycle,registerDatabaseOpenGuard,registerDatabaseUseGuard,retireDatabaseRealm,type DatabaseLifecycleState} from './storage/database';
import {transactionDone} from './storage/transaction-done';
import {canParkImport} from './storage/import-operations';
import {registerDatabaseRealmHost,beginWorkerAttempt,revokeDatabaseWorkerAttempts,activeDatabaseWorkerAttempts,type RealmAttempt} from './storage/database-realms';
import {attachDatabaseTransportLifecycle,revalidateDatabaseTransport} from './playback/database-transport';
import {controllerVerifiesLocalPlayback,startLocalSourcePreparation,transportNotice} from './playback/transport';
import {copySourceAsset,dataObject,sourceUUID} from './playback/local-source-protocol';
import {createQueueInsertionController,type SelectedOccurrence,type InsertionStatus} from './playback/queue-insertion-controller';
import type {Placement} from './playback/queue-insertion';
import {createLocalCopyProtection} from './playback/local-copy-protection';
import {createSourceReviewAdmission} from './playback/source-review-admission';
import type {CopyPanelOperation,CopyPanelDiagnostic} from './ui/LocalCopiesController';
import {groupArtists,groupAlbums,selectGroup,orderAlbumRows} from './library/groups';
import {sharedArtworkKey} from './library/artwork-identity';
import type {resolveLocalAlbumMetadata} from './library/album-metadata';
import {reuseAlbumInfo} from './library/album-info-cache';
import {setRowGlobals,notifyRowGlobals} from './ui/row-globals';
import {LocalCopyRemovalController} from './ui/LocalCopyRemovalController';
import {scanCopyRemovalStartup,type CopyRemovalStartup,type CopyRemovalHost} from './ui/local-copy-removal-state';
import {MetadataRescanController} from './ui/MetadataRescanController';
import {ProgressiveList,type RowsController} from './ui/ProgressiveRows';
import {LibraryTrackRow,type LibraryRowApi} from './ui/LibraryTrackRow';
import {OrganizationIntentQueue,applyWithLiveRevision,enqueueRebinding,readStoredIntents,writeStoredIntents,type OrganizationIntent} from './library/organization-intents';
import {HomeView} from './ui/HomeView';
import {CollectionHeader} from './ui/CollectionHeader';
import {BackButton} from './ui/BackButton';
import {CollectionCover} from './ui/CollectionCover';
import {CatalogArtwork,TrackArtworkIdentity,TrackCatalogArtwork,PlayerArtworkCacheContext} from './ui/CatalogArtwork';
import {MiniPlayer,miniPlayerArtist} from './ui/MiniPlayer';
import {PlayerSurface} from './ui/PlayerSurface';
import {PlaybackProgress} from './ui/PlaybackProgress';
import {useShellHistory} from './ui/useShellHistory';
import {NowPlayingView,type PlayerView} from './ui/NowPlayingView';
import {usePlayerLyrics,PlayerLyricsPreview,PlayerLyricsReader} from './ui/PlayerLyrics';
import {PlayerArtwork} from './ui/PlayerArtwork';
import {PlayerArtworkCache,albumArtworkKey} from './library/player-artwork-cache';
import {catalogArtworkKey} from './library/catalog-artwork';
import {purgeArtworkAccount,retainArtworkAccount} from './cache/persistent-artwork';
import {PlayerArtworkProvider} from './library/player-artwork-provider';
import {ArtworkPrefetcher} from './library/artwork-prefetch';
import {buildArtworkPrefetchJobs,type PrefetchCard} from './library/artwork-prefetch-jobs';
import {emptyShellView,matchesShellTrack,homePlaylists,trackAvailability,availabilityText,type ShellView} from './library/shell-selectors';
import './ui/shell.css';
import './style.css';
import './ui/design-tokens.css';
import {saveThemeCopy} from './ui/theme-copy';
import './ui/responsive-shell.css';
import './ui/design-fidelity.css';
import './ui/app-polish.css';
import './ui/mini-player.css';
import {appDiagnosticSession as diagnostics,type Handle} from './diagnostics/session';
import {domFailure,failureText,result,type Operation,type Phase,type Result} from './diagnostics/contract';
import {createResponseGate,type ImportRequest,type RecoveryRequest,type WorkerResponse} from './imports/import-protocol';
import {workerFailureOutcome,makeOutcome,type OutcomeV1} from './imports/import-outcome';
import {toDiagnosticResults} from './diagnostics/import-mapping';
import {AppFailure,copyFailureV1,fromKnownError,makeFailure} from './errors/app-failure';
import {copyFeatureObservation,panelFailure,type BeginPanelDiagnostic,type PanelDiagnosticAttempt,type PanelOperation} from './diagnostics/panel-mapping';
import type {Capabilities} from './diagnostics/export';
import type {ContinuousPrefetchRunner} from './ui/TelegramPanel';
import {Deferred,deferred,preloadDeferredWhenIdle,registerDeferredLoader} from './ui/deferred';
import {PlaybackNotice,createQueueFailureNotice,createSaveFailureNotice,visiblePlaybackNotice} from './ui/playback-notice';
import {emptyCollectionText,songCount} from './library/plural';
import {isInstalledApp,surfaceWording} from './ui/app-wording';
import {chooseShuffleStart,collectionSignature,createContinuousCollectionController,isCollectionCurrent,isCollectionPlaying,planInitialCollectionQueue,type CollectionMarker,type CollectionSlot} from './playback/continuous-collection';

// Settings panels and importers load on demand; the service worker precaches every chunk for offline use.
const SpotifyPlaylistImport=deferred(()=>import('./ui/SpotifyPlaylistImport').then(m=>({default:m.SpotifyPlaylistImport})));
const StorageSettings=deferred(()=>import('./ui/StorageSettings').then(m=>({default:m.StorageSettings})));
const LocalBatchPanel=deferred(()=>import('./ui/LocalBatchPanel').then(m=>({default:m.LocalBatchPanel})));
const OrganizationPanel=deferred(()=>import('./ui/OrganizationPanel').then(m=>({default:m.OrganizationPanel})));
const LocalCopiesController=deferred(()=>import('./ui/LocalCopiesController').then(m=>({default:m.LocalCopiesController})));
const DiagnosticsPanel=deferred(()=>import('./ui/DiagnosticsPanel').then(m=>({default:m.DiagnosticsPanel})));
const TelegramPanel=deferred(()=>import('./ui/TelegramPanel').then(m=>({default:m.TelegramPanel})));
const SavedArtistDetail=deferred(()=>import('./ui/SavedArtistDetail').then(m=>({default:m.SavedArtistDetail})));
const LyricsPanel=deferred(()=>import('./ui/LyricsPanel').then(m=>({default:m.LyricsPanel})));
const CollectionRemovalController=deferred(()=>import('./ui/CollectionRemovalController').then(m=>({default:m.CollectionRemovalController})));
const DownloadRemovalDialog=deferred(()=>import('./ui/DownloadRemovalDialog').then(m=>({default:m.DownloadRemovalDialog})));
const DownloadNotificationSettings=deferred(()=>import('./ui/DownloadNotificationSettings').then(m=>({default:m.DownloadNotificationSettings})));
const loadSpotifyImport=registerDeferredLoader(()=>import('./playlists/spotify-import').then(m=>m.importSpotifyPlaylist));
const loadYoutubeImport=registerDeferredLoader(()=>import('./playlists/youtube-import').then(m=>m.importYoutubePlaylist));

const NO_MOVES:readonly [boolean,boolean]=[false,false];
// Cover prefetch ranks by position: only the first rows are prioritized, however long the list grows.
const PRIORITY_ROWS=60;

import {telegramBlockReason} from './telegram/admission';
// Temporary auth uses MemoryStorage and never reconciles or changes library data.
// Keep nonreviving mutation/reservation captures; library recovery retains its own gates.
function captureDownloadOwner(){
 const auth=accountEpoch,scope=scopeId,proof=control.proof;
 return()=>accountAvailable()&&auth===accountEpoch&&scope===scopeId&&proof===control.proof&&control.owner;
}
const downloadStorageReady=()=>databaseState==='ready';
function captureTelegramLifetime(){return captureRemovalRaw();}
function captureTelegramCurrent(){const review=sourceReview.captureCurrent(),mutation=captureForeignMutationCurrent(),scope=scopeId,proof=control.proof,admission=databaseGeneration,current=control.activity.scope();return()=>scope===scopeId&&proof===control.proof&&admission===databaseGeneration&&current()&&review()&&mutation()&&control.owner&&databaseState==='ready'&&!busy&&!sourceReview.hasReservation();}
function captureLyricsCurrent(){const review=sourceReview.captureCurrent();const scope=scopeId,proof=control.proof,admission=databaseGeneration,current=control.activity.scope();return()=>scope===scopeId&&proof===control.proof&&admission===databaseGeneration&&control.owner&&!busy&&databaseState==='ready'&&current()&&review();}
function captureLyricsWriteCurrent(){const current=captureLyricsCurrent(),mutation=captureForeignMutationCurrent();return()=>current()&&mutation()&&!copyRemovalBlocked();}

function diagnosticCurrent(){const scope=scopeId,current=control.activity.scope();return ()=>scope===scopeId&&current()&&control.activity.admitted;}
function beginDiagnostic(operation:Operation){return diagnostics.begin(operation,diagnosticCurrent());}
// Capabilities and their handles stay in this document. Features/workers only
// receive closed observations, never a consent epoch, proof or correlation ID.
const panelDiagnosticHandles=new WeakMap<PanelDiagnosticAttempt,Handle|null>();
const panelOperations:readonly PanelOperation[]=['verify-batch','recover-batch','export-organization','preview-organization','apply-organization','inspect-organization','recover-organization'];
const beginPanelDiagnostic:BeginPanelDiagnostic=(operation,currentGuard)=>{
 let live=true;
 const scope=scopeId,proof=control.proof,activityScope=control.activity.scope();
 const current=()=>{try{return live&&scope===scopeId&&proof===control.proof&&control.owner&&activityScope()&&currentGuard();}catch{return false;}};
 if(!panelOperations.includes(operation)||!current())return null;
 try{
 const handle=diagnostics.begin(operation,current);
 const attempt:PanelDiagnosticAttempt=Object.freeze({
 complete(value){try{if(!current())return;const observation=copyFeatureObservation(value);if(!observation)return;diagnostics.complete(handle,observation.primary);if(observation.cleanup)diagnostics.complete(handle,observation.cleanup,'cleanup');}catch{/* Diagnostics never own feature effects. */}},
 refreshFailed(value){try{if(!current())return;const failure=copyFailureV1(value);if(failure)diagnostics.complete(handle,panelFailure({...failure,phase:'refresh'}),'refresh');}catch{/* Preserve the operation and its first cause. */}},
 finish(){if(!live)return;live=false;panelDiagnosticHandles.delete(attempt);try{diagnostics.finish(handle);}catch{/* Idempotent observation cleanup only. */}},
 });
 panelDiagnosticHandles.set(attempt,handle);return attempt;
 }catch{return null;}
};
const copyPanelOperations:readonly CopyPanelOperation[]=['inspect-local-copies','verify-local-copy','export-audio','request-persistence'];
function captureRescanCurrent(){const review=sourceReview.captureCurrent(),mutation=captureForeignMutationCurrent();const scope=scopeId,proof=control.proof,admission=databaseGeneration,current=control.activity.scope();return()=>scope===scopeId&&proof===control.proof&&admission===databaseGeneration&&current()&&control.owner&&databaseState==='ready'&&review()&&mutation();}
function setMetadataRescanBlocking(blocked:boolean,current:()=>boolean){try{if(!current())return;}catch{return;}metadataRescanBlocked=blocked;control.activity.block('metadata-rescan',blocked);emit();if(!blocked)queueMicrotask(()=>{resumeStartupQueue();librarySync.nudge();});}
function captureCopyCurrent(){const review=sourceReview.captureCurrent(),mutation=captureForeignMutationCurrent();const scope=scopeId,proof=control.proof,current=control.activity.scope();return()=>scope===scopeId&&proof===control.proof&&current()&&control.owner&&!busy&&databaseState==='ready'&&review()&&mutation();}
function beginCopyDiagnostic(operation:CopyPanelOperation,current:()=>boolean):CopyPanelDiagnostic|null {
 if(!copyPanelOperations.includes(operation))return null;
 const guard=captureCopyCurrent(),handle=diagnostics.begin(operation,()=>guard()&&current());
 return {complete(failure,phase,partial=false){try{const f=failure===null?null:copyFailureV1(failure);if(failure!==null&&!f)return;diagnostics.complete(handle,{phase:f?.phase??phase,outcome:partial?'partial':f?.family==='cancelled'?'cancelled':f?'failed':'succeeded',family:f?.family??null,code:f?.code??'none',backend:f?.backend??'none',transport:'none',count:0});}catch{/* No product authority. */}},finish(){diagnostics.finish(handle);}};
}
// Passive presence only: no DB/network probes or estimates exported.
const capability=(read:()=>unknown)=>{try{return read()?'available':'unavailable';}catch{return 'unknown';}};
let diagnosticCapabilities:Capabilities=Object.freeze({indexedDbApi:capability(()=>typeof indexedDB!=='undefined'),webLocksApi:capability(()=>navigator.locks),broadcastChannelApi:capability(()=>typeof BroadcastChannel!=='undefined'),opfsApi:capability(()=>typeof navigator.storage?.getDirectory==='function'),serviceWorkerApi:capability(()=>navigator.serviceWorker),storageEstimateApi:capability(()=>typeof navigator.storage?.estimate==='function'),storageOperation:'not-observed',observedBackend:'unknown',observedTransport:'unknown'});

let updateNavigationLocked=false;
let accountEpoch=0;
const accountAvailable=()=>accountController.getSnapshot().user!==null;
const advanceTrace=createAdvanceTrace({getItem:key=>localStorage.getItem(key),setItem:(key,value)=>localStorage.setItem(key,value),removeItem:key=>localStorage.removeItem(key)});
const audio=new Audio();audio.preload='metadata';audio.hidden=true;audio.setAttribute('playsinline','');if(document.body)document.body.append(audio);else document.addEventListener('DOMContentLoaded',()=>document.body?.append(audio),{once:true});const player=new Player(audio,()=>accountAvailable()&&control.owner&&!updateNavigationLocked,phase=>{
 const handle=beginDiagnostic('play');return code=>{const failure=result(phase,code==='autoplay-denied'?'autoplay-blocked':code==='media-decode'?'integrity':code==='media-unsupported'?'unsupported-format':'internal',code);diagnostics.complete(handle,failure);diagnostics.finish(handle);};
},src=>{
 const url=new URL(src,location.origin);
 if(url.origin!==location.origin||!url.pathname.startsWith('/_pulso/media/')||!sourceUUID(url.pathname.slice('/_pulso/media/'.length)))return src;
 url.searchParams.set('selection',crypto.randomUUID());
 return url.href;
},async(url,signal)=>{
 const mediaURL=new URL(url,location.origin);
 if(mediaURL.origin!==location.origin||!mediaURL.pathname.startsWith('/_pulso/media/')||!sourceUUID(mediaURL.pathname.slice('/_pulso/media/'.length))||!accountAvailable()||!control.owner||updateNavigationLocked||busy||copyRemovalBlocked()||collectionBlocked()||sourceReview.hasReservation())return false;
 const response=await fetch(mediaURL.href,{headers:{Range:'bytes=0-1'},cache:'no-store',credentials:'same-origin',signal});
 const length=Number(response.headers.get('content-length'));
 if(response.status===206&&Number.isInteger(length)&&length>=1&&length<=64){await response.arrayBuffer();return true;}
 void response.body?.cancel().catch(()=>{});
 return false;
},advanceTrace.record);
navigator.serviceWorker?.addEventListener?.('message',event=>{
 const message=event.data;
 if(event.source!==navigator.serviceWorker.controller||message?.version!==1)return;
 if(message.type==='local-media-invalid'&&typeof message.url==='string')player.rejectLocalSource(message.url);
 if(message.type==='local-media-status')switch(message.code){
  case 'sw-403':case 'sw-404':case 'sw-409':case 'sw-416':case 'sw-503':case 'sw-stream-failed':case 'sw-idb-revalidated':advanceTrace.record(message.code);break;
 }
});
let scopeId=0;
let suspendedSnapshot:Snapshot|undefined;
let playbackContinuation:{account:number;saved:Snapshot;playback:PlaybackContinuation}|null=null;
let pageDeparture:Promise<void>|null=null;
type MediaResumeAction='play'|'nexttrack'|'previoustrack';
// A transfer requested with Play is an explicit, cancellable intent, not autoplay on focus.
let transferPlayIntent:{generation:number;action:MediaResumeAction;mediaSession:boolean;scheduled?:boolean}|null=null;
let startupQueueAttempt:object|null=null;
let startupStatus='Abriendo biblioteca…';
const observeControl:AdvanceTrace=code=>{
 advanceTrace.record(code);
 if(code==='lock-occupied')playbackContinuation=null;
 if(code==='lock-lost'){
  retainPlaybackContinuation();
  queueMicrotask(()=>{if(control.state==='sin-control')revokePlaybackScope();});
 }
};
let libraryOpening:symbol|null=null;
const control=new Ownership(()=>{
 const gained=!owner&&control.owner;
 owner=control.owner;
 if(gained)queueMicrotask(()=>player.resumeAfterInterruption('control'));
 if(control.state==='sin-control'&&startupStatus==='Abriendo biblioteca…')startupStatus='Otra pestaña tiene el control. Solicítalo o comprueba si está disponible. Para pilotos, muestras o versiones antiguas, cierra esa entrada.';
 emit();
},openLibrary,undefined,{prepare:prepareRelease,blocked:()=>databaseState!=='ready'||releaseBlocked()},observeControl);
async function openLibrary(){
 if(!accountAvailable()){control.activity.close();return;}
 startupQueueAttempt=null;deferredQueueRestore=null;startupStatus='Abriendo biblioteca…';
 ++scopeId;diagnostics.resetScope();copyRemovalPending=true;copyRemovalStartup=null;metadataRescanBlocked=true;control.activity.block('metadata-rescan',true);
 if(databaseState!=='ready'){if(databaseReloadRequired())control.activity.invalidate();return;}
 suspendedSnapshot=undefined;configuring=true;player.suspend();sourceProtection.invalidateScope();player.setQueue([]);configuring=false;installMediaSession();const opening=control.activity.begin();const auth=accountEpoch,scope=scopeId,proof=control.proof;const current=()=>auth===accountEpoch&&scope===scopeId&&proof===control.proof&&control.owner&&!!opening?.current();const diagnostic=beginDiagnostic('open-library');
 const attempt=Symbol();libraryOpening=attempt;
 try{await sourceProtection.releaseUnused();if(!current())return;await refresh();if(!current())return;await readRemovalStartup(current);if(!current())return;if(startupStatus==='Abriendo biblioteca…')startupStatus='';
 const [raw,position]=await Promise.allSettled([readRecord<unknown>('settings','library-playback'),readRecord<unknown>('settings',queuePositionKey)]);
 if(!current())return;
 if(transferPlayIntent&&transferPlayIntent.action!=='play')playbackContinuation=null;
 const continuation=playbackContinuation?.account===accountEpoch?playbackContinuation:null;
 if(continuation&&!copyRemovalPending){
  deferredQueueRestore={saved:continuation.saved,warnings:[],current:captureRemovalRaw(),continuation:continuation.playback};
 }else if(raw.status==='rejected'){
  diagnostics.complete(diagnostic,localFailure(raw.reason,'read'));
  startupStatus='No se pudo leer la cola guardada. Prepara una nueva selección para reproducir.';
 }else if(raw.value!==undefined){
  const normalized=normalizeSnapshot(raw.value);
  if(!normalized)startupStatus='La cola guardada no es válida. Se conserva sin cambios; prepara una nueva selección para reproducir.';
  else if(copyRemovalPending)startupStatus='Hay una retirada pendiente. La cola guardada se conserva sin prepararla ni reproducirla.';
  else if(normalized.snapshot.entries.length&&normalized.snapshot.entries.every(entry=>tracks.some(track=>track.id===entry.trackId))){
   if(position.status==='rejected'){
    diagnostics.complete(diagnostic,localFailure(position.reason,'read'));
    normalized.warnings.push('No se pudo leer la última posición. Se recuperó la posición de la cola guardada.');
   }
   deferredQueueRestore={saved:withQueuePosition(normalized.snapshot,position.status==='fulfilled'?position.value:undefined),warnings:normalized.warnings,current:captureRemovalRaw()};
  }
 }
 }catch(error){if(current()){diagnostics.complete(diagnostic,localFailure(error,'open'));control.activity.block('opening',true);startupStatus='No se pudo abrir el almacenamiento. Cierra otras pestañas o reintenta recargando.';}}finally{if(libraryOpening===attempt)libraryOpening=null;diagnostics.finish(diagnostic);opening?.end();}if(current()){resumeStartupQueue();librarySync.nudge();emit();}
}
let databaseState:'ready'|DatabaseLifecycleState='ready';
let databaseGeneration=0;
const sourceProtection=createLocalCopyProtection({
 getPlayer:()=>({entries:player.entries,currentEntryId:player.current?.id??null,source:audio.getAttribute('src')?player.sourceForProtection:null}),
 captureCurrent:()=>{const scope=scopeId,proof=control.proof,admission=databaseGeneration,activityScope=control.activity.scope();return()=>scope===scopeId&&proof===control.proof&&admission===databaseGeneration&&activityScope()&&control.owner&&databaseState==='ready';},
});
// Private root admission for explicit copy review and recovery.
const sourceReview=createSourceReviewAdmission({
 protection:sourceProtection,activity:control.activity,
 canReserve:()=>control.owner&&!busy&&databaseState==='ready'&&!importRecoveryPending()&&!metadataRescanBlocked&&!botImportActive,
 captureCurrent:()=>{const scope=scopeId,proof=control.proof,admission=databaseGeneration,activityScope=control.activity.scope();return()=>scope===scopeId&&proof===control.proof&&admission===databaseGeneration&&activityScope()&&control.owner&&databaseState==='ready';},
 changed:()=>emit(),
});
const databaseRetries=new Set<()=>boolean>();
const databaseReloadRequired=()=>databaseState==='versionchange'||databaseState==='version-incompatible';
const databaseRecoverable=()=>databaseState==='blocked'||databaseState==='connection-closed';
let metadataRescanBlocked=true;
let libraryLoadedFor:string|null=null;
let owner=false;let busy=false,busyOwner:symbol|null=null;let status='';let tracks:Track[]=[];let playlists:Playlist[]=[];let addedTrackIds:ReadonlySet<string>=new Set();
const listeners=new Set<()=>void>();const emit=()=>{observeQueueAdmission();finishTransferPlay();listeners.forEach(fn=>fn());};
let writes=Promise.resolve();let configuring=false;
function startBusy(configure=false){
 const token=Symbol();busyOwner=token;busy=true;if(configure)configuring=true;
 return()=>{if(busyOwner!==token)return;busyOwner=null;busy=false;if(configure)configuring=false;emit();queueMicrotask(()=>librarySync.nudge());};
}
let queueSaveTokens=0,queueInsertionUncertain=false,insertionAdmissionEpoch=0,foreignMutationEpoch=0,lastInsertionAdmission='',lastForeignAdmission='',lastInsertionOccupied=false,observingInsertionAdmission=false,insertionCommitInProgress=false;
const queueSaveTransactions=new Set<{tx:IDBTransaction;current:()=>boolean}>();
const insertionPresentations=createInsertionPresentations();
const insertionGestures=new WeakMap<object,{intentId:string;placement:Placement;selection:readonly SelectedOccurrence[]}>();
let operations:ImportOperation[]=[];
let importProblems:ImportIssue[]=[];
// Routing identities stay private and never enter a diagnostic payload. A successful
// refresh alone cannot dismiss a worker response whose result was not validated.
let activeAccount:string|null=null;
const importResponseReceipts=new ImportResponseReceipts();
const unverifiedImportResponses=()=>importResponseReceipts.pending(activeAccount);
let availability=new Map<string,{generation:string;state:'available'|'missing'|'invalid'}>();
let storageEstimate:{usage?:number;quota?:number}|null=null;
let availabilityNotice='';
let storedAssets:LocalAsset[]=[];
let artworkRefreshToken=0;
let updateReady=false;
let downloadUpdateWait:'checking'|'updating'|null=null;
const stopDownloadUpdate=()=>automaticUpdates?.cancelDownload();
let updateState:UpdateState='checking',manualReloadPending=false;
const runningVersion=document.querySelector<HTMLMetaElement>('meta[name="pulso-release"]')?.content.slice(0,8)??'local';
let automaticUpdates:ReturnType<typeof startAutomaticUpdates>|null=null;
if('serviceWorker'in navigator)void navigator.serviceWorker.register('/sw.js',{type:'module',updateViaCache:'none'}).catch(()=>{/* Optional shell cache; version detection stays independent. */});

async function admitted<T extends unknown[]>(kind:Operation,work:(...args:T)=>Promise<void>,...args:T){
 if(databaseState!=='ready'&&kind!=='refresh-library')return;
 if(kind!=='prepare-queue'&&kind!=='refresh-library'&&queueForeignBlocked())return;
 if(kind==='prepare-queue'&&(copyRemovalBlocked()||!sourceReview.canPrepare()))return;
 if(kind!=='prepare-queue'&&kind!=='refresh-library'&&(copyRemovalPending||collectionBlocked()))return;
 if(kind!=='prepare-queue'&&kind!=='refresh-library'&&sourceReview.hasReservation())return;
 if(kind==='edit-organization'&&copyRemovalBlocked())return;
 const operation=control.activity.begin();if(!operation)return;const diagnostic=beginDiagnostic(kind);
 try{await work(...args);}catch(error){if(operation.current()){const failure=domFailure(error,'admit');diagnostics.complete(diagnostic,failure);status=failureText(failure);control.activity.block('operation-uncertain',true);emit();}}
 finally{diagnostics.finish(diagnostic);operation.end();}
}
const recover=(...args:Parameters<typeof recoverWork>)=>admitted('recover-import',recoverWork,...args);
const retainProblem=(...args:Parameters<typeof retainProblemWork>)=>admitted('recover-import',retainProblemWork,...args);
const act=(...args:Parameters<typeof actWork>)=>admitted('edit-organization',actWork,...args);
const queue=(...args:Parameters<typeof queueWork>)=>replaceQueue(...args);
const importRecoveryPending=(parked?:ReadonlySet<string>)=>[...unverifiedImportResponses()].some(id=>!parked?.has(id))||operations.some(job=>!terminal(job)&&!parked?.has(job.operationId))||importProblems.some(issue=>!issue.retained);
let botImportActive:object|null=null;
const importsBlocked=(parked?:ReadonlySet<string>)=>!!botImportActive||databaseState!=='ready'||importRecoveryPending(parked)||metadataRescanBlocked||sourceReview.hasReservation();
/**
 * Favorites, playlist additions and the theme wait here while a bot download is saving a song, then
 * replay in order through act() with the revision that is current at that moment.
 */
const organizationIntents=new OrganizationIntentQueue();
organizationIntents.subscribe(()=>emit());
// Queued actions survive a reload, per account; the account that owns them is the one active when they change.
organizationIntents.onPersist=items=>{if(activeAccount)writeStoredIntents(activeAccount,items);};
// A theme change that is thrown away (account switch, context change) must not stay half applied: it leaves the
// saved copy and the visible theme goes back to the stored one. The other dropped actions stay saved for their account.
organizationIntents.onDrop=dropped=>{
 if(!dropped.some(item=>item.intent.kind==='theme'))return;
 if(activeAccount)writeStoredIntents(activeAccount,dropped.filter(item=>item.intent.kind!=='theme'));
 void revertQueuedTheme();
};
let intentsRestoredFor:string|null=null;
// The song import, the restored-track attachment and the library refresh that follow it are one unit:
// queued actions replay only after all three, so they always see the revision that is current.
let importSettling=0;
let themeSetter:((theme:string)=>void)|null=null,themeBeforeQueue:string|null=null;
/** The visible theme follows IndexedDB again (a queued change was cancelled or expired). */
async function revertQueuedTheme(){
 const fallback=themeBeforeQueue;themeBeforeQueue=null;
 let stored:string|undefined;try{stored=await readRecord<string>('settings','theme');}catch{/* keep the previous value */}
 const value=stored&&['system','light','dark'].includes(stored)?stored:fallback;
 if(!value)return;
 saveThemeCopy(value);themeSetter?.(value);document.documentElement.dataset.theme=value;
}
const organizationContext=()=>`${activeAccount??''}:${accountEpoch}:${scopeId}:${control.proof}`;
// Only the bot import may be the reason: copy removal, doubtful recovery and an unsafe queue keep controls disabled.
const organizeQueueable=()=>owner&&!busy&&(!!botImportActive||importSettling>0)&&databaseState==='ready'&&!importRecoveryPending()&&!metadataRescanBlocked&&!sourceReview.hasReservation()&&!copyRemovalPending&&!collectionBlocked()&&!queueForeignBlocked();
/** A user action that could not be saved is the only organization message worth showing on screen. */
function failSavedAction(){saveFailure.fail('No se pudo guardar tu acción. Vuelve a intentarlo.');emit();}
async function applyOrganizationIntent(intent:OrganizationIntent,current:()=>boolean){
 // The memory copy of the library can lag behind a just-imported song: write with the live revision of the
 // record and, if that revision moved while writing (the write aborts without an error), read it again once.
 if(intent.kind==='favorite'){
  if(!await applyWithLiveRevision(()=>readRecord<Track>('tracks',intent.trackId),track=>track.favorite===intent.value,track=>editTrack(track.id,track.revision,{favorite:intent.value},current),current)&&current())failSavedAction();
  return;
 }
 if(intent.kind==='playlist-add'){
  if(!await applyWithLiveRevision(async()=>{
   const [list,track]=await Promise.all([readRecord<Playlist>('playlists',intent.playlistId),readRecord<Track>('tracks',intent.trackId)]);
   return list&&track?list:undefined;
  },list=>list.entries.some(e=>e.trackId===intent.trackId),list=>changePlaylist(list.id,list.revision,{type:'add',trackId:intent.trackId},current),current)&&current())failSavedAction();
  return;
 }
 await writeRecord('settings','theme',intent.value);themeBeforeQueue=null;
}
function drainOrganizationIntents(){
 const context=organizationContext();
 if(organizationIntents.bind(context))intentsRestoredFor=null;
 if(activeAccount&&intentsRestoredFor!==activeAccount&&databaseState==='ready'&&libraryLoadedFor===activeAccount){
  intentsRestoredFor=activeAccount;
  organizationIntents.restore(context,readStoredIntents(activeAccount,Date.now()));
 }
 if(organizationIntents.expire(Date.now()).some(item=>item.kind==='theme'))void revertQueuedTheme();
 if(!organizationIntents.size||!owner||busy||importSettling>0||!songAdmissionIdle()||copyRemovalBlocked()||queueForeignBlocked())return;
 void organizationIntents.drain(context,async intent=>{
  let ran=false;
  await act(async current=>{ran=true;await applyOrganizationIntent(intent,current);});
  return ran;
 });
}
/** Runs the action now, or remembers its final state while a download is saving. */
function organize(intent:OrganizationIntent,direct:()=>unknown){
 if(organizationIntents.size>0||organizeQueueable()){
  if(!owner||busy)return;
  let result=organizationIntents.enqueue(organizationContext(),intent);
  // A context that moved on is rebound (its old actions are stale) and the tap is queued again.
  if(result==='stale'){result=enqueueRebinding(organizationIntents,organizationContext(),intent,()=>activeAccount?readStoredIntents(activeAccount,Date.now()):[]);if(activeAccount)intentsRestoredFor=activeAccount;}
  if(result==='full'||result==='stale'){saveFailure.fail('Hay demasiadas acciones en espera. Vuelve a intentarlo cuando termine la descarga.');emit();}
  return;
 }
 void direct();
}
let collectionGate:string|null=null;
let prefetchPausedBySettings=false;
const collectionBlocked=()=>collectionGate===removalScopeKey();
const copyRemovalBlocked=(parked?:ReadonlySet<string>)=>importsBlocked(parked)||copyRemovalPending||collectionBlocked();
let copyRemovalPending=true;
let copyRemovalStartup:{key:string;snapshot:CopyRemovalStartup}|null=null;
let removalRecoveryEpoch=0;
const removalEligibleTracks=new Set<string>();
const removalScopeKey=()=>`${scopeId}:${control.proof}:${databaseGeneration}`;
function captureRemovalRaw(){const auth=accountEpoch,scope=scopeId,proof=control.proof,admission=databaseGeneration,activity=control.activity.scope();return()=>accountAvailable()&&auth===accountEpoch&&scope===scopeId&&proof===control.proof&&admission===databaseGeneration&&activity()&&control.owner&&databaseState==='ready';}
function setCopyRemovalBlocking(key:string,blocked:boolean,inactive:boolean){if(key!==removalScopeKey())return;copyRemovalPending=blocked;control.activity.block('copy-removal',blocked&&inactive);emit();if(!blocked)queueMicrotask(()=>librarySync.nudge());}
async function readRemovalStartup(current:()=>boolean){
 const key=removalScopeKey(),auth=accountEpoch,abort=new AbortController();
 const valid=()=>auth===accountEpoch&&key===removalScopeKey()&&current();
 const snapshot=await scanCopyRemovalStartup({signal:abort.signal,current:valid});
 if(!valid())return;
 copyRemovalStartup={key,snapshot};setCopyRemovalBlocking(key,snapshot.unknown||snapshot.pending.length>0,true);
}
let deferredQueueRestore:{saved:Snapshot;warnings:string[];current:()=>boolean;continuation?:PlaybackContinuation}|null=null;
function queueForeignBlocked(){return queueInsertions.pendingCount>0||queueInsertionUncertain;}
function insertionBaseReady(){return control.owner&&!busy&&databaseState==='ready'&&!copyRemovalBlocked()&&!sourceReview.hasReservation()&&control.activity.resolved&&!queueInsertionUncertain;}
function observeQueueAdmission(){
 if(observingInsertionAdmission)return;observingInsertionAdmission=true;
 try{
  const signature=JSON.stringify([scopeId,control.proof,databaseGeneration,control.owner,busy,databaseState,copyRemovalBlocked(),sourceReview.hasReservation(),control.activity.resolved,queueInsertionUncertain]);
  if(signature!==lastInsertionAdmission){lastInsertionAdmission=signature;++insertionAdmissionEpoch;if(deferredQueueRestore&&insertionBaseReady())queueMicrotask(resumeStartupQueue);}
  // Feature-owned confirmation/scan blocks do not revoke that feature's own
  // execution guard. FIFO occupancy has its own nonreviving mutation epoch.
  const mutation=JSON.stringify([scopeId,control.proof,databaseGeneration,control.owner,busy,databaseState,sourceReview.hasReservation(),collectionBlocked()]);
  if(mutation!==lastForeignAdmission){lastForeignAdmission=mutation;++foreignMutationEpoch;}
  const occupied=queueInsertions.pendingCount>0;
  if(occupied!==lastInsertionOccupied){lastInsertionOccupied=occupied;++foreignMutationEpoch;}
  for(const record of queueSaveTransactions)if(!record.current())try{record.tx.abort();}catch{/* confirmed commit may already have won */}
 }finally{observingInsertionAdmission=false;}
}
function captureInsertionCurrent(){observeQueueAdmission();const auth=accountEpoch,epoch=insertionAdmissionEpoch,review=sourceReview.captureCurrent(),scope=scopeId,proof=control.proof,admission=databaseGeneration,activity=control.activity.scope();return()=>{observeQueueAdmission();return accountAvailable()&&auth===accountEpoch&&epoch===insertionAdmissionEpoch&&scope===scopeId&&proof===control.proof&&admission===databaseGeneration&&activity()&&insertionBaseReady()&&review();};}
function captureForeignMutationCurrent(){observeQueueAdmission();const epoch=foreignMutationEpoch,raw=captureRemovalRaw(),review=sourceReview.captureCurrent();return()=>{observeQueueAdmission();return epoch===foreignMutationEpoch&&raw()&&review()&&!busy&&!collectionBlocked()&&!queueForeignBlocked();};}
function captureReplacementCurrent(){observeQueueAdmission();const epoch=foreignMutationEpoch,current=captureInsertionCurrent();return()=>{observeQueueAdmission();return epoch===foreignMutationEpoch&&current();};}
const queueInsertions=createQueueInsertionController({
 canAccept:()=>insertionBaseReady()&&sourceReview.canPrepare()&&deferredQueueRestore===null&&control.activity.count===queueInsertions.pendingCount+queueSaveTokens&&(queueInsertions.pendingCount>0||!sourceProtection.getReadonlySnapshot().unknown),
 beginActivity:()=>control.activity.begin(),captureExecution:captureInsertionCurrent,getOwnerProof:()=>control.proof,
 getPlayer:()=>({get queueRevision(){return player.queueRevision;},get queueEpoch(){return player.queueEpoch;},structure:()=>player.structure(),insertQueue:(request,beforeEmit)=>{
  insertionCommitInProgress=true;
  try{const inserted=player.insertQueue(request,beforeEmit);if(inserted.kind==='inserted'){configuring=false;suspendedSnapshot=undefined;}return inserted;}
  finally{insertionCommitInProgress=false;}
 }}),
 beginSources:(ids,current)=>sourceProtection.beginInsertion(ids,current),
 resolveSelection:async(selection,current,signal)=>{
  const check=()=>{if(signal.aborted)throw AppFailure.create(makeFailure('read','cancelled','cancelled','none'));if(!current())throw AppFailure.create(makeFailure('read','internal','owner-unavailable','none'));};
  check();const db=await openExistingDatabase();let tx:IDBTransaction|undefined;
  try{
   check();tx=admittedTransaction(db,['tracks','assets'],'readonly');const done=transactionDone(tx),native=tx;
   const abort=()=>{try{native.abort();}catch{/* settled */}};signal.addEventListener('abort',abort,{once:true});
   try{
    const rows=await Promise.all(selection.map(row=>request<unknown>(native.objectStore('tracks').get(row.trackId))));check();
    const tracksNow=rows.map((value,i)=>{const track=dataObject(value);if(!track||track.id!==selection[i].trackId||typeof track.title!=='string'||track.title.length>300||typeof track.assetId!=='string')throw AppFailure.create(makeFailure('read','integrity','asset-missing','idb'));return track;});
    const raw=await Promise.all(tracksNow.map(track=>request<unknown>(native.objectStore('assets').get(track.assetId as string))));check();
    const result=raw.map((value,i)=>{const asset=copySourceAsset(value);if(!asset||asset.id!==tracksNow[i].assetId)throw AppFailure.create(makeFailure('read','integrity',value===undefined?'asset-missing':'local-corrupt','idb'));return Object.freeze({entryId:selection[i].entryId,trackId:selection[i].trackId,title:tracksNow[i].title as string,asset});});
    await done;check();return Object.freeze(result);
   }catch(error){abort();await done.catch(()=>{});throw error;}finally{signal.removeEventListener('abort',abort);}
  }finally{closeDatabase(db);}
 },
 startSources:startLocalSourcePreparation,saveLatestQueue:current=>saveLatestQueue(current),
 onPendingChanged:count=>{
  if(count===0){queueInsertionUncertain=sourceProtection.getReadonlySnapshot().unknown&&control.owner&&databaseState==='ready';control.activity.block('queue-insertion',queueInsertionUncertain);}
  emit();
 },
 onStatus:insertionStatus,
});
let continuousRunner:ContinuousPrefetchRunner|null=null;
let continuousNotice:{waitingTitle:string|null;errorMessage:string|null}={waitingTitle:null,errorMessage:null};
let pendingCollectionContext:{kind:'playlist'|'collection';slots:readonly CollectionSlot[]}|null=null;
setPlayAbandonedHandler(()=>{pendingCollectionContext=null;});
let playingCollection:CollectionMarker|null=null;
const queueFailure=createQueueFailureNotice();
const saveFailure=createSaveFailureNotice();
const isContinuousTrackAvailable=(id:string)=>{const t=tracks.find(track=>track.id===id);return !!t&&trackAvailability(t,availability)==='available';};
const continuousCollection=createContinuousCollectionController({
 canStartPrefetch:()=>control.owner&&!busy&&databaseState==='ready'&&!copyRemovalBlocked()&&!queueForeignBlocked()&&!collectionBlocked()&&songAdmissionIdle()&&!sourceReview.hasReservation()&&!albumCoordinator.running&&!albumCoordinator.dispatching&&!albumCoordinator.songFlight&&!albumCoordinator.prefetchFlight&&navigator.onLine!==false&&!!continuousRunner?.isReady(),
 isTrackAvailable:isContinuousTrackAvailable,
 resolveSlotTrackId:slot=>{if(slot.trackId)return slot.trackId;if(slot.kind==='album-track'){try{return createSongResolver(tracks,songAliases)(slot.choice);}catch{return null;}}return null;},
 downloadSlot:(slot,signal)=>continuousRunner?continuousRunner.downloadSlot(slot,signal):Promise.resolve({state:'failed',channelWide:true}),
 async insertNextTracks(trackIds,expectedQueueEpoch){
  if(player.queueEpoch!==expectedQueueEpoch||!insertionBaseReady())return 'rejected';
  const selection=trackIds.flatMap(id=>tracks.some(t=>t.id===id)?[{selectionKey:crypto.randomUUID(),trackId:id,entryId:crypto.randomUUID()}]:[]);
  if(selection.length!==trackIds.length)return 'rejected';
  const accepted=queueInsertions.enqueue({intentId:crypto.randomUUID(),placement:'next',selection},{current:()=>insertionBaseReady()&&control.owner&&!busy&&!copyRemovalBlocked()&&player.queueEpoch===expectedQueueEpoch});
  if(accepted.kind==='rejected')return 'rejected';const res=await accepted.handle.result;return res.kind==='inserted'?'inserted':res.kind==='cancelled'?'cancelled':'rejected';
 },
 selectAndPlayTrack(trackId,epoch){if(control.owner&&!busy&&!collectionBlocked()&&player.queueEpoch===epoch){const idx=player.entries.findIndex(e=>e.trackId===trackId);if(idx>=0)player.select(idx,true);}},
 pauseCurrent(){if(control.owner&&player.current)player.pause();},
 getPlayerSnapshot:()=>({queueEpoch:player.queueEpoch,state:player.state,currentTrackId:player.current?.trackId??null,currentTime:Number.isFinite(audio.currentTime)?audio.currentTime:0,duration:Number.isFinite(audio.duration)?audio.duration:0,repeat:player.repeat,shuffled:!!player.shuffleOrder,hasFollowingInQueue:player.following()>=0,entryTrackIds:player.entries.map(e=>e.trackId)}),
 onStateChange(next){continuousNotice=next;emit();},
});
function activateCollection(input:{queueEpoch:number;kind:'album'|'playlist'|'collection';slots:readonly CollectionSlot[]}){
 playingCollection={queueEpoch:input.queueEpoch,signature:collectionSignature(input.slots)};
 continuousCollection.activate(input);
}
function insertionStatus(value:InsertionStatus){
 if(value.phase==='uncertain'){queueInsertionUncertain=true;control.activity.block('queue-insertion',true);}
 const current=insertionPresentations.get(value.intentId);if(endsInsertionPresentation(value.phase))insertionPresentations.delete(value.intentId);if(!current?.())return;
 const n=value.requested;
 switch(value.phase){
  case 'queued':status=`Adición aceptada: ${n} entradas en espera.`;break;
  case 'preparing':status=`Preparando ${n} entradas sin detener la reproducción…`;break;
  case 'settling':status='Esperando el cierre de la adición; la cola anterior se conserva.';break;
  case 'inserted':configuring=false;status=`${value.added} entradas añadidas ${value.placement==='next'?'a continuación':'al final'}.`+(value.terminal?.kind==='inserted'&&value.terminal.persistence==='not-saved'?' No se pudo guardar la cola; se conserva en esta sesión.':'');break;
  case 'cancelled':status='Adición detenida; las entradas ya confirmadas se conservan.';break;
  case 'failed':status=value.terminal?.kind==='failed'?failureText(localFailure(AppFailure.create(value.terminal.failure),'transport'))+' No se añadió ninguna entrada.':'No se pudo añadir la selección. La cola anterior se conserva.';break;
  case 'uncertain':status='No se pudo confirmar el cierre de los recursos. Se conserva la reproducción; espera el cierre antes de iniciar otra operación.';break;
 }
 emit();
}
async function replaceQueue(...args:Parameters<typeof queueWork>){
 const current=captureInsertionCurrent();if(!current())return;
 if(queueInsertions.pendingCount){queueInsertions.cancelAll('replaced');status='Deteniendo las adiciones antes de preparar otra cola…';emit();await queueInsertions.whenSettled();if(!current())return;}
 if(queueInsertionUncertain)return;await admitted('prepare-queue',queueWork,...args);
}
async function clearQueue(){
 continuousCollection.clear();pendingCollectionContext=null;
 const admitted=captureInsertionCurrent();if(!admitted())return;
 queueInsertions.cancelAll('replaced');await queueInsertions.whenSettled();if(!admitted())return;
 const current=captureRemovalRaw(),operation=control.activity.begin();if(!operation)return;
 const endBusy=startBusy(true);emit();
 try{
  player.suspend();player.setQueue([]);suspendedSnapshot=undefined;sourceProtection.invalidateScope();await sourceProtection.releaseUnused();
  if(!current()||!operation.current())return;
  const saved=await saveLatestQueue(()=>current()&&operation.current(),true);
  if(!current()||!operation.current())return;
  status=saved==='saved'?'Cola vacía. Las canciones y sus archivos se conservan.':'Cola vacía en esta sesión. No se pudo guardar el cambio.';
 }finally{try{if(current()&&operation.current()){queueInsertionUncertain=sourceProtection.getReadonlySnapshot().unknown;control.activity.block('queue-insertion',queueInsertionUncertain);}}finally{endBusy();operation.end();}}
}
function resumeStartupQueue(){
 const restore=deferredQueueRestore;if(!restore)return;if(!restore.current()){deferredQueueRestore=null;return;}
 if(!insertionBaseReady()||queueForeignBlocked()||!sourceReview.canPrepare())return;deferredQueueRestore=null;
 const attempt={};startupQueueAttempt=attempt;
 void queue([],restore.saved,restore.warnings).finally(()=>{
  if(startupQueueAttempt!==attempt)return;
  startupQueueAttempt=null;
  if(restore.continuation&&playbackContinuation?.playback===restore.continuation&&restore.current()){
   playbackContinuation=null;player.restoreContinuation(restore.continuation);
  }
  emit();
 });
}
function outcomeDiagnostic(handle:Handle|null,outcome:OutcomeV1,operation:'import'|'recovery'='import'){
 const projected=toDiagnosticResults(outcome,operation);
 if(projected.primary)diagnostics.complete(handle,projected.primary);
 if(projected.cleanup)diagnostics.complete(handle,projected.cleanup,'cleanup');
 return projected.primary??projected.cleanup;
}
function localFailure(error:unknown,phase:Phase):Result {
 const failure=fromKnownError(error,{phase,backend:'unknown'});
 return {...result(failure.phase??phase,failure.family,failure.code),backend:failure.backend};
}
function syncImportTransportBlock(){control.activity.block('import-transport',unverifiedImportResponses().size>0);}
function unverifiedResponse(id:string,accountId=activeAccount){
 importResponseReceipts.mark(accountId,id);
 if(accountId===activeAccount)syncImportTransportBlock();
}
function verifiedResponse(id:string,accountId=activeAccount){
 importResponseReceipts.confirm(accountId,id);
 if(accountId===activeAccount)syncImportTransportBlock();
}
type DomainTerminal=Exclude<WorkerResponse,{type:'progress'}>;
interface DomainSettlement {response:DomainTerminal|null;outcome:OutcomeV1}
/** Keep the exact request receiver until a terminal receipt or observed transport
 * failure, even if lifecycle already invalidated business publication. */
async function invokeDomainWorker(kind:'recovery'|'import',exactWorker:Worker,request:RecoveryRequest|ImportRequest,current:()=>boolean,onProgress?:(bytes:number)=>void,signal?:AbortSignal,ackTimeoutMs?:number):Promise<DomainSettlement>{
 let bridge:RealmAttempt|null=null,sendAttempted=false;
 let detachTransport:()=>void=()=>{};
 let ackTimer:ReturnType<typeof setTimeout>|undefined;
 const cancel=()=>{if(request.type==='import')try{exactWorker.postMessage({version:2,type:'cancel',operationId:request.operationId});}catch{/* Original terminal receiver remains owned. */}};
 if(request.type==='cancel')throw Error('unsupported');
 const id=request.operationId,accountId=activeAccount;
 const settle=(value:DomainSettlement)=>{
  if(value.outcome.recoveryRequired)importResponseReceipts.mark(accountId,id);
  else if(value.response&&value.outcome.status==='confirmed')importResponseReceipts.confirm(accountId,id);
  else return value;
  if(accountId===activeAccount)syncImportTransportBlock();
  return value;
 };
 try{
  bridge=await beginWorkerAttempt(kind,exactWorker,current);
  if(!bridge.current())throw AppFailure.create(makeFailure('admit','storage-unavailable','storage-unavailable','idb'));
  const gate=createResponseGate(request);
  return await new Promise<DomainSettlement>(resolve=>{
   let finished=false;
   const finish=(value:DomainSettlement)=>{if(finished)return;finished=true;resolve(settle(value));};
   const failed=(code:'worker-failed'|'worker-protocol')=>finish({response:null,outcome:workerFailureOutcome(code,sendAttempted)});
   exactWorker.onerror=event=>{event.preventDefault();failed('worker-failed');};
   exactWorker.onmessageerror=()=>failed('worker-protocol');
   exactWorker.onmessage=event=>{
    const checked=gate(event.data);if(checked.kind==='ignored')return;
    if(checked.kind==='protocol'){failed('worker-protocol');return;}
    const m=checked.response;
    if(m.type==='progress'){if(current()&&bridge?.current())onProgress?.(m.bytes);return;}
    finish({response:m,outcome:m.outcome});
   };
   // The final bridge also observes failures on its private control port. Such
   // failures may have no domain reply; record uncertainty before closing it.
   detachTransport=bridge!.onTransportFailure(failed);
   if(finished)return;
   if(!bridge!.current()){
    finish({response:null,outcome:makeOutcome({status:'failed',primary:makeFailure('admit','storage-unavailable','storage-unavailable','idb'),cleanup:null,reconcile:null,writeState:'not-started',closeState:'not-applicable',recoveryRequired:false})});return;
   }
   if(ackTimeoutMs!==undefined)ackTimer=setTimeout(()=>{cancel();failed('worker-failed');},ackTimeoutMs);
   try{if(signal?.aborted){finish({response:null,outcome:workerFailureOutcome('worker-failed',false)});return;}sendAttempted=true;exactWorker.postMessage(request);signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted)cancel();}catch{failed('worker-failed');}
  });
 }catch(error){
  const failure=fromKnownError(error,{phase:null,backend:'unknown'});
  return settle({response:null,outcome:makeOutcome({status:sendAttempted?'uncertain':'failed',primary:failure.code==='unknown'?makeFailure(null,'internal','worker-failed','unknown'):failure,cleanup:null,reconcile:null,writeState:sendAttempted?'unknown':'not-started',closeState:sendAttempted?'unknown':'not-applicable',recoveryRequired:sendAttempted})});
 }finally{
  clearTimeout(ackTimer);
  exactWorker.onmessage=null;exactWorker.onerror=null;exactWorker.onmessageerror=null;
  signal?.removeEventListener('abort',cancel);detachTransport();
  if(bridge)bridge.closeAfterSettlement();else exactWorker.terminate();
 }
}
/** A user-chosen Telegram file is an explicit personal LOCAL copy, not an auth side effect. */
const songStorageResolved=(parked?:ReadonlySet<string>)=>control.activity.resolved||
 !!parked?.size&&control.activity.resolvedExcept('import-transport')&&[...unverifiedImportResponses()].every(id=>parked.has(id));
const songAdmissionIdle=(parked?:ReadonlySet<string>)=>songStorageResolved(parked)&&control.activity.count===queueSaveTokens;
const parkedImportAdmissions=new WeakMap<()=>boolean,ReadonlySet<string>>();
function captureBotAudioImport(libraryMode?:'cache',parked?:ReadonlySet<string>){
 const admitted=captureForeignMutationCurrent(),raw=captureRemovalRaw(),review=sourceReview.captureCurrent();let used=false;
 const allowed=()=>admitted()&&raw()&&review()&&!busy&&!importRecoveryPending(parked)&&!metadataRescanBlocked&&!copyRemovalPending&&!sourceReview.hasReservation()&&!queueForeignBlocked();
 if(!allowed()||botImportActive||!songAdmissionIdle(parked))return null;
 return async(audio:BotDownloadedAudio,signal:AbortSignal,onProgress:(bytes:number)=>void,operationId:string=crypto.randomUUID()):Promise<{state:'saved'|'failed'|'uncertain';trackId:string|null;retryWrite?:boolean;storageUnavailable?:boolean;rejection?:SongImportRejection}>=>{
  if(used||!allowed()||botImportActive||!songAdmissionIdle(parked)||signal.aborted)return {state:'failed',trackId:null};used=true;
  const operation=control.activity.begin();if(!operation)return {state:'failed',trackId:null};const own={};botImportActive=own;emit();
  const current=()=>admitted()&&raw()&&review()&&operation.current()&&botImportActive===own&&!sourceReview.hasReservation()&&!queueForeignBlocked();
  let outcome:OutcomeV1|undefined,confirmed=false,refreshed=false;const diagnostic=beginDiagnostic('import-audio');
  const timing=songTiming(audio),completeTiming=timing?.values.result==='received';
  try{
   if(!current()||signal.aborted)return {state:'failed',trackId:null};
   const suffix=audio.mime==='audio/mpeg'?'.mp3':audio.mime==='audio/mp4'?'.m4a':'.wav';
   const file=new File([audio.blob],audio.target.title.replace(/[\/\\]/g,' ').slice(0,160)+suffix,{type:audio.mime});
   if(parked?.size)parkedImportAdmissions.set(current,parked);
   const request:ImportRequest={version:2,type:'import',operationId,file,expected:{sha256:audio.sha256,title:audio.target.title,artist:audio.target.artist,...(audio.target.durationSeconds!==null&&audio.target.durationSeconds>0?{durationSeconds:audio.target.durationSeconds,
    ...(audio.target.album?{recordingTitle:audio.recordingTitle??audio.target.title,album:audio.target.album}:{})}:{})},...(libraryMode?{libraryMode}:{}),...(parked?.size?{parkedOperationIds:[...parked]}:{})};
   const worker=new Worker(new URL('./imports/import.worker.ts',import.meta.url),{type:'module'});
   const settled=await invokeDomainWorker('import',worker,request,current,bytes=>{if(current()&&!signal.aborted)onProgress(bytes);},signal,120_000);outcome=settled.outcome;
   if(timing?.current()&&settled.response&&'timing' in settled.response&&settled.response.timing){
    const observed=settled.response.timing;
    for(const key of ['analysisMs','writeMs','verifyMs','metadataMs'] as const)timing.values[key]+=observed[key];
    timing.values.backend=observed.backend;
   }
   confirmed=settled.response?.type==='complete'&&outcome.status==='confirmed'&&outcome.writeState==='published';outcomeDiagnostic(diagnostic,outcome);
   if(!current())return {state:confirmed||outcome.recoveryRequired?'uncertain':'failed',trackId:null};
   if(confirmed)verifiedResponse(operationId);else if(outcome.recoveryRequired)unverifiedResponse(operationId);
   // Even a cancellation that loses to commit must reconcile the confirmed receipt.
   const refreshing=performance.now();
   try{await refresh(false,false,diagnostic,'refresh',false,true);refreshed=true;}
   catch{control.activity.block('import-state',true);return {state:'uncertain',trackId:null};}
   finally{if(timing?.current())timing.values.refreshMs+=elapsedMs(refreshing);}
   // Every saved download (listening copies included) is data the browser should not evict; the request itself is once per device.
   if(confirmed)void requestPersistenceOnce();
   if(libraryMode!=='cache'){status=confirmed?'Canción descargada, verificada y guardada en este navegador.':outcome.recoveryRequired?'La copia requiere revisión antes de volver a descargar.':'No se pudo guardar la canción.';emit();}
   return {state:confirmed?'saved':outcome.recoveryRequired?'uncertain':'failed',
    trackId:confirmed&&settled.response?.type==='complete'?settled.response.result.track.id:null,
    ...(outcome.primary?.code==='metadata-duration-mismatch'?{rejection:'import-duration-mismatch' as const}:
     ['metadata-title-mismatch','metadata-artist-mismatch'].includes(outcome.primary?.code??'')?{rejection:'import-tag-mismatch' as const}:{}),
    ...(!confirmed&&['transaction-aborted','storage-unavailable'].includes(outcome.primary?.code??'')?{retryWrite:true}:{}),
    ...(!confirmed&&['quota-exceeded','storage-denied','database-blocked'].includes(outcome.primary?.code??'')?{storageUnavailable:true}:{})};
  }catch{return {state:confirmed||outcome?.recoveryRequired?'uncertain':'failed',trackId:null};}
  finally{if(completeTiming)timing?.finish(confirmed&&refreshed?'saved':confirmed||outcome?.recoveryRequired?'uncertain':signal.aborted?'cancelled':'failed');diagnostics.finish(diagnostic);if(botImportActive===own)botImportActive=null;operation.end();emit();}
 };
}
function captureBotAudioSave(){
 const save=captureBotAudioImport();return save?async(...args:Parameters<typeof save>)=>(await save(...args)).state:null;
}
let selectedSongIntent=0;
let miniPlayerArtistHint:{entryId:string;artist:string}|null=null;
function cancelSelectedSongIntent(){++selectedSongIntent;emit();}
async function rememberCurrentSongAlias(...args:Parameters<typeof rememberSongAlias>){
 if(await rememberSongAlias(...args))await refresh(false,false,null);
}
async function recoverPendingCacheDownloads(signal:AbortSignal,playbackIntent=false):Promise<boolean>{
 const intent=playbackIntent?++selectedSongIntent:selectedSongIntent;
 const accountId=accountController.getSnapshot().user?.id;
 const admitted=captureForeignMutationCurrent(),raw=captureRemovalRaw();
 if(signal.aborted||!accountId||!admitted()||metadataRescanBlocked||copyRemovalPending||botImportActive)return false;
 const pending=new Set(operations.filter(job=>!terminal(job)&&job.libraryMode==='cache'&&job.accountId===accountId).map(job=>job.operationId));
 if(!pending.size)return !importRecoveryPending();
 if(importRecoveryPending(pending)||!songAdmissionIdle(pending))return false;
 const token=control.activity.begin();if(!token)return false;
 const live=()=>!signal.aborted&&(!playbackIntent||intent===selectedSongIntent)&&raw()&&token.current()&&!busy&&!metadataRescanBlocked&&!copyRemovalPending&&!botImportActive&&!collectionBlocked()&&!queueForeignBlocked()&&!sourceReview.hasReservation();
 try{
  const {resolvedIds,remainingUncertain}=await reconcilePendingCacheDownloads(accountId,operations,signal,live);
  if(raw()&&token.current()&&resolvedIds.length){
   for(const id of resolvedIds)verifiedResponse(id);
   await refresh(false,false,null);
  }
  return (!playbackIntent||intent===selectedSongIntent)&&live()&&!remainingUncertain.length&&!importRecoveryPending();
 }catch{return false;}
 finally{token.end();}
}
function captureSongDownload():SongPlaybackAttempt|null {return captureSongPlayback('download');}
// Album acquisition waits for an open storage slot before each lookup or save.
function captureAlbumDownload():SongPlaybackAttempt|null {return captureSongPlayback('download');}
function captureBatchDownload(recoverPending=false):SongPlaybackAttempt|null {return captureSongPlayback('batch',recoverPending);}
function captureSongPlayback(purpose:'playback'|'download'|'batch'='playback',recoverPending=false):SongPlaybackAttempt|null {
 const admitted=captureForeignMutationCurrent(),raw=captureRemovalRaw(),review=sourceReview.captureCurrent();
 if(!admitted()||busy||copyRemovalPending||collectionBlocked()||queueForeignBlocked()||
  !recoverPending&&(copyRemovalBlocked()||!songAdmissionIdle()))return null;
 const intent=purpose==='playback'?++selectedSongIntent:selectedSongIntent;let queueing=false,playUsed=false,rememberedId:string|null=null,primaryArtist:string|null=null,selectedChoice:SongChoice|null=null;
 const current=()=>(purpose!=='playback'||intent===selectedSongIntent)&&raw()&&review()&&(purpose==='batch'||queueing||admitted());
 const parked=new Set<string>();
 const downloadReady=()=>!busy&&!copyRemovalBlocked(parked)&&!queueForeignBlocked()&&songAdmissionIdle(parked);
 const waitForDownload=(signal:AbortSignal)=>waitForSongAdmission({signal,timeoutMs:15_000,
  current:()=>current()&&!importRecoveryPending(parked),
  ready:downloadReady,
  subscribe:changed=>{listeners.add(changed);return()=>{listeners.delete(changed);};},
 });
 const reconcile=async(operationId:string,trackId:string|undefined,signal:AbortSignal,repair:boolean,choice?:SongChoice)=>{
  const accountId=accountController.getSnapshot().user?.id;
  const uncertain={state:'uncertain' as const,trackId:null};
  if(!accountId)return uncertain;
  const token=control.activity.begin();
  if(!token)return uncertain;
  const live=()=>current()&&token.current()&&!signal.aborted&&!busy&&!copyRemovalPending&&!collectionBlocked()&&!queueForeignBlocked();
  try{
   const receipt=await (repair?repairBatchLibraryDownload:reconcileLibraryDownload)(accountId,operationId,trackId,signal,live);
   if(live()&&receipt.state!=='uncertain'){
    if(choice&&receipt.state==='saved'&&receipt.trackId){
     const track=await readRecord<Track>('tracks',receipt.trackId);
     if(!live()||!track||!validAudioFingerprint(track.audioFingerprint))return uncertain;
     await rememberSongAlias(choice,track.id,track.audioFingerprint.sha256,track.audioFingerprint.bytes,live);
    }
    if(repair)verifiedResponse(operationId);
    if(repair||receipt.state==='saved')await refresh(false,false,null);
   }
   return receipt;
  }finally{token.end();}
 };
 return Object.freeze({current,waitForDownload,
  async rememberAlias(choice:SongChoice,trackId:string,signal:AbortSignal){
   if(choice.source==='local')return;
   const live=()=>current()&&!signal.aborted;
   const token=live()?control.activity.begin():null;
   if(!token)return;
   try{
    const track=await readRecord<Track>('tracks',trackId);
    if(live()&&token.current()&&validAudioFingerprint(track?.audioFingerprint)){
     await rememberCurrentSongAlias(choice,trackId,track.audioFingerprint.sha256,track.audioFingerprint.bytes,()=>live()&&token.current());
    }
   }finally{token.end();}
  },
  async inspectDownload(trackId:string,signal:AbortSignal){
   const account=accountController.getSnapshot().user?.id;
   if(!account)return null;
   const result=await inspectLibraryTrackDownload(account,trackId,undefined,signal,current);
   return result.state==='saved'?trackId:null;
  },
  reconcileDownload:(operationId:string,trackId:string,signal:AbortSignal,repair=false)=>reconcile(operationId,trackId,signal,repair),
  reconcileSongDownload:(operationId:string,choice:SongChoice,signal:AbortSignal)=>reconcile(operationId,undefined,signal,true,choice),
  async parkDownload(operationId:string,signal:AbortSignal){
   const accountId=accountController.getSnapshot().user?.id;
   if(accountId&&parked.size<5000&&await canParkImport(operationId,accountId,signal,current))parked.add(operationId);
  },
  async addToLibrary(trackId:string,caller:()=>boolean,signal:AbortSignal){
   const live=()=>{try{return current()&&caller()===true&&!signal.aborted&&!busy&&!copyRemovalBlocked(parked)&&!queueForeignBlocked()&&!botImportActive&&songStorageResolved(parked);}catch{return false;}};
   const admitted=await waitForSongAdmission({current:live,ready:()=>songAdmissionIdle(parked),signal,subscribe:changed=>{listeners.add(changed);return()=>{listeners.delete(changed);};}});
   if(!admitted||!live())return false;
   const management=captureSongManagement(trackId,parked);
   return management?.current()?management.add(live):false;
  },
  async lookup(choice:SongChoice,signal:AbortSignal,repair=false){
   selectedChoice=choice;
   const live=()=>current()&&!signal.aborted;
   primaryArtist=((choice.source==='itunes'||choice.source==='musicbrainz')?choice.searchArtist:choice.source==='lrclib'?choice.artist:null)?.trim()||null;
   if(!downloadReady())await waitForDownload(signal);
   if(!live()||!downloadReady())throw Error('La biblioteca está ocupada.');
   const token=control.activity.begin();if(!token)throw Error('Sin control.');
   try{
    const id=await readSongAlias(choice,()=>live()&&token.current());if(!live())throw Error('cancelled');rememberedId=id;
    if(!id)return null;const track=await readRecord<Track>('tracks',id);if(!live())throw Error('cancelled');
    if(track&&track.id!==id)throw Error('La identidad de la ficha local ha cambiado.');
    if(!track||track.assetId===null)return null;
    const checked=await verifiedAssetDetailed(track.assetId,purpose==='playback'&&!repair?'presence':true);if(!live())throw Error('cancelled');
    if(repair&&(checked.state==='missing'||checked.state==='corrupt')){
     const accountId=accountController.getSnapshot().user?.id;
     if(accountId&&await prepareBatchCopyReplacement(track,accountId,signal,()=>live()&&token.current()))return null;
     throw Error('No se pudo preparar la sustitución de esta copia de Biblioteca.');
    }
    if(checked.state==='missing')return null;
    if(checked.state!=='valid')throw Error('No se pudo verificar la copia local. Revisa Almacenamiento antes de repetir la descarga.');
    if(!validAudioFingerprint(track.audioFingerprint)||checked.asset.sha256!==track.audioFingerprint.sha256||checked.asset.bytes!==track.audioFingerprint.bytes)throw Error('La copia local no coincide con la identidad de audio guardada. Revisa Almacenamiento.');
    if(repair&&(choice.source==='itunes'||choice.source==='musicbrainz')&&catalogRecordingId(track)!==choice.id){
     await rememberCurrentSongAlias(choice,track.id,track.audioFingerprint.sha256,track.audioFingerprint.bytes,()=>live()&&token.current());
    }
    return track.id;
   }finally{token.end();}
  },
  async save(audio:BotDownloadedAudio,choice:SongChoice,signal:AbortSignal,onProgress:(n:number)=>void,operationId?:string){
   if(!downloadReady())await waitForDownload(signal);
   if(!current()||signal.aborted)return {state:'failed' as const,trackId:null};
   importSettling++;
   try{
   const save=captureBotAudioImport('cache',parked);if(!save)return {state:'failed' as const,trackId:null};
   const result=await save(audio,signal,onProgress,operationId);if(result.state!=='saved'||!result.trackId)return result;
   // A matching restored fingerprint keeps the old Track and all its organization.
   const original=rememberedId?await readRecord<Track>('tracks',rememberedId):null;
   const restored=original?.assetId&&original.audioFingerprint?.sha256===audio.sha256&&original.audioFingerprint.bytes===audio.bytes?original:null;
   let trackId=restored?.id??result.trackId;
   if(rememberedId&&trackId!==rememberedId&&current()&&!signal.aborted){const accountId=accountController.getSnapshot().user?.id;if(accountId){trackId=await attachRestoredAccountTrack(accountId,rememberedId,trackId,()=>current()&&!signal.aborted);await refresh(false,false,null);}}
   if(purpose==='batch'&&rememberedId!==trackId)return {state:'uncertain' as const,trackId};
   if(!current()||signal.aborted)return {state:'saved' as const,trackId};
   const token=control.activity.begin();if(!token)return {state:'uncertain' as const,trackId};
   try{await rememberCurrentSongAlias(choice,trackId,audio.sha256,audio.bytes,()=>current()&&!signal.aborted&&token.current());return {state:'saved' as const,trackId};}
   catch{return {state:'uncertain' as const,trackId};}finally{token.end();}
   }finally{importSettling--;emit();}
  },
  async play(trackId:string,caller:()=>boolean,signal:AbortSignal,queueTrackIds?:readonly string[],collectionSlots?:readonly CollectionSlot[]){
   if(purpose!=='playback'||playUsed||signal.aborted||!current()||!caller()||busy||copyRemovalBlocked()||queueForeignBlocked())return 'failed' as const;playUsed=true;
   const guardedPlay=async()=>{
    if(startupStatus.startsWith('Cola lista y pausada.')){startupStatus='Cola preparada.';emit();}
    const entry=player.current,epoch=player.queueEpoch;
    const stop=()=>{if(control.owner&&player.current===entry&&player.queueEpoch===epoch)player.pause();};
    signal.addEventListener('abort',stop,{once:true});
    try{if(signal.aborted||!caller()||!current())return 'failed' as const;
     miniPlayerArtistHint=entry&&primaryArtist?{entryId:entry.id,artist:primaryArtist}:null;emit();await player.play();
     if(signal.aborted||!caller()||!current()){stop();return 'failed' as const;}
     return player.state==='playing'?'playing' as const:player.lastFailure==='autoplay-denied'?'gesture-required' as const:'failed' as const;
    }finally{signal.removeEventListener('abort',stop);}
   };
   const context=collectionSlots?{kind:'album' as const,slots:collectionSlots}:pendingCollectionContext?.slots.some(slot=>slot.trackId===trackId)?pendingCollectionContext:null;
   let slotsWithTrack=context?.slots.map(slot=>{if(slot.trackId===trackId)return slot;if(slot.kind==='album-track'){try{if(createSongResolver(tracks,songAliases)(slot.choice)===trackId)return {...slot,trackId};}catch{/* unresolved */}}return slot;});
   let chosenIdx=slotsWithTrack?.findIndex(slot=>slot.trackId===trackId)??-1;
   if(slotsWithTrack&&chosenIdx<0&&selectedChoice){chosenIdx=slotsWithTrack.findIndex(slot=>slot.kind==='album-track'&&slot.choice.source===selectedChoice?.source&&slot.choice.id===selectedChoice.id);if(chosenIdx>=0)slotsWithTrack=slotsWithTrack.map((slot,index)=>index===chosenIdx?{...slot,trackId}:slot);}
   const planned=slotsWithTrack&&chosenIdx>=0?planInitialCollectionQueue(slotsWithTrack,chosenIdx,id=>id===trackId||isContinuousTrackAvailable(id)):null;
   const orderedIds=planned?.queueTrackIds.length?planned.queueTrackIds:queueTrackIds&&queueTrackIds.length>1&&queueTrackIds.includes(trackId)?[...queueTrackIds]:[trackId];
   const startIndex=orderedIds.indexOf(trackId);
   const settle=<T,>(result:T):T=>{if(context&&pendingCollectionContext===context)pendingCollectionContext=null;return result;};
   const activate=()=>{if(context&&slotsWithTrack&&chosenIdx>=0){activateCollection({queueEpoch:player.queueEpoch,kind:context.kind,slots:slotsWithTrack});pendingCollectionContext=null;}};
   if(orderedIds.length>1&&player.entries.length===orderedIds.length&&player.entries.every((entry,index)=>entry.trackId===orderedIds[index])){if(player.index!==startIndex)player.select(startIndex,false);activate();return settle(await guardedPlay());}
   if(orderedIds.length===1&&player.current?.trackId===trackId){activate();return settle(await guardedPlay());}
   queueing=true;
   const live=()=>current()&&caller();
   try{
    const before=player.queueEpoch;await queue(orderedIds,undefined,[],live,startIndex);
    if(!live()||busy||copyRemovalBlocked()||player.queueEpoch===before||player.current?.trackId!==trackId)return settle('failed' as const);
    activate();return settle(await guardedPlay());
   }catch(error){settle(null);throw error;}finally{queueing=false;}
  },
 });
}
/** Passive album badges must not create/revoke a playback intent. */
function captureSongCopyInspection():SongCopyInspection|null {
 const raw=captureRemovalRaw(),review=sourceReview.captureCurrent();
 const current=()=>raw()&&review()&&!sourceReview.hasReservation();
 if(!current())return null;
 return Object.freeze({current,async inspect(choice:SongChoice,signal:AbortSignal){
  if(!current()||signal.aborted)return {state:'unknown' as const,trackId:null,inLibrary:null};
  const token=control.activity.begin();if(!token)return {state:'unknown' as const,trackId:null,inLibrary:null};
  try{return await readSongCopyStatus(choice,()=>current()&&token.current()&&!signal.aborted);}
  finally{token.end();}
 }});
}
function captureSongManagement(trackId:string,parked?:ReadonlySet<string>):SongManagement|null {
 const admitted=captureForeignMutationCurrent(),raw=captureRemovalRaw(),review=sourceReview.captureCurrent();
 const capturedLists=new Map(playlists.map(list=>[list.id,list.revision]));let used=false;
 const current=()=>admitted()&&raw()&&review()&&!busy&&!copyRemovalBlocked(parked)&&!queueForeignBlocked()&&songAdmissionIdle(parked)&&tracks.some(t=>t.id===trackId);
 if(!current())return null;
 const run=async(work:(live:()=>boolean)=>Promise<unknown>,callerCurrent:()=>boolean=()=>true)=>{
  const callerLive=()=>{try{return callerCurrent()===true;}catch{return false;}};
  if(used||!current()||!callerLive())return false;used=true;const token=control.activity.begin();if(!token)return false;
  const live=()=>admitted()&&raw()&&review()&&token.current()&&callerLive()&&!busy&&!copyRemovalBlocked(parked)&&!queueForeignBlocked();
  try{if(!live())return false;await work(live);await refresh(false,false,null);return live();}
  catch{return false;}finally{token.end();emit();}
 };
 return {current,playReady:player.current?.trackId===trackId,
  add:callerCurrent=>run(live=>addTrackToLibrary(trackId,live),callerCurrent),
  addToPlaylist:(id,callerCurrent)=>run(async live=>{const revision=capturedLists.get(id);if(revision===undefined)throw Error('playlist');await changePlaylist(id,revision,{type:'add',trackId},live);},callerCurrent),
  async play(){if(used||!current()||player.current?.trackId!==trackId)return 'failed';used=true;cancelSelectedSongIntent();const playing=player.play();await playing;return raw()&&player.current?.trackId===trackId?(player.state==='playing'?'playing':player.lastFailure==='autoplay-denied'?'gesture-required':'failed'):'failed';},
 };
}
let preparedLibraryAccount:string|null=null;
let refreshTail=Promise.resolve(),lastLibrarySyncSignature='';
let savedArtists:CatalogArtist[]=[],savedArtistRevision=0;
let savedAlbums:SavedAlbum[]=[],savedAlbumRevision=0,songAliases:SongAliases|null=new Map();
async function saveCatalogAlbum(detail:AlbumDetail,current:()=>boolean,failure?:SavedAlbumFailures):Promise<SaveAlbumResult>{
 const accountId=accountController.getSnapshot().user?.id;
 const mutation=captureForeignMutationCurrent();
 if(!accountId||!current()||!mutation())return {state:'unavailable'};
 const token=control.activity.begin();
 if(!token)return {state:'unavailable'};
 const live=()=>current()&&mutation()&&token.current()&&accountController.getSnapshot().user?.id===accountId;
 try{
  const record=await saveAlbumRecord(accountId,detail,live,failure);
  if(!record||!live())return {state:'unavailable'};
  savedAlbums=[...savedAlbums.filter(album=>album.edition.id!==record.edition.id),record];
  savedAlbumRevision++;emit();
  return {state:'saved',album:record};
 }catch(error){return {state:error instanceof SavedAlbumLimitError?'limit':'unavailable'};}finally{token.end();}
}
async function saveCatalogArtist(artist:CatalogArtist,save:boolean,current:()=>boolean):Promise<boolean>{
 const accountId=accountController.getSnapshot().user?.id;
 if(!accountId||!current())return false;
 const token=control.activity.begin();
 if(!token)return false;
 const live=()=>current()&&token.current()&&accountController.getSnapshot().user?.id===accountId;
 try{
  const next=await setSavedArtist(accountId,artist,save,live);
  if(!live())return false;
  savedArtists=next;savedArtistRevision++;emit();
  return true;
 }catch{return false;}finally{token.end();}
}
const librarySyncWarnings:Partial<Record<LibrarySyncReason,string>>={
 'empty-remote-regression':'Protección activa: se ignoró una respuesta remota vacía y se conservaron tus playlists locales.',
 'stale-revision':'Protección activa: se ignoró una revisión remota anterior y se conservaron tus datos locales.',
 'http-401':'Sesión pendiente de confirmar; tus datos locales se conservan.',
 'http-5xx':'El servidor de biblioteca no está disponible. Tus datos locales se conservan.',
 network:'No se pudo completar la conexión con la biblioteca. Tus datos locales se conservan.',
};
const librarySync=createLibrarySync({read:readAccountLibrary,apply:applyAccountLibrary,remote:accountLibraryRequest,save:(id,revision,document,signal)=>accountLibraryRequest(id,signal,{revision,document}),ready:()=>accountAvailable()&&accountController.getSnapshot().confirmed&&preparedLibraryAccount!==null&&preparedLibraryAccount===activeAccount&&owner&&!busy&&databaseState==='ready'&&!copyRemovalBlocked()&&!queueForeignBlocked()&&control.activity.resolved,changed:()=>{void refresh(false,false,undefined,undefined,true).catch(()=>{});}});
librarySync.subscribe(()=>emit());
addEventListener('online',()=>{
 const state=librarySync.getSnapshot();
 if(state==='unavailable'||state==='pending')void librarySync.retry();
 else void librarySync.sync();
});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')librarySync.nudge();});
librarySync.startPolling();
async function readLibraryOrganization(accountId:string){
 const db=await openExistingDatabase();
 try{
  const tx=admittedTransaction(db,'settings'),done=transactionDone(tx),store=tx.objectStore('settings');
  const [artists,albums,aliases,revision]=await Promise.all([
   readSavedArtistsFrom(store,accountId).catch(()=>null),
   readSavedAlbumsFrom(store,accountId).catch(()=>null),
   readSongAliasesFrom(store).catch(()=>null),
   readAccountLibraryRevisionFrom(store,accountId).catch(()=>null),
  ]);
  await done;
  return {artists,albums,aliases,revision};
 }finally{closeDatabase(db);}
}
function refresh(force=false,updateQueueTitles=true,parent?:Handle|null,failurePhase?:'refresh',fromSync=false,afterImport=false){
 const accountId=accountController.getSnapshot().user?.id??null,auth=accountEpoch;const scope=scopeId,proof=control.proof,admission=databaseGeneration,activityScope=control.activity.scope(),diagnostic=parent===undefined?beginDiagnostic('refresh-library'):parent;
 const current=()=>auth===accountEpoch&&accountId===(accountController.getSnapshot().user?.id??null)&&scope===scopeId&&proof===control.proof&&admission===databaseGeneration&&activityScope();
 const work=refreshTail.then(async()=>{
 const openingLibrary=libraryLoadedFor!==accountId;
 try{
 if(!current())return;
 if(accountId&&preparedLibraryAccount!==accountId){await prepareAccountLibrary(accountId,current);if(!current())return;preparedLibraryAccount=accountId;}
 const accountTracks=(await all<Track>('tracks')).filter(t=>!accountId||t.accountId===accountId).sort((a,b)=>a.createdAt.localeCompare(b.createdAt)||a.id.localeCompare(b.id));
 const loadedTracks=accountId?await tracksWithSpotifyReleases(accountTracks,accountId).catch(()=>accountTracks):accountTracks;
 const nextTracks=reuseRows(tracks,loadedTracks) as Track[];
 const nextAddedTrackIds=reuseSet(addedTrackIds,await readLibraryTrackIds(nextTracks.map(t=>t.id),current));const nextPlaylists=reuseRows(playlists,(await all<Playlist>('playlists')).filter(p=>!accountId||p.accountId===accountId)) as Playlist[];const nextOperations=(await importOperations()).filter(job=>!accountId||job.accountId===accountId);const nextProblems=await importIssues();
 const artistRevision=savedArtistRevision,albumRevision=savedAlbumRevision;
 const organization=accountId?await readLibraryOrganization(accountId).catch(()=>null):{artists:[],albums:[],aliases:new Map(),revision:null};
 if(!current())return;

 if(openingLibrary||fromSync){
  if(organization?.artists&&artistRevision===savedArtistRevision)savedArtists=reuseValue(savedArtists,organization.artists);
  if(organization?.albums&&albumRevision===savedAlbumRevision)savedAlbums=reuseValue(savedAlbums,organization.albums);
  songAliases=reuseValue(songAliases,organization?.aliases??null);tracks=nextTracks;addedTrackIds=nextAddedTrackIds;playlists=nextPlaylists;libraryLoadedFor=accountId;
  lastLibrarySyncSignature=JSON.stringify([accountId,nextTracks.map(t=>[t.id,t.revision,nextAddedTrackIds.has(t.id)]),nextPlaylists]);emit();
 }
 const assets=new Map((await all<LocalAsset>('assets')).map(asset=>[asset.id,asset]));
 const nextAvailability:typeof availability=new Map();
 const checks=new Map<string,Promise<Awaited<ReturnType<typeof verifiedAssetDetailed>>>>();
 if(afterImport){
  const ids=new Set(nextTracks.map(track=>track.assetId));
  const idb=[...assets.values()].filter(asset=>ids.has(asset.id)&&validAsset(asset)&&asset.backend==='idb');
  for(const [id,checked] of await checkIdbAssetPresence(idb))checks.set(id,Promise.resolve(checked));
 }
 let unknown=0,firstFailure:Result|undefined;
 for(let offset=0;offset<nextTracks.length;offset+=8){
  if(!current())return;
  await Promise.all(nextTracks.slice(offset,offset+8).map(async track=>{
   if(track.assetId===null)return;
   const asset=assets.get(track.assetId),generation=validAsset(asset)?`${asset.backend}:${asset.storageKey}:${asset.revision}`:asset===undefined?'missing':'invalid';
   const cached=availability.get(track.id);
   if(!force&&!afterImport&&cached?.generation===generation){nextAvailability.set(track.id,cached);return;}
   let check=checks.get(track.assetId);
   if(!check){check=verifiedAssetDetailed(track.assetId,afterImport?'presence':false);checks.set(track.assetId,check);}
   const checked=await check;
   if(checked.state==='unknown'){++unknown;firstFailure??=localFailure(AppFailure.create(checked.failure),'read');return;}
   nextAvailability.set(track.id,{generation,state:checked.state==='valid'?'available':checked.state==='missing'?'missing':'invalid'});
  }));
 }
 let estimate;try{estimate=await navigator.storage.estimate();}catch{estimate=null;}
 if(!current())return;
 if(organization?.artists&&artistRevision===savedArtistRevision)savedArtists=reuseValue(savedArtists,organization.artists);
 if(organization?.albums&&albumRevision===savedAlbumRevision)savedAlbums=reuseValue(savedAlbums,organization.albums);
 songAliases=reuseValue(songAliases,organization?.aliases??null);
 diagnosticCapabilities=Object.freeze({...diagnosticCapabilities,storageOperation:'succeeded'});
 storedAssets=[...assets.values()].filter(validAsset);tracks=nextTracks;addedTrackIds=nextAddedTrackIds;playlists=nextPlaylists;operations=nextOperations;importProblems=nextProblems;storageEstimate=estimate;
 availability=reuseMap(availability,nextAvailability) as typeof availability;libraryLoadedFor=accountId;
 if(firstFailure){
  diagnostics.complete(diagnostic,failurePhase?{...firstFailure,phase:failurePhase}:firstFailure,parent===undefined?'primary':'refresh');
  availabilityNotice=`No se pudo comprobar la copia local de ${unknown===1?'una canción':songCount(unknown)}. Vuelve a comprobar el almacenamiento.`;
  if(openingLibrary)startupStatus=availabilityNotice;else status=availabilityNotice;
 }else if(availabilityNotice){
  if(status===availabilityNotice)status='';
  if(startupStatus===availabilityNotice)startupStatus='';
  availabilityNotice='';
 }
 if(force||afterImport)artworkRefreshToken++;
 control.activity.block('import-state',false);control.activity.block('opening',false);
 removalEligibleTracks.clear();for(const track of nextTracks){const asset=track.assetId?assets.get(track.assetId):null;if(validAsset(asset)&&asset.bytes<=AUDIO_FILE_MAX_BYTES&&nextAvailability.get(track.id)?.state==='available')removalEligibleTracks.add(track.id);}
 if(updateQueueTitles&&!copyRemovalPending&&!queueForeignBlocked())for(const entry of player.entries){const track=tracks.find(t=>t.id===entry.trackId);if(track)entry.title=track.title;}emit();
 const signature=JSON.stringify([accountId,nextTracks.map(t=>[t.id,t.revision,nextAddedTrackIds.has(t.id)]),nextPlaylists]);if(signature!==lastLibrarySyncSignature){lastLibrarySyncSignature=signature;if(!openingLibrary&&!fromSync)librarySync.changed();}
 }catch(error){if(current()){diagnosticCapabilities=Object.freeze({...diagnosticCapabilities,storageOperation:'failed'});const failure=localFailure(error,'read');diagnostics.complete(diagnostic,failurePhase?{...failure,phase:failurePhase}:failure,parent===undefined?'primary':'refresh');const message='No se pudo actualizar la biblioteca. '+failureText(failure);if(openingLibrary)startupStatus=message;else status=message;emit();throw error;}}finally{if(parent===undefined)diagnostics.finish(diagnostic);}
 });
 refreshTail=work.catch(()=>{});
 return work;
}
async function recoverWork(job:ImportOperation,action:'resume'|'discard'){
 if(!owner||busy||databaseState!=='ready'||copyRemovalPending)return;
 const operation=control.activity.begin();if(!operation)return;
 const accountId=activeAccount,auth=accountEpoch,scope=scopeId,proof=control.proof,diagnostic=beginDiagnostic('recover-import');
 const current=()=>accountId===activeAccount&&auth===accountEpoch&&scope===scopeId&&control.owner&&control.proof===proof&&operation.current();
 const endBusy=startBusy();status='Revisando la copia local…';emit();
 let recoveryWorker:Worker|null=null;
 try{
 recoveryWorker=new Worker(new URL('./imports/recovery.worker.ts',import.meta.url),{type:'module'});
 const request:RecoveryRequest={version:2,type:'recover',requestId:crypto.randomUUID(),operationId:job.operationId,revision:job.revision,action};
 const settled=await invokeDomainWorker('recovery',recoveryWorker,request,current);
 const response={state:settled.response?.type==='recovered'?settled.response.state:null,outcome:settled.outcome};
 if(!current())return;
 const failure=outcomeDiagnostic(diagnostic,response.outcome,'recovery');
 if(response.state){status=response.state==='sealed'?'Copia recuperada y verificada.':'Parcial descartado; tu biblioteca se conserva.';}
 else{status=failure?failureText(failure):'No se pudo confirmar la copia. Se conservan sus datos.';}
 }
 catch{if(current()){outcomeDiagnostic(diagnostic,workerFailureOutcome('worker-failed',false),'recovery');status='No se pudo iniciar la recuperación. Se conservan los datos; revisa la operación antes de reintentar.';}}
 finally{
  if(recoveryWorker){recoveryWorker.onmessage=null;recoveryWorker.onerror=null;recoveryWorker.onmessageerror=null;recoveryWorker.terminate();}
  if(current())try{await refresh(true,true,diagnostic);}catch{if(current()){control.activity.block('import-state',true);status+=' No se pudo actualizar la vista; conserva tus originales y vuelve a comprobar el estado.';}}
  diagnostics.finish(diagnostic);endBusy();operation.end();
 }
}
async function retainProblemWork(issue:ImportIssue){
 if(!owner||busy||databaseState!=='ready'||copyRemovalPending)return;const endBusy=startBusy(),current=captureRemovalRaw();emit();
 try{await retainImportIssue(issue);if(current()){
  if(typeof issue.key==='string')verifiedResponse(issue.key);
  status='Registro revisado: se conservan todos sus archivos. No se ha confirmado ni eliminado esa copia.';
 }}
 catch{if(current())status='No se pudo revisar el registro; se conserva.';}
 finally{try{if(current())await refresh();}catch{if(current()){control.activity.block('import-state',true);status='No se pudo reabrir el almacenamiento. Recarga para revisar el estado.';}}finally{endBusy();}}
}
async function actWork(fn:(current:()=>boolean)=>Promise<unknown>,onRefreshed?:()=>void){
 if(!owner||busy||copyRemovalBlocked()||queueForeignBlocked())return;const scope=scopeId,diagnostic=beginDiagnostic('edit-organization');
 const raw=captureRemovalRaw(),review=sourceReview.captureCurrent();
 const current=()=>raw()&&review()&&!busy&&!copyRemovalBlocked()&&!queueForeignBlocked();
 try{
  try{await fn(current);}catch(error){if(scope===scopeId){const failure=domFailure(error,'write');diagnostics.complete(diagnostic,failure);status=failureText(failure);emit();}return;}
  if(scope!==scopeId||!current())return;
  try{await refresh(false,true,diagnostic);if(scope===scopeId&&current())onRefreshed?.();}
  catch{if(scope===scopeId){status='Cambios guardados. No se pudo actualizar la vista; vuelve a comprobar el estado antes de editar.';emit();}}
 }finally{diagnostics.finish(diagnostic);}
}
async function checkFiles(){
 if(databaseReloadRequired())return;
 const scope=scopeId,auth=accountEpoch,proof=control.proof,hadPending=unverifiedImportResponses().size>0,hadDatabaseBlock=databaseRecoverable();
 const activityScope=control.activity.scope();
 const current=()=>auth===accountEpoch&&scope===scopeId&&proof===control.proof&&control.owner&&activityScope();
 if(hadDatabaseBlock)databaseRetries.add(current);
 try{await refresh(true,!copyRemovalPending);if(!current())return;await revalidateDatabaseTransport(proof,current);if(!current())return;if(databaseRecoverable()){databaseState='ready';control.activity.block('database',false);}if(databaseState==='ready'&&!copyRemovalStartup)await readRemovalStartup(current);if(!current())return;for(const job of operations)if(terminal(job))verifiedResponse(job.operationId);
 if(unverifiedImportResponses().size){status='La respuesta sigue sin poder confirmarse. Conserva los originales y revisa las copias pendientes; si no hay un registro verificable, cierra esta entrada y vuelve a abrir.';emit();}}
 catch{if(current()){status='No se pudo comprobar el almacenamiento. Conserva tus originales y vuelve a revisar el estado.';emit();}return;}
 finally{if(hadDatabaseBlock)databaseRetries.delete(current);}

 if(current()&&hadPending&&!unverifiedImportResponses().size){status='Los registros locales ya confirman el resultado. Revisa la biblioteca antes de repetir una descarga.';emit();}
 else if(current()&&hadDatabaseBlock&&databaseState==='ready'&&!unverifiedImportResponses().size){status='Base local abierta y revisada. Comprueba las copias pendientes antes de continuar.';emit();}
}
async function queueWork(ids:string[],saved?:Snapshot,restoreWarnings:string[]=[],callerCurrent:()=>boolean=()=>true,startIndex=0){
 if(!callerCurrent()||!owner||busy||copyRemovalBlocked()||queueForeignBlocked()||!sourceReview.canPrepare())return;deferredQueueRestore=null;const operation=control.activity.begin();if(!operation)return;
 const scope=scopeId,proof=control.proof,admission=databaseGeneration;
 const owns=()=>scope===scopeId&&proof===control.proof&&control.owner&&operation.current();
 const current=()=>owns()&&callerCurrent()&&databaseState==='ready'&&admission===databaseGeneration;
 const preparation=sourceProtection.beginPreparation(saved?saved.entries.map(entry=>entry.trackId):ids,current);
 const announce=(message:string)=>{if(saved)startupStatus=message;else status=message;};
 const sourceAbort=new AbortController(),diagnostic=beginDiagnostic('prepare-queue');let sourcePublished=false;let phase:Phase='validate';let known:Result|undefined;const endBusy=startBusy(true);player.pause();queueFailure.clear();announce('Preparando cola…');emit();
 try{
 let restored=saved;let missing=0;
 if(saved){
 phase='read';
 const integrity=await controllerVerifiesLocalPlayback()?'presence':true;
 if(!current())return;
 const plan=await planQueueRestore(saved,async id=>{const track=tracks.find(t=>t.id===id);return !!track&&track.assetId!==null&&await restoreAssetAvailable(track.assetId,integrity);});
 if(!current())return;restored=plan.snapshot;missing=plan.missing;
 if(!restored.entries.length){known=result('verify','integrity','asset-missing');throw null;}
 }
 const byTrack=new Map(tracks.map(track=>[track.id,track]));
 const requested=restored?restored.entries:ids.map(trackId=>({id:crypto.randomUUID(),trackId}));
 phase='read';
 const manifests=new Map<string,LocalAsset>();
 const db=await openExistingDatabase();
 try{
  if(!current())return;
  const tx=admittedTransaction(db,'assets'),done=transactionDone(tx),store=tx.objectStore('assets');
  const assetIds=new Set(requested.map(entry=>byTrack.get(entry.trackId)?.assetId).filter((id):id is string=>typeof id==='string'));
  await Promise.all([done,...[...assetIds].map(async id=>{
   const asset=copySourceAsset(await request(store.get(id)));
   if(asset?.id===id)manifests.set(id,asset);
  })]);
 }finally{closeDatabase(db);}
 if(!current())return;
 const planned=requested.flatMap((entry,index)=>{
  const track=byTrack.get(entry.trackId),asset=track?.assetId?manifests.get(track.assetId):undefined;
  if(!track||!asset)return [];
  const fingerprint=track.audioFingerprint;
  if(validAudioFingerprint(fingerprint)&&(fingerprint.sha256!==asset.sha256||fingerprint.bytes!==asset.bytes))return [];
  return [{entry,track,asset,index}];
 });
 if(!preparation.setPlanned(planned.map(row=>row.track.id)))return;
 missing+=requested.length-planned.length;
 if(!planned.length){known=result('verify','integrity','asset-missing');throw null;}
 phase='transport';
 const attempt=startLocalSourcePreparation(planned.map(row=>row.asset),proof,{signal:sourceAbort.signal,current,deadlineAt:performance.now()+30000,verifyOnRead:true,reserveBlob:preparation.reserveBlob});
 const prepared=await attempt.result;
 if(prepared.kind!=='prepared'){
  await attempt.settled;
  throw AppFailure.create(prepared.kind==='failed'?prepared.failure:makeFailure('transport','cancelled','cancelled','none'));
 }
 const bundle=prepared.prepared.bundle;
 const entries=planned.map(({entry,track},i)=>({id:entry.id,trackId:track.id,title:track.title,src:bundle.sources[i].url}));
 preparation.stage(bundle,entries);
 if(!current()||!preparation.publish())return;
 sourcePublished=true;
 suspendedSnapshot=undefined;
 const keepSelection=restored?.currentEntryId!==null;
 replacingQueueSelection=keepSelection;
 try{
  if(!keepSelection)player.suspend();
  player.setQueue(entries);if(!keepSelection)player.state='paused';if(restored)player.restoreModes(restored.repeat,restored.shuffleOrder);
 }finally{replacingQueueSelection=false;}
 const index=restored?entries.findIndex(e=>e.id===restored.currentEntryId):planned.findIndex(row=>row.index>=startIndex);
 // A saved null selection unloads the old element before setQueue. Other
 // replacements select a new occurrence before releasing the old bundle.
 if(keepSelection)player.select(index>=0?index:0,false,index>=0?restored?.position??0:0);
 else installMediaSession();
 if(!saved){status='';startupStatus='';}
 const queueReady='Cola lista y pausada. Pulsa Reproducir.'+(missing?` ${missing} entradas sin audio se omitieron. Podrás volver a descargarlas cuando esté disponible la conexión a Telegram.`:'')+(restoreWarnings.length?' '+restoreWarnings.join(' '):'')+(transportNotice?' '+transportNotice:'');
 startupStatus=queueReady;
 }catch(error){if(!current())return;const failure=known??localFailure(error,phase);diagnostics.complete(diagnostic,failure);announce((saved?'No se pudo recuperar toda la cola. Se conserva la cola guardada y tu organización. ':'')+failureText(failure)+' Vuelve a comprobar el almacenamiento o prepara otra selección.');if(!saved){queueFailure.fail(failureText(failure));emit();}}
 finally{
  // Record the primary error above before best-effort resource settlement.
  // Keep Activity admitted through cleanup; an old finally never clears a new scope.
  try{if(!sourcePublished)sourceAbort.abort();await preparation.settle();}
  finally{
   if(owns()&&!sourcePublished&&(saved?startupStatus:status)==='Preparando cola…')announce('Se detuvo la preparación de la cola.');
   diagnostics.finish(diagnostic);endBusy();operation.end();if(sourcePublished&&current())schedulePositionSave('state');
  }
 }
}
function playbackPosition():QueuePosition{
 return {currentEntryId:player.current?.id??null,position:player.current?(audio.readyState===0&&player.pendingRestorePosition!==null?player.pendingRestorePosition:Number.isFinite(audio.currentTime)?audio.currentTime:0):0,repeat:player.repeat};
}
function snapshot():Snapshot|undefined{
 if(suspendedSnapshot)return suspendedSnapshot;
 if(!player.entries.length)return;
 return {version:1,entries:player.entries.map(({id,trackId})=>({id,trackId})),...playbackPosition(),shuffleOrder:player.shuffleOrder?[...player.shuffleOrder]:null};
}
type QueueCheckpoint={key:string;structure:Snapshot};
let savedCheckpoint:QueueCheckpoint|undefined;
function writeQueueCheckpoint(store:IDBObjectStore,key:string,value:QueuePosition,getStructure:()=>Snapshot){
 const existing=savedCheckpoint?.key===key?savedCheckpoint:undefined;
 const checkpoint=existing??{key,structure:getStructure()};
 if(!existing)store.put(checkpoint.structure,'library-playback');
 store.put(queuePositionRecord(checkpoint.structure,value),queuePositionKey);
 return checkpoint;
}
async function flushQueue(saved:Snapshot,key:string,current:()=>boolean=()=>true){
 const db=await openExistingDatabase();
 try{
  const tx=admittedTransaction(db,'settings','readwrite'),done=transactionDone(tx);
  try{if(!current())throw Error('queue-stale');const checkpoint=writeQueueCheckpoint(tx.objectStore('settings'),key,saved,()=>saved);if(!current())throw Error('queue-stale');await done;savedCheckpoint=checkpoint;}
  catch(error){try{tx.abort();}catch{/* settled */}await done.catch(()=>{});throw error;}
 }finally{closeDatabase(db);}
}
async function evictFromQueue(trackIds:readonly string[],assetIds:readonly string[]):Promise<boolean>{
 continuousCollection.clear();pendingCollectionContext=null;
 const current=captureRemovalRaw(),evictTracks=new Set(trackIds),evictAssets=new Set(assetIds);
 for(const track of tracks)if(evictTracks.has(track.id)&&track.assetId)evictAssets.add(track.assetId);
 const fingerprints=new Set(storedAssets.filter(asset=>evictAssets.has(asset.id)).map(asset=>`${asset.sha256}:${asset.bytes}`));
 for(const track of tracks)if(track.assetId&&evictAssets.has(track.assetId)||track.audioFingerprint&&fingerprints.has(`${track.audioFingerprint.sha256}:${track.audioFingerprint.bytes}`))evictTracks.add(track.id);
 const matchesSource=(source:{asset:Readonly<LocalAsset>|null})=>!!source.asset&&(evictAssets.has(source.asset.id)||fingerprints.has(`${source.asset.sha256}:${source.asset.bytes}`));
 const matches=(protection:ReturnType<typeof sourceProtection.getReadonlySnapshot>)=>
  !!(protection.current&&(evictTracks.has(protection.current.trackId)||matchesSource(protection.current.source)))||
  protection.prepared.some(ref=>evictTracks.has(ref.trackId)||matchesSource(ref.source))||protection.retainedSources.some(matchesSource);
 let protection=sourceProtection.getReadonlySnapshot();
 let persistedQueue:Snapshot|undefined;
 try{await writes;if(!current())return false;const raw=await readRecord<unknown>('settings','library-playback');if(raw!==undefined){const normalized=normalizeSnapshot(raw);if(!normalized)return false;persistedQueue=normalized.snapshot;}}catch{return false;}
 if(!current())return false;
 if(!player.entries.some(e=>evictTracks.has(e.trackId))&&!suspendedSnapshot?.entries.some(e=>evictTracks.has(e.trackId))&&!savedCheckpoint?.structure.entries.some(e=>evictTracks.has(e.trackId))&&!persistedQueue?.entries.some(e=>evictTracks.has(e.trackId))&&!matches(protection))return current()&&!protection.unknown;
 queueInsertions.cancelAll('replaced');await queueInsertions.whenSettled();if(!current())return false;
 const before=player.entries.length?snapshot():(suspendedSnapshot??savedCheckpoint?.structure??persistedQueue);const survivingEntries=(before?.entries??[]).filter(e=>!evictTracks.has(e.trackId));
 const ids=new Set(survivingEntries.map(e=>e.id));const currentEntryId=before?.currentEntryId&&ids.has(before.currentEntryId)?before.currentEntryId:null;
 const saved:Snapshot={version:1,entries:survivingEntries,currentEntryId,position:currentEntryId?before?.position??0:0,repeat:before?.repeat??player.repeat,shuffleOrder:before?.shuffleOrder?.filter(id=>ids.has(id))??null};
 player.suspend();player.setQueue([]);suspendedSnapshot=undefined;clearMediaSession();sourceProtection.invalidateScope();await sourceProtection.releaseUnused();
 protection=sourceProtection.getReadonlySnapshot();if(!current()||protection.unknown||matches(protection))return false;
 try{await writes;if(!current())return false;await flushQueue(saved,playbackCheckpointKey(),current);return current();}catch{return false;}
}
const playbackCheckpointKey=()=>`${accountEpoch}:${scopeId}:${player.queueRevision}`;
let saveFailureBurst=false;let saveFailureScope=diagnostics.scope();
function saveLatestQueue(caller:()=>boolean=()=>true,allowEmpty=false,silent=false):Promise<'saved'|'not-saved'>{
 const raw=captureRemovalRaw(),review=sourceReview.captureCurrent();
 const current=()=>{try{return raw()&&review()&&caller()&&!copyRemovalBlocked()&&!queueInsertionUncertain;}catch{return false;}};
 if(!current())return Promise.resolve('not-saved');
 const operation=control.activity.begin(silent);if(!operation)return Promise.resolve('not-saved');++queueSaveTokens;
 const diagnostic=beginDiagnostic('save-position'),diagnosticScope=diagnostics.scope();
 const guard=()=>operation.current()&&current();
 const work=writes.then(async():Promise<'saved'|'not-saved'>=>{
  if(!guard())return 'not-saved';
  // Take the latest position after opening the transaction; the queue is only
  // serialized when its revision changes.
  const db=await openExistingDatabase();let record:{tx:IDBTransaction;current:()=>boolean}|undefined;
  try{
   if(!guard()||(!allowEmpty&&!suspendedSnapshot&&!player.entries.length))return 'not-saved';
   const tx=admittedTransaction(db,'settings','readwrite'),done=transactionDone(tx);record={tx,current:guard};queueSaveTransactions.add(record);
   try{
    if(!guard()){tx.abort();await done.catch(()=>{});return 'not-saved';}
    const value=suspendedSnapshot??playbackPosition();
    const checkpoint=writeQueueCheckpoint(tx.objectStore('settings'),playbackCheckpointKey(),value,()=>snapshot()??{version:1,entries:[],...value,shuffleOrder:null});
    if(!guard())try{tx.abort();}catch{/* commit winner */}
    await done;savedCheckpoint=checkpoint;return 'saved';
   }
   catch(error){try{tx.abort();}catch{/* settled */}await done.catch(()=>{});throw error;}
  }finally{if(record)queueSaveTransactions.delete(record);closeDatabase(db);}
 }).then(value=>{if(value==='saved'&&operation.current()&&diagnosticScope())saveFailureBurst=false;return value;}).catch((error):'not-saved'=>{
 if(!operation.current())return 'not-saved';if(diagnosticScope()){if(!saveFailureScope()){saveFailureBurst=false;saveFailureScope=diagnostics.scope();}
 if(!saveFailureBurst){diagnostics.complete(diagnostic,domFailure(error,'write'));saveFailureBurst=true;status='No se pudo guardar la posición. Tu biblioteca se conserva.';emit();}}
 return 'not-saved';}).finally(()=>{diagnostics.finish(diagnostic);--queueSaveTokens;operation.end();});
 writes=work.then(()=>{});return work;
}
let positionTimer:ReturnType<typeof setTimeout>|undefined;
let lastPositionSave=0,positionSaving=false;
function savePosition(){
 clearTimeout(positionTimer);positionTimer=undefined;
 if(!control.owner||busy||configuring||insertionCommitInProgress||copyRemovalBlocked()||queueInsertionUncertain)return;
 if(!suspendedSnapshot&&!player.entries.length&&!savedCheckpoint?.key.startsWith(`${accountEpoch}:${scopeId}:`))return;
 lastPositionSave=Date.now();positionSaving=true;
 void saveLatestQueue(undefined,true,true).finally(()=>{positionSaving=false;});
}
function schedulePositionSave(change:'state'|'progress'){
 if(!control.owner||busy||configuring||insertionCommitInProgress)return;
 if(change==='progress'&&player.state==='playing'){
  const interval=document.visibilityState==='hidden'?15000:2000;
  if(!positionSaving&&Date.now()-lastPositionSave>=interval)savePosition();
 }else{
  clearTimeout(positionTimer);
  const current=captureRemovalRaw();
  positionTimer=setTimeout(()=>{positionTimer=undefined;if(current())savePosition();},350);
 }
}
let mediaSessionIdentity:string|null=null;
let mediaSessionArtwork:{trackId:string;image:MediaImage}|null=null;
const mediaSessionArtworkWindow=new MediaSessionArtworkWindow();
let mediaSessionArtworkKeys:ReadonlyMap<string,string>=new Map();
let mediaSessionEntryId:string|null=null;
let mediaSessionPositionSyncAt=0;
let mediaSessionPositionDuration:number|null=null;
let replacingQueueSelection=false;
function updateMediaSessionArtwork(trackId:string,image:MediaImage|null,previousUrl?:string){
 if(image){if(!owner||player.current?.trackId!==trackId)return;mediaSessionArtwork={trackId,image};}
 else if(mediaSessionArtwork?.image.src===previousUrl)mediaSessionArtwork=null;
 syncMediaSession();
}
function mediaSessionDuration(track:Track|undefined):number{
 if(Number.isFinite(audio.duration)&&audio.duration>0)return audio.duration;
 if(track&&Number.isFinite(track.duration)&&track.duration>0)return track.duration;
 return NaN;
}
function updateMediaSessionPosition(track:Track|undefined,force=false):boolean{
 if(!('mediaSession'in navigator)||!owner)return false;
 const hasCurrent=!!player.current;
 const duration=hasCurrent?mediaSessionDuration(track):NaN;
 const nextDuration=hasCurrent&&Number.isFinite(duration)&&duration>0?duration:null;
 const durationChanged=nextDuration!==mediaSessionPositionDuration;
 if(!force&&!durationChanged&&mediaSessionPositionSyncAt>0&&Date.now()-mediaSessionPositionSyncAt<1000)return false;
 const published=syncMediaSessionPosition(navigator.mediaSession,duration,audio.currentTime,audio.playbackRate??1,hasCurrent);
 mediaSessionPositionDuration=published?nextDuration:null;
 mediaSessionPositionSyncAt=published?Date.now():0;
 return durationChanged&&published;
}
function syncMediaSession(force=false,rebind=false){
 if(!('mediaSession'in navigator)||!owner)return;
 const track=tracks.find(t=>t.id===player.current?.trackId);
 const metadata=player.current?{title:player.current.title,artist:track?.artist??'Artista desconocido',album:track?displayTrackAlbum(track)??'':'',artwork:mediaSessionImages(mediaSessionArtworkWindow,player.current.trackId,mediaSessionArtwork?.trackId===player.current.trackId?mediaSessionArtwork.image:undefined,()=>{if(!track)return undefined;const key=mediaSessionArtworkKeys.get(track.id)??sharedArtworkKey(track);return artworkCache.get(key)?.blob;})}:null,key=JSON.stringify(metadata);
 const metadataChanged=key!==mediaSessionIdentity;
 if(metadataChanged){navigator.mediaSession.metadata=metadata?new MediaMetadata(metadata):null;mediaSessionIdentity=key;}
 const state=mediaSessionPlaybackState(player.state,player.activeIntent,!!player.current);if(navigator.mediaSession.playbackState!==state)navigator.mediaSession.playbackState=state;
 const durationReady=updateMediaSessionPosition(track,force);
 if(player.current&&(rebind||metadataChanged||durationReady))installMediaSession();
}
player.subscribe(playerChange=>{
 continuousCollection.observePlayer(playerChange);
 const change=playerChange==='pause'?'state':playerChange;
 if(change==='state'){
  queueFailure.observePlayerState(player.state);
  if(player.state==='playing'&&startupStatus.startsWith('Cola lista y pausada.'))startupStatus='Cola preparada.';
  sourceProtection.observePlayer();
  if(!replacingQueueSelection){const currentId=player.current?.id??null,entryChanged=currentId!==mediaSessionEntryId;mediaSessionEntryId=currentId;const shouldRebind=entryChanged||player.state==='playing'||player.state==='paused';syncMediaSession(shouldRebind,shouldRebind);}
 }else if(change==='progress'&&owner&&'mediaSession'in navigator){updateMediaSessionPosition(tracks.find(t=>t.id===player.current?.trackId));}
 schedulePositionSave(change);
 if(change==='state')emit();
});
function clearMediaSession(){mediaSessionIdentity=null;mediaSessionArtwork=null;mediaSessionEntryId=null;mediaSessionPositionSyncAt=0;mediaSessionPositionDuration=null;if('mediaSession'in navigator)clearMediaSessionState(navigator.mediaSession);}
function resumeMediaAction(action:MediaResumeAction,transferred=false){
 if(action==='play'){
  if(!transferred){if(!player.retryAdvance('media-session'))void player.play();}
  else if(!player.activeIntent)void player.play();
 }else if(action==='previoustrack')player.previous();
 else if(player.following()>=0)player.next();
 else continuousCollection.requestNextPending();
}
function installMediaSession(){if(!('mediaSession'in navigator))return;const scope=scopeId;
 const guard=(action:MediaResumeAction|'pause'|'seekto',handler:MediaSessionActionHandler):MediaSessionActionHandler=>details=>{
  if(scope===scopeId&&accountAvailable()&&!updateNavigationLocked&&!busy&&(action==='pause'||!collectionBlocked())){
   if(control.owner){cancelSelectedSongIntent();handler(details);return;}
   if(action==='play'||action==='nexttrack'||action==='previoustrack'){
    if(pageDeparture){
     void pageDeparture.then(()=>{
      if(scope===scopeId&&accountAvailable()&&!updateNavigationLocked&&!control.owner)void useThisTab(true,action);
      else advanceTrace.record('discarded-media-action');
     });
    }else void useThisTab(true,action);
    return;
   }
  }
  advanceTrace.record('discarded-media-action');
 };
 bindMediaSessionHandlers(navigator.mediaSession,{
  play:guard('play',()=>resumeMediaAction('play')),
  pause:guard('pause',()=>{continuousCollection.cancelPrefetch();player.pause();}),
  nexttrack:guard('nexttrack',()=>resumeMediaAction('nexttrack')),
  previoustrack:guard('previoustrack',()=>resumeMediaAction('previoustrack')),
  seekto:guard('seekto',details=>{if(details.seekTime!==undefined)player.seek(details.seekTime);}),
 });
}
async function prepareRelease(){
 continuousCollection.clear();pendingCollectionContext=null;
 const saved=snapshot(),key=playbackCheckpointKey();suspendedSnapshot=saved;
 ++scopeId;diagnostics.resetScope();player.suspend();clearMediaSession();
 sourceProtection.invalidateScope();await sourceProtection.releaseUnused();
 await writes;
 if(saved)await flushQueue(saved,key);
}
function releaseBlocked(){let pending=true;try{pending=!!sessionStorage.getItem('pulso-web:organization:pending-operation');}catch{/* Unknown tracking remains blocked. */}return busy||copyRemovalBlocked()||queueForeignBlocked()||pending;}
async function cede(){try{
 const released=await control.cede(prepareRelease,releaseBlocked);
 status=released?'Control cedido. Los bytes ya entregados a un lector no se pueden retirar.':'No se puede ceder: termina las operaciones y resuelve los resultados pendientes. Después confirma de nuevo.';
 }catch{status='No se pudo guardar la cola. Conservas el control, con el audio detenido. Reintenta Ceder control o prepara la cola de nuevo.';}emit();}
function finishTransferPlay(){
 const intent=transferPlayIntent;if(!intent||intent.scheduled)return;
 const hidden=()=>!intent.mediaSession&&document.visibilityState==='hidden';
 // An occupied recheck can still be followed by a correlated release.
 if(intent.generation!==databaseGeneration||hidden()||['refused','cancelled','unsupported','failed'].includes(control.transferState)){transferPlayIntent=null;return;}
 if(control.transferState!=='acquired'||!control.owner||busy||startupQueueAttempt||deferredQueueRestore||copyRemovalBlocked()||queueForeignBlocked()||!control.activity.resolved)return;
 if(!player.entries.length){transferPlayIntent=null;status='Control disponible en esta pestaña. No hay una cola guardada para reproducir.';return;}
 const current=captureRemovalRaw();intent.scheduled=true;
 queueMicrotask(()=>{if(transferPlayIntent!==intent)return;transferPlayIntent=null;if(!current()||hidden()||busy||copyRemovalBlocked()||queueForeignBlocked()||!control.activity.resolved)return;resumeMediaAction(intent.action,true);});
}
async function useThisTab(withPlayback=false,mediaAction?:MediaResumeAction){
 if(!control.supported||databaseState!=='ready'||control.state==='cediendo'||mediaAction&&control.state!=='sin-control'){
  if(mediaAction)advanceTrace.record('discarded-media-action');return;
 }
 transferPlayIntent=withPlayback?{generation:databaseGeneration,action:mediaAction??'play',mediaSession:!!mediaAction}:null;
 status=withPlayback?'Solicitando el control para reproducir aquí…':'Solicitando el control para esta pestaña…';
 // Start the new ownership intent before observers inspect the previous outcome.
 try{
  const request=control.useHere(!!mediaAction);emit();await request;
  if(mediaAction&&control.transferState!=='acquired')advanceTrace.record('discarded-media-action');
 }catch{transferPlayIntent=null;status='No se pudo transferir el control. Reintenta cuando termine la operación de la otra pestaña.';}
 emit();
}
function cancelTabTransfer(){transferPlayIntent=null;control.cancelTransfer();emit();}
// Later user interaction cancels a pending Play, including interactions that resolve a recovery gate.
document.addEventListener('pointerdown',()=>{transferPlayIntent=null;},true);
document.addEventListener('keydown',event=>{if(['Tab','Escape','Enter',' '].includes(event.key))transferPlayIntent=null;},true);
document.addEventListener('visibilitychange',()=>{
 advanceTrace.record(document.visibilityState==='hidden'?'hidden':'visible');
 if(document.visibilityState==='hidden'){
  if(!transferPlayIntent?.mediaSession)transferPlayIntent=null;savePosition();
  if(owner&&player.current)updateMediaSessionPosition(tracks.find(t=>t.id===player.current?.trackId),true);
 }else if(owner&&player.current){player.resumeAfterInterruption('visible');syncMediaSession(true,true);}
});
function retainPlaybackContinuation(){
 const playback=player.captureContinuation(),saved=snapshot();
 if(playback&&saved&&accountAvailable()&&databaseState==='ready'&&!updateNavigationLocked)playbackContinuation={account:accountEpoch,saved,playback};
}
function revokePlaybackScope(){
 continuousCollection.clear();pendingCollectionContext=null;
 suspendedSnapshot=snapshot();++scopeId;diagnostics.resetScope();player.suspend();clearMediaSession();
 if(accountAvailable())installMediaSession();
 sourceProtection.invalidateScope();void sourceProtection.releaseUnused();
 queueInsertions.cancelAll('revoked');
}
window.addEventListener('pagehide',event=>{
 advanceTrace.record(event.persisted?'pagehide-persisted':'pagehide');
 if(event.persisted)retainPlaybackContinuation();else playbackContinuation=null;
 transferPlayIntent=null;
 const saved=snapshot(),key=playbackCheckpointKey();
 pageDeparture=control.hide(async()=>{await writes;if(saved)await flushQueue(saved,key);},releaseBlocked);
 revokePlaybackScope();
});
window.addEventListener('pageshow',event=>{
 if(!event.persisted)return;
 advanceTrace.record('pageshow-persisted');
 startupStatus='Página recuperada sin control. Comprueba la disponibilidad; si hay operaciones pendientes, cierra esta entrada y vuelve a abrir.';emit();
 const continuation=playbackContinuation,departure=pageDeparture;
 if(continuation&&departure)void departure.then(()=>{
  if(continuation===playbackContinuation&&departure===pageDeparture&&accountAvailable()&&databaseState==='ready'&&control.state==='sin-control'&&!updateNavigationLocked)void control.acquire();
 });
});
// Realm-local native storage signals never authorize data cleanup or recovery.
// A blocked open can be retried explicitly; version changes require a new document.
const databaseAdmitted=()=>databaseState==='ready'||databaseRecoverable()&&[...databaseRetries].some(current=>current());
registerDatabaseOpenGuard(databaseAdmitted);
registerDatabaseUseGuard(databaseAdmitted);
function applyDatabaseLifecycle(state:DatabaseLifecycleState){
 advanceTrace.record(`idb-${state}`);
 transferPlayIntent=null;
 if(databaseReloadRequired()||databaseState===state)return;
 continuousCollection.clear();pendingCollectionContext=null;
 ++databaseGeneration;
 queueInsertions.cancelAll('revoked');
 databaseState=state;copyRemovalPending=true;copyRemovalStartup=null;metadataRescanBlocked=true;control.activity.block('metadata-rescan',true);control.activity.block('database',true);
 revokeDatabaseWorkerAttempts(state);
 if(databaseRecoverable()){
  retireDatabaseRealm();
  status=state==='connection-closed'?'Se interrumpió el acceso a la base local. Reintenta la apertura para revisar los datos.':'La base local está bloqueada. Cierra las otras entradas de Pulso y reintenta la apertura.';
  emit();return;
 }
 playbackContinuation=null;suspendedSnapshot=snapshot();configuring=true;++scopeId;
 // Local native notification invalidates before close. A remote realm already
 // revoked itself; this document invalidates synchronously on receipt.
 control.activity.invalidate();player.suspend();clearMediaSession();
 sourceProtection.invalidateScope();void sourceProtection.releaseUnused();busyOwner=null;busy=false;
 retireDatabaseRealm();
 diagnosticCapabilities=Object.freeze({...diagnosticCapabilities,storageOperation:'failed'});
 status=state==='version-incompatible'?'Esta versión no admite la base local. Abre la versión actualizada para continuar.':'La base local cambió de versión. Abre la versión actual para revisar la biblioteca.';
 emit();
}
subscribeDatabaseLifecycle(applyDatabaseLifecycle);
registerDatabaseRealmHost({
 capture(kind,callerCurrent){
  if(!control.owner||databaseState!=='ready'||!callerCurrent()||((kind==='import'||kind==='batch')&&(importRecoveryPending(parkedImportAdmissions.get(callerCurrent))||metadataRescanBlocked||copyRemovalPending)))return null;
  const resource=control.activity.begin();if(!resource)return null;
  const scope=scopeId,proof=control.proof;
  return {current:()=>scope===scopeId&&proof===control.proof&&control.owner&&databaseState==='ready'&&resource.current()&&callerCurrent(),onLifecycle:applyDatabaseLifecycle,end:()=>resource.end()};
 },
 onLifecycle:applyDatabaseLifecycle,
});
attachDatabaseTransportLifecycle(applyDatabaseLifecycle);
let accountQueue:Snapshot|undefined,accountQueueOwner:string|null=null;
let artworkAccount:string|null=null,artworkCache=new PlayerArtworkCache();
let artworkPrefetcher:ArtworkPrefetcher|null=null;
// The playlist enrichment shares the Worker's per-IP budget with the cover prefetcher: the latter waits while it runs.
let spotifyCatalogFlights=0;
function currentArtworkPrefetcher(){if(artworkCache.signal.aborted)return null;if(artworkPrefetcher?.cache!==artworkCache){artworkPrefetcher?.dispose();artworkPrefetcher=new ArtworkPrefetcher({cache:artworkCache,provider:new PlayerArtworkProvider((...a)=>fetch(...a)),spotifyRelease:readSpotifyRelease,idle:()=>spotifyCatalogFlights===0&&!busy&&!prefetchPausedBySettings&&!collectionGate&&!botImportActive&&!albumCoordinator.running&&librarySync.getSnapshot()!=='syncing'});}return artworkPrefetcher;}
function artworkAccountBoundary(next:string|null,status:ReturnType<typeof accountController.getSnapshot>['status']){
 if(next===artworkAccount&&!artworkCache.signal.aborted)return;
 mediaSessionArtworkWindow.clear();
 mediaSessionArtworkKeys=new Map();
 mediaSessionArtwork=null;
 artworkCache.retire();
 // Cross-tab notifications temporarily clear the principal while rechecking it.
 if(!next&&status==='checking')return;
 if(artworkAccount&&artworkAccount!==next)void purgeArtworkAccount(artworkAccount);
 artworkAccount=next;
 artworkCache=new PlayerArtworkCache(next??undefined);
 if(next&&status==='signed-in')void retainArtworkAccount(next,artworkCache.signal);
}
function accountBoundary(){
 const {user,status:accountStatus}=accountController.getSnapshot(),next=user?.id??null;
 artworkAccountBoundary(next,accountStatus);
 if(next===activeAccount)return;
 continuousCollection.clear();pendingCollectionContext=null;queueFailure.clear();
 const previous=activeAccount,key=playbackCheckpointKey();accountEpoch++;
  organizationIntents.cancel();activeAccount=next;libraryLoadedFor=null;if(previous){status='';startupStatus='';}librarySync.account(next);preparedLibraryAccount=null;lastLibrarySyncSignature='';savedArtists=[];savedArtistRevision++;savedAlbums=[];savedAlbumRevision++;songAliases=new Map();tracks=[];playlists=[];addedTrackIds=new Set();availability=new Map();operations=[];
 if(previous){
  accountQueue=snapshot();accountQueueOwner=previous;transferPlayIntent=null;playbackContinuation=null;cancelSelectedSongIntent();queueInsertions.cancelAll('user');control.cancelTransfer();audio.pause();player.suspend();player.setQueue([]);clearMediaSession();
  syncImportTransportBlock();
  if(control.owner&&control.activity.idle&&!releaseBlocked()){
   const saved=accountQueue;
   void control.cede(async()=>{await prepareRelease();if(saved)await flushQueue(saved,key);accountQueue=undefined;},releaseBlocked).then(released=>{if(released&&accountAvailable()&&control.state==='sin-control')void control.acquire();}).catch(()=>{control.activity.close();});
  }else control.activity.close();
 }else syncImportTransportBlock();
 if(next){
  if(control.state==='con-control'){
   control.activity.reopen();
   if(libraryOpening||!copyRemovalStartup)void openLibrary();
   else{installMediaSession();if(accountQueueOwner===next&&accountQueue?.entries.length){deferredQueueRestore={saved:accountQueue,warnings:[],current:captureRemovalRaw()};accountQueue=undefined;resumeStartupQueue();}void refresh(true,false).catch(()=>{});}
  }
  else void control.acquire();
  if(!control.supported){startupStatus='Este navegador no dispone de Web Locks. Reproducción y mutaciones bloqueadas.';void refresh().catch(()=>{});}
 }
 emit();
}
accountController.subscribe(accountBoundary);
accountController.subscribeConfirmed(user=>{if(user.id===activeAccount)librarySync.sessionConfirmed();});
accountBoundary();void accountController.load();reuseInstalledWindow(window);
const prefetchCardKey=(card:PrefetchCard)=>albumArtworkKey({editionId:card.editionId,album:card.label,artist:card.artist});

function App(){
 countRender('app');
 const account=React.useSyncExternalStore(accountController.subscribe,accountController.getSnapshot);
 const [setupReadyFor,setSetupReadyFor]=React.useState<string|null>(null);
 const onSetupReady=React.useCallback((ready:boolean)=>setSetupReadyFor(ready?account.user?.id??null:null),[account.user?.id]);
 const librarySyncState=React.useSyncExternalStore(librarySync.subscribe,librarySync.getSnapshot);
 const librarySyncDiag=React.useSyncExternalStore(librarySync.subscribe,librarySync.getDiagnostics);
 const syncWarning=librarySyncDiag.lastReason&&librarySyncWarnings[librarySyncDiag.lastReason];
 const [,render]=React.useReducer(n=>n+1,0);React.useEffect(()=>{listeners.add(render);return()=>{listeners.delete(render);};},[]);
 const enrichmentScope=`${account.user?.id}:${scopeId}:${control.proof}:${databaseGeneration}`;
 const catalogFlight=React.useRef<{id:string;controller:AbortController}|null>(null);
 const [spotifyCatalog,setSpotifyCatalog]=React.useState<{id:string;progress:SpotifyCatalogProgress|null;state:'running'|'done'|'failed'|'rateLimited'}|null>(null);
 React.useEffect(()=>{
  setSpotifyCatalog(null);
  return()=>{catalogFlight.current?.controller.abort();catalogFlight.current=null;};
 },[enrichmentScope]);
 function startSpotifyCatalog(id:string){
  const userId=account.user?.id,scope=captureRemovalRaw();
  if(!userId||!scope()||catalogFlight.current?.id===id)return;
  catalogFlight.current?.controller.abort();
  const controller=new AbortController();
  const flight={id,controller};
  catalogFlight.current=flight;spotifyCatalogFlights++;
  const active=()=>catalogFlight.current===flight&&scope();
  setSpotifyCatalog({id,progress:null,state:'running'});
  let lastLinked=-1,refreshPending=Promise.resolve();
  const reload=()=>{refreshPending=refreshPending.then(async()=>{if(active())await refresh(false,false,null);}).catch(()=>{});return refreshPending;};
  void (async()=>{
   try{
    const progress=await enrichSpotifyPlaylist(userId,id,controller.signal,active,value=>{
     if(!active()||controller.signal.aborted)return;
     setSpotifyCatalog({id,progress:value,state:'running'});
     if(value.linked>lastLinked&&value.linked>0&&(value.linked<=4||value.linked-lastLinked>=4)){lastLinked=value.linked;void reload();}
    });
    await reload();
    if(active())setSpotifyCatalog({id,progress,state:'done'});
   }catch(error){
    await reload();
    if(active())setSpotifyCatalog(old=>({id,progress:old?.progress??null,state:error instanceof RateLimited?'rateLimited':'failed'}));
   }finally{spotifyCatalogFlights--;if(catalogFlight.current===flight)catalogFlight.current=null;}
  })();
 }
 const mutationCurrent=captureForeignMutationCurrent(),replacementCurrent=captureReplacementCurrent(),insertionCurrent=captureInsertionCurrent();
 const viewAct=(...args:Parameters<typeof act>)=>mutationCurrent()?act(...args):Promise.resolve();
 const viewQueue=(...args:Parameters<typeof queue>)=>replacementCurrent()?queue(...args):Promise.resolve();
 const viewRecover=(...args:Parameters<typeof recover>)=>mutationCurrent()?recover(...args):Promise.resolve();
 const viewRetain=(...args:Parameters<typeof retainProblem>)=>mutationCurrent()?retainProblem(...args):Promise.resolve();
 function addSelection(rows:readonly {key:string;track:Track}[],placement:Placement,event?:React.MouseEvent<HTMLButtonElement>){
  if(!insertionCurrent())return;
  const gesture=event?.nativeEvent??event??{};let intent=insertionGestures.get(gesture);
  if(!intent){const selection:SelectedOccurrence[]=rows.map(({key,track})=>Object.freeze({selectionKey:key,trackId:track.id,entryId:crypto.randomUUID()}));intent=Object.freeze({intentId:crypto.randomUUID(),placement,selection:Object.freeze(selection)});insertionGestures.set(gesture,intent);}
  if(!insertionPresentations.has(intent.intentId))insertionPresentations.set(intent.intentId,captureRemovalRaw());
  const accepted=queueInsertions.enqueue(intent,{current:insertionCurrent});
  // The presentation lives until the intent settles: `uncertain` can still follow `inserted`.
  if(accepted.kind==='accepted'){const id=intent.intentId;void accepted.handle.settled.then(()=>{insertionPresentations.delete(id);});}
  if(accepted.kind==='rejected'){status=accepted.reason==='queue-limit'?'La cola completa admite hasta 1000 entradas. No se añadió la selección.':accepted.reason==='pending-limit'?'Hay demasiadas adiciones en espera. Espera a que terminen.':'No se puede añadir esta selección ahora. La cola se conserva.';emit();}
 }
 const [page,setPage]=React.useState<'inicio'|'buscar'|'biblioteca'>('inicio');
 React.useEffect(()=>{
  const pending=pendingDownloadAfterUpdate(account.user?.id);
  if(pending?.kind==='song'||pending?.kind==='album')setPage(pending.kind==='album'&&pending.fromLibrary?'biblioteca':'buscar');
 },[account.user?.id]);

 const [settingsOpen,setSettingsOpen]=React.useState(false);
 prefetchPausedBySettings=settingsOpen;
 const [settingsSection,setSettingsSection]=React.useState<'general'|'connections'|'tools'>('general');
 const [libraryTab,setLibraryTab]=React.useState<'playlists'|'albums'|'artists'|null>(null);
 const [libraryDetail,setLibraryDetail]=React.useState(false);
 const [libraryAlbumTarget,setLibraryAlbumTarget]=React.useState<HTMLDivElement|null>(null);
 const [libraryAlbumSelection,setLibraryAlbumSelection]=React.useState<{
  album:Omit<LibraryAlbumPage,'onBack'|'options'|'fixedDetail'|'onShowLocalTracks'>;saved:boolean;groupKey:string;scope:string;opener:HTMLButtonElement;
 }|null>(null);
 const libraryAlbumScope=JSON.stringify([accountEpoch,scopeId,control.proof,databaseGeneration]);
 const [libraryArtistSelection,setLibraryArtistSelection]=React.useState<{id:CatalogArtist['id'];accountId:string;proof:string}|null>(null);
 const libraryArtist=libraryArtistSelection&&libraryArtistSelection.accountId===account.user?.id&&libraryArtistSelection.proof===control.proof&&!libraryDetail
  ?savedArtists.find(artist=>artist.id===libraryArtistSelection.id):undefined;
 const libraryArtistReturn=React.useRef<{opener:HTMLButtonElement;scroll:number}|null>(null);
 const libraryArtistTab=React.useRef<HTMLButtonElement>(null);
 const [restoreArtistFocus,setRestoreArtistFocus]=React.useState(false);
 React.useLayoutEffect(()=>{
  if(!restoreArtistFocus)return;
  setRestoreArtistFocus(false);
  if(page!=='biblioteca'||settingsOpen||libraryDetail||libraryArtist)return;
  const point=libraryArtistReturn.current;
  if(!point)return;
  libraryArtistReturn.current=null;
  const target=point.opener.isConnected?point.opener:libraryArtistTab.current;
  target?.focus({preventScroll:true});
  window.scrollTo(0,point.scroll);
 },[restoreArtistFocus,page,settingsOpen,libraryDetail,libraryArtist]);
 function closeLibraryArtist(){
  setLibraryArtistSelection(null);setRestoreArtistFocus(true);
 }
 const libraryOpener=React.useRef<HTMLButtonElement|null>(null);
 const settingsHeading=React.useRef<HTMLHeadingElement>(null),settingsOpener=React.useRef<HTMLButtonElement>(null);
 const [collectionDownloadTarget,setCollectionDownloadTarget]=React.useState<HTMLDivElement|null>(null);
 const [storageDownloadTarget,setStorageDownloadTarget]=React.useState<HTMLDivElement|null>(null);
 const [musicSearchTarget,setMusicSearchTarget]=React.useState<HTMLDivElement|null>(null);
 const [views,setViews]=React.useState({buscar:emptyShellView(),biblioteca:emptyShellView()});
 const destination=page==='buscar'?'buscar':'biblioteca';
 const {query,listId,groupMode,groupKey,favorites,present}=views[destination];
 function updateView(patch:Partial<ShellView>){setViews(old=>({...old,[destination]:{...old[destination],...patch}}));}
 const setQuery=(query:string)=>updateView({query});const setListId=(listId:string)=>updateView({listId});
 const setGroupMode=(groupMode:ShellView['groupMode'])=>updateView({groupMode});const setGroupKey=(groupKey:string)=>updateView({groupKey});
 const [name,setName]=React.useState('');const [theme,setTheme]=React.useState(()=>{const t=typeof document!=='undefined'?document.documentElement.dataset.theme:undefined;return t==='light'||t==='system'?t:'dark';});
 React.useEffect(()=>{themeSetter=setTheme;return()=>{if(themeSetter===setTheme)themeSetter=null;};},[]);
 const [discardId,setDiscardId]=React.useState<string|null>(null);
 const [rescanTrackId,setRescanTrackId]=React.useState<string|null>(null);
 const rescanHeading=React.useRef<HTMLHeadingElement>(null);
 const rescanOpener=React.useRef<HTMLButtonElement|null>(null),rescanIntent=React.useRef(0);
 const rescanFocus=React.useRef<{kind:'open'|'close';current:()=>boolean;opener:HTMLButtonElement|null}|null>(null);
 const [removalRequest,setRemovalRequest]=React.useState<{identity:object;track:Track}|null>(null);
 const removalHeading=React.useRef<HTMLHeadingElement>(null),removalOpener=React.useRef<HTMLButtonElement|null>(null);
 const removalFocus=React.useRef<{kind:'open'|'close';current:()=>boolean;opener:HTMLButtonElement|null}|null>(null);
 const removalKey=removalScopeKey();
 const removalHost=React.useMemo<CopyRemovalHost>(()=>({activity:control.activity,
  canStart:()=>owner&&!busy&&!copyRemovalBlocked()&&control.activity.idle,
  canRecover:()=>owner&&!busy&&databaseState==='ready'&&!importRecoveryPending()&&!metadataRescanBlocked&&!botImportActive&&!collectionBlocked(),
  captureRaw:captureRemovalRaw,reserve:target=>sourceReview.reserve(target),
  blocking:(blocked,inactive)=>setCopyRemovalBlocking(removalKey,blocked,inactive),
  refresh:()=>refresh(true,false,null),changed:()=>{},
 }),[removalKey]);
 const collectionHeading=React.useRef<HTMLHeadingElement>(null),collectionOpener=React.useRef<HTMLButtonElement|null>(null);
 const collectionKey=removalKey;
 const collectionController=React.useMemo(()=>{const reason=`collection-removal:${collectionKey}:${crypto.randomUUID()}`;return createCollectionRemovalController({activity:control.activity,
  canStart:()=>collectionKey===removalScopeKey()&&owner&&!busy&&!copyRemovalBlocked()&&!queueForeignBlocked()&&!botImportActive&&!deferredQueueRestore&&sourceReview.canPrepare()&&control.activity.idle,
  captureRaw:captureRemovalRaw,evictFromQueue,
  clearExtraCaches:async()=>{const id=accountController.getSnapshot().user?.id;if(!id)return false;const ok=await purgeArtworkAccount(id);if(accountController.getSnapshot().user?.id!==id)return false;mediaSessionArtworkWindow.clear();artworkCache.retire();artworkCache=new PlayerArtworkCache(id);artworkRefreshToken++;clearCatalogArtworkCaches();clearSearchCaches();emit();return ok;},
  gate:active=>{if(active){if(collectionKey!==removalScopeKey())return;collectionGate=collectionKey;control.activity.block(reason,true);}else{control.activity.block(reason,false);if(collectionGate===collectionKey)collectionGate=null;}emit();},
  reserve:target=>{control.activity.block(reason,false);try{return sourceReview.reserve(target);}finally{control.activity.block(reason,true);}},refresh:()=>refresh(true,false,null),
  adopt:snapshot=>{if(collectionKey!==removalScopeKey())return;copyRemovalStartup={key:collectionKey,snapshot};++removalRecoveryEpoch;setCopyRemovalBlocking(collectionKey,snapshot.unknown||snapshot.pending.length>0,true);},
  removed:selection=>{
   if(selection.kind==='playlist')albumCoordinator.removeQueued?.(libraryDownloadKey('playlist:'+selection.id));
   if(selection.kind==='album'){
    const album=savedAlbums.find(item=>savedAlbumGroupKey(item.edition.id)===selection.key);
    if(album)albumCoordinator.removeQueued?.(albumDownloadKey(album.edition.id));
    else albumCoordinator.removeQueued?.(libraryDownloadKey('group:'+selection.key));
   }
  },
  checkpoint:current=>{if(current())void saveLatestQueue(current,true);},changed:()=>emit(),
 });},[collectionKey]);
 const downloadRemovalController=React.useMemo(()=>{const reason=`download-removal:${collectionKey}:${crypto.randomUUID()}`;return createDownloadRemovalController({activity:control.activity,
  canStart:()=>collectionKey===removalScopeKey()&&owner&&!busy&&!copyRemovalBlocked()&&!queueForeignBlocked()&&!botImportActive&&!deferredQueueRestore&&sourceReview.canPrepare()&&control.activity.idle,
  captureRaw:captureRemovalRaw,evictFromQueue,
  gate:active=>{if(active){if(collectionKey!==removalScopeKey())return;collectionGate=collectionKey;control.activity.block(reason,true);}else{control.activity.block(reason,false);if(collectionGate===collectionKey)collectionGate=null;}emit();},
  reserve:target=>{control.activity.block(reason,false);try{return sourceReview.reserve(target);}finally{control.activity.block(reason,true);}},refresh:()=>refresh(true,false,null),
  adopt:snapshot=>{if(collectionKey!==removalScopeKey())return;copyRemovalStartup={key:collectionKey,snapshot};++removalRecoveryEpoch;setCopyRemovalBlocking(collectionKey,snapshot.unknown||snapshot.pending.length>0,true);},
  checkpoint:current=>{if(current())void saveLatestQueue(current,true);},changed:()=>emit(),
 });},[collectionKey]);
 const routeHeading=React.useRef<HTMLHeadingElement>(null),playerHeading=React.useRef<HTMLHeadingElement>(null);
 const createInput=React.useRef<HTMLInputElement>(null);
 const [playerOpen,setPlayerOpen]=React.useState(false);
 const [playerView,setPlayerView]=React.useState<PlayerView>('player');
 const returnContext=React.useRef<{page:typeof page;scroll:number;opener:HTMLButtonElement}|null>(null);
 const navigationIntent=React.useRef(0);
 const routeScroll=React.useRef({inicio:0,buscar:0,biblioteca:0});
 // Only shell-delayed focus/scroll uses this generation; row commit focus has its own contract.
 const shellInteraction=React.useRef(0);
 React.useLayoutEffect(()=>{
  const cancel=()=>{++shellInteraction.current;};
  const key=(event:KeyboardEvent)=>{if(['Tab','ArrowDown','ArrowUp','PageDown','PageUp','Home','End',' '].includes(event.key))cancel();};
  document.addEventListener('focusin',cancel,true);document.addEventListener('pointerdown',cancel,true);
  document.addEventListener('keydown',key,true);window.addEventListener('blur',cancel);
  window.addEventListener('wheel',cancel,{passive:true});window.addEventListener('touchmove',cancel,{passive:true});
  return()=>{cancel();document.removeEventListener('focusin',cancel,true);document.removeEventListener('pointerdown',cancel,true);document.removeEventListener('keydown',key,true);window.removeEventListener('blur',cancel);window.removeEventListener('wheel',cancel);window.removeEventListener('touchmove',cancel);};
 },[]);
 function shellResponse(){
  const intent=navigationIntent.current,interaction=shellInteraction.current,scope=scopeId,proof=control.proof,hadControl=control.owner;
  return()=>intent===navigationIntent.current&&interaction===shellInteraction.current&&scope===scopeId&&proof===control.proof&&hadControl===control.owner;
 }
 function rescanResponse(){const current=shellResponse(),intent=rescanIntent.current,activity=control.activity.scope(),admission=databaseGeneration;return()=>intent===rescanIntent.current&&admission===databaseGeneration&&activity()&&current();}
 function openRemoval(track:Track,opener:HTMLButtonElement){
  if(!mutationCurrent()||!removalHost.canStart()||!removalEligibleTracks.has(track.id)){removalUnavailable();return;}
  removalOpener.current=opener;removalFocus.current={kind:'open',current:rescanResponse(),opener};
  setRemovalRequest({identity:{},track});
 }
 function removalUnavailable(){removalFocus.current=null;removalOpener.current=null;status='No se pudo iniciar la retirada. Espera a que terminen las operaciones y vuelve a revisar la copia.';emit();}
 function openPendingRemoval(opener:HTMLButtonElement){removalOpener.current=opener;removalFocus.current={kind:'open',current:rescanResponse(),opener};}
 function focusRemoval(){
  const intent=removalFocus.current;if(!intent||!intent.current())return;
  const fallback=settingsOpen?settingsHeading.current:playerOpen?playerHeading.current:page==='inicio'?document.getElementById('home-heading'):routeHeading.current;
  const dest=intent.kind==='open'?removalHeading.current:intent.opener?.isConnected&&!intent.opener.disabled&&intent.opener.getClientRects().length?intent.opener:fallback;
  if(!dest)return;removalFocus.current=null;dest.focus({preventScroll:true});dest.scrollIntoView({behavior:'auto',block:intent.kind==='open'?'start':'nearest',inline:'nearest'});
 }
 function closeRemoval(){removalFocus.current={kind:'close',current:rescanResponse(),opener:removalOpener.current};removalOpener.current=null;setRemovalRequest(null);requestAnimationFrame(focusRemoval);}
 function openCollection(selection:import('./library/collection-removal').CollectionSelection,title:string,opener:HTMLButtonElement,options?:{cacheMode?:'audio'|'all'}){
 continuousCollection.clear();pendingCollectionContext=null;
  if(!mutationCurrent())return;const current=rescanResponse();
  if(!collectionController.start(selection,title,options))return;
  collectionOpener.current=opener;requestAnimationFrame(()=>{if(current()&&collectionController.getView().visible){collectionHeading.current?.focus({preventScroll:true});collectionHeading.current?.scrollIntoView({block:'start'});}});
 }
 function openDownloadRemoval(ids:string[],title:string,opener:HTMLButtonElement){
  if(!mutationCurrent())return;
  const entries=ids.flatMap(id=>{const asset=storedAssets.find(a=>a.id===id),track=tracks.find(t=>t.assetId===id&&removalEligibleTracks.has(t.id));return asset&&track?[{trackId:track.id,trackRevision:track.revision,asset}]:[];});
  if(downloadRemovalController.start(entries,title))collectionOpener.current=opener;
 }
 function closeCollection(){const current=rescanResponse(),opener=collectionOpener.current;collectionOpener.current=null;requestAnimationFrame(()=>{if(current()){const target=opener?.isConnected&&!opener.disabled?opener:settingsOpen?settingsHeading.current:routeHeading.current;target?.focus({preventScroll:true});target?.scrollIntoView({block:'nearest'});}});}
 function openRescan(trackId:string,opener:HTMLButtonElement){
  if(!mutationCurrent()||!owner||busy||copyRemovalBlocked())return;
  ++rescanIntent.current;rescanOpener.current=opener;rescanFocus.current={kind:'open',current:rescanResponse(),opener};setRescanTrackId(trackId);emit();
 }
 function closeRescan(){
  ++rescanIntent.current;rescanFocus.current={kind:'close',current:rescanResponse(),opener:rescanOpener.current};rescanOpener.current=null;setRescanTrackId(null);emit();
 }
 React.useLayoutEffect(()=>{
  const pending=rescanFocus.current;if(!pending)return;rescanFocus.current=null;if(!pending.current())return;
  const opener=pending.opener;
  const fallback=settingsOpen?settingsHeading.current:playerOpen?playerHeading.current:page==='inicio'?document.getElementById('home-heading'):routeHeading.current;
  const destination=pending.kind==='open'?rescanHeading.current:opener?.isConnected&&opener.getClientRects().length?opener:fallback;
  if(destination){destination.focus({preventScroll:true});destination.scrollIntoView({behavior:'auto',block:pending.kind==='open'?'start':'nearest',inline:'nearest'});}
 });
 function navigate(next:typeof page){setSettingsOpen(false);++navigationIntent.current;const current=shellResponse();moveFocus.current=null;favoriteFocus.current=null;returnContext.current=null;setPlayerOpen(false);setPlayerView('player');routeScroll.current[page]=window.scrollY;setPage(next);requestAnimationFrame(()=>{if(current())window.scrollTo(0,routeScroll.current[next]);});return current;}
 function openPlayer(opener:HTMLButtonElement){++navigationIntent.current;const current=shellResponse();moveFocus.current=null;favoriteFocus.current=null;returnContext.current={page,scroll:window.scrollY,opener};setPlayerOpen(true);requestAnimationFrame(()=>{if(!current())return;playerHeading.current?.focus({preventScroll:true});const surface=playerHeading.current?.closest<HTMLElement>('.player-surface');if(surface)surface.scrollTop=0;});}
 function closePlayer(){++navigationIntent.current;const current=shellResponse();const context=returnContext.current;returnContext.current=null;setPlayerOpen(false);setPlayerView('player');if(!context)return;setPage(context.page);requestAnimationFrame(()=>{if(!current())return;window.scrollTo(0,context.scroll);(context.opener.isConnected?context.opener:context.page==='inicio'?document.getElementById('home-heading'):routeHeading.current)?.focus({preventScroll:true});});}
 function showLibrary(view:Partial<ShellView>|null,opener:HTMLButtonElement|null=null,album:typeof libraryAlbumSelection=null){
  libraryOpener.current=opener;
  setLibraryAlbumSelection(album);
  setLibraryArtistSelection(null);
  setLibraryDetail(view!==null);
  setViews(old=>({...old,biblioteca:{...emptyShellView(),...view}}));
 }
 function openLibraryAlbum(group:(typeof libraryAlbums)[number],opener:HTMLButtonElement){
  const artworkUrl=group.saved?group.artworkUrl:group.trackIds.map(id=>catalogCovers.get(id)).find(Boolean);
  // Local mode mounts no Telegram panel, which owns the album page: show the downloaded songs from here instead.
  if(group.editionId!==undefined&&account.status!=='local')showLibrary(group.saved?{}:{groupMode:'albums',groupKey:group.key},opener,{album:{title:group.label,artist:group.artist,editionId:group.editionId,artworkUrl},saved:group.saved,groupKey:group.key,scope:libraryAlbumScope,opener});
  else showLibrary({groupMode:'albums',groupKey:group.key},opener);
 }
 function closeLibraryDetail(){const current=shellResponse(),opener=libraryOpener.current;showLibrary(null);requestAnimationFrame(()=>{if(current())(opener?.isConnected?opener:routeHeading.current)?.focus({preventScroll:true});});}
 function closeSettings(){setSettingsOpen(false);requestAnimationFrame(()=>settingsOpener.current?.focus());}
 const layers:(()=>void)[]=[];
 if(account.user){
  if(page==='biblioteca'&&(libraryDetail||libraryArtist))layers.push(libraryDetail?()=>{if(albumPage)closeAlbumPage();else closeLibraryDetail();}:closeLibraryArtist);
  if(settingsOpen)layers.push(closeSettings);
  if(playerOpen){layers.push(closePlayer);if(playerView!=='player')layers.push(()=>setPlayerView('player'));}
 }
 useShellHistory(layers);
 function openSpotifyPlaylist(id:string){
  if(!playlists.some(list=>list.id===id))return;
  setLibraryTab('playlists');showLibrary({listId:id});
  const current=navigate('biblioteca');
  requestAnimationFrame(()=>{if(current())routeHeading.current?.focus({preventScroll:true});});
 }
 const playAuth=accountEpoch,playScope=scopeId,playProof=control.proof,playGeneration=databaseGeneration;const playCurrent=()=>accountAvailable()&&playAuth===accountEpoch&&playScope===scopeId&&playProof===control.proof&&playGeneration===databaseGeneration;
 const play=()=>{if(!playCurrent()||collectionBlocked())return;if(!owner){void useThisTab(true);return;}transferPlayIntent=null;if(!busy&&player.entries.length){cancelSelectedSongIntent();void player.play();}};const pause=()=>{if(!playCurrent())return;transferPlayIntent=null;if(owner&&!busy&&player.current){cancelSelectedSongIntent();continuousCollection.cancelPrefetch();player.pause();}};
 React.useLayoutEffect(()=>{
  const bars=[document.querySelector<HTMLElement>('.shell-nav'),document.querySelector<HTMLElement>('.mini-player')];
  const measure=()=>bars.forEach((bar,i)=>document.documentElement.style.setProperty(i?'--mini-height':'--nav-height',`${bar&&getComputedStyle(bar).position==='fixed'&&(i!==0||window.innerWidth<1024)?bar.getBoundingClientRect().height:0}px`));
  measure();const observer=typeof ResizeObserver==='undefined'?null:new ResizeObserver(measure);const fallback=observer?null:new MutationObserver(measure);bars.forEach(bar=>{if(bar)fallback?.observe(bar,{subtree:true,childList:true,characterData:true});});bars.forEach(bar=>{if(bar)observer?.observe(bar);});window.addEventListener('resize',measure);
  return()=>{observer?.disconnect();fallback?.disconnect();window.removeEventListener('resize',measure);};
 },[!!player.current,!!account.user]);
 React.useEffect(()=>{document.documentElement.dataset.theme=theme;const media=window.matchMedia('(prefers-color-scheme: light)');const sync=()=>{const light=theme==='light'||(theme==='system'&&media.matches);document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach(meta=>{meta.content=light?'#faf7f8':'#000000';});};sync();media.addEventListener('change',sync);return()=>media.removeEventListener('change',sync);},[theme]);
 React.useEffect(()=>{let mounted=true;void readRecord<string>('settings','theme').then(value=>{if(mounted&&databaseState==='ready'&&value&&['system','light','dark'].includes(value)){saveThemeCopy(value);setTheme(value);document.documentElement.dataset.theme=value;}}).catch(()=>{/* Appearance is optional; storage lifecycle owns the blocking notice. */});return()=>{mounted=false;};},[]);
 React.useEffect(()=>{setViews(old=>{let changed=false;const next={...old};for(const route of ['buscar','biblioteca']as const){if(old[route].listId&&!playlists.some(l=>l.id===old[route].listId)){next[route]={...old[route],listId:''};changed=true;}}return changed?next:old;});},[playlists]);
 const selected=playlists.find(l=>l.id===listId);
 const libraryTracks=React.useMemo(()=>tracks.filter(t=>addedTrackIds.has(t.id)),[tracks,addedTrackIds]);
 // Favorites and revisions never reach grouping or covers: keep these inputs stable across such edits.
 const groupingRef=React.useRef<{tracks:readonly Track[];library:readonly Track[]}>({tracks:[],library:[]});
 groupingRef.current={tracks:stableList(groupingRef.current.tracks,tracks,sameForGrouping),library:stableList(groupingRef.current.library,libraryTracks,sameForGrouping)};
 const groupingTracks=groupingRef.current.tracks as Track[],groupingLibraryTracks=groupingRef.current.library as Track[];
 const libraryAlbums=React.useMemo(()=>{countRender('libraryAlbumCards');return libraryAlbumCards(groupingLibraryTracks,savedAlbums,songAliases,groupingTracks);},[groupingLibraryTracks,savedAlbums,songAliases,groupingTracks]);
 const looseLibraryAlbums=React.useMemo(()=>libraryAlbums.filter(group=>!group.saved),[libraryAlbums]);
 const albumCoverTracks=(ids:readonly string[])=>{
  return [...new Set(ids)].sort((a,b)=>Number(availability.get(b)?.state==='available')-Number(availability.get(a)?.state==='available')).slice(0,6);
 };
 const homeLists=React.useMemo(()=>homePlaylists(playlists),[playlists]);
 const albumArtwork=React.useMemo(()=>{
  const covers=new Map<string,string>(),editions=new Map<string,string|number>();
  for(const track of groupingTracks){const url=trackCatalogRelease(track)?.artworkUrl;if(url)covers.set(track.id,url);}
  const resolve=createSongResolver(groupingTracks,songAliases);
  for(const album of savedAlbums){
   for(const {trackId} of resolvedAlbumTracks(album,resolve))if(trackId){
    if(!covers.has(trackId)&&album.edition.artworkUrl)covers.set(trackId,album.edition.artworkUrl);
    if(!editions.has(trackId))editions.set(trackId,album.edition.id);
   }
  }
  for(const group of libraryAlbums){
   const url=(group.saved?group.artworkUrl:undefined)??group.trackIds.map(id=>covers.get(id)).find(Boolean);
   for(const id of group.trackIds){
    if(url&&!covers.has(id))covers.set(id,url);
    if(group.editionId!==undefined&&group.editionId!==null&&!editions.has(id))editions.set(id,group.editionId);
   }
  }
  return {covers,editions};
 },[groupingTracks,savedAlbums,songAliases,libraryAlbums]);
 const catalogCovers=albumArtwork.covers;
 const artworkKeys=React.useMemo(()=>new Map(groupingTracks.map(track=>[track.id,sharedArtworkKey(track,albumArtwork.editions.get(track.id))])),[groupingTracks,albumArtwork]);
 const artworkIdentity=React.useMemo(()=>({keys:artworkKeys,revision:artworkRefreshToken}),[artworkKeys,artworkRefreshToken]);
 React.useEffect(()=>{mediaSessionArtworkKeys=artworkKeys;},[artworkKeys]);
 const artworkProvider=React.useMemo(()=>new PlayerArtworkProvider((...args)=>fetch(...args)),[accountEpoch,account.user?.id]);
 const trackIndex=React.useMemo(()=>new Map(tracks.map(t=>[t.id,t])),[tracks]);
 const currentEntryId=player.current?.id,currentTrack=player.current?trackIndex.get(player.current.trackId):undefined;
 const currentArtworkKey=currentTrack?artworkKeys.get(currentTrack.id):undefined;
 React.useEffect(()=>{
  if(!owner||!player.current){mediaSessionArtworkWindow.clear();return;}
  const cache=artworkCache,order=player.shuffleOrder??player.entries.map(entry=>entry.id);
  const position=order.indexOf(player.current.id),previous=player.entries.find(entry=>entry.id===order[position-1]);
  const ids=[player.current.trackId,player.entries[player.following()]?.trackId,previous?.trackId].filter((id):id is string=>!!id);
  const retire=()=>mediaSessionArtworkWindow.clear();cache.signal.addEventListener('abort',retire,{once:true});
  void mediaSessionArtworkWindow.retain(ids,async id=>{
   return resolveWindowArtwork(()=>readArtwork(id,true),async()=>{
    const url=catalogCovers.get(id),key=artworkKeys.get(id),catalogKey=url?catalogArtworkKey(url):null;
    let catalog:Blob|undefined;try{if(catalogKey)catalog=await cache.readCatalog(catalogKey);}catch{/* Try provider cache if catalog storage is unavailable. */}
    return catalog??(key?(await cache.readProvider(key))?.blob:undefined);
   },cache.signal);
  },()=>{if(!cache.signal.aborted)syncMediaSession();});
  return()=>cache.signal.removeEventListener('abort',retire);
 },[currentEntryId,owner,player.queueEpoch,player.shuffleOrder,player.repeat,artworkCache,artworkKeys,catalogCovers,artworkRefreshToken]);
 React.useEffect(()=>{syncMediaSession();},[currentEntryId,currentTrack,owner,player.state]);
 const [playerOrganization,setPlayerOrganization]=React.useState<{entryId:string;pending:boolean;message:string}|null>(null);
 const playerOrganizationFlight=React.useRef(false);
 const playerOrganizationEpoch=React.useRef(0);
 const [storedArtistHint,setStoredArtistHint]=React.useState<{entryId:string;artist:string}|null>(null);
 React.useEffect(()=>{
  let live=true;setStoredArtistHint(null);
  if(currentEntryId&&currentTrack&&databaseState==='ready')void readSongDisplayArtist(currentTrack,()=>live).then(artist=>{if(live&&artist)setStoredArtistHint({entryId:currentEntryId,artist});}).catch(()=>{/* Optional presentation metadata. */});
  return()=>{live=false;};
 },[currentEntryId,currentTrack?.id,currentTrack?.artist,currentTrack?.audioFingerprint?.sha256,currentTrack?.audioFingerprint?.bytes,databaseState,scopeId,control.proof]);
 const playerReadScope=captureRemovalRaw(),playerGeneration=player.generation,playerQueueEpoch=player.queueEpoch,playerNavigation=navigationIntent.current;
 const playerLifetime=()=>playerOpen&&navigationIntent.current===playerNavigation&&playerReadScope()&&player.current?.id===currentEntryId&&player.generation===playerGeneration&&player.queueEpoch===playerQueueEpoch;
 const playerActionCurrent=()=>playerLifetime()&&mutationCurrent();
 const playerDisplayArtist=miniPlayerArtist(currentTrack,currentEntryId??'',miniPlayerArtistHint?.entryId===currentEntryId?miniPlayerArtistHint:storedArtistHint)??currentTrack?.artist??null;
 const playerLyrics=usePlayerLyrics(control.activity,currentTrack?.id??null,`${scopeId}:${control.proof}:${databaseGeneration}`,playerOpen,currentTrack&&playerDisplayArtist?{title:currentTrack.title,artist:playerDisplayArtist,album:currentTrack.album,durationSeconds:currentTrack.duration,current:playerLifetime}:undefined);
 async function favoritePlayer(){
  if(playerOrganizationFlight.current||!playerActionCurrent()||!currentTrack||!currentEntryId)return;
  // The same queue as the list rows: while a song is being saved the final state waits and is replayed in order.
  if(organizationIntents.size>0||organizeQueueable()){organize({kind:'favorite',trackId:currentTrack.id,value:!(organizationIntents.pendingFavorite(currentTrack.id)??currentTrack.favorite)},()=>undefined);return;}
  if(!canOrganize)return;
  const epoch=++playerOrganizationEpoch.current, expected=!currentTrack.favorite;
  const live=()=>epoch===playerOrganizationEpoch.current&&playerLifetime();
  playerOrganizationFlight.current=true;setPlayerOrganization({entryId:currentEntryId,pending:true,message:'Guardando en Favoritos…'});
  let confirmed=false;
  try{
   await viewAct(current=>editTrack(currentTrack.id,currentTrack.revision,{favorite:expected},()=>current()&&live()),()=>{
    const saved=tracks.find(track=>track.id===currentTrack.id);
    confirmed=!!saved&&saved.favorite===expected&&saved.revision===currentTrack.revision+1;
   });
   if(live())setPlayerOrganization({entryId:currentEntryId,pending:false,message:confirmed?(expected?'Añadida a Favoritos.':'Quitada de Favoritos.'):'No se pudo confirmar el cambio en Favoritos. Revisa la biblioteca antes de repetirlo.'});
  }catch{if(live())setPlayerOrganization({entryId:currentEntryId,pending:false,message:'No se pudo guardar en Favoritos. La reproducción sigue disponible.'});}
  finally{playerOrganizationFlight.current=false;setPlayerOrganization(old=>old?.entryId===currentEntryId&&old.pending?{...old,pending:false}:old);}
 }
 const baseRows=React.useMemo(()=>page!=='buscar'&&selected?selected.entries.flatMap((entry,index)=>{const track=trackIndex.get(entry.trackId);return track?[{track,key:entry.id,playlistIndex:index}]:[];}):(favorites?tracks.filter(t=>t.favorite):libraryTracks).map(track=>({track,key:track.id,playlistIndex:-1})),[selected,libraryTracks,tracks,trackIndex,page,favorites]);
 const baseTracks=React.useMemo(()=>baseRows.map(row=>row.track),[baseRows]);
 const albumMetadataPrevious=React.useRef<ReadonlyMap<string,ReturnType<typeof resolveLocalAlbumMetadata>>>(new Map());
 const albumMetadata=React.useMemo(()=>albumMetadataPrevious.current=reuseAlbumInfo(albumMetadataPrevious.current,tracks),[tracks]);
 const groups=React.useMemo(()=>groupMode==='artists'?groupArtists(baseTracks):groupMode==='albums'?(destination==='biblioteca'&&!selected&&!favorites?looseLibraryAlbums:groupAlbums(baseTracks)):[],[groupMode,baseTracks,destination,selected,favorites,looseLibraryAlbums]);
 const activeGroup=selectGroup(groups,groupKey);
 React.useEffect(()=>{if(groupKey&&!activeGroup)setGroupKey('');},[groupKey,activeGroup]);
 const visible=React.useMemo(()=>{const ids=activeGroup?new Set(activeGroup.trackIds):null;const rows=baseRows.filter(({track:t})=>(!ids||ids.has(t.id))&&matchesShellTrack(t,views[destination],availability));return groupMode==='albums'&&activeGroup&&!activeGroup.unknown?orderAlbumRows(rows):rows;},[baseRows,activeGroup,views,destination,groupMode,availability]);
 const viewScope=React.useMemo(()=>JSON.stringify([page,views[destination]]),[page,views,destination]);
 // The list grows inside ProgressiveList, so rendering more rows never re-renders the whole app.
 const rowsController=React.useRef<RowsController|null>(null);
 const pagination={get limit(){return rowsController.current?.limit??0;},reveal:(count:number)=>{rowsController.current?.reveal(count);render();}};
 const playableCollection=React.useMemo(()=>visible.filter(({track})=>trackAvailability(track,availability)==='available'),[visible,availability]);
 const collectionSlots:CollectionSlot[]=visible.map(({key,track})=>({kind:'library-track',slotKey:key,trackId:track.id,title:track.title,artist:track.artist}));
 const omittedCopies=visible.length-playableCollection.length;
 const collectionPlaybackViewKey=React.useMemo(()=>JSON.stringify([viewScope,playableCollection.map(({track})=>track.id)]),[viewScope,playableCollection]);
 const latestCollectionPlaybackView=React.useRef(collectionPlaybackViewKey);latestCollectionPlaybackView.current=collectionPlaybackViewKey;
 // After a reload the in-memory marker is gone: the restored queue identifies the collection (same songs, same order).
 const collectionCurrent=isCollectionPlaying(playingCollection,player.queueEpoch,collectionSlots,playableCollection.map(({track})=>track.id),player.entries.map(e=>e.trackId),player.current?.trackId??null);
 async function playCollection(startKey?:string,shuffle=false){
  if(!replacementCurrent()||!owner||busy||copyRemovalBlocked()||!sourceReview.canPrepare()||!visible.length)return;
  if(!playableCollection.length){
   const track=visible[0].track;
   pendingCollectionContext={kind:selected?'playlist':'collection',slots:collectionSlots};
   requestLibraryDownload([track.id],track.title,true);
   return;
  }
  // Shuffle starts at a random available song and queues every available song.
  const shuffleStart=shuffle?chooseShuffleStart(playableCollection.length):-1;
  if(shuffle)startKey=playableCollection[shuffleStart].key;
  const startVisibleIndex=startKey===undefined?visible.findIndex(row=>isContinuousTrackAvailable(row.track.id)):visible.findIndex(row=>row.key===startKey);
  const plan=shuffle?{queueTrackIds:playableCollection.map(row=>row.track.id),startQueueIndex:shuffleStart}:planInitialCollectionQueue(collectionSlots,startVisibleIndex,isContinuousTrackAvailable);
  const startIndex=startKey===undefined?null:playableCollection.findIndex(row=>row.key===startKey);
  if(startIndex===-1)return;
  if(!shuffle&&startIndex!==null&&player.state==='playing'&&player.current&&playableCollection[startIndex].track.id===player.current.trackId)return;
  const startEntry=startIndex===null?-1:player.entries.findIndex(entry=>entry.trackId===playableCollection[startIndex].track.id);
  if(!shuffle&&collectionCurrent&&player.current&&(startIndex===null||startEntry>=0)){
   activateCollection({queueEpoch:player.queueEpoch,kind:selected?'playlist':'collection',slots:collectionSlots});pendingCollectionContext=null;
   if(startIndex===null){if(player.state==='playing')pause();else play();}
   else if(player.index===startEntry){if(player.state!=='playing')play();}
   else {cancelSelectedSongIntent();transferPlayIntent=null;player.select(startEntry,true);}
   return;
  }
  const view=shellResponse(),raw=captureRemovalRaw(),review=sourceReview.captureCurrent(),key=collectionPlaybackViewKey;
  cancelSelectedSongIntent();const playbackIntent=selectedSongIntent;
  const live=()=>playbackIntent===selectedSongIntent&&view()&&raw()&&review()&&latestCollectionPlaybackView.current===key;
  const ids=plan.queueTrackIds,epoch=player.queueEpoch;if(!ids.length)return;
  await viewQueue(ids,undefined,[],live,plan.startQueueIndex);
  if(!live()||document.visibilityState==='hidden'||busy||copyRemovalBlocked()||queueForeignBlocked()||!sourceReview.canPrepare()||player.queueEpoch!==epoch+1||!player.current)return;
  activateCollection({queueEpoch:player.queueEpoch,kind:selected?'playlist':'collection',slots:collectionSlots});pendingCollectionContext=null;
  if(shuffle&&!player.shuffleOrder)player.setShuffle(true);
  transferPlayIntent=null;if(startupStatus.startsWith('Cola lista y pausada.')){startupStatus='Cola preparada.';emit();}void player.play();
 }
 const leadRows=React.useMemo(()=>visible.slice(0,PRIORITY_ROWS),[visible]);
 const preloadAlbums=React.useMemo(()=>libraryAlbums.slice(0,24),[libraryAlbums]);
 const artworkPreloadKeys=(ids:readonly string[])=>ids.flatMap(id=>{
  const shared=artworkKeys.get(id),url=catalogCovers.get(id),catalog=url?catalogArtworkKey(url):null;
  return [...(catalog?[catalog]:[]),...(shared?['provider:'+shared]:[])];
 });
 const playlistPrefetchIds=React.useMemo(()=>[...new Set(playlists.flatMap(list=>
  [...new Set(list.entries.map(entry=>entry.trackId))].slice(0,4)
 ))],[playlists]);
 const playlistPreloadKeys=artworkPreloadKeys(playlistPrefetchIds.slice(0,32));
 const albumPreloadKeys=preloadAlbums.flatMap(group=>{
  const key=albumArtworkKey({editionId:group.editionId,album:group.label,artist:group.artist});
  const url=group.saved?group.artworkUrl:group.trackIds.map(id=>catalogCovers.get(id)).find(Boolean);
  const catalog=url?catalogArtworkKey(url):null;
  return [...artworkPreloadKeys(albumCoverTracks(group.saved?group.coverTrackIds:group.trackIds).slice(0,1)),...(key?['provider:'+key]:[]),...(catalog?[catalog]:[])];
 });
 const preloadKeys=page==='biblioteca'&&libraryDetail?[...new Set(artworkPreloadKeys(leadRows.map(({track})=>track.id)))].slice(0,64):[...new Set([...albumPreloadKeys.slice(0,32),...playlistPreloadKeys.slice(0,32)])];
 const preloadSignature=JSON.stringify(preloadKeys);
 React.useEffect(()=>{
  if((page!=='inicio'&&page!=='biblioteca')||settingsOpen||!account.user?.id)return;
  void artworkCache.preload(JSON.parse(preloadSignature) as string[]);
 },[page,settingsOpen,account.user?.id,preloadSignature,artworkCache]);
 const visiblePrefetchCards=React.useMemo(()=>libraryDetail&&activeGroup?.kind==='album'?libraryAlbums.filter(group=>group.key===activeGroup.key):preloadAlbums,
  [libraryDetail,activeGroup?.kind,activeGroup?.key,libraryAlbums,preloadAlbums]);
 const prefetchJobs=React.useMemo(()=>{
  const looseTrackIds=[...new Set([
   ...playlistPrefetchIds,
   ...playlists.flatMap(list=>list.entries.map(entry=>entry.trackId)),
   ...tracks.filter(track=>track.favorite).map(track=>track.id),
   ...libraryTracks.map(track=>track.id),
  ])];
  return buildArtworkPrefetchJobs({cards:libraryAlbums,cardKey:prefetchCardKey,rowKeys:artworkKeys,catalogCovers,tracks:trackIndex,
   looseTrackIds,visibleCardKeys:new Set(),visibleTrackIds:new Set()});
 },[tracks,trackIndex,libraryAlbums,artworkKeys,catalogCovers,playlists,playlistPrefetchIds,libraryTracks]);
 const prefetchPrioritySignature=React.useMemo(()=>JSON.stringify([
  visiblePrefetchCards.flatMap(card=>{const key=prefetchCardKey(card);return key?[key]:[];}),
  [...new Set([...(libraryDetail?leadRows.map(row=>row.track.id):[]),...playlistPrefetchIds])],
 ]),[visiblePrefetchCards,libraryDetail,leadRows,playlistPrefetchIds]);
 React.useEffect(()=>{
  if(!account.user?.id||account.status!=='signed-in'||databaseState!=='ready')return;
  const [cards,rows]=JSON.parse(prefetchPrioritySignature) as [string[],string[]];
  currentArtworkPrefetcher()?.setPriority(cards,rows);
 },[account.user?.id,account.status,databaseState,prefetchPrioritySignature,artworkCache]);
 React.useEffect(()=>{
  if(settingsOpen||collectionGate||!account.user?.id||account.status!=='signed-in'||databaseState!=='ready'||libraryLoadedFor!==account.user.id)return;
  currentArtworkPrefetcher()?.schedule(prefetchJobs);
 },[account.user?.id,account.status,databaseState,prefetchJobs,artworkCache,libraryLoadedFor,settingsOpen,collectionGate]);
 React.useEffect(()=>{
  const resume=()=>{if(!settingsOpen&&!collectionGate&&account.user?.id&&account.status==='signed-in'&&databaseState==='ready'&&libraryLoadedFor===account.user.id&&!busy&&!botImportActive&&!albumCoordinator.running&&librarySync.getSnapshot()!=='syncing')void currentArtworkPrefetcher()?.resume();};
  albumCoordinator.listeners.add(resume);resume();
  return()=>{albumCoordinator.listeners.delete(resume);};
 },[account.user?.id,account.status,databaseState,libraryLoadedFor,busy,botImportActive,librarySyncState,artworkCache,settingsOpen,collectionGate]);
 const filteredPlaylist=!!query||!!groupKey||favorites||present||groupMode!=='tracks';
 type MoveFocus={viewScope:string;scope:number;proof:string;source:HTMLButtonElement;entryId:string;delta:-1|1;listId:string;revision:number;entries:Playlist['entries'];verified:boolean};
 const moveFocus=React.useRef<MoveFocus|null>(null);
 type FavoriteIntent={source:HTMLButtonElement;viewScope:string;scope:number;proof:string;trackId:string;revision:number;keys:string[];index:number;verified:boolean};
 const favoriteFocus=React.useRef<FavoriteIntent|null>(null),favoriteButtons=React.useRef(new Map<string,HTMLButtonElement>());
 async function toggleFavorite(track:Track,key:string,source:HTMLButtonElement){
  if(!mutationCurrent()||!owner||busy)return;
  const wanted=!(organizationIntents.pendingFavorite(track.id)??track.favorite);
  if(organizationIntents.size>0||organizeQueueable()){organize({kind:'favorite',trackId:track.id,value:wanted},()=>undefined);return;}
  if(copyRemovalBlocked())return;
  const intent:FavoriteIntent={source,viewScope,scope:scopeId,proof:control.proof,trackId:track.id,revision:track.revision+1,keys:visible.filter(row=>row.track.id!==track.id).map(row=>row.key),index:visible.slice(0,visible.findIndex(row=>row.key===key)).filter(row=>row.track.id!==track.id).length,verified:false};
  favoriteFocus.current=favorites&&track.favorite&&document.activeElement===source?intent:null;
  await viewAct(current=>editTrack(track.id,track.revision,{favorite:!track.favorite},current),()=>{
   const current=tracks.find(t=>t.id===track.id);
   if(favoriteFocus.current===intent&&current?.revision===intent.revision&&!current.favorite){intent.verified=true;render();}
  });
  if(favoriteFocus.current===intent&&!intent.verified)favoriteFocus.current=null;
 }
 React.useLayoutEffect(()=>{
  const intent=favoriteFocus.current;if(!intent)return;
  if(intent.viewScope!==viewScope||intent.scope!==scopeId||intent.proof!==control.proof||!owner||busy||!document.hasFocus()||
   (document.activeElement!==intent.source&&(intent.source.isConnected||document.activeElement!==document.body))){favoriteFocus.current=null;return;}
  if(!intent.verified)return;
  const current=tracks.find(t=>t.id===intent.trackId);
  if(!current||current.favorite||current.revision!==intent.revision||visible.length!==intent.keys.length||visible.some((row,i)=>row.key!==intent.keys[i])){favoriteFocus.current=null;return;}
  const targetIndex=Math.min(intent.index,visible.length-1);
  if(targetIndex>=pagination.limit){pagination.reveal(targetIndex+1);return;}
  favoriteFocus.current=null;
  const nextFavorite=favoriteButtons.current.get(visible[targetIndex]?.key);(nextFavorite?trackActionOpener(nextFavorite):routeHeading.current)?.focus();
 });
 const moveButtons=React.useRef(new Map<string,HTMLButtonElement>());
 React.useEffect(()=>{
  // A different focus destination is a new user intent, even if they later return.
  const cancel=()=>{moveFocus.current=null;favoriteFocus.current=null;};
  const focus=(event:FocusEvent)=>{if((moveFocus.current&&event.target!==moveFocus.current.source)||(favoriteFocus.current&&event.target!==favoriteFocus.current.source))cancel();};
  const pointer=(event:PointerEvent)=>{if((moveFocus.current&&event.target!==moveFocus.current.source)||(favoriteFocus.current&&event.target!==favoriteFocus.current.source))cancel();};
  const keyboard=(event:KeyboardEvent)=>{if(event.key==='Tab')cancel();};
  document.addEventListener('focusin',focus);document.addEventListener('pointerdown',pointer);document.addEventListener('keydown',keyboard);
  window.addEventListener('blur',cancel);
  return()=>{cancel();document.removeEventListener('focusin',focus);document.removeEventListener('pointerdown',pointer);document.removeEventListener('keydown',keyboard);window.removeEventListener('blur',cancel);};
 },[]);
 React.useLayoutEffect(()=>{
  const intent=moveFocus.current;if(!intent)return;
  if(intent.viewScope!==viewScope||intent.scope!==scopeId||intent.proof!==control.proof||!owner||busy||!document.hasFocus()||
   (document.activeElement!==intent.source&&(intent.source.isConnected||document.activeElement!==document.body))){moveFocus.current=null;return;}
  if(!intent.verified)return;
  const current=playlists.find(list=>list.id===intent.listId);
  if(!current||current.revision!==intent.revision||current.entries.length!==intent.entries.length||current.entries.some((entry,i)=>entry.id!==intent.entries[i].id||entry.trackId!==intent.entries[i].trackId)){moveFocus.current=null;return;}
  // Missing track records are omitted from visible rows, so absolute playlist indices cannot select a page.
  const index=visible.findIndex(row=>row.key===intent.entryId);if(index<0){moveFocus.current=null;return;}
  if(index>=pagination.limit){pagination.reveal(index+1);return;}
  moveFocus.current=null;
  const movedButton=moveButtons.current.get(`${intent.delta}:${intent.entryId}`);if(movedButton)(movedButton.closest('dialog')?.open?movedButton:trackActionOpener(movedButton)).focus();
 });
 function moveAdjacent(key:string,delta:-1|1){const index=visible.findIndex(row=>row.key===key),row=visible[index],neighbor=visible[index+delta];if(!row||!selected)return false;if(row.playlistIndex===0&&delta===-1||row.playlistIndex===selected.entries.length-1&&delta===1)return true;return !!neighbor&&neighbor.playlistIndex===row.playlistIndex+delta;}
 async function moveEntry(entryId:string,delta:-1|1,source:HTMLButtonElement){
  if(!mutationCurrent()||!selected||!owner||busy||copyRemovalBlocked()||filteredPlaylist||!moveAdjacent(entryId,delta))return;
  const index=selected.entries.findIndex(entry=>entry.id===entryId),destination=index+delta;
  if(index<0||destination<0||destination>=selected.entries.length)return;
  const entries=[...selected.entries];[entries[index],entries[destination]]=[entries[destination],entries[index]];
  const intent:MoveFocus={viewScope,scope:scopeId,proof:control.proof,source,entryId,delta,listId:selected.id,revision:selected.revision+1,entries,verified:false};
  moveFocus.current=document.activeElement===source?intent:null;
  await viewAct(current=>changePlaylist(selected.id,selected.revision,{type:'move',entryId,delta},current),()=>{
   if(moveFocus.current!==intent)return;
   // act catches failures; only this post-refresh callback can request navigation/focus.
   intent.verified=true;render();
  });
  if(moveFocus.current===intent&&!intent.verified)moveFocus.current=null;
 }
 const selectedAlbum=libraryDetail&&libraryAlbumSelection?.scope===libraryAlbumScope?libraryAlbumSelection:null;
 const selectedSavedAlbum=selectedAlbum?savedAlbums.find(album=>album.edition.id===selectedAlbum.album.editionId):undefined;
 const selectedLooseAlbum=selectedAlbum&&!selectedSavedAlbum?libraryAlbums.find(group=>!group.saved&&group.key===selectedAlbum.groupKey):undefined;
 const albumRemovalKey=selectedSavedAlbum?savedAlbumGroupKey(selectedSavedAlbum.edition.id):selectedLooseAlbum?.key;
 const albumRemovalTitle=selectedSavedAlbum?.edition.title??selectedLooseAlbum?.label??selectedAlbum?.album.title??'';
 function closeAlbumPage(){closeLibraryDetail();}
 const albumPage=selectedAlbum&&(!selectedAlbum.saved||selectedSavedAlbum)?{
  ...selectedAlbum.album,fixedDetail:selectedAlbum.saved?selectedSavedAlbum:undefined,onBack:closeAlbumPage,
  onShowLocalTracks:selectedLooseAlbum?()=>setLibraryAlbumSelection(null):undefined,
  options:albumRemovalKey&&<button type="button" className="collection-menu-danger" data-menu-dismiss-after="true" disabled={!owner||busy||copyRemovalBlocked()||queueForeignBlocked()}
   onClick={event=>openCollection({kind:'album',scope:'global-library',key:albumRemovalKey},albumRemovalTitle,trackActionOpener(event.currentTarget))}>Retirar álbum</button>,
 }:undefined;
 React.useEffect(()=>{if(!selectedAlbum)return;if(selectedAlbum.saved&&!selectedSavedAlbum||!selectedAlbum.saved&&!selectedSavedAlbum&&!selectedLooseAlbum)closeLibraryDetail();},[selectedAlbum,selectedSavedAlbum,selectedLooseAlbum]);
 // Local mode mounts no Telegram panel, which owns the album page: an album that was open cannot be shown.
 React.useEffect(()=>{if(account.status!=='local'||!libraryAlbumSelection)return;const next=albumSelectionInLocalMode(libraryAlbumSelection.saved);if(next==='close')closeLibraryDetail();else setLibraryAlbumSelection(null);},[account.status,libraryAlbumSelection]);
 const [warmConnectionSignal,bumpWarmConnection]=React.useReducer(n=>n+1,0);
 React.useEffect(()=>{if(page==='biblioteca'&&libraryDetail&&!albumPage&&!settingsOpen&&omittedCopies>0)bumpWarmConnection();},[page,libraryDetail,!!albumPage,settingsOpen,omittedCopies,groupKey,listId]);
 const collectionDownloadVisible=page==='biblioteca'&&libraryDetail&&!albumPage&&!settingsOpen&&!playerOpen;
 const storageOpen=settingsOpen&&settingsSection==='general';
 const downloads=React.useMemo(()=>settingsOpen?storedAssets.map(asset=>({asset,aliases:tracks.filter(track=>track.assetId===asset.id)})):[],[settingsOpen,tracks,storedAssets]);
 const listeningCache=React.useMemo(()=>storageOpen?summarizeListeningCache({tracks,assets:storedAssets,libraryTrackIds:addedTrackIds,playlists}):null,[storageOpen,tracks,storedAssets,addedTrackIds,playlists]);
 const storageSummary=React.useMemo(()=>storageOpen?summarizeStorage(storedAssets,new Set(listeningCacheAssets({tracks,assets:storedAssets,libraryTrackIds:addedTrackIds,playlists}).map(asset=>asset.id)),storageEstimate):null,[storageOpen,tracks,storedAssets,addedTrackIds,playlists,storageEstimate]);
 const storageGroups=React.useMemo(()=>storageOpen?groupStorageDownloads(tracks,playlists,storedAssets,savedAlbums,songAliases,addedTrackIds):[],[storageOpen,tracks,playlists,storedAssets,savedAlbums,songAliases,addedTrackIds]);
 const protectedCopies=settingsOpen?sourceProtection.getReadonlySnapshot():null;
 const queuedAssetIds=new Set([protectedCopies?.current,...(protectedCopies?.prepared??[])].flatMap(ref=>ref?.source.asset?[ref.source.asset.id]:[]));
 for(const source of protectedCopies?.retainedSources??[])if(source.asset)queuedAssetIds.add(source.asset.id);
 const pendingTrackIds=new Set((protectedCopies?.pending??[]).flatMap(p=>p.trackIds));
 const canOrganize=owner&&!busy&&!copyRemovalBlocked()&&!queueForeignBlocked();
 // Favorites, playlist additions and the theme only wait (never fail) while a bot download is saving.
 const canQueueOrganize=canOrganize||organizeQueueable();
 React.useEffect(()=>{drainOrganizationIntents();});
 const moveAdjacentAt=(index:number,delta:-1|1)=>{const row=visible[index],neighbor=visible[index+delta];if(!row||!selected)return false;if(row.playlistIndex===0&&delta===-1||row.playlistIndex===selected.entries.length-1&&delta===1)return true;return !!neighbor&&neighbor.playlistIndex===row.playlistIndex+delta;};
 const rowHandlers:LibraryRowApi={
  toggleFavorite:(track,key,source)=>void toggleFavorite(track,key,source),
  play:(track,key,available)=>{if(available)void playCollection(key);else{pendingCollectionContext={kind:selected?'playlist':'collection',slots:collectionSlots};requestLibraryDownload([track.id],track.title,true);}},
  queue:(track,key,placement,event)=>addSelection([{key,track}],placement,event),
  addToLibrary:id=>void viewAct(current=>addTrackToLibrary(id,current)),
  requestReview:track=>requestLibraryTrackReview(track.id,track.title),
  editTrack:(track,patch)=>void viewAct(current=>editTrack(track.id,track.revision,patch,current)),
  addToPlaylist:(list,trackId)=>organize({kind:'playlist-add',playlistId:list.id,trackId},()=>viewAct(current=>changePlaylist(list.id,list.revision,{type:'add',trackId},current))),
  moveEntry:(key,delta,source)=>void moveEntry(key,delta,source),
  removeEntry:key=>{if(selected)void viewAct(current=>changePlaylist(selected.id,selected.revision,{type:'remove',entryId:key},current));},
  openRemoval:(track,opener)=>openRemoval(track,opener),
  openRescan:(id,opener)=>openRescan(id,opener),
 };
 const rowHandlersRef=React.useRef(rowHandlers);rowHandlersRef.current=rowHandlers;
 const rowApi=React.useMemo(()=>new Proxy({} as LibraryRowApi,{get:(_,name)=>(...args:unknown[])=>(rowHandlersRef.current as unknown as Record<PropertyKey,(...a:unknown[])=>unknown>)[name](...args)}),[]);
 const collectionTitle=selected?.name??(favorites?'Favoritos':activeGroup?.label??'Colección');
 const collectionDownloadIds=React.useMemo(()=>selected?selected.entries.map(entry=>entry.trackId).filter(id=>trackIndex.has(id)):visible.map(({track})=>track.id),[selected,trackIndex,visible]);
 const downloadCollection={id:selected?'playlist:'+selected.id:favorites?'favorites':activeGroup?'group:'+activeGroup.key:'library',target:collectionDownloadVisible?collectionDownloadTarget:null,
  request:{trackIds:collectionDownloadIds,title:collectionTitle},
  label:selected?'Descargar playlist completa':'Descargar esta selección en este dispositivo',
  disabled:!owner||busy||databaseState!=='ready'||collectionBlocked(),complete:!!collectionDownloadIds.length&&collectionDownloadIds.every(id=>trackAvailability(trackIndex.get(id)!,availability)==='available')};
 const canSaveArtist=canOrganize&&databaseState==='ready'&&!collectionBlocked();
 const albumSaveBlockedReason=!owner?'Usa Pulso en esta pestaña para guardar el álbum.':
  databaseState!=='ready'?'Abre Almacenamiento para recuperar el acceso a Biblioteca.':
  busy||collectionBlocked()||queueForeignBlocked()||sourceReview.hasReservation()?'Espera a que termine la operación en Biblioteca para guardar el álbum.':undefined;
 const telegramLibraryPending=importRecoveryPending()||metadataRescanBlocked||copyRemovalPending;
 const telegramBlocked=telegramBlockReason({supported:control.supported,owner,acquiring:control.state==='adquiriendo',storageReady:databaseState==='ready',busy,reserved:sourceReview.hasReservation(),queuePending:queueForeignBlocked()});
 const canAppend=insertionBaseReady()&&deferredQueueRestore===null&&sourceReview.canPrepare()&&control.activity.count===queueInsertions.pendingCount+queueSaveTokens&&(queueInsertions.pendingCount>0||!sourceProtection.getReadonlySnapshot().unknown);
 // List-wide flags reach the rows through a store, so one change never re-renders every mounted row.
 setRowGlobals({canOrganize,canQueue:canQueueOrganize,canAppend,playDisabled:!owner||busy||databaseState!=='ready'||copyRemovalBlocked()||!sourceReview.canPrepare(),playlists});
 React.useLayoutEffect(()=>{notifyRowGlobals();});
 const trackMenuHost:TrackMenuHost={canOrganize,canQueueOrganize,queuedFavorite:id=>organizationIntents.pendingFavorite(id),queuedPlaylistAdd:(listId,id)=>organizationIntents.pendingPlaylistAdd(listId,id),canAppend,playlists,libraryTrackIds:addedTrackIds,tracksById:trackIndex,removalEligibleTracks,
  onToggleFavorite:id=>{const track=trackIndex.get(id),source=document.activeElement;if(canQueueOrganize&&track&&source instanceof HTMLButtonElement)void toggleFavorite(track,id,source);},
  onAddToLibrary:id=>{if(canOrganize)void viewAct(c=>addTrackToLibrary(id,c));},
  onAddToPlaylist:(pid,id)=>{const list=playlists.find(p=>p.id===pid);if(canQueueOrganize&&list)organize({kind:'playlist-add',playlistId:pid,trackId:id},()=>viewAct(c=>changePlaylist(pid,list.revision,{type:'add',trackId:id},c)));},
  onQueueNext:id=>{const track=trackIndex.get(id);if(canAppend&&track)addSelection([{key:id,track}],'next');},
  onQueueLater:id=>{const track=trackIndex.get(id);if(canAppend&&track)addSelection([{key:id,track}],'end');},
  onOpenRemoval:(id,opener)=>{const track=trackIndex.get(id);if(track)openRemoval(track,opener);},
  onPlayTracks:(ids,shuffle=false,startIndex,collectionSlots)=>{if(!replacementCurrent()||!ids.length)return;const bounded=shuffle&&startIndex===undefined?chooseShuffleStart(ids.length):Math.max(0,Math.min(startIndex??0,ids.length-1)),targetId=ids[bounded];let queueIds=[...ids],queueStart=bounded;if(!shuffle&&collectionSlots?.length){const chosenIdx=collectionSlots.findIndex(slot=>slot.trackId===targetId);if(chosenIdx>=0){const plan=planInitialCollectionQueue(collectionSlots,chosenIdx,isContinuousTrackAvailable);queueIds=plan.queueTrackIds;queueStart=plan.startQueueIndex;}}const epoch=player.queueEpoch,scope=captureRemovalRaw();void viewQueue(queueIds,undefined,[],undefined,queueStart).then(()=>{if(!scope()||!captureReplacementCurrent()()||player.queueEpoch!==epoch+1)return;if(collectionSlots?.length)activateCollection({queueEpoch:player.queueEpoch,kind:'album',slots:collectionSlots});if(shuffle&&!player.shuffleOrder)player.setShuffle(true);play();});},
  collectionShuffled:slots=>!!player.shuffleOrder&&isCollectionCurrent(playingCollection,player.queueEpoch,slots,player.current?.trackId??null),
  onShuffleCollection:(ids,collectionSlots)=>{if(!replacementCurrent()||!ids.length)return;if(collectionSlots?.length&&isCollectionCurrent(playingCollection,player.queueEpoch,collectionSlots,player.current?.trackId??null)){if(owner&&!busy&&!collectionBlocked())player.setShuffle(!player.shuffleOrder);return;}trackMenuHost.onPlayTracks(ids,true,undefined,collectionSlots);},
  onTogglePlayPause:()=>{if(player.state==='playing')pause();else play();},
 };
 const canUseThisTab=control.supported&&control.state==='sin-control'&&databaseState==='ready'&&!['pending','acquiring'].includes(control.transferState);
 const canPlayHere=owner?!busy&&!collectionBlocked()&&!!player.entries.length:canUseThisTab;
 const transferText={idle:'',acquiring:'Preparando el control en esta pestaña…',pending:'Esperando a que la otra pestaña guarde la cola y ceda el control.',acquired:'El control está en esta pestaña.',refused:'La otra pestaña tiene una operación pendiente. Termínala y vuelve a pulsar Usar en esta pestaña.',cancelled:'Solicitud cancelada. No se iniciará música aquí.',unsupported:'No se pudo avisar a la otra pestaña. Cede allí el control y comprueba aquí.',failed:'No se pudo transferir el control. Reintenta sin cerrar las operaciones pendientes.'}[control.transferState];
 const duration=Number.isFinite(audio.duration)?audio.duration:0;
 // The queue has no clock-dependent content; keep its element stable between progress frames.
 const playerQueue=()=>{
  const order=player.playbackOrder(),currentId=player.current?.id;
  const lockedThrough=player.shuffleOrder?order.findIndex(entry=>entry.id===currentId):-1;
  const disabled=!owner||busy||collectionBlocked();
  return <div className="player-queue">{queueInsertions.pendingCount>0&&<div><p className="pulso-visually-hidden" role="status">{queueInsertions.pendingCount} adiciones pendientes; la reproducción sigue disponible.</p><button onClick={()=>queueInsertions.cancelAll('user')}>Detener adiciones pendientes</button></div>}{queueInsertionUncertain&&<p className="pulso-visually-hidden" role="alert">No se ha confirmado el cierre de algunos recursos. Espera antes de iniciar otra operación; conserva tus archivos originales.</p>}<button disabled={!owner||busy||copyRemovalBlocked()||queueInsertionUncertain||!player.entries.length} onClick={()=>{if(replacementCurrent()&&window.confirm('¿Vaciar la cola? Las canciones y sus archivos se conservan.'))void clearQueue();}}>Vaciar cola</button><ol>{order.map((entry,index)=>{
   const current=entry.id===currentId;
   return <li key={entry.id}>
    <button aria-current={current?'true':undefined} disabled={disabled} onClick={()=>{if(playCurrent()&&owner&&!busy&&!collectionBlocked()){cancelSelectedSongIntent();player.select(player.entries.findIndex(value=>value.id===entry.id),true);}}}>{entry.title}</button>
    <span className="player-queue__actions"><button aria-label={`Subir en cola ${entry.title}`} disabled={disabled||index===0||index-1<=lockedThrough} onClick={()=>{if(playCurrent()&&!collectionBlocked())player.moveEntry(entry.id,-1);}}><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5m-6 6 6-6 6 6"/></svg></button>
    <button aria-label={`Bajar en cola ${entry.title}`} disabled={disabled||index<=lockedThrough||index===order.length-1} onClick={()=>{if(playCurrent()&&!collectionBlocked())player.moveEntry(entry.id,1);}}><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14m-6-6 6 6 6-6"/></svg></button>
    <button aria-label={`Quitar de cola ${entry.title}`} disabled={disabled||current} onClick={()=>{if(playCurrent()&&!collectionBlocked())player.removeFuture(entry.id);}}><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 6l12 12M18 6 6 18"/></svg></button></span>
   </li>;
  })}</ol></div>;
 };
 const wording=surfaceWording(isInstalledApp());
 const notice=<>
  <p className="pulso-visually-hidden" role="status" aria-live="polite" aria-atomic="true">{startupStatus}</p>
  <p className="pulso-visually-hidden" role="status" aria-live="polite" aria-atomic="true">{status}</p>
 </>;
 if(!account.user)return <AccountRequired/>;
 const localMode=account.status==='local';
 return <PlayerArtworkCacheContext.Provider value={artworkCache}><TrackCatalogArtwork.Provider value={catalogCovers}><TrackArtworkIdentity.Provider value={artworkIdentity}><main className="pulso-app" inert={!localMode&&setupReadyFor!==account.user.id} aria-hidden={!localMode&&setupReadyFor!==account.user.id?true:undefined} data-setup-pending={!localMode&&setupReadyFor!==account.user.id?'true':undefined} data-player-open={playerOpen?'true':undefined} data-library-detail={page==='biblioteca'&&!settingsOpen&&(libraryDetail||!!albumPage)?'open':undefined}><MobileInstallNotice/><header className="pulso-header"><p className="pulso-wordmark" aria-label="Pulso Web">pulso</p><h1 className="pulso-visually-hidden">Tu música, en este navegador</h1><nav className="shell-nav" aria-label="Principal">{(['inicio','buscar','biblioteca']as const).map(p=><button key={p} aria-current={page===p?'page':undefined} onClick={()=>{if(p==='biblioteca')showLibrary(null);navigate(p);}}><svg className="nav-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{p==='inicio'?<path d="M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z"/>:p==='buscar'?<><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></>:<><path d="M4 4v16M9 4v16M14 5l5-1 2 15-5 1z"/></>}</svg><span>{p==='inicio'?'Inicio':p==='buscar'?'Buscar':'Biblioteca'}</span></button>)}</nav><button className="desktop-search-link" type="button" onClick={()=>{const current=navigate('buscar');requestAnimationFrame(()=>{if(current())musicSearchTarget?.querySelector<HTMLInputElement>('input[type=search]')?.focus();});}}><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg><span>¿Qué quieres escuchar?</span></button><AccountAccess/><button ref={settingsOpener} type="button" aria-expanded={settingsOpen} onClick={()=>{setSettingsSection('general');setSettingsOpen(true);requestAnimationFrame(()=>{settingsHeading.current?.focus();settingsHeading.current?.scrollIntoView({block:'start'});});}}>Configuración</button></header>{localMode&&<p className="local-mode-notice" role="status">Inicia sesión para sincronizar y descargar <button type="button" onClick={()=>void accountController.load()}>Reintentar</button></p>}<aside className="desktop-library" aria-label="Accesos a tu biblioteca"><p>Tu biblioteca</p><button type="button" onClick={()=>{setLibraryAlbumSelection(null);showLibrary({favorites:true});navigate('biblioteca');}}><span className="desktop-library__cover"><CollectionCover favorite trackIds={[]}/></span><span><strong>Favoritos</strong><small>Playlist automática</small></span></button>{homeLists.map(list=><button type="button" key={list.id} onClick={()=>{setLibraryAlbumSelection(null);showLibrary({listId:list.id});navigate('biblioteca');}}><span className="desktop-library__cover"><CollectionCover trackIds={list.entries.map(entry=>entry.trackId)} enabled={!settingsOpen}/></span><span><strong>{list.name}</strong><small>{songCount(list.entries.length)}</small></span></button>)}</aside>{updateReady&&<p role="status">Hay una versión nueva preparada. Se actualizará automáticamente al terminar de escuchar y guardar los cambios.</p>}

 <div ref={setMusicSearchTarget} hidden={page!=='buscar'||settingsOpen} aria-label="Buscador musical"/>


 {databaseState!=='ready'&&<section aria-label="Estado de la base local"><h2>{databaseRecoverable()?'Apertura pendiente de revisión':'Es necesario volver a abrir Pulso'}</h2><p role="alert">{databaseState==='connection-closed'?'Se interrumpió el acceso al almacenamiento local. Reintenta la apertura antes de continuar.':databaseState==='blocked'?'Otra entrada de Pulso mantiene la base local ocupada. Ciérrala y reintenta la apertura.':databaseState==='version-incompatible'?'Esta versión de Pulso no admite la versión de la base local. Abre una versión actualizada para continuar.':'La base local cambió de versión. El acceso queda detenido hasta volver a abrir la aplicación.'}</p>{databaseRecoverable()?<button disabled={!owner||busy} onClick={()=>void admitted('refresh-library',checkFiles)}>Reintentar apertura</button>:<><button disabled={control.activity.count>0||activeDatabaseWorkerAttempts()>0} onClick={()=>{if(control.activity.count===0&&activeDatabaseWorkerAttempts()===0)location.assign('/open.html');}}>Abrir versión actual</button>{(control.activity.count>0||activeDatabaseWorkerAttempts()>0)&&<p>Espera a que termine la operación pendiente antes de volver a abrir.</p>}</>}</section>}
 {!owner&&databaseState==='ready'&&<section aria-label="Control de esta pestaña disponible"><p>{wording.other.charAt(0).toUpperCase()+wording.other.slice(1)} controla la reproducción. Puedes usar Pulso aquí sin iniciar música.</p><button disabled={!canUseThisTab} onClick={()=>{if(playCurrent())void useThisTab();}}>{wording.useHere}</button>{transferText&&<p role="status">{transferText}</p>}</section>}
 <section hidden={!settingsOpen} className="settings-view" aria-label="Configuración" aria-labelledby="settings-heading">
  <h2 id="settings-heading" ref={settingsHeading} tabIndex={-1}>Configuración</h2>
  <button type="button" onClick={closeSettings}>Cerrar configuración</button>
<p className="settings-intro">Tu cuenta, tu música y este navegador.</p><nav className="settings-navigation" aria-label="Secciones de configuración">{([['general','General'],['connections','Conexiones'],['tools','Herramientas']] as const).map(([id,label])=><button key={id} aria-current={settingsSection===id?'page':undefined} onClick={()=>setSettingsSection(id)}>{label}</button>)}</nav><div hidden={settingsSection!=='general'} className="settings-general">
{storageSummary&&listeningCache&&<Deferred><StorageSettings downloadTarget={setStorageDownloadTarget} summary={storageSummary} groups={storageGroups} onRemove={openDownloadRemoval} items={downloads.map(({asset,aliases})=>{const track=aliases[0],inUse=protectedCopies?.unknown===true||aliases.some(t=>pendingTrackIds.has(t.id));return {inQueue:!inUse&&queuedAssetIds.has(asset.id),id:asset.id,title:track?.title??'Archivo sin ficha',artist:track?.artist??'Artista desconocido',bytes:asset.bytes,protected:inUse,removable:!!track&&removalEligibleTracks.has(track.id),action:<button disabled={!canOrganize||!track||inUse||!removalEligibleTracks.has(track.id)} onClick={event=>{if(track)openRemoval(track,event.currentTarget);}} aria-label={`Quitar descarga de ${track?.title??'archivo sin ficha'}`}>Quitar descarga</button>};})} cacheCopies={listeningCache.copies} canClean={canOrganize} onClean={button=>openCollection({kind:'cache',scope:'global-listening-cache'},'Caché de escucha',button)} onCleanAll={button=>openCollection({kind:'cache',scope:'global-listening-cache'},'Toda la caché',button,{cacheMode:'all'})} canCheck={owner&&!busy&&!botImportActive} onCheck={()=>void admitted('refresh-library',checkFiles)}/></Deferred>}
<section className="settings-group settings-appearance"><h3>Apariencia</h3><label>Apariencia<select disabled={!canQueueOrganize} value={theme} onChange={e=>{const next=e.target.value;
 const applyNow=()=>{saveThemeCopy(next);if(!control.owner)return;setTheme(next);document.documentElement.dataset.theme=next;};
 if(organizationIntents.size>0||organizeQueueable()){if(organizationIntents.pendingTheme()===undefined)themeBeforeQueue=theme;applyNow();organize({kind:'theme',value:next},()=>undefined);return;}
 void viewAct(async()=>{await writeRecord('settings','theme',next);applyNow();});}}><option value="system">Sistema</option><option value="light">Clara</option><option value="dark">Oscura</option></select></label></section><Deferred><DownloadNotificationSettings/></Deferred><section className="settings-group settings-app-update" aria-labelledby="app-update-heading"><h3 id="app-update-heading">Actualización de la app</h3><div className="settings-group__body"><p>Versión en ejecución: {runningVersion}</p><p role="status">{manualReloadPending?'Esperando a que terminen las operaciones para recargar…':updateState==='checking'?'Comprobando versión…':updateState==='current'?'Actualizada':updateState==='available'?'Nueva versión disponible':'No se pudo comprobar si hay actualizaciones.'}</p><button type="button" disabled={manualReloadPending||updateNavigationLocked} onClick={()=>{player.pause();automaticUpdates?.reload();}}>Recargar app</button><p>Recarga Pulso y conserva tus datos. Si hay música sonando, se pausará.</p></div></section><section className="settings-group" aria-label="Sincronización de biblioteca"><h3>Biblioteca de tu cuenta</h3><div className="settings-group__body"><p role="status">{librarySyncState==='unavailable'&&syncWarning?syncWarning:librarySyncMessage[librarySyncState]}</p><p>En este dispositivo: {playlists.length} {playlists.length===1?'playlist':'playlists'} · {songCount(tracks.length)}</p><p>Las playlists, los favoritos y los datos de las canciones se conservan con tu cuenta. Los álbumes y artistas guardados, y las descargas, se conservan en este dispositivo.</p><button type="button" disabled={localMode||!owner||busy||librarySyncState==='syncing'} onClick={()=>void librarySync.retry()}>Sincronizar biblioteca</button></div></section></div><div className="settings-groups">
<section hidden={settingsSection!=='connections'} className="settings-group"><h3>Cuenta y fuentes</h3><div className="settings-group__body"><section aria-label="Música de Telegram"><details className="settings-help"><summary>Cómo buscar y escuchar</summary><p>En Buscar puedes consultar sugerencias musicales y las opciones del bot que elijas. Conecta tu cuenta de Telegram y configura tus bots para consultarlos. Al elegir una canción se comprueba tu copia local; si falta, se obtiene del bot para descargarla y escucharla. Límite por canción: {formatStorageMB(AUDIO_FILE_MAX_BYTES)}.</p></details></section>
 {!localMode&&<Deferred onFail={()=>setSetupReadyFor(account.user?.id??null)}><TelegramPanel onContinuousPrefetchRunner={runner=>{continuousRunner=runner;}} warmConnectionSignal={warmConnectionSignal} trackMenuHost={trackMenuHost} requiredSetup songAliases={songAliases} localAvailability={availability} savedAlbums={savedAlbums} saveAlbum={saveCatalogAlbum} albumSaveBlockedReason={albumSaveBlockedReason}
  connectionWorkPending={()=>sourceProtection.hasPendingPreparation()||!!botImportActive}
  libraryAlbum={albumPage&&libraryAlbumTarget?{page:albumPage,target:libraryAlbumTarget,visible:page==='biblioteca'&&!settingsOpen&&!playerOpen}:undefined} captureDownloadOwner={captureDownloadOwner} downloadStorageReady={downloadStorageReady} downloadUpdateWait={downloadUpdateWait} onStopDownloadUpdate={stopDownloadUpdate} downloadCollection={downloadCollection} downloadStorageTarget={storageOpen&&!playerOpen?storageDownloadTarget:null} onSetupReady={onSetupReady} accountId={account.user?.id} activity={control.activity} canConnect={telegramBlocked===null} blockedReason={telegramBlocked} libraryPending={telegramLibraryPending} libraryLoaded={libraryLoadedFor!==null&&libraryLoadedFor===account.user?.id} onCheckControl={canUseThisTab?()=>{if(!playCurrent())return;transferPlayIntent=null;void control.acquire();}:undefined} onRequestControl={canUseThisTab?()=>{if(playCurrent())void useThisTab();}:undefined} scopeKey={`${accountEpoch}:${scopeId}:${control.proof}:${databaseGeneration}`} captureCurrent={captureTelegramCurrent} captureLifetime={captureTelegramLifetime} captureSongPlayback={captureSongPlayback} captureSongDownload={captureSongDownload} recoverPendingCacheDownloads={recoverPendingCacheDownloads} captureAlbumDownload={captureAlbumDownload} captureBatchDownload={captureBatchDownload} onReviewedDownload={operationId=>{if(operationId)verifiedResponse(operationId,account.user?.id??null);void refresh(false,false,null).catch(()=>{});}} onReviewDownloadStorage={()=>{
  const target=document.getElementById('download-copy-recovery')??document.getElementById('download-response-recovery');
  if(target){setSettingsOpen(false);requestAnimationFrame(()=>{target.focus({preventScroll:true});target.scrollIntoView({block:'start'});});}
  else{setSettingsSection('general');setSettingsOpen(true);requestAnimationFrame(()=>settingsHeading.current?.focus());}
 }} captureSongCopyInspection={captureSongCopyInspection} savedArtists={savedArtists} canSaveArtist={canSaveArtist} saveArtist={(artist,save)=>saveCatalogArtist(artist,save,mutationCurrent)} searchTarget={musicSearchTarget} searchVisible={page==='buscar'&&!settingsOpen} localTracks={tracks} libraryTrackIds={addedTrackIds} songPlaylists={playlists} playerTrackId={player.current?.trackId??null} playerPlaying={owner&&player.state==='playing'} captureSongManagement={captureSongManagement} captureDownloadSave={captureBotAudioSave}/></Deferred>}
 {settingsOpen&&settingsSection==='connections'&&<Deferred><SpotifyPlaylistImport key={account.user.id} canImport={!localMode&&canOrganize&&mutationCurrent()} canDownload={!localMode&&canOrganize&&mutationCurrent()}
  onImport={async(data,uiCurrent,options)=>{
   const saved:{result:Awaited<ReturnType<typeof importSpotifyPlaylist>>|null;refreshed:boolean}={result:null,refreshed:false};
   let importError:unknown;
   await viewAct(async current=>{
    try{saved.result=await (await loadSpotifyImport())(data,account.user!.id,()=>current()&&mutationCurrent()&&uiCurrent(),options);}
    catch(error){importError=error;}
   },()=>{saved.refreshed=true;});
   if(importError)throw importError;
   if(!saved.result||!saved.refreshed)return null;
   const available=saved.result.playlist.entries.filter(({trackId})=>availability.get(trackId)?.state==='available').length;
   if(!saved.result.existing)startSpotifyCatalog(saved.result.playlist.id);
   return {...saved.result,available};
  }} onImportYoutube={async(data,uiCurrent)=>{
   const saved:{result:Awaited<ReturnType<typeof importYoutubePlaylist>>|null;refreshed:boolean}={result:null,refreshed:false};
   let importError:unknown;
   await viewAct(async current=>{
    try{saved.result=await (await loadYoutubeImport())(data,account.user!.id,()=>current()&&mutationCurrent()&&uiCurrent(),id=>availability.get(id)?.state==='available');}
    catch(error){importError=error;}
   },()=>{saved.refreshed=true;});
   if(importError)throw importError;
   if(!saved.result||!saved.refreshed)return null;
   const ids=saved.result.playlist.entries.map(({trackId})=>trackId),missingTrackIds=ids.filter(id=>availability.get(id)?.state!=='available');
   return {...saved.result,available:ids.length-missingTrackIds.length,missingTrackIds};
  }} onDownloadMissing={(ids,name)=>requestLibraryDownload(ids,name)} onOpen={openSpotifyPlaylist}/></Deferred>}
 </div></section>
<section hidden={settingsSection!=='tools'} className="settings-group"><h3>{wording.settingsTitle}</h3><div className="settings-group__body"><section aria-label="Control de esta pestaña"><h2>Control de reproducción</h2><p role="status">{owner?`Activa en ${wording.here}`:control.state==='adquiriendo'?'Preparando control…':`Control en ${wording.other}`}</p>{transferText&&<p role="status">{transferText}</p>}{owner?<><button onClick={()=>{if(!playCurrent())return;transferPlayIntent=null;void cede();}}>Ceder control</button>{control.requests.length>0&&<div><p>{control.requests.length} pestañas solicitan el control.</p><button onClick={()=>{if(playCurrent())control.retain();}}>Conservar control</button></div>}<p>{control.activity.count} operaciones activas. La cesión espera a que las operaciones estén resueltas.</p></>:<><button disabled={!canUseThisTab} onClick={()=>{if(playCurrent())void useThisTab();}}>{wording.useHere}</button>{['pending','acquiring'].includes(control.transferState)&&<button onClick={()=>{if(playCurrent())cancelTabTransfer();}}>Cancelar solicitud de control</button>}<button disabled={!control.supported||control.state!=='sin-control'||control.transferState==='pending'} onClick={()=>{if(!playCurrent())return;transferPlayIntent=null;void control.acquire();}}>Comprobar disponible</button><p>Puedes mantener varias pestañas abiertas. Al usar esta, la anterior guarda la cola y se detiene antes de ceder. Cambiar de pestaña no inicia música. Si hay operaciones pendientes o una versión anterior, cede el control allí o cierra esa entrada.{!control.messaging?' Los avisos entre pestañas no están disponibles; cede manualmente en la otra pestaña.':''}</p></>}</section></div></section></div></section>
 {unverifiedImportResponses().size>0&&<section id="download-response-recovery" tabIndex={-1} aria-label="Respuestas de copias pendientes"><h2>Hay respuestas sin confirmar</h2><p>No se pudo confirmar el resultado de una operación. Conservamos los datos y pausamos las descargas y los cambios de organización. Revisaremos los registros locales sin repetir descargas ni borrar archivos.</p><button disabled={!owner||busy} onClick={()=>void admitted('refresh-library',checkFiles)}>Revisar respuestas pendientes</button></section>}
 {importRecoveryPending()&&<section id="download-copy-recovery" tabIndex={-1} aria-label="Recuperación de copias"><h2>Hay copias pendientes de confirmar</h2><p>Las nuevas descargas están en pausa. Puedes verificar una copia interrumpida o descartar únicamente su parcial; las canciones ya conservadas no se borran.</p><ul>{operations.filter(job=>!terminal(job)).map(job=><li key={job.operationId}><p>{job.state==='uncertain'||job.state==='publishing'?'Resultado por confirmar':job.state==='cleanup'?'Parcial pendiente':'Copia interrumpida'} · {formatStorageProgress(job.bytes,job.expectedBytes)} copiados</p><button disabled={!owner||busy||copyRemovalPending||databaseState!=='ready'||!job.asset||!job.track} onClick={()=>void viewRecover(job,'resume')}>Verificar y recuperar copia</button><button disabled={!owner||busy||copyRemovalPending||databaseState!=='ready'} onClick={()=>setDiscardId(job.operationId)}>Descartar copia incompleta</button>{discardId===job.operationId&&<div><p>Se comprobará que esta copia no esté publicada ni en uso antes de descartar su parcial. La biblioteca y los archivos conservados permanecen.</p><button disabled={!owner||busy||copyRemovalPending||databaseState!=='ready'} onClick={()=>{setDiscardId(null);void viewRecover(job,'discard');}}>Confirmar descarte del parcial</button><button onClick={()=>setDiscardId(null)}>Conservar copia</button></div>}</li>)}</ul>{importProblems.filter(issue=>!issue.retained).map((issue,i)=><div key={i}><p>{issue.kind==='legacy'?'Registro de importación anterior sin propiedad verificable.':'Registro de importación inválido o sin propiedad verificable.'} Conservaremos sus archivos; no se puede autorizar su limpieza ni dar la copia por completa.</p><button disabled={!owner||busy||copyRemovalPending||databaseState!=='ready'} onClick={()=>void viewRetain(issue)}>Conservar esos archivos y continuar</button></div>)}</section>}
 <div hidden={page!=='inicio'||settingsOpen}><HomeView syncingPlaylists={librarySyncState==='syncing'} loading={libraryLoadedFor!==account.user?.id} visible={page==='inicio'&&!settingsOpen} playlists={homeLists.map(l=>({id:l.id,name:l.name,count:l.entries.length,trackIds:l.entries.map(entry=>entry.trackId)}))} albums={libraryAlbums.filter(group=>!(group.saved&&localMode)).map(group=>({key:group.key,title:group.label,artist:group.artist,count:group.count,artworkUrl:group.saved?group.artworkUrl:group.trackIds.map(id=>catalogCovers.get(id)).find(Boolean),trackIds:albumCoverTracks(group.saved?group.coverTrackIds:group.trackIds),sharedArtworkKey:albumArtworkKey({editionId:group.editionId,album:group.label,artist:group.artist})??undefined,saved:group.saved}))} empty={!tracks.length&&!libraryAlbums.length} onOpenAlbum={(key,opener)=>{const group=libraryAlbums.find(g=>g.key===key);if(!group)return;openLibraryAlbum(group,opener);navigate('biblioteca');}} canCreate={canOrganize} onOpenFavorites={()=>{showLibrary({favorites:true});navigate('biblioteca');}} onOpenLibrary={()=>{showLibrary(null);navigate('biblioteca');}} onOpenPlaylist={id=>{showLibrary({listId:id});navigate('biblioteca');}} onPrepareTrack={id=>void viewQueue([id])} onOpenSearch={()=>navigate('buscar')} onCreatePlaylist={()=>{showLibrary(null);setLibraryTab('playlists');const current=navigate('biblioteca');requestAnimationFrame(()=>{if(current()){createInput.current?.closest('details')?.setAttribute('open','');createInput.current?.focus();}});}}/></div>
 <section hidden={page!=='biblioteca'||settingsOpen} aria-label="Colección" className="library-view" data-detail={libraryDetail||!!albumPage?'open':undefined}><h2 ref={routeHeading} tabIndex={-1}>Biblioteca</h2>
 <div hidden={libraryDetail||!!libraryArtist} className="library-overview"><div className="library-tabs" aria-label="Tipos de colección">{(['playlists','albums','artists'] as const).map(tab=><button key={tab} ref={tab==='artists'?libraryArtistTab:undefined} type="button" aria-pressed={libraryTab===tab} onClick={()=>setLibraryTab(old=>old===tab?null:tab)}>{tab==='playlists'?'Playlists':tab==='albums'?'Álbumes':'Artistas'}</button>)}</div>
 <div className="library-grid">{(libraryTab===null||libraryTab==='playlists')&&<><button className="collection-card" onClick={event=>{showLibrary({favorites:true},event.currentTarget);}}><span className="collection-card__art favorite-art"><CollectionCover favorite trackIds={[]}/></span><strong>Favoritos</strong><span>Playlist automática · {songCount(tracks.filter(t=>t.favorite).length)}</span></button>{playlists.map(list=><button className="collection-card" key={list.id} onClick={event=>{showLibrary({listId:list.id},event.currentTarget);}}><span className="collection-card__art"><CollectionCover trackIds={list.entries.map(entry=>entry.trackId)} enabled={page==='biblioteca'&&!settingsOpen&&!libraryDetail}/></span><strong>{list.name}</strong><span>Playlist · {songCount(list.entries.length)}</span></button>)}</>}
 {(libraryTab===null||libraryTab==='albums')&&libraryAlbums.filter(group=>!(group.saved&&localMode)).map(group=><button className="collection-card" key={group.key} onClick={event=>openLibraryAlbum(group,event.currentTarget)}><span className="collection-card__art"><CollectionCover variant="album" artworkUrl={group.saved?group.artworkUrl:group.trackIds.map(id=>catalogCovers.get(id)).find(Boolean)} trackIds={albumCoverTracks(group.saved?group.coverTrackIds:group.trackIds)} sharedArtworkKey={albumArtworkKey({editionId:group.editionId,album:group.label,artist:group.artist})??undefined} enabled={page==='biblioteca'&&!settingsOpen&&!libraryDetail&&!libraryArtist}/></span><strong>{group.label}</strong><span>Álbum · {songCount(group.count)}</span></button>)}
 {(libraryTab===null||libraryTab==='artists')&&savedArtists.map(artist=><button className="collection-card" key={'artist:'+artist.id} onClick={event=>{
  libraryArtistReturn.current={opener:event.currentTarget,scroll:window.scrollY};
  setLibraryArtistSelection({id:artist.id,accountId:account.user!.id,proof:control.proof});
  window.scrollTo(0,0);
 }}><span className="collection-card__art collection-card__art--artist" aria-hidden="true">{Array.from(artist.name.trim())[0]?.toLocaleUpperCase('es')}</span><strong><bdi dir="auto">{artist.name}</bdi></strong><span>Artista</span></button>)}</div>
 {libraryTab==='albums'&&!libraryAlbums.length&&<p>Aún no hay álbumes en tu biblioteca.</p>}
 {libraryTab==='artists'&&!savedArtists.length&&<p>Guarda artistas desde Buscar para verlos aquí.</p>}
 </div>
 {libraryArtist&&<Deferred><SavedArtistDetail key={libraryArtist.id} artist={libraryArtist} scope={`${accountEpoch}:${scopeId}:${control.proof}:${databaseGeneration}`} visible={page==='biblioteca'&&!settingsOpen}
  onBack={closeLibraryArtist} canSave={canSaveArtist} saveArtist={async(artist,save)=>{
   const view=shellResponse();
   const ok=await saveCatalogArtist(artist,save,mutationCurrent);
   if(ok&&!save&&view())closeLibraryArtist();
   return ok;
  }}/></Deferred>}
 <div ref={setLibraryAlbumTarget} hidden={!albumPage} className="library-detail"/>
 <div hidden={!libraryDetail||!!albumPage} className="library-detail"><BackButton className="collection-back" onClick={closeLibraryDetail}>Volver a Biblioteca</BackButton><CollectionHeader title={collectionTitle} kind={selected?'Playlist personal':favorites?'Playlist automática':activeGroup?.kind==='album'?'Álbum':'Colección'} noun={selected?'playlist':favorites?'favoritos':activeGroup?.kind==='album'?'álbum':'colección'} downloaded={playableCollection.length} count={visible.length} duration={visible.length&&visible.every(({track})=>Number.isFinite(track.duration)&&track.duration>0)?visible.reduce((sum,{track})=>sum+track.duration,0):null}
  artwork={<CollectionCover variant={activeGroup?.kind==='album'&&!selected&&!favorites?'album':'playlist'} artworkUrl={activeGroup?.kind==='album'&&!selected&&!favorites?activeGroup.trackIds.map(id=>catalogCovers.get(id)).find(Boolean):undefined} trackIds={activeGroup?.kind==='album'&&!selected&&!favorites?albumCoverTracks(activeGroup.trackIds):visible.map(({track})=>track.id)} favorite={!selected&&favorites} sharedArtworkKey={activeGroup?.kind==='album'&&!selected&&!favorites?albumArtworkKey({editionId:libraryAlbums.find(group=>group.key===activeGroup.key)?.editionId,album:activeGroup.label,artist:activeGroup.artist})??undefined:undefined} eager enabled={page==='biblioteca'&&!settingsOpen&&libraryDetail}/>}
  playing={owner&&collectionCurrent&&player.state==='playing'} canPlay={owner&&!busy&&databaseState==='ready'&&!copyRemovalBlocked()&&sourceReview.canPrepare()&&!!visible.length} busy={busy} onPlay={()=>void playCollection()}
  shuffle={collectionCurrent&&!!player.shuffleOrder} canShuffle={owner&&!busy&&!collectionBlocked()&&databaseState==='ready'&&playableCollection.length>0} onShuffle={()=>{if(!playCurrent()||!owner||busy||collectionBlocked())return;if(collectionCurrent&&player.current)player.setShuffle(!player.shuffleOrder);else void playCollection(undefined,true);}}
  download={<div className="collection-download-slot" ref={setCollectionDownloadTarget}/>}
  options={<TrackActionsMenu title={collectionTitle} label={selected?'Opciones de playlist':'Opciones de colección'}
   closeLabel="Cerrar opciones de colección" active={collectionDownloadVisible}>
 {page!=='buscar'&&selected&&<details><summary>Editar nombre</summary><form onSubmit={e=>{e.preventDefault();const value=new FormData(e.currentTarget).get('name');void viewAct(current=>changePlaylist(selected.id,selected.revision,{type:'rename',name:String(value)},current));}}><label>Nombre de playlist<input name="name" defaultValue={selected.name} key={selected.id+selected.revision} required maxLength={100}/></label><button disabled={!canOrganize}>Renombrar</button></form></details>}
 {selected&&<>
  {spotifyCatalog?.id===selected.id&&<p role="status">{spotifyCatalog.state==='rateLimited'?rateLimitedMessage:spotifyCatalog.state==='failed'?'No se pudo terminar la búsqueda de álbumes y portadas.':
   spotifyCatalog.progress?.total===0?'Esta playlist no tiene pistas importadas de Spotify.':
   spotifyCatalog.progress?`${spotifyCatalog.progress.checked}/${spotifyCatalog.progress.total} revisadas · ${spotifyCatalog.progress.linked} con álbum · ${spotifyCatalog.progress.covers} con portada`:'Buscando álbumes y portadas…'}</p>}
  {spotifyCatalog?.id===selected.id&&spotifyCatalog.state==='running'?
   <button type="button" onClick={()=>catalogFlight.current?.controller.abort()}>Detener búsqueda de álbumes y portadas</button>:
   <button type="button" disabled={!canOrganize||spotifyCatalog?.state==='running'} onClick={()=>startSpotifyCatalog(selected.id)}>Actualizar álbumes y portadas de Spotify</button>}
 </>}
   <button disabled={!canAppend||!playableCollection.length} data-menu-dismiss-after="true" onClick={event=>addSelection(playableCollection,'next',event)}>Añadir selección a continuación ({playableCollection.length})</button>
   <button disabled={!canAppend||!playableCollection.length} data-menu-dismiss-after="true" onClick={event=>addSelection(playableCollection,'end',event)}>Añadir selección al final ({playableCollection.length})</button>
   <p>Estas acciones incluyen las otras páginas de la selección filtrada. {omittedCopies>0&&`${omittedCopies} sin copia se omitirán.`}</p>
   <button disabled={!owner||busy||databaseState!=='ready'||copyRemovalBlocked()||!sourceReview.canPrepare()||!playableCollection.length} data-menu-dismiss-after="true" onClick={()=>void viewQueue(playableCollection.map(({track})=>track.id))}>Preparar cola de esta selección</button>

<details><summary>Filtros de canciones</summary><label>Buscar por título, artista o álbum<input value={query} onChange={e=>setQuery(e.target.value)} type="search"/></label>
 <div hidden={page==='buscar'}><label>Solo favoritos<input type="checkbox" checked={favorites} onChange={e=>updateView({favorites:e.target.checked})}/></label><label>Solo copias presentes<input type="checkbox" checked={present} onChange={e=>updateView({present:e.target.checked})}/></label>
 <label>Vista<select aria-label="Vista" value={listId} onChange={e=>{setListId(e.target.value);}}><option value="">Todas las canciones</option>{playlists.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label></div>
 <label>Agrupar por<select aria-label="Agrupación de biblioteca" value={groupMode} onChange={e=>{setGroupMode(e.target.value as 'tracks'|'artists'|'albums');setGroupKey('');}}><option value="tracks">Canciones</option><option value="artists">Artistas</option><option value="albums">Álbumes</option></select></label>
 {groupMode!=='tracks'&&<div><label>{groupMode==='artists'?'Artista':'Álbum'}<select aria-label={groupMode==='artists'?'Grupo de artista':'Grupo de álbum'} value={activeGroup?.key??''} onChange={e=>setGroupKey(e.target.value)}><option value="">Todas las agrupaciones</option>{groups.map(group=><option key={group.key} value={group.key}>{group.label}{group.kind==='album'&&group.artist?` · ${group.artist}`:''} · {group.trackIds.length} pistas</option>)}</select></label><p>Agrupaciones por datos guardados, etiquetas o una edición identificada en catálogo. La completitud de los álbumes es desconocida.</p>{activeGroup&&<p>{activeGroup.unknown?'Sin metadatos suficientes para identificar esta agrupación.':`Datos: ${activeGroup.provenance.map(source=>source==='manual'?'correcciones manuales':source==='catalog'?'catálogo público':'etiquetas del archivo').join(' y ')||'desconocidos'}.`} {activeGroup.kind==='album'?'Completitud desconocida.':''}</p>}{activeGroup?.kind==='album'&&!activeGroup.unknown&&<p>{activeGroup.provenance.includes('catalog')?'Edición identificada en catálogo.':activeGroup.criterion==='albumArtist'?'Agrupación por artista del álbum declarado en el archivo.':'Agrupación por el artista disponible en la biblioteca.'} Orden por disco y número de pista declarados; los números desconocidos quedan al final.</p>}</div>}
 </details>
 {page!=='buscar'&&selected&&filteredPlaylist&&<p>Para reordenar la playlist completa, quita los filtros de búsqueda, favoritos, copias y agrupación.</p>}
 {selected&&<button type="button" className="collection-menu-danger" data-menu-dismiss-after="true" disabled={!canOrganize} onClick={event=>openCollection({kind:'playlist',id:selected.id,revision:selected.revision},selected.name,trackActionOpener(event.currentTarget))}>Eliminar playlist</button>}
 {activeGroup?.kind==='album'&&!activeGroup.unknown&&libraryAlbums.some(group=>group.key===activeGroup.key)&&<button type="button" className="collection-menu-danger" data-menu-dismiss-after="true" disabled={!canOrganize} onClick={event=>openCollection({kind:'album',scope:'global-library',key:activeGroup.key},activeGroup.label,trackActionOpener(event.currentTarget))}>Retirar álbum</button>}
  </TrackActionsMenu>}/>
 {!visible.length&&<div className="collection-empty">{baseRows.length>0?<><p>{emptyCollectionText(baseRows.length)}</p><button type="button" onClick={()=>updateView({query:'',groupKey:'',present:false})}>Quitar filtro</button></>:<><p>{emptyCollectionText(0)}</p><button type="button" onClick={()=>navigate('buscar')}>Buscar canciones</button></>}</div>}
 <ProgressiveList total={visible.length} scope={viewScope} controller={rowsController}>{(from,to)=>visible.slice(from,to).map(({track,key,playlistIndex},offset)=>{const index=from+offset;
  const available=trackAvailability(track,availability)==='available',queuedFavorite=organizationIntents.pendingFavorite(track.id),reorder=page!=='buscar'&&!!selected;
  return <LibraryTrackRow key={key} track={track} rowKey={key} info={albumMetadata.get(track.id)!} artworkKey={artworkKeys.get(track.id)} refreshToken={artworkRefreshToken} proof={control.proof}
   artActive={page==='biblioteca'&&!settingsOpen&&libraryDetail} menuActive={page==='biblioteca'&&!settingsOpen&&libraryDetail&&!playerOpen} available={available} availabilityLabel={availabilityText(trackAvailability(track,availability))}
   pending={!available} current={player.current?.trackId===track.id} indicator={owner&&player.state==='playing'&&player.current?.trackId===track.id} localBlocked={localMode&&!available}
   favorite={queuedFavorite??track.favorite} favoriteBusy={queuedFavorite!==undefined}
   inPlaylist={!!selected} reorder={reorder} inLibrary={addedTrackIds.has(track.id)} removalEligible={removalEligibleTracks.has(track.id)} filteredPlaylist={filteredPlaylist}
   canMove={reorder?[moveAdjacentAt(index,-1),moveAdjacentAt(index,1)]:NO_MOVES} atEdge={reorder?[playlistIndex===0,playlistIndex===selected!.entries.length-1]:NO_MOVES}
   queuedLists={organizationIntents.size?playlists.filter(list=>organizationIntents.pendingPlaylistAdd(list.id,track.id)).map(list=>list.id).join(','):''}
   api={rowApi} favoriteButtons={favoriteButtons} moveButtons={moveButtons}/>;
 })}</ProgressiveList>
 </div><details className="create-playlist" hidden={libraryDetail||!!libraryArtist||libraryTab!==null&&libraryTab!=='playlists'}><summary>Crear una playlist</summary><form onSubmit={e=>{e.preventDefault();void viewAct(async current=>{await createPlaylist(name,current);if(current())setName('');});}}><label>Nueva playlist<input ref={createInput} value={name} onChange={e=>setName(e.target.value)} maxLength={100} required/></label><button disabled={!canOrganize}>Crear playlist</button></form></details></section>
 <Deferred><DownloadRemovalDialog key={`downloads:${collectionKey}`} controller={downloadRemovalController} onClose={closeCollection}/></Deferred>
 <Deferred><CollectionRemovalController key={collectionKey} controller={collectionController} headingRef={collectionHeading} onVisible={()=>{}} onClose={closeCollection}/></Deferred>
 <LocalCopyRemovalController key={`${removalKey}:${removalRecoveryEpoch}`} host={removalHost} startup={copyRemovalStartup?.key===removalKey?copyRemovalStartup.snapshot:null} request={removalRequest} onRequestHandled={(identity,started)=>{setRemovalRequest(request=>request?.identity===identity?null:request);if(!started)removalUnavailable();}} canUse={owner&&databaseState==='ready'} headingRef={removalHeading} onOpen={openPendingRemoval} onVisible={focusRemoval} onClose={closeRemoval}/>
 <MetadataRescanController key={`metadata-rescan:${scopeId}:${control.proof}:${databaseGeneration}`} activity={control.activity} scopeKey={`${scopeId}:${control.proof}:${databaseGeneration}`} canUse={owner&&!botImportActive&&databaseState==='ready'&&!sourceReview.hasReservation()&&!queueForeignBlocked()} canStart={owner&&!busy&&!botImportActive&&databaseState==='ready'&&!importRecoveryPending()&&!copyRemovalPending&&!sourceReview.hasReservation()&&control.activity.idle} track={rescanTrackId?trackIndex.get(rescanTrackId)??null:null} headingRef={rescanHeading} captureCurrent={captureRescanCurrent} captureAdmission={captureForeignMutationCurrent} onBlocking={setMetadataRescanBlocking} onCommitted={()=>refresh(true,false,null)} onClose={closeRescan}/>
 <div hidden={!settingsOpen||settingsSection!=='tools'} className="settings-secondary"><details className="settings-group"><summary><strong>Verificar playlists</strong><span>Revisar las copias de una selección</span></summary><div className="settings-group__body"><Deferred><LocalBatchPanel key={`local-batch:${control.proof}`} activity={control.activity} beginDiagnostic={beginPanelDiagnostic} playlist={selected??null} canStart={canOrganize} captureWriteCurrent={captureForeignMutationCurrent} onStatus={text=>{status=text;emit();}}/></Deferred></div></details></div>
 <PlaybackProgress subscribe={player.subscribe} enabled={playerOpen}>{()=> <PlayerSurface open={playerOpen} onClose={closePlayer} announcement={status||startupStatus}>
  <NowPlayingView open={playerOpen} view={playerView} onViewChange={setPlayerView} headingRef={playerHeading} title={player.current?.title??'Sin selección'}
   artist={playerDisplayArtist??'Artista desconocido'} album={currentTrack?displayTrackAlbum(currentTrack):null}
   artwork={currentTrack?<PlayerArtwork provider={artworkProvider} activity={control.activity} trackId={currentTrack.id} title={currentTrack.title} artist={playerDisplayArtist} album={displayTrackAlbum(currentTrack)} catalogCover={catalogCovers.get(currentTrack.id)} sharedArtworkKey={currentArtworkKey} durationSeconds={currentTrack.duration} scopeKey={`${scopeId}:${control.proof}:${databaseGeneration}`} enabled={owner} current={()=>owner&&playerReadScope()&&player.current?.trackId===currentTrack.id} onArtwork={(image,previousUrl)=>updateMediaSessionArtwork(currentTrack.id,image,previousUrl)} refreshToken={artworkRefreshToken}/>:<div className="artwork-placeholder" aria-hidden="true">♪</div>}
   lyricsPreview={<PlayerLyricsPreview result={playerLyrics.result} timeSeconds={audio.currentTime} loading={playerLyrics.loading} canSeek={owner&&!busy&&!collectionBlocked()&&duration>0} durationSeconds={duration} onSeek={seconds=>{if(playerLifetime()&&playCurrent()&&owner&&!busy&&!collectionBlocked()){cancelSelectedSongIntent();void player.play(seconds);}}}/>}
   lyrics={<><PlayerLyricsReader result={playerLyrics.result} loading={playerLyrics.loading} error={playerLyrics.error} timeSeconds={audio.currentTime} canSeek={owner&&!busy&&!collectionBlocked()&&duration>0} durationSeconds={duration} onRetry={playerLyrics.reload} onSeek={seconds=>{if(playerLifetime()&&playCurrent()&&owner&&!busy&&!collectionBlocked()){cancelSelectedSongIntent();void player.play(seconds);}}}/>
    {player.current&&<details className="player-lyrics-options"><summary>Opciones de letras</summary><Deferred><LyricsPanel activity={control.activity} key={`lyrics:${control.proof}:${player.current.trackId}`} trackId={player.current.trackId} title={player.current.title} timeSeconds={audio.currentTime} canEdit={canOrganize} captureWriteCurrent={captureLyricsWriteCurrent} onStatus={text=>{status=text;emit();if(text==='Letras guardadas.'||text==='Elección «Sin letras» guardada por ti.'||text==='Elección «Sin letras» guardada.')playerLyrics.reload();}}/></Deferred></details>}
   </>}
   queue={playerQueue}
   status={continuousNotice.waitingTitle??continuousNotice.errorMessage??(player.error||(player.state==='loading'?'Preparando audio…':player.state==='buffering'?'Esperando audio…':!owner?'El control está en otra pestaña.':null))}
   playing={owner&&(player.state==='playing'||!!continuousNotice.waitingTitle)} favorite={(currentTrack?organizationIntents.pendingFavorite(currentTrack.id):undefined)??currentTrack?.favorite??false} favoriteQueued={!!currentTrack&&organizationIntents.pendingFavorite(currentTrack.id)!==undefined} canFavorite={canQueueOrganize&&!!player.current} shuffle={!!player.shuffleOrder} repeat={player.repeat} position={audio.currentTime} duration={duration}
   canPlay={canPlayHere} canPause={owner&&!busy&&!!player.current} canPrevious={owner&&!busy&&!collectionBlocked()&&!!player.current} canNext={owner&&!busy&&!collectionBlocked()&&(player.following()>=0||continuousCollection.hasNextPending())} canSeek={owner&&!busy&&!collectionBlocked()&&duration>0} canOrganize={canOrganize&&!!player.current}
   onPlay={play} onPause={pause} onPrevious={()=>{if(playCurrent()&&owner&&!busy&&!collectionBlocked()){cancelSelectedSongIntent();player.previous();}}} onNext={()=>{if(playCurrent()&&owner&&!busy&&!collectionBlocked()){cancelSelectedSongIntent();if(player.following()>=0)player.next();else continuousCollection.requestNextPending();}}}
   onSeek={value=>{if(playCurrent()&&owner&&!busy&&!collectionBlocked()){cancelSelectedSongIntent();player.seek(value);}}} onShuffle={()=>{if(playCurrent()&&owner&&!busy&&!collectionBlocked())player.setShuffle(!player.shuffleOrder);}} onRepeat={()=>{if(playCurrent()&&owner&&!busy&&!collectionBlocked())player.setRepeat(player.repeat==='off'?'all':player.repeat==='all'?'one':'off');}}
   trackId={currentTrack?.id??null} current={playerActionCurrent}
   favoritePending={playerOrganizationFlight.current}
   favoriteStatus={playerOrganization&&playerOrganization.entryId===currentEntryId?playerOrganization.message:null}
   onFavorite={()=>void favoritePlayer()}/>
 </PlayerSurface>}</PlaybackProgress>
 <div hidden={!settingsOpen||settingsSection!=='tools'} className="settings-secondary"><details className="settings-group"><summary><strong>Archivos locales</strong><span>Verificar y exportar copias</span></summary><div className="settings-group__body"><Deferred><LocalCopiesController key={`copies:${control.proof}`} activity={control.activity} canUse={owner&&!busy&&!copyRemovalBlocked()&&!queueForeignBlocked()} scopeKey={`${scopeId}:${control.proof}:${databaseState}`} captureCurrent={captureCopyCurrent} tracks={tracks} beginDiagnostic={beginCopyDiagnostic}/></Deferred></div></details><details className="settings-group"><summary><strong>Organización y respaldo</strong><span>Importar o exportar tu biblioteca</span></summary><div className="settings-group__body">
 <Deferred><OrganizationPanel key={`organization:${control.proof}`} activity={control.activity} beginDiagnostic={beginPanelDiagnostic} canWrite={canOrganize} captureWriteCurrent={captureLyricsWriteCurrent} onStatus={text=>{status=text;emit();}} onCommitted={(attempt?:PanelDiagnosticAttempt)=>refresh(true,false,(attempt&&panelDiagnosticHandles.get(attempt))??null,'refresh')}/></Deferred>

 </div></details><details className="settings-group"><summary>Diagnóstico técnico</summary><Deferred><DiagnosticsPanel session={diagnostics} capabilities={diagnosticCapabilities} advanceTrace={advanceTrace}/></Deferred><p>La autorización de Telegram se conserva en este navegador hasta que cierres la sesión, la elimines o sea invalidada por Telegram o el navegador. Los códigos y las contraseñas no se guardan. Las copias locales ya existentes se conservan en este navegador; una limpieza del navegador puede eliminarlas. En el modo compatible para archivos pequeños, la reproducción admite hasta {formatStorageMB(AUDIO_FILE_MAX_BYTES)} por audio y {formatStorageMB(AUDIO_BLOB_TOTAL_MAX_BYTES)} por cola; las copias mayores pueden requerir otro transporte para reproducirse. Portadas locales PNG/JPEG/WebP de hasta {formatStorageMB(2*1024*1024)}; extracción incrustada de ID3v2.3/2.4 sencillo, M4A covr y WAV con ID3, con límites de recursos. Otros formatos conservan un estado de portada explícito.</p></details></div>
 <PlaybackNotice top={playerOpen} notice={visiblePlaybackNotice({playerState:player.state,playerError:player.error,continuousError:continuousNotice.errorMessage,queueFailure:queueFailure.message,saveFailure:saveFailure.message})} onDismiss={notice=>{if(queueFailure.dismissed(notice)||saveFailure.dismissed(notice))emit();}}/>
 <PlaybackProgress subscribe={player.subscribe}>{()=> <MiniPlayer notice={!playerOpen?notice:null} artwork={currentTrack?<CatalogArtwork trackId={currentTrack.id} sharedArtworkKey={currentArtworkKey} refreshToken={artworkRefreshToken} className="mini-catalog-art" fallback={catalogCovers.has(currentTrack.id)?undefined:null}/>:undefined} title={player.current?.title??'Sin reproducción'} artist={player.current?(miniPlayerArtist(currentTrack,player.current.id,miniPlayerArtistHint?.entryId===player.current.id?miniPlayerArtistHint:storedArtistHint)??'Artista desconocido'):null} stateText={continuousNotice.waitingTitle??continuousNotice.errorMessage??(!owner?'Sin control en esta pestaña':player.state+(player.error?` · ${player.error}`:''))} playing={owner&&(player.state==='playing'||!!continuousNotice.waitingTitle)} canPlay={canPlayHere} canPause={owner&&!busy} onPlay={play} onPause={pause} onOpenPlayer={openPlayer} onPrevious={()=>{if(playCurrent()&&owner&&!busy&&!collectionBlocked()){cancelSelectedSongIntent();player.previous();}}} onNext={()=>{if(playCurrent()&&owner&&!busy&&!collectionBlocked()){cancelSelectedSongIntent();if(player.following()>=0)player.next();else continuousCollection.requestNextPending();}}} canPrevious={owner&&!busy&&!collectionBlocked()} canNext={owner&&!busy&&!collectionBlocked()&&(player.following()>=0||continuousCollection.hasNextPending())} position={audio.currentTime} duration={duration} onSeek={value=>{if(playCurrent()&&owner&&!busy&&!collectionBlocked()){cancelSelectedSongIntent();player.seek(value);}}} volume={audio.volume} onVolume={value=>{if(playCurrent()){audio.volume=value;render();}}}/>}</PlaybackProgress></main></TrackArtworkIdentity.Provider></TrackCatalogArtwork.Provider></PlayerArtworkCacheContext.Provider>;
}
createRoot(document.getElementById('root')!).render(<App/>);
preloadDeferredWhenIdle();

// Versioned navigation bypasses the old shell without activating a worker over
// another tab's playing audio. All persistent data stays in the same origin.
automaticUpdates=startAutomaticUpdates({
 ready:(manual,download)=>{
  const focused=document.activeElement;
  return document.visibilityState==='visible'&&!updateNavigationLocked&&(!download||control.owner)&&databaseState==='ready'&&!busy&&!configuring&&control.activity.idle&&!queueForeignBlocked()&&!botImportActive&&!sourceReview.hasReservation()&&!updateWorkPending()&&
   !['adquiriendo','cediendo'].includes(control.state)&&(!control.owner||!releaseBlocked())&&
   (manual||!['playing','loading','buffering'].includes(player.state)&&(audio.paused||audio.ended))&&
   !(focused instanceof Element&&focused.matches('input,textarea,select,[contenteditable="true"]')&&!(download&&focused.matches('input[type=search]')));
 },
 settled:()=>audio.paused&&!['playing','loading','buffering'].includes(player.state),
 prepare:async manual=>{if(manual&&(!audio.paused||['playing','loading','buffering'].includes(player.state)))player.pause();if(control.owner&&player.current)return await saveLatestQueue()==='saved';await writes;return true;},
 enter:()=>{
  const wasAdmitted=control.activity.admitted,scope=control.activity.scope(),proof=control.proof;
  updateNavigationLocked=true;if(wasAdmitted)control.activity.close();
  return()=>{updateNavigationLocked=false;if(wasAdmitted&&scope()&&proof===control.proof&&control.state==='con-control')control.activity.reopen();};
 },
 pending:value=>{if(updateReady!==value){updateReady=value;emit();}},
 state:value=>{if(updateState!==value){updateState=value;emit();}},
 manualPending:value=>{manualReloadPending=value;emit();},
 downloadStatus:value=>{
  const wait=value==='checking'||value==='updating'?value:null;
  if(downloadUpdateWait!==wait){downloadUpdateWait=wait;emit();}
  if(value==='fallback')announceDownloadMessage('No se pudo actualizar ahora. Descargando con esta versión.');
 },
});
installDownloadUpdates(automaticUpdates.beforeDownload,runningBundle());
