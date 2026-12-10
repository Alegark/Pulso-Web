import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Player, type Media} from '../../src/playback/player.ts';
class Fake extends EventTarget implements Media {
  private source='';currentTime = 0; duration = 4; ended = false; plays = 0;pauses=0;loads=0;
  readyState=0;networkState=0;paused=true;playbackRate=1;error:{code:number}|null=null;
  get src(){return this.source;}
  set src(value:string){if(value!==this.source){this.source=value;this.currentTime=0;this.ended=false;this.error=null;this.readyState=value?0:0;this.networkState=value?2:0;}}
  rejection: Promise<void> | null = null;
  play() { ++this.plays;this.paused=false; return this.rejection ?? Promise.resolve(); }
  pause() {++this.pauses;this.paused=true;} load() { ++this.loads;this.ended = false; this.currentTime = 0;this.networkState=this.src?1:0;this.readyState=this.src?1:0; }
}
const entries = ['A','B','A'].map((trackId,i) => ({id: `q${i}`,trackId,title: trackId,src: `https://test.invalid/${trackId}`}));
function setup() { const audio = new Fake(); const player = new Player(audio); player.setQueue(entries); return {audio,player}; }
const flushPrewarm=()=>new Promise<void>(resolve=>setTimeout(resolve,0));
test('el progreso no cambia la cola y callbacks de otra selección no actualizan el reloj', () => {
 const {audio,player}=setup(),changes:string[]=[],old:EventListener[]=[];
 const add=audio.addEventListener.bind(audio);audio.addEventListener=(type,fn,options)=>{if(type==='timeupdate')old.push(fn as EventListener);add(type,fn,options);};
 const off=player.subscribe(change=>changes.push(change));player.select(0);changes.length=0;
 const revision=player.queueRevision,epoch=player.queueEpoch;audio.currentTime=2;audio.dispatchEvent(new Event('timeupdate'));
 assert.deepEqual(changes,['progress']);assert.equal(player.queueRevision,revision);assert.equal(player.queueEpoch,epoch);assert.equal(player.index,0);
 player.select(1);assert.equal(changes.at(-1),'state');changes.length=0;old[0](new Event('timeupdate'));assert.deepEqual(changes,[]);
 audio.dispatchEvent(new Event('timeupdate'));assert.deepEqual(changes,['progress']);off();audio.dispatchEvent(new Event('timeupdate'));assert.deepEqual(changes,['progress']);
});
test('cola conserva ocurrencias A/B/A y seleccionar no reproduce por defecto', () => {
 const {audio,player} = setup(); player.select(0); assert.equal(audio.plays,0); assert.notEqual(player.entries[0].id,player.entries[2].id);
});
test('salta audio local inválido sin revivir avisos de una selección anterior',()=>{
 const audio=new Fake();
 let selection=0;
 const player=new Player(audio,()=>true,undefined,src=>src+'?selection='+ ++selection);
 player.setQueue(entries);
 player.select(0,true);
 const rejected=audio.src;
 assert.equal(player.sourceForProtection,entries[0].src);
 player.rejectLocalSource(rejected);
 assert.equal(player.current.id,'q1');
 assert.equal(audio.plays,2);
 player.next();
 assert.equal(player.current.id,'q2');
 player.rejectLocalSource(rejected);
 assert.equal(player.current.id,'q2');
 assert.equal(audio.plays,3);
});
test('descarta una pasada de pistas inválidas con repetición y mantiene pausada la restauración',()=>{
 const {audio,player}=setup();
 player.select(0);
 player.setRepeat('all');
 for(const id of ['q0','q1','q2']){
  assert.equal(player.current.id,id);
  player.rejectLocalSource(audio.src);
 }
 assert.equal(player.state,'error');
 assert.equal(player.following(),-1);
 assert.equal(audio.plays,0);
});
test('ended duplicado avanza una vez y callback de generación antigua no avanza', () => {
 const {audio,player} = setup();
 const captured: EventListener[] = []; const original = audio.addEventListener.bind(audio);
 audio.addEventListener = (type, fn, options) => { if(type === 'ended') captured.push(fn as EventListener); original(type,fn,options); };
 player.select(0); audio.ended = true; captured[0](new Event('ended')); assert.equal(player.index,1);
 audio.ended = true; captured[0](new Event('ended')); assert.equal(player.index,1);
});
test('replay final vuelve a cero y admite un nuevo ended', async () => {
 const {audio,player} = setup(); player.select(2); audio.currentTime = 4; audio.ended = true; audio.dispatchEvent(new Event('ended'));
 assert.equal(player.state,'ended'); await player.play(); assert.equal(audio.currentTime,0); assert.equal(audio.plays,1);
 audio.ended = true; audio.dispatchEvent(new Event('ended')); assert.equal(player.state,'ended');
});
test('rechazo antiguo no publica error sobre la selección nueva', async () => {
 const {audio,player} = setup(); let reject!: (e: Error) => void;
 audio.rejection = new Promise((_,r) => { reject = r; }); player.select(0); const pending = player.play();
 audio.rejection = null; player.select(1); reject(new Error('old')); await pending;
 assert.equal(player.index,1); assert.equal(player.error,''); assert.equal(player.state,'loading');
});
test('seek finito y anterior con umbral de tres segundos', () => {
 const {audio,player} = setup(); player.select(1); player.seek(99); assert.equal(audio.currentTime,4);
 player.previous(); assert.equal(player.index,1); assert.equal(audio.currentTime,0);
 player.seek(NaN); assert.equal(audio.currentTime,0); player.previous(); assert.equal(player.index,0);
});
test('restauración aplica seek al cargar metadata y permanece pausada', () => {
 const {audio,player} = setup(); player.select(1,false,2); audio.dispatchEvent(new Event('loadedmetadata'));
 assert.equal(audio.currentTime,2);assert.equal(player.state,'paused');assert.equal(audio.plays,0);
 player.select(2);audio.dispatchEvent(new Event('loadedmetadata'));assert.equal(audio.currentTime,0);
});
test('durationchange emite state solo al descubrir una duración finita positiva nueva',()=>{
 const {audio,player}=setup(),changes:string[]=[];player.subscribe(change=>changes.push(change));player.select(0);changes.length=0;
 for(const duration of [NaN,0,Infinity]){audio.duration=duration;audio.dispatchEvent(new Event('durationchange'));}
 assert.deepEqual(changes,[]);
 audio.duration=8;audio.dispatchEvent(new Event('durationchange'));assert.deepEqual(changes,['state']);
 assert.equal(player.state,'loading');assert.equal(player.activeIntent,false);assert.equal(audio.plays,0);
 changes.length=0;audio.dispatchEvent(new Event('durationchange'));assert.deepEqual(changes,[]);
 audio.duration=9;audio.dispatchEvent(new Event('durationchange'));assert.deepEqual(changes,['state']);
 assert.equal(player.state,'loading');assert.equal(player.activeIntent,false);assert.equal(audio.plays,0);
});
test('durationchange ignora un valor que ya informó loadedmetadata',()=>{
 const {audio,player}=setup(),changes:string[]=[];player.subscribe(change=>changes.push(change));player.select(0);audio.duration=7;audio.dispatchEvent(new Event('loadedmetadata'));changes.length=0;
 audio.dispatchEvent(new Event('durationchange'));assert.deepEqual(changes,[]);
 audio.duration=7;audio.dispatchEvent(new Event('durationchange'));assert.deepEqual(changes,[]);
 audio.duration=7.5;audio.dispatchEvent(new Event('durationchange'));assert.deepEqual(changes,['state']);
 assert.equal(player.state,'paused');assert.equal(player.activeIntent,false);assert.equal(audio.plays,0);
});
test('durationchange ignora callbacks de generaciones antiguas y después de suspend',()=>{
 const {audio,player}=setup(),changes:string[]=[],captured:EventListener[]=[];const add=audio.addEventListener.bind(audio);
 audio.addEventListener=(type,listener,options)=>{if(type==='durationchange')captured.push(listener as EventListener);add(type,listener,options);};
 player.subscribe(change=>changes.push(change));player.select(0);const old=captured.at(-1)!;player.select(1);changes.length=0;
 audio.duration=12;old(new Event('durationchange'));assert.deepEqual(changes,[]);
 const current=captured.at(-1)!;player.suspend();changes.length=0;current(new Event('durationchange'));assert.deepEqual(changes,[]);
 assert.equal(player.state,'paused');assert.equal(player.activeIntent,false);assert.equal(audio.plays,0);
});
test('repeat one genera una reproducción nueva y repeat all vuelve al inicio',()=>{
 const {audio,player}=setup();player.select(1);player.setRepeat('one');audio.ended=true;audio.dispatchEvent(new Event('ended'));assert.equal(player.index,1);assert.equal(audio.plays,1);
 player.setRepeat('all');player.select(2);audio.ended=true;audio.dispatchEvent(new Event('ended'));assert.equal(player.index,0);
});
test('shuffle mantiene un ciclo por ocurrencia y anterior recorre su historial',()=>{
 const {audio,player}=setup();player.select(0);player.setShuffle(true,()=>0);const order=[...player.shuffleOrder!];assert.equal(new Set(order).size,3);assert.equal(order[0],'q0');player.next();assert.equal(player.current.id,order[1]);audio.currentTime=0;player.previous();assert.equal(player.current.id,order[0]);assert.deepEqual(player.shuffleOrder,order);
});
test('reordenar/quitar futura conserva motor actual y snapshot no altera entrada original',()=>{
 const {audio,player}=setup();player.select(0);const generation=player.generation;player.moveEntry('q2',-1);assert.equal(player.current.id,'q0');player.removeFuture('q1');assert.equal(player.current.id,'q0');assert.equal(player.generation,generation);assert.equal(audio.plays,0);assert.equal(entries.length,3);assert.equal(player.entries.length,2);
});
test('suspension invalidates captured ended before pause, unloads and blocks commands',async()=>{
 const {audio,player}=setup();let ended:EventListener|undefined;const add=audio.addEventListener.bind(audio);
 audio.addEventListener=(type,fn)=>{if(type==='ended')ended=fn as EventListener;add(type,fn);};player.select(0);
 player.suspend();audio.ended=true;ended!(new Event('ended'));await player.play();player.next();player.select(1,true);
 assert.equal(audio.src,'');assert.equal(player.index,0);assert.equal(audio.plays,0);assert.equal(player.state,'paused');
});
test('late resolved play cannot revive suspended motor',async()=>{
 const {audio,player}=setup();let resolve!:()=>void;let pauses=0;audio.pause=()=>{pauses++;};
 audio.rejection=new Promise<void>(r=>resolve=r);player.select(0);const pending=player.play();player.suspend();const before=pauses;
 resolve();await pending;assert.equal(pauses,before+1);assert.equal(player.state,'paused');
});
test('admission is consulted by stale direct player handlers',async()=>{
 let admitted=true;const audio=new Fake(),player=new Player(audio,()=>admitted);player.setQueue(entries);player.select(0);admitted=false;
 await player.play();player.next();player.seek(3);player.setRepeat('all');player.moveEntry('q2',-1);player.removeFuture('q1');
 assert.equal(audio.plays,0);assert.equal(player.index,0);assert.equal(audio.currentTime,0);assert.equal(player.repeat,'off');assert.equal(player.entries.length,3);
});
test('safe failure callback reports current NotAllowed and numeric media codes once, never timeupdate',async()=>{
 const audio=new Fake(),seen:unknown[]=[];
 const player=new Player(audio,()=>true,phase=>code=>seen.push({phase,code}));player.setQueue(entries);player.select(0);
 Object.assign(audio,{error:{code:2}});
 for(let i=0;i<20;i++)audio.dispatchEvent(new Event('timeupdate'));assert.equal(seen.length,0);
 audio.dispatchEvent(new Event('error'));assert.equal(seen.length,0);
 audio.dispatchEvent(new Event('error'));assert.deepEqual(seen,[{phase:'read',code:'media-network'}]);
 audio.rejection=Promise.reject(new DOMException('private canary','NotAllowedError'));await player.play();assert.deepEqual(seen[1],{phase:'play',code:'autoplay-denied'});
 for(const [n,code]of [[1,'media-aborted'],[3,'media-decode'],[4,'media-unsupported'],[99,'media-unknown']] as const){
  player.select(0);Object.assign(audio,{error:{code:n}});
  audio.dispatchEvent(new Event('error'));audio.dispatchEvent(new Event('error'));
  assert.equal((seen.at(-1) as {code:string}).code,code);
 }
});
test('failure observer/notifier throws do not interfere; old/current-source and admission guards',async()=>{
 const audio=new Fake();let allowed=true,calls=0;const captured:EventListener[]=[];const add=audio.addEventListener.bind(audio);
 audio.addEventListener=(type,fn)=>{if(type==='error')captured.push(fn as EventListener);add(type,fn);};
 const player=new Player(audio,()=>allowed,()=>()=>{calls++;throw Error('observer');});player.setQueue(entries);player.select(0);
 let reject!:(e:Error)=>void;audio.rejection=new Promise((_,r)=>reject=r);const pending=player.play();player.select(1);reject(new Error('private'));await pending;captured[0](new Event('error'));assert.equal(calls,0);
 audio.rejection=Promise.reject(new Error('private'));await player.play();assert.equal(calls,1);assert.equal(player.state,'error');
 player.select(1);allowed=false;captured.at(-1)!(new Event('error'));assert.equal(calls,1);allowed=true;player.suspend();captured.at(-1)!(new Event('error'));assert.equal(calls,1);
 const throwing=new Player(new Fake(),()=>true,()=>{throw Error('factory');});throwing.setQueue(entries);throwing.select(0);await throwing.play();
});


