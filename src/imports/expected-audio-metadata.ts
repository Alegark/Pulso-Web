import {musicIdentityText} from '../telegram/bot-search-protocol';
import {botDurationToleranceSeconds,isAlbumVersionAlias,isPureRemasterAlias,recordingTitleEvidenceMatches,recordingTitlesEquivalent,collaboratorRecordingMatch} from '../library/recording-title';
/** Compatibility of declared file tags, never acoustic identity. */
export interface ExpectedAudioMetadata {sha256:string;title:string;artist:string|null;recordingTitle?:string;album?:string;durationSeconds?:number}
const normalized=musicIdentityText;
const fullText=(s:string)=>s.normalize('NFC').trim().replace(/\s+/gu,' ').toLocaleLowerCase('es');
/** Compare parsed audio duration before creating staging or publishing an asset.
 * The album-version alias uses the tighter shared tolerance. */
export function expectedAudioDurationMismatch(expected:Pick<ExpectedAudioMetadata,'title'|'recordingTitle'|'durationSeconds'>,actual:number|undefined):boolean {
 if(expected.durationSeconds===undefined)return false;
 const tolerance=botDurationToleranceSeconds(expected.durationSeconds,expected.recordingTitle!==undefined&&isAlbumVersionAlias(expected.recordingTitle,expected.title));
 return !Number.isFinite(expected.durationSeconds)||expected.durationSeconds<=0||!Number.isFinite(actual)||actual!<=0||Math.abs(actual!-expected.durationSeconds)>tolerance;
}
/** Accept only a complete title and full performer credit, with a verified
 * bot row supplying the expected duration and the parser supplying the actual. */
export function verifiedCompoundAudioTitle(title:string|undefined,expected:Pick<ExpectedAudioMetadata,'title'|'artist'|'recordingTitle'|'durationSeconds'>,actual:number|undefined):boolean {
 if(!title||!expected.artist||expected.durationSeconds===undefined||expectedAudioDurationMismatch(expected,actual)||
  expected.recordingTitle!==undefined&&normalized(expected.recordingTitle)!==normalized(expected.title))return false;
 const parts=title.split(/\s+[–—-]\s+/u),song=normalized(expected.title),artist=normalized(expected.artist);
 if(!song||!artist)return false;
 return parts.slice(0,-1).some((_,i)=>{
  const left=normalized(parts.slice(0,i+1).join(' - ')),right=normalized(parts.slice(i+1).join(' - '));
  return left===artist&&right===song||left===song&&right===artist;
 });
}
export function expectedAudioTagMismatch(tags:{title?:string;artist?:string;artists?:readonly string[];album?:string},target:{title:string;artist:string|null;recordingTitle?:string;album?:string|null;durationSeconds?:number|null},durationSeconds?:number):'title'|'artist'|null {
 const expected={...target,durationSeconds:target.durationSeconds??undefined};
 if((expected.recordingTitle===undefined||recordingTitleEvidenceMatches(expected.recordingTitle,expected.title,expected.album,expected.durationSeconds))&&tags.title&&tags.artist&&expected.artist&&expected.durationSeconds!==undefined&&!expectedAudioDurationMismatch(expected,durationSeconds)&&collaboratorRecordingMatch(tags.title,tags.artist,expected.title,expected.artist,expected.album,expected.durationSeconds)){
  const sameRecordingWithCredits=collaboratorRecordingMatch(tags.title,tags.artist,expected.title,expected.artist,null,expected.durationSeconds);
  if(sameRecordingWithCredits||Math.abs(durationSeconds!-expected.durationSeconds)<=botDurationToleranceSeconds(expected.durationSeconds,true))return null;
 }
 if(tags.title&&isPureRemasterAlias(tags.title,expected.title)&&
  (expected.recordingTitle===undefined||normalized(expected.recordingTitle)===normalized(expected.title)||isPureRemasterAlias(expected.recordingTitle,expected.title))&&
  recordingTitlesEquivalent(tags.title,expected.title,{actualAlbum:tags.album,expectedAlbum:expected.album,actualDurationSeconds:durationSeconds,expectedDurationSeconds:expected.durationSeconds})){
  const declared=[...(tags.artists??[]),...(tags.artist?[tags.artist]:[])].filter(value=>value.trim());
  return expected.artist&&declared.length&&declared.every(value=>normalized(value)===normalized(expected.artist!))?null:'artist';
 }
 const contextual=expected.recordingTitle!==undefined&&expected.album!=null&&expected.durationSeconds!==undefined;
 if(!contextual&&(expected.recordingTitle!==undefined||expected.album!=null))return 'title';
 if(verifiedCompoundAudioTitle(tags.title,expected,durationSeconds))return null;
 const recordingAlias=contextual&&normalized(expected.recordingTitle!)!==normalized(expected.title);
 const tagAlias=!!tags.title&&normalized(tags.title)!==normalized(expected.title);
 if(recordingAlias||tagAlias){
  if(!contextual||!expected.recordingTitle||!expected.album?.trim()||!tags.title||!tags.album?.trim()||fullText(tags.album)!==fullText(expected.album)||typeof durationSeconds!=='number'||!Number.isFinite(durationSeconds)||durationSeconds<=0||durationSeconds>86400||typeof expected.durationSeconds!=='number'||!Number.isFinite(expected.durationSeconds)||expected.durationSeconds<=0||expected.durationSeconds>86400||Math.abs(durationSeconds-expected.durationSeconds)>botDurationToleranceSeconds(expected.durationSeconds,true)||!recordingTitleEvidenceMatches(expected.recordingTitle,expected.title,expected.album,expected.durationSeconds)||!recordingTitlesEquivalent(tags.title,expected.title,{actualAlbum:tags.album,expectedAlbum:expected.album,actualDurationSeconds:durationSeconds,expectedDurationSeconds:expected.durationSeconds}))return 'title';
  const declared=[...(tags.artists??[]),...(tags.artist?[tags.artist]:[])].filter(value=>value.trim());
  if(!expected.artist||!declared.length||declared.some(value=>fullText(value)!==fullText(expected.artist!)))return 'artist';
  return null;
 }
 if(tags.title&&normalized(tags.title)!==normalized(expected.title))return 'title';
 if(!expected.artist||!tags.artist&&!tags.artists?.length)return null;
 const artist=normalized(expected.artist),values=[...(tags.artists??[]),...(tags.artist?[tags.artist]:[])];
 const delimiters=['\u0000',';','/',','].filter(d=>!expected.artist!.includes(d));
 const members=(value:string)=>delimiters.reduce<string[]>((parts,d)=>parts.flatMap(p=>p.split(d)),[value]);
 return values.some(value=>normalized(value)===artist||members(value).some(name=>normalized(name)===artist))?null:'artist';
}
