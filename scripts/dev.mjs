import {spawn} from 'node:child_process';
import electron from 'electron';
await import('./demo.mjs');
const vite=spawn(process.execPath,['node_modules/vite/bin/vite.js'],{stdio:'inherit',windowsHide:true});
let app;let timer=setInterval(async()=>{try{const response=await fetch('http://127.0.0.1:5173');if(response.ok){clearInterval(timer);app=spawn(electron,['.'],{stdio:'inherit',env:{...process.env,PAPERDESK_DEV:'1'},windowsHide:true});app.on('exit',()=>{vite.kill();process.exit();});}}catch{}},500);
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{clearInterval(timer);app?.kill();vite.kill();process.exit();});
vite.on('exit',()=>{clearInterval(timer);app?.kill();});
