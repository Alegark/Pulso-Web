import test from 'node:test';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {appDocumentPath,cachedAppDocument,freshShellDocument,legacyShellLauncher,migrateLegacyShells,pruneShellCaches} from '../../src/service-worker/shell-updates';
const document=()=>new Response('<!doctype html><title>Pulso</title><div id="root"></div><script type="module" crossorigin src="/assets/index-old.js"></script>',{headers:{'content-type':'text/html','content-security-policy':"default-src 'self'; script-src 'self'; connect-src 'self'; object-src 'none'",etag:'old','content-length':'999'}});
test('only app documents participate; audio, identity, fixtures and configuration remain outside the migration',()=>{for(const p of ['/','/index.html','/try.html','/listen','/web','/releases/0123456789abcdef.html','/releases/0123456789abcdef'])assert.equal(appDocumentPath(p),true,p);for(const p of ['/telegram-config.json','/sw.js','/_pulso/media/a','/assets/x.js','/pilot.html','/samples.html','/releases/x.html','/other/'])assert.equal(appDocumentPath(p),false,p);});
test('navigation prefers fresh network and retains a real offline fallback; failed/aborted calls never blank a valid cached shell',async()=>{let reads=0;const cached=async()=>{reads++;return document();};const request=new Request('https://pulso.test/');const fresh=await freshShellDocument(request,cached,async()=>new Response('new',{headers:{'content-type':'text/html'}}));assert.equal(await fresh.text(),'new');assert.equal(reads,0);const offline=await freshShellDocument(request,cached,async()=>{throw Error('offline');});assert.match(await offline.text(),/index-old/);assert.equal(reads,1);const unavailable=await freshShellDocument(request,cached,async()=>new Response('gateway',{status:503}));assert.match(await unavailable.text(),/index-old/);const abort=new AbortController();abort.abort();await assert.rejects(freshShellDocument(new Request('https://pulso.test/',{signal:abort.signal}),cached,async()=>{throw Error('aborted');}));assert.equal(reads,2);});
test('legacy public HTML gets a CSP-hashed bounded launcher with its exact original as offline fallback',async()=>{const original=await document().text(),result=await legacyShellLauncher(document());assert.ok(result);const body=await result.text(),script=body.match(/<script>([\s\S]+)<\/script>/)![1];assert.ok(result.headers.get('content-security-policy')?.includes("'sha256-"+createHash('sha256').update(script).digest('base64')+"'"));assert.ok(result.headers.get('content-security-policy')?.includes("object-src 'none'"));assert.equal(result.headers.has('etag'),false);assert.equal(result.headers.has('content-length'),false);assert.ok(script.includes(JSON.stringify(original).replaceAll('<','\\u003c')));assert.ok(script.includes('new DOMParser()'));assert.equal(script.includes('document.write'),false);assert.ok(script.includes("fetch('/latest.json'"));assert.ok(script.includes('location.replace(value.entry)'));assert.equal(await legacyShellLauncher(new Response(body,{headers:result.headers})),null,'migration is idempotent');assert.equal(await legacyShellLauncher(new Response('not a shell')),null);assert.equal(await legacyShellLauncher(new Response('x'.repeat(65537),{headers:document().headers})),null);});
test('cache migration changes only recognized old document responses, not current cache, hashed assets, other apps or local music',async()=>{const old='pulso-shell-0123456789abcdef-0123456789abcdef',current='pulso-shell-fedcba9876543210-fedcba9876543210',maps=new Map<string,Map<string,Response>>([[old,new Map([['/',document()],['/assets/index-old.js',new Response('old-module')],['/_pulso/media/test',new Response('own-audio')]])],[current,new Map([['/',document()]])],['other-app',new Map([['/',document()]])]]),writes:string[]=[];const storage={keys:async()=>[...maps.keys()],open:async(name:string)=>({keys:async()=>[...maps.get(name)!.keys()].map(k=>new Request('https://pulso.test'+k)),match:async(key:Request)=>maps.get(name)!.get(new URL(key.url).pathname)?.clone(),put:async(key:Request,response:Response)=>{writes.push(name+new URL(key.url).pathname);maps.get(name)!.set(new URL(key.url).pathname,response);}})} as unknown as CacheStorage;await migrateLegacyShells(storage,current);assert.deepEqual(writes,[old+'/']);assert.equal(await maps.get(old)!.get('/assets/index-old.js')!.text(),'old-module');assert.equal(await maps.get(old)!.get('/_pulso/media/test')!.text(),'own-audio');assert.match(await maps.get(current)!.get('/')!.text(),/index-old/);await migrateLegacyShells(storage,current);assert.equal(writes.length,1);});

