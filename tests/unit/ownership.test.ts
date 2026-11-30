import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Activity,Ownership} from '../../src/playback/ownership';
test('admission closes synchronously and includes pending operations through finally',()=>{
 const activity=new Activity();assert.equal(activity.begin(),null);activity.open();const token=activity.begin()!;
 assert.equal(activity.idle,false);activity.close();assert.equal(activity.begin(),null);assert.equal(token.current(),true);
 activity.reopen();assert.equal(token.current(),true);token.end();assert.equal(activity.idle,true);
});

test('B05 Web Lock interrumpido se vuelve a pedir una sola vez con ifAvailable',async t=>{
 const playback='pulso-web:local:playback',requests:boolean[]=[],losses:Array<()=>void>=[];
 let acquisitions=0;
 const locks={request(name:string,options:LockOptions|LockGrantedCallback<unknown>,handler?:LockGrantedCallback<unknown>){
  const callback=typeof options==='function'?options:handler!;
  const holding=Promise.resolve().then(()=>callback({name,mode:'exclusive'}));
  if(name!==playback)return holding;
  requests.push(typeof options==='object'&&options.ifAvailable===true);
  return Promise.race([holding,new Promise((_,reject)=>losses.push(()=>reject(new DOMException('lost','AbortError'))))]);
 }} as unknown as LockManager;
 t.mock.method(globalThis,'BroadcastChannel',function(){throw new Error('TESTONLY');});
 const control=new Ownership(()=>{},async()=>{acquisitions++;},locks);
 await control.acquire();assert.equal(control.owner,true);
 const prior=control.activity.scope();losses[0]();await new Promise<void>(resolve=>setImmediate(resolve));
 assert.equal(prior(),false);assert.equal(control.owner,true);assert.equal(acquisitions,2);
 losses[1]();await new Promise<void>(resolve=>setImmediate(resolve));
 assert.equal(control.owner,false);assert.deepEqual(requests,[true,true]);
});
test('uncertain outcomes gate release even with zero active operations',()=>{
 const activity=new Activity();activity.open();activity.block('backup',true);assert.equal(activity.count,0);assert.equal(activity.idle,false);
 activity.block('backup',false);assert.equal(activity.idle,true);
});
test('old tokens cannot become current after reacquisition or finish a new operation',()=>{
 const activity=new Activity();activity.open();const old=activity.begin()!;activity.invalidate();activity.open();const fresh=activity.begin()!;
 assert.equal(old.current(),false);old.end();old.end();assert.equal(activity.count,1);assert.equal(fresh.current(),true);fresh.end();assert.equal(activity.idle,true);
});
test('activity publishes changes to exposed state once',()=>{
 let updates=0;const activity=new Activity(()=>updates++);
 activity.open();activity.reopen();activity.block('a',false);
 assert.equal(updates,1);
 const token=activity.begin()!;
 activity.block('a',true);activity.block('a',true);activity.block('b',true);activity.block('a',false);
 assert.equal(updates,3);
 token.end();token.end();activity.block('b',false);activity.close();activity.close();
 assert.equal(updates,6);
});

test('B05 lock ocupado descarta la continuación antes de tomar control sin Play',async t=>{
 let occupied=true,continuation=true,plays=0;
 const locks={request(name:string,options:LockOptions|LockGrantedCallback<unknown>,handler?:LockGrantedCallback<unknown>){
  const callback=typeof options==='function'?options:handler!;
  return Promise.resolve().then(()=>callback(name==='pulso-web:local:playback'&&occupied?null:{name,mode:'exclusive'}));
 }} as unknown as LockManager;
 t.mock.method(globalThis,'BroadcastChannel',function(){throw new Error('TESTONLY');});
 const control=new Ownership(()=>{},async()=>{if(continuation)plays++;},locks,undefined,code=>{if(code==='lock-occupied')continuation=false;});
 await control.acquire();assert.equal(continuation,false);
 occupied=false;await control.useHere();assert.equal(control.owner,true);assert.equal(plays,0);
});
