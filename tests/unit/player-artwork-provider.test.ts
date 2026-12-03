import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {artworkUrl,selectPlayerArtwork,PlayerArtworkProvider} from '../../src/library/player-artwork-provider';
const q={title:'Song (Live)',artist:'Artist & Guest',album:null,durationSeconds:100};
const row={wrapperType:'track',kind:'song',trackName:'Song (Live)',artistName:'Artist & Guest',collectionName:'Album',collectionId:7,trackTimeMillis:100000,artworkUrl100:'https://is1-ssl.mzstatic.com/image.jpg'};
const data=(results:unknown[])=>({resultCount:results.length,results});
test('exact full title, artist, duration and optional album',()=>{
 assert.deepEqual(selectPlayerArtwork(data([row]),q),{album:'Album',url:row.artworkUrl100});
 assert.ok(selectPlayerArtwork(data([{...row,trackName:' song (live) ',artistName:'artist & guest',trackTimeMillis:105000}]),q));
 for(const patch of [{trackName:'Song'},{artistName:'Artist'},{trackTimeMillis:105001},{collectionName:'Other'}])assert.equal(selectPlayerArtwork(data([{...row,...patch}]),{...q,album:'Album'}),null);
});
test('ambiguity and truncated result sets fail closed',()=>{
 assert.ok(selectPlayerArtwork(data([row,{...row}]),q));
 for(const patch of [{collectionName:'Other'},{artworkUrl100:'https://is1-ssl.mzstatic.com/other.jpg'},{artworkUrl100:'https://evil.example/a'}])assert.equal(selectPlayerArtwork(data([row,{...row,...patch}]),q),null);
 assert.ok(selectPlayerArtwork(data(Array(50).fill(row)),q));
 assert.equal(selectPlayerArtwork(data(Array(51).fill(row)),q),null);
});
test('declared collection artist may supply artwork only with a matching known album, duration and unambiguous edition',()=>{
 const primary={title:row.trackName,artist:'Artist',album:'Album',durationSeconds:100};
 const full={...row,collectionArtistName:'Artist',trackId:9};
 assert.ok(selectPlayerArtwork(data([full]),primary));
 assert.ok(selectPlayerArtwork(data([full]),{...primary,album:null}));
 assert.equal(selectPlayerArtwork(data([full]),{...primary,album:'Different'}),null);
 assert.equal(selectPlayerArtwork(data([full]),{...primary,durationSeconds:110}),null);
 assert.ok(selectPlayerArtwork(data([full,{...full,collectionId:8}]),primary));
 assert.ok(selectPlayerArtwork(data(Array(200).fill(full)),primary,200));
 assert.equal(selectPlayerArtwork(data([full,{...full,collectionId:8,artworkUrl100:'https://is1-ssl.mzstatic.com/other.jpg'}]),primary),null);
 assert.equal(selectPlayerArtwork(data([full]),{...primary,editionId:7,trackId:9}),null);
});
test('URL allowlist and limits',()=>{
 for(const url of ['http://is1-ssl.mzstatic.com/a','https://is1-ssl.mzstatic.com.evil/a','https://user@is1-ssl.mzstatic.com/a','https://is1-ssl.mzstatic.com:444/a','https://is1-ssl.mzstatic.com/a#frag','https://is1-ssl.mzstatic.com/'+ 'a'.repeat(2048)])assert.equal(artworkUrl(url),null);
});
test('cancel before request and reject non-image or oversized metadata',async()=>{
 const controller=new AbortController();controller.abort();let calls=0;
 const p=new PlayerArtworkProvider(async()=>{calls++;return new Response('x',{headers:{'content-length':'1048577'}})});
 assert.equal(await p.load(q,{signal:controller.signal,current:()=>true}),null);assert.equal(calls,0);
 const live=new AbortController();assert.equal(await p.load(q,{signal:live.signal,current:()=>false}),null);assert.equal(calls,0);
 assert.equal(await p.load(q,{signal:live.signal,current:()=>true}),null);assert.equal(calls,1);
});
test('in-flight cancellation prevents image request and stale result',async()=>{
 let resolveFetch!:(r:Response)=>void,started! :()=>void;const entered=new Promise<void>(r=>{started=r});let calls=0;
 const provider=new PlayerArtworkProvider(async()=>{calls++;started();return new Promise<Response>(r=>{resolveFetch=r});});
 const controller=new AbortController();let current=true;
 const pending=provider.load(q,{signal:controller.signal,current:()=>current});
 await entered;current=false;controller.abort();assert.equal(await pending,null);
 resolveFetch(Response.json(data([row])));await new Promise(r=>setTimeout(r,10));assert.equal(calls,1);
});
test('validated CDN thumbnail becomes a 600 pixel image without changing origin or album path',async()=>{
 const {artworkImageUrl}=await import('../../src/library/player-artwork-provider');
 for(const size of ['100x100bb','60x60bb','300x300','1200x1200cc'])assert.equal(artworkImageUrl(`https://is2-ssl.mzstatic.com/image/thumb/Music/own/${size}.jpg`),'https://is2-ssl.mzstatic.com/image/thumb/Music/own/600x600bb.jpg');
 assert.equal(artworkImageUrl('https://evil.example/100x100bb.jpg'),null);
 assert.equal(artworkImageUrl('https://is1-ssl.mzstatic.com/own.png'),'https://is1-ssl.mzstatic.com/own.png');
});
test('exact identity rejects a different recording or edition while keeping full credits and duration',()=>{
 const identity={...q,editionId:7,trackId:9};
 const exact={...row,trackId:9};
 assert.ok(selectPlayerArtwork(data([{wrapperType:'collection'},exact]),identity,201));
 for(const patch of [{trackId:10},{collectionId:8},{artistName:'Artist'},{trackName:'Song'},{trackTimeMillis:120000}])assert.equal(selectPlayerArtwork(data([{...exact,...patch}]),identity,201),null);
 for(const patch of [{editionId:0},{editionId:NaN},{editionId:undefined},{trackId:undefined},{trackId:-1}])assert.equal(selectPlayerArtwork(data([exact]),{...identity,...patch}),null);
});
test('canonical identity uses the edition lookup without a title search',async()=>{
 let url='';const provider=new PlayerArtworkProvider(async input=>{url=String(input);return Response.json(data([]));});
 const controller=new AbortController();assert.equal(await provider.load({...q,editionId:7,trackId:9},{signal:controller.signal,current:()=>true}),null);
 const address=new URL(url);assert.equal(address.pathname,'/lookup');assert.equal(address.searchParams.get('id'),'7');assert.equal(address.searchParams.get('entity'),'song');assert.equal(address.searchParams.has('term'),false);
});

