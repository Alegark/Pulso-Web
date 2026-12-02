// T43 browser matrix. Each subprocess runs Chromium and WebKit serially.
import {spawn} from 'node:child_process';
for(const file of ['v78-priority-case.mjs','v78-matcher-case.mjs','v78-lockscreen-case.mjs']){
 const code=await new Promise((resolve,reject)=>{const child=spawn(process.execPath,[new URL(file,import.meta.url).pathname],{stdio:'inherit',env:process.env});child.on('error',reject);child.on('exit',(status,signal)=>resolve(status??(signal?1:0)));});
 if(code!==0){process.exitCode=1;break;}
}
