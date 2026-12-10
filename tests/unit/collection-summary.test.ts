import {test} from 'node:test';
import assert from 'node:assert/strict';
import {collectionSummary} from '../../src/library/collection-summary.ts';
import {PROGRESSIVE_ROW_STEP,progressiveLimit} from '../../src/library/progressive-rows.ts';

test('T60 E1: summary shows each part only when it makes sense',()=>{
 assert.equal(collectionSummary(12,2880,5),'12 canciones · 48 min · 5 descargadas');
 assert.equal(collectionSummary(1,200,1),'1 canción · 3 min · 1 descargada');
 assert.equal(collectionSummary(3,null,0),'3 canciones');
 assert.equal(collectionSummary(3,null,null),'3 canciones');
 assert.equal(collectionSummary(0,0,0),'0 canciones');
 assert.equal(collectionSummary(20,7260,20),'20 canciones · 2 h 1 min · 20 descargadas');
 assert.equal(collectionSummary(2,45,0),'2 canciones · 45 s');
});

test('T60 E2: progressive rows start at 60, grow by 60 and never exceed the total',()=>{
 assert.equal(PROGRESSIVE_ROW_STEP,60);
 assert.equal(progressiveLimit(2000,60),60);
 assert.equal(progressiveLimit(2000,120),120);
 assert.equal(progressiveLimit(45,60),45);
 assert.equal(progressiveLimit(0,60),0);
 assert.equal(progressiveLimit(2000,2100),2000);
 assert.equal(progressiveLimit(500,Number.NaN),60);
});
