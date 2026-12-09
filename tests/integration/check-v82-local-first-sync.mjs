import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {extname,resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium,webkit} from 'playwright-core';
import {installRequiredAccountFixture} from './required-account-fixture.mjs';
import {createTestWorkspace} from './test-workspace.mjs';

const workspace=await createTestWorkspace('t47-v82');
const site=resolve('dist');
const accountId='11111111-1111-4111-8111-111111111111';
const createdAt='2026-12-02T00:00:00.000Z';
const uuid=n=>`${String(n).padStart(8,'0')}-1111-4111-8111-111111111111`;
const names=['Playlist fixture A','Playlist fixture B','Playlist fixture C'];
const album='Álbum local fixture';
const track={id:uuid(1),title:'Tema descargado fixture',artist:'Artista fixture',album:null,duration:1,favorite:false,inLibrary:false,createdAt,localAlbum:null,catalog:null};
const library={version:1,tracks:[track],playlists:names.slice(0,2).map((name,i)=>({id:uuid(i+10),name,entries:i===0?[{id:uuid(20),trackId:track.id}]:[]}))};
const empty={version:1,tracks:[],playlists:[]};
const expanded={...library,playlists:[...library.playlists,{id:uuid(12),name:names[2],entries:[]}]};
const ack='Biblioteca sincronizada con tu cuenta.';
const contentTypes={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json'};

async function seed(page,origin){
 const audio=await readFile('public/samples/Aurora.mp3');
 const asset={id:uuid(30),storageKey:uuid(31),namespace:'local',backend:'idb',state:'complete',
  retention:'kept',revision:1,mime:'audio/mpeg',bytes:audio.length,chunkSize:65536,
  chunks:Math.ceil(audio.length/65536),sha256:createHash('sha256').update(audio).digest('hex')};
 await page.goto(origin+'/seed');
 await page.evaluate(async({accountId,createdAt,album,track,asset,bytes})=>{
  const expiresAt=Date.now()+3600000;
  localStorage.setItem(`pulso:setup:v1:${accountId}`,'complete');
  localStorage.setItem('pulso-account:confirmed-profile:v1',JSON.stringify({
   version:1,until:expiresAt,user:{id:accountId,name:'Persona TESTONLY',email:'fixture@example.test',verified:true,expiresAt},
  }));
  const db=await new Promise((resolve,reject)=>{
   const r=indexedDB.open('pulso-web-local-v1',2);
   r.onupgradeneeded=()=>['assets','chunks','jobs','tickets','settings','tracks','playlists'].forEach(store=>r.result.createObjectStore(store));
   r.onsuccess=()=>resolve(r.result);
   r.onerror=()=>reject(r.error);
  });
  try{
   await new Promise((resolve,reject)=>{
    const tx=db.transaction(['assets','chunks','tracks','settings'],'readwrite');
    tx.oncomplete=resolve;
    tx.onabort=()=>reject(tx.error);
    tx.objectStore('assets').put(asset,asset.id);
    const audio=new Uint8Array(bytes);
    for(let i=0;i<asset.chunks;i++)tx.objectStore('chunks').put(audio.slice(i*asset.chunkSize,(i+1)*asset.chunkSize),[asset.storageKey,i]);
    const {id,title,artist,album:trackAlbum,duration,favorite}=track;
    tx.objectStore('tracks').put({id,accountId,title,artist,album:trackAlbum,duration,favorite,createdAt,assetId:asset.id,revision:1,manualOverrides:{}},id);
    const settings=tx.objectStore('settings');
    settings.put({version:1,trackId:id,added:false},['library-membership',1,id]);
    settings.put({
     version:1,savedAt:createdAt,failedTracks:[],
     edition:{id:100,title:album,artist:'Artista local',trackCount:1,releaseDate:null},
     tracks:[{releaseId:100,trackId:200,disc:1,position:1,title:'Tema local',artist:'Artista local',durationMs:45000}],
    },['saved-catalog-album',accountId,100]);
   });
  }finally{db.close();}
  const telegram=await new Promise((resolve,reject)=>{
   const r=indexedDB.open('pulso-web-telegram-session-v1',1);
   r.onupgradeneeded=()=>r.result.createObjectStore('authorization');
   r.onsuccess=()=>resolve(r.result);
   r.onerror=()=>reject(r.error);
  });
  try{
   await new Promise((resolve,reject)=>{
    const tx=telegram.transaction('authorization','readwrite');
    tx.oncomplete=resolve;
    tx.onabort=()=>reject(tx.error);
    tx.objectStore('authorization').put('TESTONLY_OFFLINE_SETUP','session');
   });
  }finally{telegram.close();}
 },{accountId,createdAt,album,track,asset,bytes:[...audio]});
}

async function stored(page){
 return page.evaluate(async({accountId,trackId})=>{
  const db=await new Promise((resolve,reject)=>{
   const r=indexedDB.open('pulso-web-local-v1');
   r.onsuccess=()=>resolve(r.result);
   r.onerror=()=>reject(r.error);
  });
  const read=request=>new Promise((resolve,reject)=>{
   request.onsuccess=()=>resolve(request.result);
   request.onerror=()=>reject(request.error);
  });
  try{
   const tx=db.transaction(['playlists','tracks','assets','settings']);
   const [playlists,track,assets,revision,checkpoint]=await Promise.all([
    read(tx.objectStore('playlists').getAll()),
    read(tx.objectStore('tracks').get(trackId)),
    read(tx.objectStore('assets').getAllKeys()),
    read(tx.objectStore('settings').get(['account-library-revision',1,accountId])),
    read(tx.objectStore('settings').get(['account-library-base',1,accountId])),
   ]);
   return {playlists,track,assets,revision,checkpoint};
  }finally{db.close();}
 },{accountId,trackId:track.id});
}

async function checkEngine(engine,origin){
 const browser=await (engine==='chromium'?chromium:webkit).launch(engine==='chromium'
  ?{executablePath:'/usr/bin/chromium',headless:true,chromiumSandbox:true}:{headless:true});
 let context;
 let releaseSession=()=>{};
 try{
  context=await browser.newContext({serviceWorkers:'block'});
  await context.route('**/*',route=>{
   const url=new URL(route.request().url());
   return url.origin===origin||url.protocol==='blob:'?route.fallback():route.abort();
  });
  await installRequiredAccountFixture(context,origin);
  await context.route(origin+'/seed',route=>route.fulfill({contentType:'text/html',body:'<title>seed</title>'}));
  await context.route(origin+'/telegram-config.json',route=>route.fulfill({json:{}}));
  let cloud={accountId,revision:2,document:library};
  let gets=0,puts=0,premature=0,waitingForSession=false,failGets=0;
  await context.route(origin+'/api/account-library',route=>{
   if(route.request().method()==='GET'&&failGets>0){failGets--;return route.fulfill({status:503,json:{}});}
   if(route.request().method()==='GET'){
    gets++;
    if(waitingForSession)premature++;
   }else puts++;
   return route.fulfill({json:cloud});
  });

  const page=await context.newPage();
  page.setDefaultTimeout(10_000);
  await seed(page,origin);
  const button=name=>page.getByRole('button',{name,exact:true});
  const playlist=name=>page.locator('.home-playlists button').filter({hasText:name});
  const savedAlbum=page.locator('.home-albums button').filter({hasText:album});
  const sync=page.getByRole('region',{name:'Sincronización de biblioteca'});
  const showLocalLists=()=>Promise.all(names.slice(0,2).map(name=>playlist(name).waitFor({timeout:3000})));
  async function checkDownloadGroup(){
   const group=page.locator('.storage-groups button').filter({hasText:names[0]});
   await button('Gestionar descargas').click();
   await group.waitFor();
   assert.match(await group.innerText(),/1 descarga/);
   assert.equal(await page.locator('.storage-groups').getByText('Otras descargas',{exact:true}).count(),0);
   await group.click();
   await page.locator('.storage-downloads').getByText(track.title,{exact:true}).waitFor();
  }
  await page.goto(origin);
  await Promise.all(names.slice(0,2).map(name=>playlist(name).waitFor()));
  await savedAlbum.waitFor();
  await button('Configuración').click();
  await sync.getByText(ack,{exact:true}).waitFor();
  await sync.getByText('En este dispositivo: 2 playlists · 1 canción',{exact:true}).waitFor();
  await checkDownloadGroup();
  const original=await stored(page);
  assert.equal(original.revision,2);
  assert.deepEqual(original.checkpoint,library);
  assert.equal(original.playlists.length,2);
  assert.equal(original.track.assetId,original.assets[0]);

  cloud={accountId,revision:null,document:empty};
  await page.addInitScript(names=>{
   let shown=false;
   window.__droppedLists=false;
   new MutationObserver(()=>{
    const list=document.querySelector('.home-playlists');
    const allPresent=names.every(name=>list?.textContent?.includes(name));
    if(shown&&!allPresent)window.__droppedLists=true;
    shown||=allPresent;
   }).observe(document,{subtree:true,childList:true,characterData:true});
  },names.slice(0,2));
  await page.reload({waitUntil:'domcontentloaded'});
  await showLocalLists();
  await savedAlbum.waitFor();
  await button('Configuración').click();
  await sync.getByText(/Protección activa: se ignoró una respuesta remota vacía/).waitFor();
  assert.equal(await sync.getByText(ack,{exact:true}).count(),0);
  await sync.getByText('En este dispositivo: 2 playlists · 1 canción',{exact:true}).waitFor();
  await checkDownloadGroup();
  assert.deepEqual(await stored(page),original);
  assert.equal(await page.evaluate(()=>window.__droppedLists),false);

  cloud={accountId,revision:3,document:expanded};
  await button('Sincronizar biblioteca').click();
  await sync.getByText(ack,{exact:true}).waitFor();
  await button('Cerrar configuración').click();
  await Promise.all(names.map(name=>playlist(name).waitFor()));
  assert.equal(await page.evaluate(()=>window.__droppedLists),false);
  assert.equal((await stored(page)).revision,3);
  assert.equal(puts,0);
  console.log(`${engine} T47-B1 PASS`);

  // Hold the live session for at least 600 ms and until the local assertions
  // complete, so slow runners cannot turn the ordering check into a race.
  const sessionGate=new Promise(resolve=>{releaseSession=resolve;});
  const sessionPath=origin+'/api/account-auth/get-session';
  await page.route(sessionPath,async route=>{
   await Promise.all([delay(600),sessionGate]);
   waitingForSession=false;
   await route.fallback();
  });
  waitingForSession=true;
  const getsBefore=gets;
  const started=Date.now();
  const sessionRequest=page.waitForRequest(sessionPath);
  await page.reload({waitUntil:'domcontentloaded'});
  await Promise.all([sessionRequest,showLocalLists()]);
  assert.ok(Date.now()-started<3000,'the persisted playlists render within three seconds');
  assert.equal(waitingForSession,true);
  assert.equal(gets,getsBefore);
  const nextGet=page.waitForRequest(request=>request.url()===origin+'/api/account-library'&&request.method()==='GET',{timeout:1500});
  releaseSession();
  await nextGet;
  assert.equal(premature,0);
  await button('Configuración').click();
  await sync.getByText(ack,{exact:true}).waitFor();
  assert.equal(gets,getsBefore+1);
  assert.equal(puts,0);
  console.log(`${engine} T47-B2 PASS`);

  // T54-A1: a sync that coincides with a local import (writer lock held) never warns.
  const warning=page.getByText('No pudimos sincronizar',{exact:false});
  await page.evaluate(()=>new Promise(ready=>{navigator.locks.request('pulso-web:local:asset-writer',()=>new Promise(release=>{window.__releaseWriter=release;ready();}));}));
  await button('Sincronizar biblioteca').click();
  await delay(1200);
  assert.equal(await warning.count(),0);
  assert.equal(await sync.getByRole('status').count(),1);
  await page.evaluate(()=>window.__releaseWriter());
  await sync.getByText(ack,{exact:true}).waitFor();
  assert.equal(await warning.count(),0);
  // One real failure stays quiet; the second consecutive one shows a single message.
  failGets=2;
  await button('Sincronizar biblioteca').click();
  await delay(800);
  assert.equal(await sync.getByText('El servidor de biblioteca no está disponible.',{exact:false}).count(),0);
  assert.equal(await sync.getByRole('status').count(),1);
  await button('Sincronizar biblioteca').click();
  await sync.getByRole('status').filter({hasText:'El servidor de biblioteca no está disponible'}).waitFor();
  assert.equal(await sync.getByRole('status').count(),1);
  assert.equal(await sync.getByText('rev.',{exact:false}).count(),0);
  console.log(`${engine} T54-A1 PASS`);
 }finally{
  releaseSession();
  await context?.close();
  await browser.close();
 }
}

const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://localhost').pathname;
  const file=resolve(site,'.'+(path==='/'?'/index.html':path));
  if(!file.startsWith(site+'/'))throw Error('path');
  const body=await readFile(file);
  res.writeHead(200,{'Content-Type':contentTypes[extname(file)]??'application/octet-stream','Cache-Control':'no-store'}).end(body);
 }catch{
  res.writeHead(404).end();
 }
});
try{
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 const origin=`http://127.0.0.1:${server.address().port}`;
 const engines=['chromium','webkit'];
 for(const engine of engines){
  try{await checkEngine(engine,origin);}catch(error){console.error(engine,error);process.exitCode=1;}
 }
}finally{
 if(server.listening)await new Promise(resolve=>server.close(resolve));
 await workspace.cleanup();
}
