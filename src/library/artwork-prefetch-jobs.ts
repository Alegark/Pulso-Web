import {catalogChoiceArtworkQuery,displayTrackAlbum} from './catalog-release';
import {catalogArtworkKey} from './catalog-artwork';
import type {Track} from './library';
import type {PlayerArtworkQuery} from './player-artwork-provider';

export interface PrefetchJob {key:string;aliasKeys:string[];trackIds:string[];query:PlayerArtworkQuery|null;catalogUrl?:string;fuzzy:boolean;tier:'visible'|'rest'}
export interface PrefetchCard {key:string;saved:boolean;label:string;artist:string|null;editionId?:string|number;artworkUrl?:string;trackIds:readonly string[];coverTrackIds?:readonly string[]}
export interface ArtworkPrefetchInputs {cards:readonly PrefetchCard[];cardKey:(c:PrefetchCard)=>string|undefined;rowKeys:ReadonlyMap<string,string>;catalogCovers:ReadonlyMap<string,string>;tracks:ReadonlyMap<string,Track>;looseTrackIds:readonly string[];visibleCardKeys:ReadonlySet<string>;visibleTrackIds:ReadonlySet<string>}
const isSpotifyTrack=(track:Track|undefined)=>track?.catalogChoice?.source==='spotify'||track?.catalogRelease?.source==='spotify';
export function artworkPrefetchInputSignature(i:ArtworkPrefetchInputs):string{
 const ids=[...new Set([...i.cards.flatMap(card=>[...card.trackIds,...(card.coverTrackIds??[])]),...i.looseTrackIds])];
 return JSON.stringify({
  cards:i.cards.map(card=>[i.cardKey(card)??null,card.saved,card.label,card.artist,card.editionId??null,card.artworkUrl??null,[...card.trackIds],[...(card.coverTrackIds??[])]]),
  looseTrackIds:[...i.looseTrackIds],visibleCardKeys:[...i.visibleCardKeys].sort(),visibleTrackIds:[...i.visibleTrackIds].sort(),
  rows:ids.map(id=>{
   const track=i.tracks.get(id);
   return [id,i.rowKeys.get(id)??null,i.catalogCovers.get(id)??null,track?[track.title,track.artist,track.album,track.duration,track.manualOverrides,track.catalogChoice,track.catalogRelease]:null];
  }),
 });
}
export function buildArtworkPrefetchJobs(i:ArtworkPrefetchInputs):PrefetchJob[]{
 const cardKeys=new Set(i.cards.flatMap(card=>{const key=i.cardKey(card);return key?[key]:[];}));
 const claimed=new Set(i.cards.flatMap(card=>[...card.trackIds,...(card.coverTrackIds??[])]));
 const cards:PrefetchJob[]=[];
 for(const card of i.cards){
  const key=i.cardKey(card);if(!key||cards.some(job=>job.key===key))continue;
  const cardTrackIds=card.saved?[...(card.coverTrackIds??[])]:[...card.trackIds];
  const exact=card.trackIds.flatMap(id=>{
   const track=i.tracks.get(id);
   return track&&!isSpotifyTrack(track)?(catalogChoiceArtworkQuery(track)??[]):[];
  })[0]??null;
  let query=exact,fuzzy=false;
  if(!query&&!card.saved){
   for(const id of card.trackIds){
    const track=i.tracks.get(id);
    const artist=card.artist??track?.artist;
    if(track&&!isSpotifyTrack(track)&&artist?.trim()&&track.duration>0){
     query={title:track.title,artist,album:card.label,durationSeconds:track.duration};fuzzy=true;break;
    }
   }
  }
  const rawCatalog=card.saved?card.artworkUrl:card.trackIds.filter(id=>!isSpotifyTrack(i.tracks.get(id))).map(id=>i.catalogCovers.get(id)).find(Boolean);
  const catalogUrl=rawCatalog?catalogArtworkKey(rawCatalog)??undefined:undefined;
  const aliasKeys=[...new Set(cardTrackIds.flatMap(id=>{
   if(isSpotifyTrack(i.tracks.get(id)))return [];
   const row=i.rowKeys.get(id);
   return row&&row!==key&&!row.startsWith('[')&&!cardKeys.has(row)?[row]:[];
  }))];
  const tier=i.visibleCardKeys.has(key)||cardTrackIds.some(id=>i.visibleTrackIds.has(id))?'visible':'rest';
  cards.push({key,aliasKeys,trackIds:cardTrackIds,query,catalogUrl,fuzzy,tier});
 }

 const loose=new Map<string,PrefetchJob>();
 for(const id of [...new Set(i.looseTrackIds)]){
  if(claimed.has(id))continue;
  const track=i.tracks.get(id),key=i.rowKeys.get(id);
  if(!track||!key||key.startsWith('[')||cardKeys.has(key)||isSpotifyTrack(track))continue;
  let job=loose.get(key);
  const exact=catalogChoiceArtworkQuery(track);
  const album=displayTrackAlbum(track);
  const artist=track.artist?.trim();
  const fuzzyQuery=!exact&&album&&artist&&track.duration>0?{title:track.title,artist,album,durationSeconds:track.duration}:null;
  if(!job){
   const raw=i.catalogCovers.get(id),catalogUrl=raw?catalogArtworkKey(raw)??undefined:undefined;
   job={key,aliasKeys:[],trackIds:[],query:exact??fuzzyQuery,fuzzy:!exact&&!!fuzzyQuery,tier:'rest',...(catalogUrl?{catalogUrl}:{})};
   loose.set(key,job);
  }else if(!job.query&&exact){job.query=exact;job.fuzzy=false;}
  job.trackIds.push(id);
  if(job.tier==='rest'&&i.visibleTrackIds.has(id))job.tier='visible';
 }
 const looseJobs=[...loose.values()];
 const visibleCards=cards.filter(job=>job.tier==='visible'),restCards=cards.filter(job=>job.tier==='rest');
 const visibleLoose=looseJobs.filter(job=>job.tier==='visible'),restLoose=looseJobs.filter(job=>job.tier==='rest');
 const prioritized=[...visibleCards,...visibleLoose,...restCards,...restLoose];
 const seen=new Set<string>();
 return prioritized.filter(job=>{if(seen.has(job.key))return false;seen.add(job.key);return true;});
}
