const encoder=new TextEncoder(),decoder=new TextDecoder();
export const toBase64=bytes=>{let value='';for(let i=0;i<bytes.length;i+=8192)value+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(value).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');};
export const fromBase64=value=>{if(typeof value!=='string'||!/^[a-zA-Z0-9_-]*$/.test(value))throw Error('同步数据编码不正确');return Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));};
export function isLocalHost(host){const p=String(host).split('.').map(Number);return p.length===4&&p.every(n=>Number.isInteger(n)&&n>=0&&n<=255)&&(p[0]===10||p[0]===192&&p[1]===168||p[0]===172&&p[1]>=16&&p[1]<=31||p[0]===127);}
export function connectionCode(config){return 'CDSYNC1:'+toBase64(encoder.encode(JSON.stringify(config)));}
export function parseConnectionCode(code){
  if(typeof code!=='string'||code.length>3000||!code.trim().startsWith('CDSYNC1:'))throw Error('请粘贴电脑端生成的完整连接码');
  const c=JSON.parse(decoder.decode(fromBase64(code.trim().slice(8))));
  if(c.v!==1||typeof c.id!=='string'||!/^[a-zA-Z0-9-]{8,80}$/.test(c.id)||!Array.isArray(c.addresses)||!c.addresses.length||c.addresses.length>16||!c.addresses.every(isLocalHost)||!Number.isInteger(c.port)||c.port<1024||c.port>65535||fromBase64(c.key).length!==32)throw Error('连接码格式不正确');
  return {v:1,id:c.id,addresses:c.addresses,port:c.port,key:c.key};
}
export async function seal(message,key,id){
  const iv=crypto.getRandomValues(new Uint8Array(12)),aes=await crypto.subtle.importKey('raw',fromBase64(key),'AES-GCM',false,['encrypt']);
  const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode('congdu-sync-v1:'+id)},aes,encoder.encode(JSON.stringify(message)));
  return {v:1,id,iv:toBase64(iv),data:toBase64(new Uint8Array(data))};
}
export async function open(packet,key,id){
  if(packet?.v!==1||packet.id!==id||fromBase64(packet.iv).length!==12)throw Error('设备未配对或数据格式不正确');
  const aes=await crypto.subtle.importKey('raw',fromBase64(key),'AES-GCM',false,['decrypt']);
  const result=await crypto.subtle.decrypt({name:'AES-GCM',iv:fromBase64(packet.iv),additionalData:encoder.encode('congdu-sync-v1:'+id)},aes,fromBase64(packet.data));
  return JSON.parse(decoder.decode(result));
}
export const digest=async bytes=>toBase64(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)));
