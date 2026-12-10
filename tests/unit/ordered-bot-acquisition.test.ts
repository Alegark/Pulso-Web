import test from 'node:test';
import assert from 'node:assert/strict';
import {acquireFromOrderedBots,orderedProviders,winningBotLabel,type CollectionBotProgress} from '../../src/library/ordered-bot-acquisition';
import {acquireAlbum,type AlbumProgress} from '../../src/library/album-acquisition';
import {sessionBotHealth} from '../../src/library/bot-health';
import {downloadSong} from '../../src/library/download-song';
import type {BotSearchSnapshot,TelegramSessionClient} from '../../src/telegram/session-client';
import {matchingSongRows,type SongPlaybackAttempt} from '../../src/library/selected-song';

const target={title:'Song',artist:'Artist',album:'Album',durationSeconds:60};
const providers=[{providerRef:'one',label:'One'},{providerRef:'two',label:'Two'}];
const audio={blob:new Blob(['x'],{type:'audio/wav'}),bytes:1,mime:'audio/wav' as const,sha256:'a'.repeat(64),target};
type Scenario='conflict-before'|'conflict-after'|'conflict-uncertain'|'empty'|'mismatch'|'large'|'invalid'|'success'|'uncertain'|'rate-limit'|'timeout'|'unsupported'|'busy'|'network'|'session-expired'|'identity-changed'|'wrong-provider'|'wrong-query'|'wrong-target'|'revoked';
function fixture(scenarios:Scenario[]){
 let state:any={queryId:'initial',providerRef:null,providerRevision:4,expectedTarget:null,pending:false,available:true,error:null,delivery:'acknowledged',retryBlocked:false,retryAt:null,rows:[]};
 let valid=true,index=-1;const searches:string[]=[],downloads:string[]=[],targets:string[]=[];
 const client={botsSnapshot:()=>({revision:4}),searchSnapshot:()=>({...state}),captureBotsCurrent:()=>()=>valid,captureSearchActionCurrent:()=>()=>valid,captureSearchCancel:()=>undefined,subscribeSearch:()=>()=>{},searchBot(input:any,_allowed:unknown,started:(v:any)=>void){index++;searches.push(input.providerRef);targets.push(input.target.artist);const kind=scenarios[index];state={...state,queryId:`q${index}`,providerRef:input.providerRef,expectedTarget:input.target,delivery:'acknowledged',error:null,rows:kind==='empty'?[]:[{kind:'option',rowRef:`row${index}`,correlation:'reply',label:`${input.target.title} — ${input.target.artist}`} ]};if(kind==='wrong-provider')state.providerRef='foreign';if(kind==='wrong-target')state.expectedTarget={...target,title:'Other'};if(kind==='busy'||kind==='network'||kind==='session-expired'||kind==='identity-changed')state.error=kind;if(kind==='timeout'||kind==='unsupported')state.error=kind;if(kind==='rate-limit'){state.error='rate-limit';state.retryBlocked=true;}if(kind==='uncertain')state.delivery='uncertain';if(kind==='revoked')valid=false;started({queryId:state.queryId,cancel:()=>{}});},async downloadBot(row:string,_allowed:unknown,started:(v:any)=>void){downloads.push(row);started({queryId:state.queryId,cancel:()=>{}});const kind=scenarios[index];if(kind==='success'){state.delivery='uncertain';return {...audio,target:state.expectedTarget};}if(kind.startsWith('conflict-')){state.error='conflict';state.delivery=kind==='conflict-before'?'not-dispatched':kind==='conflict-after'?'acknowledged':'uncertain';}if(kind==='large')state.error='file-too-large';if(kind==='invalid')state.error='file-invalid';if(kind==='wrong-query')state.queryId='foreign';if(kind==='mismatch')state.rows=[{kind:'audio',rowRef:'different',correlation:'reply',title:'Song remix',performer:'Artist',durationSeconds:60,mimeType:'audio/wav',bytes:1}];return null;}} as unknown as TelegramSessionClient;
 return {client,searches,downloads,targets,revoke:()=>{valid=false;}};
}
async function run(scenarios:Scenario[]){const f=fixture(scenarios),abort=new AbortController();const result=await acquireFromOrderedBots({client:f.client,providers,revision:4,target,signal:abort.signal,current:()=>true,networkCurrent:f.client.captureBotsCurrent(),progress:()=>{}});return {...f,result};}
for(const first of ['empty','mismatch','large','invalid','conflict-before'] as const)test(`${first} advances once and accepts valid audio despite residual delivery state`,async()=>{const f=await run([first,'success']);assert.equal(f.result.state,'audio');assert.deepEqual(f.searches,['one','two']);assert.deepEqual(f.downloads,first==='empty'?['row1']:['row0','row1']);});
test('all confirmed failures exhaust providers once',async()=>{const f=await run(['empty','empty']);assert.equal(f.result.state,'known-failure');assert.deepEqual(f.searches,['one','two']);assert.deepEqual(f.downloads,[]);});
test('exhaustion retains the actual failure per provider without exposing rows or notice text',async()=>{
 for(const [scenario,reason] of [['empty','no-compatible-row'],['mismatch','returned-audio-mismatch'],['large','file-too-large'],['invalid','file-invalid'],['conflict-before','selection-changed']] as const){
  const f=await run([scenario,scenario]);
  assert.deepEqual(f.result,{state:'known-failure',reasons:scenario==='mismatch'?[reason,'audio-title-version-mismatch',reason,'audio-title-version-mismatch']:[reason,reason]});
 }
 const mixed=await run(['large','mismatch']);
 assert.deepEqual(mixed.result,{state:'known-failure',reasons:['file-too-large','returned-audio-mismatch','audio-title-version-mismatch']});
});
for(const first of ['conflict-after','conflict-uncertain','uncertain','rate-limit','timeout','busy','network','session-expired','identity-changed','wrong-provider','wrong-query','wrong-target','revoked'] as const)test(`${first} stops without trying a second provider`,async()=>{const f=await run([first,'success']);assert.equal(f.result.state,'uncertain');assert.deepEqual(f.searches,['one']);});
test('album uses the real coordinator, tries ordered bots and retains full credit during save',async()=>{
 const f=fixture(['empty','success']);let result:AlbumProgress|undefined,savedArtist:string|null=null;
 const attempt:SongPlaybackAttempt={current:()=>true,lookup:async()=>null,save:async(_audio,choice)=>{savedArtist=choice.artist;return {state:'saved',trackId:'track'};},addToLibrary:async()=>true,play:async()=>{throw Error('unexpected');}};
 await acquireAlbum({detail:{edition:{id:1,title:'Album',artist:'Artist',trackCount:1,releaseDate:null},tracks:[{releaseId:1,trackId:1,disc:1,position:1,title:'Song',artist:'Artist, Guest',primaryArtist:'Artist',durationMs:60000}]},attempt,client:f.client,provider:'one',providers,revision:4,management:()=>null,signal:new AbortController().signal,current:()=>true,rows:[{state:'unattempted',trackId:null,confirmed:false,message:''}],update:v=>{result=v;}});
 assert.equal(savedArtist,'Artist, Guest');assert.deepEqual(f.targets,['Artist, Guest','Artist, Guest']);assert.equal(result?.rows[0].confirmed,true);assert.deepEqual(f.searches,['one','two']);
});
test('cancellation during an in-flight query waits for settlement and sends no next query',async()=>{
 let state:any={queryId:'before',providerRef:null,providerRevision:4,expectedTarget:null,pending:false,available:true,error:null,delivery:'not-dispatched',retryBlocked:false,retryAt:null,rows:[]},listener:(snapshot:any)=>void=()=>{},cancelled=0,searches=0;
 const client={botsSnapshot:()=>({revision:4}),searchSnapshot:()=>state,captureBotsCurrent:()=>()=>true,captureSearchActionCurrent:()=>()=>true,captureSearchCancel:()=>()=>{cancelled++;},subscribeSearch:(fn:(snapshot:any)=>void)=>{listener=fn;return()=>{};},searchBot(input:any,_allowed:unknown,started:(v:any)=>void){searches++;state={...state,queryId:'pending',providerRef:input.providerRef,expectedTarget:input.target,pending:true};started({queryId:state.queryId,cancel:()=>{cancelled++;}});},downloadBot:async()=>{throw Error('unexpected');}} as unknown as TelegramSessionClient;
 const abort=new AbortController(),task=acquireFromOrderedBots({client,providers,revision:4,target,signal:abort.signal,current:()=>true,networkCurrent:client.captureBotsCurrent(),progress:()=>{}});
 await Promise.resolve();abort.abort();assert.equal(cancelled,1);state={...state,pending:false,error:'cancelled',delivery:'acknowledged'};listener(state);assert.equal((await task).state,'uncertain');assert.equal(searches,1);
});
test('total deadline cancels the original lane and does not dispatch another provider',async t=>{
 t.mock.timers.enable({apis:['setTimeout','Date']});
 t.mock.method(performance,'now',()=>Date.now());
 let state:any={queryId:'before',providerRef:null,providerRevision:4,expectedTarget:null,pending:false,available:true,error:null,delivery:'not-dispatched',retryBlocked:false,retryAt:null,rows:[]},listener:(snapshot:any)=>void=()=>{},cancelled=0,searches=0;
 const client={botsSnapshot:()=>({revision:4}),searchSnapshot:()=>state,captureBotsCurrent:()=>()=>true,captureSearchActionCurrent:()=>()=>true,captureSearchCancel:()=>()=>{cancelled++;},subscribeSearch:(fn:(snapshot:any)=>void)=>{listener=fn;return()=>{};},searchBot(input:any,_allowed:unknown,started:(v:any)=>void){searches++;state={...state,queryId:'pending',providerRef:input.providerRef,expectedTarget:input.target,pending:true};started({queryId:state.queryId,cancel:()=>{cancelled++;}});},downloadBot:async()=>{throw Error('unexpected');}} as unknown as TelegramSessionClient;
 const task=acquireFromOrderedBots({client,providers,revision:4,target,signal:new AbortController().signal,current:()=>true,networkCurrent:client.captureBotsCurrent(),progress:()=>{}});
 for(let i=0;i<5;i++)await Promise.resolve();assert.equal(searches,1);t.mock.timers.tick(180000);assert.equal(cancelled,1);state={...state,pending:false,error:'timeout',delivery:'uncertain'};listener(state);assert.equal((await task).state,'uncertain');assert.equal(searches,1);
});
test('album spaces consecutive searches while downloading the selected row immediately',async t=>{
 t.mock.timers.enable({apis:['setTimeout','Date']});
 t.mock.method(performance,'now',()=>Date.now());
 let state:any={queryId:'initial',providerRef:null,providerRevision:4,expectedTarget:null,pending:false,available:true,error:null,delivery:'acknowledged',retryBlocked:false,retryAt:null,rows:[]},count=0;const times:number[]=[];
 const client={botsSnapshot:()=>({revision:4}),searchSnapshot:()=>state,captureBotsCurrent:()=>()=>true,captureSearchActionCurrent:()=>()=>true,captureSearchCancel:()=>undefined,subscribeSearch:()=>()=>{},searchBot(input:any,_allowed:unknown,started:(v:any)=>void){times.push(Date.now());count++;state={...state,queryId:`q${count}`,providerRef:input.providerRef,expectedTarget:input.target,rows:count===1?[]:[{kind:'option',rowRef:'row',correlation:'reply',label:'Song — Artist'}]};started({queryId:state.queryId,cancel:()=>{}});},async downloadBot(_row:unknown,_allowed:unknown,started:(v:any)=>void){times.push(Date.now());started({queryId:state.queryId,cancel:()=>{}});return audio;}} as unknown as TelegramSessionClient;
 const clock={settledAt:0};
 const task=acquireFromOrderedBots({client,providers,revision:4,target,signal:new AbortController().signal,current:()=>true,networkCurrent:client.captureBotsCurrent(),remoteClock:clock,progress:()=>{}});
 const flush=async()=>{for(let i=0;i<8;i++)await Promise.resolve();};
 await flush();t.mock.timers.tick(1000);await flush();t.mock.timers.tick(1000);await flush();assert.equal((await task).state,'audio');
 assert.equal(times.length,3);assert.ok(times[1]-times[0]>=1000);assert.equal(times[2],times[1]);
 const next=acquireFromOrderedBots({client,providers:providers.slice(0,1),revision:4,target,signal:new AbortController().signal,current:()=>true,networkCurrent:client.captureBotsCurrent(),remoteClock:clock,progress:()=>{}});
 await flush();assert.equal(times.length,3);t.mock.timers.tick(1000);await flush();assert.equal((await next).state,'audio');assert.ok(times[3]-times[2]>=1000);assert.equal(times[4],times[3]);
});

