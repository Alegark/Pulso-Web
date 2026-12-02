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
const syncSafe=size=>Buffer.from([size>>21&127,size>>14&127,size>>7&127,size&127]);
const frame=(name,value)=>{const text=Buffer.concat([Buffer.of(3),Buffer.from(value)]);return Buffer.concat([Buffer.from(name),syncSafe(text.length),Buffer.alloc(2),text]);};
const mp3=await readFile(resolve('public/fixtures/A.mp3'));
const oldTagSize=mp3.subarray(6,10).reduce((size,byte)=>size*128+byte,0);
function tagged(title,artist,album){
 const payload=Buffer.concat([frame('TIT2',title),frame('TPE1',artist),frame('TALB',album)]);
 return Buffer.concat([Buffer.from('ID3\x04\x00\x00'),syncSafe(payload.length),payload,mp3.subarray(10+oldTagSize)]);
}
function accountTracks(suffix=''){
 const tracks=[];
 for(let i=0;i<10;i++){
  const edition=i<6?9001:9002,position=i<6?i+1:i-5,title=`Biblioteca ${edition} ${position}`,artist=`Artista ${edition}`;
  tracks.push({id:uuid(100+i+(suffix?10000:0)),title,artist,album:`Edición ${edition}`,duration:4,favorite:false,inLibrary:true,createdAt:'2026-11-19T00:00:00Z',localAlbum:null,
   catalog:{id:`itunes:${edition}:1:${position}:${2000+position}`,source:'itunes',title,artist,album:`Edición ${edition}`,duration:4}});
 }
 const playlist=[];
 for(let i=0;i<20;i++){
  const title=`Playlist ${i+1}`,artist=`Intérprete ${i+1}`;let catalog=null,album=`Etiqueta ${i+1}`;
  if(i<12){const edition=9101+i;album=`Edición ${edition}`;catalog={id:`itunes:${edition}:1:1:${3001+i}`,source:'itunes',title,artist,album,duration:4};}
  else if(i<15){const release=uuid(5000+i),recording=uuid(6000+i);album=`Lanzamiento ${i+1}`;catalog={id:`musicbrainz:${release}:1:1:${recording}`,source:'musicbrainz',title,artist,album,duration:4};}
  else if(i<17){album=null;catalog={id:`spotify:${String(i+1).padStart(22,'0')}`,source:'spotify',title,artist,album:null,duration:4};}
  tracks.push({id:uuid(200+i+(suffix?10000:0)),title,artist,album,duration:4,favorite:false,inLibrary:false,createdAt:'2026-11-19T00:00:00Z',localAlbum:null,catalog});
  playlist.push(tracks.at(-1));
 }
 const favorite={id:uuid(250+(suffix?10000:0)),title:'Favorito externo',artist:'Artista favorito',album:'Edición 9201',duration:4,favorite:true,inLibrary:false,createdAt:'2026-11-19T00:00:00Z',localAlbum:null,
  catalog:{id:'itunes:9201:1:1:9202',source:'itunes',title:'Favorito externo',artist:'Artista favorito',album:'Edición 9201',duration:4}};
 tracks.push(favorite);
 const noAlbum=Array.from({length:7},(_,i)=>({
  id:uuid(300+i+(suffix?10000:0)),title:`Sin álbum ${i+1}`,artist:`Voz ${i+1}`,album:null,duration:i<4?0:4,
  favorite:i===6,inLibrary:false,createdAt:'2026-11-19T00:00:00Z',localAlbum:null,catalog:null,
 }));
 tracks.push(...noAlbum);
 const library=tracks.slice(0,10),playlistItems=tracks.slice(10,30);
 const entries=[...playlistItems.map((track,index)=>({id:uuid(800+index+(suffix?10000:0)),trackId:track.id})),
  ...library.slice(0,2).map((track,index)=>({id:uuid(900+index+(suffix?10000:0)),trackId:track.id}))];
 const filler=Array.from({length:6},(_,i)=>({id:uuid(710+i+(suffix?10000:0)),name:i===5?'Mezcla':`Relleno ${i+1}`,
  entries:i===5?entries:[{id:uuid(970+i),trackId:library[0].id}]}));
 const withoutAlbum={id:uuid(780+(suffix?10000:0)),name:'Sin álbum',entries:[noAlbum[0],...noAlbum].map((track,index)=>({id:uuid(980+index),trackId:track.id}))};
 return {tracks,library,playlistItems,favorite,noAlbum,document:{version:1,tracks,playlists:[...filler,withoutAlbum]}};
}
const cloudA=accountTracks(),cloudB=accountTracks('b');
const accountDocuments=new Map([[accountA,{revision:1,document:cloudA.document}],[accountB,{revision:1,document:cloudB.document}]]);
const payloads=new Map(),audio=[];
for(const [index,track] of cloudA.document.tracks.entries()){
 const bytes=tagged(track.title,track.artist,index>=10&&index<15?`ID3 distinto ${index}`:track.album??'');
 const key=index+1;payloads.set(key,bytes);audio.push({key,title:track.title,artist:track.artist,duration:4,mime:'audio/mpeg',bytes:bytes.length});
}
const png=await readFile(resolve('public/icons/pulso-192.png'));
const queries=[],errors=[],runs=[];
let activeImages=0,maxImages=0,activeUser=accountA;
const external=[];
function result(track){
 const id=track.catalog?.id??'',fixtureId=Number(track.id.split('-')[0]);
 const edition=Number(/^itunes:([1-9][0-9]*)/.exec(id)?.[1]??(9300+fixtureId));
 const trackId=Number(id.split(':').at(-1))||9300+fixtureId;
 return {wrapperType:'track',kind:'song',trackName:track.title,artistName:track.artist,collectionArtistName:track.artist,collectionName:track.catalog?.album??track.album??'Álbum fixture',collectionId:edition,trackId,trackTimeMillis:4000,releaseDate:'2000-01-01T00:00:00Z',artworkUrl100:`https://is1-ssl.mzstatic.com/image/thumb/Music/v75/${edition}/100x100bb.png`};
}
const testWorkspace=await createTestWorkspace('v75-covers');
const logRoot=resolve(process.env.V75_LOG_DIR??'.local/tmp/v75-covers');await mkdir(logRoot,{recursive:true});
const report={cases:runs,errors,external,engines:{},cleanup:null,freeBefore:testWorkspace.freeBefore};
let server,bundle=resolve(testWorkspace.dir,'bundle');
const sdk=()=>({name:'playlist-full-download-sdk',enforce:'pre',resolveId(id){if(id==='./temporary-sdk')return resolve('tests/integration/playlist-full-download-sdk.ts');}});
const mainInstrumentation=()=>({name:'v75-r1-test-probe',enforce:'pre',transform(code,id){
 if(!id.endsWith('/src/main.tsx'))return;
 // Start on Biblioteca so the seventh playlist can be observed without interacting with the app.
 code=code.replace("useState<'inicio'|'buscar'|'biblioteca'>('inicio')","useState<'inicio'|'buscar'|'biblioteca'>('biblioteca')");
 const boundary="const storageGroups=React.useMemo(()=>storageOpen?groupStorageDownloads(tracks,playlists,storedAssets,savedAlbums,songAliases,addedTrackIds):[],[storageOpen,tracks,playlists,storedAssets,savedAlbums,songAliases,addedTrackIds]);";
 assert.ok(code.includes(boundary),'main snapshot probe boundary');
 return code.replace(boundary,boundary+`\n window.testV76Priority=()=>JSON.parse(prefetchPrioritySignature)[1];
 window.testV75AccountId=()=>account.user?.id;\n window.testV75Snapshot=()=>({cards:libraryAlbums.map(card=>({key:card.key,label:card.label,count:card.count,trackIds:[...card.trackIds]})),homeCount:libraryAlbums.length,groups:groupStorageDownloads(tracks,playlists,storedAssets,savedAlbums,songAliases,addedTrackIds).map(group=>({id:group.id,title:group.title,kind:group.kind,trackIds:[...group.trackIds]}))});\n window.testV75PrefetchState=()=>({count:typeof prefetchJobs==='undefined'?0:prefetchJobs.length,jobs:typeof prefetchJobs==='undefined'?[]:prefetchJobs.map(({key,aliasKeys,catalogUrl})=>({key,aliasKeys:[...aliasKeys],catalogUrl:catalogUrl??null})),stats:typeof currentArtworkPrefetcher==='function'?currentArtworkPrefetcher()?.stats:null});`);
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
async function snapshot(page){return page.evaluate(()=>window.testV75Snapshot());}
function verifyCards(cards){assert.equal(cards.length,2);assert.deepEqual(cards.map(card=>[card.label,card.count]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))),[['Edición 9001',6],['Edición 9002',4]]);assert.ok(cards.every(card=>card.count!==1));}
async function inspectCache(page){return page.evaluate(async accountId=>{
 const db=await new Promise((resolve,reject)=>{const req=indexedDB.open('pulso-web-cache-v1');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
 try{return await new Promise((resolve,reject)=>{const tx=db.transaction('artwork','readonly'),req=tx.objectStore('artwork').getAll();req.onsuccess=()=>{const rows=req.result.filter(row=>row.accountId===accountId);resolve({keys:rows.map(row=>row.artworkKey),provider:rows.filter(row=>row.artworkKey.startsWith('provider:')).map(row=>row.artworkKey)});};req.onerror=()=>reject(req.error);});}finally{db.close();}
},accountA);}
async function runEngine(engine,launcher,origin){
 const browser=await launcher.launch({headless:true,...(engine==='chromium'?{executablePath:'/usr/bin/chromium'}:{})});
 const context=await browser.newContext({viewport:{width:1440,height:1400}});
 const engineReport={engine,status:'FAIL',failures:[],S0:null,S1:null,S2:null,lookupCount:0,fuzzyCount:0,maxImages:0,providerRows:0,offlineRequests:0,accountBImages:null};
 let page,offline=false;
 try{
  await context.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.origin!==origin){
    if(url.hostname==='coverartarchive.org'){
     activeImages++;maxImages=Math.max(maxImages,activeImages);await new Promise(resolve=>setTimeout(resolve,80));activeImages--;return route.fulfill({body:png,headers:{'content-type':'image/png','access-control-allow-origin':'*'}});
    }
    external.push(url.origin);return route.abort();
   }
   if(url.pathname==='/testonly-seed')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>seed</title>'});
   if(url.pathname==='/__setup-event')return route.fulfill({json:{}});
   if(url.pathname==='/catalog-config.json')return route.fulfill({json:{version:1,itunes:true,artwork:true}});
   if(url.pathname==='/catalog/itunes/lookup'||url.pathname==='/catalog/itunes/search'){
    queries.push({kind:url.pathname.endsWith('/lookup')?'lookup':'fuzzy',url:url.pathname,term:url.searchParams.get('term'),id:url.searchParams.get('id')});
    if(url.pathname.endsWith('/lookup')){
     const edition=Number(url.searchParams.get('id'));
     const rows=cloudA.document.tracks.filter(track=>track.catalog?.source==='itunes'&&Number(track.catalog.id.split(':')[1])===edition);
     return route.fulfill({json:{resultCount:rows.length,results:rows.map(result)}});
    }
    const term=(url.searchParams.get('term')??'').toLocaleLowerCase();
    const track=cloudA.document.tracks.find(row=>row.title.toLocaleLowerCase()===term.split(' ').slice(0,-1).join(' ')||`${row.title} ${row.artist}`.toLocaleLowerCase()===term);
    const rows=track?[result(track)]:[];
    if(track?.id===cloudA.noAlbum[6].id)rows.unshift({...rows[0],collectionId:99999,collectionName:'Greatest Hits',
     artworkUrl100:'https://is1-ssl.mzstatic.com/image/thumb/Music/v75/99999/100x100bb.png'});
    return route.fulfill({json:{resultCount:rows.length,results:rows}});
   }
   if(url.pathname==='/catalog/artwork'){
    queries.push({kind:'image',url:url.pathname+url.search});activeImages++;maxImages=Math.max(maxImages,activeImages);await new Promise(resolve=>setTimeout(resolve,80));activeImages--;return route.fulfill({body:png,headers:{'content-type':'image/png'}});
   }
   if(url.pathname==='/catalog/musicbrainz/artwork'){
    queries.push({kind:'image',url:url.pathname+url.search});activeImages++;maxImages=Math.max(maxImages,activeImages);await new Promise(resolve=>setTimeout(resolve,80));activeImages--;return route.fulfill({body:png,headers:{'content-type':'image/png'}});
   }
   if(url.pathname==='/__playlist-full-rpc'){
    const {kind,query,key,offset,limit}=route.request().postDataJSON();
    if(kind==='search'){
     const item=audio.find(value=>query===value.title+' '+value.artist);
     if(!item)return route.fulfill({status:400});
     return route.fulfill({json:{audio:[item]}});
    }
    if(kind==='callback')return route.fulfill({json:{}});
    if(kind==='read'){
     const bytes=payloads.get(key);if(!bytes)return route.fulfill({status:404});
     return route.fulfill({body:bytes.subarray(offset,offset+limit),contentType:'application/octet-stream'});
    }
    return route.fulfill({status:400});
   }
   return route.fallback();
  });
  await installRequiredAccountFixture(context,origin);
  await context.route(origin+'/api/account-auth/get-session',route=>{
   const now=new Date().toISOString();const userId=activeUser;
   return route.fulfill({json:{user:{id:userId,name:'Cuenta sintética',email:`${userId}@example.test`,emailVerified:true},session:{id:'TESTONLY',token:'TESTONLY',userId,expiresAt:new Date(Date.now()+3600000).toISOString(),createdAt:now,updatedAt:now}}});
  });
  await context.route(origin+'/api/account-profile',route=>route.fulfill({json:{accountId:activeUser,telegramPhone:null,revision:null}}));
  await context.route(origin+'/api/account-library',route=>{
   const req=route.request(),input=req.method()==='PUT'?req.postDataJSON():null;
   let record=accountDocuments.get(activeUser);
   if(input){if(input.accountId!==activeUser||input.revision!==record.revision)return route.fulfill({status:409,json:{code:'LIBRARY_CHANGED'}});record={revision:record.revision+1,document:input.document};accountDocuments.set(activeUser,record);}
   return route.fulfill({json:{accountId:activeUser,revision:record.revision,document:record.document}});
  });
  await context.addInitScript(()=>{
   if(!navigator.mediaSession)Object.defineProperty(navigator,'mediaSession',{value:{setActionHandler(){}}});
   if(!window.MediaMetadata)window.MediaMetadata=class{constructor(value){Object.assign(this,value);}};
  });
  page=await context.newPage();page.setDefaultTimeout(30000);page.on('pageerror',error=>errors.push(String(error)));
  await seed(page,origin);
  await page.waitForFunction(()=>window.testV75Snapshot?.().cards.length===2,{},{timeout:45000});
  engineReport.S0=await snapshot(page);
  verifyCards(engineReport.S0.cards);
  const S0={cards:engineReport.S0.cards,homeCount:engineReport.S0.homeCount};
  const playlistCards=page.locator('.library-grid .collection-card').filter({hasText:'Playlist ·'});
  assert.equal(await playlistCards.nth(6).locator('strong').textContent(),'Sin álbum');
  const initialQueue=await page.evaluate(()=>({keys:window.testV75PrefetchState().jobs.map(job=>job.key),priority:window.testV76Priority()}));
  assert.equal(initialQueue.keys.filter(key=>key.startsWith('[')).length,9,'la cola incluye identidades de Spotify y pistas sin álbum');
  assert.deepEqual(initialQueue.priority.filter(id=>cloudA.noAlbum.some(track=>track.id===id)),cloudA.noAlbum.slice(0,4).map(track=>track.id));
  const mosaic=playlistCards.nth(6).locator('[data-mosaic="true"] img');
  await mosaic.nth(3).waitFor({timeout:60000});
  assert.equal(await mosaic.count(),4);
  const fuzzyTerms=queries.filter(row=>row.kind==='fuzzy').map(row=>row.term);
  assert.deepEqual(fuzzyTerms.slice(0,4),cloudA.noAlbum.slice(0,4).map(track=>`${track.title} ${track.artist}`));
  assert.deepEqual(await snapshot(page),engineReport.S0,'la precarga del mosaico conserva las tarjetas y grupos iniciales');

  await page.locator('.shell-nav').getByRole('button',{name:'Biblioteca',exact:true}).click();
  await page.locator('.library-grid button').filter({hasText:'Mezcla'}).click();
  await page.getByRole('heading',{name:'Mezcla',exact:true}).waitFor();
  await page.getByRole('button',{name:'Descargar playlist completa',exact:true}).click();
  await page.waitForFunction(()=>[...document.querySelectorAll('[role="status"]')].some(node=>/^Descarga finalizada · \d+ de \d+ guardadas$/.test(node.textContent??'')),{},{timeout:180000});
  engineReport.S1=await snapshot(page);verifyCards(engineReport.S1.cards);
  assert.deepEqual({cards:engineReport.S1.cards,homeCount:engineReport.S1.homeCount},S0,'S1 debe conservar las tarjetas de Biblioteca y el recuento de Inicio');
  const H1=engineReport.S1.groups;
  for(const group of H1.filter(row=>row.kind==='album'))assert.ok(group.trackIds.some(id=>cloudA.library.some(track=>track.id===id)),'ningún grupo de álbum debe contener solo canciones ajenas a Biblioteca');

  const initialPrefetchState=await page.evaluate(()=>window.testV75PrefetchState());
  assert.ok(initialPrefetchState?.stats,'ArtworkPrefetcher debe existir en v75');
  const prefetch=await page.waitForFunction(()=>{
   const state=window.testV75PrefetchState?.();return state?.stats&&Object.keys(state.stats.outcomes).length>=state.count?state:null;
  },{},{timeout:180000});
  const prefetchState=await prefetch.jsonValue();
  engineReport.lookupCount=queries.filter(row=>row.kind==='lookup').length;
  engineReport.fuzzyCount=queries.filter(row=>row.kind==='fuzzy').length;
  const {attempts,lookupAttempts}=prefetchState.stats;
  assert.ok(attempts&&lookupAttempts,'la precarga registra intentos por clave');
  assert.equal(engineReport.lookupCount,Object.values(lookupAttempts).reduce((sum,count)=>sum+count,0));
  assert.ok(Object.values(attempts).every(count=>count<=4),'hasta cuatro intentos por clave');
  engineReport.maxImages=maxImages;assert.ok(engineReport.fuzzyCount===12);assert.ok(engineReport.maxImages<=2);
  const images=queries.filter(row=>row.kind==='image').map(row=>row.url);
  assert.equal(images.length,30);assert.equal(new Set(images).size,30,'cada imagen se solicita una sola vez');
  assert.ok(!images.some(url=>url.includes('99999')),'descarta el recopilatorio y elige el álbum de estudio');
  assert.ok(images.some(url=>decodeURIComponent(url).includes('/9606/')));
  assert.deepEqual(queries.filter(row=>row.kind==='fuzzy').map(row=>row.term).sort(),[
   'Playlist 16 Intérprete 16','Playlist 17 Intérprete 17','Playlist 18 Intérprete 18','Playlist 19 Intérprete 19','Playlist 20 Intérprete 20',
   ...cloudA.noAlbum.map(track=>`${track.title} ${track.artist}`),
  ].sort());
  await page.locator('.shell-nav').getByRole('button',{name:'Biblioteca',exact:true}).click();
  await page.waitForFunction(()=>{
   const cards=[...document.querySelectorAll('.library-grid .collection-card')].filter(card=>card.textContent?.includes('Álbum ·'));
   return cards.length===2&&cards.every(card=>card.querySelector('.collection-cover__tile img'));
  },{},{timeout:30000});
  const afterPrefetch=await inspectCache(page);engineReport.providerRows=afterPrefetch.provider.length;
  assert.equal(afterPrefetch.provider.filter(key=>key.startsWith('provider:[')).length,9);
  const expectedCoverKeys=[...new Set(prefetchState.jobs.flatMap(job=>job.catalogUrl?[job.catalogUrl]:[job.key,...job.aliasKeys].map(key=>'provider:'+key)))];
  const missingCoverKeys=expectedCoverKeys.filter(key=>!afterPrefetch.keys.includes(key));engineReport.coverKeysExpected=expectedCoverKeys.length;engineReport.coverKeysMissing=missingCoverKeys.length;
  assert.ok(expectedCoverKeys.length>0);assert.deepEqual(missingCoverKeys,[],'todas las portadas de la biblioteca de prueba deben estar en T26');

  const offlineMetricsStart=queries.length;
  await page.addInitScript(()=>Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>false}));
  await page.evaluate(()=>Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>false}));
  await page.locator('.shell-nav').getByRole('button',{name:'Biblioteca',exact:true}).click();
  await page.locator('.library-grid button').filter({hasText:'Mezcla'}).click();
  await page.getByRole('heading',{name:'Mezcla',exact:true}).waitFor();
  await page.waitForFunction(()=>{
   const rows=[...document.querySelectorAll('.library-detail .tracks>li')];
   return rows.length>=22&&rows.filter(row=>!row.textContent?.includes('Playlist 16')&&!row.textContent?.includes('Playlist 17')).every(row=>row.querySelector('.collection-track-art img'));
  },{},{timeout:30000});
  const rowState=await page.locator('.library-detail .tracks>li').evaluateAll(rows=>rows.map(row=>({text:row.textContent??'',image:!!row.querySelector('.collection-track-art img'),placeholder:row.querySelector('.collection-track-art')?.textContent?.trim()??''})));
  for(const spotifyTitle of ['Playlist 16','Playlist 17']){const row=rowState.find(row=>row.text.includes(spotifyTitle));assert.ok(row);assert.equal(row.image,true);}
  assert.equal(queries.slice(offlineMetricsStart).length,0,'las filas offline no deben solicitar red');
  engineReport.S2=await snapshot(page);verifyCards(engineReport.S2.cards);
  assert.deepEqual({cards:engineReport.S2.cards,homeCount:engineReport.S2.homeCount},S0,'S2 debe ser idéntico a S0');
  assert.deepEqual(engineReport.S2.groups,H1,'H2 debe ser igual a H1 por clave, tipo, título y pistas');
  for(const group of engineReport.S2.groups.filter(row=>row.kind==='album'))assert.ok(group.trackIds.some(id=>cloudA.library.some(track=>track.id===id)));
  engineReport.offlineRequests=queries.length-offlineMetricsStart;assert.equal(engineReport.offlineRequests,0);

  await page.getByRole('button',{name:'Configuración',exact:true}).click();
  await page.getByRole('button',{name:'Gestionar descargas',exact:true}).click();
  const visibleGroups=await page.locator('.storage-groups li').allTextContents();
  assert.ok(visibleGroups.some(text=>text.includes('Mezcla')),'Gestionar descargas debe mostrar la playlist descargada');
  engineReport.manageDownloads=visibleGroups;

  await page.reload();
  await mosaic.nth(3).waitFor({timeout:30000});
  assert.equal(await mosaic.count(),4);
  assert.equal(queries.length-offlineMetricsStart,0,'la recarga sin conexión no consulta portadas');
  verifyCards((await snapshot(page)).cards);
  const cacheBeforeAccountB=await inspectCache(page);assert.ok(cacheBeforeAccountB.provider.length>0);
  await page.getByRole('button',{name:'Configuración',exact:true}).click();
  activeUser=accountB;
  await page.evaluate(()=>Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>true}));
  await page.evaluate(()=>dispatchEvent(new StorageEvent('storage',{key:'pulso-account:changed:v1',newValue:JSON.stringify({version:1,type:'changed',source:crypto.randomUUID()})})));
  await page.waitForFunction(id=>window.testV75AccountId?.()===id,accountB,{timeout:30000});
  await page.waitForFunction(()=>{const root=document.querySelector('.pulso-app');return !!root&&root.getAttribute('data-setup-pending')!=='true';},{},{timeout:30000});
  await page.waitForFunction(()=>window.testV75Snapshot?.().cards.length===2,{},{timeout:45000});
  await page.evaluate(()=>Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>false}));
  await page.getByRole('button',{name:'Cerrar configuración',exact:true}).click();
  await page.locator('.shell-nav').getByRole('button',{name:'Biblioteca',exact:true}).click();
  const albumCards=page.locator('.library-grid .collection-card').filter({hasText:'Álbum ·'});
  await page.waitForFunction(()=>[...document.querySelectorAll('.library-grid .collection-card')].filter(card=>card.textContent?.includes('Álbum ·')).length===2,{},{timeout:30000});
  const albumImages=await albumCards.locator('.collection-cover__tile img').count();engineReport.accountBImages=albumImages;assert.equal(albumImages,0,'la cuenta B no debe ver portadas de A');
  assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  engineReport.status='PASS';
 }catch(error){
  engineReport.failures.push(String(error).split('\n')[0]);engineReport.error=String(error.stack??error);
  try{engineReport.debug=await page.evaluate(()=>({prefetch:window.testV75PrefetchState?.(),cards:window.testV75Snapshot?.().cards,
   rows:[...document.querySelectorAll('.library-detail .tracks>li')].map(row=>({title:row.querySelector('.collection-track-main strong')?.textContent??'',image:!!row.querySelector('.collection-track-art img'),cover:row.querySelector('.collection-track-art')?.textContent?.trim()??''}))}));}catch{}
  engineReport.queryKinds=queries.reduce((counts,row)=>(counts[row.kind]=(counts[row.kind]??0)+1,counts),{});
 }
 finally{await context.close();await browser.close();}
 return engineReport;
}

