import test from 'node:test';
import assert from 'node:assert/strict';
import {chooseShuffleStart,collectionSignature,isCollectionCurrent,planInitialCollectionQueue,type CollectionSlot} from '../../src/playback/continuous-collection';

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
