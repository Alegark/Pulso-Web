import {test} from 'node:test';
import assert from 'node:assert/strict';
import {catalogChoiceArtworkQuery} from '../../src/library/catalog-release';
import type {Track} from '../../src/library/library';

const base={id:'itunes:9001:1:2:101',source:'itunes' as const,title:'Tema',artist:'Artista',album:'Edición',duration:215,kind:'track' as const};
function track(catalogChoice:Track['catalogChoice'],overrides:Partial<Track>={}):Track{
 return {id:'11111111-1111-4111-8111-111111111111',assetId:null,title:'Tema',artist:'Artista',album:'Edición',duration:215,favorite:false,revision:1,createdAt:new Date(0).toISOString(),manualOverrides:{},catalogChoice,...overrides};
}

test('V75-U1 · consulta exacta de iTunes omite álbum y conserva edición y trackId',()=>{
 assert.deepEqual(catalogChoiceArtworkQuery(track(base)),{
  title:'Tema',artist:'Artista',album:null,durationSeconds:215,editionId:9001,trackId:101,
 });
});

test('V75-U1 · consulta exacta de MusicBrainz conserva el release',()=>{
 const id='musicbrainz:550e8400-e29b-41d4-a716-446655440000:1:2:550e8400-e29b-41d4-a716-446655440001';
 assert.deepEqual(catalogChoiceArtworkQuery(track({...base,id,source:'musicbrainz',album:'Edición'})),{
  title:'Tema',artist:'Artista',album:'Edición',durationSeconds:215,musicbrainzReleaseId:'550e8400-e29b-41d4-a716-446655440000',
 });
});

test('V75-U1 · rechaza catálogo ajeno o datos ambiguos/manuales',()=>{
 for(const choice of [
  {...base,source:'spotify' as const},
  {...base,source:'lrclib' as const,id:'lrclib:7'},
  undefined,
  {...base,duration:0},
  {...base,duration:null},
 ])assert.equal(catalogChoiceArtworkQuery(track(choice as Track['catalogChoice'])),null);
 assert.equal(catalogChoiceArtworkQuery(track(base,{manualOverrides:{title:'Corregido'}})),null);
 assert.equal(catalogChoiceArtworkQuery(track({...base,artist:null} as unknown as Track['catalogChoice'])),null);
});
