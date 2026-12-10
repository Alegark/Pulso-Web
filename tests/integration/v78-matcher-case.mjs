// T43 partial browser test: matcher results, T26 persistence, and I1/I3.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {chromium,webkit} from 'playwright-core';
import {build} from 'vite';
import tailwindcss from '@tailwindcss/vite';
import {createTestWorkspace} from './test-workspace.mjs';
import {installRequiredAccountFixture} from './required-account-fixture.mjs';

const ws=await createTestWorkspace('v78-matcher'),site=resolve(ws.dir,'bundle');
const png=await readFile(resolve('public/icons/pulso-192.png'));
const rows=[
 {title:'Every Breath You Take',artist:'The Police',albums:['Greatest Hits','The Police (Remastered)','Synchronicity (Remastered 2003)'],chosen:'Synchronicity (Remastered 2003)'},
 {title:'Purple Rain',artist:'Prince',performer:'Prince & The Revolution',albums:['The Hits','Purple Rain'],chosen:'Purple Rain'},
 {title:'Starboy',artist:'The Weeknd',resultTitle:'Starboy (feat. Daft Punk)',albums:['The Highlights','Starboy'],chosen:'Starboy'},
 {title:'Dreams',artist:'Fleetwood Mac',albums:['The Very Best of Fleetwood Mac','Rumours'],chosen:'Rumours'},
];
const accountId='11111111-1111-4111-8111-111111111111';
const tracks=rows.map((r,i)=>({id:`0000000${i+1}-1111-4111-8111-111111111111`,title:r.title,artist:r.artist,album:null,duration:45,favorite:false,inLibrary:false,createdAt:'2026-11-17T00:00:00Z',localAlbum:null,catalog:{source:'spotify',id:`spotify:${String(i+1).padStart(22,'0')}`,title:r.title,artist:r.artist,album:null,duration:45}}));
const localTracks=[1,2].map(n=>({id:`0000000${n+5}-1111-4111-8111-111111111111`,title:`Local ${n}`,artist:'Artista local',album:'Álbum local',duration:45,favorite:false,inLibrary:true,createdAt:'2026-11-17T00:00:00Z',localAlbum:null,catalog:{source:'itunes',id:`itunes:777:1:${n}:10${n}`,title:`Local ${n}`,artist:'Artista local',album:'Álbum local',duration:45}}));
const document={version:1,tracks:[...tracks,...localTracks],playlists:[{id:'00000050-1111-4111-8111-111111111111',name:'T43 synthetic',entries:tracks.map((t,i)=>({id:`0000006${i}-1111-4111-8111-111111111111`,trackId:t.id}))}]};
const server=createServer(async(req,res)=>{try{const path=new URL(req.url,'http://localhost').pathname,file=resolve(site,'.'+(path==='/'?'/index.html':path));if(!file.startsWith(site+'/'))throw Error('path');const bytes=await readFile(file);res.writeHead(200,{'content-type':({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json'})[extname(file)]??'application/octet-stream','cache-control':'no-store'});res.end(bytes);}catch{res.writeHead(404);res.end();}});
try{
 await build({configFile:false,plugins:[tailwindcss()],logLevel:'error',build:{outDir:site}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin=`http://127.0.0.1:${server.address().port}`,results=[];
 for(const [engine,launcher] of [['chromium',chromium],['webkit',webkit]]){
  const browser=await launcher.launch(engine==='chromium'?{executablePath:'/usr/bin/chromium',headless:true,chromiumSandbox:true}:{headless:true});let context;
  try{
   context=await browser.newContext({serviceWorkers:'block'});await installRequiredAccountFixture(context,origin);
   await context.route(/^https?:\/\//,route=>{const u=new URL(route.request().url());return u.origin===origin||u.protocol==='blob:'?route.fallback():route.abort();});
   await context.route(origin+'/seed',r=>r.fulfill({contentType:'text/html',body:'<title>seed</title>'}));
   await context.route(origin+'/catalog-config.json',r=>r.fulfill({json:{version:1,itunes:true,artwork:true}}));
   let release;const gate=new Promise(resolve=>{release=resolve;});
   await context.route(origin+'/catalog/itunes/**',async r=>{const u=new URL(r.request().url());if(u.pathname.endsWith('/lookup'))return r.fulfill({json:{resultCount:0,results:[]}});await gate;const term=u.searchParams.get('term')??'',item=rows.find(row=>term.startsWith(row.title));const matches=item?item.albums.map((album,i)=>({wrapperType:'track',kind:'song',trackName:item.resultTitle??item.title,artistName:item.performer??item.artist,collectionArtistName:item.artist,collectionName:album,collectionId:1000+rows.indexOf(item)*10+i,trackId:2000+rows.indexOf(item),trackTimeMillis:45000,releaseDate:album==='The Police (Remastered)'?'1983-01-01T00:00:00Z':'1983-05-30T00:00:00Z',artworkUrl100:`https://is1-ssl.mzstatic.com/image/thumb/Music/t43/${1000+rows.indexOf(item)*10+i}/100x100bb.png`})):[];return r.fulfill({json:{resultCount:matches.length,results:matches}});});
   const imageUrls=[];await context.route(origin+'/catalog/artwork**',r=>{imageUrls.push(new URL(r.request().url()).searchParams.get('u')??'');return r.fulfill({body:png,contentType:'image/png'});});
   let cloud={accountId,revision:1,document};await context.route(origin+'/api/account-library',async r=>{if(r.request().method()!=='GET'){const input=r.request().postDataJSON();cloud={accountId,revision:cloud.revision+1,document:input.document};}await r.fulfill({json:cloud});});
   await context.route(origin+'/telegram-config.json',r=>r.fulfill({json:{}}));
   await context.route(origin+'/api/account-auth/get-session',r=>{const now=new Date().toISOString();return r.fulfill({json:{user:{id:accountId,name:'Persona TESTONLY',email:'fixture@example.test',emailVerified:true},session:{id:'TESTONLY',token:'TESTONLY',userId:accountId,expiresAt:new Date(Date.now()+3600000).toISOString(),createdAt:now,updatedAt:now}}});});
   const page=await context.newPage();await page.goto(origin+'/seed');await page.evaluate(async accountId=>{const expiresAt=Date.now()+3600000;localStorage.setItem('pulso:setup:v1:'+accountId,'complete');localStorage.setItem('pulso-account:confirmed-profile:v1',JSON.stringify({version:1,until:expiresAt,user:{id:accountId,name:'Persona TESTONLY',email:'fixture@example.test',verified:true,expiresAt}}));const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('pulso-web-telegram-session-v1',1);r.onupgradeneeded=()=>r.result.createObjectStore('authorization');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});try{await new Promise((resolve,reject)=>{const tx=db.transaction('authorization','readwrite');tx.objectStore('authorization').put('TESTONLY_OFFLINE_SETUP','session');tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});}finally{db.close();}},accountId);
   await page.goto(origin);await page.locator('.home-playlists button').filter({hasText:'T43 synthetic'}).waitFor();await page.locator('.home-albums button').filter({hasText:'Álbum local'}).waitFor();await page.waitForTimeout(500);
   const cards=await page.locator('.home-albums').innerText();await page.evaluate(()=>{window.__localWrites=0;const original=IDBDatabase.prototype.transaction;IDBDatabase.prototype.transaction=function(stores,mode,...rest){if(this.name==='pulso-web-local-v1'&&mode==='readwrite')window.__localWrites++;return original.call(this,stores,mode,...rest);};});release();
   const wanted=rows.map(r=>r.chosen);let stored=[];
   for(let attempt=0;attempt<600;attempt++){
    stored=await page.evaluate(async()=>{const db=await new Promise(resolve=>{const r=indexedDB.open('pulso-web-cache-v1');r.onsuccess=()=>resolve(r.result);});try{return await new Promise(resolve=>{const r=db.transaction('artwork').objectStore('artwork').getAll();r.onsuccess=()=>resolve(r.result.map(row=>row.album));});}finally{db.close();}});
    if(wanted.every(album=>stored.includes(album)))break;await page.waitForTimeout(100);
   }
   assert.ok(wanted.every(album=>stored.includes(album)),`T26: ${JSON.stringify(stored)}`);
   for(const id of [1002,1011,1021,1031])assert.ok(imageUrls.some(url=>url.includes(`/t43/${id}/`)),`portada de estudio ${id}`);
   for(const id of [1000,1001,1010,1020,1030])assert.ok(!imageUrls.some(url=>url.includes(`/t43/${id}/`)),`descartada ${id}`);
   assert.equal(await page.evaluate(()=>window.__localWrites),0,'I1: cero escrituras locales');assert.equal(await page.locator('.home-albums').innerText(),cards,'I3: tarjetas idénticas');results.push(`${engine}: matcher T26 + I1/I3 PASS`);
  }finally{await context?.close();await browser.close();}
 }
 console.log(results.join('\n'));
}finally{if(server.listening)await new Promise(resolve=>server.close(resolve));await ws.cleanup();}
