import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bindMediaSessionHandlers,clearMediaSessionState,mediaSessionPlaybackState,syncMediaSessionPosition} from '../../src/playback/media-session.ts';
import type {State} from '../../src/playback/player.ts';

test('Media Session refleja intención durante la carga y solo declara una pista actual',()=>{
 const states:State[]=['loading','buffering','playing','paused','ended','error'];
 for(const state of states){
  assert.equal(mediaSessionPlaybackState(state,true,true),state==='loading'||state==='buffering'||state==='playing'?'playing':'paused',state);
  assert.equal(mediaSessionPlaybackState(state,false,true),state==='playing'?'playing':'paused',`${state} sin intención`);
 }
 assert.equal(mediaSessionPlaybackState('playing',true,false),'none');
 assert.equal(mediaSessionPlaybackState('loading',false,false),'none');
});

test('setPositionState acota posición y normaliza una velocidad inválida',()=>{
 const calls:unknown[]=[];
 const mediaSession={setPositionState(value?:MediaPositionState){calls.push(value);}} as unknown as MediaSession;
 assert.equal(syncMediaSessionPosition(mediaSession,60,-5,2,true),true);
 assert.equal(syncMediaSessionPosition(mediaSession,60,Infinity,0,true),true);
 assert.equal(syncMediaSessionPosition(mediaSession,60,75,NaN,true),true);
 assert.equal(syncMediaSessionPosition(mediaSession,60,NaN,Infinity,true),true);
 assert.deepEqual(calls,[
  {duration:60,playbackRate:2,position:0},
  {duration:60,playbackRate:1,position:0},
  {duration:60,playbackRate:1,position:60},
  {duration:60,playbackRate:1,position:0},
 ]);
});

test('setPositionState limpia cuando no hay pista o la duración no es positiva y finita',()=>{
 const calls:unknown[]=[];
 const mediaSession={setPositionState(value?:MediaPositionState){calls.push(value);}} as unknown as MediaSession;
 assert.equal(syncMediaSessionPosition(mediaSession,10,2,1,false),false);
 assert.equal(syncMediaSessionPosition(mediaSession,0,2,1,true),false);
 assert.equal(syncMediaSessionPosition(mediaSession,NaN,2,1,true),false);
 assert.equal(syncMediaSessionPosition(mediaSession,Infinity,2,1,true),false);
 assert.deepEqual(calls,[undefined,undefined,undefined,undefined]);
 assert.equal(syncMediaSessionPosition({} as MediaSession,10,2,1,true),false);
 assert.equal(syncMediaSessionPosition({setPositionState(){throw Error('unsupported');}} as unknown as MediaSession,10,2,1,true),false);
});

test('bindMediaSessionHandlers registra las cinco acciones y desactiva saltos de diez segundos',()=>{
 const calls:[string,MediaSessionActionHandler|null][]=[];
 const play:MediaSessionActionHandler=()=>{};
 const mediaSession={setActionHandler(action:string,handler:MediaSessionActionHandler|null){calls.push([action,handler]);}} as unknown as MediaSession;
 bindMediaSessionHandlers(mediaSession,{play,nexttrack:play,seekto:play});
 assert.deepEqual(calls.map(([action])=>action),['seekbackward','seekforward','play','pause','nexttrack','previoustrack','seekto']);
 assert.equal(calls[0][1],null);assert.equal(calls[1][1],null);assert.equal(calls[2][1],play);assert.equal(calls[3][1],null);assert.equal(calls[4][1],play);
 assert.equal(calls[5][1],null);assert.equal(calls[6][1],play);
 let count=0;
 bindMediaSessionHandlers({setActionHandler(){if(++count===2)throw Error('unsupported');}} as unknown as MediaSession,{});
 assert.equal(count,7,'cada registro se intenta de forma independiente');
});