test('unsupported first provider is skipped while preserving configured order and deduplicating',()=>{
 const bots={providers:[{providerRef:'unsupported',username:'unknown',label:'Unknown'},{providerRef:'kd',username:'KDMUSIC_BOT',label:'KD'},{providerRef:'iv',username:'ivkmbot',label:'IV'},{providerRef:'kd',username:'kdmusic_bot',label:'KD'}]};
 assert.deepEqual(orderedProviders(bots as never),[{providerRef:'kd',label:'KD'},{providerRef:'iv',label:'IV'}]);
});
test('album cancellation before storage leaves an unconfirmed row eligible for retry',async()=>{
 const f=fixture(['success']),abort=new AbortController(),prior=f.client.downloadBot.bind(f.client),uncertain=new Set<number>();
 f.client.downloadBot=async(ref,allowed,started)=>{const value=await prior(ref,allowed,started);abort.abort();return value;};
 let result:AlbumProgress|undefined;const attempt:SongPlaybackAttempt={current:()=>true,lookup:async()=>null,save:async()=>{throw Error('must not save');},addToLibrary:async()=>{throw Error('must not add');},play:async()=>{throw Error('must not play');}};
 await acquireAlbum({detail:{edition:{id:1,title:'Album',artist:'Artist',trackCount:1,releaseDate:null},tracks:[{releaseId:1,trackId:1,disc:1,position:1,title:'Song',artist:'Artist',durationMs:60000}]},attempt,client:f.client,provider:'one',providers,revision:4,management:()=>null,signal:abort.signal,current:()=>true,rows:[{state:'unattempted',trackId:null,confirmed:false,message:''}],uncertainTracks:uncertain,update:v=>{result=v;}});
 assert.equal(result?.rows[0].state,'unattempted');assert.equal(uncertain.size,0);assert.deepEqual(f.searches,['one']);
});

