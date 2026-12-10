// T58 P1/P2/P4 in the real compiled app (Chromium and WebKit): idle renders while music plays,
// favorites do not regroup the library, and lazy settings chunks open with the SW offline.
// TESTONLY: synthetic account and audio; render counters are installed by this harness only.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,readdir,rm,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {preview} from 'vite';
import {chromium,webkit} from 'playwright-core';
import {createTestWorkspace} from './test-workspace.mjs';

const ws=await createTestWorkspace('v91-render-offline');
const report={project:'Pulso-Web',requirement:'T58 P1/P2/P4',environment:'Chromium + WebKit Linux headless, synthetic account and WAV, local app/SW',cases:[],errors:[]};
const accountId='11111111-1111-4111-8111-111111111111';
const wav=seconds=>{const rate=8000,samples=seconds*rate,b=Buffer.alloc(44+samples*2);b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(rate,24);b.writeUInt32LE(rate*2,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(samples*2,40);for(let i=0;i<samples;i++)b.writeInt16LE(Math.round(1500*Math.sin(i*0.2)),44+i*2);return b;};
const audio=wav(40);
const FILLERS=1000;
const fixture={
 audio:[...audio],
 tracks:[0,1].map(index=>({id:randomUUID(),assetId:randomUUID(),accountId,title:`T58 Pista ${index+1}`,artist:'Prueba sintética',album:'Álbum T58',duration:40,favorite:false,revision:1,createdAt:`2026-12-01T00:00:0${index}.000Z`,manualOverrides:{},audioFingerprint:{algorithm:'sha256',sha256:createHash('sha256').update(audio).digest('hex'),bytes:audio.length}})),
 fillers:Array.from({length:FILLERS},(_,i)=>({id:randomUUID(),assetId:null,accountId,title:`Relleno ${i}`,artist:`Artista ${i%40}`,album:`Disco ${i%60}`,duration:0,favorite:false,revision:1,createdAt:`2026-11-${String(1+i%28).padStart(2,'0')}T00:${String(i%60).padStart(2,'0')}:00.000Z`,manualOverrides:{}})),
};
let server,dist,browser;
const out=resolve(ws.dir,'dist');

function build(){
 const env={...process.env,PULSO_DIST:out};delete env.PULSO_FIXTURE_PAGES;
 execFileSync(process.execPath,['node_modules/vite/bin/vite.js','build','--outDir',out],{env,stdio:'ignore'});
 execFileSync(process.execPath,['scripts/build-sw.mjs'],{env,stdio:'ignore'});
}

async function seed(page){
 const failure=await page.evaluate(async({accountId,fixture})=>{
  try{
   localStorage.setItem('pulso:setup:v1:'+accountId,'complete');
   const request=value=>new Promise((resolve,reject)=>{value.onsuccess=()=>resolve(value.result);value.onerror=()=>reject(value.error);});
   const opening=indexedDB.open('pulso-web-local-v1',2);opening.onupgradeneeded=()=>{for(const name of ['assets','chunks','jobs','tickets','settings','tracks','playlists'])if(!opening.result.objectStoreNames.contains(name))opening.result.createObjectStore(name);};
   const database=await request(opening);
   try{
    const bytes=new Uint8Array(fixture.audio);
    const assets=fixture.tracks.map(track=>({id:track.assetId,storageKey:crypto.randomUUID(),namespace:'local',backend:'idb',bytes:bytes.length,sha256:track.audioFingerprint.sha256,mime:'audio/wav',chunks:Math.ceil(bytes.length/65536),chunkSize:65536,state:'complete',revision:1,retention:'kept'}));
    const entries=fixture.tracks.map((track,index)=>({id:`t58-entry-${index}`,trackId:track.id}));
    await new Promise((resolve,reject)=>{
     const tx=database.transaction(['assets','chunks','tracks','playlists','settings'],'readwrite');
     fixture.tracks.forEach((track,index)=>{const asset=assets[index];tx.objectStore('assets').put(asset,asset.id);tx.objectStore('tracks').put(track,track.id);for(let offset=0;offset<bytes.length;offset+=65536)tx.objectStore('chunks').put(bytes.slice(offset,offset+65536),[asset.storageKey,offset/65536]);});
     for(const track of fixture.fillers)tx.objectStore('tracks').put(track,track.id);
     tx.objectStore('playlists').put({id:'t58-list',name:'T58 lista',revision:1,accountId,entries},'t58-list');
     tx.objectStore('settings').put({version:1,entries,currentEntryId:entries[0].id,position:0,repeat:'one',shuffleOrder:null},'library-playback');
     tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);tx.onerror=()=>reject(tx.error);
    });
   }finally{database.close();}
   const telegramOpen=indexedDB.open('pulso-web-telegram-session-v1',1);telegramOpen.onupgradeneeded=()=>telegramOpen.result.createObjectStore('authorization');
   const telegram=await request(telegramOpen);
   try{await new Promise((resolve,reject)=>{const tx=telegram.transaction('authorization','readwrite');tx.objectStore('authorization').put('TESTONLY_OFFLINE_SETUP','session');tx.objectStore('authorization').put(crypto.randomUUID(),'epoch');tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});}finally{telegram.close();}
   return null;
  }catch(error){return `${error.name}: ${error.message}`;}
 },{accountId,fixture});
 if(failure)throw Error('seed '+failure);
}

