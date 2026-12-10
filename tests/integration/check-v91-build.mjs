// T58 P4/P5: initial bundle budget, precached lazy chunks and fixture pages built but never precached.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync,readdirSync,readFileSync} from 'node:fs';
import {mkdir,rm} from 'node:fs/promises';
import {resolve} from 'node:path';
import {initialBundle} from '../../scripts/initial-bundle-size.mjs';

const base=resolve('.local/tmp');await mkdir(base,{recursive:true});
const dirs=[];
function build(){
 const dir=resolve(base,`v91-build-${process.pid}-production`);dirs.push(dir);
 const env={...process.env,PULSO_DIST:dir};delete env.PULSO_FIXTURE_PAGES;
 execFileSync(process.execPath,['node_modules/vite/bin/vite.js','build','--outDir',dir],{env,stdio:'ignore'});
 execFileSync(process.execPath,['scripts/build-sw.mjs'],{env,stdio:'ignore'});
 return dir;
}
const report={};
try{
 const production=build(),sw=readFileSync(resolve(production,'sw.js'),'utf8');
 const size=initialBundle(production);report.initialKB=+(size.total/1024).toFixed(1);report.initialJsKB=+(size.js/1024).toFixed(1);
 assert.ok(size.total<=300*1024,`initial bundle ${report.initialKB} KB gzip exceeds 300 KB`);
 const initialCss=size.files.filter(f=>f.url.endsWith('.css')).map(f=>readFileSync(resolve(production,f.url.slice(1)),'utf8')).join('\n');
 assert.ok(/\.pulso-app\[data-setup-pending=(["']?)true\1\]\{visibility:hidden\}/.test(initialCss),'the data-setup-pending rule must be in the initial CSS');
 // Stable fixture routes stay published (cloudflare-retention requires them) but are never precached.
 for(const page of ['pilot.html','samples.html'])assert.equal(existsSync(resolve(production,page)),true,`${page} must be built`);
 for(const dir of ['fixtures','samples'])assert.equal(existsSync(resolve(production,dir)),true,`${dir}/ must be built`);
 const joined=/"(\/,\/index\.html,[^"]*)"/.exec(sw)?.[1];assert.ok(joined,'precache list not found in sw.js');const shell=joined.split(',');
 for(const route of shell)assert.ok(!/^\/(pilot\.html|samples\.html|fixtures\/|samples\/)/.test(route),`${route} must never be precached`);
 report.precacheList=shell.length;
 const assets=readdirSync(resolve(production,'assets'));
 const entry=new Set(size.files.map(f=>f.url.slice('/assets/'.length)));
 const lazy=assets.filter(name=>name.endsWith('.js')&&!entry.has(name));
 for(const name of ['SpotifyPlaylistImport','StorageSettings','DiagnosticsPanel','LocalBatchPanel','OrganizationPanel','LocalCopiesController'])assert.ok(lazy.some(f=>f.startsWith(name+'-')),`${name} must be a lazy chunk`);
 // Assets reachable only from the fixture pages are published but not precached.
 const fixtureOnly=new Set(),queue=['pilot.html','samples.html'];
 while(queue.length){const text=readFileSync(resolve(production,queue.pop()),'utf8');for(const name of assets)if(!fixtureOnly.has(name)&&text.includes(name)){fixtureOnly.add(name);if(/\.(js|css)$/.test(name))queue.push(`assets/${name}`);}}
 for(const name of assets)if(!sw.includes(`/assets/${name}`))assert.ok(fixtureOnly.has(name),`service worker must precache /assets/${name}`);
 for(const f of size.files)assert.ok(sw.includes(f.url),`initial ${f.url} must be precached`);
 for(const name of lazy.filter(n=>/^(SpotifyPlaylistImport|StorageSettings|DiagnosticsPanel|LocalBatchPanel|OrganizationPanel|LocalCopiesController)-/.test(n)))assert.ok(sw.includes(`/assets/${name}`),`lazy ${name} must be precached`);
 report.lazyChunks=lazy.length;report.precached=assets.length;
 report.passed=true;
}finally{for(const dir of dirs)await rm(dir,{recursive:true,force:true});console.log(JSON.stringify(report));}