test('album retries a network-only interruption once the delivery has settled',async()=>{
 const first=fixture(['success']),next=fixture(['success']),abort=new AbortController();
 const download=first.client.downloadBot.bind(first.client),snapshot=first.client.searchSnapshot.bind(first.client);
 first.client.searchSnapshot=()=>({...snapshot(),delivery:'acknowledged'});
 first.client.downloadBot=async(...args)=>{const audio=await download(...args);abort.abort();return audio;};
 const attempt:SongPlaybackAttempt={current:()=>true,lookup:async()=>null,save:async()=>({state:'saved',trackId:'track'}),addToLibrary:async()=>true,play:async()=>'failed'};
 const p={detail:{edition:{id:1,title:'Album',artist:'Artist',trackCount:1,releaseDate:null},tracks:[{releaseId:1,trackId:1,disc:1,position:1,title:'Song',artist:'Artist',durationMs:60000}]},attempt,
  provider:'one',providers,revision:4,management:()=>null,current:()=>true,uncertainTracks:new Set<number>()};
 let progress:AlbumProgress={rows:[{state:'unattempted',trackId:null,confirmed:false,message:''}],message:''};
 const update=(value:AlbumProgress)=>{progress=value;};
 await acquireAlbum({...p,client:first.client,signal:abort.signal,rows:progress.rows,update});
 assert.deepEqual(first.searches,['one']);
 assert.equal(p.uncertainTracks.size,0);
 await acquireAlbum({...p,client:next.client,signal:new AbortController().signal,rows:progress.rows,update});
 assert.deepEqual(next.searches,['one']);
 assert.equal(progress.rows[0].confirmed,true);
});

