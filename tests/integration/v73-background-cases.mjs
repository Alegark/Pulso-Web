import assert from 'node:assert/strict';

export const backgroundCases=['B01-early-prewarm','B02-hidden-denial','B03-second-track-503','B05-media-session','B06-persisted-trace'];

export const faultWorker={name:'v73-test-second-track-failure',enforce:'pre',transform(code,id){
 if(!id.endsWith('/service-worker/sw.ts'))return;
 const ticket="const ticket = await readRecordFrom<Ticket>(db,'tickets',token);";
 assert.ok(code.includes(ticket));
 return code.replace(ticket,`${ticket}
 const fault=Reflect.get(globalThis,'v73Fault');
 if(fault&&ticket?.assetId===fault.asset&&req.method==='GET'&&!req.headers.has('X-Test-Prewarm')&&!req.signal.aborted){
  fault.selections.add(selectionId);
  if(fault.selections.size<=2)return fail(503);
 }`)+`
 self.addEventListener('message',event=>{
  if(event.data?.type==='test-fail-second'){
   Reflect.set(globalThis,'v73Fault',{asset:event.data.asset,selections:new Set()});event.ports[0].postMessage(true);
  }
  if(event.data?.type==='test-failure-count')event.ports[0].postMessage(Reflect.get(globalThis,'v73Fault')?.selections.size??0);
 });`;
}};

async function rpc(page,message){
 return page.evaluate(data=>new Promise(resolve=>{
  const channel=new MessageChannel();channel.port1.onmessage=event=>{channel.port1.close();resolve(event.data);};
  navigator.serviceWorker.controller.postMessage(data,[channel.port2]);
 }),message);
}

const title=(page,value)=>page.waitForFunction(expected=>window.__v71.session.metadata?.title===expected,value,{timeout:5000});
const playing=(page,count)=>page.waitForFunction(n=>window.__v71.playing.length>=n,count,{timeout:7000});
const finish=page=>page.evaluate(()=>window.__v71.finishCurrent());

export async function runBackgroundCase(page,scenario,fixture){
 if(scenario==='B01-early-prewarm'){
  await page.waitForFunction(()=>window.__v71.prewarm.length>0,null,{timeout:4000});
  const transition=await page.evaluate(()=>{
   const log=window.__v71,warm=log.prewarm[0];log.finishCurrent();
   const result={same:log.audio.src===warm.url,signalAborted:warm.signal.aborted,drained:log.prewarmDrained.length};
   log.releasePrewarm();return result;
  });
  assert.deepEqual(transition,{same:true,signalAborted:false,drained:0});
  await playing(page,2);await title(page,'T36 Camino');
  await finish(page);await playing(page,3);await title(page,'T36 Retorno');
  return;
 }
 if(scenario==='B02-hidden-denial'){
  await finish(page);await playing(page,2);await title(page,'T36 Camino');
  const denied=await page.evaluate(async()=>{
   const log=window.__v71;log.rejectPlay=true;log.finishCurrent();const src=log.audio.src;
   await Promise.resolve();await Promise.resolve();
   return {src,state:log.session.playbackState,title:log.session.metadata?.title,denied:log.denied};
  });
  assert.equal(denied.state,'playing');assert.equal(denied.title,'T36 Retorno');assert.ok(denied.denied>0);
  await page.evaluate(()=>{const log=window.__v71;log.rejectPlay=false;log.setVisibility('visible');});
  await playing(page,3);assert.equal(await page.evaluate(()=>window.__v71.audio.src),denied.src);
  return;
 }
 if(scenario==='B03-second-track-503'){
  assert.equal(await rpc(page,{type:'test-fail-second',asset:fixture.tracks[1].assetId}),true);
  await finish(page);await title(page,'T36 Retorno');await playing(page,2);
  assert.equal(await rpc(page,{type:'test-failure-count'}),2);
  assert.equal(await page.evaluate(()=>window.__v71.session.playbackState),'playing');
  return;
 }
 if(scenario==='B05-media-session'){
  for(const [action,expected,count] of [['play','T36 Aurora',2],['nexttrack','T36 Camino',3],['previoustrack','T36 Aurora',4]]){
   let phase='pause';
   try{
   await page.evaluate(()=>{
    const log=window.__v71;log.audio.currentTime=0;log.session.handlers.pause({});
   });
   await page.waitForTimeout(450); // Allow the position checkpoint to settle before departure.
   phase='release';
   await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));
   await page.waitForFunction(async()=>!(await navigator.locks.query()).held.some(lock=>lock.name==='pulso-web:local:playback'),null,{timeout:5000});
   phase='action';
   const registered=await page.evaluate(name=>{
    const handler=window.__v71.session.handlers[name];handler?.({});return !!handler;
   },action);
   assert.equal(registered,true,action);phase='title';await title(page,expected);phase='playing';await playing(page,count);
   }catch(error){
    const state=await page.evaluate(async()=>({title:window.__v71.session.metadata?.title,playing:window.__v71.playing.length,
     state:window.__v71.session.playbackState,lock:(await navigator.locks.query()).held.some(lock=>lock.name==='pulso-web:local:playback'),
     status:[...document.querySelectorAll('[role=status]')].filter(n=>n.offsetWidth).map(n=>n.textContent).slice(0,5)}));
    throw new Error(`${action}/${phase}: ${error.message.split('\n')[0]} ${JSON.stringify(state)}`);
   }
  }
  return;
 }
 if(scenario==='B06-persisted-trace'){
  await finish(page);await playing(page,2);await title(page,'T36 Camino');
  await page.waitForFunction(()=>!window.__v71.pendingPrewarm);
  await page.evaluate(async()=>{
   const response=await fetch('/_pulso/media/'+crypto.randomUUID());if(response.status!==403)throw Error('missing ticket was accepted');
   window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));
   window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
  });
  await playing(page,3);await title(page,'T36 Camino');
  await page.waitForFunction(()=>!window.__v71.pendingPrewarm);
  const display=page.locator('pre[aria-label="Traza de avance de reproducción"]');
  const content=await display.textContent({timeout:5000});
  assert.match(content,/playing-after-ended \d+ ms/);
  for(const code of ['hidden','ended','prewarm-started','sw-403','pagehide-persisted','pageshow-persisted','lock-hide','lock-acquired'])assert.ok(content.includes(code),code);
  assert.doesNotMatch(content,/T36|https?:|selection=/);
  await page.reload();await page.waitForFunction(()=>!!document.querySelector('.mini-player__title'));
  const afterReload=await display.textContent();
  assert.match(afterReload,/pagehide-persisted/);assert.match(afterReload,/playing-after-ended \d+ ms/);
 }
}