test('clearMediaSessionState elimina metadata, playback, posición y las siete acciones',()=>{
 const calls:[string,MediaSessionActionHandler|null][]=[];const positions:unknown[]=[];
 const mediaSession={metadata:{},playbackState:'playing',setPositionState(value?:MediaPositionState){positions.push(value);},setActionHandler(action:string,handler:MediaSessionActionHandler|null){calls.push([action,handler]);}} as unknown as MediaSession;
 clearMediaSessionState(mediaSession);
 assert.equal(mediaSession.metadata,null);assert.equal(mediaSession.playbackState,'none');assert.deepEqual(positions,[undefined]);
 assert.deepEqual(calls.map(([action])=>action),['play','pause','nexttrack','previoustrack','seekto','seekbackward','seekforward']);
 assert.ok(calls.every(([,handler])=>handler===null));
 clearMediaSessionState(undefined);
});

test('artwork window bounds URLs and ignores stale resolutions',async()=>{
 const {MediaSessionArtworkWindow}=await import('../../src/playback/media-session-artwork.ts');
 const create=URL.createObjectURL,revoke=URL.revokeObjectURL,revoked:string[]=[];let count=0;
 URL.createObjectURL=()=>`blob:test-${++count}`;URL.revokeObjectURL=url=>{revoked.push(url);};
 try{
  const window=new MediaSessionArtworkWindow(),blob=new Blob(['cover'],{type:'image/png'});
  await window.retain(['a','b','c','d'],async()=>blob);
  assert.ok(window.get('a'));assert.ok(window.get('c'));assert.equal(window.get('d'),undefined);
  let resolve!:(blob:Blob|null)=>void;const pending=window.retain(['b','c','d'],id=>id==='d'?new Promise(done=>{resolve=done;}):Promise.resolve(blob));
  assert.ok(revoked.includes('blob:test-1'));
  window.clear();resolve(blob);await pending;
  assert.equal(window.get('d'),undefined);assert.equal(revoked.length,3);
 }finally{URL.createObjectURL=create;URL.revokeObjectURL=revoke;}
});

test('artwork window conserva portada precalentada y respeta ocultación hasta retirar la cuenta',async()=>{
 const {MediaSessionArtworkWindow}=await import('../../src/playback/media-session-artwork.ts');
 const create=URL.createObjectURL,revoke=URL.revokeObjectURL,revoked:string[]=[];let count=0;
 URL.createObjectURL=()=>`blob:window-${++count}`;URL.revokeObjectURL=url=>{revoked.push(url);};
 try{
  const window=new MediaSessionArtworkWindow(),a=new Blob(['a']),b=new Blob(['b']);
  await window.retain(['a','b'],async id=>id==='a'?a:b);
  const next=window.get('b');assert.ok(next&&'image' in next);assert.equal(next.image.src,'blob:window-2');
  await window.retain(['b','c','d'],async id=>id==='b'?b:'hidden');
  assert.ok(revoked.includes('blob:window-1'));assert.deepEqual(window.get('c'),{hidden:true});
  assert.deepEqual(window.fallback('c',a),{hidden:true},'la portada oculta bloquea la caché síncrona');
  window.clear();assert.ok(revoked.includes('blob:window-2'));assert.equal(window.get('c'),undefined);
 }finally{URL.createObjectURL=create;URL.revokeObjectURL=revoke;}
});

test('el pre-calentamiento respeta portada manual y usa caché antes de incrustada',async()=>{
 const {resolveWindowArtwork}=await import('../../src/playback/media-session-artwork.ts');
 type Read=Awaited<ReturnType<typeof import('../../src/library/artwork.ts').readArtwork>>;
 const manual=new Blob(['manual']),embedded=new Blob(['embedded']),official=new Blob(['official']);let calls=0;
 const ready=(blob:Blob,isManual:boolean)=>({state:'ready',manual:isManual,blob} as Read);
 const readOfficial=async()=>{calls++;return official;},signal=new AbortController().signal;
 assert.equal(await resolveWindowArtwork(async()=>ready(manual,true),readOfficial,signal),manual);assert.equal(calls,0);
 assert.equal(await resolveWindowArtwork(async()=>({state:'omitted',manual:true} as Read),readOfficial,signal),'hidden');assert.equal(calls,0);
 assert.equal(await resolveWindowArtwork(async()=>({state:'unavailable',revision:0,failureCode:'storage-failed'}),readOfficial,signal),'hidden');assert.equal(calls,0);
 assert.equal(await resolveWindowArtwork(async()=>ready(embedded,false),readOfficial,signal),official);assert.equal(calls,1);
 assert.equal(await resolveWindowArtwork(async()=>ready(embedded,false),async()=>undefined,signal),embedded);
 assert.equal(await resolveWindowArtwork(async()=>ready(embedded,false),async()=>{throw Error('cache unavailable');},signal),embedded);
});