test('collaboration matching requires the complete artist credit',()=>{
 const collaboration={...target,artist:'Artist & Guest'};
 const row=(performer:string)=>({kind:'audio' as const,rowRef:performer,correlation:'reply' as const,title:'Song',performer,durationSeconds:60,mimeType:'audio/wav',bytes:1});
 assert.equal(matchingSongRows([row('Artist')],collaboration).length,0);
 assert.equal(matchingSongRows([row('Artist & Guest')],collaboration).length,1);
});
test('changed pool revision before dispatch sends zero queries',async()=>{
 const f=fixture(['success']);f.client.botsSnapshot=()=>({revision:5} as never);
 const result=await acquireFromOrderedBots({client:f.client,providers,revision:4,target,signal:new AbortController().signal,current:()=>true,networkCurrent:f.client.captureBotsCurrent(),progress:()=>{}});
 assert.equal(result.state,'uncertain');assert.deepEqual(f.searches,[]);
});
test('provider list is copied before the first await and capped at five',async()=>{
 const f=fixture(['empty','empty','empty','empty','empty','success']);
 const mutable=Array.from({length:6},(_,i)=>({providerRef:`p${i}`,label:`P${i}`}));
 const task=acquireFromOrderedBots({client:f.client,providers:mutable,revision:4,target,signal:new AbortController().signal,current:()=>true,networkCurrent:f.client.captureBotsCurrent(),progress:()=>{}});
 mutable[0].providerRef='changed';mutable.push({providerRef:'injected',label:'Injected'});
 assert.equal((await task).state,'known-failure');assert.deepEqual(f.searches,['p0','p1','p2','p3','p4']);
});
test('failed admission never cancels another producer after abort',async()=>{
 const abort=new AbortController();let foreignCancels=0,searches=0;
 const snapshot={queryId:'before',providerRef:'foreign',providerRevision:4,expectedTarget:target,pending:false,available:true,error:null,delivery:'acknowledged',retryBlocked:false,retryAt:null,rows:[]};
 const client={botsSnapshot:()=>({revision:4}),searchSnapshot:()=>snapshot,captureBotsCurrent:()=>()=>true,captureSearchActionCurrent:()=>()=>true,captureSearchCancel:()=>()=>{foreignCancels++;},subscribeSearch:()=>()=>{},searchBot(){searches++;abort.abort();},downloadBot:async()=>null} as unknown as TelegramSessionClient;
 const result=await acquireFromOrderedBots({client,providers,revision:4,target,signal:abort.signal,current:()=>true,networkCurrent:client.captureBotsCurrent(),progress:()=>{}});
 assert.equal(result.state,'uncertain');assert.equal(searches,1);assert.equal(foreignCancels,0);
});

// Even a non-dispatched selection failure must retain the exact attempt guards.
test('pre-callback conflict with a changed query never advances to another provider',async()=>{
 const f=fixture(['conflict-before','success']),download=f.client.downloadBot.bind(f.client);
 f.client.downloadBot=async(...args)=>{await download(...args);const snapshot=f.client.searchSnapshot();f.client.searchSnapshot=()=>({...snapshot,queryId:'foreign'});return null;};
 const result=await acquireFromOrderedBots({client:f.client,providers,revision:4,target,signal:new AbortController().signal,current:()=>true,networkCurrent:f.client.captureBotsCurrent(),progress:()=>{}});
 assert.equal(result.state,'uncertain');assert.deepEqual(f.searches,['one']);
});

test('acknowledged incompatible full credit reports artist only and never returns audio',async()=>{
 const f=fixture(['mismatch']),download=f.client.downloadBot.bind(f.client);
 f.client.downloadBot=async(...args)=>{await download(...args);const state=f.client.searchSnapshot();f.client.searchSnapshot=()=>({...state,rows:[{kind:'audio',rowRef:'synthetic',correlation:'reply',title:target.title,performer:'Other',durationSeconds:target.durationSeconds,mimeType:'audio/wav',bytes:1}]});return null;};
 const result=await acquireFromOrderedBots({client:f.client,providers:providers.slice(0,1),revision:4,target,signal:new AbortController().signal,current:()=>true,networkCurrent:()=>true,progress:()=>{}});
 assert.deepEqual(result,{state:'known-failure',reasons:['returned-audio-mismatch','audio-artist-mismatch']});
 assert.deepEqual(f.downloads,['row0']);assert.deepEqual(f.searches,['one']);
});


function collectionProgress():CollectionBotProgress{
 return {completed:new Set(),reasons:[]};
}
function collect(client:TelegramSessionClient,collection=collectionProgress(),suspended?:()=>boolean){
 return acquireFromOrderedBots({client,collection,providers,revision:4,target,signal:new AbortController().signal,suspended,
  current:()=>true,networkCurrent:client.captureBotsCurrent(),progress:()=>{},accept:async()=>'saved'});
}

