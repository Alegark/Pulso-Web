import {test} from 'node:test';import assert from 'node:assert/strict';import {spotifyPlaylistId} from '../../src/playlists/spotify-import';
const id='a'.repeat(22);
test('Spotify URL allowlist removes tracking',()=>{assert.equal(spotifyPlaylistId(`https://open.spotify.com/playlist/${id}?si=tracking#hash`),id);for(const value of [`http://open.spotify.com/playlist/${id}`,`https://open.spotify.com.evil/playlist/${id}`,`https://user@open.spotify.com/playlist/${id}`,`https://open.spotify.com/track/${id}`,`https://open.spotify.com/playlist/${id}/x`,'spotify:playlist:'+id,'not url'])assert.equal(spotifyPlaylistId(value),null);});

// T59 D2: reimportar la misma playlist no crea un duplicado.
import {importSpotifyPlaylist} from '../../src/playlists/spotify-import';
import {installDatabase,type Row} from './fake-idb-rows';
const ACCOUNT='11111111-1111-4111-8111-111111111111',LIST='L'.repeat(22);
const sid=(n:number)=>String(n).padStart(22,'0');
const row=(n:number)=>({title:`Cancion ${n}`,artists:`Artista ${n}`,durationMs:180000,url:`https://open.spotify.com/track/${sid(n)}`});
const data=(count:number)=>({name:'Mi lista',tracks:Array.from({length:count},(_,i)=>row(i+1)),omitted:0,limited:false,complete:true});
function seeded(count:number,withAliases:boolean){
 const tracks:Row[]=[],settings:Row[]=[{key:'pulso-account-library-active',value:ACCOUNT}];const entries:{id:string;trackId:string}[]=[];
 for(let i=1;i<=count;i++){
  const id=`${String(i).padStart(8,'0')}-2222-4222-8222-222222222222`;
  tracks.push({key:id,value:{id,accountId:ACCOUNT,assetId:null,title:`Cancion ${i}`,artist:`Artista ${i}`,album:null,duration:180,favorite:false,revision:1,createdAt:'2026-12-01T00:00:00.000Z',manualOverrides:{},catalogChoice:{source:'spotify',id:`spotify:${sid(i)}`,title:`Cancion ${i}`,artist:`Artista ${i}`,album:null,duration:180}}});
  if(withAliases)settings.push({key:['spotify-track',1,ACCOUNT,`spotify:${sid(i)}`],value:id});
  entries.push({id:`${String(i).padStart(8,'0')}-3333-4333-8333-333333333333`,trackId:id});
 }
 const list={id:'99999999-4444-4444-8444-444444444444',accountId:ACCOUNT,name:'Mi lista',entries,revision:1};
 return {rows:{tracks,playlists:[{key:list.id,value:list}] as Row[],settings},list};
}
test('T59 D2 reimportar con una pista mas devuelve la lista existente sin escribir',async()=>{
 const {rows,list}=seeded(20,true),db=installDatabase(rows);
 try{
  const r=await importSpotifyPlaylist(data(21),ACCOUNT,()=>true,{listId:LIST});
  assert.equal(r.existing,true);assert.equal(r.playlist.id,list.id);
  assert.equal(rows.playlists.length,1);assert.equal(rows.tracks.length,20);assert.equal(db.calls.filter(c=>/\.(put|add)$/.test(c)).length,0,'sin escrituras');
 }finally{db.restore();}
});
test('T59 D2 desde otro dispositivo (sin alias locales) tambien detecta la lista por contenido',async()=>{
 const {rows,list}=seeded(20,false),db=installDatabase(rows);
 try{
  const r=await importSpotifyPlaylist(data(20),ACCOUNT,()=>true,{listId:LIST});
  assert.equal(r.existing,true);assert.equal(r.playlist.id,list.id);assert.equal(rows.playlists.length,1);
 }finally{db.restore();}
});
test('T59 D2 una lista distinta (menos del 90 % en comun) se importa como nueva y guarda su origen',async()=>{
 const {rows}=seeded(20,true),db=installDatabase(rows);
 try{
  const other={...data(20),tracks:Array.from({length:20},(_,i)=>row(i+11))};
  const r=await importSpotifyPlaylist(other,ACCOUNT,()=>true,{listId:LIST});
  assert.equal(r.existing,undefined);assert.equal(rows.playlists.length,2);
  assert.equal(rows.settings.find(s=>JSON.stringify(s.key)===JSON.stringify(['spotify-playlist',1,ACCOUNT,LIST]))?.value,r.playlist.id);
  const again=await importSpotifyPlaylist(other,ACCOUNT,()=>true,{listId:LIST});
  assert.equal(again.existing,true);assert.equal(again.playlist.id,r.playlist.id,'el origen guardado la reconoce');
 }finally{db.restore();}
});
test('T59 D2 Actualizar conserva los ids de entrada y anade la pista nueva',async()=>{
 const {rows,list}=seeded(20,true),db=installDatabase(rows);
 try{
  const r=await importSpotifyPlaylist(data(21),ACCOUNT,()=>true,{listId:LIST,mode:'update'});
  assert.equal(r.updated,true);assert.equal(r.playlist.id,list.id);assert.equal(rows.playlists.length,1);
  assert.equal(r.playlist.entries.length,21);assert.deepEqual(r.playlist.entries.slice(0,20).map(e=>e.id),list.entries.map(e=>e.id));
  assert.equal(r.playlist.revision,2);assert.equal(rows.tracks.length,21);
 }finally{db.restore();}
});
test('T59 D2 Importar copia crea una segunda lista solo si se pide',async()=>{
 const {rows,list}=seeded(20,true),db=installDatabase(rows);
 try{
  const r=await importSpotifyPlaylist(data(20),ACCOUNT,()=>true,{listId:LIST,mode:'copy'});
  assert.equal(r.existing,undefined);assert.notEqual(r.playlist.id,list.id);assert.equal(rows.playlists.length,2);
  assert.equal(rows.settings.some(s=>JSON.stringify(s.key)===JSON.stringify(['spotify-playlist',1,ACCOUNT,LIST])),false,'la copia no roba el origen');
 }finally{db.restore();}
});
test('T58 R2 D2 una lista de 50 que contiene la de 10 no es la misma y Actualizar no la recorta',async()=>{
 const {rows,list}=seeded(50,false),db=installDatabase(rows);
 try{
  const small={name:'Otra lista',tracks:[...Array.from({length:9},(_,i)=>row(i+1)),row(99)],omitted:0,limited:false,complete:true};
  const r=await importSpotifyPlaylist(small,ACCOUNT,()=>true,{listId:LIST});
  assert.notEqual(r.existing,true);assert.notEqual(r.playlist.id,list.id);
  const u=await importSpotifyPlaylist(small,ACCOUNT,()=>true,{listId:'M'.repeat(22),mode:'update'});
  assert.notEqual(u.playlist.id,list.id);
  const stored=rows.playlists.find(p=>(p.value as {id:string}).id===list.id)!.value as {entries:unknown[];revision:number};
  assert.equal(stored.entries.length,50);assert.equal(stored.revision,1);
 }finally{db.restore();}
});
