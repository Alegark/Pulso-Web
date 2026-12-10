import {resolveLocalAlbumMetadata} from './album-metadata';
import {deepEqual} from './stable-rows';

type Info=ReturnType<typeof resolveLocalAlbumMetadata>;
type Stored=Parameters<typeof resolveLocalAlbumMetadata>[0]['localAlbum'];
const legacy=resolveLocalAlbumMetadata({});
const byStored=new WeakMap<object,Info>();
/** Resolved album data of one track; a record that did not change is resolved only once. */
export function albumInfoFor(track:{localAlbum?:Stored}):Info{
 const stored=track.localAlbum;
 if(stored===undefined)return legacy;
 let info=byStored.get(stored);
 if(!info){info=resolveLocalAlbumMetadata(track);byStored.set(stored,info);}
 return info;
}
/** Keeps the previous object of every track whose data is structurally equal, so memoized rows stay quiet. */
export function reuseAlbumInfo(previous:ReadonlyMap<string,Info>,tracks:readonly {id:string;localAlbum?:Stored}[]):ReadonlyMap<string,Info>{
 const next=new Map<string,Info>();let same=previous.size===tracks.length;
 for(const track of tracks){
  const info=albumInfoFor(track),old=previous.get(track.id),kept=old!==undefined&&deepEqual(old,info)?old:info;
  if(kept!==old)same=false;
  next.set(track.id,kept);
}
 return same?previous:next;
}
