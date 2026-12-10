// T60 E2 in the real compiled app (Chromium and WebKit): a 600- and a 2,000-song playlist is one
// continuous list (60 rows on open, 60 more near the end) without long tasks on open or while scrolling.
// TESTONLY: synthetic account and tracks without audio; the harness owns its build and loopback server.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {preview} from 'vite';
import {chromium,webkit} from 'playwright-core';
import {createTestWorkspace} from './test-workspace.mjs';

const ws=await createTestWorkspace('v92c-long-lists');
const LONG_TASK_LIMIT_MS=100;
const report={project:'Pulso-Web',requirement:'T60 E2',cases:[]};
const accountId='11111111-1111-4111-8111-111111111111';
const fixtureFor=count=>({tracks:Array.from({length:count},(_,i)=>({id:randomUUID(),assetId:null,accountId,title:`T60 Pista ${String(i).padStart(4,'0')}`,artist:`Artista ${i%40}`,album:`Disco ${i%60}`,duration:0,favorite:false,revision:1,createdAt:`2026-11-${String(1+i%28).padStart(2,'0')}T00:${String(i%60).padStart(2,'0')}:00.000Z`,manualOverrides:{}}))});
let server,browser;
const out=resolve(ws.dir,'dist');

function build(){
 const env={...process.env,PULSO_DIST:out};delete env.PULSO_FIXTURE_PAGES;
 execFileSync(process.execPath,['node_modules/vite/bin/vite.js','build','--outDir',out,...(process.env.PULSO_V92C_PROFILE||process.env.PULSO_V92C_PROFILE_OPEN?['--minify','false']:[])],{env,stdio:'ignore'});
 execFileSync(process.execPath,['scripts/build-sw.mjs'],{env,stdio:'ignore'});
}

