import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {build,preview} from 'vite';
import tailwindcss from '@tailwindcss/vite';
import {chromium,webkit} from 'playwright-core';
import {createTestWorkspace} from './test-workspace.mjs';
import {installRequiredAccountFixture} from './required-account-fixture.mjs';

const accountA='11111111-1111-4111-8111-111111111111',accountB='22222222-2222-4222-8222-222222222222';
const uuid=n=>String(n).padStart(8,'0')+'-1111-4111-8111-111111111111';
const bots=['kdmusic_bot','deezermusicbot','lydbot'].map((username,index)=>({username,label:username,id:101+index,low:3,high:101+index}));

const COUNT=Number(process.env.V90_TRACKS??24);
const sid=n=>'S'+String(n).padStart(21,'0');
const hex=n=>n.toString(16).padStart(40,'0');
// The extra last row is a song Spotify does not have: the Worker answers 502 {upstreamStatus:404}, never 404.
const NOT_FOUND=COUNT,TRANSIENT=5,IMAGE_FAIL=7;
const tracks=Array.from({length:COUNT+1},(_,i)=>{
 const artist=i%3===0?`Artista ${i}, Invitado ${i}`:`Artista ${i}`;
 return {id:uuid(100+i),title:`Importada ${i}`,artist,album:null,duration:i%4===0&&i!==NOT_FOUND?0:4,favorite:false,inLibrary:false,createdAt:'2026-11-19T00:00:00Z',localAlbum:null,
  catalog:{id:'spotify:'+sid(i),source:'spotify',title:`Importada ${i}`,artist,album:null,duration:i%4===0&&i!==NOT_FOUND?null:4}};
});
const document_={version:1,tracks,playlists:[{id:uuid(700),name:'Spotify importada',entries:tracks.map((track,index)=>({id:uuid(800+index),trackId:track.id}))}]};
const png=await readFile(resolve('public/icons/pulso-192.png'));
const calls={spotify:[],image:[],itunes:0,afterOffline:0};let offline=false,limitOnce=process.env.V90_RATE_LIMIT==='1',notFound=true,transientOnce=true,imageFailOnce=true;
const errors=[],external=[];
const testWorkspace=await createTestWorkspace('v90-spotify-covers');
const logRoot=resolve(process.env.V90_LOG_DIR??'.local/tmp/v90a');await mkdir(logRoot,{recursive:true});
let server;const bundle=resolve(testWorkspace.dir,'bundle');
const sdk=()=>({name:'playlist-full-download-sdk',enforce:'pre',resolveId(id){if(id==='./temporary-sdk')return resolve('tests/integration/playlist-full-download-sdk.ts');}});
const mainInstrumentation=()=>({name:'v90-spotify-covers-probe',enforce:'pre',transform(code,id){
 if(!id.endsWith('/src/main.tsx'))return;
 // Start on Biblioteca so the seventh playlist can be observed without interacting with the app.
 code=code.replace("useState<'inicio'|'buscar'|'biblioteca'>('inicio')","useState<'inicio'|'buscar'|'biblioteca'>('biblioteca')");
 const boundary="const storageGroups=React.useMemo(()=>storageOpen?groupStorageDownloads(tracks,playlists,storedAssets,savedAlbums,songAliases,addedTrackIds):[],[storageOpen,tracks,playlists,storedAssets,savedAlbums,songAliases,addedTrackIds]);";
 assert.ok(code.includes(boundary),'main snapshot probe boundary');
 return code.replace(boundary,boundary+`
 window.testV90State=()=>({cards:libraryAlbums.map(card=>({key:card.key,label:card.label,count:card.count})),groups:groupStorageDownloads(tracks,playlists,storedAssets,savedAlbums,songAliases,addedTrackIds).map(group=>({id:group.id,kind:group.kind,trackIds:[...group.trackIds]})),stats:typeof currentArtworkPrefetcher==='function'?currentArtworkPrefetcher()?.stats:null});`);
}});
async function seed(page,origin){
 await page.goto(origin+'/testonly-seed');
 await page.evaluate(async({accountId,bots})=>{
  localStorage.setItem('pulso:setup:v1:'+accountId,'complete');localStorage.setItem('pulso:setup:v1:22222222-2222-4222-8222-222222222222','complete');
  const db=await new Promise((resolve,reject)=>{const req=indexedDB.open('pulso-web-telegram-session-v1',1);req.onupgradeneeded=()=>req.result.createObjectStore('authorization');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
  try{await new Promise((resolve,reject)=>{const tx=db.transaction('authorization','readwrite'),store=tx.objectStore('authorization');store.put('TESTONLY_STORED_SESSION','session');store.put(crypto.randomUUID(),'epoch');store.put({version:1,bots},'bot-selection-v1');store.put(1,'bot-selection-revision-v1');tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error);});}finally{db.close();}
 },{accountId:accountA,bots});
 await page.goto(origin);await page.locator('.shell-nav button').first().waitFor();
 await page.locator('.bot-providers-list li').nth(2).waitFor({state:'attached',timeout:30000});
}

async function runEngine(engine,launcher,origin){
 const browser=await launcher.launch({headless:true,...(engine==='chromium'?{executablePath:'/usr/bin/chromium'}:{})});
 const context=await browser.newContext({viewport:{width:1440,height:1400}});
 const report={engine,status:'FAIL',failure:null,rowsWithImage:0,rows:0,spotifyCalls:0,images:0,minGapMs:null,offlineRequests:0,localSpotifyRows:null};
 let page;
 try{
  await context.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.origin!==origin){external.push(url.origin);return route.abort();}
   if(offline&&(url.pathname.startsWith('/api/spotify-track/')||url.pathname.startsWith('/catalog/')))calls.afterOffline++;
   if(url.pathname==='/testonly-seed')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>seed</title>'});
   if(url.pathname==='/__setup-event')return route.fulfill({json:{}});
   if(url.pathname==='/catalog-config.json')return route.fulfill({json:{version:1,itunes:true,artwork:true}});
   if(url.pathname.startsWith('/api/spotify-track/')){
    const id=url.pathname.split('/').pop(),index=tracks.findIndex(track=>sid(tracks.indexOf(track))===id);
    calls.spotify.push({id,at:Date.now()});
    if(limitOnce&&calls.spotify.length===4){limitOnce=false;return route.fulfill({status:429,headers:{'retry-after':'1'},json:{code:'RATE_LIMITED'}});}
    if(index<0)return route.fulfill({status:404,json:{}});
    if(index===NOT_FOUND&&notFound)return route.fulfill({status:502,json:{error:'unavailable',reason:'upstream-response',upstreamStatus:404}});
    if(index===TRANSIENT&&transientOnce){transientOnce=false;return route.fulfill({status:502,json:{error:'unavailable',reason:'upstream-response',upstreamStatus:429}});}
    return route.fulfill({json:{source:'spotify',releaseId:sid(900+index),trackId:id,position:1,title:`Álbum ${index}`,artist:tracks[index].artist,artworkUrl:'https://i.scdn.co/image/'+hex(index)}});
   }
   if(url.pathname==='/catalog/artwork'){calls.image.push(decodeURIComponent(url.search));if(imageFailOnce&&decodeURIComponent(url.search).includes(hex(IMAGE_FAIL))){imageFailOnce=false;return route.abort('failed');}return route.fulfill({body:png,headers:{'content-type':'image/png'}});}
   if(url.pathname.startsWith('/catalog/itunes/')){calls.itunes++;return route.fulfill({json:{resultCount:0,results:[]}});}
   return route.fallback();
  });
  await installRequiredAccountFixture(context,origin);
  await context.route(origin+'/api/account-auth/get-session',route=>{
   const now=new Date().toISOString();
   return route.fulfill({json:{user:{id:accountA,name:'Cuenta sintética',email:`${accountA}@example.test`,emailVerified:true},session:{id:'TESTONLY',token:'TESTONLY',userId:accountA,expiresAt:new Date(Date.now()+3600000).toISOString(),createdAt:now,updatedAt:now}}});
  });
  await context.route(origin+'/api/account-profile',route=>route.fulfill({json:{accountId:accountA,telegramPhone:null,revision:null}}));
  await context.route(origin+'/api/account-library',route=>{
   const req=route.request();
   if(req.method()==='PUT')return route.fulfill({json:{accountId:accountA,revision:2,document:req.postDataJSON().document}});
   return route.fulfill({json:{accountId:accountA,revision:1,document:document_}});
  });
  await context.addInitScript(()=>{
   if(!navigator.mediaSession)Object.defineProperty(navigator,'mediaSession',{value:{setActionHandler(){}}});
   if(!window.MediaMetadata)window.MediaMetadata=class{constructor(value){Object.assign(this,value);}};
  });
  page=await context.newPage();page.setDefaultTimeout(30000);page.on('pageerror',error=>errors.push(String(error)));
  await seed(page,origin);
  await page.locator('.library-grid button').filter({hasText:'Spotify importada'}).waitFor({timeout:60000});
  const S0=await page.evaluate(()=>{const s=window.testV90State();return {cards:s.cards,groups:s.groups};});
  // Open only the playlist (never a song) and wait for the covers.
  await page.locator('.library-grid button').filter({hasText:'Spotify importada'}).click();
  await page.getByRole('heading',{name:'Spotify importada',exact:true}).waitFor();
  const rowsLocator=page.locator('.library-detail .tracks>li');
  await rowsLocator.nth(COUNT-1).waitFor();
  const withImage=()=>rowsLocator.evaluateAll(rows=>rows.filter(row=>row.querySelector('.collection-track-art img')).length);
  // Every real song gets its cover (24/24), including the one whose Spotify answer failed once (502/429) and the one whose image failed once.
  await page.waitForFunction(({need})=>[...document.querySelectorAll('.library-detail .tracks>li')].filter(row=>row.querySelector('.collection-track-art img')).length>=need,{need:COUNT},{timeout:150000});
  // Wait for the requests to finish before counting.
  for(let quiet=0,last=-1;quiet<3;){await page.waitForTimeout(1000);const now=calls.spotify.length+calls.image.length;quiet=now===last?quiet+1:0;last=now;}
  report.rows=await rowsLocator.count();report.rowsWithImage=await withImage();
  assert.equal(report.rows,COUNT+1);assert.equal(report.rowsWithImage,COUNT,`24/24 filas con imagen (${report.rowsWithImage}/${COUNT})`);
  assert.equal(calls.spotify.filter(row=>row.id===sid(NOT_FOUND)).length,1,'el 502 con upstreamStatus 404 es definitivo: una sola consulta');
  assert.equal(calls.spotify.filter(row=>row.id===sid(TRANSIENT)).length,2,'el 502 con 429 es transitorio: se reintenta');
  assert.equal(calls.image.filter(u=>u.includes(hex(IMAGE_FAIL))).length,2,'el fallo puntual de la imagen se reintenta');
  assert.equal(imageFailOnce,false);
  const beforeReload=calls.spotify.length;
  const gaps=calls.spotify.slice(1,beforeReload).map((row,index)=>row.at-calls.spotify[index].at);report.minGapMs=Math.min(...gaps.filter(gap=>gap>=0));
  assert.ok(report.minGapMs>=900,'~1 s (con holgura de red) entre pedidos a Spotify ('+report.minGapMs+')');
  // v89 -> v90: the negative result stored for the missing song has v89's plain `v3:` signature; Spotify now has it and must be asked again.
  const legacy=await page.evaluate(async accountId=>{
   const db=await new Promise((resolve,reject)=>{const req=indexedDB.open('pulso-web-cache-v1');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
   try{return await new Promise((resolve,reject)=>{
    const tx=db.transaction('meta','readwrite'),store=tx.objectStore('meta'),get=store.get(accountId);
    get.onsuccess=()=>{const row=get.result;let changed=0;if(row?.providerMisses)for(const [key,miss] of row.providerMisses)if(miss.signature?.includes('|s:')){miss.signature=miss.signature.replace(/\|s:.*$/,'');changed++;}
     if(changed)store.put(row);tx.oncomplete=()=>resolve(changed);};
    tx.onerror=()=>reject(tx.error);
   });}finally{db.close();}
  },accountA);
  report.legacyMisses=legacy;report.itunes=calls.itunes;assert.ok(legacy>=1,'había un fallo negativo guardado para la fila sin portada (itunes='+calls.itunes+')');
  notFound=false;const before=calls.spotify.filter(row=>row.id===sid(NOT_FOUND)).length,reloadStart=calls.spotify.length;
  await page.reload();
  await page.locator('.library-grid button').filter({hasText:'Spotify importada'}).click();
  await page.getByRole('heading',{name:'Spotify importada',exact:true}).waitFor();
  await page.waitForFunction(({need})=>[...document.querySelectorAll('.library-detail .tracks>li')].filter(row=>row.querySelector('.collection-track-art img')).length>=need,{need:COUNT+1},{timeout:60000});
  assert.ok(calls.spotify.filter(row=>row.id===sid(NOT_FOUND)).length>before,'el fallo v89 no bloquea a Spotify');
  // Third-round: a row already saved never goes back to Spotify; only the missing one is asked again.
  report.reloadSpotifyIds=[...new Set(calls.spotify.slice(reloadStart).map(row=>row.id))];
  assert.deepEqual(report.reloadSpotifyIds,[sid(NOT_FOUND)],'en la recarga con red solo vuelve a Spotify la fila que faltaba');
  report.rowsWithImage=await withImage();
  const need=COUNT+1;
  report.spotifyCalls=calls.spotify.length;report.images=calls.image.length;
  const S1=await page.evaluate(()=>{const s=window.testV90State();return {cards:s.cards,groups:s.groups};});
  assert.deepEqual(S1,S0,'tarjetas y grupos idénticos antes y después');
  assert.equal(S1.cards.filter(card=>card.count===1).length,0,'0 álbumes de una sola canción');
  const stored=await page.evaluate(async()=>{
   const db=await new Promise((resolve,reject)=>{const req=indexedDB.open('pulso-web-local-v1');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
   try{const names=[...db.objectStoreNames];const keys=names.includes('settings')?await new Promise(resolve=>{const req=db.transaction('settings').objectStore('settings').getAllKeys();req.onsuccess=()=>resolve(req.result.map(key=>JSON.stringify(key)));req.onerror=()=>resolve([]);}):[];return keys.filter(key=>key.includes('spotify-catalog-release')).length;}finally{db.close();}
  });
  report.localSpotifyRows=stored;assert.equal(stored,0,'la precarga no escribe spotify-catalog-release');
  // Offline reload: covers persist without requests.
  await page.evaluate(()=>{offline=true;});
  offline=true;calls.afterOffline=0;
  await page.addInitScript(()=>Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>false}));
  await page.evaluate(()=>Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>false}));
  await page.reload();
  await page.waitForFunction(()=>document.querySelectorAll('.library-grid .collection-card').length>=1);
  await page.locator('.library-grid button').filter({hasText:'Spotify importada'}).click();
  await page.getByRole('heading',{name:'Spotify importada',exact:true}).waitFor();
  await page.waitForFunction(({need})=>[...document.querySelectorAll('.library-detail .tracks>li')].filter(row=>row.querySelector('.collection-track-art img')).length>=need,{need},{timeout:30000});
  report.offlineRequests=calls.afterOffline;assert.equal(report.offlineRequests,0,'sin red: cero peticiones y portadas conservadas');
  assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  report.status='PASS';
 }catch(error){report.failure=String(error.stack??error).split('\n').slice(0,3).join(' | ');
  try{report.debug=await page.evaluate(()=>({stats:window.testV90State?.()?.stats,rows:document.querySelectorAll('.library-detail .tracks>li').length,cards:[...document.querySelectorAll('.library-grid > *')].map(n=>n.textContent?.slice(0,60)),body:document.body.innerText.slice(0,300)}));}catch{}}
 finally{await context.close();await browser.close();}
 return report;
}
const runs=[];
try{
 await build({configFile:false,define:{__PLAYLIST_RPC_MS__:'0',__PLAYLIST_M1__:'false'},plugins:[tailwindcss(),sdk(),mainInstrumentation()],worker:{plugins:()=>[sdk()]},logLevel:'error',build:{outDir:bundle,sourcemap:false}});
 await writeFile(resolve(bundle,'telegram-config.json'),JSON.stringify({api_id:12345,api_hash:'0'.repeat(32)}));
 server=await preview({configFile:false,build:{outDir:bundle},preview:{host:'127.0.0.1',port:0}});
 const origin='http://127.0.0.1:'+server.httpServer.address().port;
 for(const [engine,launcher] of [['chromium',chromium],['webkit',webkit]]){
  const only=process.env.V90_ENGINE;if(only&&only!==engine)continue;
  calls.spotify.length=0;calls.image.length=0;calls.itunes=0;offline=false;
  runs.push(await runEngine(engine,launcher,origin));
 }
}catch(error){errors.push(String(error.stack??error));}
finally{
 if(server)await new Promise(resolve=>server.httpServer.close(resolve));
 const cleanup=await testWorkspace.cleanup();
 await writeFile(resolve(logRoot,'V90-spotify-covers-report.json'),JSON.stringify({runs,errors,external,cleanup},null,2)+'\n');
 const failed=runs.filter(run=>run.status!=='PASS');
 console.log(`V90-C1 ${runs.length-failed.length}/${runs.length} `+runs.map(run=>`${run.engine}:${run.rowsWithImage}/${run.rows} spotify=${run.spotifyCalls} gap=${run.minGapMs}`).join(' '));
 for(const run of failed)console.log('FAILED '+run.engine+' '+run.failure);
 if(errors.length)console.log('FAILED setup '+errors[0].split('\n')[0]);
 if(failed.length||errors.length||!runs.length)process.exitCode=1;
}
