import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readSongArtworkIdentity} from '../../src/library/selected-song';
import type {Track} from '../../src/library/library';

test('V75-U2 · catálogo restaurado resuelve portada sin huella ni abrir IndexedDB',async()=>{
 const track={id:'11111111-1111-4111-8111-111111111111',assetId:null,title:'Tema',artist:'Artista',album:'Etiqueta',duration:215,
  favorite:false,revision:1,createdAt:new Date(0).toISOString(),manualOverrides:{},audioFingerprint:null,
  catalogChoice:{id:'itunes:9001:1:2:101',source:'itunes',title:'Tema',artist:'Artista',album:'Edición',duration:215,kind:'track'},
 } as unknown as Track;
 const previous=Object.getOwnPropertyDescriptor(globalThis,'indexedDB');
 Object.defineProperty(globalThis,'indexedDB',{configurable:true,get(){throw Error('IndexedDB opened');}});
 try{
  assert.deepEqual(await readSongArtworkIdentity(track,()=>true),{title:'Tema',artist:'Artista',album:null,durationSeconds:215,editionId:9001,trackId:101});
 }finally{
  if(previous)Object.defineProperty(globalThis,'indexedDB',previous);else delete (globalThis as {indexedDB?:IDBFactory}).indexedDB;
 }
});