test('autoplay rejection is distinguishable from other playback failures and clears on native playing',async()=>{
 const {player,audio}=setup();player.select(0);audio.rejection=Promise.reject(new DOMException('TESTONLY','NotAllowedError'));await player.play();assert.equal(player.lastFailure,'autoplay-denied');
 audio.rejection=null;audio.dispatchEvent(new Event('playing'));assert.equal(player.lastFailure,null);assert.equal(player.error,'');assert.equal(player.state,'playing');
 audio.rejection=Promise.reject(new Error('TESTONLY'));await player.play();assert.equal(player.lastFailure,'unknown');
});

test('choosing a timed lyric plays from its timestamp, including paused and ended media, without replacing the source',async()=>{
 const {audio,player}=setup();player.select(2);audio.currentTime=4;audio.ended=true;audio.dispatchEvent(new Event('ended'));
 const generation=player.generation,epoch=player.queueEpoch,revision=player.queueRevision,src=audio.src;
 await player.play(1.5);assert.equal(audio.currentTime,1.5);assert.equal(audio.plays,1);assert.equal(audio.src,src);
 assert.equal(player.generation,generation);assert.equal(player.queueEpoch,epoch);assert.equal(player.queueRevision,revision);
 audio.dispatchEvent(new Event('playing'));audio.ended=true;audio.dispatchEvent(new Event('ended'));assert.equal(player.state,'ended','a new explicit lyric play must admit its next ended event');
 audio.ended=false;player.pause();await player.play(2.5);assert.equal(audio.currentTime,2.5);assert.equal(audio.plays,2);
});

