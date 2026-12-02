import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createLibrarySync,type LibrarySyncHost} from '../../src/accounts/library-sync';
import type {AccountLibraryDocument} from '../../src/accounts/library-document.mjs';

const accountId='11111111-1111-4111-8111-111111111111';
const empty:AccountLibraryDocument={version:1,tracks:[],playlists:[]};
const local={...empty,playlists:[{id:accountId,name:'Local',entries:[]}]};
const response={accountId,revision:1,document:empty};

function fixture(overrides:Partial<LibrarySyncHost>={}){
 const events:string[]=[];
 const host:LibrarySyncHost={
  read:async()=>({document:empty,base:empty}),
  remote:async()=>response,
  save:async(id,revision,document)=>({accountId:id,revision,document}),
  apply:async()=>({changed:true,needsSync:false}),
  ready:()=>true,
  changed:()=>events.push('changed'),
  ...overrides,
 };
 const sync=createLibrarySync(host);
 sync.subscribe(()=>events.push(sync.getSnapshot()));
 sync.account(accountId);
 return {sync,events};
}

test('T46-U1 retains network responses and requeues when apply admission is blocked',async()=>{
 let ready=true,blockApply=false,reads=0,saves=0,applies=0;
 const {sync,events}=fixture({
  ready:()=>ready,
  read:async()=>({document:local,base:empty}),
  remote:async()=>{reads++;ready=false;return response;},
  save:async(_id,_revision,document)=>{
   assert.equal(ready,false);
   saves++;
   ready=!blockApply;
   return {...response,document};
  },
  apply:async(_id,_sent,_cloud,current)=>{
   assert.equal(current(),true);
   applies++;
   return true;
  },
 });
 try{
  await sync.sync();
  assert.deepEqual(events.slice(-2),['saved','changed']);
  blockApply=true;
  await sync.sync();
  assert.equal(sync.getSnapshot(),'idle');
  assert.deepEqual([reads,saves,applies],[2,2,1]);
  blockApply=false;
  ready=true;
  sync.nudge();
  await sync.sync();
  assert.deepEqual([reads,saves,applies],[3,3,2]);
 }finally{sync.dispose();}
});

test('T46-U2 publishes a committed change when readiness drops during apply',async()=>{
 let ready=true;
 const {sync,events}=fixture({
  ready:()=>ready,
  apply:async()=>{ready=false;return {changed:true,needsSync:false};},
 });
 try{
  await sync.sync();
  assert.deepEqual(events,['idle','syncing','saved','changed']);
 }finally{sync.dispose();}
});

test('T46-U3 ignores an apply result belonging to a previous account',async()=>{
 const {sync,events}=fixture({
  apply:async()=>{
   sync.account('22222222-2222-4222-8222-222222222222');
   return {changed:true,needsSync:false};
  },
 });
 try{
  await sync.sync();
  assert.deepEqual(events,['idle','syncing','idle']);
 }finally{sync.dispose();}
});

test('T46-U4 resumes a hidden startup once and ignores redundant nudges',async()=>{
 const previous=Object.getOwnPropertyDescriptor(globalThis,'document');
 const page={visibilityState:'hidden'};
 Object.defineProperty(globalThis,'document',{configurable:true,value:page});
 let gets=0;
 const {sync}=fixture({remote:async()=>{gets++;return response;}});
 try{
  sync.nudge();
  await new Promise(resolve=>setTimeout(resolve,750));
  assert.equal(gets,0);
  page.visibilityState='visible';
  sync.nudge();
  assert.equal(sync.getSnapshot(),'syncing');
  await sync.sync();
  assert.equal(sync.getSnapshot(),'saved');
  for(let i=0;i<5;i++)sync.nudge();
  assert.equal(gets,1);
 }finally{
  sync.dispose();
  if(previous)Object.defineProperty(globalThis,'document',previous);
  else Reflect.deleteProperty(globalThis,'document');
 }
});