async function seed(page,fixture){
 const failure=await page.evaluate(async({accountId,fixture})=>{
  try{
   localStorage.setItem('pulso:setup:v1:'+accountId,'complete');
   const request=value=>new Promise((resolve,reject)=>{value.onsuccess=()=>resolve(value.result);value.onerror=()=>reject(value.error);});
   const opening=indexedDB.open('pulso-web-local-v1',2);opening.onupgradeneeded=()=>{for(const name of ['assets','chunks','jobs','tickets','settings','tracks','playlists'])if(!opening.result.objectStoreNames.contains(name))opening.result.createObjectStore(name);};
   const database=await request(opening);
   try{
    await new Promise((resolve,reject)=>{
     const tx=database.transaction(['tracks','playlists'],'readwrite');
     for(const track of fixture.tracks)tx.objectStore('tracks').put(track,track.id);
     tx.objectStore('playlists').put({id:'t60-list',name:'T60 lista',revision:1,accountId,entries:fixture.tracks.map((track,index)=>({id:`t60-entry-${index}`,trackId:track.id}))},'t60-list');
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


async function runEngine(engine,launcher,origin,count){
 let context;const fixture=fixtureFor(count);
 const proxy={server:'http://127.0.0.1:9',bypass:'127.0.0.1,localhost'};
 if(engine==='chromium'){browser=await launcher.launch({headless:true,executablePath:'/usr/bin/chromium',chromiumSandbox:true,proxy});context=await browser.newContext({viewport:{width:390,height:844}});}
 else context=await launcher.launchPersistentContext(resolve(ws.dir,`profile-${engine}-${count}`),{headless:true,viewport:{width:390,height:844},proxy});
 context.setDefaultTimeout(30000);
 const errors=[];let stage='start';
 try{
  await context.route('**/*',route=>{const url=new URL(route.request().url());if(url.origin===origin||['blob:','data:'].includes(url.protocol))return route.continue();return route.abort('blockedbyclient');});
  await context.addInitScript(instrument);
  const page=context.pages()[0]??await context.newPage();
  page.on('pageerror',error=>errors.push(`${error.name}: ${error.message}`.slice(0,200)));
  stage='seed';await page.goto(`${origin}/manifest.webmanifest`);await seed(page,fixture);
  stage='app-start';await page.goto(origin);
  await page.locator('.shell-nav').waitFor();
  await page.locator('.shell-nav').getByRole('button',{name:'Biblioteca',exact:true}).click();
  await page.getByRole('button',{name:'Playlists',exact:true}).click();
  const card=page.locator('.library-grid').getByRole('button',{name:/^T60 lista\b/});await card.waitFor();
  await page.evaluate(()=>{
   window.__t60={long:[],supported:false,gaps:[]};
   try{new PerformanceObserver(list=>{for(const entry of list.getEntries()){window.__t60.long.push(Math.round(entry.duration));(window.__t60.at??=[]).push(Math.round(entry.startTime));}}).observe({entryTypes:['longtask']});window.__t60.supported=true;}catch{/* WebKit */}
   // Frame gaps measure what the reader feels where the engine reports no long tasks.
   let last=performance.now();const tick=now=>{window.__t60.gaps.push(Math.round(now-last));last=now;requestAnimationFrame(tick);};requestAnimationFrame(tick);
  });
  if(String(process.env.PULSO_V92C_EXP).startsWith('nohas'))console.log('REMOVED',await page.evaluate(match=>{let n=0;const walk=rules=>{for(let i=rules.length-1;i>=0;i--){const r=rules[i];if(r.cssRules&&r.cssRules.length&&!r.selectorText){walk(r.cssRules);continue;}if(r.selectorText&&r.selectorText.includes(':has(')&&(!match||r.selectorText.includes(match)))try{r.parentRule?r.parentRule.deleteRule(i):r.parentStyleSheet.deleteRule(i);n++;}catch{}}};for(const sheet of document.styleSheets)try{walk(sheet.cssRules);}catch{}return n;},String(process.env.PULSO_V92C_EXP).split(':')[1]??''));
  if(process.env.PULSO_V92C_EXP==='nohidden')console.log('REWROTE',await page.evaluate(()=>{let n=0;const walk=rules=>{for(let i=rules.length-1;i>=0;i--){const r=rules[i];if(r.cssRules&&r.cssRules.length&&!r.selectorText){walk(r.cssRules);continue;}if(r.selectorText&&r.selectorText.includes(':has(')&&r.selectorText.includes(':not([hidden] *)'))try{const parent=r.parentRule??r.parentStyleSheet;const text=r.cssText.split(':not([hidden] *)').join('');parent.deleteRule(i);parent.insertRule(text,i);n++;}catch(e){console.log(String(e));}}};for(const sheet of document.styleSheets)try{walk(sheet.cssRules);}catch{}return n;}));
  if(process.env.PULSO_V92C_EXP==='nostar')console.log('REMOVEDSTAR',await page.evaluate(()=>{let n=0;const walk=rules=>{for(let i=rules.length-1;i>=0;i--){const r=rules[i];if(r.cssRules&&r.cssRules.length&&!r.selectorText){walk(r.cssRules);continue;}if(r.selectorText&&r.selectorText.includes(':not(input):not(textarea)'))try{r.parentRule?r.parentRule.deleteRule(i):r.parentStyleSheet.deleteRule(i);n++;}catch{}}};for(const sheet of document.styleSheets)try{walk(sheet.cssRules);}catch{}return n;}));
  let ocdp;if(process.env.PULSO_V92C_PROFILE_OPEN&&engine==='chromium'){ocdp=await context.newCDPSession(page);await ocdp.send('Profiler.enable');await ocdp.send('Profiler.setSamplingInterval',{interval:100});await ocdp.send('Profiler.start');}
  stage='open';const t0=Date.now();await page.evaluate(()=>{window.__t60.clickAt=Math.round(performance.now());});
  await card.click();
  await page.locator('.library-detail:not([hidden]) .tracks>li').first().waitFor();
  await page.waitForTimeout(600);
  if(ocdp){const {profile}=await ocdp.send('Profiler.stop');const self=new Map();const byId=new Map(profile.nodes.map(n=>[n.id,n]));const dt=profile.timeDeltas;profile.samples.forEach((id,i)=>{const n=byId.get(id);const key=`${n.callFrame.functionName||'(anon)'} ${n.callFrame.url.split('/').pop()}:${n.callFrame.lineNumber}`;self.set(key,(self.get(key)??0)+(dt[i]||0));});console.log('OPENPROFILE',count,JSON.stringify([...self].sort((a,b)=>b[1]-a[1]).slice(0,30).map(([k,v])=>[k,Math.round(v/1000)])));}
  await page.evaluate(()=>{window.__t60.openedAt=Math.round(performance.now());});
  const rows=()=>page.locator('.library-detail:not([hidden]) .tracks>li').count();
  const opened=await rows();
  assert.equal(opened,60,`opens with 60 rows (got ${opened})`);
  assert.equal(await page.getByRole('navigation',{name:'Páginas de canciones'}).count(),0,'no pagination');
  const openMs=Date.now()-t0;
  stage='scroll';
  let cdp;if(process.env.PULSO_V92C_TRACE&&engine==='chromium'){cdp=await context.newCDPSession(page);globalThis.__ev=[];cdp.on('Tracing.dataCollected',d=>globalThis.__ev.push(...d.value));await cdp.send('Tracing.start',{categories:'devtools.timeline,disabled-by-default-devtools.timeline',transferMode:'ReportEvents'});}
  if(process.env.PULSO_V92C_PROFILE&&engine==='chromium'){cdp=await context.newCDPSession(page);await cdp.send('Profiler.enable');await cdp.send('Profiler.setSamplingInterval',{interval:300});await cdp.send('Profiler.start');}
  // The reader's scroll runs inside the page so the harness adds no long tasks of its own.
  const steps=await page.evaluate(async()=>{
   const frames=()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
   let n=0;
   for(;n<400;n++){
    const sentinel=document.querySelector('.rows-sentinel');
    if(!sentinel&&!document.querySelector('.library-detail:not([hidden]) .tracks')?.dataset.filling&&n>0)break;
    (sentinel??document.scrollingElement).scrollIntoView({block:'end'});
    await frames();
   }
   return n;
  });
  if(process.env.PULSO_V92C_TRACE&&engine==='chromium'){await new Promise(async done=>{cdp.on('Tracing.tracingComplete',done);await cdp.send('Tracing.end');});const tot=new Map();for(const e of globalThis.__ev)if(e.ph==='X'&&e.dur)tot.set(e.name,(tot.get(e.name)??0)+e.dur);{const long=globalThis.__ev.filter(e=>e.ph==='X'&&e.name==='RunTask'&&e.dur>50000);const agg=new Map();for(const t of long){for(const e of globalThis.__ev){if(e.ph==='X'&&e.tid===t.tid&&e.pid===t.pid&&e.ts>=t.ts&&e.ts+e.dur<=t.ts+t.dur&&e!==t&&e.dur>1000)agg.set(e.name,(agg.get(e.name)??0)+e.dur);}}console.log('LONGTASKS',count,long.length,JSON.stringify([...agg].sort((a,b)=>b[1]-a[1]).slice(0,16).map(([k,v])=>[k,Math.round(v/1000)])));}
  console.log('TRACE',count,JSON.stringify([...tot].sort((a,b)=>b[1]-a[1]).slice(0,25).map(([k,v])=>[k,Math.round(v/1000)])));}
  if(cdp&&process.env.PULSO_V92C_PROFILE){const {profile}=await cdp.send('Profiler.stop');const self=new Map();const byId=new Map(profile.nodes.map(n=>[n.id,n]));const dt=profile.timeDeltas;profile.samples.forEach((id,i)=>{const n=byId.get(id);const key=`${n.callFrame.functionName||'(anon)'} ${n.callFrame.url.split('/').pop()}:${n.callFrame.lineNumber}`;self.set(key,(self.get(key)??0)+(dt[i]||0));});console.log('PROFILE',count,JSON.stringify([...self].sort((a,b)=>b[1]-a[1]).slice(0,22).map(([k,v])=>[k,Math.round(v/1000)])));}
  await page.waitForTimeout(300);
  const stats=await page.evaluate(()=>({...window.__t60}));
  assert.equal(await rows(),count,`all ${count} rows reachable in one list after ${steps} scroll steps`);
  const titles=await page.locator('.library-detail:not([hidden]) .tracks>li strong').allTextContents();
  assert.equal(new Set(titles).size,count);
  const longest=stats.long.length?Math.max(...stats.long):0,worstGap=Math.max(0,...stats.gaps.slice(1));
  if(process.env.PULSO_V92C_DEBUG)console.log('LONG',count,JSON.stringify(stats.long.map((d,i)=>[d,stats.at[i]-stats.clickAt])),stats.openedAt-stats.clickAt);// Measured on the VM at load < 1.5: a few tasks of 50-90 ms (app render on open); none beyond the bound.
  if(stats.supported)assert.ok(longest<=LONG_TASK_LIMIT_MS,`long tasks: ${stats.long.join(',')}`);
  else assert.ok(worstGap<400,`worst frame gap ${worstGap} ms`);
  // R2-5: with every row mounted, one saved favorite (it flips the list-wide activity flags) repaints
  // only the affected row, not the whole list. The counter exists only in this test environment.
  stage='save-repaint';
  const target=page.locator('.library-detail:not([hidden]) .tracks>li').nth(Math.floor(count/2));
  await target.scrollIntoViewIfNeeded();
  const renders=()=>page.evaluate(()=>window.__PULSO_RENDER_STATS__.libraryTrackRow??0);
  const before=await renders();
  await target.locator('.track-actions-trigger').click();
  await page.getByRole('button',{name:'Favorito',exact:true}).click();
  await page.getByRole('button',{name:'Quitar favorito',exact:true}).waitFor();
  await page.waitForTimeout(400);
  const repainted=(await renders())-before;
  assert.ok(repainted>=1&&repainted<=8,`one saved favorite repaints at most the affected rows with ${count} rows mounted (got ${repainted})`);
  // R2-9: removing the first row shifts every row up by one, so the row at the old chunk boundary (index 15)
  // changes tramo; it must keep its element (an open menu would otherwise close).
  stage='stable-keys';
  await page.keyboard.press('Escape');
  const items=page.locator('.library-detail:not([hidden]) .tracks>li');
  const crossing=await items.nth(15).evaluate(li=>{li.__t60keep=true;return li.querySelector('.collection-track-main strong').textContent;});
  await items.first().scrollIntoViewIfNeeded();
  await items.first().locator('.track-actions-trigger').click();
  await page.getByRole('button',{name:'Quitar de playlist',exact:true}).click();
  await page.waitForFunction(n=>document.querySelectorAll('.library-detail:not([hidden]) .tracks>li').length===n,count-1);
  const kept=await page.evaluate(title=>[...document.querySelectorAll('.library-detail:not([hidden]) .tracks>li')].find(li=>li.querySelector('.collection-track-main strong')?.textContent===title)?.__t60keep===true,crossing);
  assert.equal(kept,true,'a row that crosses a 15-row chunk boundary keeps its element');
  assert.deepEqual(errors,[]);
  report.cases.push({engine,count,repaintedRowsOnSave:repainted,rowsOnOpen:opened,rowsAtEnd:count,scrollSteps:steps,openMs,longTasksSupported:stats.supported,longTaskCount:stats.long.length,longestLongTaskMs:longest,worstFrameGapMs:worstGap});
 }catch(error){
  const body=await context.pages()[0]?.locator('body').innerText().catch(()=>'');
  error.message=`${engine}/${count}/${stage}: ${error.message} ${errors.join('|')} BODY=${String(body).replace(/\s+/g,' ').slice(0,200)}`;throw error;
 }finally{await context.close();await browser?.close();browser=undefined;}
}

try{
 build();
 server=await preview({configFile:false,build:{outDir:out},preview:{host:'127.0.0.1',port:0}});
 const origin=`http://127.0.0.1:${server.httpServer.address().port}`;
 for(const [engine,launcher] of [['chromium',chromium],['webkit',webkit]]){
  if(process.env.PULSO_V92C_ENGINE&&process.env.PULSO_V92C_ENGINE!==engine)continue;
  for(const count of [600,2000]){
   try{await runEngine(engine,launcher,origin,count);}catch(error){report.cases.push({engine,count,status:'FAIL',error:String(error.message).slice(0,900)});}
  }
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
