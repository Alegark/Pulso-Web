import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {build,preview} from 'vite';
import tailwindcss from '@tailwindcss/vite';
import {chromium,webkit} from 'playwright-core';
import {createTestWorkspace} from './test-workspace.mjs';
import {installRequiredAccountFixture} from './required-account-fixture.mjs';

const accountId='11111111-1111-4111-8111-111111111111';
const title='Te Llevo para Que Me Lleves',artist='Gustavo Cerati';
const track={id:'00000001-1111-4111-8111-111111111111',title,artist,album:null,duration:240,favorite:false,inLibrary:false,
 createdAt:'2026-11-17T00:00:00Z',localAlbum:null,catalog:{source:'spotify',id:'spotify:0000000000000000000001',title,artist,album:null,duration:240}};
const playlist={id:'00000002-1111-4111-8111-111111111111',name:'T45 synthetic',entries:[{id:'00000003-1111-4111-8111-111111111111',trackId:track.id}]};
const key=JSON.stringify([track.id,null,null,title,artist,null,240,track.catalog.id]),artworkKey='provider:'+key;
const song=(collectionId,collectionName,trackName=title)=>({wrapperType:'track',kind:'song',trackName,artistName:artist,
 collectionArtistName:artist,collectionName,collectionId,trackId:collectionId+50,discNumber:1,trackNumber:1,trackTimeMillis:240000,
 releaseDate:'1993-11-01',artworkUrl100:`https://is1-ssl.mzstatic.com/image/thumb/v80/${collectionId}/100x100bb.png`});
