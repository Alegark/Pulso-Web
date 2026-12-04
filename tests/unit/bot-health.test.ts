import test from 'node:test';
import assert from 'node:assert/strict';
import {createBotHealth} from '../../src/library/bot-health';

const slots=[{providerRef:'one'},{providerRef:'two'}];

for(const outcome of ['timeout','unsupported','identity-changed','limit','limit-attempt'] as const){
 test(`T53-U2: two ${outcome} outcomes delay Bot 1 for five minutes`,()=>{
  let now=1000;
  const health=createBotHealth(()=>now);
  health.observe('two',10,'success');
  health.observe('one',10,outcome);
  health.observe('one',10,'metadata-rejected');
  assert.deepEqual(health.order(slots),slots);
  health.observe('one',10,outcome);
  assert.deepEqual(health.order(slots),[slots[1],slots[0]]);
  now+=299_999;
  health.observe('one',10,'metadata-rejected');
  assert.deepEqual(health.order(slots),[slots[1],slots[0]]);
  now++;
  assert.deepEqual(health.order(slots),slots);
 });
}
