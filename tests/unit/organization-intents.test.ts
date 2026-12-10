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

// R2-3: the queue survives a reload, per account, with a time limit.
import {ORGANIZATION_INTENT_MAX_AGE_MS,readStoredIntents,writeStoredIntents} from '../../src/library/organization-intents.ts';
const memory=()=>{const map=new Map<string,string>();return {getItem:(k:string)=>map.get(k)??null,setItem:(k:string,v:string)=>{map.set(k,v);},removeItem:(k:string)=>{map.delete(k);},map};};
test('R2-3: save, reload and apply: the restored queue replays with the live revision',async()=>{
 const storage=memory(),now=1_000_000;
 const first=new OrganizationIntentQueue();
 first.onPersist=items=>writeStoredIntents('acct-1',items,storage);
 first.enqueue('c1',fav('t1',true),now);first.enqueue('c1',{kind:'playlist-add',playlistId:'p',trackId:'t1'},now+1);first.enqueue('c1',fav('t1',false),now+2);
 assert.equal(storage.map.size,1);
 // "Reload": a new queue, a new context string, the saved copy of the same account.
 const second=new OrganizationIntentQueue();
 second.bind('c2');second.restore('c2',readStoredIntents('acct-1',now+10,storage));
 assert.deepEqual(second.snapshot(),[fav('t1',false),{kind:'playlist-add',playlistId:'p',trackId:'t1'}]);
 const ran:OrganizationIntent[]=[];
 second.onPersist=items=>writeStoredIntents('acct-1',items,storage);
 await second.drain('c2',async intent=>{ran.push(intent);return true;});
 assert.deepEqual(ran,[fav('t1',false),{kind:'playlist-add',playlistId:'p',trackId:'t1'}]);
 assert.equal(storage.map.size,0,'applied actions leave no saved copy');
});
test('R2-3: another account never inherits the saved queue',()=>{
 const storage=memory();
 writeStoredIntents('acct-1',[{intent:fav('t1',true),at:5}],storage);
 assert.deepEqual(readStoredIntents('acct-2',10,storage),[]);
 assert.equal(readStoredIntents('acct-1',10,storage).length,1);
});
test('R2-3: actions older than the limit are dropped, in storage and in memory; junk is ignored',()=>{
 const storage=memory(),now=ORGANIZATION_INTENT_MAX_AGE_MS*3;
 writeStoredIntents('a',[{intent:fav('old',true),at:now-ORGANIZATION_INTENT_MAX_AGE_MS-1},{intent:fav('new',true),at:now-1000}],storage);
 assert.deepEqual(readStoredIntents('a',now,storage).map(i=>i.intent),[fav('new',true)]);
 storage.setItem('pulso:organization-intents:v1:b','{not json');assert.deepEqual(readStoredIntents('b',now,storage),[]);
 storage.setItem('pulso:organization-intents:v1:c',JSON.stringify({version:1,items:[{intent:{kind:'theme',value:'<script>'},at:now},{intent:{kind:'favorite',trackId:3,value:true},at:now}]}));
 assert.deepEqual(readStoredIntents('c',now,storage),[]);
 const queue=new OrganizationIntentQueue();
 queue.enqueue('x',fav('stale',true),0);queue.enqueue('x',fav('fresh',true),now);
 assert.deepEqual(queue.expire(now).map(i=>i.kind==='favorite'?i.trackId:''),['stale']);
 assert.deepEqual(queue.snapshot(),[fav('fresh',true)]);
});
test('R2-3: a storage that throws never breaks the queue',()=>{
 const broken={getItem(){throw new Error('denied');},setItem(){throw new Error('denied');},removeItem(){throw new Error('denied');}};
 assert.doesNotThrow(()=>writeStoredIntents('a',[{intent:fav('t',true),at:1}],broken));
 assert.deepEqual(readStoredIntents('a',2,broken),[]);
});

