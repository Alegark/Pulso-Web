// Native React/controller browser fixture; all provider responses are synthetic.
import assert from 'node:assert/strict';
import {build,preview} from 'vite';
import {chromium,webkit} from 'playwright-core';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';

const dir='.local/tmp/v90a/search-order';await mkdir(dir,{recursive:true});
await writeFile(`${dir}/fixture.html`,'<!doctype html><meta charset="utf-8"><div id="root"></div><script type="module" src="/tests/integration/music-search-combined-fixture.tsx"></script>');
await build({configFile:false,logLevel:'error',build:{outDir:`${dir}/build`,emptyOutDir:true,rolldownOptions:{input:`${dir}/fixture.html`}}});
const server=await preview({configFile:false,build:{outDir:`${dir}/build`},preview:{host:'127.0.0.1',port:0,strictPort:true}});
const origin=`http://127.0.0.1:${server.httpServer.address().port}`;
const json=body=>({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(body)});
const results=[];
async function run(engine,launcher){
 const browser=await launcher.launch({headless:true,...(engine==='chromium'?{executablePath:'/usr/bin/chromium'}:{})});
 const context=await browser.newContext({serviceWorkers:'block'});const requests=[];
 await context.route('**/*',async route=>{
  const u=new URL(route.request().url());if(u.origin===origin)return route.continue();
  requests.push(u.hostname);
  if(u.hostname==='lrclib.net')return route.fulfill(json([
   {id:1,trackName:'ColdPlay',artistName:'ColdPlay',albumName:'ColdPlay',duration:180},
   {id:2,trackName:'Yellow (Karaoke Version)',artistName:'Karaoke Stars',albumName:'Coldplay Hits',duration:266},
   {id:3,trackName:'Viva la Vida',artistName:'Coldplay',albumName:'Viva la Vida',duration:242}]));
  if(u.hostname==='itunes.apple.com'){
   await new Promise(resolve=>setTimeout(resolve,1200));
   const entity=u.searchParams.get('entity');let rows=[];
   if(entity==='album')rows=[
    {wrapperType:'collection',collectionType:'Album',collectionId:11,collectionName:'Coldplay Piano Lullabies EP',artistName:'Piano Dreamers',trackCount:6},
    {wrapperType:'collection',collectionType:'Album',collectionId:12,collectionName:'Parachutes',artistName:'Coldplay',trackCount:10},
    {wrapperType:'collection',collectionType:'Album',collectionId:13,collectionName:'Parachutes - EP',artistName:'Coldplay',trackCount:5}];
   if(entity==='musicArtist')rows=[{wrapperType:'artist',artistType:'Artist',artistId:42,artistName:'Coldplay'},{wrapperType:'artist',artistType:'Artist',artistId:43,artistName:'Coldplay Tribute Band'}];
   return route.fulfill(json({resultCount:rows.length,results:rows}));
  }
  return route.abort();
 });
 const report={engine,status:'FAIL',order:[],earlyLrclib:false,failure:null};
 try{
  const page=await context.newPage();page.on('pageerror',e=>console.error(e));page.setDefaultTimeout(8000);
  await page.addInitScript(()=>{
   window.__states=[];
   new MutationObserver(()=>{const ids=[...document.querySelectorAll('[data-suggestion-id]')].map(n=>n.getAttribute('data-suggestion-id'));if(ids.length)window.__states.push(ids);}).observe(document,{subtree:true,childList:true});
  });
  await page.goto(`${origin}/${dir}/fixture.html`);
  const input=page.getByLabel('Canción, álbum o artista',{exact:true});
  await input.fill('Coldplay');await input.press('Enter');
  await page.locator('[data-suggestion-id="lrclib:1"]').waitFor({timeout:15000});
  await page.locator('[data-suggestion-id="itunes:artist:42"]').waitFor();
  const order=await page.locator('[data-suggestion-id]').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('data-suggestion-id')));
  report.order=order;
  assert.equal(order[0],'itunes:artist:42','la primera fila de «Coldplay» es el artista');
  assert.ok(order.indexOf('itunes:album:12')<order.indexOf('itunes:album:13'),'álbum completo antes que EP');
  assert.ok(order.indexOf('itunes:album:13')<order.indexOf('itunes:album:11'),'álbum oficial antes que el EP de piano');
  assert.equal(order.at(-1),'lrclib:1','LRCLIB «ColdPlay · ColdPlay» al final');
  const states=await page.evaluate(()=>window.__states);
  report.earlyLrclib=states.some(ids=>ids.some(id=>id.startsWith('lrclib:'))&&!ids.some(id=>id.startsWith('itunes:')));
  assert.equal(report.earlyLrclib,false,'LRCLIB no se pinta antes del primer lote de iTunes');
  report.status='PASS';
 }catch(error){report.failure=String(error.stack??error).split('\n').slice(0,3).join(' | ');}
 finally{await context.close();await browser.close();}
 return report;
}
try{for(const [engine,launcher] of [['chromium',chromium],['webkit',webkit]])results.push(await run(engine,launcher));}
finally{await new Promise(resolve=>server.httpServer.close(resolve));}
await writeFile(`${dir}/report.json`,JSON.stringify(results,null,2)+'\n');
console.log('V90-C2 '+results.filter(r=>r.status==='PASS').length+'/'+results.length);
for(const r of results)if(r.status!=='PASS')console.log('FAILED '+r.engine+' '+r.failure+' order='+JSON.stringify(r.order));
if(results.some(r=>r.status!=='PASS'))process.exitCode=1;