test('V75-U3 · loadDetailed clasifica hits, misses y fallos transitorios, y load conserva su contrato',async()=>{
 const originalNow=Date.now,originalBitmap=globalThis.createImageBitmap,originalNavigator=Object.getOwnPropertyDescriptor(globalThis,'navigator');
 let now=originalNow();Date.now=()=>{now+=100_000;return now;};
 globalThis.createImageBitmap=(async()=>({width:1,height:1,close(){}})) as typeof createImageBitmap;
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==','base64');
 const exact={...row,trackId:9};const identity={...q,editionId:7,trackId:9};
 const response=(status=200,headers:Record<string,string>={},body?:BodyInit)=>new Response(body??null,{status,headers});
 const providerFor=(lookup:()=>Promise<Response>,image:()=>Promise<Response>)=>new PlayerArtworkProvider(async input=>
  new URL(String(input)).hostname==='itunes.apple.com'?lookup():image());
 const request={signal:new AbortController().signal,current:()=>true};
 try{
  let searches=0,images=0;
  const withoutDuration={...q,durationSeconds:null};
  const fuzzy=providerFor(async()=>{searches++;return Response.json(data([row]));},async()=>{images++;return response(200,{'content-type':'image/png'},png);});
  const fuzzyHit=await fuzzy.loadDetailed(withoutDuration,request);
  assert.equal(fuzzyHit.state,'hit');
  assert.deepEqual([searches,images],[1,1]);
  for(const invalid of [{...q,durationSeconds:0},{...q,durationSeconds:-1},{...withoutDuration,editionId:7,trackId:9}]){
   assert.deepEqual(await fuzzy.loadDetailed(invalid,request),{state:'miss'});
  }
  assert.deepEqual([searches,images],[1,1]);
  assert.deepEqual(await providerFor(async()=>response(429),async()=>response()).loadDetailed(withoutDuration,request),{state:'transient',retryAfterMs:60_000});
  const hit=await providerFor(async()=>Response.json(data([exact])),async()=>response(200,{'content-type':'image/png'},png)).loadDetailed(identity,request);
  assert.equal(hit.state,'hit');if(hit.state==='hit'){assert.equal(hit.album,'Album');assert.equal(hit.image.mime,'image/png');}
  assert.deepEqual(await providerFor(async()=>Response.json(data([])),async()=>response()).loadDetailed(identity,request),{state:'miss',definitive:true});
  for(const status of [400,404])assert.deepEqual(await providerFor(async()=>response(status),async()=>response()).loadDetailed(identity,request),{state:'miss'});
  for(const status of [429,503]){
   const outcome=await providerFor(async()=>response(status),async()=>response()).loadDetailed(identity,request);
   assert.equal(outcome.state,'transient');if(outcome.state==='transient')assert.equal(outcome.retryAfterMs,60_000);
  }
  assert.deepEqual(await providerFor(async()=>response(500),async()=>response()).loadDetailed(identity,request),{state:'transient'});
  assert.deepEqual(await providerFor(async()=>response(200,{'content-type':'application/json'},'{'),async()=>response()).loadDetailed(identity,request),{state:'transient'});
  assert.deepEqual(await providerFor(async()=>Response.json(data([exact])),async()=>response(200,{'content-type':'text/html'},'html')).loadDetailed(identity,request),{state:'miss'});
  let imageAttempts=0;
  const thumbnailExact={...exact,artworkUrl100:'https://is1-ssl.mzstatic.com/image/100x100bb.jpg'};
  assert.deepEqual(await providerFor(async()=>Response.json(data([thumbnailExact])),async()=>{imageAttempts++;return response(404);}).loadDetailed(identity,request),{state:'miss'});
  assert.equal(imageAttempts,2,'el 404 del tamaño 300 reintenta una sola vez el original');
  assert.deepEqual(await providerFor(async()=>{throw Error('network');},async()=>response()).loadDetailed(identity,request),{state:'transient'});
  assert.deepEqual(await providerFor(async()=>Response.json(data([exact])),async()=>{throw Error('network');}).loadDetailed(identity,request),{state:'transient'});
  const offline=Object.getOwnPropertyDescriptor(globalThis,'navigator');
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{onLine:false}});
  try{assert.deepEqual(await providerFor(async()=>response(),async()=>response()).loadDetailed(identity,request),{state:'transient'});}
  finally{if(offline)Object.defineProperty(globalThis,'navigator',offline);else delete (globalThis as {navigator?:Navigator}).navigator;}
  const legacy=await providerFor(async()=>Response.json(data([exact])),async()=>response(200,{'content-type':'image/png'},png)).load(identity,request);
  assert.ok(legacy&&legacy.album==='Album'&&legacy.image.mime==='image/png');
 }finally{
  Date.now=originalNow;globalThis.createImageBitmap=originalBitmap;
  if(originalNavigator)Object.defineProperty(globalThis,'navigator',originalNavigator);else delete (globalThis as {navigator?:Navigator}).navigator;
 }
});

