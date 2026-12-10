import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildArtworkPrefetchJobs} from '../../src/library/artwork-prefetch-jobs';
import type {PrefetchCard} from '../../src/library/artwork-prefetch-jobs';
import {libraryAlbumCards} from '../../src/library/saved-albums';
import {groupStorageDownloads} from '../../src/library/storage-groups';
import {sharedArtworkKey} from "../../src/library/artwork-identity";
import {albumArtworkKey} from '../../src/library/player-artwork-cache';
import type {LocalAsset,Playlist,Track} from '../../src/library/library';

const uuid=(n:number)=>`${String(n).padStart(8,'0')}-1111-4111-8111-111111111111`;
const spotifyId=(n:number)=>String(n).padStart(22,'0');
function makeTrack(n:number,kind:'library'|'itunes'|'musicbrainz'|'spotify'|'plain',edition=n):Track{
 const id=uuid(n),artist='Artista '+(kind==='library'?edition:'Pista '+n),album=kind==='plain'?'Etiqueta '+n:kind==='spotify'?null:'Edición '+edition;
 const assetId=uuid(1000+n);
 const catalogChoice=kind==='library'||kind==='itunes'?{id:`itunes:${edition}:1:1:${2000+n}`,source:'itunes' as const,title:'Tema '+n,artist,album,duration:215,kind:'track' as const}:
  kind==='musicbrainz'?{id:`musicbrainz:${uuid(3000+n)}:1:1:${uuid(4000+n)}`,source:'musicbrainz' as const,title:'Tema '+n,artist,album,duration:215,kind:'track' as const}:
  kind==='spotify'?{id:`spotify:${spotifyId(n)}`,source:'spotify' as const,title:'Tema '+n,artist,album:null,duration:215,kind:'track' as const}:undefined;
 const catalogRelease=kind==='spotify'?{source:'spotify' as const,releaseId:spotifyId(n),trackId:spotifyId(n+100),position:1,title:'Edición Spotify '+n,artist}:undefined;
 return {id,accountId:'11111111-1111-4111-8111-111111111111',assetId,title:'Tema '+n,artist,album,duration:215,favorite:n===101,revision:1,createdAt:new Date(0).toISOString(),manualOverrides:{},...(catalogChoice?{catalogChoice}:{}),...(catalogRelease?{catalogRelease}:{})};
}
function freeze<T>(value:T):T{
 if(value&&typeof value==='object'&&!Object.isFrozen(value)){
  if(value instanceof Map){for(const [key,row] of value){freeze(key);freeze(row);}Object.defineProperties(value,{set:{value(){throw new TypeError('frozen map');}},delete:{value(){throw new TypeError('frozen map');}},clear:{value(){throw new TypeError('frozen map');}}});}
  else if(value instanceof Set){for(const row of value)freeze(row);Object.defineProperties(value,{add:{value(){throw new TypeError('frozen set');}},delete:{value(){throw new TypeError('frozen set');}},clear:{value(){throw new TypeError('frozen set');}}});}
  else for(const row of Object.values(value))freeze(row);
  Object.freeze(value);
 }
 return value;
}

