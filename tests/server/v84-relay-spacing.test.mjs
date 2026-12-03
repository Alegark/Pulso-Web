import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createMusicBrainzRelay} from '../../deployment/cloudflare/musicbrainz-relay.mjs';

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

test('T49-S1 a recreated MusicBrainz relay respects the durable reservation after a slow checkpoint',async()=>{
 let now=10_000,initial={};
 const starts=[];
 const options={
  clock:()=>now,
  sleep:async ms=>{now+=ms;},
  checkpoint:async quota=>{if(!initial.last)now+=950;initial=quota;},
  fetcher:async()=>{starts.push(now);return Response.json({releases:[]});},
 };
 const path='/catalog/musicbrainz/search';
 await createMusicBrainzRelay(options).get(path,'term=first');
 await createMusicBrainzRelay({...options,initial}).get(path,'term=second');
 assert.equal(starts[0],10_950);
 assert.ok(starts[1]-starts[0]>=1_100,JSON.stringify(starts));
});