test('versioned navigations fetch the canonical same-origin root without following redirects',async()=>{
 const response=new Response('<title>current</title>',{headers:{'content-type':'text/html'}});Object.defineProperty(response,'redirected',{value:true});Object.defineProperty(response,'url',{value:'https://pulso.test/releases/0123456789abcdef'});
 let redirect:RequestRedirect|undefined,mode:RequestMode|undefined,target='';const result=await freshShellDocument(new Request('https://pulso.test/releases/0123456789abcdef.html'),async()=>undefined,async(input,init)=>{target=String(input);redirect=init?.redirect;mode=init?.mode;return response;});
 assert.equal(target,'https://pulso.test/');assert.equal(mode,'same-origin');assert.equal(redirect,'error');assert.equal(result.redirected,false);assert.equal(await result.text(),'<title>current</title>');
});
test('a different saved release can open the canonical document in its complete shell cache',async()=>{
 const reads:string[]=[];const cache={match:async(path:string)=>{reads.push(path);return path==='/index.html'?document():undefined;}} as unknown as Cache;
 const result=await cachedAppDocument(cache,'/releases/aaaaaaaaaaaaaaaa.html');assert.ok(result);assert.match(await result.text(),/index-old/);assert.deepEqual(reads,['/releases/aaaaaaaaaaaaaaaa.html','/index.html']);
});
test('failed network and absent or rejected cache return a retry document, never shell-network',async()=>{
 for(const cached of [async()=>undefined,async()=>{throw Error('cache unavailable');}]){const result=await freshShellDocument(new Request('https://pulso.test/'),cached,async()=>new Response(null,{status:503}));assert.equal(result.status,503);assert.match(result.headers.get('content-type')!,/text\/html/);assert.match(await result.text(),/Volver a intentar abrir Pulso/);}
});
test('timeout settles with cached app even when network ignores abort; late body is cancelled',async()=>{
 let finish!:(r:Response)=>void,cancelled=false;const pending=new Promise<Response>(r=>{finish=r;});const result=await freshShellDocument(new Request('https://pulso.test/'),async()=>document(),()=>pending,5);assert.match(await result.text(),/index-old/);
 finish(new Response(new ReadableStream({cancel(){cancelled=true;}}),{headers:{'content-type':'text/html'}}));await new Promise(r=>setTimeout(r,0));assert.equal(cancelled,true);
});

test('purged and stalled cache lookup cannot stall the recovery document forever',async()=>{
 const response=await freshShellDocument(new Request('https://pulso.test/'),()=>new Promise(()=>{}),async()=>new Response(null,{status:503}),5);assert.equal(response.status,503);assert.match(await response.text(),/Volver a intentar/);
});

test('activation keeps the current and previous complete shells and leaves foreign caches alone',async()=>{
 const older='pulso-shell-1111111111111111',previous='pulso-shell-2222222222222222-2222222222222222',incomplete='pulso-shell-3333333333333333',current='pulso-shell-4444444444444444';
 const names=[older,previous,incomplete,current,'pulso-shell-track-cache','media'],deleted:string[]=[];
 const storage={
  keys:async()=>names,
  match:async(_path:string,options:{cacheName:string})=>options.cacheName===incomplete?undefined:document(),
  delete:async(name:string)=>{deleted.push(name);return true;}
 } as unknown as CacheStorage;
 await pruneShellCaches(storage,current);
 assert.deepEqual(deleted,[older,incomplete]);
});

test('R2-A2 the cache read keeps its fixed 2 s wait even with a 1.5 s network wait',async()=>{
 const slow=async()=>{await new Promise(resolve=>setTimeout(resolve,1700));return document();};
 const result=await freshShellDocument(new Request('https://pulso.test/'),slow,async()=>{throw Error('offline');},1500);
 assert.match(await result.text(),/index-old/);
});
