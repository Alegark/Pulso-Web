import {songCount} from './plural';
export function formatAlbumHeaderMeta(trackCount:number,discCount:number,downloaded:number,savedAlbum:boolean):string {
 const parts=[songCount(trackCount)];
 if(discCount>1)parts.push(`${discCount} discos`);
 if(savedAlbum||downloaded>0)parts.push(`${downloaded} ${downloaded===1?'descargada':'descargadas'}`);
 return parts.join(' · ');
}