// R2-2: a favorite queued for the song being imported must not be lost to a revision that moved.
import {applyWithLiveRevision,enqueueRebinding} from '../../src/library/organization-intents.ts';
test('R2-2: a write that aborts on a moved revision is retried once with the live revision',async()=>{
 const record={revision:4,favorite:false};
 const writes:number[]=[];
 // The first write carries a stale revision (the import attached its audio meanwhile): it aborts silently.
 let importAttached=false;
 const write=async(item:{revision:number})=>{
  writes.push(item.revision);
  if(!importAttached){importAttached=true;record.revision=5;return;}
  if(item.revision===record.revision){record.revision++;record.favorite=true;}
 };
 const ok=await applyWithLiveRevision(async()=>({...record}),item=>item.favorite,write,()=>true);
 assert.equal(ok,true);assert.deepEqual(writes,[4,5]);assert.equal(record.favorite,true);
});
test('R2-2: nothing is written when the wanted state already holds or the record is gone; a stale context stops it',async()=>{
 const writes:number[]=[];
 assert.equal(await applyWithLiveRevision(async()=>({revision:1,favorite:true}),i=>i.favorite,async i=>{writes.push(i.revision);},()=>true),true);
 assert.equal(await applyWithLiveRevision(async()=>undefined,()=>false,async()=>{writes.push(0);},()=>true),true);
 assert.equal(await applyWithLiveRevision(async()=>({revision:1,favorite:false}),i=>i.favorite,async i=>{writes.push(i.revision);},()=>false),false);
 assert.deepEqual(writes,[]);
});
test('R2-2: it gives up after the retry and reports that the state does not hold',async()=>{
 let writes=0;
 assert.equal(await applyWithLiveRevision(async()=>({revision:1,favorite:false}),i=>i.favorite,async()=>{writes++;},()=>true),false);
 assert.equal(writes,2);
});
test('R2-6: switching account cancels the queue and the new account starts empty',()=>{
 const queue=new OrganizationIntentQueue();let changes=0;queue.subscribe(()=>changes++);
 queue.enqueue('acct-1:ctx',fav('t1',true));queue.enqueue('acct-1:ctx',{kind:'theme',value:'dark'});
 queue.cancel();
 assert.equal(queue.size,0);assert.equal(queue.pendingFavorite('t1'),undefined);assert.equal(queue.pendingTheme(),undefined);
 assert.equal(queue.enqueue('acct-2:ctx',fav('t2',true)),'stale','an action for the old context is refused after the switch is bound');
 assert.equal(queue.bind('acct-2:ctx'),false);
 assert.equal(queue.enqueue('acct-2:ctx',fav('t2',true)),'queued');
 assert.ok(changes>=3);
});
test('R2-10: a cancelled or rebound queue reports what it dropped, so a half-applied theme can be undone',()=>{
 const queue=new OrganizationIntentQueue();const seen:string[][]=[];
 queue.onDrop=dropped=>seen.push(dropped.map(item=>item.intent.kind));
 queue.enqueue('a',{kind:'theme',value:'dark'});queue.enqueue('a',fav('t1',true));
 queue.cancel();
 queue.enqueue('a',{kind:'theme',value:'light'});
 assert.equal(queue.bind('b'),true);
 assert.equal(queue.bind('b'),false);queue.cancel();
 assert.deepEqual(seen,[['theme','favorite'],['theme']]);
});

test('v91 R3: a write that REJECTS on a moved revision (as editTrack does) is retried with the live revision',async()=>{
 const record={revision:4,favorite:false};const writes:number[]=[];let attached=false;
 const write=async(item:{revision:number})=>{
  writes.push(item.revision);
  if(!attached){attached=true;record.revision=5;throw new Error('La transacción se canceló.');}
  if(item.revision===record.revision){record.revision++;record.favorite=true;}
 };
 assert.equal(await applyWithLiveRevision(async()=>({...record}),i=>i.favorite,write,()=>true),true);
 assert.deepEqual(writes,[4,5]);assert.equal(record.favorite,true);
});
test('v91 R3: when the second write is rejected too the action is discarded (false), without throwing',async()=>{
 let writes=0;
 assert.equal(await applyWithLiveRevision(async()=>({revision:1,favorite:false}),i=>i.favorite,async()=>{writes++;throw new Error('abort');},()=>true),false);
 assert.equal(writes,2);
});
test('v91 R3: a stale context after a rejected write returns false without retrying',async()=>{
 let writes=0,live=true;
 assert.equal(await applyWithLiveRevision(async()=>({revision:1,favorite:false}),i=>i.favorite,async()=>{writes++;live=false;throw new Error('abort');},()=>live),false);
 assert.equal(writes,1);
});
test('v91 R3: rebinding after a stale result keeps the earlier saved actions',()=>{
 const data=new Map<string,string>();
 const storage={getItem:(k:string)=>data.get(k)??null,setItem:(k:string,v:string)=>{data.set(k,v);},removeItem:(k:string)=>{data.delete(k);}};
 const queue=new OrganizationIntentQueue();
 queue.onPersist=items=>writeStoredIntents('acct',items,storage);
 queue.onDrop=dropped=>writeStoredIntents('acct',dropped,storage);
 queue.enqueue('ctx-1',fav('t1',true));queue.enqueue('ctx-1',fav('t2',false));
 assert.equal(queue.enqueue('ctx-2',fav('t3',true)),'stale');
 const result=enqueueRebinding(queue,'ctx-2',fav('t3',true),()=>readStoredIntents('acct',Date.now(),storage));
 assert.equal(result,'queued');
 assert.deepEqual(queue.snapshot().map(i=>i.kind==='favorite'?i.trackId:''),['t1','t2','t3']);
 const saved=readStoredIntents('acct',Date.now(),storage);
 assert.deepEqual(saved.map(i=>i.intent.kind==='favorite'?i.intent.trackId:''),['t1','t2','t3']);
});
