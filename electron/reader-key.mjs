import path from 'node:path';
import fs from 'node:fs';
import {execFile} from 'node:child_process';
import {randomBytes,createCipheriv,createDecipheriv} from 'node:crypto';

// Chromium may still have an unwritten Local State key on first-run crashes.
// Only the random library key crosses the local pipe. No text or key in argv.
function protect(bytes,decode){
  const command="$ErrorActionPreference='Stop';Add-Type -AssemblyName System.Security;"+
    "$inputBytes=[Convert]::FromBase64String([Console]::In.ReadToEnd());"+
    "$outputBytes=[Security.Cryptography.ProtectedData]::"+(decode?'Unprotect':'Protect')+
    "($inputBytes,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser);"+
    "[Console]::Out.Write([Convert]::ToBase64String($outputBytes))";
  const executable=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
  return new Promise((resolve,reject)=>{
    const child=execFile(executable,['-NoProfile','-NonInteractive','-Command',command],
      {windowsHide:true,timeout:10000},(error,out)=>{
        if(error||!out)return reject(Error('Windows 无法保护或读取当前账户的阅读草稿密钥'));
        resolve(Buffer.from(out.trim(),'base64'));
      });
    child.stdin.on('error',reject);
    child.stdin.end(bytes.toString('base64'));
  });
}
export async function readerKey(root){
  const file=path.join(root,'reader-key.bin');
  let key;
  if(fs.existsSync(file))key=await protect(fs.readFileSync(file),true);
  else{
    key=randomBytes(32);
    const sealed=await protect(key,false);
    fs.writeFileSync(file,sealed,{flag:'wx',flush:true});
  }
  if(key.length!==32)throw Error('无效的阅读草稿密钥');
  return {
    isEncryptionAvailable:()=>true,
    encryptString(text){
      const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
      const body=Buffer.concat([cipher.update(text,'utf8'),cipher.final()]);
      return Buffer.concat([iv,cipher.getAuthTag(),body]);
    },
    decryptString(bytes){
      const decipher=createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));
      decipher.setAuthTag(bytes.subarray(12,28));
      return Buffer.concat([decipher.update(bytes.subarray(28)),decipher.final()]).toString('utf8');
    }
  };
}
