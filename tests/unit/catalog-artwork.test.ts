import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {searchArtwork,songArtwork,catalogArtwork} from '../../src/library/catalog-artwork';
const row={wrapperType:'track',kind:'song',trackName:'Song',artistName:'Artist',collectionName:'Album',collectionId:7,trackTimeMillis:100000,artworkUrl100:'https://is1-ssl.mzstatic.com/a.jpg'};
const q={title:'Song',artist:'Artist',album:'Album',durationSeconds:100};
test('one search result batch serves multiple strict matches without guessing editions',async()=>{
 const original=globalThis.fetch;let calls=0;
 globalThis.fetch=async()=>{calls++;return Response.json({resultCount:1,results:[row]});};
 try{const data=await searchArtwork('Song Artist',new AbortController().signal);assert.equal(songArtwork(data,q),row.artworkUrl100);assert.equal(songArtwork(data,{...q,title:'Other'}),null);assert.equal(songArtwork({resultCount:50,results:Array(50).fill(row)},q),row.artworkUrl100);assert.equal(songArtwork({resultCount:200,results:Array(200).fill(row)},q),row.artworkUrl100);assert.equal(songArtwork({resultCount:2,results:[row,{...row,collectionId:8}]},q),row.artworkUrl100);assert.equal(calls,1);assert.equal(await searchArtwork('Song Artist',new AbortController().signal),data);assert.equal(calls,1);}finally{globalThis.fetch=original;}
});
test('invalid or cancelled requests do not contact image or catalog hosts',async()=>{
 const original=globalThis.fetch;let calls=0;globalThis.fetch=async()=>{calls++;throw Error('unexpected');};
 try{const abort=new AbortController();abort.abort();assert.equal(await searchArtwork('another search',abort.signal),null);assert.equal(await catalogArtwork('https://evil.example/image.jpg'),null);assert.equal(calls,0);}finally{globalThis.fetch=original;}
});

test('V75-U7 · transporte de imágenes limita concurrencia a dos',async()=>{
 const original=globalThis.fetch;let active=0,maxActive=0,started=0;const releases:(()=>void)[]=[];
 globalThis.fetch=async()=>{
  started++;active++;maxActive=Math.max(maxActive,active);
  return new Promise<Response>(resolve=>releases.push(()=>{active--;resolve(new Response('not found',{status:404,headers:{'content-type':'text/plain'}}));}));
 };
 const cache=await import('../../src/library/player-artwork-cache').then(m=>new m.PlayerArtworkCache());
 const jobs=Array.from({length:7},(_,i)=>catalogArtwork(`https://is1-ssl.mzstatic.com/v75/${i}.png`,cache));
 async function untilStarted(count:number){for(let i=0;i<200&&started<count;i++)await new Promise(resolve=>setImmediate(resolve));}
 try{
  await untilStarted(2);assert.equal(started,2);assert.equal(maxActive,2);
  while(started<7||releases.length){
   const finish=releases.shift();if(finish)finish();
   await untilStarted(Math.min(7,started+1));
   if(started>=7&&!releases.length)break;
  }
  await Promise.all(jobs);assert.equal(maxActive,2);assert.equal(started,7);
 }finally{for(const finish of releases)finish();cache.retire();globalThis.fetch=original;}
});