test('lyric playback rejects invalid positions and missing metadata, and still obeys playback admission',async()=>{
 let admitted=true;const audio=new Fake(),player=new Player(audio,()=>admitted);player.setQueue(entries);player.select(0);
 for(const position of [NaN,Infinity,-1,4,5])await player.play(position);assert.equal(audio.plays,0);assert.equal(audio.currentTime,0);
 audio.duration=NaN;await player.play(1);assert.equal(audio.plays,0);audio.duration=4;
 admitted=false;await player.play(1);assert.equal(audio.plays,0);assert.equal(audio.currentTime,0);
 admitted=true;player.suspend();await player.play(1);assert.equal(audio.plays,0);
});

test('native seek rejection is reported without an unhandled lyric playback rejection',async()=>{
 const {audio,player}=setup();player.select(0);Object.defineProperty(audio,'currentTime',{get:()=>0,set:()=>{throw new DOMException('Own test','InvalidStateError')}});
 await player.play(1);assert.equal(audio.plays,0);assert.equal(player.state,'error');assert.equal(player.lastFailure,'unknown');
});

test('Play recarga el medio fallido y restaura su posición sin cambiar la entrada',async()=>{
 const {audio,player}=setup();player.select(1);audio.currentTime=2.5;const generation=player.generation;
 audio.error={code:2};
 audio.dispatchEvent(new Event('error'));audio.dispatchEvent(new Event('pause'));await player.play();
 assert.equal(player.generation,generation+1);assert.equal(player.current.id,'q1');assert.equal(audio.plays,1);
 audio.dispatchEvent(new Event('loadedmetadata'));assert.equal(audio.currentTime,2.5);
});

