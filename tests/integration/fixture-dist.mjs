import {execFileSync} from 'node:child_process';
import {mkdir,realpath,rm} from 'node:fs/promises';
import {resolve,sep} from 'node:path';

/** Pilot and sample pages are fixtures: they exist only in a build made with PULSO_FIXTURE_PAGES=1. */
export async function buildFixtureDist(name){
 if(!/^[a-z0-9-]+$/.test(name))throw Error('Invalid fixture build name');
 const base=resolve('.local/tmp');await mkdir(base,{recursive:true});
 const dir=resolve(base,`${name}-fixture-dist-${process.pid}`);
 const env={...process.env,PULSO_FIXTURE_PAGES:'1',PULSO_DIST:dir};
 const run=args=>execFileSync(process.execPath,args,{env,stdio:'ignore'});
 run(['node_modules/vite/bin/vite.js','build','--outDir',dir]);
 run(['scripts/build-sw.mjs']);
 return {dir,async cleanup(){const real=await realpath(dir);if(!real.startsWith(base+sep))throw Error('Fixture build identity changed');await rm(real,{recursive:true,force:true});}};
}
