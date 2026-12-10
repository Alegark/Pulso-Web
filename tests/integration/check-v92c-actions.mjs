// T60 E1/E2/E3 in the real compiled app (Chromium and WebKit): shared album/playlist header,
// playing while local copies are still being checked, and favorites/playlist/theme queued
// while a song import is in progress. TESTONLY: synthetic account, audio, Telegram worker.
import {build,preview} from 'vite';
import tailwindcss from '@tailwindcss/vite';
import {chromium,webkit} from 'playwright-core';
import {writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {createTestWorkspace} from './test-workspace.mjs';
import {installRequiredAccountFixture} from './required-account-fixture.mjs';

const ws=await createTestWorkspace('v92c-actions');let server;const cases=[];
const trackField=(page,title)=>page.evaluate(async title=>{
 const db=await new Promise(r=>{const q=indexedDB.open('pulso-web-local-v1');q.onsuccess=()=>r(q.result);});
 try{return await new Promise(r=>{const q=db.transaction('tracks').objectStore('tracks').getAll();q.onsuccess=()=>{const t=q.result.find(x=>x.title===title||x.catalogChoice?.title===title);r(t?{id:t.id,assetId:t.assetId,favorite:t.favorite}:null);};});}finally{db.close();}
},title);
const firstEntryFavorite=page=>page.evaluate(async()=>{
 const db=await new Promise(r=>{const q=indexedDB.open('pulso-web-local-v1');q.onsuccess=()=>r(q.result);});
 try{const lists=await new Promise(r=>{const q=db.transaction('playlists').objectStore('playlists').getAll();q.onsuccess=()=>r(q.result);});
  const id=lists.find(l=>l.name==='Continuidad sintética').entries[0].trackId;
  return await new Promise(r=>{const q=db.transaction('tracks').objectStore('tracks').get(id);q.onsuccess=()=>r(q.result.favorite);});}finally{db.close();}
});
const entryTrack=(page,index)=>page.evaluate(async index=>{
 const db=await new Promise(r=>{const q=indexedDB.open('pulso-web-local-v1');q.onsuccess=()=>r(q.result);});
 try{const lists=await new Promise(r=>{const q=db.transaction('playlists').objectStore('playlists').getAll();q.onsuccess=()=>r(q.result);});
  const id=lists.find(l=>l.name==='Continuidad sintética').entries[index].trackId;
  return await new Promise(r=>{const q=db.transaction('tracks').objectStore('tracks').get(id);q.onsuccess=()=>r({id,favorite:q.result.favorite,assetId:q.result.assetId,revision:q.result.revision});});}finally{db.close();}
},index);
const themeRecord=page=>page.evaluate(async()=>{
 const db=await new Promise(r=>{const q=indexedDB.open('pulso-web-local-v1');q.onsuccess=()=>r(q.result);});
 try{return await new Promise(r=>{const q=db.transaction('settings').objectStore('settings').get('theme');q.onsuccess=()=>r(q.result??null);});}finally{db.close();}
});
try{
 await writeFile(`${ws.dir}/seed.html`,'<script type="module" src="/tests/integration/v92c-fixture.ts"></script>');
 await build({configFile:false,plugins:[tailwindcss()],logLevel:'error',build:{outDir:`${ws.dir}/bundle`,rolldownOptions:{input:{main:'index.html',seed:`${ws.dir}/seed.html`}}}});
 server=await preview({configFile:false,build:{outDir:`${ws.dir}/bundle`},preview:{host:'127.0.0.1',port:0}});
 const origin=`http://127.0.0.1:${server.httpServer.address().port}`;
 for(const [engine,launcher] of [['chromium',chromium],['webkit',webkit]]){
  if(process.env.PULSO_V92C_ENGINE&&process.env.PULSO_V92C_ENGINE!==engine)continue;
  const browser=await launcher.launch(engine==='chromium'?{headless:true,executablePath:'/usr/bin/chromium'}:{headless:true});
  try{
  for(const scenario of ['header','inspect','lanes','organize','reload','player','theme-expiry','search-header']){
   if(process.env.PULSO_V92C_SCENARIO&&process.env.PULSO_V92C_SCENARIO!==scenario)continue;
   console.log('RUN',engine,scenario);const context=await browser.newContext({serviceWorkers:'block',viewport:scenario==='search-header'?{width:390,height:844}:{width:1200,height:844}});
   try{
    await context.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin===origin||['blob:','data:'].includes(u.protocol))return r.continue();if(u.hostname==='itunes.apple.com'){
     const positions=scenario==='inspect'?[0,2]:scenario==='lanes'?[0,1,2,3,4]:[0,1,2];
     const album={wrapperType:'collection',collectionType:'Album',collectionId:201,collectionName:'Álbum sintético',artistName:'Artista sintético',trackCount:positions.length};
     const tracks=positions.map((i,index)=>({wrapperType:'track',kind:'song',collectionId:201,collectionName:'Álbum sintético',artistName:'Artista sintético',trackId:301+i,discNumber:1,discCount:1,trackNumber:index+1,trackCount:positions.length,trackName:`Sintética ${i}`,trackTimeMillis:30000}));
     const rows=u.pathname==='/lookup'?[album,...tracks]:u.searchParams.get('entity')==='album'?[album]:tracks;return r.fulfill({json:{resultCount:rows.length,results:rows},headers:{'access-control-allow-origin':'*'}});
    }return r.abort();});
    await installRequiredAccountFixture(context,origin);
    const page=await context.newPage();page.setDefaultTimeout(20000);
    await page.goto(`${origin}/${ws.dir}/seed.html`);await page.waitForFunction(()=>!!window.seedV69AlbumAndPlaylist);
    await page.evaluate(complete=>window.seedV69AlbumAndPlaylist(complete),scenario==='inspect');
    await page.evaluate(()=>window.seedV92cDestination());
    await page.addInitScript(({scenario})=>{
     delete Navigator.prototype.serviceWorker;
     window.v68Membership=title=>new Promise((resolve,reject)=>{const open=indexedDB.open('pulso-web-local-v1');open.onerror=()=>reject(open.error);open.onsuccess=()=>{const db=open.result,tx=db.transaction(['tracks','settings'],'readonly'),request=tx.objectStore('tracks').getAll();request.onsuccess=()=>{const track=request.result.find(row=>row.catalogChoice?.title===title||row.title===title);if(!track){resolve(null);return;}const membership=tx.objectStore('settings').get(['library-membership',1,track.id]);membership.onsuccess=()=>resolve(membership.result??null);};tx.oncomplete=()=>db.close();tx.onabort=()=>reject(tx.error);};});
     const native=window.Worker, log=window.__v68Log={search:[],download:[],cancel:[],active:0,max:0,events:[]};
     window.__v68HoldDownload=scenario.includes("next")||scenario.includes("pause")||scenario==="02c-preempt";
     window.__v68BotMode=scenario.includes("rate")?"rate-limit":"normal";
     const bytes=new Uint8Array(32044),v=new DataView(bytes.buffer);const put=(s,p)=>[...s].forEach((c,i)=>bytes[p+i]=c.charCodeAt(0));
     put("RIFF",0);v.setUint32(4,bytes.length-8,true);put("WAVEfmt ",8);v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,8000,true);v.setUint32(28,16000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);put("data",36);v.setUint32(40,bytes.length-44,true);bytes[100]=7;
     const envelope=m=>Object.fromEntries(["protocol","version","sessionId","accountRef","accountEpoch","providerRevision","queryId","requestId"].map(k=>[k,m[k]]));
     window.Worker=class{
      constructor(url,options){if(!String(url).includes("session.worker-")){const real=new native(url,options);if(String(url).includes("import.worker")){const post=real.postMessage.bind(real);real.postMessage=(message,transfer)=>{if(window.__v92HoldImport){window.__v92HeldImports.push(()=>post(message,transfer));return;}post(message,transfer);};}return real;}this.pending=null;}
      postMessage(m){
       const send=(command,extra,retryAt=null)=>queueMicrotask(()=>this.onmessage?.({data:{protocol:"pulso-bot-search",version:1,reply:{...envelope(command),...extra},sessionClosed:false,retryAt,retryBlocked:false}}));
       if(m.type==="restore"){log.restored=true;queueMicrotask(()=>this.onmessage?.({data:{version:2,session:m.session,request:m.request,phase:"connected",error:null,retryAt:null,delivery:null,binding:{accountRef:crypto.randomUUID(),accountEpoch:1},saved:{peerRef:crypto.randomUUID(),kind:"saved",name:"Mensajes guardados"},bots:[{providerRef:crypto.randomUUID(),username:"ivkmbot",label:"Bot sintético",status:"verified-profile",compatibility:"unverified"}]}}));}
       else if(m.type==="bot-search.search"){log.search.push({queryId:m.queryId,target:m.target});log.active++;log.max=Math.max(log.max,log.active);
        if(window.__v68BotMode==="rate-limit"){log.active--;const retryAt=Date.now()+60000;send(m,{type:"bot-search.error",error:"rate-limit",delivery:"acknowledged",retryAt,retryBlocked:false},retryAt);}
        else send(m,{type:"bot-search.result",delivery:"acknowledged",rows:[{rowRef:crypto.randomUUID(),kind:"audio",title:m.target.title,performer:m.target.artist,durationSeconds:Math.round(m.target.durationSeconds||2),mimeType:"audio/wav",bytes:bytes.length,correlation:"reply"}],expiresAt:Date.now()+60000,expectedTarget:m.target});
       }else if(m.type==="bot-search.download"){
        log.download.push(m.target);let cancelled=false;this.pending={m,cancel:()=>{cancelled=true;}};
        window.__v68ReleaseDownload=async()=>{if(cancelled)return;const audioBytes=bytes.slice();audioBytes[101]=m.target.title.endsWith('1')?1:2;const sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',audioBytes)),x=>x.toString(16).padStart(2,'0')).join('');if(cancelled)return;this.pending=null;log.active--;send(m,{type:"bot-search.downloaded",audio:{blob:new Blob([audioBytes],{type:"audio/wav"}),bytes:audioBytes.length,mime:"audio/wav",sha256,target:m.target}});};
        if(!window.__v68HoldDownload&&!(scenario==='02c-album-preempt'&&log.download.length===2))void window.__v68ReleaseDownload();
       }else if(m.type==="bot-search.cancel"){log.cancel.push(m.targetRequestId);if(this.pending){const original=this.pending.m;this.pending.cancel();this.pending=null;log.active--;send(original,{type:"bot-search.error",error:"cancelled",delivery:"acknowledged",retryAt:null,retryBlocked:false});}send(m,{type:"bot-search.cancelled",targetRequestId:m.targetRequestId});}
      }
      terminate(){}
     };
     const NativeAudio=window.Audio;window.Audio=function(...args){const audio=new NativeAudio(...args);window.__v68Audio=audio;for(const type of ["play","pause","playing","ended"])audio.addEventListener(type,()=>log.events.push(type));return audio;};
         // TESTONLY gates: hold the song import in its worker, and hold integrity reads of chosen assets.
     window.__v92HoldImport=['organize','reload','player','theme-expiry'].includes(scenario);window.__v92HeldImports=[];
     window.__v92ReleaseImport=()=>{window.__v92HoldImport=false;window.__v92HeldImports.splice(0).forEach(run=>run());};
     // The album copy scan reads one alias per track from "settings"; holding those reads keeps the scan in progress.
     const nativeGet=IDBObjectStore.prototype.get,onsuccess=Object.getOwnPropertyDescriptor(IDBRequest.prototype,'onsuccess').set,waiting=[];
     window.__v92Armed=false;
     IDBObjectStore.prototype.get=function(key){
      const request=nativeGet.call(this,key);
      if(window.__v92Armed&&this.name==='settings'&&Array.isArray(key)&&key[0]==='music-catalog-alias')Object.defineProperty(request,'onsuccess',{configurable:true,set(handler){onsuccess.call(request,event=>{if(!window.__v92Armed)handler.call(request,event);else waiting.push(()=>handler.call(request,event));});}});
      return request;
     };
     window.__v92Arm=()=>{window.__v92Armed=true;};
     window.__v92HeldReads=()=>waiting.length;
     window.__v92ReleaseScan=()=>{window.__v92Armed=false;waiting.splice(0).forEach(run=>run());};
    },{scenario});
    await page.goto(origin);
    await page.waitForFunction(()=>window.__v68Log.restored);
    const home=()=>page.locator('.shell-nav').getByRole('button',{name:'Inicio',exact:true});
    const openAlbum=async()=>{await home().click();await page.locator('.home-albums button').filter({hasText:'Álbum sintético'}).first().click();await page.locator('.album-page .album-tracks li').first().waitFor();};
    const openPlaylist=async()=>{await page.locator('.shell-nav').getByRole('button',{name:'Biblioteca',exact:true}).click();await page.getByRole('button',{name:'Playlists',exact:true}).click();await page.locator('.library-grid button').filter({hasText:'Continuidad sintética'}).click();await page.locator('.library-detail:not([hidden]) .tracks li').first().waitFor();};
    const header=async root=>root.locator('.collection-header').evaluate(h=>{
     const names=[...h.querySelectorAll('.collection-header__controls>*')].filter(e=>!e.classList.contains('pulso-visually-hidden')).map(e=>e.getAttribute('aria-label')||e.className||e.tagName);
     return {parts:[...h.children].map(c=>c.className),kind:h.querySelector('.collection-header__kind')?.textContent,meta:h.querySelector('.collection-header__meta')?.textContent,controls:names,
      visibleBusyText:[...h.querySelectorAll('*')].some(e=>e.children.length===0&&/Preparando audio/.test(e.textContent)&&!e.closest('.pulso-visually-hidden'))};});
    if(scenario==='header'){
     // E1: one header, same actions, correct accessible names, no visible "Preparando audio…".
     await openAlbum();
     const album=page.locator('.album-page'),albumHeader=await header(album);
     assert.deepEqual(albumHeader.parts,['collection-header__art','collection-header__info','collection-header__controls']);
     assert.match(albumHeader.meta,/^3 canciones( · .+)? · \d+ descargadas?$/);
     assert.equal(await album.locator('.album-play-btn,.album-shuffle-btn,.album-actions').count(),0);
     assert.equal(await album.locator('.collection-header').getByRole('button',{name:'Reproducir álbum',exact:true}).isEnabled(),true);
     assert.equal(await album.locator('.collection-header').getByRole('button',{name:'Reproducción aleatoria',exact:true}).isEnabled(),true);
     assert.equal(await album.locator('.collection-header').getByRole('button',{name:'Opciones del álbum',exact:true}).count(),1);
     assert.equal(await album.locator('.collection-header .collection-download').count(),1);
     assert.equal(albumHeader.visibleBusyText,false);
     await openPlaylist();
     const list=page.locator('.library-detail:not([hidden])'),listHeader=await header(list);
     assert.deepEqual(listHeader.parts,albumHeader.parts);
     assert.equal(listHeader.controls.length,albumHeader.controls.length);
     assert.deepEqual(listHeader.controls.map(c=>c.replace(/álbum|playlist/,'X')).slice(0,2),albumHeader.controls.map(c=>c.replace(/álbum|playlist/,'X')).slice(0,2));
     assert.match(listHeader.meta,/^3 canciones( · .+)? · \d+ descargadas?$/);
     assert.equal(listHeader.visibleBusyText,false);
     await list.getByRole('button',{name:'Reproducir playlist',exact:true}).click();
     await list.getByRole('button',{name:'Pausar playlist',exact:true}).waitFor();
     await list.getByRole('button',{name:'Pausar playlist',exact:true}).click();
     await list.getByRole('button',{name:'Reproducir playlist',exact:true}).waitFor();
     // Favorites: same header, "favoritos" in the labels.
     await list.getByRole('button',{name:'Volver a Biblioteca'}).click();
     await page.locator('.library-grid button').filter({hasText:'Favoritos'}).click();
     await page.locator('.library-detail:not([hidden]) .collection-header').getByRole('button',{name:'Reproducir favoritos',exact:true}).waitFor();
     // Shuffle (v89): a collection that is not playing starts at once and toggles the mode when it is.
     await page.locator('.library-detail:not([hidden])').getByRole('button',{name:'Volver a Biblioteca'}).click();
     await openAlbum();
     const shuffle=album.locator('.collection-header').getByRole('button',{name:'Reproducción aleatoria',exact:true});
     assert.equal(await shuffle.getAttribute('aria-pressed'),'false');
     await shuffle.click();
     await page.waitForFunction(()=>window.__v68Log.events.includes('playing'));
     await page.waitForFunction(()=>document.querySelector('.album-page .collection-shuffle')?.getAttribute('aria-pressed')==='true');
     await album.locator('.collection-header').getByRole('button',{name:'Pausar álbum',exact:true}).waitFor();
     await shuffle.click();
     await page.waitForFunction(()=>document.querySelector('.album-page .collection-shuffle')?.getAttribute('aria-pressed')==='false');
     cases.push(engine+': E1 header');
    }
    if(scenario==='inspect'){
     // E2: Play while the scan is still checking a local copy; the unchecked copy launches no download.
     await page.evaluate(()=>window.__v92Arm());
     await openAlbum();
     const album=page.locator('.album-page');
     await album.getByText('Comprobando copias locales…').waitFor({state:'attached'});
     await page.waitForFunction(()=>window.__v92HeldReads()>0);
     const play=album.getByRole('button',{name:/^(▶ )?Reproducir( álbum)?$/});
     assert.equal(await play.isEnabled(),true,'play must be enabled while copies are being checked');
     await play.click();
     await page.waitForFunction(()=>window.__v68Log.events.includes('playing'));
     await page.waitForTimeout(1500);
     assert.equal(await page.evaluate(()=>window.__v92HeldReads()>0),true,'scan still checking');
     assert.deepEqual(await page.evaluate(()=>({search:window.__v68Log.search.length,download:window.__v68Log.download.length})),{search:0,download:0});
     await page.evaluate(()=>window.__v92ReleaseScan());
     await album.getByText('Comprobando copias locales…').waitFor({state:'detached'});
     assert.deepEqual(await page.evaluate(()=>({search:window.__v68Log.search.length,download:window.__v68Log.download.length})),{search:0,download:0});
     cases.push(engine+': E2 play during inspection');
    }
    if(scenario==='organize'){
     // E3: a song import is in progress; favorite, add-to-playlist and theme stay usable and are saved afterwards.
     await openPlaylist();
     const list=page.locator('.library-detail:not([hidden])');
     await list.getByRole('button',{name:'Descargar playlist completa',exact:true}).click();
     await page.waitForFunction(()=>window.__v92HeldImports.length===1);
     const first=list.locator('.tracks>li').first();
     await first.locator('.track-actions-trigger').click();
     const favorite=page.getByRole('button',{name:'Favorito',exact:true});
     assert.equal(await favorite.isEnabled(),true,'favorite must stay enabled while a song is being saved');
     await favorite.click();
     await page.getByRole('button',{name:'Quitar favorito',exact:true}).waitFor();
     assert.equal(await page.getByRole('button',{name:'Quitar favorito',exact:true}).getAttribute('aria-busy'),'true');
     await page.getByRole('button',{name:'Quitar favorito',exact:true}).click();
     await page.getByRole('button',{name:'Favorito',exact:true}).waitFor();
     await page.getByRole('button',{name:'Favorito',exact:true}).click();
     await page.getByRole('button',{name:'Quitar favorito',exact:true}).waitFor();
     assert.equal(await firstEntryFavorite(page),false,'nothing is written while the import runs');
     await page.locator('details.track-actions-playlist>summary').first().click();
     await page.getByLabel('Playlist de destino').selectOption({label:'Destino sintético'});
     const add=page.getByRole('button',{name:'Añadir a playlist',exact:true});
     assert.equal(await add.isEnabled(),true);
     await add.click();
     await page.waitForFunction(()=>document.querySelector('.track-actions-playlist button[aria-busy="true"]'));
     // Theme: applied at once through the v89 copy, saved afterwards.
     await page.keyboard.press('Escape');
     // R2-2: the song being imported (entry 1 has no local audio yet) is favorited while it is saved. Saving it
     // attaches the new audio to this track and bumps its revision; the queued favorite must still be written.
     assert.equal((await entryTrack(page,1)).assetId,null,'the song being imported has no audio yet');
     await list.locator('.tracks>li').nth(1).locator('.track-actions-trigger').click();
     await page.getByRole('button',{name:'Favorito',exact:true}).click();
     await page.getByRole('button',{name:'Quitar favorito',exact:true}).waitFor();
     await page.keyboard.press('Escape');
     await page.getByRole('button',{name:'Configuración',exact:true}).click();
     await page.getByRole('heading',{name:'Configuración',level:2}).waitFor();
     const select=page.locator('.settings-appearance select');
     assert.equal(await select.isEnabled(),true,'theme select enabled');
     await select.selectOption('dark');
     assert.equal(await page.evaluate(()=>document.documentElement.dataset.theme),'dark');
     assert.equal(await page.evaluate(()=>localStorage.getItem('pulso-theme')),'dark','theme copy for theme-boot');
     assert.equal(await themeRecord(page),null,'theme is not written while the import runs');
     await page.evaluate(()=>window.__v92ReleaseImport());
     const settled=async()=>page.evaluate(async()=>{const db=await new Promise(r=>{const q=indexedDB.open('pulso-web-local-v1');q.onsuccess=()=>r(q.result);});try{const get=(store,key)=>new Promise(r=>{const q=key===undefined?db.transaction(store).objectStore(store).getAll():db.transaction(store).objectStore(store).get(key);q.onsuccess=()=>r(q.result);});const lists=await get('playlists'),tracks=await get('tracks'),theme=await get('settings','theme');const first=lists.find(l=>l.name==='Continuidad sintética').entries[0].trackId;return tracks.find(t=>t.id===first).favorite===true&&lists.find(l=>l.name==='Destino sintético').entries.length===1&&theme==='dark';}finally{db.close();}});
     for(let i=0;i<150&&!await settled();i++)await page.waitForTimeout(200);
     assert.equal(await settled(),true,'favorite, playlist addition and theme are saved after the import');
     assert.equal(await firstEntryFavorite(page),true);
     const imported=await entryTrack(page,1);
     assert.notEqual(imported.assetId,null,'the import attached its audio to the favorited track');
     assert.equal(imported.favorite,true,'the favorite queued for the song being imported is saved');
     // R2-6: nothing stays marked as busy once everything is saved.
     await page.keyboard.press('Escape');
     await page.getByRole('button',{name:'Inicio',exact:true}).first().click().catch(()=>{});
     await openPlaylist();
     await list.locator('.tracks>li').nth(1).locator('.track-actions-trigger').click();
     assert.equal(await page.locator('dialog[open] [aria-busy="true"]').count(),0,'no aria-busy is left after saving');
     assert.equal(await page.getByRole('button',{name:'Quitar favorito',exact:true}).count(),1);
     cases.push(engine+': E3 queued organization');
    }
    if(scenario==='lanes'){
     // R2-6: a 5-song album scans with at most 4 simultaneous inspections, and a song still being
     // downloaded (entry 1 has no local audio) neither blocks playing the local ones nor starts a download.
     await page.evaluate(()=>window.__v92Arm());
     await openAlbum();
     const album=page.locator('.album-page');
     await album.getByText('Comprobando copias locales…').waitFor({state:'attached'});
     await page.waitForFunction(()=>window.__v92HeldReads()>=4);
     await page.waitForTimeout(800);
     assert.equal(await page.evaluate(()=>window.__v92HeldReads()),4,'exactly four inspections run at once');
     const play=album.getByRole('button',{name:/^(▶ )?Reproducir( álbum)?$/});
     await play.click();
     await page.waitForFunction(()=>window.__v68Log.events.includes('playing'));
     assert.deepEqual(await page.evaluate(()=>({search:window.__v68Log.search.length,download:window.__v68Log.download.length})),{search:0,download:0},'the pending song starts no download during the scan');
     await page.evaluate(()=>window.__v92ReleaseScan());
     await album.getByText('Comprobando copias locales…').waitFor({state:'detached'});
     assert.deepEqual(await page.evaluate(()=>({search:window.__v68Log.search.length,download:window.__v68Log.download.length})),{search:0,download:0});
     cases.push(engine+': R2 four inspections, pending song during scan');
    }
    if(scenario==='reload'){
     // R2-3: a favorite shown as done while a song is saving survives closing the app and is saved on reopening.
     await openPlaylist();
     const list=page.locator('.library-detail:not([hidden])');
     await list.getByRole('button',{name:'Descargar playlist completa',exact:true}).click();
     await page.waitForFunction(()=>window.__v92HeldImports.length===1);
     await list.locator('.tracks>li').nth(0).locator('.track-actions-trigger').click();
     await page.getByRole('button',{name:'Favorito',exact:true}).click();
     await page.getByRole('button',{name:'Quitar favorito',exact:true}).waitFor();
     assert.equal((await entryTrack(page,0)).favorite,false,'not written yet');
     await page.reload();
     await page.waitForFunction(()=>window.__v68Log.restored);
     for(let i=0;i<100&&(await entryTrack(page,0)).favorite!==true;i++)await page.waitForTimeout(200);
     assert.equal((await entryTrack(page,0)).favorite,true,'the queued favorite is saved after reloading');
     assert.equal(await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('pulso:organization-intents:v1:')).length),0,'the saved queue is cleared once applied');
     cases.push(engine+': R2 queue survives a reload');
    }
    if(scenario==='player'){
     // R2-4: the player favorite uses the same queue and stays usable while a song is being saved.
     await openPlaylist();
     const list=page.locator('.library-detail:not([hidden])');
     await list.locator('.tracks>li').first().getByRole('button',{name:/^Escuchar /}).click();
     await page.waitForFunction(()=>window.__v68Log.events.includes('playing'));
     await list.getByRole('button',{name:'Descargar playlist completa',exact:true}).click();
     await page.waitForFunction(()=>window.__v92HeldImports.length===1);
     await page.locator('.mini-player').getByRole('button',{name:'Ampliar reproductor',exact:true}).click();
     const heart=page.locator('#player .np-favorite');
     await heart.waitFor();
     assert.equal(await heart.isEnabled(),true,'the player favorite is enabled while a song is saving');
     assert.equal(await heart.getAttribute('aria-pressed'),'false');
     await heart.click();
     await page.waitForFunction(()=>document.querySelector('#player .np-favorite')?.getAttribute('aria-pressed')==='true');
     assert.equal(await heart.getAttribute('aria-busy'),'true','the pending state is shown');
     assert.equal(await heart.isEnabled(),true,'still enabled after queuing');
     await page.evaluate(()=>window.__v92ReleaseImport());
     for(let i=0;i<150&&(await entryTrack(page,0)).favorite!==true;i++)await page.waitForTimeout(200);
     assert.equal((await entryTrack(page,0)).favorite,true,'the player favorite is saved after the import');
     await page.waitForFunction(()=>!document.querySelector('#player .np-favorite')?.hasAttribute('aria-busy'));
     cases.push(engine+': R2 player favorite uses the queue');
    }
    if(scenario==='theme-expiry'){
     // R2-10: a queued theme that is dropped (here: older than its time limit) leaves IndexedDB and the visible theme equal.
     const before=await page.evaluate(()=>document.documentElement.dataset.theme);
     await openPlaylist();
     const list=page.locator('.library-detail:not([hidden])');
     await list.getByRole('button',{name:'Descargar playlist completa',exact:true}).click();
     await page.waitForFunction(()=>window.__v92HeldImports.length===1);
     await page.getByRole('button',{name:'Configuración',exact:true}).click();
     await page.getByRole('heading',{name:'Configuración',level:2}).waitFor();
     const next=before==='dark'?'light':'dark';
     await page.locator('.settings-appearance select').selectOption(next);
     assert.equal(await page.evaluate(()=>document.documentElement.dataset.theme),next);
     assert.equal(await themeRecord(page),null);
     const realNow=await page.evaluate(()=>{const native=Date.now.bind(Date);window.__v92Real=native;Date.now=()=>native()+25*3600*1000;return native();});
     await page.keyboard.press('Escape');
     await page.getByRole('button',{name:'Cerrar configuración'}).click().catch(()=>{});
     await page.locator('.shell-nav').getByRole('button',{name:'Inicio',exact:true}).click().catch(()=>{});
     await page.waitForFunction(b=>document.documentElement.dataset.theme===b,before);
     assert.equal(await page.evaluate(()=>localStorage.getItem('pulso-theme')),before,'the boot copy follows the visible theme');
     assert.equal(await themeRecord(page),null,'IndexedDB never received the dropped theme');
     await page.evaluate(()=>{Date.now=window.__v92Real;window.__v92ReleaseImport();});
     await page.waitForTimeout(1500);
     assert.equal(await themeRecord(page),null,'the dropped theme is not written later');
     cases.push(engine+': R2 dropped theme reverts');
    }
    if(scenario==='search-header'){
     // R2-1: on a phone the app header collapses only while the search page is on screen.
     const settings=page.getByRole('button',{name:'Configuración',exact:true});
     await page.locator('.shell-nav').getByRole('button',{name:'Buscar',exact:true}).click();
     const input=page.locator('.music-search input[type=search]');
     await input.waitFor();
     assert.equal(await settings.isVisible(),true,'header intact before searching');
     await input.focus();await input.fill('Álbum sintético');
     await page.waitForFunction(()=>document.querySelector('.pulso-app')?.dataset.searchActive==='true');
     assert.equal(await settings.isVisible(),false,'header collapsed while searching');
     await page.locator('.shell-nav').getByRole('button',{name:'Inicio',exact:true}).click();
     await settings.waitFor({state:'visible'});
     assert.equal(await page.evaluate(()=>document.querySelector('.pulso-app')?.dataset.searchActive),undefined,'no collapsed header outside Buscar');
     await page.locator('.shell-nav').getByRole('button',{name:'Biblioteca',exact:true}).click();
     assert.equal(await settings.isVisible(),true,'Configuración visible in Biblioteca');
     await page.locator('.shell-nav').getByRole('button',{name:'Buscar',exact:true}).click();
     await page.waitForFunction(()=>document.querySelector('.pulso-app')?.dataset.searchActive==='true');
     cases.push(engine+': R2 header after searching');
    }
   }catch(error){
    const body=await context.pages().at(-1)?.locator('body').innerText().catch(()=>'');
    const state=await context.pages().at(-1)?.evaluate(()=>({log:{...window.__v68Log,restored:undefined},held:window.__v92HeldReads?.(),playing:[...document.querySelectorAll('audio')].map(a=>a.src.slice(-20)+':'+a.paused),status:[...document.querySelectorAll('[role=status]')].map(e=>e.textContent).filter(Boolean)})).catch(()=>null);
    throw new Error(`${engine}/${scenario} @${(error.stack.split('\n').find(l=>l.includes('actions.mjs:'))??'').trim().split('actions.mjs:')[1]}: ${error.message.replace(/\s+/g,' ').slice(0,300)} STATE=${JSON.stringify(state)} BODY=${String(body).replace(/\s+/g,' ').slice(0,500)}`);
   }finally{await context.close();}
  }
  }finally{await browser.close();}
 }
 console.log('PASS',cases.length,cases.join('; '));
}catch(error){console.error('FAIL',error.stack||error);process.exitCode=1;}
finally{if(server)await new Promise(r=>server.httpServer.close(r));await ws.cleanup();}
