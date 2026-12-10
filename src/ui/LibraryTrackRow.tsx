import React from 'react';
import type {Playlist,Track} from '../library/library';
import type {resolveLocalAlbumMetadata} from '../library/album-metadata';
import {displayTrackAlbum} from '../library/catalog-release';
import {AlbumMetadataInfo} from './AlbumMetadataInfo';
import {CatalogArtwork} from './CatalogArtwork';
import {PlaybackIndicator} from './PlaybackIndicator';
import {TrackActionsMenu,TrackPlaylistAction,trackActionOpener} from './TrackActionsMenu';
import {useLongPress} from './useLongPress';
import {useRowGlobals} from './row-globals';
import {countRender} from '../diagnostics/render-stats';

/** Delegates to the newest App closures, so a memoized row never calls a stale handler. */
export interface LibraryRowApi{
 toggleFavorite(track:Track,key:string,source:HTMLButtonElement):void;
 play(track:Track,key:string,available:boolean):void;
 queue(track:Track,key:string,placement:'next'|'end',event:React.MouseEvent<HTMLButtonElement>):void;
 addToLibrary(trackId:string):void;
 requestReview(track:Track):void;
 editTrack(track:Track,patch:{title?:string;artist?:string|null}):void;
 addToPlaylist(list:Playlist,trackId:string):void;
 moveEntry(key:string,delta:-1|1,source:HTMLButtonElement):void;
 removeEntry(key:string):void;
 openRemoval(track:Track,opener:HTMLButtonElement):void;
 openRescan(trackId:string,opener:HTMLButtonElement):void;
}
export interface LibraryTrackRowProps{
 /** Local mode (no session): a row without a local copy cannot be played. */
 localBlocked?:boolean;
 track:Track;rowKey:string;info:ReturnType<typeof resolveLocalAlbumMetadata>;artworkKey:string|undefined;refreshToken:number;proof:string;
 artActive:boolean;menuActive:boolean;available:boolean;availabilityLabel:string;pending:boolean;current:boolean;indicator:boolean;
 favorite:boolean;favoriteBusy:boolean;
 inPlaylist:boolean;reorder:boolean;inLibrary:boolean;removalEligible:boolean;filteredPlaylist:boolean;
 canMove:readonly [boolean,boolean];atEdge:readonly [boolean,boolean];
 queuedLists:string;
 api:LibraryRowApi;favoriteButtons:React.RefObject<Map<string,HTMLButtonElement>>;moveButtons:React.RefObject<Map<string,HTMLButtonElement>>;
}
const sameFlags=(a:readonly boolean[],b:readonly boolean[])=>a.length===b.length&&a.every((value,index)=>value===b[index]);
/** The menu content exists only while the menu is open; it reads the list-wide flags itself. */
function RowMenuBody({p}:{p:LibraryTrackRowProps}){
 const {track,rowKey:key,api}=p,g=useRowGlobals(),album=displayTrackAlbum(track),info=p.info;
 return <>
   <button disabled={!g.canQueue} aria-pressed={p.favorite} aria-busy={p.favoriteBusy||undefined} ref={button=>{if(button)p.favoriteButtons.current.set(key,button);else p.favoriteButtons.current.delete(key);}} onClick={event=>api.toggleFavorite(track,key,event.currentTarget)}>{p.favorite?'Quitar favorito':'Favorito'}</button>
   <button disabled={!g.canAppend||!p.available} aria-label={`Añadir a continuación ${track.title}`} onClick={event=>api.queue(track,key,'next',event)}>Reproducir a continuación</button>
   <button disabled={!g.canAppend||!p.available} aria-label={`Añadir al final ${track.title}`} onClick={event=>api.queue(track,key,'end',event)}>Añadir al final de la cola</button>
   {p.inPlaylist&&<button disabled={!g.canOrganize||p.inLibrary} onClick={()=>api.addToLibrary(track.id)}>
    {p.inLibrary?'En Biblioteca':'Añadir a Biblioteca'}
   </button>}
   {p.inPlaylist&&<button type="button" data-menu-dismiss-after="true" onClick={()=>api.requestReview(track)}>Revisar descarga de esta canción</button>}
   {p.inPlaylist&&<details><summary>Corregir identificación</summary><form key={track.revision} onSubmit={event=>{
    event.preventDefault();
    const fields=new FormData(event.currentTarget),title=String(fields.get('title')??'').trim(),artist=String(fields.get('artist')??'').trim()||null;
    if(!title||title.length>300||artist&&artist.length>300)return;
    const patch={...(title!==track.title?{title}:{}),...(artist!==track.artist?{artist}:{})};
    if(Object.keys(patch).length)api.editTrack(track,patch);
   }}><label>Título<input name="title" defaultValue={track.title} maxLength={300} required/></label><label>Artista<input name="artist" defaultValue={track.artist??''} maxLength={300}/></label><button disabled={!g.canOrganize}>Guardar identificación</button></form></details>}
   <TrackPlaylistAction playlists={g.playlists} trackId={track.id} enabled={g.canQueue} pending={id=>p.queuedLists.split(',').includes(id)} onAdd={list=>api.addToPlaylist(list,track.id)}/>
   {p.reorder&&<><details className="track-actions-order"><summary>Ordenar en esta playlist</summary>{([-1,1]as const).map((delta,at)=><button key={delta} ref={button=>{const id=`${delta}:${key}`;if(button)p.moveButtons.current.set(id,button);else p.moveButtons.current.delete(id);}} disabled={!g.canOrganize||p.filteredPlaylist||!p.canMove[at]} aria-disabled={p.atEdge[at]} aria-label={`${delta===-1?'Subir':'Bajar'} ${track.title}`} onClick={event=>api.moveEntry(key,delta,event.currentTarget)}>{delta===-1?'Subir canción':'Bajar canción'}</button>)}</details><button disabled={!g.canOrganize} onClick={()=>api.removeEntry(key)}>Quitar de playlist</button></>}
   <button data-menu-dismiss="true" disabled={!g.canOrganize||!p.removalEligible} aria-label={`Revisar retirada de ${track.title}`} onClick={event=>api.openRemoval(track,trackActionOpener(event.currentTarget))}>Gestionar copia local</button>
   <details className="track-actions-info"><summary>Información de la canción</summary><p>{album??'Álbum desconocido'} · {track.duration>0?`${Math.floor(track.duration/60)}:${String(Math.floor(track.duration%60)).padStart(2,'0')}`:'Duración desconocida'}</p><p>{p.availabilityLabel}</p><AlbumMetadataInfo track={info.track.state==='known'?info.track.value:null} disc={info.disc.state==='known'?info.disc.value:null} albumArtist={info.albumArtist.state==='known'?info.albumArtist.value:null} compilation={info.compilation.state==='known'?info.compilation.value:null}/><button data-menu-dismiss-after="true" disabled={!g.canOrganize} aria-label={`Revisar datos del archivo de ${track.title}`} onClick={event=>api.openRescan(track.id,trackActionOpener(event.currentTarget))}>Revisar datos del archivo</button></details>
 </>;
}
/** The play button is the only always-visible part that follows a list-wide flag. */
function RowPlayButton({children,blocked,...props}:React.ButtonHTMLAttributes<HTMLButtonElement>&{blocked?:boolean}){
 const g=useRowGlobals();
 return <button {...props} disabled={g.playDisabled||!!blocked}>{children}</button>;
}
/** One row of a collection. Every prop is a primitive or a stable object, so unchanged rows are not rendered again. */
export const LibraryTrackRow=React.memo(function LibraryTrackRow(p:LibraryTrackRowProps){
 const {track,rowKey:key,api}=p;
 const [signal,setSignal]=React.useState(0);
 const handlers=useLongPress({onLongPress:()=>setSignal(value=>value+1)});
 countRender('libraryTrackRow');
 const album=displayTrackAlbum(track);
 return <li {...handlers} data-track-pending={p.pending||undefined}>
  <div className="collection-track-art-wrap"><CatalogArtwork key={p.proof+track.id} trackId={track.id} sharedArtworkKey={p.artworkKey} refreshToken={p.refreshToken} className="collection-track-art" enabled={p.artActive}/>{p.indicator&&<PlaybackIndicator variant="overlay"/>}</div>
  <RowPlayButton blocked={p.localBlocked} className="collection-track-main" aria-label={`Escuchar ${track.title}${track.artist?`, ${track.artist}`:''}`} aria-current={p.current?'true':undefined} onClick={()=>api.play(track,key,p.available)}><strong>{track.title}</strong><span>{p.available&&<svg className="collection-track-download" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M8 2v8m-3-3 3 3 3-3M3 12h10"/></svg>}{track.artist??'Artista desconocido'}{album&&` · ${album}`}</span></RowPlayButton>
  <TrackActionsMenu openSignal={signal} title={track.title} artist={track.artist??'Artista desconocido'} active={p.menuActive} artwork={<CatalogArtwork trackId={track.id} sharedArtworkKey={p.artworkKey} refreshToken={p.refreshToken} className="track-actions-art" enabled={p.artActive}/>}>
   <RowMenuBody p={p}/>
  </TrackActionsMenu>
 </li>;
},(a,b)=>{
 for(const name of Object.keys(a) as (keyof LibraryTrackRowProps)[]){
  if(name==='canMove'||name==='atEdge'){if(!sameFlags(a[name],b[name]))return false;continue;}
  if(a[name]!==b[name])return false;
 }
 return true;
});
