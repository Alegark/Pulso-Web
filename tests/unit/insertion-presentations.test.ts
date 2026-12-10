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
test('T58 R2 P6 la presentacion no se borra en failed porque puede llegar uncertain despues',async()=>{
 const {endsInsertionPresentation}=await import('../../src/playback/insertion-presentations');
 assert.equal(endsInsertionPresentation('failed'),false);assert.equal(endsInsertionPresentation('inserted'),false);
 for(const phase of ['cancelled','uncertain'])assert.equal(endsInsertionPresentation(phase),true);
 for(const phase of ['queued','preparing','settling'])assert.equal(endsInsertionPresentation(phase),false);
});