test('T41 · elige la publicación original y desempata por relevancia',()=>{
 const query={...q,durationSeconds:null};
 const original={...row,collectionId:90,releaseDate:'2000-01-01T00:00:00Z'};
 const later={...row,releaseDate:'2010-01-01T00:00:00Z',artworkUrl100:'https://is1-ssl.mzstatic.com/later.jpg'};
 const tie={...later,releaseDate:original.releaseDate};
 assert.equal(selectPlayerArtwork(data([later,original]),query)?.url,original.artworkUrl100);
 assert.equal(selectPlayerArtwork(data([original,tie]),query)?.url,original.artworkUrl100);
});

test('T41 · sin álbum descarta recopilatorios, créditos de colección, versiones y truncados',()=>{
 const query={...q,durationSeconds:null};
 for(const results of [
  [{...row,collectionArtistName:'Various Artists'}, {...row,collectionId:2,collectionArtistName:'Various Artists'}],
  [{...row,artistName:'Someone else',collectionArtistName:q.artist}],
  [{...row,trackName:'Song (Remix)'}],
 ])assert.equal(selectPlayerArtwork(data(results),query),null);
});

test('T41-M1 · Intro sin duración exige la misma grabación entre ediciones',()=>{
 const query={...q,title:'Intro',durationSeconds:null};
 const editions=[61000,140000,95000].map((trackTimeMillis,i)=>({...row,trackName:'Intro',trackTimeMillis,collectionId:i+1,collectionName:'Disco '+i,releaseDate:`200${i}-01-01`}));
 assert.equal(selectPlayerArtwork(data(editions),query),null);
 assert.equal(selectPlayerArtwork(data(editions),{...query,durationSeconds:95})?.album,'Disco 2');
 assert.equal(selectPlayerArtwork(data([{...editions[2],trackTimeMillis:66000},editions[0]]),query)?.album,'Disco 0');
});