test('V75-U5 · trabajos deterministas, claves permitidas y precedencia visible sin mutar agrupados',()=>{
 const library=Array.from({length:10},(_,i)=>makeTrack(i+1,'library',i<6?9001:9002));
 const playlistTracks=Array.from({length:20},(_,i)=>i<12?makeTrack(i+101,'itunes',9100+i):i<15?makeTrack(i+101,'musicbrainz',i):i<17?makeTrack(i+101,'spotify',i):makeTrack(i+101,'plain',i));
 const spotifyReleaseOnly={...makeTrack(999,'plain'),catalogRelease:{source:'spotify' as const,releaseId:spotifyId(999),trackId:spotifyId(1099),position:1,title:'Edición Spotify anterior',artist:'Artista 999'}};
 const tracks=[...library,...playlistTracks,spotifyReleaseOnly],trackIndex=new Map(tracks.map(row=>[row.id,row]));
 const assets:LocalAsset[]=tracks.map(row=>({id:row.assetId!,namespace:'local',storageKey:uuid(5000+Number(row.id.slice(0,8))),bytes:100,sha256:'a'.repeat(64),mime:'audio/wav',chunks:1,state:'complete',revision:1,chunkSize:65536,retention:'kept',backend:'idb'}));
 const playlist:Playlist={id:uuid(6000),name:'Mezcla',revision:1,entries:playlistTracks.map((row,i)=>({id:uuid(6100+i),trackId:row.id}))};
 const libraryIds=new Set(library.map(row=>row.id));
 const cards=libraryAlbumCards(library,[],undefined,tracks);
 assert.equal(cards.length,2);
 const cardKey=(card:PrefetchCard)=>albumArtworkKey({editionId:card.editionId,album:card.label,artist:card.artist});
 const rowKeys=new Map(tracks.map(row=>[row.id,`row:${row.id}`]));
 rowKeys.set(library[1].id,cardKey(cards[0])!);rowKeys.set(library[2].id,'[legacy-key]');
 const catalogCovers=new Map([[library[0].id,'https://is1-ssl.mzstatic.com/9001.png']]);
 const visible=cardKey(cards[1])!;
 const input=freeze({cards,cardKey,rowKeys,catalogCovers,tracks:trackIndex,looseTrackIds:[...playlistTracks.map(row=>row.id),spotifyReleaseOnly.id],visibleCardKeys:new Set([visible]),visibleTrackIds:new Set([playlistTracks[17].id])});
 const beforeLibrary=JSON.stringify(libraryAlbumCards(library,[],undefined,tracks));
 const beforeStorage=JSON.stringify(groupStorageDownloads(tracks,[playlist],assets,[],undefined,libraryIds));
 const jobs=buildArtworkPrefetchJobs(input);
 const afterLibrary=JSON.stringify(libraryAlbumCards(library,[],undefined,tracks));
 const afterStorage=JSON.stringify(groupStorageDownloads(tracks,[playlist],assets,[],undefined,libraryIds));
 assert.equal(afterLibrary,beforeLibrary,'I3: la precarga no altera las tarjetas ni las pistas agrupadas');
 assert.equal(afterStorage,beforeStorage,'I3: la precarga no altera los grupos de descargas');
 assert.equal(jobs[0].key,visible,'las tarjetas visibles van primero');
 const visibleFuzzy=jobs.find(job=>job.tier==='visible'&&job.fuzzy),restExact=jobs.find(job=>job.tier==='rest'&&!job.fuzzy);
 assert.ok(visibleFuzzy&&restExact&&jobs.indexOf(visibleFuzzy)<jobs.indexOf(restExact),'todas las tareas visibles preceden a las tareas restantes');
 assert.ok(jobs.every(job=>[...cards.map(cardKey),...rowKeys.values()].includes(job.key)),'solo claves ya existentes');
 assert.equal(jobs.filter(job=>cards.some(card=>cardKey(card)===job.key)).length,2,'una tarea por tarjeta');
 assert.equal(jobs.find(job=>job.key===cardKey(cards[0]))?.trackIds[0],library[0].id,'representante en orden determinista');
 const first=jobs.find(job=>job.key===cardKey(cards[0]))!;
 assert.equal(first.catalogUrl,catalogCovers.get(library[0].id));
 assert.deepEqual(first.aliasKeys,library.slice(0,6).map(row=>rowKeys.get(row.id)).filter((key):key is string=>!!key&&key!==cardKey(cards[0])));
 assert.ok(first.aliasKeys.includes('[legacy-key]'));
 assert.ok(jobs.some(job=>job.trackIds.some(id=>trackIndex.get(id)?.catalogChoice?.source==='spotify')),'Spotify sin portada se precarga');
 assert.ok(jobs.some(job=>job.trackIds.includes(spotifyReleaseOnly.id)),'Spotify antiguo se precarga');
 assert.ok(jobs.some(job=>job.trackIds.includes(playlistTracks[0].id)&&job.key===rowKeys.get(playlistTracks[0].id)),'pista solo de playlist usa su propia clave de fila');
 assert.equal(jobs.find(job=>job.key===rowKeys.get(playlistTracks[17].id))?.tier,'visible');
 assert.ok(jobs.some(job=>job.query?.musicbrainzReleaseId),'MusicBrainz mantiene su consulta exacta');
 const cardsForMembership=(members:ReadonlySet<string>)=>libraryAlbumCards(tracks.filter(row=>members.has(row.id)),[],undefined,tracks);
 const negative=cardsForMembership(new Set(playlistTracks.map(row=>row.id)));
 assert.equal(negative.length,20);assert.ok(negative.every(card=>card.count===1),'control negativo: pertenencia incorrecta crea 20 tarjetas individuales');
 const actual=cardsForMembership(libraryIds);
 assert.equal(actual.length,2);assert.ok(actual.every(card=>card.count>1),'con pertenencia correcta y la precarga se conservan solo los 2 álbumes reales');
});

test('T41 · YouTube y restauración sin álbum usan su identidad de pista',()=>{
 const youtube={...makeTrack(401,'plain'),album:null,assetId:null,duration:0};
 const restored={...makeTrack(402,'plain'),album:null,assetId:null};
 const spotify=makeTrack(403,'spotify');
 const anonymous={...restored,id:uuid(404),artist:null};
 const tracks=[youtube,restored,spotify,anonymous];
 const jobs=buildArtworkPrefetchJobs({
  cards:[],cardKey:()=>undefined,rowKeys:new Map(tracks.map(track=>[track.id,sharedArtworkKey(track)])),
  catalogCovers:new Map(),tracks:new Map(tracks.map(track=>[track.id,track])),
  looseTrackIds:tracks.map(track=>track.id),visibleCardKeys:new Set(),visibleTrackIds:new Set(),
 });
 assert.deepEqual(jobs.map(job=>job.key),[youtube,restored,spotify,anonymous].map(track=>sharedArtworkKey(track)));
 assert.ok(jobs.every(job=>job.key.startsWith('[')&&job.aliasKeys.length===0));
 for(const [index,track] of [youtube,restored].entries()){
  assert.equal(jobs[index].fuzzy,true);
  assert.deepEqual(jobs[index].query,{title:track.title,artist:track.artist,album:null,durationSeconds:track.duration||null});
 }
 assert.equal(jobs[3].query,null);
});