type FailureCase={
 name:string;row:number;phase?:'search'|'callback'|'download'|'selection';
 error?:BotSearchSnapshot['error'];delivery?:BotSearchSnapshot['delivery'];
 suspended?:boolean;down?:boolean;cooldown?:boolean;mismatch?:boolean;expected:'telegram'|'suspended'|'timed-out'|'not-found'|'no-valid-file'|'unsupported'|'needs-start'|'bot-limit';
};
const failureCases:FailureCase[]=[
 {row:1,name:'envío sin resultado tras suspensión breve',phase:'search',error:'timeout',delivery:'acknowledged',suspended:true,expected:'suspended'},
 {row:1,name:'selección caducada tras suspensión breve',phase:'selection',error:'expired',delivery:'not-dispatched',suspended:true,expected:'suspended'},
 {row:1,name:'callback sin resultado tras suspensión breve',phase:'callback',error:'uncertain',delivery:'uncertain',suspended:true,expected:'suspended'},
 {row:1,name:'descarga inconclusa tras suspensión breve',phase:'download',error:'cancelled',suspended:true,expected:'suspended'},
 {row:2,name:'WebSocket caído pese a rechazo explícito',error:'unsupported',down:true,expected:'telegram'},
 {row:2,name:'flood vigente tras el acuse del callback',phase:'callback',error:'rate-limit',cooldown:true,expected:'telegram'},
 {row:3,name:'envío incierto con sesión viva',error:'uncertain',delivery:'uncertain',expected:'telegram'},
 {row:3,name:'callback incierto con sesión viva',phase:'callback',error:'uncertain',delivery:'uncertain',expected:'telegram'},
 {row:3,name:'error incierto incluso con acuse',error:'uncertain',delivery:'acknowledged',expected:'telegram'},
 {row:3,name:'red durante descarga con sesión viva',phase:'download',error:'network',expected:'telegram'},
 {row:3,name:'sesión vencida incluso antes del envío',error:'session-expired',delivery:'not-dispatched',expected:'telegram'},
 {row:3,name:'flood sin fecha proyectada',error:'rate-limit',delivery:'not-dispatched',expected:'telegram'},
 {row:4,name:'timeout antes del envío',error:'timeout',delivery:'not-dispatched',expected:'telegram'},
 {row:4,name:'timeout antes del callback',phase:'callback',error:'timeout',delivery:'not-dispatched',expected:'telegram'},
 {row:5,name:'bot mudo tras el envío',error:'timeout',expected:'timed-out'},
 {row:5,name:'bot mudo tras el callback',phase:'callback',error:'timeout',expected:'timed-out'},
 {row:5,name:'timeout de transferencia tras el acuse del callback',phase:'download',error:'timeout',expected:'timed-out'},
 {row:6,name:'búsqueda rechazada por el bot',error:'unsupported',expected:'unsupported'},
 {row:6,name:'callback incompatible antes del envío',phase:'callback',error:'unsupported',delivery:'not-dispatched',expected:'unsupported'},
 {row:6,name:'bot requiere inicio incluso tras suspensión',error:'needs-start',suspended:true,expected:'needs-start'},
 {row:6,name:'límite específico del bot',error:'limit-history',expected:'bot-limit'},
 {row:6,name:'límite específico al descargar',phase:'download',error:'limit-attempt',delivery:'not-dispatched',expected:'bot-limit'},
 {row:7,name:'archivo inválido confirmado en búsqueda',error:'file-invalid',expected:'no-valid-file'},
 {row:7,name:'archivo demasiado grande tras callback',phase:'callback',error:'file-too-large',expected:'no-valid-file'},
 {row:7,name:'archivo inválido tras suspensión',phase:'callback',error:'file-invalid',suspended:true,expected:'no-valid-file'},
 {row:7,name:'audio devuelto incompatible',phase:'callback',mismatch:true,expected:'no-valid-file'},
 {row:8,name:'respuesta vacía confirmada',expected:'not-found'},
 {row:9,name:'conflicto antes de enviar callback',phase:'callback',error:'conflict',delivery:'not-dispatched',expected:'no-valid-file'},
 {row:10,name:'búsqueda cancelada sin rechazo verificable',error:'cancelled',expected:'telegram'},
];
function failureFixture(row:FailureCase){
 const phase=row.phase??'search';
 const option={kind:'option' as const,rowRef:'option',correlation:'reply' as const,label:'Song — Artist'};
 const direct={kind:'audio' as const,rowRef:'audio',correlation:'reply' as const,title:'Song',performer:'Artist',durationSeconds:60,mimeType:'audio/wav',bytes:1};
 const f=fixture(Array<Scenario>(5).fill('empty'));
 let completed=false,observations=0;
 const search=f.client.searchBot.bind(f.client),snapshot=f.client.searchSnapshot.bind(f.client);
 f.client.searchBot=(...args)=>{search(...args);completed=phase==='search';observations=0;};
 f.client.searchSnapshot=()=>{
  const state=snapshot();
  if(!state.providerRef)return state;
  const expired=phase==='selection'&&++observations>=3;
  if(expired)completed=true;
  if(!completed)return {...state,rows:[phase==='download'&&row.delivery==='not-dispatched'?direct:option],expiresAt:Date.now()+120_000};
  const rows=row.mismatch?[{...direct,title:'Otro título'}]:
   phase==='search'&&!row.error?[{kind:'message' as const,rowRef:'absent',correlation:'reply' as const,text:'No se encontraron resultados'}]:[];
  return {...state,...(expired?{queryId:null,providerRef:null}:{}),error:row.error??null,delivery:row.delivery??'acknowledged',rows,available:!row.down,
   retryAt:row.cooldown?Date.now()+30_000:null,expiresAt:rows.length?Date.now()+120_000:null};
 };
 f.client.downloadBot=async(ref,_allowed,started)=>{
  const state=snapshot();
  f.downloads.push(ref);started?.({queryId:state.queryId!,cancel:()=>{}});
  completed=true;return null;
 };
 return {...f,suspended:()=>completed&&!!row.suspended};
}

