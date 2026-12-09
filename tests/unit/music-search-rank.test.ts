import test from 'node:test';
import assert from 'node:assert/strict';
import {musicSearchCatalog} from '../../src/library/music-search-catalog';
import {rankMusicChoices,type RankableChoice} from '../../src/library/music-search-rank';
import type {Track} from '../../src/library/library';

const lrc=(id:number,title:string,artist:string,album:string|null,duration=200)=>({id,trackName:title,artistName:artist,albumName:album??'',duration});
const song=(releaseId:number,trackId:number,title:string,artist:string,album:string,releaseDate='2000-07-10')=>({releaseId,trackId,disc:1,position:trackId%20+1,title,artist,album,durationMs:200000,releaseDate});
const edition=(id:number,title:string,artist:string,trackCount:number)=>({id,title,artist,trackCount,releaseDate:'2000-07-10'});
const label=(rows:readonly {kind:string;title:string;artist:string|null;source:string}[])=>rows.map(row=>`${row.kind}:${row.title}${row.artist?' · '+row.artist:''}${row.source==='lrclib'?' [lrclib]':''}`);

const coldplay={
 remote:[lrc(1,'ColdPlay','ColdPlay','ColdPlay',180),lrc(2,'Viva la Vida','Coldplay',null,242),lrc(3,'Yellow (Karaoke)','Karaoke Stars','Coldplay Hits',266)],
 songs:[song(10,100,'Yellow','Coldplay','Parachutes'),song(11,110,'Clocks','Coldplay','A Rush of Blood to the Head'),
  song(12,120,'Yellow (Piano Version)','Piano Dreamers','Coldplay Piano Lullabies EP - EP'),song(13,130,'Fix You (Cover)','Cover Band','Coldplay Tribute')],
 editions:[edition(21,'Coldplay Piano Lullabies EP','Piano Dreamers',6),edition(22,'Parachutes - EP','Coldplay',5),edition(23,'A Rush of Blood to the Head','Coldplay',11),
  edition(24,'Parachutes','Coldplay',10),edition(25,'Greatest Hits of Coldplay','Coldplay',12)],
 artists:[{id:42,name:'Coldplay'},{id:43,name:'Coldplay Tribute Band'}],
 hints:[],
};
const run=(query:string)=>musicSearchCatalog(query,[],coldplay.remote,coldplay.editions,coldplay.artists,coldplay.hints,coldplay.songs);

test('T56-C2-U1 · «Coldplay»: artista, álbumes oficiales, canciones oficiales; versiones y LRCLIB al final',()=>{
 assert.deepEqual(label(run('Coldplay')),[
  'artist:Coldplay',
  'album:A Rush of Blood to the Head · Coldplay','album:Parachutes · Coldplay',
  'album:Greatest Hits of Coldplay · Coldplay','album:Parachutes - EP · Coldplay',
  'track:Yellow · Coldplay','track:Clocks · Coldplay',
  'artist:Coldplay Tribute Band','album:Coldplay Piano Lullabies EP · Piano Dreamers','track:Fix You (Cover) · Cover Band','track:Yellow (Piano Version) · Piano Dreamers','track:Yellow (Karaoke) · Karaoke Stars [lrclib]',
  'track:Viva la Vida · Coldplay [lrclib]','track:ColdPlay · ColdPlay [lrclib]',
 ]);
});

test('T56-C2-U2 · «coldplay piano»: el EP de piano sube y LRCLIB queda detrás',()=>{
 const names=label(run('coldplay piano'));
 const ep=names.findIndex(name=>name.startsWith('album:Coldplay Piano Lullabies EP'));
 assert.ok(ep>=0&&ep<2,'el EP de piano queda arriba: '+names.join(' | '));
 const lrclib=names.findIndex(name=>name.includes('[lrclib]'));
 assert.ok(lrclib<0||ep<lrclib);
});

test('T56-C2-U3 · otras consultas típicas no empeoran',()=>{
 const rows:RankableChoice[]=[
  {kind:'album',title:'Yellow',artist:'Coldplay',album:'Yellow',source:'itunes'},
  {kind:'track',title:'Yellow',artist:'Coldplay',album:'Parachutes',source:'itunes'},
  {kind:'track',title:'Yellow Submarine',artist:'The Beatles',album:'Revolver',source:'itunes'},
  {kind:'track',title:'Yellow',artist:'Cover Girls',album:'Covers',source:'lrclib'},
 ];
 assert.deepEqual(rankMusicChoices('yellow',rows).map(row=>row.title+'|'+row.kind+'|'+row.source),['Yellow|album|itunes','Yellow|track|itunes','Yellow Submarine|track|itunes','Yellow|track|lrclib'],'título igual primero, álbum antes que canción, versiones al final');
 const accents:RankableChoice[]=[
  {kind:'track',title:'Corazón',artist:'Beyoncé',album:'Lemonade',source:'itunes'},
  {kind:'artist',title:'Beyoncé',artist:null,album:null,source:'itunes'},
  {kind:'track',title:'Halo',artist:'Beyoncé & Shakira',album:'Dúo',source:'itunes'},
  {kind:'album',title:'Lemonade',artist:'Beyoncé',album:'Lemonade',source:'itunes'},
 ];
 assert.deepEqual(rankMusicChoices('beyonce',accents).map(row=>row.kind+':'+row.title),['artist:Beyoncé','album:Lemonade','track:Corazón','track:Halo'],'acentos en consulta y artista');
 // «dua» no es un artista exacto: «Dua Lipa» no se degrada por contener la consulta.
 const partial:RankableChoice[]=[{kind:'track',title:'Houdini',artist:'Dua Lipa',album:'Radical Optimism',source:'itunes'},{kind:'track',title:'Dua',artist:'Otro',album:'Dua',source:'itunes'}];
 assert.deepEqual(rankMusicChoices('dua',partial).map(row=>row.title),['Dua','Houdini']);
 const local:Track={id:'t',assetId:null,title:'Mi canción',artist:'Coldplay',album:null,duration:100,favorite:false,revision:1,createdAt:new Date(0).toISOString(),manualOverrides:{}};
 assert.ok(musicSearchCatalog('coldplay',[local],[]).some(row=>row.source==='local'));
});

