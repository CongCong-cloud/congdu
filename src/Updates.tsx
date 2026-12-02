import {useEffect,useState} from 'react';
import {RefreshCw,X} from 'lucide-react';
import {api} from './types';

type UpdateStatus={phase:'disabled'|'idle'|'checking'|'current'|'available'|'downloading'|'ready'|'error';version:string;autoDownload:boolean;available?:string;bytes?:number;total?:number;error?:string};
const mib=(bytes:number)=>Math.round(bytes/1048576);

export function Updates({notify}:{notify:(message:string,error?:boolean)=>void}){
  const [status,setStatus]=useState<UpdateStatus|null>(null),[open,setOpen]=useState(false),[applying,setApplying]=useState(false);
  useEffect(()=>{
    let mounted=true;
    const off=window.paperdesk.onUpdatesChanged((next:UpdateStatus)=>{if(mounted)setStatus(next);});
    api<UpdateStatus>('updatesStatus').then(next=>{if(mounted)setStatus(next);}).catch(()=>{});
    return()=>{mounted=false;off();};
  },[]);
  async function invoke(method:string,...args:unknown[]){
    try{
      if(method==='updatesApply'){setApplying(true);await api(method);}
      else setStatus(await api<UpdateStatus>(method,...args));
    }catch(error){
      setApplying(false);
      notify(error instanceof Error?error.message:'更新失败，请重试。',true);
    }
  }
  if(!status||status.phase==='disabled')return null;
  const hasUpdate=['available','downloading','ready'].includes(status.phase);
  const busy=status.phase==='checking'||status.phase==='downloading'||applying;
  return <>
    <button className="nav-item" onClick={()=>{setOpen(true);if(status.phase==='idle'||status.phase==='error')void invoke('updatesCheck');}}>
      <RefreshCw size={18}/><span>{hasUpdate?`更新至 ${status.available}`:'检查更新'}</span>
    </button>
    {open&&<div className="modal-backdrop">
      <section className="settings-dialog" role="dialog" aria-modal="true" aria-labelledby="congdu-update-title">
        <header><span className="small-icon"><RefreshCw size={18}/></span><h2 id="congdu-update-title">软件更新</h2>
          <button className="icon-button" aria-label="关闭更新窗口" disabled={applying} onClick={()=>setOpen(false)}><X size={17}/></button></header>
        <p className="muted">当前版本 {status.version}</p>
        {status.phase==='checking'&&<p className="connection-status">正在读取 GitHub Releases…</p>}
        {status.phase==='current'&&<p className="connection-status">GitHub 暂无更高版本。</p>}
        {hasUpdate&&<p className="connection-status">可用版本 {status.available}{status.total?` · ${mib(status.total)} MB`:''}</p>}
        {status.phase==='downloading'&&<progress aria-label="更新下载进度" value={status.bytes??0} max={status.total??1}/>}
        {status.phase==='ready'&&<p className="connection-status">下载和校验已完成，可以重启更新。</p>}
        {status.error&&<p className="connection-status" role="alert">{status.error}</p>}
        <label className="check-label"><input type="checkbox" checked={status.autoDownload} disabled={applying}
          onChange={e=>void invoke('updatesAutoDownload',e.target.checked)}/>发现新版时自动下载</label>
        <footer>
          <button className="button secondary" disabled={applying} onClick={()=>setOpen(false)}>关闭</button>
          {status.phase==='ready'?<button className="button primary" disabled={busy} onClick={()=>void invoke('updatesApply')}>{applying?'正在准备重启…':'重启更新'}</button>
            :status.phase==='available'?<button className="button primary" onClick={()=>void invoke('updatesDownload')}>下载更新</button>
              :<button className="button primary" disabled={busy} onClick={()=>void invoke('updatesCheck')}>检查更新</button>}
        </footer>
      </section>
    </div>}
  </>;
}