try{
 const appPlugin=mainInstrumentation();
 await build({configFile:false,define:{__PLAYLIST_RPC_MS__:'0',__PLAYLIST_M1__:'false'},plugins:[tailwindcss(),sdk(),appPlugin],worker:{plugins:()=>[sdk()]},logLevel:'error',build:{outDir:bundle,sourcemap:false}});
 await writeFile(resolve(bundle,'telegram-config.json'),JSON.stringify({api_id:12345,api_hash:'0'.repeat(32)}));
 server=await preview({configFile:false,build:{outDir:bundle},preview:{host:'127.0.0.1',port:0}});
 const origin='http://127.0.0.1:'+server.httpServer.address().port;
 for(const [engine,launcher] of [['chromium',chromium],['webkit',webkit]]){
  const only=process.env.V75_ENGINE;if(only&&only!==engine)continue;
  queries.length=0;activeImages=0;maxImages=0;activeUser=accountA;
  accountDocuments.set(accountA,{revision:1,document:cloudA.document});accountDocuments.set(accountB,{revision:1,document:cloudB.document});
  runs.push(await runEngine(engine,launcher,origin));
 }
}catch(error){errors.push(String(error.stack??error));}
finally{
 if(server)await new Promise(resolve=>server.httpServer.close(resolve));
 report.cleanup=await testWorkspace.cleanup();
 report.engines=Object.fromEntries(runs.map(run=>[run.engine,{status:run.status,lookupCount:run.lookupCount,fuzzyCount:run.fuzzyCount,maxImages:run.maxImages,providerRows:run.providerRows,offlineRequests:run.offlineRequests}]));
 await writeFile(resolve(logRoot,'R1-report.json'),JSON.stringify(report,null,2)+'\n');
 const failed=runs.filter(run=>run.status!=='PASS').map(run=>run.engine+':V75-R1');
 console.log(`R1 ${runs.length-failed.length}/${runs.length}`);
 if(failed.length)console.log('FAILED '+failed.join(', '));
 if(errors.length)console.log('FAILED setup');
 if(failed.length||errors.length)process.exitCode=1;
}
