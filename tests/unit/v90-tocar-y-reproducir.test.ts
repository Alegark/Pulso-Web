import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pickCapture} from '../../src/library/capture-selection';
import {SpotifyUnavailable,readSpotifyRelease} from '../../src/playlists/spotify-catalog';

const attempt=Object.freeze({current:()=>true}) as never;
const spy=()=>{const calls:{name:string;args:unknown[]}[]=[];
 const make=(name:string)=>(...args:unknown[])=>{calls.push({name,args});return attempt;};
 return {calls,source:{capture:make('capture'),capturePlay:make('capturePlay'),captureBatch:make('captureBatch')}};};

test('T57-H1-U1 · tocar una canción pendiente captura con intención de reproducción, con o sin restore',()=>{
 for(const restore of [true,false]){
  const {calls,source}=spy();
  assert.equal(pickCapture(source,true,false,restore),attempt);
  assert.deepEqual(calls,[{name:'capturePlay',args:[]}],'sin argumentos: purpose queda en "playback"');
 }
 const saved=spy();pickCapture(saved.source,true,true,true);
 assert.deepEqual(saved.calls,[{name:'capture',args:[]}]);
 const batch=spy();pickCapture(batch.source,false,false,true);
 assert.deepEqual(batch.calls,[{name:'captureBatch',args:[true]}],'las descargas en lote conservan recoverPending');
 const none=spy();pickCapture({capture:none.source.capture},false,false,true);
 assert.deepEqual(none.calls,[{name:'capture',args:[]}]);
});

const id='A'.repeat(22);
async function withFetch<T>(impl:typeof fetch,run:()=>Promise<T>){const original=globalThis.fetch;globalThis.fetch=impl;try{return await run();}finally{globalThis.fetch=original;}}

test('T57-H4-U1 · readSpotifyRelease distingue "no encontrada" de un fallo transitorio',async()=>{
 const signal=new AbortController().signal;
 assert.equal(await withFetch(async()=>new Response(null,{status:404}),()=>readSpotifyRelease(id,signal)),null,'404 es definitivo');
 assert.equal(await withFetch(async()=>Response.json({}),()=>readSpotifyRelease(id,signal)),null,'respuesta válida sin portada es definitiva');
 await assert.rejects(withFetch(async()=>{throw new TypeError('network');},()=>readSpotifyRelease(id,signal)),SpotifyUnavailable);
 await assert.rejects(withFetch(async()=>new Response(null,{status:503}),()=>readSpotifyRelease(id,signal)),SpotifyUnavailable);
});
