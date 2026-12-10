import {test} from 'node:test';
import assert from 'node:assert/strict';
import {MAX_ORGANIZATION_INTENTS,OrganizationIntentQueue,type OrganizationIntent} from '../../src/library/organization-intents.ts';

const fav=(trackId:string,value:boolean):OrganizationIntent=>({kind:'favorite',trackId,value});

test('T60 E3: repeated actions merge into the final state, in place',()=>{
 const queue=new OrganizationIntentQueue();
 assert.equal(queue.enqueue('a',fav('t1',true)),'queued');
 assert.equal(queue.enqueue('a',fav('t2',true)),'queued');
 assert.equal(queue.enqueue('a',fav('t1',false)),'merged');
 assert.deepEqual(queue.snapshot(),[fav('t1',false),fav('t2',true)]);
 assert.equal(queue.pendingFavorite('t1'),false);
 assert.equal(queue.enqueue('a',{kind:'theme',value:'dark'}),'queued');
 assert.equal(queue.enqueue('a',{kind:'theme',value:'light'}),'merged');
 assert.equal(queue.pendingTheme(),'light');
 queue.enqueue('a',{kind:'playlist-add',playlistId:'p',trackId:'t1'});
 assert.equal(queue.enqueue('a',{kind:'playlist-add',playlistId:'p',trackId:'t1'}),'merged');
 assert.equal(queue.enqueue('a',{kind:'playlist-add',playlistId:'q',trackId:'t1'}),'queued');
 assert.equal(queue.size,5);
});

test('T60 E3: drain replays in order and runs the final state once',async()=>{
 const queue=new OrganizationIntentQueue(),ran:OrganizationIntent[]=[];
 queue.enqueue('a',fav('t1',true));queue.enqueue('a',{kind:'theme',value:'dark'});queue.enqueue('a',fav('t1',false));
 await queue.drain('a',async intent=>{ran.push(intent);return true;});
 assert.deepEqual(ran,[fav('t1',false),{kind:'theme',value:'dark'}]);
 assert.equal(queue.size,0);
});

test('T60 E3: a refused write keeps the action queued and stops draining',async()=>{
 const queue=new OrganizationIntentQueue();let calls=0;
 queue.enqueue('a',fav('t1',true));queue.enqueue('a',fav('t2',true));
 await queue.drain('a',async()=>{calls++;return false;});
 assert.equal(calls,1);assert.equal(queue.size,2);
 await queue.drain('a',async()=>{calls++;return true;});
 assert.equal(queue.size,0);
});

test('T60 E3: an action replaced while it runs is not lost',async()=>{
 const queue=new OrganizationIntentQueue(),ran:boolean[]=[];
 queue.enqueue('a',fav('t1',true));
 await queue.drain('a',async intent=>{
  if(intent.kind==='favorite'){ran.push(intent.value);if(ran.length===1)queue.enqueue('a',fav('t1',false));}
  return true;
 });
 assert.deepEqual(ran,[true,false]);assert.equal(queue.size,0);
});

test('T60 E3: at most 50 distinct actions; merging is still allowed when full',()=>{
 const queue=new OrganizationIntentQueue();
 for(let i=0;i<MAX_ORGANIZATION_INTENTS;i++)assert.equal(queue.enqueue('a',fav(`t${i}`,true)),'queued');
 assert.equal(queue.enqueue('a',fav('extra',true)),'full');
 assert.equal(queue.size,MAX_ORGANIZATION_INTENTS);
 assert.equal(queue.enqueue('a',fav('t3',false)),'merged');
 assert.equal(queue.pendingFavorite('t3'),false);
});

test('T60 E3: a different account or context cancels the queue, even mid-drain',async()=>{
 const queue=new OrganizationIntentQueue();let notified=0;queue.subscribe(()=>notified++);
 queue.enqueue('account-1',fav('t1',true));queue.enqueue('account-1',fav('t2',true));
 assert.equal(queue.bind('account-1'),false);
 assert.equal(queue.bind('account-2'),true);
 assert.equal(queue.size,0);assert.ok(notified>=3);
 assert.equal(queue.enqueue('account-1',fav('t3',true)),'stale');
 queue.enqueue('account-2',fav('t4',true));queue.enqueue('account-2',fav('t5',true));
 const ran:string[]=[];
 await queue.drain('account-2',async intent=>{ran.push((intent as {trackId:string}).trackId);queue.bind('account-3');return true;});
 assert.deepEqual(ran,['t4']);assert.equal(queue.size,0);
});
