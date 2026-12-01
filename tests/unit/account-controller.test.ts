import test from 'node:test';import assert from 'node:assert/strict';
import {createAccountController,AccountFailure,accountError,type AccountProvider,type AccountUser} from '../../src/accounts/account-controller';
const user:AccountUser={id:'own-test-account',name:'Persona de prueba',email:'own@example.test',verified:true};
function setup(overrides:Partial<AccountProvider>={},enabled=true){let stored:AccountUser|null=null;const calls:string[]=[];const provider:AccountProvider={session:async()=>{calls.push('session');return stored;},signIn:async()=>{calls.push('signIn');stored=user;},signUp:async()=>{calls.push('signUp');},google:async()=>{calls.push('google');},signOut:async()=>{calls.push('signOut');stored=null;},requestReset:async()=>{},reset:async()=>{},verify:async()=>{},resend:async()=>{},...overrides};let factories=0;const c=createAccountController({config:async()=>({enabled,google:true}),provider:async()=>{factories++;return provider;}});return {c,calls,factories:()=>factories};}
test('disabled configuration never initializes authentication or claims a session',async()=>{const s=setup({},false);await s.c.load();assert.equal(s.c.getSnapshot().status,'disabled');assert.equal(s.factories(),0);assert.equal(await s.c.signIn('own@example.test','test-only-password'),false);assert.deepEqual(s.calls,[]);});
test('login is confirmed by the provider, restore rechecks and signout does not touch music',async()=>{const s=setup();await s.c.load();assert.equal(s.c.getSnapshot().status,'signed-out');assert.equal(await s.c.signIn('own@example.test','test-only-password'),true);assert.deepEqual(s.c.getSnapshot().user,user);await s.c.load();assert.equal(s.c.getSnapshot().status,'signed-in');assert.equal(s.factories(),1);assert.equal(await s.c.signOut(),true);assert.equal(s.c.getSnapshot().status,'signed-out');assert.deepEqual(s.calls,['session','signIn','session','session','signOut','session']);assert.ok(!JSON.stringify(s.c.getSnapshot()).includes('test-only-password'));});
test('one in-flight action prevents double submission and refresh overlap',async()=>{let release!:()=>void;let starts=0;const s=setup({signIn:()=>{starts++;return new Promise<void>(resolve=>{release=resolve;});}});await s.c.load();const first=s.c.signIn('own@example.test','test-only-password');assert.equal(s.c.getSnapshot().pending,true);assert.equal(await s.c.signIn('own@example.test','test-only-password'),false);await s.c.load();assert.equal(starts,1);release();await first;assert.equal(s.c.getSnapshot().pending,false);});
test('network error during logout preserves the confirmed user and never retries automatically',async()=>{let count=0;const s=setup({signOut:async()=>{count++;throw Error('private raw detail');}});await s.c.load();await s.c.signIn('own@example.test','test-only-password');assert.equal(await s.c.signOut(),false);assert.deepEqual(s.c.getSnapshot().user,user);assert.equal(count,1);assert.ok(!JSON.stringify(s.c.getSnapshot()).includes('private raw detail'));});
test('unverified registration does not fabricate an authenticated session',async()=>{const s=setup();await s.c.load();assert.equal(await s.c.signUp('Persona','own@example.test','test-only-password'),true);assert.equal(s.c.getSnapshot().status,'signed-out');assert.equal(s.c.getSnapshot().user,null);});
test('provider errors have fixed Spanish messages and never expose raw fields',()=>{for(const code of ['INVALID_EMAIL_OR_PASSWORD','EMAIL_NOT_VERIFIED','USER_ALREADY_EXISTS','TOO_MANY_REQUESTS','INVALID_TOKEN','TOKEN_EXPIRED','INVALID_OTP','DISABLED'])assert.notEqual(accountError(new AccountFailure(code)),code);assert.equal(accountError(Error('private raw error')),accountError(null));const thrown=Object.assign(Error('private message'),{code:'invalid_credentials',error:{code:'EMAIL_NOT_VERIFIED',status:403}});assert.equal(accountError(thrown),'Verifica tu correo antes de iniciar sesión.');assert.equal(accountError({code:'invalid_credentials'}),'El correo o la contraseña no son correctos.');});

