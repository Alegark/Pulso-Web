import {test} from 'node:test';
import assert from 'node:assert/strict';
import {copyLibraryMembership,libraryMembershipKey,makeLibraryMembership} from '../../src/library/library-membership';
const id='123e4567-e89b-42d3-a456-426614174000';
test('membership is a closed data-only record',()=>{
 const record=makeLibraryMembership(id,false);assert.deepEqual(libraryMembershipKey(id),['library-membership',1,id]);assert.deepEqual(copyLibraryMembership(record,id),record);
 let invoked=false;const getter={version:1,trackId:id,get added(){invoked=true;return true;}};
 for(const value of [getter,{...record,extra:1},{...record,trackId:'bad'},{...record,added:0},null,[],Object.create(record)])assert.equal(copyLibraryMembership(value,id),null);
 assert.equal(invoked,false);assert.throws(()=>makeLibraryMembership('bad',true));assert.throws(()=>libraryMembershipKey('bad'));
});

// T58 P3: membership is read with a constant number of IndexedDB requests.
function fakeSettings(records:Map<string,unknown>){
 let requests=0;
 const answer=<T,>(value:T)=>{requests++;const req:{result?:T;onsuccess?:()=>void;onerror?:()=>void}={};queueMicrotask(()=>{req.result=value;req.onsuccess?.();});return req as unknown as IDBRequest<T>;};
 const keys=[...records.keys()].sort().map(id=>libraryMembershipKey(id));
 const store={getAllKeys:()=>answer(keys as IDBValidKey[]),getAll:()=>answer(keys.map(key=>records.get(key[2]))),
  get:(key:IDBValidKey)=>answer(records.get((key as unknown[])[2] as string)),getKey:(key:IDBValidKey)=>answer(records.has((key as unknown[])[2] as string)?key:undefined)};
 return {store,requests:()=>requests};
}
test('reading 1,000 memberships takes at most 3 requests and keeps the result',async()=>{
 (globalThis as {IDBKeyRange?:unknown}).IDBKeyRange??={bound:(lower:unknown,upper:unknown)=>({lower,upper})};
 const {readMembershipRecords}=await import('../../src/library/library-membership');
 const uid=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
 const ids=Array.from({length:1000},(_,i)=>uid(i));
 const records=new Map<string,unknown>();
 ids.forEach((id,i)=>{if(i%3===0)records.set(id,makeLibraryMembership(id,i%2===0&&i%5!==0));});
 const fake=fakeSettings(records);
 const result=await readMembershipRecords(fake.store as never,ids);
 const expected=new Set(ids.filter((id,i)=>!records.has(id)||(records.get(id) as {added:boolean}).added));
 assert.deepEqual([...result].sort(),[...expected].sort());
 assert.ok(fake.requests()<=3,`requests: ${fake.requests()}`);
 records.set(ids[3],{version:1,trackId:ids[3],added:'x'});
 await assert.rejects(readMembershipRecords(fakeSettings(records).store as never,ids));
});