function instrument(){
 // Counters exist only here; production never defines this global.
 window.__PULSO_RENDER_STATS__={};
 const user={id:'11111111-1111-4111-8111-111111111111',name:'Persona TESTONLY',email:'fixture@example.test',emailVerified:true};
 let library={accountId:user.id,revision:null,document:{version:1,tracks:[],playlists:[]}};
 const nativeFetch=window.fetch.bind(window);
 window.fetch=async(input,init={})=>{
  const url=new URL(input instanceof Request?input.url:String(input),location.href),method=init.method??(input instanceof Request?input.method:'GET');
  const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json','cache-control':'no-store'}});
  if(url.origin===location.origin&&url.pathname==='/account-config.json')return json({version:1,enabled:true,google:false});
  if(url.origin===location.origin&&url.pathname==='/api/account-auth/get-session'){const now=new Date().toISOString();return json({user,session:{id:'TESTONLY',token:'TESTONLY',userId:user.id,expiresAt:new Date(Date.now()+3600000).toISOString(),createdAt:now,updatedAt:now,ipAddress:null,userAgent:null}});}
  if(url.origin===location.origin&&url.pathname==='/api/account-profile')return json({accountId:user.id,telegramPhone:null,revision:null});
  if(url.origin===location.origin&&url.pathname==='/api/account-library'){
   if(method==='PUT'){const body=init.body??(input instanceof Request?await input.clone().text():'{}'),value=typeof body==='string'?JSON.parse(body):body;if(value.accountId!==user.id||value.revision!==library.revision)return json({code:'LIBRARY_CHANGED'},409);library={accountId:user.id,revision:(library.revision??0)+1,document:value.document};}
   return json(library);
  }
  return nativeFetch(input,init);
 };
}

