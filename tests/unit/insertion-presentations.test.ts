import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createInsertionPresentations,INSERTION_PRESENTATION_LIMIT} from '../../src/playback/insertion-presentations';
test('insertion presentations are capped and removable',()=>{
 const map=createInsertionPresentations();
 for(let i=0;i<200;i++)map.set(`intent-${i}`,()=>true);
 assert.equal(INSERTION_PRESENTATION_LIMIT,64);assert.equal(map.size,64);
 assert.equal(map.has('intent-135'),false);assert.equal(map.has('intent-136'),true);assert.equal(map.has('intent-199'),true);
 map.delete('intent-199');assert.equal(map.size,63);assert.equal(map.get('intent-199'),undefined);
});
