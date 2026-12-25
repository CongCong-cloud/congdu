import {useEffect,useRef,useState} from 'react';
import {api} from './types';
import './library-care.css';
type Issue={id:string,title:string,kind:string};
type Report={checked:number,deep:boolean,issues:Issue[]};
type Status={enabled:boolean,running:boolean,days:number,last:number,count:number,folder:string,error?:string,progress?:{checked:number,total:number}};

export function LibraryCare(){
  const dialog=useRef<HTMLDialogElement>(null);
  const [status,setStatus]=useState<Status|null>(null),[result,show]=useState<Report|null>(null);
  const [days,choose]=useState(7),[message,say]=useState(''),[busy,work]=useState('');
  const [open,setOpen]=useState(false),[limit,extend]=useState(50);
  useEffect(()=>{
    let live=true;
    async function refresh(){
      try{
        const s=await api<Status>('careStatus');
        if(live){setStatus(s);if(!open&&s.enabled)choose(s.days);}
      }catch{if(live)say('暂时无法读取文献库维护状态。');}
    }
    void refresh();
    const timer=setInterval(refresh,busy==='check'?400:open?3000:60000);
    return()=>{live=false;clearInterval(timer);};
  },[open,busy]);
  async function run(action:string,fn:()=>Promise<void>){
    if(busy)return;
    work(action);say('');
    try{await fn();}
    catch(error){say(error instanceof Error?error.message:'操作未完成，请重试。');}
    finally{work('');}
  }
  function inspect(deep:boolean){
    void run('check',async()=>{
      show(null);extend(50);
      const report=await api<Report|null>('careCheck',deep);
      if(!report)say('已取消检查。');
      show(report);
    });
  }
  function restore(issue:Issue){
    void run('restore',async()=>{
      if(await api('careRestore',issue.id)){
        show(null);say('原 PDF 已按校验值找回。笔记和文献编号保持不变，可重新检查。');
      }
    });
  }
  const locked=!!busy||!!status?.running;
  const progress=status?.progress;
  useEffect(()=>{if(open&&!dialog.current?.open)dialog.current?.showModal();},[open]);
  return <>
    <button className="text-button care-open" onClick={()=>setOpen(true)}>文献库维护{status?.error?' · 备份异常':''}</button>
    {open&&<dialog ref={dialog} className="library-care" aria-label="文献库维护" onClose={()=>setOpen(false)}>
      <header><strong>文献库维护</strong><button onClick={()=>dialog.current?.close()}>关闭</button></header>
      <section>
        <h3>定期备份</h3>
        <p>启用后立即备份一次，之后在聪读运行时按间隔创建完整副本。每份包含回收站，未加密，不含账户、设置和草稿。请使用私密目录并留意剩余空间，旧副本不会自动删除。</p>
        {status?.enabled&&<div className="care-summary">每 {status.days} 天 · 上次成功 {new Date(status.last).toLocaleString()} · {status.count} 篇<br/>{status.folder}</div>}
        {status?.error&&<p role="alert">{status.error} 将在一小时后重试。</p>}
        <div className="care-actions">
          <select aria-label="备份间隔" value={days} onChange={e=>choose(Number(e.target.value))} disabled={locked}>
            <option value={1}>每天</option><option value={7}>每 7 天</option><option value={30}>每 30 天</option>
          </select>
          <button disabled={locked} onClick={()=>run('enable',async()=>{
            const next=await api<Status|null>('careEnable',days);
            if(next){setStatus(next);say('首份备份已完成校验，定期备份已启用。');}
          })}>{status?.enabled?'更改目录或间隔':'选择目录并启用'}</button>
          {status?.enabled&&<button disabled={locked} onClick={()=>run('disable',async()=>{
            setStatus(await api<Status>('careDisable'));say('已停用，现有备份保留。');
          })}>停用备份</button>}
        </div>
        {(busy==='enable'||status?.running)&&<p role="status">正在准备或校验备份，请保持应用开启…</p>}
      </section>
      <section>
        <h3>PDF 文件检查</h3>
        <p>快速检查缺失、空文件和解析状态。完整校验会逐个比对导入时的 SHA256，耗时较长。两种检查都跳过回收站，均不修改文件。</p>
        <div className="care-actions">
          <button disabled={locked} onClick={()=>inspect(false)}>快速检查</button>
          <button disabled={locked} onClick={()=>inspect(true)}>完整校验</button>
          {busy==='check'&&<button onClick={()=>void api('careCancel').catch(()=>say('未能取消检查。'))}>取消检查</button>}
        </div>
        {busy==='check'&&<p role="status">正在检查 {progress?.checked||0} / {progress?.total||0} 篇…</p>}
        {result&&<>
          <p role="status">{result.deep?'完整校验':'快速检查'}已结束，共 {result.checked} 篇，需关注 {result.issues.length} 篇。</p>
          {result.issues.slice(0,limit).map(item=><div key={item.id} className="care-issue">
            <span>{item.kind}</span><strong>{item.title}</strong>
            {item.kind==='缺少 PDF'&&<button disabled={locked} onClick={()=>restore(item)}>找回原文件</button>}
          </div>)}
          {limit<result.issues.length&&<button onClick={()=>extend(limit+50)}>显示更多</button>}
        </>}
      </section>
      {message&&<div className="care-summary" role="status">{message}</div>}
    </dialog>}
  </>;
}