test('un fallback síncrono invalida resoluciones antiguas y mantiene el máximo de tres URL',async()=>{
 const {MediaSessionArtworkWindow}=await import('../../src/playback/media-session-artwork.ts');
 const create=URL.createObjectURL,revoke=URL.revokeObjectURL;let count=0;
 URL.createObjectURL=()=>`blob:bounded-${++count}`;URL.revokeObjectURL=()=>{};
 try{
  const window=new MediaSessionArtworkWindow(),blob=new Blob(['x']);let resolve!:(value:Blob)=>void;
  const pending=window.retain(['a','b','c'],id=>id==='c'?new Promise(done=>{resolve=done;}):Promise.resolve(blob));
  await new Promise(done=>setTimeout(done,0));window.fallback('d',blob);resolve(blob);await pending;
  assert.equal(window.get('c'),undefined);assert.ok(window.get('d'));assert.equal(['a','b','c','d'].filter(id=>window.get(id)).length,3);window.clear();
 }finally{URL.createObjectURL=create;URL.revokeObjectURL=revoke;}
});


test('un fallback para la pista actual no cancela la ocultación manual pendiente',async()=>{
 const {MediaSessionArtworkWindow}=await import('../../src/playback/media-session-artwork.ts');
 const create=URL.createObjectURL,revoke=URL.revokeObjectURL;URL.createObjectURL=()=> 'blob:pending';URL.revokeObjectURL=()=>{};
 try{const window=new MediaSessionArtworkWindow();let resolve!:(value:'hidden')=>void;const pending=window.retain(['a'],()=>new Promise(done=>{resolve=done;}));window.fallback('a',new Blob(['x']));resolve('hidden');await pending;assert.deepEqual(window.get('a'),{hidden:true});window.clear();}
 finally{URL.createObjectURL=create;URL.revokeObjectURL=revoke;}
});


test('la primera metadata de B usa portada precalentada y una ocultación no consulta caché',async()=>{
 const {MediaSessionArtworkWindow,mediaSessionImages}=await import('../../src/playback/media-session-artwork.ts');
 const create=URL.createObjectURL,revoke=URL.revokeObjectURL;let count=0,reads=0;URL.createObjectURL=()=>`blob:metadata-${++count}`;URL.revokeObjectURL=()=>{};
 try{const window=new MediaSessionArtworkWindow(),a=new Blob(['a']),b=new Blob(['b']);await window.retain(['a','b','hidden'],async id=>id==='hidden'?'hidden':id==='a'?a:b);const cached=()=>{reads++;return b;};const writes=[{title:'A',artwork:mediaSessionImages(window,'a',undefined,cached)},{title:'B',artwork:mediaSessionImages(window,'b',undefined,cached)}];assert.equal(writes[1].artwork.length,1);assert.equal(writes[1].artwork[0].src,'blob:metadata-2');assert.deepEqual(mediaSessionImages(window,'hidden',undefined,cached),[]);assert.equal(reads,0);window.clear();}
 finally{URL.createObjectURL=create;URL.revokeObjectURL=revoke;}
});


test('la imagen activa prevalece sobre la precalentada excepto al ocultar',async()=>{
 const {MediaSessionArtworkWindow,mediaSessionImages}=await import('../../src/playback/media-session-artwork.ts');
 const window=new MediaSessionArtworkWindow();await window.retain(['hidden'],async()=> 'hidden');
 const current={src:'blob:live'};assert.deepEqual(mediaSessionImages(window,'hidden',current,()=>undefined),[]);
 await window.retain(['track'],async()=>new Blob(['embedded']));
 assert.deepEqual(mediaSessionImages(window,'track',current,()=>undefined),[current]);window.clear();
});
