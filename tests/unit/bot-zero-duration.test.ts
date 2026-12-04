import test from 'node:test';import assert from 'node:assert/strict';
import {botOptionDurationMismatch,matchingSongRows,canCheckBotDurationFromFile,botAudioMismatchFields,type BotSearchRow} from '../../src/telegram/bot-search-protocol';
import {expectedAudioDurationMismatch,expectedAudioTagMismatch} from '../../src/imports/expected-audio-metadata';
import {copyWorkerRequest} from '../../src/imports/import-protocol';
import {makeFailure,copyFailureV1} from '../../src/errors/app-failure';
const target={title:'Own song',artist:'Own Artist & Guest',album:'Own album',durationSeconds:100};
const audio=(seconds:number,change:Partial<Extract<BotSearchRow,{kind:'audio'}>>={}):Extract<BotSearchRow,{kind:'audio'}>=>({kind:'audio',rowRef:'zero',title:target.title,performer:target.artist,durationSeconds:seconds,bytes:100,mimeType:'audio/mp4',correlation:'reply',...change});
test('zero Telegram duration permits inspection only with exact title, full credit and catalogue context',()=>{
 assert(canCheckBotDurationFromFile(audio(0),target));assert.equal(matchingSongRows([audio(0)],target).length,1);assert.deepEqual(botAudioMismatchFields(audio(0),target),[]);
 for(const row of [audio(0,{performer:'Own Artist'}),audio(0,{title:'Own song (Live)'}),audio(0,{title:'Own song (Album Version)'}),audio(0,{performer:null})])assert.equal(matchingSongRows([row],target).length,0);
 assert.equal(matchingSongRows([audio(0)],{...target,album:null}).length,0);
 assert.equal(canCheckBotDurationFromFile(audio(100),target),false);
 const known=audio(102,{rowRef:'known'});assert.equal(matchingSongRows([audio(0),known],target)[0].rowRef,'known');
 assert.equal(matchingSongRows([audio(116)],target).length,0);
});
test('T51-U1 menu and bot audio share duration boundaries and audio ranks by closest duration',()=>{
 const menu=(seconds:number,title=target.title,leading=false):BotSearchRow=>{
  const time=`${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;
  const label=`${target.artist} - ${title}`;
  return {kind:'option',rowRef:'menu',correlation:'reply',label:leading?`• ${time} • 1. ${label}`:`${label} (${time})`};
 };
 const alias=target.title+' (Album Version)';
 for(const [title,accepted,rejected] of [
  [target.title,[85,88,94,106,112,115],[30,84,116]],
  [alias,[95,105],[94,106]],
 ] as const){
  for(const [durations,mismatch] of [[accepted,false],[rejected,true]] as const){
   for(const seconds of durations){
    for(const leading of [false,true])assert.equal(botOptionDurationMismatch(menu(seconds,title,leading),target),mismatch);
    const row=audio(seconds,{title});
    assert.deepEqual(matchingSongRows([row],target),mismatch?[]:[row]);
    assert.deepEqual(botAudioMismatchFields(row,target),mismatch?['duration']:[]);
   }
  }
 }
 const creditedAlias=audio(105,{title:alias+' (feat. Guest)',performer:'Own Artist'});
 assert.deepEqual(matchingSongRows([creditedAlias],target),[creditedAlias]);
 assert.deepEqual(botAudioMismatchFields({...creditedAlias,durationSeconds:106},target),['duration']);
 assert.deepEqual(matchingSongRows([{...creditedAlias,durationSeconds:106}],target),[]);
 const closest=audio(101,{rowRef:'closest'}),farther=audio(112,{rowRef:'farther'});
 assert.equal(matchingSongRows([farther,closest],target)[0],closest);
});

test('T51-U2 parsed file duration and album-version tags use the shared boundaries',()=>{
 const expected={sha256:'a'.repeat(64),title:target.title,artist:target.artist,recordingTitle:target.title,album:target.album,durationSeconds:100};
 for(const actual of [85,88,94,100,106,112,115])assert.equal(expectedAudioDurationMismatch(expected,actual),false);
 for(const actual of [30,84,84.99,115.01,116,0,undefined,NaN,Infinity])assert.equal(expectedAudioDurationMismatch(expected,actual),true);
 const alias={...expected,recordingTitle:target.title+' (Album Version)'};
 const tags={title:alias.recordingTitle,artist:target.artist,album:target.album};
 for(const actual of [95,105]){
  assert.equal(expectedAudioDurationMismatch(alias,actual),false);
  assert.equal(expectedAudioTagMismatch(tags,alias,actual),null);
  assert.equal(expectedAudioTagMismatch(tags,expected,actual),null);
 }
 for(const actual of [94,105.01,106]){
  assert.equal(expectedAudioDurationMismatch(alias,actual),true);
  assert.equal(expectedAudioTagMismatch(tags,alias,actual),'title');
  assert.equal(expectedAudioTagMismatch(tags,expected,actual),'title');
 }
 const creditedAlias={...tags,title:tags.title+' (feat. Guest)',artist:'Own Artist'};
 assert.equal(expectedAudioTagMismatch(creditedAlias,expected,105),null);
 assert.equal(expectedAudioTagMismatch(creditedAlias,expected,106),'title');
 assert.equal(expectedAudioTagMismatch({title:target.title,artist:'Other Artist'},expected,100),'artist');
 assert.ok(copyWorkerRequest({version:2,type:'import',operationId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',file:new File(['own'],'own.m4a'),expected}));
 assert.ok(copyFailureV1(makeFailure('parse','integrity','metadata-duration-mismatch','none')));
});