test('el orden efectivo aleatorio mueve solo las pistas futuras y conserva el orden base',()=>{
 const {player}=setup();player.setQueue([...entries,{...entries[1],id:'q3'}]);
 player.restoreModes('off',['q1','q2','q3','q0']);player.select(2);
 const generation=player.generation,revision=player.queueRevision;
 player.moveEntry('q3',-1);player.moveEntry('q1',1);player.moveEntry('q2',1);
 assert.equal(player.queueRevision,revision);
 player.moveEntry('q0',-1);
 assert.deepEqual(player.playbackOrder().map(e=>e.id),['q1','q2','q0','q3']);
 assert.equal(player.queueRevision,revision+1);
 assert.deepEqual(player.entries.map(e=>e.id),['q0','q1','q2','q3']);
 assert.equal(player.generation,generation);
 player.next();assert.equal(player.current.id,'q0');
});
test('Play sin selección empieza por la primera ocurrencia en aleatorio',async()=>{
 const {player}=setup();player.setShuffle(true,()=>0);assert.equal(player.shuffleOrder?.[0],'q1');
 await player.play();assert.equal(player.current.id,'q1');
});
test('Play avanza desde ended si se insertó a continuación en aleatorio',async()=>{
 const {audio,player}=setup();player.restoreModes('off',['q2','q1','q0']);player.select(0);
 audio.ended=true;audio.dispatchEvent(new Event('ended'));assert.equal(player.state,'ended');
 const added={...entries[1],id:'next'};
 const inserted=player.insertQueue({intentId:'test-next',placement:'next',entries:[added],afterEntryId:'q0',expectedQueueRevision:player.queueRevision,expectedQueueEpoch:player.queueEpoch},()=>true);
 assert.equal(inserted.kind,'inserted');await player.play();assert.equal(player.current.id,'next');assert.equal(audio.plays,1);
});

