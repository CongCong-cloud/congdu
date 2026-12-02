import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';

export function validateOcrImage(value){
 if(typeof value!=='string'||value.length>12*1024*1024||!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(value))throw new Error('请框选有效的图片区域（最大 8 MB）。');
 const bytes=Buffer.from(value.slice(value.indexOf(',')+1),'base64');
 if(bytes.length>8*1024*1024)throw new Error('图片过大，请缩小框选区域。');
 if(bytes.length<24||bytes.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')throw new Error('图片格式不正确。');
 const w=bytes.readUInt32BE(16),h=bytes.readUInt32BE(20);
 if(w<8||h<8||w>2600||h>2600||w*h>6000000)throw new Error('框选区域过小或过大，请重新选择。');
 return bytes;
}
let active=0;
export async function recognizeImage(value){
 const bytes=validateOcrImage(value);
 if(process.platform!=='win32')throw new Error('图片文字识别目前需要 Windows 10/11。');
 if(active>=2)throw new Error('图片识别正在进行，请稍后重试。');
 active++;
 let temp;
 try{
  temp=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-ocr-'));const image=path.join(temp,'crop.png');fs.writeFileSync(image,bytes);
  const output=await new Promise((resolve,reject)=>{
   const executable=path.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
   const script=fileURLToPath(new URL('../scripts/ocr-windows.ps1',import.meta.url));
   const child=spawn(executable,['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',script,'-InputPath',image],{windowsHide:true,stdio:['ignore','pipe','pipe']});
   let out='',settled=false;
   const done=(e,v)=>{if(settled)return;settled=true;clearTimeout(timer);e?reject(e):resolve(v);};
   const timer=setTimeout(()=>{child.kill();done(new Error('图片识别超时，请缩小框选区域后重试。'));},30000);
   child.stdout.on('data',b=>{out+=b.toString('utf8');if(out.length>256000){child.kill();done(new Error('图片文字过多，请缩小框选区域。'));}});
   child.stderr.resume();
   child.on('error',()=>done(new Error('无法启动 Windows 图片文字识别。')));
   child.on('close',code=>code===0?done(null,out):done(new Error('Windows OCR 不可用，请在系统语言设置中安装文字识别组件后重试。')));
  });
  let data;try{data=JSON.parse(output.replace(/^\uFEFF/,''));}catch{throw new Error('无法读取图片识别结果。');}
  const text=String(data.text??'').trim().slice(0,16000);
  if(!text)throw new Error('未识别到文字，请框选更清晰的文字区域。');
  return {text,language:data.language};
 }finally{active--;if(temp)fs.rmSync(temp,{recursive:true,force:true});}
}
