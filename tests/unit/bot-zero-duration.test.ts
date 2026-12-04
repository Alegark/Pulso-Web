import test from 'node:test';import assert from 'node:assert/strict';
import {botOptionDurationMismatch,matchingSongRows,canCheckBotDurationFromFile,botAudioMismatchFields,type BotSearchRow} from '../../src/telegram/bot-search-protocol';
import {expectedAudioDurationMismatch,expectedAudioTagMismatch} from '../../src/imports/expected-audio-metadata';
import {copyWorkerRequest} from '../../src/imports/import-protocol';
import {makeFailure,copyFailureV1} from '../../src/errors/app-failure';
import {parseBuffer} from 'music-metadata';
const target={title:'Own song',artist:'Own Artist & Guest',album:'Own album',durationSeconds:100};
const audio=(seconds:number,change:Partial<Extract<BotSearchRow,{kind:'audio'}>>={}):Extract<BotSearchRow,{kind:'audio'}>=>({kind:'audio',rowRef:'zero',title:target.title,performer:target.artist,durationSeconds:seconds,bytes:100,mimeType:'audio/mp4',correlation:'reply',...change});
async function parsedWavDuration(seconds:number):Promise<number|undefined> {
 const sampleRate=8000, dataBytes=sampleRate*seconds;
 const wav=Buffer.alloc(44+dataBytes);
 wav.write('RIFF',0);
 wav.writeUInt32LE(wav.length-8,4);
 wav.write('WAVEfmt ',8);
 wav.writeUInt32LE(16,16);
 wav.writeUInt16LE(1,20);
 wav.writeUInt16LE(1,22);
 wav.writeUInt32LE(sampleRate,24);
 wav.writeUInt32LE(sampleRate,28);
 wav.writeUInt16LE(1,32);
 wav.writeUInt16LE(8,34);
 wav.write('data',36);
 wav.writeUInt32LE(dataBytes,40);
 wav.fill(128,44);
 return (await parseBuffer(wav,{mimeType:'audio/wav'},{duration:true})).format.duration;
}

test('T51 rejects a 30-second menu option, bot audio and parsed preview for a 45-second track',async()=>{
 const short={...target,durationSeconds:45};
 const menu={kind:'option',rowRef:'menu',correlation:'reply',label:'Own Artist & Guest - Own song (0:30)'} as const;
 assert.equal(botOptionDurationMismatch(menu,short),true);
 assert.deepEqual(matchingSongRows([audio(30)],short),[]);
 assert.deepEqual(botAudioMismatchFields(audio(30),short),['duration']);
 const actual=await parsedWavDuration(30);
 assert.equal(actual,30);
 assert.equal(expectedAudioDurationMismatch(short,actual),true);
 assert.deepEqual(matchingSongRows([audio(36)],short),[audio(36)]);
 assert.deepEqual(matchingSongRows([audio(60)],{...target,durationSeconds:75}),[audio(60)]);
});

test('T51 known bot duration beats file inspection and breaks literal versus collaborator matches by proximity',()=>{
 const unknown=audio(0);
 const literal=audio(111,{rowRef:'literal'});
 const credited=audio(100,{rowRef:'credited',title:'Own song (feat. Guest)',performer:'Own Artist'});
 assert.deepEqual(matchingSongRows([unknown,literal],target),[literal,unknown]);
 assert.deepEqual(matchingSongRows([literal,unknown,credited],target),[credited,literal,unknown]);
 const tied={...literal,durationSeconds:100};
 assert.deepEqual(matchingSongRows([credited,tied],target),[tied,credited]);
});

test('T51 import worker retains credited alias evidence and rejects an actual 111-second file',async()=>{
 const recordingTitle='Own song (Album Version) (feat. Guest)';
 const expected={...target,recordingTitle,sha256:'a'.repeat(64)};
 const admitted=copyWorkerRequest({version:2,type:'import',operationId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',file:new File(['own'],'own.wav'),expected});
 assert.ok(admitted?.type==='import');
 assert.equal(admitted.expected?.recordingTitle,recordingTitle);
 assert.equal(expectedAudioDurationMismatch(expected,105),false);
 const actual=await parsedWavDuration(111);
 assert.equal(actual,111);
 assert.equal(expectedAudioDurationMismatch(admitted.expected!,actual),true);
});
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
