import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {readFile, realpath, stat, mkdir, mkdtemp, rm} from 'node:fs/promises';
import {extname, resolve, sep} from 'node:path';
import {chromium, webkit} from 'playwright-core';
import {chromiumPath, chromiumSkipReason} from './chromium-path.mjs';
let loopbackRedirectTargets=0;

// The compiled shell suite owns its synthetic SDK, loopback server and teardown.
if (process.argv.length === 3 && process.argv[2] === 'download-autoheal') {
  await import('../tests/integration/check-playlist-resume-main.mjs');
  process.exit(process.exitCode ?? 0);
}

const cases = {
  'metadata-rescan': ['metadata-rescan.html','pulsoMetadataRescan'],
  'album-source': ['album-source.html','pulsoAlbumSource'],
  // R57 isolated fixture entry. All LRCLIB requests are fulfilled locally; no API traffic.
  lrclib: ['lrclib.html', 'pulsoLrclib', async context => {
    let mode='normal',requests=0,blocked=0,unsafeHeaders=0,redirectTargets=0;
    await context.addCookies([{name:'r57synthetic',value:'must-not-send',domain:'lrclib.net',path:'/',secure:true,sameSite:'None'}]);
    const modes=new Set(['normal','plain','instrumental','not-found','conflict','bad-mime','bad-json','oversize','429','503','redirect','hold','network']);
    await context.exposeBinding('lrclibFixture',(_,next)=>{
      if(!modes.has(next))throw new Error('Invalid fixture');mode=next;
      return {requests,blocked,unsafeHeaders,redirectTargets:redirectTargets+loopbackRedirectTargets};
    });
    await context.route('**/*',async route=>{
      const request=route.request(),url=new URL(request.url());
      if(url.origin==='https://lrclib.net'&&url.pathname==='/api/get'){
        requests++;const headers=request.headers();
        if(headers.cookie||headers.authorization||headers.referer||request.method()!=='GET')unsafeHeaders++;
        const fixtureMode=mode;
        if(fixtureMode==='hold')await new Promise(done=>setTimeout(done,80));
        if(fixtureMode==='network'){await route.abort('failed');return;}
        const record={id:57,trackName:'Órbita (Live)',artistName:'Taller Δ',albumName:'Luz',duration:120,instrumental:false,plainLyrics:'Texto propio <img src=x onerror="globalThis.pwned=true">',syncedLyrics:'[00:01.00]Luz sintética'};
        if(fixtureMode==='plain')record.syncedLyrics=null;
        if(fixtureMode==='conflict')record.trackName='Órbita (Remix)';
        if(fixtureMode==='instrumental'){record.instrumental=true;record.plainLyrics=null;record.syncedLyrics=null;}
        let status=200,body=JSON.stringify(record),responseHeaders={'Content-Type':'application/json','Access-Control-Allow-Origin':'*','Access-Control-Expose-Headers':'Retry-After'};
        if(fixtureMode==='not-found'){status=404;body='edge';}
        if(fixtureMode==='bad-mime')responseHeaders['Content-Type']='text/html';
        if(fixtureMode==='bad-json')body='{';
        if(fixtureMode==='oversize')body=' '.repeat(524289);
        if(fixtureMode==='429'||fixtureMode==='503'){status=Number(fixtureMode);body='edge';responseHeaders['Retry-After']='12';}
        if(fixtureMode==='redirect'){status=302;responseHeaders.Location='https://redirect.invalid/never';body='';}
        try{await route.fulfill({status,headers:responseHeaders,body});}catch{ /* request already aborted */ }
        return;
      }
      if(url.origin==='https://redirect.invalid')redirectTargets++;
      if(url.hostname==='127.0.0.1'){await route.continue();return;}
      blocked++;await route.abort('blockedbyclient');
    });
  }],
  organization: ['organization.html', 'pulsoOrganization'],
  'restored-tracks': ['restored-tracks.html', 'pulsoRestoredTracks'],
  lyrics: ['lyrics.html', 'pulsoLyrics'],
  'embedded-lyrics': ['embedded-lyrics.html', 'pulsoEmbeddedLyrics'],
  'local-batches': ['local-batches.html', 'pulsoLocalBatches'],
  artwork: ['artwork.html', 'pulsoArtwork'],
  'artwork-containers': ['artwork-containers.html', 'pulsoArtworkContainers'],
  'blob-opfs': ['blob.html?backend=opfs', 'pulsoBlob'],
  opfs: ['opfs.html', 'pulsoOpfs'],
  library: ['library.html', 'pulsoLibrary'],
  blob: ['blob.html', 'pulsoBlob'],
  storage: ['index.html', 'pulsoTests'],
  sdk: ['sdk.html', 'pulsoSdk'],
};
const mime = {'.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.wasm':'application/wasm', '.mp3':'audio/mpeg', '.m4a':'audio/mp4', '.wav':'audio/wav', '.json':'application/json', '.svg':'image/svg+xml', '.png':'image/png'};
const selected = process.argv.slice(2);
let server, browser;
const testMedia = new Map();
const engine = process.env.PULSO_BROWSER_ENGINE || 'chromium';
const report = {passed: false, environment:engine+' headless; ephemeral loopback; no iPhone evidence', cases: []};
try {
  if (selected.some(name => !Object.hasOwn(cases, name)) || new Set(selected).size !== selected.length) throw new Error('Argumentos válidos: library blob blob-opfs storage sdk opfs artwork artwork-containers local-batches lyrics embedded-lyrics restored-tracks organization lrclib (sin duplicados)');
  if (!['chromium', 'webkit'].includes(engine)) throw new Error('Motor de navegador inválido');
  if (engine === 'chromium' && !chromiumPath) {
    console.log(JSON.stringify({...report, skipped: true, reason: chromiumSkipReason}));
    process.exit(0);
  }
  const root = await realpath(resolve(process.env.PULSO_BROWSER_BUILD_DIR || (selected.length===1&&selected[0]==='metadata-rescan'?'.local/metadata-rescan-r71/build':selected.length===1&&selected[0]==='album-source'?'.local/album-source-r66/build':selected.length===1&&selected[0]==='lrclib'?'.local/lrclib-r57/build':'.local/browser-tests')));
  server = createServer(async (req, res) => {
    try {
      const mediaPath = (req.url ?? '').split('?')[0];
      if (mediaPath === '/__test-media' && req.method === 'POST') {
        if (req.headers['content-type'] !== 'audio/mp4') { res.writeHead(415).end(); req.resume(); return; }
        const parts = []; let size = 0, tooLarge = false;
        for await (const part of req) { size += part.length; if (size > 20 * 1024 * 1024) tooLarge = true; else parts.push(part); }
        if (tooLarge) { res.writeHead(413).end(); return; }
        if (testMedia.size >= 2) testMedia.delete(testMedia.keys().next().value);
        const id = randomUUID(); testMedia.set(id, Buffer.concat(parts));
        res.writeHead(200, {'Content-Type':'text/plain'}).end(`/__test-media/${id}`); return;
      }
      const mediaMatch = /^\/__test-media\/([0-9a-f-]{36})$/.exec(mediaPath);
      if (mediaMatch && req.method === 'DELETE') { testMedia.delete(mediaMatch[1]); res.writeHead(204).end(); return; }
      if (mediaMatch && ['GET','HEAD'].includes(req.method)) {
        const data = testMedia.get(mediaMatch[1]);
        if (!data) { res.writeHead(404).end(); return; }
        const headers = {'Content-Type':'audio/mp4','Accept-Ranges':'bytes','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
        let start = 0, end = data.length - 1, status = 200;
        if (req.headers.range !== undefined) {
          const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
          if (!range || (!range[1] && !range[2])) { res.writeHead(416, {'Content-Range':`bytes */${data.length}`}).end(); return; }
          if (!range[1]) { const suffix = Number(range[2]); start = Math.max(0, data.length - suffix); }
          else { start = Number(range[1]); if (range[2]) end = Math.min(Number(range[2]), end); }
          if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= data.length) { res.writeHead(416, {'Content-Range':`bytes */${data.length}`}).end(); return; }
          status = 206; headers['Content-Range'] = `bytes ${start}-${end}/${data.length}`;
        }
        headers['Content-Length'] = status === 200 ? data.length : end - start + 1;
        res.writeHead(status, headers).end(req.method === 'HEAD' ? undefined : data.subarray(start, end + 1)); return;
      }
      if (mediaPath.startsWith('/__test-media') || !['GET', 'HEAD'].includes(req.method)) { res.writeHead(405).end(); return; }
      if(req.url==='/__lrclib-redirect'){res.writeHead(302,{Location:'/__lrclib-target'}).end();return;}
      if(req.url==='/__lrclib-target'){loopbackRedirectTargets++;res.writeHead(200).end();return;}
      const pathname = decodeURIComponent((req.url ?? '').split('?')[0]);
      if (pathname === '/__test-worker-bootstrap') {
        const source = new URL(req.url, 'http://127.0.0.1').searchParams.get('source');
        if (!source || source.length > 16000) { res.writeHead(400).end(); return; }
        res.writeHead(200, {'Content-Type':'text/javascript; charset=utf-8', 'X-Content-Type-Options':'nosniff'}).end(source); return;
      }
      if (!pathname.startsWith('/') || pathname.split('/').some(part => part === '..' || part === '.') || pathname.includes('\\') || pathname.includes('\0')) throw new Error('invalid path');
      const file = await realpath(resolve(root, `.${pathname}`));
      if (!file.startsWith(root + sep) || !(await stat(file)).isFile()) throw new Error('not a file');
      const data = await readFile(file);
      res.writeHead(200, {'Content-Type': mime[extname(file).toLowerCase()] ?? 'application/octet-stream', 'Content-Length': data.length, 'X-Content-Type-Options': 'nosniff'});
      res.end(req.method === 'HEAD' ? undefined : data);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((resolveListen, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolveListen); });
  const options = {headless: true, env: {...process.env, INSTABOX_HEADLESS: '1'}};
  if (engine === 'webkit') await mkdir(resolve('.local/tmp'), {recursive:true});
  if (engine === 'chromium') { browser = await chromium.launch({...options, executablePath: chromiumPath, chromiumSandbox: true}); report.browserVersion = browser.version(); }
  await mkdir('.local/tmp', {recursive:true});
  for (const name of selected.length ? selected : Object.keys(cases)) {
    const [pageName, globalName] = cases[name];
    const entry = {name, passed: false, pageErrors: 0};
    report.cases.push(entry);
    let context, profile;
    try {
      if (engine === 'webkit') { profile = await mkdtemp(resolve('.local/tmp/browser-run-')); context = await webkit.launchPersistentContext(profile, {...options, ...(name==='lrclib'?{serviceWorkers:'block'}:{})}); report.browserVersion = context.browser()?.version(); }
      else context = await browser.newContext(name==='lrclib'?{serviceWorkers:'block'}:{});
      if(name==='lrclib')await cases.lrclib[2](context);
      if(name==='album-source'||name==='metadata-rescan'){entry.externalRequests=0;await context.route(/^https?:\/\//,async route=>{if(new URL(route.request().url()).hostname==='127.0.0.1')await route.continue();else{entry.externalRequests++;await route.abort('blockedbyclient');}});}
      const page = await context.newPage();
      page.on('pageerror', error => {
        const message=String(error);
        // WebKit reports its handled native redirect:error rejection as a page error.
        // Count exactly this expected fixture event separately; all others remain fatal.
        if(engine==='webkit'&&name==='lrclib'&&message.includes('/__lrclib-redirect due to access control checks.')&&!entry.expectedRedirectError){entry.expectedRedirectError=true;return;}
        entry.pageErrors++;(entry.pageErrorMessages??=[]).push(message);
      });
      const response = await page.goto(`http://127.0.0.1:${server.address().port}/tests/browser/${pageName}`, {waitUntil: 'load', timeout: 30000});
      if (!response?.ok()) throw new Error('HTTP');
      await page.waitForFunction(key => window[key] !== undefined, globalName, {timeout: engine === 'webkit' ? 60000 : 30000});
      const result = await page.evaluate(key => window[key], globalName);
      entry.passed = result?.passed === true && entry.pageErrors === 0;
      if(name==='blob-opfs'&&result?.backend!=='opfs')entry.passed=false;
      if(name==='blob'&&result?.backend!=='idb')entry.passed=false;
      if (result?.backend) entry.backend = result.backend;
      if (Array.isArray(result?.results)) entry.results = result.results;
      if (Array.isArray(result?.checks)) entry.checks = result.checks;
      if(name==='metadata-rescan'){if(Array.isArray(result?.rawErrors))entry.rawErrors=result.rawErrors;if(Array.isArray(result?.workerStats))entry.workerStats=result.workerStats;}
    } catch (error) {
      entry.error = error?.name === 'TimeoutError' ? 'timeout' : 'execution error';
    } finally {
      try { if (context) await context.close(); } finally { if (profile) await rm(profile, {recursive:true, force:true}); }
    }
    if (entry.pageErrors||entry.externalRequests) entry.passed = false;
  }
  report.passed = report.cases.length > 0 && report.cases.every(entry => entry.passed);
} catch (error) {
  report.error = error?.message?.startsWith('Argumentos válidos:') ? error.message : 'No se pudo iniciar el runner o falta el build compilado';
} finally {
  testMedia.clear();
  try { if (browser) await browser.close(); } catch { report.passed = false; report.cleanupError = true; }
  try { if (server?.listening) await new Promise((done, reject) => server.close(error => error ? reject(error) : done())); } catch { report.passed = false; report.cleanupError = true; }
  console.log(JSON.stringify(report));
  if (!report.passed) process.exitCode = 1;
}
