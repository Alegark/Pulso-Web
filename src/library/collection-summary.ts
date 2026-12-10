import {songCount} from './plural';

/** "12 canciones · 48 min · 5 descargadas": each part appears only when it says something. */
export function collectionLength(seconds:number|null):string|null{
 if(seconds===null||!Number.isFinite(seconds)||seconds<=0)return null;
 const minutes=Math.floor(seconds/60);
 return minutes>=60?`${Math.floor(minutes/60)} h ${minutes%60} min`:minutes===0?`${Math.floor(seconds)} s`:`${minutes} min`;
}
export function collectionSummary(count:number,durationSeconds:number|null,downloaded:number|null):string{
 const parts=[songCount(count)];
 const length=count>0?collectionLength(durationSeconds):null;
 if(length)parts.push(length);
 if(count>0&&downloaded!==null&&downloaded>0)parts.push(`${downloaded} ${downloaded===1?'descargada':'descargadas'}`);
 return parts.join(' · ');
}
