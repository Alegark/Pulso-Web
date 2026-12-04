import test from 'node:test';
import assert from 'node:assert/strict';
import {expectedAudioTagMismatch} from '../../src/imports/expected-audio-metadata';
import {recordingTitlesEquivalent,stripPureRemasterSuffix} from '../../src/library/recording-title';
import {botAudioMismatchFields,canCheckBotDurationFromFile,matchingSongRows,type BotSearchRow} from '../../src/telegram/bot-search-protocol';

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
