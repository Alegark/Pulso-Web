import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,mkdtemp,rm} from 'node:fs/promises';
import {resolve} from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import {chromium,webkit} from 'playwright-core';
import {build,preview} from 'vite';
import {installRequiredAccountFixture} from './required-account-fixture.mjs';
import {createTestWorkspace} from './test-workspace.mjs';
const workspace=await createTestWorkspace('v74-logo');
let server,failures=0;
try{
 const out=resolve(workspace.dir,'bundle'),profiles=resolve(workspace.dir,'profiles');await mkdir(profiles);
 await build({configFile:false,plugins:[tailwindcss()],logLevel:'error',build:{outDir:out}});
 server=await preview({configFile:false,build:{outDir:out},preview:{host:'127.0.0.1',port:0}});
 const origin=`http://127.0.0.1:${server.httpServer.address().port}`;
 for(const [engine,launcher] of Object.entries({chromium,webkit})){
  const dir=await mkdtemp(resolve(profiles,`${engine}-`));
  const context=await launcher.launchPersistentContext(dir,{headless:true,...(engine==='chromium'?{executablePath:'/usr/bin/chromium',chromiumSandbox:true}:{}),serviceWorkers:'block',colorScheme:'dark'});
  try{
   await installRequiredAccountFixture(context,origin);
   let release;const held=new Promise(r=>release=r);
   await context.addInitScript(()=>{const f=window.fetch;window.fetch=(i,o)=>f(i,i==='/account-config.json'?{...o,signal:undefined}:o);});
   await context.route(`${origin}/account-config.json`,async route=>{await held;await route.fulfill({status:503});});
   const page=await context.newPage();await page.goto(origin);
   await page.getByRole('status').filter({hasText:'Comprobando tu sesión'}).waitFor({state:'attached'});
   async function check(id,fn){try{await fn();console.log(`${engine} ${id} PASS`);}catch(e){failures++;console.log(`${engine} ${id} FAIL: ${e.message.split('\n')[0]}`);}}
   const visible=()=>page.locator('.account-dialog__loading-logo img:visible');
   const set=async(theme,scheme)=>{await page.emulateMedia({colorScheme:scheme});await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);};
   const expectLogo=async name=>{const logo=visible();assert.equal(await logo.count(),1);assert.equal(await logo.getAttribute('src'),`/brand/pulso-logo-${name}.svg`);};
   await check('G01',async()=>{await set('light','dark');await expectLogo('claro');});
   await check('G02',async()=>{await set('dark','light');await expectLogo('oscuro');});
   await check('G03',async()=>{await set('system','light');await expectLogo('claro');await page.emulateMedia({colorScheme:'dark'});await expectLogo('oscuro');});
   await check('G04',async()=>{for(const [name,hash] of [['claro','6c8d9d514156504a464ff4e9482d164e2aea17a9a61cb2726067e084a9e92764'],['oscuro','0f27fa0abc68bd4c65da89194c09fd87037be2db2b2c20e8a5e058460aadbf98']]){const response=await page.request.get(`${origin}/brand/pulso-logo-${name}.svg`);assert.equal(response.status(),200);assert.equal(createHash('sha256').update(await response.body()).digest('hex'),hash);}for(const theme of ['light','dark']){await set(theme,theme);for(const logo of [visible(),page.locator('.account-dialog__loading-logo')]){const styles=await logo.evaluate(el=>{const s=getComputedStyle(el);return [s.filter,s.boxShadow,s.animationName];});assert.deepEqual(styles,['none','none','none']);}assert.equal(await visible().getAttribute('alt'),'Pulso Music');}});
   await check('G05',async()=>{assert.equal(await page.getByRole('dialog',{name:'Tu acceso a Pulso'}).locator('.account-dialog__loading-logo').count(),1);for(const theme of ['light','dark']){await set(theme,theme);await expectLogo(theme==='light'?'claro':'oscuro');}});
   await check('G06',async()=>{for(const size of [192,512]){const pixels=await page.evaluate(async size=>{const img=new Image();img.src=`/icons/pulso-${size}.png`;await img.decode();const canvas=document.createElement('canvas');canvas.width=canvas.height=size;const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0);return [[0,0],[size-1,0],[0,size-1],[size-1,size-1],[size/2,size/2],[size/2,size/4]].map(([x,y])=>Array.from(ctx.getImageData(x,y,1,1).data));},size);for(const corner of pixels.slice(0,4))assert.equal(corner[3],0);assert.equal(pixels[4][3],255);assert.equal(pixels[5][3],255);assert.notDeepEqual(pixels[4],pixels[5]);}});
   release();
  }finally{await context.close();await rm(dir,{recursive:true,force:true});}
 }
}finally{await new Promise(r=>server?.httpServer.close(r)??r());await workspace.cleanup();}
if(failures)process.exitCode=1;
