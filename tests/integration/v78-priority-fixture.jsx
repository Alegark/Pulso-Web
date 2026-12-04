import React from 'react';
import {createRoot} from 'react-dom/client';
import './artwork-rows-dock-fixture';
import {readRecord,writeRecord} from '../../src/storage/database';
import {readArtwork} from '../../src/library/artwork';
import {PlayerArtworkCache} from '../../src/library/player-artwork-cache';
import {ArtworkPrefetcher} from '../../src/library/artwork-prefetch';
import {CatalogArtwork,PlayerArtworkCacheContext} from '../../src/ui/CatalogArtwork';

const account='11111111-1111-4111-8111-111111111111';
const cache=new PlayerArtworkCache(account),root=createRoot(document.getElementById('root'));
const url=n=>`https://is1-ssl.mzstatic.com/image/thumb/Music/v78/${n}/100x100bb.png`;
let ids;
async function seed(){
 ids=await window.artworkDockFixture.seed();
 const manual=await readRecord('settings','artwork:v1:'+ids['Portada manual']);
 const blob=new Blob([await manual.blob.arrayBuffer()],{type:manual.blob.type});
 const track=await readRecord('tracks',ids['Portada de catálogo']);
 const asset=await readRecord('assets',track.assetId);
 await writeRecord('settings','artwork:v1:'+track.id,{...manual,blob,trackId:track.id,assetId:asset.id,audioSha256:asset.sha256,manual:false,provenance:'embedded-riff-id3'});
 return ids;
}
function render(offline=false){
 root.render(<PlayerArtworkCacheContext.Provider value={cache}><CatalogArtwork key={offline?'offline':'online'} trackId={ids['Portada de catálogo']} url={url(offline?2:1)} className="embedded"/><CatalogArtwork trackId={ids['Portada manual']} url={url(3)} className="manual"/><CatalogArtwork trackId={ids['Portada oculta']} url={url(4)} className="hidden" fallback={null}/></PlayerArtworkCacheContext.Provider>);
}
async function prefetchManual(){
 let calls=0;
 const provider={loadDetailed:async()=>{calls++;return {state:'miss'};}};
 const prefetch=new ArtworkPrefetcher({cache,provider,readLocal:id=>readArtwork(id,true),fetchCatalog:async()=>{calls++;return null;},online:()=>true,visible:()=>true,idle:()=>true});
 try{prefetch.schedule(['Portada manual','Portada oculta'].map((name,i)=>({key:'v78-manual-'+i,aliasKeys:[],trackIds:[ids[name]],query:{title:name,artist:'Synthetic',album:null,durationSeconds:45},fuzzy:true,tier:'visible'})));await prefetch.resume();return calls;}finally{prefetch.dispose();}
}
Object.assign(window,{v78Priority:{seed,render,prefetchManual}});