test('T41-B5 · el proveedor acepta un recopilatorio como única colección',async()=>{
 const originalNow=Date.now,bitmap=globalThis.createImageBitmap;
 let now=originalNow()+10_000_000;Date.now=()=>now+=100_000;
 globalThis.createImageBitmap=(async()=>({width:1,height:1,close(){}})) as typeof createImageBitmap;
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==','base64');
 try{
  const provider=new PlayerArtworkProvider(async input=>new URL(String(input)).hostname==='itunes.apple.com'
   ?Response.json(data([{...row,collectionArtistName:'Various Artists'}]))
   :new Response(png,{headers:{'content-type':'image/png'}}));
  assert.equal((await provider.loadDetailed(q,{signal:new AbortController().signal,current:()=>true})).state,'hit');
 }finally{Date.now=originalNow;globalThis.createImageBitmap=bitmap;}
});

test('T42 limpia ruido de YouTube sin quitar versiones musicales',()=>{
 const query={title:'Song (Live) [Official Video]',artist:'Artist & Guest - Topic',album:null,durationSeconds:100};
 assert.ok(selectPlayerArtwork(data(Array(50).fill(row)),query));
 assert.equal(selectPlayerArtwork(data([{...row,trackName:'Song'}]),query),null);
 assert.equal(selectPlayerArtwork(data([row]),{...query,editionId:7,trackId:9}),null);
});

test('T42 ambigüedad estructuralmente válida produce miss definitivo',async()=>{
 const original=Date.now;let now=original()+1_000_000_000;Date.now=()=>now+=100000;
 try{
  const query={...q,title:'Intro',durationSeconds:null};const results=[61000,140000].map((trackTimeMillis,i)=>({...row,trackName:'Intro',trackTimeMillis,collectionId:i+1}));
  const provider=new PlayerArtworkProvider(async()=>Response.json(data(results)));
  assert.deepEqual(await provider.loadDetailed(query,{signal:new AbortController().signal,current:()=>true}),{state:'miss',definitive:true});
  const invalid=new PlayerArtworkProvider(async()=>Response.json({resultCount:1,results:[null]}));
  assert.deepEqual(await invalid.loadDetailed(query,{signal:new AbortController().signal,current:()=>true}),{state:'miss'});
 }finally{Date.now=original;}
});

test('YouTube Topic distingue álbum propio de recopilatorio y elimina ruido consecutivo',()=>{
 const own={...row,trackName:'Song',artistName:'The Strokes',collectionArtistName:'The Strokes',collectionName:'Own',collectionId:9,releaseDate:'2020-01-01'};
 const various={...own,collectionArtistName:'Various Artists',collectionName:'Compilation',collectionId:8,releaseDate:'2000-01-01'};
 const query={title:'Song [Official Video] (HD)',artist:'The Strokes - Topic',album:null,durationSeconds:100};
 assert.equal(selectPlayerArtwork(data([various,own]),query)?.album,'Own');
 assert.equal(selectPlayerArtwork(data([own]),{...query,title:'Song (Remix) (Official Video)'}),null);
});


