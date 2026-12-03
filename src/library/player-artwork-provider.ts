import {MB_UUID,musicBrainzArtwork} from './catalog-id';
import {catalogFetch} from './catalog-fetch';
import {MAX_ARTWORK_BYTES, validateArtwork} from '../imports/artwork';
import type {ValidatedArtwork} from '../cache/thumbnail';

export interface PlayerArtworkQuery { title:string; artist:string; album:string|null; durationSeconds:number|null; editionId?:number; trackId?:number; musicbrainzReleaseId?:string }
export interface PlayerArtworkMatch { album:string; url:string }
export type ProviderOutcome={state:'hit';album:string;image:ValidatedArtwork;collectionLookupDegraded?:true}|{state:'miss';definitive?:true}|{state:'transient';retryAfterMs?:number};
const clean = (s:string) => s.normalize('NFC').trim().replace(/\s+/gu,' ').toLocaleLowerCase('en-US');
const youtubeTitle=(s:string)=>{for(let i=0;i<20;i++){const next=s.replace(/\s*[\[(]\s*(?:official (?:music )?video|official audio|official lyric video|lyric video|lyrics|visualizer|audio|hd|4k)\s*[\])]\s*$/iu,'').trim();if(next===s)return next;s=next;}return s;};
const youtubeArtist=(s:string)=>s.replace(/\s+-\s*topic\s*$/iu,'').trim();
const remaster=/(?:\s*[\[(]\s*(?:(?:\d{4}\s+)?(?:[\p{L}\d]+\s+){0,3}remaster(?:ed)?(?:\s+\d{4})?)\s*[\])]\s*|\s+-\s+(?:(?:\d{4}\s+)?(?:[\p{L}\d]+\s+){0,3}remaster(?:ed)?(?:\s+\d{4})?)\s*)$/iu;
const collaboration=/\s*[\[(]\s*(?:feat\.?|ft\.?|with)\s+[^\])]+[\])]\s*$/iu;
const musicalVersion=/\b(?:live|remix|acoustic|demo|instrumental|alternate|backing|unplugged|cover|radio|single|edit|version|mix|take|rehearsal|karaoke)\b/iu;
function studioTitle(value:string){
 let result=youtubeTitle(value);
 while(true){const match=result.match(remaster);if(!match||musicalVersion.test(match[0]))return clean(result);result=result.slice(0,match.index).trim();}
}
export function isCompilationAlbumName(album:string):boolean{
 return /\b(?:greatest hits|(?:the )?(?:very )?best of|the hits|hits\/the b-sides|the classics|the essentials?|essentials|anthology|(?:ultimate |platinum |gold |singles |complete )?collection|the highlights|number ones|masterpieces|19\d\d to 19\d\d|\d{4}\s*[-–]\s*\d{4})\b|(?:^|\s)#1s?\b/iu.test(album);
}
export const isCompilationAlbum=isCompilationAlbumName;
const validText = (s:unknown):s is string => typeof s==='string' && s.trim().length>0 && s.length<=300;
const hosts = new Set(['is1-ssl.mzstatic.com','is2-ssl.mzstatic.com','is3-ssl.mzstatic.com','is4-ssl.mzstatic.com','is5-ssl.mzstatic.com']);
export function artworkUrl(value:unknown):string|null {
 if(typeof value!=='string'||value.length>2048)return null;
 try { const u=new URL(value); if(u.protocol!=='https:'||!hosts.has(u.hostname)||u.port||u.username||u.password||u.hash)return null; return u.href; } catch{return null;}
}
/** Apple CDN size variants; never enlarge an arbitrary URL or change its host/path identity. */
export function artworkImageUrl(value:unknown,size:300|600=600):string|null {
 const safe=artworkUrl(value);if(!safe)return null;
 const url=new URL(safe);
 url.pathname=url.pathname.replace(/\/[1-9][0-9]{0,3}x[1-9][0-9]{0,3}(?:bb|cc)?\.(jpg|jpeg|png|webp)$/i,`/${size}x${size}bb.$1`);
 return url.href;
}
export async function fetchArtworkVariant(url:string,fetcher:(url:string)=>Promise<Response>):Promise<Response>{
 const thumbnail=artworkImageUrl(url,300)??url;
 const response=await fetcher(thumbnail);
 const fallback=artworkImageUrl(url);
 if(response.status!==404||!fallback||fallback===thumbnail)return response;
 await response.body?.cancel().catch(()=>{});
 return fetcher(fallback);
}
function validIdentity(q:PlayerArtworkQuery):boolean {
 if(q.musicbrainzReleaseId!==undefined)return MB_UUID.test(q.musicbrainzReleaseId)&&q.editionId===undefined&&q.trackId===undefined&&q.album!==null;
 return q.editionId===undefined&&q.trackId===undefined||Number.isSafeInteger(q.editionId)&&q.editionId!>0&&Number.isSafeInteger(q.trackId)&&q.trackId!>0;
}
function validDuration(q:PlayerArtworkQuery):boolean {
 return q.durationSeconds===null
  ? q.editionId===undefined&&q.trackId===undefined&&q.musicbrainzReleaseId===undefined
  : Number.isFinite(q.durationSeconds)&&q.durationSeconds>0&&q.durationSeconds<=86400;
}

