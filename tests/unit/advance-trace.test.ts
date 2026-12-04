import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createAdvanceTrace,type AdvanceTrace} from '../../src/playback/advance-trace';

test('B06 traza local optativa, persistente, acotada y con códigos cerrados',()=>{
 let value:string|null=null;
 const storage={getItem:()=>value,setItem:(_key:string,text:string)=>{value=text;},removeItem:()=>{value=null;}};
 const trace=createAdvanceTrace(storage);
 trace.record('visible');assert.equal(value,null);
 trace.setEnabled(true);
 for(let n=0;n<100;n++)trace.record('ended');
 (trace.record as (code:string,ms?:number)=>void)('private track title');
 const record:AdvanceTrace=trace.record;
 record('playing-after-ended',42.4);record('pagehide-persisted');
 const reopened=createAdvanceTrace(storage),entries=reopened.getSnapshot();
 assert.equal(entries.length,64);assert.deepEqual(entries.slice(-2),[['playing-after-ended',42],['pagehide-persisted']]);
 assert.doesNotMatch(value??'',/private track title/);assert.equal(reopened.enabled,false);
 reopened.clear();assert.equal(value,null);
});
