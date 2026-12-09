import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {register} from 'node:module';
// The notice imports its stylesheet; unit tests only need the markup.
register('data:text/javascript,'+encodeURIComponent("export async function load(url,context,next){if(url.endsWith('.css'))return {format:'module',source:'export default {}',shortCircuit:true};return next(url,context);}"));
const {PlaybackNotice,visiblePlaybackNotice}=await import('../../src/ui/playback-notice');

const idle={playerState:'paused',playerError:'',continuousError:null,queueFailure:null};

test('B3: a failure preparing a queue is visible',()=>{
 const notice=visiblePlaybackNotice({...idle,queueFailure:'No se pudo leer el audio.'});
 assert.ok(notice);
 const html=renderToStaticMarkup(<PlaybackNotice notice={notice}/>);
 assert.match(html,/No se pudo preparar la cola/);assert.match(html,/No se pudo leer el audio\./);
});

test('B3: Toca Reproducir para continuar is visible, both when blocked and when waiting for permission',()=>{
 for(const [playerState,playerError] of [['error','Toca Reproducir para continuar; el navegador requiere una interacción.'],['loading','El navegador está esperando permiso para continuar.']]){
  const notice=visiblePlaybackNotice({...idle,playerState,playerError});
  assert.match(renderToStaticMarkup(<PlaybackNotice notice={notice}/>),/Toca Reproducir para continuar\./);
 }
});

test('B3: playback errors and a stalled next song are visible',()=>{
 assert.match(JSON.stringify(visiblePlaybackNotice({...idle,playerState:'error',playerError:'No se pudo leer el audio.'})),/La reproducción se detuvo/);
 assert.match(JSON.stringify(visiblePlaybackNotice({...idle,continuousError:'No se pudo preparar la siguiente canción.'})),/No se pudo continuar/);
});

test('B3: informational states are never visible',()=>{
 for(const input of [idle,{...idle,playerState:'loading'},{...idle,playerState:'buffering'},{...idle,playerState:'playing'},{...idle,playerState:'paused',playerError:''}])assert.equal(visiblePlaybackNotice(input),null);
 // "Cola lista y pausada", "Preparando cola…" and the startup states are not inputs at all.
 assert.equal(renderToStaticMarkup(<PlaybackNotice notice={visiblePlaybackNotice(idle)}/>),'');
 assert.doesNotMatch(renderToStaticMarkup(<PlaybackNotice notice={null}/>),/Cola lista|Preparando/);
});

test('R2-B3: a queue failure never hides newer notices and is stale once playing',()=>{
 const queueFailure='No se pudo leer el audio.';
 assert.match(JSON.stringify(visiblePlaybackNotice({...idle,queueFailure,playerState:'error',playerError:'Toca Reproducir para continuar.'})),/Falta un toque/);
 assert.match(JSON.stringify(visiblePlaybackNotice({...idle,queueFailure,playerState:'error',playerError:'No se pudo leer el audio.'})),/La reproducción se detuvo/);
 assert.equal(visiblePlaybackNotice({...idle,queueFailure,playerState:'playing'}),null);
 assert.match(JSON.stringify(visiblePlaybackNotice({...idle,queueFailure})),/No se pudo preparar la cola/);
});

test('R2-B3: with the full player open the notice is placed at the top',()=>{
 const notice={title:'T',message:'M'};
 assert.match(renderToStaticMarkup(<PlaybackNotice notice={notice} top/>),/error-bubble-host--top/);
 assert.doesNotMatch(renderToStaticMarkup(<PlaybackNotice notice={notice}/>),/error-bubble-host--top/);
});
