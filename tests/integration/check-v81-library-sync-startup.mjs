import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname,resolve} from 'node:path';
import {chromium,webkit} from 'playwright-core';
import {installRequiredAccountFixture} from './required-account-fixture.mjs';
import {createTestWorkspace} from './test-workspace.mjs';

const workspace=await createTestWorkspace('t46-v81');
const site=resolve('dist');
const accountId='11111111-1111-4111-8111-111111111111';
const createdAt='2026-12-02T00:00:00.000Z';
const uuid=n=>`${String(n).padStart(8,'0')}-1111-4111-8111-111111111111`;
const albums=['Álbum fixture A','Álbum fixture B'];
const names=['Playlist fixture A','Playlist fixture B'];
const document={
 version:1,
 tracks:names.map((_,i)=>({id:uuid(i+1),title:`Tema ${i+1}`,artist:'Artista fixture',album:null,duration:45,favorite:false,inLibrary:true,createdAt,localAlbum:null,catalog:null})),
 playlists:names.map((name,i)=>({id:uuid(i+10),name,entries:[{id:uuid(i+20),trackId:uuid(i+1)}]})),
};
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const contentTypes={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json'};

async function seed(page,origin){
 await page.goto(origin+'/seed');
 await page.evaluate(async({accountId,albums,createdAt})=>{
  async function open(name,version,stores){
   return new Promise((resolve,reject)=>{
    const request=indexedDB.open(name,version);
    request.onupgradeneeded=()=>stores.forEach(store=>request.result.createObjectStore(store));
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
   });
  }
  async function write(db,store,fill){
   try{
    await new Promise((resolve,reject)=>{
     const tx=db.transaction(store,'readwrite');
     fill(tx.objectStore(store));
     tx.oncomplete=resolve;
     tx.onabort=()=>reject(tx.error);
    });
   }finally{db.close();}
  }
  const expiresAt=Date.now()+3600000;
  localStorage.setItem(`pulso:setup:v1:${accountId}`,'complete');
  localStorage.setItem('pulso-account:confirmed-profile:v1',JSON.stringify({
   version:1,until:expiresAt,user:{id:accountId,name:'Persona TESTONLY',email:'fixture@example.test',verified:true,expiresAt},
  }));
  const local=await open('pulso-web-local-v1',2,['assets','chunks','jobs','tickets','settings','tracks','playlists']);
  await write(local,'settings',store=>{
   albums.forEach((title,i)=>{
    const id=i+100;
    store.put({
     version:1,savedAt:createdAt,failedTracks:[],
     edition:{id,title,artist:'Artista fixture',trackCount:1,releaseDate:null},
     tracks:[{releaseId:id,trackId:i+200,disc:1,position:1,title:'Tema local',artist:'Artista fixture',durationMs:45000}],
    },['saved-catalog-album',accountId,id]);
   });
  });
  const telegram=await open('pulso-web-telegram-session-v1',1,['authorization']);
  await write(telegram,'authorization',store=>store.put('TESTONLY_OFFLINE_SETUP','session'));
 },{accountId,albums,createdAt});
}

async function checkEngine(engine,origin){
 const browser=await (engine==='chromium'?chromium:webkit).launch(engine==='chromium'
  ?{executablePath:'/usr/bin/chromium',headless:true,chromiumSandbox:true}:{headless:true});
 let context;
 let releaseTelegram;
 const telegramGate=new Promise(resolve=>{releaseTelegram=resolve;});
 let releaseLibrary;
 const libraryGate=new Promise(resolve=>{releaseLibrary=resolve;});
 try{
  context=await browser.newContext({serviceWorkers:'block'});
  await context.route('**/*',route=>{
   const url=new URL(route.request().url());
   return url.origin===origin||url.protocol==='blob:'?route.fallback():route.abort();
  });
  await installRequiredAccountFixture(context,origin);
  await context.route(origin+'/seed',route=>route.fulfill({contentType:'text/html',body:'<title>seed</title>'}));
  let restoringTelegram=false;
  await context.route(origin+'/telegram-config.json',async route=>{
   restoringTelegram=true;
   await telegramGate;
   await route.fulfill({json:{}}).catch(()=>{});
  });
  let gets=0,mode='initial';
  await context.route(origin+'/api/account-library',async route=>{
   assert.equal(route.request().method(),'GET');
   gets++;
   if(mode==='initial'){await pause(350);await libraryGate;}
   else if(mode==='slow')await pause(5000);
   else return route.abort('internetdisconnected');
   await route.fulfill({json:{accountId,revision:1,document}}).catch(()=>{});
  });

  const page=await context.newPage();
  await seed(page,origin);
  const localAlbum=name=>page.locator('.home-albums button').filter({hasText:name});
  const playlist=name=>page.locator('.home-playlists button').filter({hasText:name});
  const empty=page.getByText('Crea una playlist para reunir tus canciones.',{exact:true});
  await page.goto(origin);
  const syncing=page.getByRole('status').filter({hasText:'Sincronizando playlists…'});
  await syncing.waitFor();
  await Promise.all(albums.map(name=>localAlbum(name).waitFor()));
  assert.equal(await empty.count(),0);
  for(let i=0;i<100&&!restoringTelegram;i++)await pause(20);
  assert.ok(restoringTelegram,'Telegram restore is in flight during startup sync');
  releaseLibrary();
  await Promise.all(names.map(name=>playlist(name).waitFor()));
  releaseTelegram();
  await syncing.waitFor({state:'hidden'});

  const initialGets=gets;
  await page.evaluate(()=>{
   for(let i=0;i<5;i++)document.dispatchEvent(new Event('visibilitychange'));
  });
  await pause(850);
  assert.equal(gets,initialGets,'visibility changes after synchronization add zero GETs');

  await page.addInitScript(()=>{
   window.__falseEmpty=false;
   new MutationObserver(()=>{
    if(document.querySelector('.home-view')?.textContent?.includes('Crea una playlist para reunir tus canciones.')){
     window.__falseEmpty=true;
    }
   }).observe(document,{childList:true,subtree:true,characterData:true});
  });
  mode='slow';
  const started=Date.now();
  await page.reload({waitUntil:'domcontentloaded'});
  await Promise.all(names.map(name=>playlist(name).waitFor({timeout:3000})));
  assert.ok(Date.now()-started<3000,'both playlists render from IndexedDB within three seconds');
  assert.equal(await page.evaluate(()=>window.__falseEmpty),false);
  console.log(`${engine} T46-B1 PASS`);

  // Keep the static shell reachable on loopback while simulating offline APIs.
  mode='offline';
  await page.addInitScript(()=>Object.defineProperty(navigator,'onLine',{get:()=>false}));
  await page.route(origin+'/api/**',route=>route.abort('internetdisconnected'));
  await page.reload({waitUntil:'domcontentloaded'});
  await Promise.all(names.map(name=>playlist(name).waitFor({timeout:3000})));
  assert.equal(await page.evaluate(()=>navigator.onLine),false);
  assert.equal(await page.evaluate(()=>window.__falseEmpty),false);
  const stored=await page.evaluate(()=>new Promise((resolve,reject)=>{
   const open=indexedDB.open('pulso-web-local-v1');
   open.onerror=()=>reject(open.error);
   open.onsuccess=()=>{
    const db=open.result;
    const request=db.transaction('playlists').objectStore('playlists').getAll();
    request.onsuccess=()=>{db.close();resolve(request.result);};
    request.onerror=()=>{db.close();reject(request.error);};
   };
  }));
  const byId=(a,b)=>a.id.localeCompare(b.id);
  assert.deepEqual(
   stored.sort(byId).map(({id,accountId,name,entries})=>({id,accountId,name,entries})),
   [...document.playlists].sort(byId).map(({id,name,entries})=>({id,accountId,name,entries})),
  );
  console.log(`${engine} T46-B2 PASS`);
 }finally{
  releaseTelegram();
  releaseLibrary();
  await context?.close();
  await browser.close();
 }
}

const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://localhost').pathname;
  const file=resolve(site,'.'+(path==='/'?'/index.html':path));
  if(!file.startsWith(site+'/'))throw Error('path');
  const bytes=await readFile(file);
  res.writeHead(200,{'content-type':contentTypes[extname(file)]??'application/octet-stream','cache-control':'no-store'});
  res.end(bytes);
 }catch{
  res.writeHead(404);
  res.end();
 }
});
try{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin=`http://127.0.0.1:${server.address().port}`;
 const results=await Promise.allSettled(['chromium','webkit'].map(engine=>checkEngine(engine,origin)));
 for(const [index,result] of results.entries()){
  if(result.status==='rejected'){
   console.error(['chromium','webkit'][index],result.reason);
   process.exitCode=1;
  }
 }
}finally{
 await new Promise(resolve=>server.close(resolve));
 await workspace.cleanup();
}
