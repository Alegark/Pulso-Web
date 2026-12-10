// T58 P4/P5: initial bundle budget, precached lazy chunks and fixture pages kept out of production.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync,readdirSync,readFileSync} from 'node:fs';
import {mkdir,rm} from 'node:fs/promises';
import {resolve} from 'node:path';
import {initialBundle} from '../../scripts/initial-bundle-size.mjs';

const base=resolve('.local/tmp');await mkdir(base,{recursive:true});
const dirs=[];
function build(fixtures){
 const dir=resolve(base,`v91-build-${process.pid}-${fixtures?'fixtures':'production'}`);dirs.push(dir);
 const env={...process.env,PULSO_DIST:dir};delete env.PULSO_FIXTURE_PAGES;if(fixtures)env.PULSO_FIXTURE_PAGES='1';
 execFileSync(process.execPath,['node_modules/vite/bin/vite.js','build','--outDir',dir],{env,stdio:'ignore'});
 execFileSync(process.execPath,['scripts/build-sw.mjs'],{env,stdio:'ignore'});
 return dir;
}
const report={};
try{
 const production=build(false),sw=readFileSync(resolve(production,'sw.js'),'utf8');
 const size=initialBundle(production);report.initialKB=+(size.total/1024).toFixed(1);report.initialJsKB=+(size.js/1024).toFixed(1);
 assert.ok(size.total<=300*1024,`initial bundle ${report.initialKB} KB gzip exceeds 300 KB`);
 const initialCss=size.files.filter(f=>f.url.endsWith('.css')).map(f=>readFileSync(resolve(production,f.url.slice(1)),'utf8')).join('\n');
 assert.ok(/\.pulso-app\[data-setup-pending=(["']?)true\1\]\{visibility:hidden\}/.test(initialCss),'the data-setup-pending rule must be in the initial CSS');
 for(const page of ['pilot.html','samples.html']){
  assert.equal(existsSync(resolve(production,page)),false,`${page} must not be built without PULSO_FIXTURE_PAGES`);
  assert.equal(sw.includes(`/${page}`),false,`${page} must not be precached`);
 }
 const assets=readdirSync(resolve(production,'assets'));
 const entry=new Set(size.files.map(f=>f.url.slice('/assets/'.length)));
 const lazy=assets.filter(name=>name.endsWith('.js')&&!entry.has(name));
 for(const name of ['SpotifyPlaylistImport','StorageSettings','DiagnosticsPanel','LocalBatchPanel','OrganizationPanel','LocalCopiesController'])assert.ok(lazy.some(f=>f.startsWith(name+'-')),`${name} must be a lazy chunk`);
 for(const name of assets)assert.ok(sw.includes(`/assets/${name}`),`service worker must precache /assets/${name}`);
 report.lazyChunks=lazy.length;report.precached=assets.length;
 const fixtures=build(true),swFixtures=readFileSync(resolve(fixtures,'sw.js'),'utf8');
 for(const page of ['pilot.html','samples.html']){
  assert.equal(existsSync(resolve(fixtures,page)),true,`${page} must be built with PULSO_FIXTURE_PAGES=1`);
  assert.equal(swFixtures.includes(`/${page}`),true,`${page} must be precached when built`);
 }
 report.passed=true;
}finally{for(const dir of dirs)await rm(dir,{recursive:true,force:true});console.log(JSON.stringify(report));}
