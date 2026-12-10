import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pickCapture,setPlayAbandonedHandler,settlePlayRequest} from '../../src/library/capture-selection';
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

const bad=(upstreamStatus:number|undefined,reason='upstream-response',status=502)=>new Response(JSON.stringify({error:'unavailable',reason,upstreamStatus}),{status,headers:{'content-type':'application/json'}});
test('T57-H4-U1 · readSpotifyRelease con el 502 real del Worker: 404/410 y metadata-format son «no encontrada»; 429, red y 5xx son transitorios',async()=>{
 const signal=new AbortController().signal;
 for(const found of [bad(404),bad(410),bad(undefined,'metadata-format')])assert.equal(await withFetch(async()=>found.clone(),()=>readSpotifyRelease(id,signal)),null,'definitivo');
 assert.equal(await withFetch(async()=>Response.json({}),()=>readSpotifyRelease(id,signal)),null,'respuesta válida sin portada es definitiva');
 for(const transient of [bad(429),bad(500),bad(undefined,'network'),bad(undefined,'aborted')])await assert.rejects(withFetch(async()=>transient.clone(),()=>readSpotifyRelease(id,signal)),SpotifyUnavailable);
 await assert.rejects(withFetch(async()=>new Response('no json',{status:502}),()=>readSpotifyRelease(id,signal)),SpotifyUnavailable,'502 sin cuerpo legible');
 await assert.rejects(withFetch(async()=>{throw new TypeError('network');},()=>readSpotifyRelease(id,signal)),SpotifyUnavailable);
 await assert.rejects(withFetch(async()=>new Response(null,{status:503}),()=>readSpotifyRelease(id,signal)),SpotifyUnavailable);
});

test('T57-R2-U1 · una petición de reproducir que no llegó a sonar limpia el contexto de playlist pendiente',()=>{
 let context:object|null={slots:[]},cleared=0;
 setPlayAbandonedHandler(()=>{context=null;cleared++;});
 try{
  const reached=new Set<string>();
  settlePlayRequest({id:'a',play:true},reached,false,false);
  assert.equal(context,null,'descarga detenida: el contexto queda limpio');
  context={slots:[]};reached.add('b');settlePlayRequest({id:'b',play:true},reached,false,false);
  assert.notEqual(context,null,'si llegó a reproducir, play() ya liquidó el contexto');assert.equal(reached.has('b'),false);
  settlePlayRequest({id:'c',play:false},reached,false,false);settlePlayRequest({id:'d',play:true},reached,true,false);settlePlayRequest({id:'e',play:true},reached,false,true);
  assert.equal(cleared,1,'ni descargas sin reproducción, ni solo guardar, ni automáticas');
 }finally{setPlayAbandonedHandler(undefined);}
});

test('T56-R3-U3 · una petición aparcada mientras Telegram arranca conserva el contexto de playlist',async()=>{
 const {settleUnlessParked}=await import('../../src/library/capture-selection');
 let cleared=0;setPlayAbandonedHandler(()=>{cleared++;});
 try{
  const reached=new Set<string>();
  settleUnlessParked({id:'p',play:true},'p',reached,false,false);
  assert.equal(cleared,0,'aparcada: el contexto sigue ahí cuando Telegram conecte');
  settleUnlessParked({id:'p',play:true},undefined,reached,false,false);
  assert.equal(cleared,1,'resuelta sin sonar: se limpia');
 }finally{setPlayAbandonedHandler(undefined);}
});
