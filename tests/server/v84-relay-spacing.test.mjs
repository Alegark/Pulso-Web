import {test} from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {setTimeout as sleep} from 'node:timers/promises';
import {createMusicBrainzRelay} from '../../deployment/cloudflare/musicbrainz-relay.mjs';

const hook=registerHooks({
 resolve(specifier,context,next){
  if(specifier==='cloudflare:workers')return {url:'data:text/javascript,export class DurableObject {}',shortCircuit:true};
  return next(specifier,context);
 },
});
const {CatalogCoordinator}=await import('../../deployment/cloudflare/worker.mjs').finally(()=>hook.deregister());

test('T49-S1 spaces MusicBrainz fetch starts after a slow durable reservation',async()=>{
 let now=10_000;
 const reservations=[],starts=[];
 const relay=createMusicBrainzRelay({
  clock:()=>now,
  sleep:async ms=>{now+=ms;},
  checkpoint:async quota=>{
   reservations.push(quota.last);
   if(reservations.length===1)now+=950;
  },
  fetcher:async()=>{
   assert.equal(reservations.length,starts.length+1);
   starts.push(now);
   return Response.json({releases:[]});
  },
 });
 await Promise.all(['first','second'].map(term=>relay.get('/catalog/musicbrainz/search','term='+term)));
 assert.deepEqual(reservations,[20_000,22_050]);
 assert.deepEqual(starts,[10_950,12_050]);
});

test('T49-S1 a recreated MusicBrainz relay fetches successfully after a real 950 ms checkpoint',async()=>{
 let initial={};
 const starts=[];
 const options={
  timeout:1800,
  checkpoint:async quota=>{if(!initial.last)await sleep(950);initial=quota;},
  fetcher:async()=>{
   starts.push(Date.now());
   return Response.json({releases:[]});
  },
 };
 const request=(musicbrainz,term)=>CatalogCoordinator.prototype.fetch.call({musicbrainz},
  new Request('https://catalog.internal/catalog/musicbrainz/search?term='+term));
 const first=await request(createMusicBrainzRelay(options),'first');
 assert.equal(first.status,200);
 const second=await request(createMusicBrainzRelay({...options,initial}),'second');
 assert.equal(second.status,200);
 assert.deepEqual(await second.json(),{releases:[]});
 assert.equal(starts.length,2);
 assert.ok(starts[1]-starts[0]>=1_100,JSON.stringify(starts));
});
