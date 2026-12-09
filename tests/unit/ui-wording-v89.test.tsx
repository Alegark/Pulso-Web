import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {emptyCollectionText,savedProgressText,songCount,songWord} from '../../src/library/plural';
import {surfaceWording} from '../../src/ui/app-wording';
import {MiniPlayer} from '../../src/ui/MiniPlayer';

test('B4: singular and plural song counts',()=>{
 assert.equal(songCount(0),'0 canciones');assert.equal(songCount(1),'1 canción');assert.equal(songCount(2),'2 canciones');assert.equal(songWord(1),'canción');
});

test('B4: an installed app talks about the app, not tabs',()=>{
 assert.equal(surfaceWording(true).useHere,'Usar en esta app');assert.equal(surfaceWording(true).settingsTitle,'Reproducción');
 assert.equal(surfaceWording(false).useHere,'Usar en esta pestaña');assert.equal(surfaceWording(false).settingsTitle,'Reproducción y pestañas');
 assert.doesNotMatch(JSON.stringify(surfaceWording(true)),/pesta/);
});

test('B4: the mini player uses natural labels for screen readers',()=>{
 const props={title:'T',artist:'A',stateText:'',canPlay:true,canPause:true,onPlay(){},onPause(){},onOpenPlayer(){}};
 const paused=renderToStaticMarkup(<MiniPlayer {...props} playing={false}/>),playing=renderToStaticMarkup(<MiniPlayer {...props} playing/>);
 assert.match(paused,/aria-label="Reproducir"/);assert.match(playing,/aria-label="Pausar"/);
 for(const html of [paused,playing]){assert.match(html,/aria-label="Abrir reproductor"/);assert.doesNotMatch(html,/desde minirreproductor|desde título/);}
});

test('B4: the unfinished Telegram sources panel is not shown',()=>{
 const panel=readFileSync(new URL('../../src/ui/TelegramPanel.tsx',import.meta.url),'utf8');
 assert.doesNotMatch(panel,/Otras fuentes de Telegram|<TelegramSourcesPanel/);
 assert.doesNotMatch(panel,/Cuenta autenticada en esta pestaña|Agregar canción/);
});

test('B4: a filter with no matches does not say the collection is empty',()=>{
 assert.match(emptyCollectionText(4),/coincide con este filtro/);assert.doesNotMatch(emptyCollectionText(4),/todavía no tiene/);
 assert.match(emptyCollectionText(0),/todavía no tiene canciones/);
});

test('R2-B4: saved-song progress agrees in number',()=>{
 assert.equal(savedProgressText(1,1),'1 de 1 canción guardada');
 assert.equal(savedProgressText(0,1),'0 de 1 canción guardada');
 assert.equal(savedProgressText(2,3),'2 de 3 canciones guardadas');
 assert.equal(savedProgressText(0,2),'0 de 2 canciones guardadas');
});

test('R2-B4: no count is written as a bare "N canciones" and automatic selection never asks to choose',()=>{
 const read=(path:string)=>readFileSync(new URL(path,import.meta.url),'utf8');
 for(const file of ['../../src/main.tsx','../../src/ui/CollectionHeader.tsx','../../src/library/album-header-meta.ts','../../src/library/album-download.ts','../../src/ui/OrganizationPanel.tsx'])
  assert.doesNotMatch(read(file),/\}\s+canciones|canciones`|\? ?'canción' ?: ?'canciones'/,file);
 assert.doesNotMatch(read('../../src/ui/MusicSearchController.tsx'),/elige la versión correcta/);
});
