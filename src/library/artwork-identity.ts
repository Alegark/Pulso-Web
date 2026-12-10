import {resolveLocalAlbumMetadata} from './album-metadata';
import {albumEditionId} from './catalog-release';
import type {Track} from './library';
import {albumArtworkKey} from './player-artwork-cache';

export function sharedArtworkKey(track:Track,editionId?:string|number){
 const local=resolveLocalAlbumMetadata(track).albumArtist;
 return albumArtworkKey({editionId:albumEditionId(track)??editionId,album:track.album,artist:track.artist,albumArtist:local.state==='known'?local.value:undefined})??JSON.stringify([track.id,track.assetId,track.audioFingerprint?.sha256,track.title,track.artist,track.album,track.duration,track.catalogChoice?.id]);
}