test('ended avanza en autoplay sin pausar ni recargar y conserva la intención activa',()=>{
 const audio=new Fake(),urls:string[]=[];let selection=0;
 const player=new Player(audio,()=>true,undefined,src=>{const url=`${src}?selection=${++selection}`;urls.push(url);return url;});
 player.setQueue(entries);player.select(0,true);audio.dispatchEvent(new Event('playing'));
 const pauses=audio.pauses,loads=audio.loads,plays=audio.plays;
 audio.ended=true;audio.dispatchEvent(new Event('ended'));
 assert.equal(player.current.id,'q1');assert.equal(audio.pauses,pauses);assert.equal(audio.loads,loads);assert.equal(audio.plays,plays+1);
 assert.equal(player.activeIntent,true);assert.equal(audio.src,urls.at(-1));
});

test('ended conserva la URL precalentada aunque el navegador marque la selección nueva como NETWORK_NO_SOURCE',async()=>{
 const audio=new Fake();Object.defineProperty(audio,'networkState',{configurable:true,get:()=>3,set:()=>{}});
 const urls:string[]=[];const player=new Player(audio,()=>true,undefined,src=>{const url=`${src}?selection=${urls.length+1}`;urls.push(url);return url;},async url=>url.includes('/B?selection=')?true:false);
 player.setQueue(entries);player.select(0,true);audio.dispatchEvent(new Event('playing'));audio.duration=40;audio.currentTime=20;audio.dispatchEvent(new Event('timeupdate'));await flushPrewarm();
 const expected=urls.at(-1);assert.match(expected??'',/\/B\?selection=/);const pauses=audio.pauses,loads=audio.loads;
 audio.ended=true;audio.dispatchEvent(new Event('ended'));
 assert.equal(player.current.id,'q1');assert.equal(audio.src,expected);assert.equal(audio.pauses,pauses);assert.equal(audio.loads,loads);assert.equal(player.activeIntent,true);
});

test('loadedmetadata deja loading si autoplay mantiene una intención y pausa una restauración pasiva',()=>{
 const {audio,player}=setup();player.select(0,true);audio.dispatchEvent(new Event('loadedmetadata'));
 assert.equal(player.state,'loading');assert.equal(player.activeIntent,true);
 player.select(1,false);audio.dispatchEvent(new Event('loadedmetadata'));
 assert.equal(player.state,'paused');assert.equal(player.activeIntent,false);
});

test('Play desde pausa publica loading con intención antes de que llegue playing',async()=>{
 const {audio,player}=setup();player.select(0);audio.dispatchEvent(new Event('loadedmetadata'));assert.equal(player.state,'paused');
 const pending=player.play();assert.equal(player.state,'loading');assert.equal(player.activeIntent,true);assert.equal(audio.plays,1);await pending;
});

test('ignora pause obsoleto mientras el elemento sigue reproduciendo y pausa real cancela prewarm',async()=>{
 const audio=new Fake(),signals:AbortSignal[]=[];
 const player=new Player(audio,()=>true,undefined,src=>src,async(_url,signal)=>{signals.push(signal);return true;});
 player.setQueue(entries);player.select(0,true);audio.dispatchEvent(new Event('playing'));audio.duration=40;audio.currentTime=20;audio.dispatchEvent(new Event('timeupdate'));await flushPrewarm();
 const signal=signals[0];assert.ok(signal);assert.equal(player.activeIntent,true);
 audio.paused=false;audio.dispatchEvent(new Event('pause'));assert.equal(player.state,'playing');assert.equal(player.activeIntent,true);assert.equal(signal.aborted,false);
 audio.paused=true;audio.dispatchEvent(new Event('pause'));assert.equal(player.state,'paused');assert.equal(player.activeIntent,false);assert.equal(signal.aborted,true);
});

test('B01 prewarm al primer playing sin necesitar tiempo ni duración',async()=>{
 const audio=new Fake(),calls:string[]=[];const player=new Player(audio,()=>true,undefined,src=>`${src}?selection=warm`,async url=>{calls.push(url);return true;});
 player.setQueue(entries);player.select(0,true);audio.dispatchEvent(new Event('playing'));
 await flushPrewarm();
 assert.equal(calls.length,1);assert.equal(calls[0],`${entries[1].src}?selection=warm`);
 audio.dispatchEvent(new Event('playing'));await flushPrewarm();assert.equal(calls.length,1);
});