const messages={
 'timed-out':'Telegram no respondió a tiempo',
 'not-found':'No existe en tus bots',
 'no-valid-file':'Ningún bot entregó un archivo válido',
 'unsupported':'Ningún bot entregó un archivo compatible',
 'needs-start':'Un bot necesita que envíes /start en Telegram',
 'bot-limit':'Un bot alcanzó un límite de búsqueda o descarga',
} as const;
const compareBase=process.env.PULSO_COMPARE_CLASSIFICATION==='base';
for(const row of failureCases)for(const mode of ['collection','interruptOnTelegram'] as const){
 if(compareBase&&mode!=='collection')continue;
 test(`clasificación ${row.row} · ${mode} · ${row.name}`,async()=>{
  const f=failureFixture(row),translated=failureFixture(row);
  const params=(fixture:ReturnType<typeof failureFixture>):Omit<Parameters<typeof acquireFromOrderedBots>[0],'target'>=>({
   client:fixture.client,providers,revision:4,signal:new AbortController().signal,suspended:fixture.suspended,
   current:()=>true,networkCurrent:()=>true,progress:()=>{},
   ...(mode==='collection'?{collection:compareBase
    ?Object.assign(collectionProgress(),{ambiguous:new Set<number>(),responded:false}):collectionProgress()}:{interruptOnTelegram:true}),
  });
  const result=await acquireFromOrderedBots({...params(f),target,accept:async()=>'saved'});
  const attempt:SongPlaybackAttempt={current:()=>true,lookup:async()=>null,save:async()=>{throw Error('must not save');},
   addToLibrary:async()=>true,play:async()=>'failed'};
  const song=await downloadSong({...params(translated),choice:{id:'song',source:'itunes',title:'Song',artist:'Artist',album:'Album',duration:60},
   attempt,index:0,mark:()=>{},message:()=>{}});
  const songResult=song.state==='failed'&&'message' in song?song.message:song.state;
  if(process.env.PULSO_COMPARE_CLASSIFICATION&&mode==='collection')
   console.log('CLASIFICACION '+JSON.stringify({name:row.name,row:row.row,acquisition:result.state,song:songResult,searches:f.searches,downloads:f.downloads}));
  if(compareBase)return;
  assert.equal(result.state,row.expected in messages&&row.expected!=='timed-out'?'known-failure':row.expected);
  assert.equal(songResult,row.expected in messages?messages[row.expected as keyof typeof messages]:row.expected);
  const advances=row.expected in messages;
  assert.deepEqual(f.searches,advances?['one','two']:['one']);
  assert.deepEqual(translated.searches,f.searches);
  assert.deepEqual(translated.downloads,f.downloads);
 });
}
test('an isolated acknowledged timeout still allows the next provider to save',async()=>{
 const f=fixture(['timeout','success']);
 assert.equal((await collect(f.client)).state,'audio');
 assert.deepEqual(f.searches,['one','two']);
});

test('collection remembers an answered provider across a channel pause and preserves its reason',async()=>{
 const progress=collectionProgress(),f=fixture(['empty','rate-limit']);
 assert.equal((await collect(f.client,progress)).state,'telegram');
 assert.deepEqual(f.searches,['one','two']);
 const resumed=fixture(['timeout']);
 assert.deepEqual(await collect(resumed.client,progress),{state:'timed-out'});
 assert.deepEqual(resumed.searches,['two']);
});

test('a reused menu that conflicts on wake stays eligible on the same bot',async()=>{
 const f=fixture(['invalid']);
 const snapshot=f.client.searchSnapshot.bind(f.client);
 const first={kind:'option' as const,rowRef:'first',correlation:'reply' as const,label:'Song — Artist'};
 const second={...first,rowRef:'second'};
 f.client.searchSnapshot=()=>{
  const state=snapshot();
  if(!state.providerRef)return state;
  const rows=f.downloads.length?[second]:[first,second];
  return {...state,rows,expiresAt:Date.now()+30_000,
   ...(f.downloads.length===1?{error:'file-invalid' as const}:f.downloads.length===2?{error:'conflict' as const,delivery:'not-dispatched' as const}:{})};
 };
 f.client.downloadBot=async(row,_allowed,started)=>{
  f.downloads.push(row);started?.({queryId:snapshot().queryId!,cancel:()=>{}});return null;
 };
 const progress=collectionProgress();
 assert.equal((await collect(f.client,progress,()=>f.downloads.length===2)).state,'suspended');
 assert.deepEqual(f.searches,['one']);
 assert.deepEqual(f.downloads,['first','second']);
 assert.equal(progress.resumeBot,0);
 assert.equal(progress.completed.size,0);
});

