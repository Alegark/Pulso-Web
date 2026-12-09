import {isCompilationAlbumName,shortRelease} from './player-artwork-provider';

/** Minimal row shape; MusicCatalogChoice satisfies it. */
export interface RankableChoice {
 readonly kind:'track'|'album'|'artist';
 readonly title:string;
 readonly displayTitle?:string;
 readonly artist:string|null;
 readonly album:string|null;
 readonly source:'local'|'lrclib'|'itunes'|'musicbrainz';
}
const norm=(value:string|null|undefined)=>(value??'').normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase('es')
 .replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const VERSION_WORDS:readonly string[]=['cover','karaoke','tribute','piano','instrumental','lullaby','in the style of'];
const hasPhrase=(text:string,phrase:string)=>(' '+text+' ').includes(' '+phrase+' ');
// "A, B", "A & B", "A feat. B" and "A x B" credit each member separately.
const members=(credit:string|null)=>(credit??'').split(/\s*(?:,|&|\+|;|\bfeat\.?|\bft\.?|\bfeaturing|\band\b|\bx\b|\by\b|\bwith\b)\s*/iu).map(norm).filter(Boolean);
const isCredit=(credit:string|null,name:string)=>!!name&&(norm(credit)===name||members(credit).includes(name));

/**
 * Fixed presentation tiers for the Buscar list. Pure and stable: it never adds,
 * drops or rewrites a row, and keeps the incoming order inside a tier.
 *  0 exact artist · 1 its albums (complete first) · 2 songs titled like the query, then its songs · 3 the rest
 *  4 versions (cover, karaoke, tribute, piano, instrumental, lullaby, in the style of)
 *  5 LRCLIB without catalogue backing · 6 LRCLIB whose title repeats the artist
 */
export function rankMusicChoices<T extends RankableChoice>(query:string,rows:readonly T[]):readonly T[]{
 const q=norm(query);if(!q||rows.length<2)return rows;
 const queryWords=new Set(q.split(' '));
 const backed=new Set(rows.filter(row=>row.kind==='track'&&row.source!=='lrclib').map(row=>norm(row.displayTitle??row.title)+'|'+norm(row.artist)));
 // Without a known exact artist ("dua" for Dua Lipa), containing the query is not suspicious.
 const exactArtist=rows.some(row=>row.kind==='artist'?norm(row.title)===q:isCredit(row.artist,q));
 const isVersion=(row:T)=>{
  // The exact artist's own songs are never "versions", even with a version word in the title.
  if(row.kind!=='artist'&&isCredit(row.artist,q))return false;
  const fields=[row.title,row.album,row.artist].map(norm);
  const wordHit=VERSION_WORDS.some(word=>!hasPhrase(q,word)&&!word.split(' ').every(part=>queryWords.has(part))&&fields.some(field=>hasPhrase(field,word)));
  // A homonym that merely contains the query ("Camilo Sesto") is "the rest", not a version.
  return wordHit;
 };
 const tier=(row:T)=>{
  const title=norm(row.title);
  if(row.source==='lrclib'&&row.kind==='track'){
   if(isVersion(row))return 4;
   const repeated=!!row.artist&&title===norm(row.artist);
   if(repeated)return 6;
   return backed.has(norm(row.displayTitle??row.title)+'|'+norm(row.artist))?3:5;
  }
  if(row.kind==='artist')return title===q?0:isVersion(row)?4:3;
  if(isVersion(row))return 4;
  if(isCredit(row.artist,q))return row.kind==='album'?1:2;
  // With a known artist, a song titled exactly like the query ("Sorry", "Hello") outranks that artist's other songs.
  if(exactArtist&&row.kind==='track'&&norm(row.displayTitle??row.title)===q)return 2;
  return 3;
 };
 const kindOrder={artist:0,album:1,track:2} as const;
 const key=(row:T,index:number)=>{
  const level=tier(row);
  const short=level===1&&(shortRelease(row.title)||isCompilationAlbumName(row.title)||(/\b(?:single|ep)\s*$/iu.test(row.title.trim())))?1:0;
  const titleEquals=(level>=3||level===2)&&norm(row.displayTitle??row.title)===q?0:1;
  return [level,short,titleEquals,level>=3?kindOrder[row.kind]:0,index] as const;
 };
 return rows.map((row,index)=>({row,k:key(row,index)})).sort((a,b)=>{
  for(let i=0;i<a.k.length;i++)if(a.k[i]!==b.k[i])return a.k[i]-b.k[i];
  return 0;
 }).map(item=>item.row);
}
