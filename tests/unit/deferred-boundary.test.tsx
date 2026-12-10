import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
const {DeferredBoundary,Deferred,deferred,preloadDeferred}=await import('../../src/ui/deferred');

test('T58 R2 a failed deferred chunk leaves an empty slot, not an unmounted app',()=>{
 assert.deepEqual(DeferredBoundary.getDerivedStateFromError(),{failed:true});
 const boundary=new DeferredBoundary({children:<b>x</b>});
 assert.ok(boundary.render());
 boundary.state={failed:true};
 assert.equal(boundary.render(),null);
 assert.equal(renderToStaticMarkup(<div><Deferred><i>ok</i></Deferred></div>),'<div><i>ok</i></div>');
});
test('T58 R2 idle preload fetches every registered chunk and swallows failures',async()=>{
 let loaded=0;
 deferred(()=>{loaded++;return Promise.reject(new Error('offline'));});
 deferred(()=>{loaded++;return Promise.resolve({default:(()=>null) as React.ComponentType});});
 const unhandled:unknown[]=[];const on=(e:unknown)=>unhandled.push(e);process.on('unhandledRejection',on);
 preloadDeferred();await new Promise(r=>setTimeout(r,20));process.off('unhandledRejection',on);
 assert.equal(loaded,2);assert.equal(unhandled.length,0);
});
test('v91 R3 a failed TelegramPanel chunk reports the failure so the caller can free the app',()=>{
 let freed=0;
 const boundary=new DeferredBoundary({children:null,onFail:()=>{freed++;}});
 boundary.componentDidCatch();
 assert.equal(freed,1);
 // A caller that throws from onFail must not break the boundary.
 new DeferredBoundary({children:null,onFail:()=>{throw new Error('x');}}).componentDidCatch();
 assert.equal(renderToStaticMarkup(<div><Deferred onFail={()=>{}}><i>ok</i></Deferred></div>),'<div><i>ok</i></div>');
});