function acquireSingle(client:TelegramSessionClient,accept:Parameters<typeof acquireFromOrderedBots>[0]['accept']=async()=>'saved',song=target){
 const authority=client.captureBotsCurrent();
 return acquireFromOrderedBots({client,providers,revision:4,target:song,signal:new AbortController().signal,
  current:()=>true,networkCurrent:authority,audioCurrent:authority,progress:()=>{},accept});
}

test('v83 U1: acknowledged timeout advances without resending',async()=>{
 const f=fixture(['timeout','success']);
 const snapshot=f.client.searchSnapshot.bind(f.client);
 f.client.searchSnapshot=()=>{
  const state=snapshot();
  return state.providerRef==='two'?{...state,error:null}:state;
 };
 f.client.downloadBot=async(_row,_allowed,admit)=>{
  admit?.({queryId:snapshot().queryId!,cancel:()=>{}});
  return audio;
 };
 assert.equal((await acquireSingle(f.client)).state,'audio');
 assert.deepEqual(f.searches,['one','two']);
});

for(const error of ['identity-changed','unsupported'] as const)test(`v83 A1: undispatched search ${error} records health and saves from the next bot`,async t=>{
 const f=fixture(['success','success']),snapshot=f.client.searchSnapshot.bind(f.client);
 f.client.searchSnapshot=()=>{
  const state=snapshot();
  return state.providerRef==='one'?{...state,error,delivery:'not-dispatched'}:state;
 };
 const observe=t.mock.method(sessionBotHealth(f.client,f.client.botsSnapshot().scopeKey),'observe');
 const saved:string[]=[];
 assert.equal((await acquireSingle(f.client,async()=>{saved.push(f.searches.at(-1)!);return 'saved';})).state,'audio');
 assert.deepEqual(f.searches,['one','two']);
 assert.deepEqual(saved,['two']);
 assert.deepEqual(observe.mock.calls.map(({arguments:[provider,,outcome]})=>[provider,outcome]),[['one',error],['two','success']]);
});

for(const error of ['unsupported','conflict','expired','timeout'] as const)test(`v83 A1: undispatched selection ${error} advances without retrying the same row`,async t=>{
 const f=fixture(['success','success']),snapshot=f.client.searchSnapshot.bind(f.client);
 const download=f.client.downloadBot.bind(f.client),refs:string[]=[];
 let failed=false;
 f.client.searchSnapshot=()=>{
  const state={...snapshot(),expiresAt:Date.now()+30_000};
  return failed&&state.providerRef==='one'?{...state,error,delivery:'not-dispatched'}:state;
 };
 f.client.downloadBot=async(row,allowed,admit,...rest)=>{
  refs.push(row);
  if(row!=='row0')return download(row,allowed,admit,...rest);
  admit?.({queryId:snapshot().queryId!,cancel:()=>{}});
  failed=true;
  return null;
 };
 const observe=t.mock.method(sessionBotHealth(f.client,f.client.botsSnapshot().scopeKey),'observe');
 const saved:string[]=[];
 assert.equal((await acquireSingle(f.client,async()=>{saved.push(f.searches.at(-1)!);return 'saved';})).state,'audio');
 assert.deepEqual(f.searches,['one','two']);
 assert.deepEqual(refs,['row0','row1']);
 assert.deepEqual(saved,['two']);
 if(error==='timeout')assert.ok(observe.mock.calls.some(({arguments:[provider,,outcome]})=>provider==='one'&&outcome==='timeout'));
});

test('v83 M2: two undispatched searches stop before the next provider',async()=>{
 const f=fixture(['busy','busy','success']),snapshot=f.client.searchSnapshot.bind(f.client);
 f.client.searchSnapshot=()=>{
  const state=snapshot();
  return state.error==='busy'?{...state,delivery:'not-dispatched'}:state;
 };
 assert.equal((await acquireSingle(f.client)).state,'unavailable');
 assert.deepEqual(f.searches,['one','one']);
 assert.deepEqual(f.downloads,[]);
});

test('v83 M1: worker rejection after admission retries the same retained row',async()=>{
 const f=fixture(['success','success']),snapshot=f.client.searchSnapshot.bind(f.client);
 const download=f.client.downloadBot.bind(f.client),refs:string[]=[];
 f.client.searchSnapshot=()=>{
  const state={...snapshot(),expiresAt:Date.now()+30_000};
  return refs.length===1&&state.providerRef==='one'?{...state,error:'busy',delivery:'not-dispatched'}:state;
 };
 f.client.downloadBot=async(row,allowed,admit,...rest)=>{
  refs.push(row);
  if(refs.length!==1)return download(row,allowed,admit,...rest);
  admit?.({queryId:snapshot().queryId!,cancel:()=>{}});
  return null;
 };
 assert.equal((await acquireSingle(f.client)).state,'audio');
 assert.deepEqual(f.searches,['one']);
 assert.deepEqual(refs,['row0','row0']);
});

test('v83 B1: a provider deadline before the click advances to the next bot',async t=>{
 const f=fixture(['success','success']),capture=f.client.captureSearchActionCurrent.bind(f.client);
 const now=performance.now.bind(performance);
 let offset=0;
 t.mock.method(performance,'now',()=>now()+offset);
 f.client.captureSearchActionCurrent=()=>{
  if(f.searches.at(-1)==='one')offset=155_000;
  return capture();
 };
 assert.equal((await acquireSingle(f.client)).state,'audio');
 assert.deepEqual(f.searches,['one','two']);
 assert.deepEqual(f.downloads,['row1']);
});