test('B01 ended reutiliza prewarm en curso y no lo aborta durante el cambio',async()=>{
 const audio=new Fake();let selection=0,settle!:(ready:boolean)=>void;
 const calls:{url:string;signal:AbortSignal}[]=[];
 const player=new Player(audio,()=>true,undefined,src=>`${src}?selection=${++selection}`,(url,signal)=>{
  calls.push({url,signal});return new Promise(resolve=>{settle=resolve;});
 });
 player.setQueue(entries);player.select(0,true);audio.duration=40;audio.currentTime=20;audio.dispatchEvent(new Event('playing'));
 audio.dispatchEvent(new Event('timeupdate'));await flushPrewarm();assert.equal(calls.length,1);
 audio.ended=true;audio.dispatchEvent(new Event('ended'));
 assert.equal(audio.src,calls[0].url);assert.equal(calls[0].signal.aborted,false);
 settle(true);await flushPrewarm();player.pause();assert.equal(calls[0].signal.aborted,true);
});

test('ended reutiliza exactamente el URL con selection precalentado',async()=>{
 const audio=new Fake(),signals:AbortSignal[]=[],urls:string[]=[];let selection=0;
 const player=new Player(audio,()=>true,undefined,src=>{const url=`${src}?selection=${++selection}`;urls.push(url);return url;},async(url,signal)=>{signals.push(signal);return true;});
 player.setQueue(entries);player.select(0,true);audio.dispatchEvent(new Event('playing'));audio.duration=40;audio.currentTime=20;audio.dispatchEvent(new Event('timeupdate'));await flushPrewarm();
 const warmed=urls.at(-1)!;const pauses=audio.pauses,loads=audio.loads;audio.ended=true;audio.dispatchEvent(new Event('ended'));
 assert.equal(player.current.id,'q1');assert.equal(audio.src,warmed);assert.equal(urls.filter(url=>url===warmed).length,1);
 assert.equal(audio.pauses,pauses);assert.equal(audio.loads,loads);assert.equal(player.activeIntent,true);assert.equal(signals[0].aborted,true);
});

test('la selección manual usa una verificación nueva aunque el prewarm esté listo',async()=>{
 const audio=new Fake();let selection=0,prewarm='';
 const player=new Player(audio,()=>true,undefined,src=>`${src}?selection=${++selection}`,async url=>{prewarm=url;return true;});
 player.setQueue(entries);player.select(0,true);audio.dispatchEvent(new Event('playing'));await flushPrewarm();
 assert.ok(prewarm);player.next();assert.notEqual(audio.src,prewarm);assert.equal(player.index,1);
});

test('prewarm aborta ante pausa, selección siguiente, cambios de cola o modos',async()=>{
 const cases=['pause','next','repeat','shuffle','restore','move','remove','reject','queue','suspend','insert'] as const;
 for(const action of cases){
  const audio=new Fake(),signals:AbortSignal[]=[];const player=new Player(audio,()=>true,undefined,src=>`${src}?selection=warm`,async(_url,signal)=>{signals.push(signal);return true;});
  player.setQueue(entries);player.select(0,true);audio.dispatchEvent(new Event('playing'));audio.duration=40;audio.currentTime=20;audio.dispatchEvent(new Event('timeupdate'));await flushPrewarm();
  assert.equal(signals.length,1,`${action}: se preparó una sola solicitud`);
  if(action==='pause')player.pause();
  else if(action==='next')player.next();
  else if(action==='repeat')player.setRepeat('one');
  else if(action==='shuffle')player.setShuffle(true,()=>0);
  else if(action==='restore')player.restoreModes('all',null);
  else if(action==='move')player.moveEntry('q2',-1);
  else if(action==='remove')player.removeFuture('q2');
  else if(action==='reject')player.rejectLocalSource(audio.src);
  else if(action==='queue')player.setQueue(entries);
  else if(action==='suspend')player.suspend();
  else {
   const result=player.insertQueue({intentId:'prewarm-test',placement:'next',entries:[{id:'q3',trackId:'T',title:'D',src:'https://test.invalid/D'}],afterEntryId:'q0',expectedQueueRevision:player.queueRevision,expectedQueueEpoch:player.queueEpoch},()=>true);
   assert.equal(result.kind,'inserted');
  }
  assert.equal(signals[0].aborted,true,`${action}: AbortSignal cancelada`);
 }
});

test('prewarm false o rechazo no bloquea la transición normal',async()=>{
 const audio=new Fake();let calls=0;const player=new Player(audio,()=>true,undefined,src=>`${src}?selection=${++calls}`,async()=>{if(calls===2)return false;throw Error('offline');});
 player.setQueue(entries);player.select(0,true);audio.dispatchEvent(new Event('playing'));audio.duration=40;audio.currentTime=20;audio.dispatchEvent(new Event('timeupdate'));await flushPrewarm();
 audio.dispatchEvent(new Event('timeupdate'));await flushPrewarm();assert.equal(calls,2);
 player.next();assert.equal(player.current.id,'q1');assert.equal(player.activeIntent,true);assert.equal(audio.plays,2);assert.equal(calls,3);
});