test('T42 precarga pista Spotify sin publicación sin alterar sus metadatos',()=>{
 const track={...makeTrack(4040,'spotify'),catalogRelease:undefined};const before=JSON.stringify(track);
 const [job]=buildArtworkPrefetchJobs({cards:[],cardKey:()=>undefined,rowKeys:new Map([[track.id,sharedArtworkKey(track)]]),catalogCovers:new Map(),tracks:new Map([[track.id,track]]),looseTrackIds:[track.id],visibleCardKeys:new Set(),visibleTrackIds:new Set()});
 assert.deepEqual(job.query,{title:track.title,artist:track.artist,album:null,durationSeconds:track.duration});assert.equal(JSON.stringify(track),before);
});

test('T56-C1-U1 · 72 pistas sueltas de Spotify llevan su ID de pista y no cambian ni álbumes ni descargas',()=>{
 const tracks:Track[]=Array.from({length:72},(_,i)=>{
  const base=makeTrack(7000+i,'spotify');
  return {...base,artist:i%3===0?`Artista ${i}, Invitado ${i}`:`Artista ${i}`,duration:i%4===0?0:215,
   catalogChoice:{...base.catalogChoice!,id:`spotify:${spotifyId(5000+i)}`,duration:i%4===0?0:215,artist:i%3===0?`Artista ${i}, Invitado ${i}`:`Artista ${i}`},catalogRelease:undefined} as Track;
 });
 const playlist:Playlist={id:uuid(6500),name:'Importada',revision:1,entries:tracks.map((row,i)=>({id:uuid(6600+i),trackId:row.id}))};
 const assets:LocalAsset[]=tracks.map(row=>({id:row.assetId!,namespace:'local',storageKey:uuid(5000+Number(row.id.slice(0,8))),bytes:100,sha256:'a'.repeat(64),mime:'audio/wav',chunks:1,state:'complete',revision:1,chunkSize:65536,retention:'kept',backend:'idb'}) as LocalAsset);
 const none=new Set<string>();
 const snapshot=()=>JSON.stringify([libraryAlbumCards([],[],undefined,tracks),groupStorageDownloads(tracks,[playlist],assets,[],undefined,none)]);
 const before=snapshot(),copy=JSON.stringify(tracks);
 const jobs=buildArtworkPrefetchJobs({cards:[],cardKey:()=>undefined,rowKeys:new Map(tracks.map(row=>[row.id,sharedArtworkKey(row)])),catalogCovers:new Map(),tracks:new Map(tracks.map(row=>[row.id,row])),looseTrackIds:tracks.map(row=>row.id),visibleCardKeys:new Set(),visibleTrackIds:new Set()});
 assert.equal(jobs.length,72);
 assert.deepEqual(jobs.map(job=>job.spotifyTrackId),tracks.map((_,i)=>spotifyId(5000+i)),'cada pista suelta conserva su ID de Spotify');
 assert.equal(jobs.filter(job=>job.query===null).length,18,'las pistas con duración 0 no tienen consulta de iTunes pero sí ID de Spotify');
 assert.equal(snapshot(),before,'T41: tarjetas de álbum y grupos de descargas idénticos');
 assert.equal(JSON.stringify(tracks),copy,'las pistas no se modifican');
 assert.equal(libraryAlbumCards([],[],undefined,tracks).length,0,'0 álbumes de una sola canción');
 assert.equal(groupStorageDownloads(tracks,[playlist],assets,[],undefined,none).filter(group=>group.kind==='album').length,0);
});

test('T56-C1-U2 · pista de Spotify con portada del catálogo no pide Spotify',()=>{
 if(!('location' in globalThis))Object.defineProperty(globalThis,'location',{value:{origin:'https://pulso.test'},configurable:true});
 const track=makeTrack(7300,'spotify'),key=sharedArtworkKey(track);
 const [job]=buildArtworkPrefetchJobs({cards:[],cardKey:()=>undefined,rowKeys:new Map([[track.id,key]]),catalogCovers:new Map([[track.id,'https://i.scdn.co/image/ab67616d0000b273aaaaaaaaaaaaaaaaaaaaaaaa']]),tracks:new Map([[track.id,track]]),looseTrackIds:[track.id],visibleCardKeys:new Set(),visibleTrackIds:new Set()});
 assert.ok(job.catalogUrl);assert.equal(job.spotifyTrackId,undefined);
});