test('v83 U2: admitted bytes are saved despite a pending snapshot',async()=>{
 const f=fixture(['success','success']),snapshot=f.client.searchSnapshot.bind(f.client);
 const download=f.client.downloadBot.bind(f.client);
 let pendingReads=0;
 f.client.downloadBot=async(...args)=>{
  const result=await download(...args);
  if(f.searches.at(-1)==='one')pendingReads=1;
  return result;
 };
 f.client.searchSnapshot=()=>({...snapshot(),pending:pendingReads-->0});
 const saved:string[]=[];
 assert.equal((await acquireSingle(f.client,async()=>{saved.push(f.searches.at(-1)!);return 'saved';})).state,'audio');
 assert.deepEqual(saved,['one']);
 assert.deepEqual(f.searches,['one']);
});

test('v83 U3: refusal before admission retries the same row on the retained menu',async()=>{
 const f=fixture(['success','success']),snapshot=f.client.searchSnapshot.bind(f.client);
 f.client.searchSnapshot=()=>({...snapshot(),expiresAt:Date.now()+30_000});
 const download=f.client.downloadBot.bind(f.client),refs:string[]=[];
 f.client.downloadBot=async(row,...args)=>{refs.push(row);return refs.length===1?null:download(row,...args);};
 assert.equal((await acquireSingle(f.client)).state,'audio');
 assert.deepEqual(f.searches,['one']);
 assert.deepEqual(refs,['row0','row0']);
});

test('T53-U2: metadata rejections fall back per song while Bot 1 stays first',async()=>{
 const f=fixture(['success','success','success','success','success']),snapshot=f.client.searchSnapshot.bind(f.client);
 f.client.searchSnapshot=()=>{
  const state=snapshot(),first=state.rows[0];
  return {...state,expiresAt:Date.now()+30_000,rows:first&&state.providerRef==='one'?[first,{...first,rowRef:'alternate'}]:state.rows};
 };
 f.client.downloadBot=async(ref,_allowed,admit)=>{
  f.downloads.push(ref);admit?.({queryId:snapshot().queryId!,cancel:()=>{}});
  return {...audio,target:snapshot().expectedTarget!};
 };
 let rejected=0;
 for(const [i,title] of ['Song','Another song'].entries()){
  assert.equal((await acquireSingle(f.client,async()=>{
   if(f.searches.at(-1)!=='one')return 'saved';
   rejected++;return 'import-tag-mismatch';
  },{...target,title})).state,'audio');
  assert.equal(rejected,2*(i+1));
 }
 assert.equal((await acquireSingle(f.client,undefined,{...target,title:'Third song'})).state,'audio');
 assert.deepEqual(f.searches,['one','two','one','two','one']);
});

test('T57-R2-U2 · la etiqueta del bot ganador se guarda con la medición y no cambia si se reordenan los bots',async()=>{
 const f=fixture(['empty','success']),abort=new AbortController();
 const values:Record<string,unknown>={songSeq:4242,winningBotSlot:null,botsTried:0,candidatesTried:0,candidatesDownloaded:0,candidatesRejected:0,timeoutCount:0,rejections:{}};
 const measurement={values,bot(){},candidate(){},rejection(){},network(){},finish(){}} as never;
 const result=await acquireFromOrderedBots({client:f.client,providers,revision:4,target,signal:abort.signal,current:()=>true,networkCurrent:f.client.captureBotsCurrent(),progress:()=>{},measurement});
 assert.equal(result.state,'audio');assert.equal(values.winningBotSlot,1);
 const reordered=[...providers].reverse();
 assert.equal(reordered[values.winningBotSlot as number].label,'One','resolver con el orden actual daría el bot equivocado');
 assert.equal(winningBotLabel(4242),'Two');
});

test('T57-R3-U1 · una canción fallida no hereda la etiqueta de otra con el mismo songSeq tras reactivar el diagnóstico',async()=>{
 const mk=()=>({songSeq:7777,winningBotSlot:null,botsTried:0,candidatesTried:0,candidatesDownloaded:0,candidatesRejected:0,timeoutCount:0,rejections:{}} as Record<string,unknown>);
 const run1=fixture(['empty','success']),values1=mk();
 await acquireFromOrderedBots({client:run1.client,providers,revision:4,target,signal:new AbortController().signal,current:()=>true,networkCurrent:run1.client.captureBotsCurrent(),progress:()=>{},measurement:{values:values1,bot(){},candidate(){},rejection(){},network(){},finish(){}} as never});
 assert.equal(winningBotLabel(7777),'Two');
 const run2=fixture(['empty','empty']),values2=mk();
 const failed=await acquireFromOrderedBots({client:run2.client,providers,revision:4,target,signal:new AbortController().signal,current:()=>true,networkCurrent:run2.client.captureBotsCurrent(),progress:()=>{},measurement:{values:values2,bot(){},candidate(){},rejection(){},network(){},finish(){}} as never});
 assert.notEqual(failed.state,'audio');assert.equal(winningBotLabel(7777),undefined,'la fallida no muestra el bot de la anterior');
});
