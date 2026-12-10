import test from 'node:test';
import assert from 'node:assert/strict';
import {albumSelectionInLocalMode} from '../../src/library/album-local-mode';
test('v91 R3 an open album in local mode never leaves an empty view',()=>{
 assert.equal(albumSelectionInLocalMode(true),'close');
 assert.equal(albumSelectionInLocalMode(false),'local-tracks');
});