test('T42 hidrata al instante, revalida sin parpadeo y respeta revocación',async()=>{
 let resolve!:(value:AccountUser|null)=>void;const provider={session:()=>new Promise<AccountUser|null>(r=>{resolve=r;})} as AccountProvider;const saved:unknown[]=[];
 const c=createAccountController({initialSession:()=>user,config:async()=>({enabled:true,google:false}),provider:async()=>provider,confirmed:u=>saved.push(u)});
 assert.equal(c.getSnapshot().user,user);const pending=c.load();assert.equal(c.getSnapshot().status,'signed-in');assert.equal(c.getSnapshot().pending,false);
 await new Promise(r=>setImmediate(r));resolve(null);await pending;assert.equal(c.getSnapshot().status,'signed-out');assert.deepEqual(saved,[null]);
});

test('T42 cerrar sesión antes de inicializar proveedor y conservar cuenta en fallo de red',async()=>{
 let signedOut=0;const provider={signOut:async()=>{signedOut++;},session:async()=>null} as AccountProvider;
 const c=createAccountController({initialSession:()=>user,config:async()=>({enabled:true,google:false}),provider:async()=>provider});
 assert.equal(await c.signOut(),true);assert.equal(signedOut,1);assert.equal(c.getSnapshot().user,null);
 const offline=createAccountController({initialSession:()=>user,config:async()=>{throw Error('network');},provider:async()=>provider});
 await offline.load();assert.equal(offline.getSnapshot().user,user);assert.equal(offline.getSnapshot().status,'signed-in');assert.equal(offline.getSnapshot().error,null);
});

test('T42 invalidación borra la pista local sin anunciar otra revocación',async()=>{
 let clears=0,confirmed=0;const provider={session:async()=>null} as AccountProvider;
 const c=createAccountController({initialSession:()=>user,invalidateConfirmed:()=>{clears++;},confirmed:()=>{confirmed++;},config:async()=>({enabled:true,google:false}),provider:async()=>provider});
 c.invalidate();assert.equal(c.getSnapshot().user,null);assert.equal(clears,1);assert.equal(confirmed,0);await new Promise(r=>setImmediate(r));assert.equal(confirmed,1);
});

test('T42 carga silenciosa no libera la exclusión de cerrar sesión y conserva configuración',async()=>{
 let finishLoad!:(value:{enabled:boolean;google:boolean;turnstileSiteKey?:string})=>void,finishSignOut!:()=>void;let configs=0,signOuts=0,sessions=0;const saved:unknown[]=[];
 const provider={signOut:()=>{signOuts++;return new Promise<void>(r=>{finishSignOut=r;});},session:async()=>{sessions++;return null;}} as AccountProvider;
 const config={enabled:true,google:true,turnstileSiteKey:'test-site-key'};
 const c=createAccountController({initialSession:()=>user,config:()=>++configs===1?new Promise(r=>{finishLoad=r;}):Promise.resolve(config),provider:async()=>provider,confirmed:u=>saved.push(u)});
 const load=c.load(),logout=c.signOut();await new Promise(r=>setImmediate(r));assert.equal(c.getSnapshot().pending,true);
 finishLoad(config);await load;assert.equal(c.getSnapshot().pending,true);assert.equal(await c.signOut(),false);await c.load();assert.equal(signOuts,1);assert.equal(sessions,0);
 finishSignOut();assert.equal(await logout,true);assert.equal(c.getSnapshot().pending,false);assert.equal(c.getSnapshot().status,'signed-out');assert.equal(c.getSnapshot().google,true);assert.equal(c.getSnapshot().turnstileSiteKey,'test-site-key');assert.deepEqual(saved,[null]);
});
