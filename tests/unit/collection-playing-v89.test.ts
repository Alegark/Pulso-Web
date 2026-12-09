import test from 'node:test';
import assert from 'node:assert/strict';
import {chooseShuffleStart,collectionSignature,isCollectionCurrent,isCollectionPlaying,planInitialCollectionQueue,type CollectionSlot} from '../../src/playback/continuous-collection';

const slots:CollectionSlot[]=['a','b','c','d'].map(id=>({kind:'library-track',slotKey:'k'+id,trackId:id,title:id,artist:null}));
const marker=(queueEpoch=3,list=slots)=>({queueEpoch,signature:collectionSignature(list)});

test('B1: a playlist with a missing song is current while one of its songs plays',()=>{
 // The initial queue stops at the missing song, so the queue never equals the collection.
 const plan=planInitialCollectionQueue(slots,0,id=>id!=='c');
 assert.deepEqual(plan.queueTrackIds,['a','b']);
 assert.equal(isCollectionCurrent(marker(),3,slots,'b'),true);
 assert.equal(isCollectionCurrent(marker(),3,slots,'a'),true);
});

test('B1: another queue, another collection or a foreign song is not current',()=>{
 assert.equal(isCollectionCurrent(null,3,slots,'a'),false);
 assert.equal(isCollectionCurrent(marker(2),3,slots,'a'),false);
 assert.equal(isCollectionCurrent(marker(),3,slots,'zzz'),false);
 assert.equal(isCollectionCurrent(marker(),3,slots,null),false);
 assert.equal(isCollectionCurrent(marker(),3,slots.slice(1),'b'),false);
 assert.equal(isCollectionCurrent(marker(),3,[],'a'),false);
});

test('B2: shuffle starts at the song the generator picks, always the first in the base case',()=>{
 assert.equal(chooseShuffleStart(4,()=>0),0);
 assert.equal(chooseShuffleStart(4,()=>0.3),1);
 assert.equal(chooseShuffleStart(4,()=>0.6),2);
 assert.equal(chooseShuffleStart(4,()=>0.999),3);
 assert.equal(chooseShuffleStart(4,()=>1),3);
 assert.equal(chooseShuffleStart(1,()=>0.9),0);
 assert.equal(chooseShuffleStart(0,()=>0.9),0);
 const seen=new Set<number>();let step=0;for(let i=0;i<20;i++)seen.add(chooseShuffleStart(5,()=>(step++%5)/5+0.01));
 assert.ok(seen.size>1,'the first song is not always the first one');
});

test('R3-M1: two collections with the same songs in another order are never both playing',()=>{
 const slotsOf=(ids:string[])=>ids.map(id=>({kind:'library-track' as const,slotKey:'k'+id,trackId:id,title:id,artist:null}));
 const a=slotsOf(['a','b','c']),b=slotsOf(['c','b','a']);
 const playing=(m:ReturnType<typeof marker>|null,list:CollectionSlot[],queue:string[],current:string|null)=>isCollectionPlaying(m,3,list,list.map(s=>s.trackId!),queue,current);
 const live=marker(3,a);
 assert.equal(playing(live,a,['a','b','c'],'b'),true);
 assert.equal(playing(live,b,['a','b','c'],'b'),false,'B shows Play while A owns the queue');
 // After pressing Play on B its marker replaces A's.
 const liveB=marker(3,b);
 assert.equal(playing(liveB,b,['c','b','a'],'b'),true);
 assert.equal(playing(liveB,a,['c','b','a'],'b'),false);
});

test('R3-M1: after a reload only the collection with the same songs in the same order is current',()=>{
 const slotsOf=(ids:string[])=>ids.map(id=>({kind:'library-track' as const,slotKey:'k'+id,trackId:id,title:id,artist:null}));
 const a=slotsOf(['a','b','c']),b=slotsOf(['c','b','a']);
 const restored=(list:CollectionSlot[],queue:string[],current:string|null,m=null as ReturnType<typeof marker>|null)=>isCollectionPlaying(m,3,list,list.map(s=>s.trackId!),queue,current);
 assert.equal(restored(a,['a','b','c'],'b'),true);
 assert.equal(restored(b,['a','b','c'],'b'),false);
 assert.equal(restored(a,['a','b','c'],null),false);
 assert.equal(restored(a,['a','b','c'],'zzz'),false);
 assert.equal(restored(a,['a','b'],'a'),false);
 assert.equal(restored(a,['a','b','c'],'b',marker(2,a)),true,'a marker from an older epoch is not alive');
});