test('B01 prewarm fallido reintenta una vez y después selecciona una URL nueva',async()=>{
 for(const failure of ['false','reject','throw'] as const){
  const audio=new Fake(),attempts:string[]=[],selectedUrls:string[]=[];
  const player=new Player(audio,()=>true,undefined,src=>{const url=`${src}?selection=${selectedUrls.length+1}`;selectedUrls.push(url);return url;},url=>{
   attempts.push(url);
   if(failure==='false')return Promise.resolve(false);
   if(failure==='reject')return Promise.reject(new Error('offline'));
   throw new Error('synchronous offline');
  });
  player.setQueue(entries);player.select(0,true);audio.dispatchEvent(new Event('playing'));
  audio.duration=40;audio.currentTime=20;audio.dispatchEvent(new Event('timeupdate'));
  await new Promise<void>(resolve=>setTimeout(resolve,0));
  assert.equal(attempts.length,2,`${failure}: se hizo un reintento de prewarm`);
  assert.equal(attempts[0],attempts[1]);
  const failedWarmUrl=attempts[0];
  for(const currentTime of [21,25,30,39.5]){
   audio.currentTime=currentTime;audio.dispatchEvent(new Event('timeupdate'));
  }
  await new Promise<void>(resolve=>setTimeout(resolve,0));
  assert.equal(attempts.length,2,`${failure}: timeupdate no reintenta la misma entrada/origen`);
  audio.ended=true;audio.dispatchEvent(new Event('ended'));
  assert.equal(player.current.id,'q1',`${failure}: ended avanza`);
  assert.equal(player.activeIntent,true,`${failure}: se conserva la intención`);
  assert.equal(audio.plays,2,`${failure}: la reproducción automática continúa`);
  assert.equal(audio.src,selectedUrls.at(-1),`${failure}: ended carga la URL seleccionada nueva`);
  assert.notEqual(audio.src,failedWarmUrl,`${failure}: no reutiliza la URL de prewarm fallida`);
 }
});

test('B02 NotAllowed en segundo plano mantiene la selección y acota los reintentos',async()=>{
 const {audio,player}=setup();player.select(0,true);audio.dispatchEvent(new Event('playing'));
 let rejects=0;
 audio.play=async()=>{audio.plays++;audio.paused=true;rejects++;throw new DOMException('private','NotAllowedError');};
 audio.ended=true;audio.dispatchEvent(new Event('ended'));await Promise.resolve();
 const next=audio.src;
 assert.equal(player.state,'loading');assert.equal(player.activeIntent,true);
 audio.dispatchEvent(new Event('canplay'));await Promise.resolve();
 player.resumeAfterInterruption('visible');await Promise.resolve();
 player.retryAdvance('media-session');await Promise.resolve();
 player.resumeAfterInterruption('visible');await Promise.resolve();
 assert.equal(rejects,4);assert.equal(audio.src,next);assert.equal(player.error.includes('private'),false);
 audio.play=async()=>{audio.paused=false;audio.dispatchEvent(new Event('playing'));};
 await player.play();assert.equal(player.state,'playing');assert.equal(player.index,1);
});

test('B02 Play de MediaSession supera el límite de reintentos automáticos',async()=>{
 const {audio,player}=setup();player.select(0,true);audio.dispatchEvent(new Event('playing'));
 audio.play=async()=>{audio.plays++;audio.paused=true;throw new DOMException('denied','NotAllowedError');};
 audio.ended=true;audio.dispatchEvent(new Event('ended'));await Promise.resolve();
 for(let i=0;i<3;i++){audio.dispatchEvent(new Event('canplay'));await Promise.resolve();}
 const before=audio.plays;
 audio.play=async()=>{audio.plays++;audio.paused=false;audio.dispatchEvent(new Event('playing'));};
 if(!player.retryAdvance('media-session'))await player.play();
 assert.equal(audio.plays,before+1);assert.equal(player.state,'playing');
});

test('B02 Abort al avanzar se recupera en canplay y una pausa explícita cancela',async()=>{
 const {audio,player}=setup();const play=audio.play.bind(audio);
 player.select(0,true);audio.dispatchEvent(new Event('playing'));
 audio.play=async()=>{audio.paused=true;throw new DOMException('private','AbortError');};
 audio.ended=true;audio.dispatchEvent(new Event('ended'));await Promise.resolve();
 assert.equal(player.state,'loading');assert.equal(player.activeIntent,true);
 audio.play=play;audio.dispatchEvent(new Event('canplay'));assert.equal(audio.plays,2);
 player.pause();audio.dispatchEvent(new Event('canplay'));assert.equal(audio.plays,2);
});