async function runEngine(engine,launcher,origin){
 let context;
 const proxy={server:'http://127.0.0.1:9',bypass:'127.0.0.1,localhost'};
 if(engine==='chromium'){browser=await launcher.launch({headless:true,executablePath:'/usr/bin/chromium',chromiumSandbox:true,proxy});context=await browser.newContext({viewport:{width:390,height:844}});}
 else context=await launcher.launchPersistentContext(resolve(ws.dir,'profile-'+engine),{headless:true,viewport:{width:390,height:844},proxy});
 context.setDefaultTimeout(30000);
 const errors=[];let stage='start';
 try{
  await context.route('**/*',route=>{const url=new URL(route.request().url());if(url.origin===origin||['blob:','data:'].includes(url.protocol))return route.continue();return route.abort('blockedbyclient');});
  await context.addInitScript(instrument);
  const page=context.pages()[0]??await context.newPage();
  page.on('pageerror',error=>errors.push(`${error.name}: ${error.message}`.slice(0,200)));
  stage='seed';await page.goto(`${origin}/manifest.webmanifest`);await seed(page);
  stage='app-start';await page.goto(origin);
  await page.locator('.shell-nav').waitFor();await page.waitForFunction(()=>!!navigator.serviceWorker?.controller,undefined,{timeout:30000});
  await page.getByRole('status').filter({hasText:'Cola lista y pausada.'}).waitFor();
  const stats=()=>page.evaluate(()=>({...window.__PULSO_RENDER_STATS__}));
  const reset=()=>page.evaluate(()=>{for(const key of Object.keys(window.__PULSO_RENDER_STATS__))window.__PULSO_RENDER_STATS__[key]=0;});

  // P2: toggling a favorite must not recompute the album cards of a 1,000-track library.
  stage='p2-favorite';
  await page.locator('.shell-nav').getByRole('button',{name:'Biblioteca',exact:true}).click();
  await page.getByRole('button',{name:'Playlists',exact:true}).click();
  await page.locator('.library-grid').getByRole('button',{name:/^T58 lista\b/}).click();
  await page.locator('.tracks>li').first().waitFor();
  await page.waitForTimeout(1500);await reset();
  await page.locator('.tracks>li').first().locator('.track-actions-trigger').click();
  await page.getByRole('button',{name:'Favorito',exact:true}).click();
  await page.waitForFunction(async id=>{const db=await new Promise(r=>{const q=indexedDB.open('pulso-web-local-v1');q.onsuccess=()=>r(q.result);});try{return await new Promise(r=>{const q=db.transaction('tracks').objectStore('tracks').get(id);q.onsuccess=()=>r(q.result?.favorite===true);});}finally{db.close();}},fixture.tracks[0].id);
  await page.waitForTimeout(1500);
  const afterFavorite=await stats();
  assert.equal(afterFavorite.libraryAlbumCards??0,0,`libraryAlbumCards recomputed ${afterFavorite.libraryAlbumCards} times after one favorite toggle`);
  report.cases.push({engine,case:'P2',libraryTracks:FILLERS+2,albumCardRecomputes:afterFavorite.libraryAlbumCards??0,appRenders:afterFavorite.app});
  await page.keyboard.press('Escape');

  // P1: 20 s of playback must not re-render App periodically.
  stage='p1-playback';
  await page.getByRole('button',{name:/^Escuchar T58 Pista 1(, |$)/}).click();
  await page.waitForFunction(()=>{const a=[...document.querySelectorAll('audio')][0];return a&&!a.paused&&a.currentTime>0.5;},undefined,{timeout:30000});
  await page.waitForTimeout(1500);await reset();
  const t0=await page.evaluate(()=>document.querySelector('audio').currentTime);
  await page.waitForTimeout(20000);
  const t1=await page.evaluate(()=>document.querySelector('audio').currentTime);
  const playing=await stats();
  assert.ok(t1-t0>15,`audio must keep playing (advanced ${t1-t0}s)`);
  assert.ok((playing.app??0)<=2,`App rendered ${playing.app} times in 20 s of playback`);
  report.cases.push({engine,case:'P1',audioAdvancedSeconds:+(t1-t0).toFixed(1),appRenders:playing.app??0});
  await page.evaluate(()=>document.querySelector('audio').pause());

  // P4: lazy settings chunks open offline, served by the service worker precache.
  stage='p4-offline';
  const shellFiles=(await readdir(resolve(out,'assets'))).length;
  await page.waitForFunction(async n=>{let total=0;for(const name of await caches.keys()){const c=await caches.open(name);total+=(await c.keys()).filter(r=>new URL(r.url).pathname.startsWith('/assets/')).length;}return total>=n;},shellFiles,{timeout:30000});
  await context.setOffline(true);
  const failed=[];page.on('requestfailed',request=>{const url=new URL(request.url());if(url.origin===origin&&!url.pathname.startsWith('/_pulso/media/'))failed.push(request.url());});
  await page.reload();await page.locator('.shell-nav').waitFor();
  await page.getByRole('button',{name:'Configuración',exact:true}).click();
  await page.getByRole('heading',{name:'Configuración',level:2}).waitFor();
  await page.getByRole('button',{name:'Conexiones',exact:true}).click();
  await page.getByRole('heading',{name:/^Importar playlist de Spotify/}).waitFor();
  await page.getByRole('button',{name:'Herramientas',exact:true}).click();
  for(const name of ['Verificar playlists','Archivos locales','Diagnóstico técnico'])await page.locator('.settings-secondary summary',{hasText:name}).first().click();
  await page.getByRole('checkbox',{name:'Activar diagnóstico de esta sesión'}).waitFor();
  await page.waitForTimeout(500);
  assert.deepEqual(failed,[]);assert.deepEqual(errors,[]);
  report.cases.push({engine,case:'P4-offline',precachedAssets:shellFiles,failedRequests:failed.length});
 }catch(error){
  const body=await context.pages()[0]?.locator('body').innerText().catch(()=>'');
  error.message=`${engine}/${stage}: ${error.message} ${errors.join('|')} BODY=${String(body).slice(0,300)}`;throw error;
 }finally{await context.close();await browser?.close();browser=undefined;}
}

try{
 build();
 server=await preview({configFile:false,build:{outDir:out},preview:{host:'127.0.0.1',port:0}});
 const origin=`http://127.0.0.1:${server.httpServer.address().port}`;
 for(const [engine,launcher] of [['chromium',chromium],['webkit',webkit]]){
  if(process.env.PULSO_V91_ENGINE&&process.env.PULSO_V91_ENGINE!==engine)continue;
  try{await runEngine(engine,launcher,origin);}catch(error){report.cases.push({engine,status:'FAIL',error:String(error.message).slice(0,900)});}
 }
}catch(error){report.cases.push({engine:'harness',status:'FAIL',error:String(error.message??error).slice(0,900)});}
finally{
 if(browser)await browser.close();if(server)await new Promise(resolve=>server.httpServer.close(resolve));
 await mkdir(ws.evidence,{recursive:true});
 report.failed=report.cases.filter(c=>c.status==='FAIL').length;
 report.cleanup=await ws.cleanup();
 await writeFile(resolve(ws.evidence,'summary.json'),JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify(report));
 if(report.failed)process.exitCode=1;
}
