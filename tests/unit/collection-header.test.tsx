import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {register} from 'node:module';
// The header imports its stylesheet; unit tests only need the markup.
register('data:text/javascript,'+encodeURIComponent("export async function load(url,context,next){if(url.endsWith('.css'))return {format:'module',source:'export default {}',shortCircuit:true};return next(url,context);}"));
const {CollectionHeader}=await import('../../src/ui/CollectionHeader');
type CollectionHeaderProps=React.ComponentProps<typeof CollectionHeader>;

const base:CollectionHeaderProps={title:'Álbum',kind:'Álbum',noun:'álbum',count:3,duration:null,artwork:null,playing:false,canPlay:true,busy:false,onPlay:()=>{},shuffle:false,canShuffle:true,onShuffle:()=>{},download:null,options:null};
test('R2-7: no song count while the catalog has not answered (never "0 canciones")',()=>{
 const loading=renderToStaticMarkup(<CollectionHeader {...base} count={null}/>);
 assert.doesNotMatch(loading,/canciones|canción|collection-header__meta/);
 assert.match(renderToStaticMarkup(<CollectionHeader {...base} count={3}/>),/3 canciones/);
 assert.match(renderToStaticMarkup(<CollectionHeader {...base} count={0}/>),/0 canciones/);
});
test('R2-7: play and shuffle are left out, not shown disabled, when they cannot work',()=>{
 const hidden=renderToStaticMarkup(<CollectionHeader {...base} hidePlayback/>);
 assert.doesNotMatch(hidden,/collection-play|collection-shuffle/);
 const shown=renderToStaticMarkup(<CollectionHeader {...base}/>);
 assert.match(shown,/collection-play/);assert.match(shown,/collection-shuffle/);
});
