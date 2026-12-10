import test from 'node:test';
import assert from 'node:assert/strict';
import {expectedAudioTagMismatch} from '../../src/imports/expected-audio-metadata';
import {recordingTitlesEquivalent,stripPureRemasterSuffix} from '../../src/library/recording-title';
import {botAudioMismatchFields,canCheckBotDurationFromFile,matchingSongRows,type BotSearchRow} from '../../src/telegram/bot-search-protocol';
import {createSongResolver} from '../../src/library/selected-song';
import type {Track} from '../../src/library/library';

const target={title:'Let Down',artist:'Radiohead',album:null,durationSeconds:299.56};
const audio=(title:string,durationSeconds:number):Extract<BotSearchRow,{kind:'audio'}>=>({
 kind:'audio',rowRef:title,correlation:'reply',title,performer:target.artist,durationSeconds,mimeType:'audio/mp4',bytes:1,
});
const option=(label:string):BotSearchRow=>({kind:'option',rowRef:label,correlation:'reply',label});

test('T53-U1: remaster tags and bot rows match in either direction without an album',()=>{
 for(const suffix of ['(Remastered)','(Remaster)','(2017 Remaster)','(2017 Remastered)','(Remastered 2017)','- Remastered','- 2017 Remaster','- Remastered 2017','[Remastered]','— 1997 Remaster','− Remastered']){
  const remaster=`${target.title} ${suffix}`;
  assert.equal(stripPureRemasterSuffix(remaster),target.title);
  for(const [actual,title] of [[remaster,target.title],[target.title,remaster]]){
   const expected={...target,title};
   const tags={title:actual,artist:expected.artist};
   const candidate=audio(actual,299.29);
   assert.equal(expectedAudioTagMismatch(tags,expected,299.29),null);
   assert.equal(expectedAudioTagMismatch(tags,expected,314.56),null);
   assert.equal(expectedAudioTagMismatch(tags,expected,314.57),'title');
   assert.equal(expectedAudioTagMismatch({...tags,artist:'Another artist'},expected,299.29),'artist');
   assert(recordingTitlesEquivalent(actual,title,{actualAlbum:null,expectedAlbum:null,actualDurationSeconds:299.29,expectedDurationSeconds:299.56}));
   assert.deepEqual(matchingSongRows([candidate,audio(actual,314.57)],expected),[candidate]);
   assert.deepEqual(botAudioMismatchFields(candidate,expected),[]);
   assert.deepEqual(botAudioMismatchFields(audio(actual,314.57),expected),['duration']);
   assert(canCheckBotDurationFromFile(audio(actual,0),expected));
  }
 }
});

test('T53-U1: version markers and mixed suffixes remain distinct',()=>{
 for(const suffix of ['(Live)','(Remastered Live)','(Live / Remastered)','(Remix)','(Acoustic)','(Cover)','(Radio Edit)','(Demo)','(Instrumental)','(Karaoke)','(Sped Up)','(Slowed)','(Deluxe)','(Bonus Track)','(1899 Remaster)','[Remastered)']){
  const title=`${target.title} ${suffix}`;
  assert.equal(stripPureRemasterSuffix(title),title);
  assert.equal(expectedAudioTagMismatch({title,artist:target.artist},target,299.29),'title');
  assert.deepEqual(matchingSongRows([audio(title,299.29)],target),[]);
  assert(!canCheckBotDurationFromFile(audio(title,0),target));
 }
 const creep={...target,title:'Creep'};
 const version='Creep (Very 2021 Rmx)';
 assert.equal(expectedAudioTagMismatch({title:version,artist:target.artist},creep,299.29),'title');
 assert.deepEqual(matchingSongRows([audio(version,299.29)],creep),[]);
});

test('T53-U1: exact title ranks first across audio rows and options',()=>{
 const remaster=audio('Let Down (Remastered)',299.56);
 for(const seconds of [0,314.56]){
  const exact=audio(target.title,seconds);
  assert.deepEqual(matchingSongRows([remaster,exact],target),[exact,remaster]);
 }
 const remasterOption=option('Radiohead - Let Down - Remastered 2017');
 const exactOption=option('1. Radiohead — Let Down (4:59)');
 assert.deepEqual(matchingSongRows([remasterOption,exactOption],target),[exactOption,remasterOption]);
 assert.deepEqual(matchingSongRows([remasterOption,remaster,exactOption],target),[exactOption,remaster,remasterOption]);
});

test('T53-U3: remaster aliases require a positive catalogue duration',()=>{
 const title='Let Down (Remastered)';
 const candidate=audio(title,299.29);
 const button=option(`Radiohead - ${title}`);
 const tags={title,artist:target.artist};
 const unknown={...target,durationSeconds:null};
 assert.deepEqual(matchingSongRows([candidate,button],unknown),[]);
 assert.deepEqual(botAudioMismatchFields(candidate,unknown),['title-version']);
 assert.equal(expectedAudioTagMismatch(tags,unknown,299.29),'title');
 assert.equal(expectedAudioTagMismatch({},{...unknown,recordingTitle:title},299.29),'title');
 assert.deepEqual(matchingSongRows([candidate,button],target),[candidate,button]);
 assert.equal(expectedAudioTagMismatch(tags,target,299.29),null);
 assert.deepEqual(matchingSongRows([candidate],{...unknown,title}),[candidate]);
 assert.equal(expectedAudioTagMismatch(tags,{...unknown,title},299.29),null);
});

test('T53-U4: exact title outranks a remaster with matching collaborator credits',()=>{
 const expected={...target,artist:'Radiohead & Guest'};
 const remaster=audio('Let Down (Remastered) (feat. Guest)',299.56);
 const exact={...audio(target.title,299.56),performer:expected.artist};
 const literalWithCredit=audio('Let Down (feat. Guest)',299.56);
 const remasterOption=option(`Radiohead - ${remaster.title}`);
 const literalOption=option(`Radiohead - ${literalWithCredit.title}`);
 assert.deepEqual(matchingSongRows([remaster,exact,literalWithCredit],expected),[exact,literalWithCredit,remaster]);
 assert.deepEqual(matchingSongRows([remasterOption,literalOption],expected),[literalOption,remasterOption]);
});

test('T53-U5: a unique literal title resolves compatible local copies without aliases',()=>{
 const literal:Track={
  id:'00000000-0000-4000-8000-000000000001',assetId:null,
  audioFingerprint:{algorithm:'sha256',sha256:'a'.repeat(64),bytes:300},
  title:target.title,artist:target.artist,album:null,duration:299.56,
  favorite:false,revision:1,createdAt:'2026-12-04',manualOverrides:{},
 };
 const remaster={...literal,id:'00000000-0000-4000-8000-000000000002',title:'Let Down (Remastered)',duration:299.29};
 const choice={id:'itunes:1:1:1:2',source:'itunes' as const,title:target.title,artist:target.artist,album:null,duration:299.56};
 assert.equal(createSongResolver([remaster])(choice),remaster.id);
 assert.equal(createSongResolver([remaster,literal])(choice),literal.id);
 const duplicate={...literal,id:'00000000-0000-4000-8000-000000000003'};
 assert.throws(()=>createSongResolver([remaster,literal,duplicate])(choice),/varias copias locales compatibles/);
});