test('T56-C2-U4 · una consulta con la palabra de versión no la penaliza y el orden es puro',()=>{
 const rows:RankableChoice[]=[
  {kind:'track',title:'Fix You',artist:'Coldplay',album:'X&Y',source:'itunes'},
  {kind:'track',title:'Fix You (Piano)',artist:'Piano Guys',album:'Piano Covers',source:'itunes'},
 ];
 const copy=JSON.stringify(rows);
 assert.deepEqual(rankMusicChoices('coldplay',rows).map(row=>row.title),['Fix You','Fix You (Piano)']);
 assert.deepEqual(rankMusicChoices('piano guys',rows).map(row=>row.title),['Fix You (Piano)','Fix You'],'«piano» está en la consulta: no se penaliza y sus canciones suben');
 assert.equal(JSON.stringify(rows),copy);
});

const track=(title:string,artist:string,album='X',source:RankableChoice['source']='itunes'):RankableChoice=>({kind:'track',title,artist,album,source});
const artistRow=(title:string):RankableChoice=>({kind:'artist',title,artist:null,album:null,source:'itunes'});
const order=(query:string,rows:RankableChoice[])=>rankMusicChoices(query,rows).map(row=>row.kind+':'+row.title+(row.artist?' · '+row.artist:''));

test('T56-R2-U1 · «sorry» y «hello»: la canción con título igual va antes que las del artista homónimo',()=>{
 assert.deepEqual(order('sorry',[artistRow('Sorry'),track('Right Round','Sorry'),track('Sorry','Justin Bieber','Purpose'),track('Sorry Not Sorry','Demi Lovato')]),
  ['artist:Sorry','track:Sorry · Justin Bieber','track:Right Round · Sorry','track:Sorry Not Sorry · Demi Lovato']);
 assert.deepEqual(order('hello',[artistRow('Hello'),track('Love Me','Hello'),track('Hello','Adele','25'),track('Hello Goodbye','The Beatles')]).slice(0,3),
  ['artist:Hello','track:Hello · Adele','track:Love Me · Hello']);
});

test('T56-R2-U2 · las canciones del propio artista no bajan a versiones por una palabra de versión',()=>{
 const billy=order('billy joel',[artistRow('Billy Joel'),track('Uptown Girl','Billy Joel'),track('Piano Man','Billy Joel','Piano Man'),track('Just the Way You Are (Piano)','Piano Guys')]);
 assert.ok(billy.indexOf('track:Piano Man · Billy Joel')<billy.indexOf('track:Just the Way You Are (Piano) · Piano Guys'));
 assert.equal(billy.indexOf('track:Piano Man · Billy Joel'),2,'entre las primeras');
 const cure=order('the cure',[artistRow('The Cure'),track('Lovesong (Karaoke)','Karaoke Stars'),track('Lullaby','The Cure','Disintegration'),track('Lullaby (Lullaby Version)','Baby Band')]);
 assert.ok(cure.indexOf('track:Lullaby · The Cure')<cure.indexOf('track:Lovesong (Karaoke) · Karaoke Stars'));
 assert.ok(cure.indexOf('track:Lullaby · The Cure')<cure.indexOf('track:Lullaby (Lullaby Version) · Baby Band'));
});

test('T56-R2-U3 · «camilo»: el homónimo no cae al nivel de versiones',()=>{
 const rows=[artistRow('Camilo'),track('Vida de Rico','Camilo'),track('Karaoke Vida','Karaoke Stars'),track('Perdidos en Rio','Camilo Sesto'),track('Tribute Hit (Cover)','Cover Band')];
 const names=order('camilo',rows);
 assert.ok(names.indexOf('track:Perdidos en Rio · Camilo Sesto')<names.indexOf('track:Karaoke Vida · Karaoke Stars'));
 assert.ok(names.indexOf('track:Perdidos en Rio · Camilo Sesto')<names.indexOf('track:Tribute Hit (Cover) · Cover Band'));
});