export function selectPlayerArtwork(data:unknown,q:PlayerArtworkQuery,limit=50,collections?:ReadonlyMap<number,CollectionArtworkMeta>):PlayerArtworkMatch|null {
 const selected=findPlayerArtwork(data,q,limit,collections);return selected===invalid?null:selected??null;
}

const invalid=Symbol('invalid');
type ArtworkCandidate={id:number;album:string;url:string;released:number;duration:number;compilationName:boolean;compilationCopyright:boolean;variousArtists:boolean;featured:boolean;index:number};
export const shortRelease=(album:string)=>/\s-\s(?:single|ep)\s*$/iu.test(album);
export const special=(album:string)=>/[\[(](?:super deluxe|deluxe|expanded|anniversary)\b/iu.test(album);
export const dateOrder=(a:number,b:number)=>a===b?0:a-b;
function artistCreditMatches(resultArtist:string,queryArtist:string,exactEdition:boolean):boolean {
 return resultArtist===queryArtist||!exactEdition&&!/\s(?:&|and)\s/u.test(queryArtist)&&
  (resultArtist.startsWith(queryArtist+" & ")||resultArtist.startsWith(queryArtist+" and "));
}
function artworkCandidates(data:unknown,q:PlayerArtworkQuery,limit:number):ArtworkCandidate[]|null|typeof invalid {
 if(q.musicbrainzReleaseId!==undefined||!validIdentity(q)||!validText(q.title)||!validText(q.artist)||!validDuration(q)||q.album!==null&&!validText(q.album))return invalid;
 if(!data||typeof data!=='object'||Array.isArray(data))return invalid;
 const d=data as Record<string,unknown>;
 if(!Array.isArray(d.results)||d.results.length>limit||d.resultCount!==d.results.length)return invalid;
 const matches:ArtworkCandidate[]=[];
 for(const [index,item] of d.results.entries()){
  if(!item||typeof item!=='object'||Array.isArray(item))return invalid;
  const r=item as Record<string,unknown>;
  if(r.wrapperType!=='track'||r.kind!=='song'||!validText(r.trackName)||!validText(r.artistName))continue;
  if(q.editionId!==undefined&&(r.collectionId!==q.editionId||r.trackId!==q.trackId))continue;
  const artist=(v:string)=>clean(q.editionId===undefined?youtubeArtist(v):v);
  const queryArtist=artist(q.artist),resultArtist=artist(r.artistName);
  const collectionCredit=typeof r.collectionArtistName==="string"?artist(r.collectionArtistName):"";
  const creditMatches=artistCreditMatches(resultArtist,queryArtist,q.editionId!==undefined)||
   q.editionId===undefined&&q.album!==null&&validText(r.collectionArtistName)&&collectionCredit===queryArtist;
  const queryTitle=q.editionId===undefined?studioTitle(q.title):clean(q.title);
  let resultTitle=q.editionId===undefined?studioTitle(r.trackName):clean(r.trackName);
  if(q.editionId===undefined&&!collaboration.test(queryTitle))resultTitle=studioTitle(resultTitle.replace(collaboration,''));
  if(resultTitle!==queryTitle||!creditMatches)continue;
  if(q.durationSeconds!==null&&(typeof r.trackTimeMillis!=='number'||!Number.isFinite(r.trackTimeMillis)||Math.abs(r.trackTimeMillis/1000-q.durationSeconds)>5))continue;
  if(!validText(r.collectionName)||q.album!==null&&clean(r.collectionName)!==clean(q.album))continue;
  const url=artworkImageUrl(r.artworkUrl100);
  if(!Number.isSafeInteger(r.collectionId)||(r.collectionId as number)<=0||!url)return invalid;
  const date=typeof r.releaseDate==='string'?Date.parse(r.releaseDate):NaN;
  matches.push({id:r.collectionId as number,album:r.collectionName,url,released:Number.isFinite(date)?date:Infinity,
   duration:typeof r.trackTimeMillis==='number'?r.trackTimeMillis:NaN,
   compilationName:isCompilationAlbum(r.collectionName),compilationCopyright:false,variousArtists:!!collectionCredit&&!artistCreditMatches(collectionCredit,queryArtist,q.editionId!==undefined),featured:collaboration.test(studioTitle(r.trackName)),index});
 }
 if(q.album!==null||q.editionId!==undefined||!matches.length)return matches;
 const plain=matches.filter(m=>!m.featured);
 const candidates=plain.length?plain:matches;
 if(!matches.some(match=>match.id!==matches[0].id))return candidates;
 const artistOwned=candidates.filter(m=>!m.variousArtists);
 if(!artistOwned.length)return null;
 const studio=artistOwned.filter(m=>!m.compilationName);
 return studio.length?studio:artistOwned;
}

export function competingArtworkCollectionIds(data:unknown,q:PlayerArtworkQuery,limit=50):number[]{
 if(q.album!==null||q.editionId!==undefined)return [];
 const candidates=artworkCandidates(data,q,limit);
 if(!Array.isArray(candidates))return [];
 const ids=[...new Set(candidates.map(candidate=>candidate.id))];
 return ids.length>=2?ids.slice(0,20):[];
}

// Undefined denotes a complete search with no matching candidate.
function findPlayerArtwork(data:unknown,q:PlayerArtworkQuery,limit:number,collections?:ReadonlyMap<number,CollectionArtworkMeta>):PlayerArtworkMatch|null|undefined|typeof invalid {
 const eligible=artworkCandidates(data,q,limit);
 if(!Array.isArray(eligible))return eligible;
 if(!eligible.length)return undefined;
 const chooseEdition=q.album===null&&q.editionId===undefined;
 let candidates=eligible;
 if(chooseEdition){
  for(const candidate of candidates){
   const meta=collections?.get(candidate.id);
   if(!meta)continue;
   if(Number.isFinite(meta.released))candidate.released=meta.released;
   candidate.compilationCopyright=meta.compilationCopyright;
  }
  const base=(album:string)=>clean(album.replace(/\s*[\[(](?:(?:\d{4}\s+)?remaster(?:ed)?(?:\s+\d{4})?|super deluxe.*|deluxe.*|expanded.*|anniversary.*)[\])]\s*$/iu,""));
  const representatives=new Map<string,typeof candidates[number]>();
  for(const candidate of candidates){
   const key=base(candidate.album),previous=representatives.get(key);
   if(!previous||(Number(special(candidate.album))-Number(special(previous.album))||
    dateOrder(candidate.released,previous.released)||
    Number(candidate.compilationCopyright)-Number(previous.compilationCopyright)||
    candidate.index-previous.index)<0)representatives.set(key,candidate);
  }
  candidates=[...representatives.values()];
  const hasNamedAlbum=candidates.some(m=>!shortRelease(m.album)&&base(m.album)!==clean(youtubeArtist(q.artist)));
  candidates.sort((a,b)=>Number(shortRelease(a.album))-Number(shortRelease(b.album))||
   (hasNamedAlbum?Number(base(a.album)===clean(youtubeArtist(q.artist)))-Number(base(b.album)===clean(youtubeArtist(q.artist))):0)||
   dateOrder(a.released,b.released)||Number(a.compilationCopyright)-Number(b.compilationCopyright)||a.index-b.index);
 }
 const first=candidates[0];
 if(q.durationSeconds===null&&eligible.some(match=>match.id!==first.id)&&
  eligible.some(match=>!Number.isFinite(match.duration)||Math.abs(match.duration-first.duration)>5000))return null;
 if(eligible.some(m=>(!chooseEdition||m.id===first.id)&&(clean(m.album)!==clean(first.album)||m.url!==first.url)))return null;
 return {album:first.album,url:first.url};
}
let nextRequest=0;
let tail:Promise<void>=Promise.resolve();
async function bytes(response:Response,limit:number,signal:AbortSignal):Promise<Uint8Array> {
 if(!response.ok||!response.body||Number(response.headers.get('content-length'))>limit)throw Error('response');
 const reader=response.body.getReader(),chunks:Uint8Array[]=[]; let size=0,done=false;
 const cancel=()=>{void reader.cancel().catch(()=>{});}; signal.addEventListener('abort',cancel,{once:true});
 try { while(true){if(signal.aborted)throw Error('aborted'); const part=await reader.read(); if(signal.aborted)throw Error('aborted'); if(part.done){done=true;break;} size+=part.value.length; if(size>limit||chunks.length>=8192)throw Error('size'); chunks.push(part.value);}
 const out=new Uint8Array(size);let offset=0;for(const chunk of chunks){out.set(chunk,offset);offset+=chunk.length;}return out;
 } finally {signal.removeEventListener('abort',cancel);if(!done)cancel();reader.releaseLock();}
}
export type CollectionArtworkMeta={released:number;compilationCopyright:boolean};
export function parseCollectionLookup(data:unknown):Map<number,CollectionArtworkMeta>{
 const collections=new Map<number,CollectionArtworkMeta>();
 if(!data||typeof data!=="object"||Array.isArray(data))return collections;
 const {results,resultCount}=data as Record<string,unknown>;
 if(!Array.isArray(results)||results.length>20||resultCount!==results.length)return collections;
 for(const row of results){
  if(!row||typeof row!=="object"||Array.isArray(row))return new Map();
  const {wrapperType,collectionId,releaseDate,copyright}=row as Record<string,unknown>;
  if(wrapperType!=="collection"||typeof collectionId!=="number"||!Number.isSafeInteger(collectionId)||collectionId<=0)continue;
  const date=typeof releaseDate==="string"?Date.parse(releaseDate):NaN;
  collections.set(collectionId,{released:Number.isFinite(date)?date:Infinity,
   compilationCopyright:typeof copyright==="string"&&/\b(?:this\s+compilation|esta\s+compilaci[oó]n|compilaci[oó]n|compilation)\b/iu.test(copyright)});
 }
 return collections;
}

const collectionCache=new Map<number,{meta:CollectionArtworkMeta;expires:number}>();
let collectionCacheGeneration=0;
export function clearCollectionLookupCache():void{
 collectionCache.clear();collectionCacheGeneration++;
}
export async function lookupArtworkCollections(ids:readonly number[],fetchResponse:(url:string)=>Promise<Response>,signal:AbortSignal,canFetch:()=>boolean,onRateLimit:()=>void):Promise<{collections:Map<number,CollectionArtworkMeta>;degraded:boolean}>{
 const collections=new Map<number,CollectionArtworkMeta>();
 const collectionIds=[...new Set(ids.filter(id=>Number.isSafeInteger(id)&&id>0))].slice(0,20);
 if(collectionIds.length<2)return {collections,degraded:false};
 const now=Date.now();
 const missing=collectionIds.filter(id=>{
  const hit=collectionCache.get(id);
  if(hit&&hit.expires>now){collections.set(id,hit.meta);return false;}
  collectionCache.delete(id);return true;
 });
 if(!missing.length)return {collections,degraded:false};
 if(!canFetch())return {collections,degraded:true};
 const generation=collectionCacheGeneration;
 try{
  const response=await fetchResponse(`https://itunes.apple.com/lookup?id=${missing.join(",")}&country=US`);
  if(response.status===429||response.status===503)onRateLimit();
  if(!response.ok){void response.body?.cancel().catch(()=>{});return {collections,degraded:true};}
  const data:unknown=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(await bytes(response,1048576,signal)));
  if(signal.aborted)return {collections,degraded:true};
  const parsed=parseCollectionLookup(data),expires=Date.now()+30*60*1000;
  for(const id of missing){
   const meta=parsed.get(id);
   if(!meta)continue;
   collections.set(id,meta);
   if(generation!==collectionCacheGeneration)continue;
   collectionCache.delete(id);
   collectionCache.set(id,{meta,expires});
   if(collectionCache.size>500)collectionCache.delete(collectionCache.keys().next().value!);
  }
 }catch{return {collections,degraded:true};}
 return {collections,degraded:collections.size!==collectionIds.length};
}

const batchCollections=new WeakMap<object,ReadonlyMap<number,CollectionArtworkMeta>>();
export function annotateArtworkCollections(data:object,collections:ReadonlyMap<number,CollectionArtworkMeta>):void{
 if(collections.size)batchCollections.set(data,collections);
}
export function artworkCollections(data:unknown):ReadonlyMap<number,CollectionArtworkMeta>|undefined{
 return data&&typeof data==="object"?batchCollections.get(data):undefined;
}
export class PlayerArtworkProvider {
 constructor(private fetcher:typeof fetch=fetch){}
 async loadDetailed(q:PlayerArtworkQuery,request:{signal:AbortSignal;current:()=>boolean;onLookup?:()=>void}):Promise<ProviderOutcome>{
  if(!validIdentity(q)||!validText(q.title)||!validText(q.artist)||!validDuration(q)||q.album!==null&&!validText(q.album))return {state:'miss'};
  const active=()=>{try{return !request.signal.aborted&&request.current();}catch{return false;}};
  if(!active())return {state:'transient'};
  const online=()=>globalThis.navigator?.onLine!==false;
  if(!online())return {state:'transient'};
  const fetchOnline:typeof fetch=(...args)=>online()?this.fetcher(...args):Promise.reject(new Error('offline'));
  const controller=new AbortController(); const abort=()=>controller.abort();request.signal.addEventListener('abort',abort,{once:true});
  const timer=setTimeout(abort,15000); if(request.signal.aborted)abort();
  const live=()=>active()&&!controller.signal.aborted;
  const previous=tail;
  const task:Promise<ProviderOutcome>=(async():Promise<ProviderOutcome>=>{
   await previous;if(!live()||!online())return {state:'transient'} as ProviderOutcome;
   const options:RequestInit={signal:controller.signal,credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',cache:'no-store'};
   let match:PlayerArtworkMatch|null=null;
   let collectionLookupDegraded=false;
   if(q.musicbrainzReleaseId){const url=musicBrainzArtwork(`musicbrainz:${q.musicbrainzReleaseId}`);if(!url||!q.album)return {state:'miss'} as ProviderOutcome;match={album:q.album,url};}
   else{
   while(live()&&online()){
    const delay=nextRequest-Date.now();
    if(delay<=0)break;
    await new Promise<void>(resolve=>{const finish=()=>{clearTimeout(t);controller.signal.removeEventListener('abort',finish);resolve();};const t=setTimeout(finish,Math.min(delay,15_000));controller.signal.addEventListener('abort',finish,{once:true});if(controller.signal.aborted)finish();});
   }
   if(!live()||!online())return {state:'transient'} as ProviderOutcome;
   nextRequest=Date.now()+3100;
   const exact=q.editionId!==undefined;
   const query=new URLSearchParams(exact?{id:String(q.editionId),country:'US',entity:'song',limit:'200'}:{term:`${youtubeTitle(q.title)} ${youtubeArtist(q.artist)}`,country:'US',media:'music',entity:'song',limit:'50'});
   const fetchMetadata:typeof fetch=exact&&request.onLookup?(...args)=>{
    if(online()&&!controller.signal.aborted)request.onLookup?.();
    return fetchOnline(...args);
   }:fetchOnline;
   const response=await catalogFetch(`https://itunes.apple.com/${exact?'lookup':'search'}?${query}`,options,fetchMetadata);
   if(response.status===400||response.status===404){void response.body?.cancel().catch(()=>{});return {state:'miss'} as ProviderOutcome;}
   if(response.status===429||response.status===503){nextRequest=Math.max(nextRequest,Date.now()+60000);void response.body?.cancel().catch(()=>{});return {state:'transient',retryAfterMs:60000} as ProviderOutcome;}
   if(!response.ok){void response.body?.cancel().catch(()=>{});return {state:'transient'} as ProviderOutcome;}
   let data:unknown;try{data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await bytes(response,1048576,controller.signal))) as unknown;}catch{return {state:'transient'} as ProviderOutcome;}
   if(!live())return {state:'transient'} as ProviderOutcome;
   const ids=competingArtworkCollectionIds(data,q);
   const {collections,degraded}=await lookupArtworkCollections(ids,url=>catalogFetch(url,options,fetchOnline),controller.signal,
    ()=>live()&&online(),()=>{nextRequest=Math.max(nextRequest,Date.now()+60000);});
   collectionLookupDegraded=degraded;
   if(!live())return {state:"transient"};
   const selected=findPlayerArtwork(data,q,exact?201:50,collections);
   if(selected===invalid)return {state:'miss'};
   if(!selected)return response.status===200?{state:'miss',definitive:true}:{state:'miss'};
   match=selected;

   }
   if(!match)return {state:'miss'} as ProviderOutcome;
   if(!live()||!online())return {state:'transient'} as ProviderOutcome;
   let image:Response;try{image=await fetchArtworkVariant(match.url,url=>catalogFetch(url,options,fetchOnline));}catch{return {state:'transient'} as ProviderOutcome;}
   if(image.status===404){void image.body?.cancel().catch(()=>{});return {state:'miss'} as ProviderOutcome;}
   if(image.status===429||image.status===503){void image.body?.cancel().catch(()=>{});return {state:'transient',retryAfterMs:60000} as ProviderOutcome;}
   if(!image.ok){void image.body?.cancel().catch(()=>{});return {state:'transient'} as ProviderOutcome;}
   const mime=image.headers.get('content-type')?.split(';')[0].trim().toLowerCase()??'';
   if(!['image/png','image/jpeg','image/webp'].includes(mime)){void image.body?.cancel().catch(()=>{});return {state:'miss'} as ProviderOutcome;}
   let raw:Uint8Array;try{raw=await bytes(image,MAX_ARTWORK_BYTES,controller.signal);}catch{return {state:'transient'} as ProviderOutcome;}
   if(!live())return {state:'transient'} as ProviderOutcome;
   try{
    const validated=await validateArtwork(new Blob([new Uint8Array(raw)],{type:mime}));
    if(!live())return {state:'transient'};
    if(collectionLookupDegraded)return {state:'hit',album:match.album,image:validated,collectionLookupDegraded:true};
    return {state:'hit',album:match.album,image:validated};
   }
   catch{return {state:'transient'} as ProviderOutcome;}
  })().catch(()=>({state:'transient'} as ProviderOutcome));
  const outcome=Promise.race([task,new Promise<ProviderOutcome>(resolve=>{const stopped=()=>resolve({state:'transient'});if(controller.signal.aborted)stopped();else controller.signal.addEventListener('abort',stopped,{once:true});})]);
  tail=Promise.all([previous,outcome]).then(()=>{});
  try {return await outcome;}
  finally{clearTimeout(timer);request.signal.removeEventListener('abort',abort);}
 }

 async load(q:PlayerArtworkQuery,request:{signal:AbortSignal;current:()=>boolean}):Promise<{album:string;image:ValidatedArtwork}|null>{
  const result=await this.loadDetailed(q,request);
  return result.state==='hit'?{album:result.album,image:result.image}:null;
 }
}
