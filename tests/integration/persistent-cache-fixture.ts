import {createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {closeDatabase,openDatabase,readRecord,writeRecord} from '../../src/storage/database';
import {prepareAccountLibrary} from '../../src/accounts/library-local';
import {PlayerArtworkCache} from '../../src/library/player-artwork-cache';
import {readArtwork,setManualArtwork} from '../../src/library/artwork';
import {CatalogArtwork} from '../../src/ui/CatalogArtwork';
import {ArtworkPrefetcher} from '../../src/library/artwork-prefetch';
import {PlayerArtworkProvider,type ProviderOutcome} from '../../src/library/player-artwork-provider';
import type {ValidatedArtwork} from '../../src/cache/thumbnail';
import './artwork-rows-dock-fixture';
import type {Track,Playlist} from '../../src/library/library';

const owner='11111111-1111-4111-8111-111111111111';
const second='22222222-2222-4222-8222-222222222222';
const artworkUrl=(i:number)=>'https://is1-ssl.mzstatic.com/image/thumb/Music/fixture/'+i+'/100x100bb.png';
async function seed(twoAccounts=false){
 closeDatabase(await openDatabase());
 const ids=await (window as unknown as {artworkDockFixture:{seed(id?:string):Promise<Record<string,string>>}}).artworkDockFixture.seed(twoAccounts?second:undefined);
 const entries=[];
 for(let i=0;i<30;i++){
  const id=crypto.randomUUID(),title='Portada '+String(i+1).padStart(2,'0');
  const track:Track={id,accountId:owner,assetId:null,title,artist:'Artista sintético',album:null,duration:45,favorite:false,revision:1,
   createdAt:new Date(0).toISOString(),manualOverrides:{},catalogRelease:{source:'itunes',releaseId:100+i,trackId:1000+i,disc:1,position:1,title:'Edición '+title,artist:'Artista sintético',
   artworkUrl:artworkUrl(i)}};
  await writeRecord('tracks',id,track);
  entries.push({id:crypto.randomUUID(),trackId:id});
 }
 const albumEntries=[];
 const albumAsset=(await readRecord<Track>('tracks',ids['Descarga uno']))!.assetId;
 for(let i=0;i<3;i++){
  const id=crypto.randomUUID(),title=`Álbum compartido ${i+1}`;
  const track:Track={id,accountId:owner,assetId:albumAsset,title,artist:'Artista compartido',album:'Álbum compartido',duration:45,favorite:false,revision:1,createdAt:new Date(0).toISOString(),manualOverrides:{},
   catalogRelease:{source:'itunes' as const,releaseId:9999,trackId:99991+i,disc:1,position:i+1,title:'Álbum compartido',artist:'Artista compartido',...(i===0?{artworkUrl:'https://is1-ssl.mzstatic.com/image/thumb/Music/shared/9999/100x100bb.png'}:{})}};
  await writeRecord('tracks',id,track);ids[title]=id;albumEntries.push({id:crypto.randomUUID(),trackId:id});
 }
 const albumPlaylist:Playlist={id:crypto.randomUUID(),accountId:owner,name:'Álbum compartido prueba',revision:1,entries:albumEntries};
 await writeRecord('playlists',albumPlaylist.id,albumPlaylist);
 const playlist:Playlist={id:crypto.randomUUID(),accountId:owner,name:'Treinta portadas',revision:1,entries};
 await writeRecord('playlists',playlist.id,playlist);
 if(twoAccounts){
  const track=await readRecord<Track>('tracks',entries[0].trackId);
  const id=crypto.randomUUID();
  await writeRecord('tracks',id,{...track,id,accountId:second,title:'Portada de la otra cuenta',favorite:true});
 }
 await prepareAccountLibrary(owner,()=>true);
 return ids;
}
async function showEmbedded(visibleId:string,hiddenId:string){
 const key='artwork:v1:'+visibleId,manual=await readRecord<{blob?:Blob}>('settings',key);
 const blob=manual?.blob?new Blob([await manual.blob.arrayBuffer()],{type:manual.blob.type}):undefined;
 await writeRecord('settings',key,{...manual,...(blob?{blob}:{}),manual:false,provenance:'embedded-riff-id3'});
 createRoot(document.getElementById('artwork')!).render(createElement('div',null,
  createElement(CatalogArtwork,{trackId:visibleId,url:artworkUrl(0),preferUrl:true,className:'embedded'}),
  createElement(CatalogArtwork,{trackId:hiddenId,url:artworkUrl(0),preferUrl:true,className:'hidden'})));
}
async function hideAlbumTrack(id:string){await setManualArtwork(id,null,(await readArtwork(id)).revision);}
async function testPreload(keys:string[]){
 const native=IDBDatabase.prototype.transaction;let count=0;
 IDBDatabase.prototype.transaction=function(...args:Parameters<IDBDatabase['transaction']>){
  if(this.name==='pulso-web-cache-v1'&&args[1]==='readonly')count++;
  return native.apply(this,args);
 };
 const cache=new PlayerArtworkCache(owner);
 try{await cache.preload(keys);await cache.preload(keys);return count;}
 finally{cache.retire();IDBDatabase.prototype.transaction=native;}
}
const v75Image:ValidatedArtwork={state:'ready',blob:new Blob([new Uint8Array([1,2,3])],{type:'image/png'}),mime:'image/png',width:1,height:1,sha256:'a'.repeat(64)};
const v75Job=(key:string,aliasKey:string,trackId:string)=>({key,aliasKeys:[aliasKey],trackIds:[trackId],query:{title:'V75',artist:'Fixture',album:null,durationSeconds:45,editionId:7777,trackId:7778},fuzzy:false,tier:'visible' as const});
async function artworkRows(){
 const db=await new Promise<IDBDatabase>((resolve,reject)=>{const req=indexedDB.open('pulso-web-cache-v1');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
 try{return await new Promise<unknown[]>((resolve,reject)=>{const tx=db.transaction('artwork','readonly'),req=tx.objectStore('artwork').getAll();req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});}
 finally{db.close();}
}
async function runV75PrefetchChecks(trackId:string){
 const provider={async loadDetailed():Promise<ProviderOutcome>{return {state:'hit',album:'Edición fixture',image:v75Image};}};
 const cache=new PlayerArtworkCache(owner),prefetcher=new ArtworkPrefetcher({cache,provider,readLocal:async()=>({state:'unrecorded',revision:0}),fetchCatalog:async()=>null,online:()=>true,visible:()=>true,idle:()=>true});
 try{prefetcher.schedule([v75Job('v75-fixture-edition','v75-fixture-row',trackId)]);await prefetcher.resume();}
 finally{prefetcher.dispose();}
 const rows=await artworkRows(),stored=rows.filter(row=>{const v=row as {accountId:string;artworkKey:string};return v.accountId===owner&&['provider:v75-fixture-edition','provider:v75-fixture-row'].includes(v.artworkKey);});
 const other=new PlayerArtworkCache(second);let otherRead;try{otherRead=await other.readProvider('v75-fixture-edition');}finally{other.retire();}
 const raceCache=new PlayerArtworkCache(owner);let release!:(value:ProviderOutcome)=>void,started!:()=>void;const entered=new Promise<void>(resolve=>{started=resolve;});
 const waitingProvider={loadDetailed:()=>new Promise<ProviderOutcome>(resolve=>{release=resolve;started();})};
 const race=new ArtworkPrefetcher({cache:raceCache,provider:waitingProvider,readLocal:async()=>({state:'unrecorded',revision:0}),fetchCatalog:async()=>null,online:()=>true,visible:()=>true,idle:()=>true});
 const beforeRace=(await artworkRows()).length;race.schedule([v75Job('v75-retired-edition','v75-retired-row',trackId)]);const pending=race.resume();await entered;raceCache.retire();release({state:'hit',album:'Edición retirada',image:v75Image});await pending;const afterRace=(await artworkRows()).length;race.dispose();
 return {stored:stored.map(row=>{const v=row as {accountId:string;artworkKey:string};return [v.accountId,v.artworkKey];}),otherVisible:!!otherRead,retiredWrites:afterRace-beforeRace};
}
Object.assign(window,{seedPersistentCache:seed,showEmbedded,hideAlbumTrack,testPreload,runV75PrefetchChecks});