test('B03 waiting y stalled recargan una vez con selección nueva, saltan y terminan acotados',t=>{
 t.mock.timers.enable({apis:['Date','setTimeout'],now:1});
 const audio=new Fake();let selection=0;
 const player=new Player(audio,()=>true,undefined,src=>`${src}?selection=${++selection}`);
 player.setQueue(entries);player.select(0,true);audio.dispatchEvent(new Event('playing'));
 const first=audio.src;audio.currentTime=2;audio.dispatchEvent(new Event('waiting'));
 t.mock.timers.tick(7999);audio.dispatchEvent(new Event('stalled'));assert.equal(audio.src,first);
 t.mock.timers.tick(1);assert.notEqual(audio.src,first);assert.equal(player.pendingRestorePosition,2);assert.equal(player.index,0);
 t.mock.timers.tick(8000);assert.equal(player.index,1);
 t.mock.timers.setTime(Date.now()+8000);const second=audio.src;player.resumeAfterInterruption('visible');assert.notEqual(audio.src,second);
 t.mock.timers.tick(8000);assert.equal(player.index,2);
 t.mock.timers.tick(8000);t.mock.timers.tick(8000);assert.equal(player.state,'error');assert.equal(player.activeIntent,false);
});

test('B03 error código 2 en autoplay recarga la pista y salta si vuelve a fallar',()=>{
 const audio=new Fake();let selection=0;
 const player=new Player(audio,()=>true,undefined,src=>`${src}?selection=${++selection}`);
 player.setQueue(entries);player.select(0,true);audio.dispatchEvent(new Event('playing'));
 audio.ended=true;audio.dispatchEvent(new Event('ended'));const failedSource=audio.src;
 const fail=()=>{audio.error={code:2};audio.dispatchEvent(new Event('error'));};
 fail();assert.equal(player.index,1);assert.notEqual(audio.src,failedSource);assert.equal(player.activeIntent,true);
 fail();assert.equal(player.index,2);audio.dispatchEvent(new Event('playing'));assert.equal(player.state,'playing');
});

test('B05 ended pendiente durante pérdida de control avanza una vez al recuperarlo',()=>{
 const audio=new Fake();let admitted=true;const player=new Player(audio,()=>admitted);
 player.setQueue(entries);player.select(0,true);audio.dispatchEvent(new Event('playing'));
 admitted=false;audio.ended=true;audio.dispatchEvent(new Event('ended'));audio.dispatchEvent(new Event('ended'));
 assert.equal(player.index,0);assert.equal(audio.plays,1);
 admitted=true;player.resumeAfterInterruption?.('control');player.resumeAfterInterruption?.('control');
 assert.equal(player.index,1);assert.equal(audio.plays,2);
});

test('Play reconstruye la fuente rota y conserva posición en pausa',async()=>{
 for(const failure of ['media-error','network','empty-source','cold-pipeline'] as const){
  const {audio,player}=setup();player.select(1,false);player.state='paused';
  if(failure==='media-error')audio.error={code:2};
  if(failure==='network')audio.networkState=3;
  if(failure==='empty-source')audio.src='';
  if(failure==='cold-pipeline'){audio.readyState=0;audio.networkState=0;}
  audio.currentTime=2.25;const generation=player.generation;
  await player.play();assert.equal(player.generation,generation+1,failure);assert.equal(player.current.id,'q1');assert.equal(player.pendingRestorePosition,2.25);assert.equal(player.activeIntent,true);
  audio.dispatchEvent(new Event('loadedmetadata'));assert.equal(audio.currentTime,2.25,failure);
 }
});

test('Play ignora AbortError benigno cuando el medio sigue reproduciendo',async()=>{
 const {audio,player}=setup();player.select(0);audio.dispatchEvent(new Event('playing'));
 audio.paused=false;audio.rejection=Promise.reject(new DOMException('interrupted','AbortError'));
 await player.play();assert.equal(player.state,'playing');assert.equal(player.error,'');assert.equal(player.activeIntent,true);
});

test('la posición restaurada permanece disponible hasta cargar metadatos y se limpia al cambiar de selección',async()=>{
 const {audio,player}=setup();player.select(1,false,3);
 assert.equal(audio.currentTime,0);assert.equal(player.pendingRestorePosition,3);
 audio.dispatchEvent(new Event('error'));await player.play();assert.equal(player.pendingRestorePosition,3);
 audio.dispatchEvent(new Event('loadedmetadata'));assert.equal(player.pendingRestorePosition,null);assert.equal(audio.currentTime,3);
 player.select(0,false,2);player.select(2);assert.equal(player.pendingRestorePosition,null);
 player.select(0,false,2);player.suspend();assert.equal(player.pendingRestorePosition,null);
});
