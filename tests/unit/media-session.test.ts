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