test('T43 · álbumes de estudio, remasterizaciones y créditos',()=>{
 const cases=[
  ['Every Breath You Take','The Police','Every Breath You Take (Remastered 2003)','The Police','Synchronicity (Remastered 2003)','Greatest Hits'],
  ['Purple Rain','Prince','Purple Rain (2015 Paisley Park Remaster)','Prince & The Revolution','Purple Rain','The Hits'],
  ['Starboy','The Weeknd','Starboy (feat. Daft Punk)','The Weeknd','Starboy','The Highlights'],
  ['Dreams','Fleetwood Mac','Dreams (2004 Remaster)','Fleetwood Mac','Rumours','The Very Best of Fleetwood Mac'],
  ['Smells Like Teen Spirit','Nirvana','Smells Like Teen Spirit','Nirvana','Nevermind','Nirvana'],
  ['Wish You Were Here','Pink Floyd','Wish You Were Here','Pink Floyd','Wish You Were Here','Echoes: The Best of Pink Floyd'],
 ];
 for(const [title,artist,trackName,artistName,album,compilation] of cases){
  const base={...row,trackName,artistName,collectionArtistName:artist,releaseDate:'1975-01-01'};
  const studio={...base,collectionName:album,collectionId:1};
  const hits={...base,collectionName:compilation,collectionId:2,releaseDate:'2000-01-01'};
  assert.equal(selectPlayerArtwork(data([studio,hits]),{title,artist,album:null,durationSeconds:null})?.album,album,title);
 }
});

test('T43 · no confunde versiones ni colaboradores y prefiere álbum completo',()=>{
 const query={title:'Song',artist:'Artist',album:null,durationSeconds:100};
 for(const suffix of ['Live','Remix','Acoustic','Alternate Mix','Cover','Radio Edit'])assert.equal(selectPlayerArtwork(data([{...row,trackName:`Song (${suffix})`,artistName:'Artist'}]),query),null);
 assert.equal(selectPlayerArtwork(data([{...row,trackName:'Song (feat. Other)',artistName:'Artist'}]),{...query,title:'Song (feat. Guest)'}),null);
 const song={...row,trackName:'Song',artistName:'Artist'};
 assert.equal(selectPlayerArtwork(data([{...song,collectionName:'Song - Single',collectionId:1},{...song,collectionName:'Album',collectionId:2}]),query)?.album,'Album');
});


test('v78 prefers plain recording, named studio album and standard edition',()=>{
 const candidate=(artist:string,title:string,album:string,id:number,duration:number,date:string)=>({...row,artistName:artist,collectionArtistName:artist,trackName:title,collectionName:album,collectionId:id,trackTimeMillis:duration*1000,releaseDate:date});
 const pick=(artist:string,title:string,rows:ReturnType<typeof candidate>[])=>selectPlayerArtwork(data(rows),{title,artist,album:null,durationSeconds:null})?.album;
 assert.equal(pick('The Police','Every Breath You Take',[candidate('The Police','Every Breath You Take','The Police (Remastered)',1,254,'1983-01-06'),candidate('The Police','Every Breath You Take','Greatest Hits',2,254,'1992-01-01'),candidate('The Police','Every Breath You Take','Synchronicity',3,254,'1983-05-30')]),'Synchronicity');
 assert.equal(pick('Pink Floyd','Wish You Were Here',[candidate('Pink Floyd','Wish You Were Here (feat. Stéphane Grappelli)','Other',4,370,'1974-01-01'),candidate('Pink Floyd','Wish You Were Here','Wish You Were Here',5,338,'1975-01-01')]),'Wish You Were Here');
 assert.equal(pick('The Weeknd','Starboy',[candidate('The Weeknd','Starboy (feat. Daft Punk)','Starboy (Deluxe)',6,230,'2016-01-01'),candidate('The Weeknd','Starboy (feat. Daft Punk)','Starboy',7,230,'2016-01-02')]),'Starboy');
});


test('ediciones base tienen orden transitivo y feat remasterizado no gana al original',()=>{
 const query={...q,durationSeconds:100};
 const xdeluxe={...row,collectionName:'X (Deluxe)',collectionId:11,releaseDate:'1982-01-01'};
 const y={...row,collectionName:'Y',collectionId:12,releaseDate:'1985-01-01'};
 const x={...row,collectionName:'X',collectionId:13,releaseDate:'2001-01-01'};
 for(const rows of [[xdeluxe,y,x],[x,y,xdeluxe],[y,xdeluxe,x]])assert.equal(selectPlayerArtwork(data(rows),query)?.album,'Y');
 const featured={...row,trackName:'Song (Live) (feat. Guest) (2015 Remaster)',collectionName:'Featured',collectionId:14,releaseDate:'1980-01-01'};
 assert.equal(selectPlayerArtwork(data([featured,y]),query)?.album,'Y');
});