const songs=[song(997813556,'Infinito'),song(50,'Otro álbum','Otro tema'),song(325221745,'Amor Amarillo')];
const dates=[
 {wrapperType:'collection',collectionId:997813556,releaseDate:'2015-06-02',copyright:'℗ esta Compilación'},
 {wrapperType:'collection',collectionId:325221745,releaseDate:'1993-11-01'},
];
const reply=(route,results)=>route.fulfill({json:{resultCount:results.length,results}});
const png=await readFile('public/icons/pulso-192.png');
const oldPng=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==','base64');
const oldSha=createHash('sha256').update(oldPng).digest('hex');
const workspace=await createTestWorkspace('v80-original-album'),site=resolve(workspace.dir,'bundle');
let server;
try{
 await build({configFile:false,plugins:[tailwindcss()],logLevel:'error',build:{outDir:site}});
 server=await preview({configFile:false,logLevel:'error',build:{outDir:site},preview:{host:'127.0.0.1',port:0,strictPort:true}});
 const origin=`http://127.0.0.1:${server.httpServer.address().port}`;
 for(const [engine,launcher] of [['chromium',chromium],['webkit',webkit]]){
  const browser=await launcher.launch({headless:true,...(engine==='chromium'?{executablePath:'/usr/bin/chromium',chromiumSandbox:true}:{})});
  try{
   const context=await browser.newContext({serviceWorkers:'block'});
   const external=[],metadata=[],images=[],errors=[];
   await context.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin===origin)return route.fallback();
    if(url.hostname==='lrclib.net')return route.fulfill({json:[],headers:{'access-control-allow-origin':'*'}});
    external.push(url.origin);return route.abort();
   });
   await installRequiredAccountFixture(context,origin);
   let populated=false;
   await context.route(origin+'/api/account-library',route=>route.fulfill({json:{accountId,revision:populated?2:1,
    document:{version:1,tracks:populated?[track]:[],playlists:populated?[playlist]:[]}}}));
   await context.route(origin+'/seed',route=>route.fulfill({contentType:'text/html',body:'<title>T45 synthetic</title>'}));
   await context.route(origin+'/telegram-config.json',route=>route.fulfill({json:{}}));
   await context.route(origin+'/catalog-config.json',route=>route.fulfill({json:{version:1,itunes:true,artwork:true}}));
   await context.route(origin+'/catalog/itunes/**',route=>{
    const url=new URL(route.request().url());metadata.push(url.pathname+url.search);
    if(url.pathname.endsWith('/lookup'))return reply(route,dates);
    return reply(route,url.searchParams.get('entity')==='song'?songs:[]);
   });
   await context.route(origin+'/catalog/artwork**',route=>{
    images.push(new URL(route.request().url()).searchParams.get('u'));
    return route.fulfill({body:png,contentType:'image/png'});
   });
   const page=await context.newPage();
   page.on('pageerror',error=>errors.push(error.message));
   await page.goto(origin+'/seed');
   await page.evaluate(async id=>{
    localStorage.setItem('pulso:setup:v1:'+id,'complete');
    const db=await new Promise((resolve,reject)=>{
     const request=indexedDB.open('pulso-web-telegram-session-v1',1);
     request.onupgradeneeded=()=>request.result.createObjectStore('authorization');
     request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
    });
    try{
     await new Promise((resolve,reject)=>{
      const tx=db.transaction('authorization','readwrite');
      tx.objectStore('authorization').put('TESTONLY_OFFLINE_SETUP','session');tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
     });
    }finally{db.close();}
   },accountId);
   await page.goto(origin);
   await page.getByRole('button',{name:'Buscar',exact:true}).first().click();
   const input=page.getByLabel('Canción, álbum o artista',{exact:true});
   await input.fill(title);await input.press('Enter');
   const row=page.locator('[data-suggestion-id="itunes:325221745:1:1:325221795"]');
   await row.getByText(/Amor Amarillo/).waitFor();
   assert.equal(await page.locator('[data-suggestion-id^="itunes:997813556:"]').count(),0);
   await page.waitForFunction(selector=>{const image=document.querySelector(selector+' img');return image?.complete&&image.naturalWidth>0;},'[data-suggestion-id="itunes:325221745:1:1:325221795"]');
   assert.ok(images.some(url=>url?.includes('/325221745/')));
   const lookups=()=>metadata.filter(url=>url.includes('/lookup')).map(url=>new URL(url,origin).searchParams.get('id'));
   assert.deepEqual(lookups(),['997813556,325221745']);
   console.log(`${engine}: T45-B1 Buscar PASS`);

   await page.evaluate(async({accountId,key,artworkKey,png,sha256})=>{
    const bytes=Uint8Array.from(atob(png),char=>char.charCodeAt(0)).buffer;
    const db=await new Promise((resolve,reject)=>{
     const request=indexedDB.open('pulso-web-cache-v1');request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
    });
    try{
     await new Promise((resolve,reject)=>{
      const tx=db.transaction(['artwork','meta'],'readwrite'),now=Date.now();
      tx.objectStore('artwork').put({version:1,accountId,artworkKey,providerKey:key,album:'Infinito',bytes,mime:'image/png',
       width:1,height:1,sha256,byteLength:bytes.byteLength,fetchedAt:now,lastAccessedAt:now});
      tx.objectStore('meta').put({accountId,artworkCount:1,artworkBytes:bytes.byteLength,providerCount:1});
      tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
     });
    }finally{db.close();}
   },{accountId,key,artworkKey,png:oldPng.toString('base64'),sha256:oldSha});
   populated=true;
   metadata.length=0;
   images.length=0;
   await page.reload();
   await page.locator('.home-playlists button').filter({hasText:playlist.name}).waitFor();
   await page.waitForFunction(async({accountId,key,artworkKey,oldSha})=>{
    const db=await new Promise(resolve=>{const request=indexedDB.open('pulso-web-cache-v1');request.onsuccess=()=>resolve(request.result);});
    try{
     const tx=db.transaction(['artwork','meta'],'readonly');
     const read=request=>new Promise(resolve=>{request.onsuccess=()=>resolve(request.result);});
     const [cover,meta]=await Promise.all([read(tx.objectStore('artwork').get([accountId,artworkKey])),read(tx.objectStore('meta').get(accountId))]);
     const mark=meta?.providerMisses?.get('compilation:'+key);
     return cover?.album==='Amor Amarillo'&&cover.sha256!==oldSha&&mark?.until===Number.MAX_SAFE_INTEGER&&mark.signature.startsWith('v3:');
    }finally{db.close();}
   },{accountId,key,artworkKey,oldSha},{timeout:25000});
   assert.deepEqual(lookups(),['997813556,325221745']);
   assert.equal(metadata.length,2);
   assert.ok(images.some(url=>url?.includes('/325221745/')));
   metadata.length=0;
   await page.reload();
   await page.locator('.home-playlists button').filter({hasText:playlist.name}).waitFor();
   await page.waitForTimeout(6000);
   assert.deepEqual(metadata,[]);
   assert.deepEqual(errors,[]);
   assert.deepEqual(external,[]);
   console.log(`${engine}: T45-B2 T26 y recarga PASS`);
  }finally{await browser.close();}
 }
}finally{
 if(server)await new Promise(resolve=>server.httpServer.close(resolve));
 await workspace.cleanup();
}
