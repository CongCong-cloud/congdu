import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {Readable,Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';

export const UPDATE_REPOSITORY='1455945526-cloud/congdu';
const maximumSize=700*1024*1024;
const versionFormat=/^\d{1,6}\.\d{1,6}\.\d{1,6}$/;

export function newerVersion(remote,local){
  if(!versionFormat.test(remote)||!versionFormat.test(local))return false;
  const a=remote.split('.').map(Number),b=local.split('.').map(Number);
  const index=a.findIndex((part,i)=>part!==b[i]);
  return index!==-1&&a[index]>b[index];
}

export function releaseAsset(release,local,repo=UPDATE_REPOSITORY){
  const version=String(release?.tag_name??'').replace(/^v/,'');
  if(release?.draft||release?.prerelease||!newerVersion(version,local))return null;
  const name=`Congdu-${version}-win-x64.zip`;
  const asset=Array.isArray(release.assets)?release.assets.find(item=>item.name===name&&item.state==='uploaded'):null;
  const expected=`https://github.com/${repo}/releases/download/${release.tag_name}/${name}`;
  if(!asset||asset.browser_download_url!==expected||!Number.isSafeInteger(asset.size)||asset.size<1||asset.size>maximumSize||
    !/^sha256:[0-9a-f]{64}$/i.test(asset.digest??''))throw new Error('GitHub 最新版本没有可校验的 Windows 更新包。');
  return {version,name,url:expected,size:asset.size,sha256:asset.digest.slice(7).toLowerCase()};
}

const assetHosts=new Set(['github.com','release-assets.githubusercontent.com','objects.githubusercontent.com']);
// Electron net.fetch rejects even a manual redirect. net.request lets us inspect
// each redirect before opening the next host without relying on ambient cookies.
export function electronGitHubFetch(net,url,options){
  if(options.redirect!=='manual')return net.fetch(url,options);
  return new Promise((resolve,reject)=>{
    const request=net.request({url,redirect:'manual',useSessionCookies:false});
    function cancel(){
      request.abort();
      reject(options.signal?.reason??new Error('下载已取消。'));
    }
    const clear=()=>options.signal?.removeEventListener('abort',cancel);
    request.on('error',error=>{clear();reject(error);});
    request.on('redirect',(status,_method,target)=>{
      clear();
      resolve(new Response(null,{status,headers:{location:target}}));
      request.abort();
    });
    request.on('response',incoming=>{
      const headers=new Headers();
      for(const [name,values] of Object.entries(incoming.headers)){
        for(const value of Array.isArray(values)?values:[values]) if(value!==undefined)headers.append(name,String(value));
      }
      incoming.once('close',clear);
      incoming.once('end',clear);
      incoming.once('error',clear);
      if([204,205,304].includes(incoming.statusCode)){
        incoming.resume();
        resolve(new Response(null,{status:incoming.statusCode,headers}));
      }else resolve(new Response(Readable.toWeb(incoming),{status:incoming.statusCode,headers}));
    });
    if(options.signal?.aborted){cancel();return;}
    options.signal?.addEventListener('abort',cancel,{once:true});
    request.end();
  });
}

async function fetchAsset(fetcher,asset,signal){
  let url=new URL(asset.url);
  for(let count=0;count<4;count++){
    if(url.protocol!=='https:'||url.username||url.password||url.port||!assetHosts.has(url.hostname))throw new Error('更新下载地址不属于 GitHub。');
    const response=await fetcher(url.href,{signal,redirect:'manual',credentials:'omit'});
    if(response.status>=300&&response.status<400){
      const target=response.headers.get('location');
      await response.body?.cancel();
      if(!target)throw new Error('GitHub 未提供更新包的下载地址。');
      url=new URL(target,url);
      continue;
    }
    if(!response.ok||!response.body){
      await response.body?.cancel();
      throw new Error(`下载失败（HTTP ${response.status}）。`);
    }
    return response;
  }
  throw new Error('GitHub 下载重定向次数过多。');
}

export class GitHubUpdates{
  constructor({version,enabled,folder,autoDownload=false,fetcher=fetch,changed=()=>{}}){
    this.version=version;this.enabled=enabled;this.folder=folder;this.fetcher=fetcher;this.changed=changed;
    this.state={phase:enabled?'idle':'disabled',version,autoDownload};this.asset=null;this.checking=null;this.downloading=null;
  }
  set(patch){this.state={...this.state,...patch};this.changed(this.state);return this.state;}
  check(){
    if(!this.enabled||this.downloading||this.state.phase==='ready')return Promise.resolve(this.state);
    if(this.checking)return this.checking;
    this.checking=this.findRelease().finally(()=>{this.checking=null;});
    return this.checking;
  }
  async findRelease(){
    this.set({phase:'checking',error:''});
    try{
      const response=await this.fetcher(`https://api.github.com/repos/${UPDATE_REPOSITORY}/releases/latest`,{
        headers:{Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'},
        signal:AbortSignal.timeout(12000),redirect:'error',credentials:'omit'
      });
      if(response.status===404){this.asset=null;return this.set({phase:'current',available:undefined});}
      if(!response.ok)throw new Error(`GitHub 更新检查失败（HTTP ${response.status}）。`);
      this.asset=releaseAsset(await response.json(),this.version);
      const state=this.set({phase:this.asset?'available':'current',available:this.asset?.version,bytes:0,total:this.asset?.size});
      if(this.asset&&state.autoDownload)void this.download();
      return this.state;
    }catch(error){return this.set({phase:'error',error:error.message||'无法连接 GitHub。'});}
  }
  download(){
    if(this.downloading)return this.downloading;
    if(!this.asset||this.state.phase==='ready')return Promise.resolve(this.state);
    this.downloading=this.fetchCurrent(this.asset).finally(()=>{this.downloading=null;});
    return this.downloading;
  }
  async fetchCurrent(asset){
    const file=path.join(this.folder,asset.name),partial=file+'.part';
    this.set({phase:'downloading',bytes:0,total:asset.size,error:''});
    try{
      await fs.promises.mkdir(this.folder,{recursive:true});
      const response=await fetchAsset(this.fetcher,asset,AbortSignal.timeout(900000));
      const hash=createHash('sha256');
      let bytes=0,lastUpdate=0;
      const verify=new Transform({transform:(chunk,_encoding,done)=>{
        bytes+=chunk.length;
        if(bytes>asset.size){done(new Error('更新包大小与 GitHub 记录不一致。'));return;}
        hash.update(chunk);
        if(Date.now()-lastUpdate>350){lastUpdate=Date.now();this.set({bytes});}
        done(null,chunk);
      }});
      await pipeline(Readable.fromWeb(response.body),verify,fs.createWriteStream(partial));
      if(bytes!==asset.size||hash.digest('hex')!==asset.sha256)throw new Error('更新包校验失败，请重新下载。');
      await fs.promises.rename(partial,file);
      this.readyFile=file;
      return this.set({phase:'ready',bytes});
    }catch(error){return this.set({phase:'available',error:error.message||'下载更新失败。'});}
    finally{await fs.promises.rm(partial,{force:true}).catch(()=>{});}
  }
}
