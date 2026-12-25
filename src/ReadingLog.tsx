import {useState,useEffect,useRef} from 'react';
import {filterRows} from '../electron/annotation-export.mjs';
import {api} from './types';

type Row={doc_id:string,page:number,title:string,stamp:string,text?:string,quote?:string,kind?:string,seen?:number,pages?:number};
type Props={docId?:string,page?:number,total?:number,open:(id:string,page:number)=>void,locked?:boolean};
export function ReadingLog({docId,page,total,open,locked}:Props){
  const ref=useRef<HTMLDialogElement>(null);
  const [tab,choose]=useState(''),[rows,load]=useState<Row[]>([]),[filter,search]=useState(''),[scope,limit]=useState(false);
  const [editing,edit]=useState<{doc_id:string,page:number,text?:string}|null>(null),[label,rename]=useState('');
  const [error,fail]=useState(''),[version,refresh]=useState(0),[count,more]=useState(60);
  useEffect(()=>{
    if(!docId||!page||!total)return;
    let timer:ReturnType<typeof setTimeout>;
    function track(){
      clearTimeout(timer);
      if(document.visibilityState==='visible'&&document.hasFocus())timer=setTimeout(()=>{
        if(!document.querySelector('dialog[open],[role=dialog]'))api('recordPage',{docId,page,total}).catch(()=>{});
      },1500);
    }
    track();
    window.addEventListener('focus',track);window.addEventListener('blur',track);
    document.addEventListener('visibilitychange',track);
    return()=>{clearTimeout(timer);window.removeEventListener('focus',track);window.removeEventListener('blur',track);document.removeEventListener('visibilitychange',track);};
  },[docId,page,total,tab]);
  useEffect(()=>{
    if(!tab)return;
    const dialog=ref.current!;if(!dialog.open)dialog.showModal();
    let alive=true;
    load([]);fail('');
    api<Row[]>('readingLog',tab).then(list=>{if(alive)load(list);}).catch(e=>{if(alive)fail(e.message);});
    return()=>{alive=false;};
  },[tab,version]);
  function show(name:string){search('');limit(false);choose(name);edit(null);more(60);}
  function start(row:{doc_id:string,page:number,text?:string}){
    edit(row);rename(row.text||'');fail('');
  }
  async function save(value:string|null){
    if(!editing)return;
    try{
      await api('recordPage',{docId:editing.doc_id,page:editing.page,label:value});
      window.dispatchEvent(new CustomEvent('bookmark-saved',{detail:editing.doc_id}));
      edit(null);search('');refresh(n=>n+1);
    }catch(e){fail(e instanceof Error?e.message:'无法保存书签');}
  }
  const filtered:Row[]=filterRows(rows,scope?docId:undefined,filter);
  const [exported,report]=useState('');
  useEffect(()=>report(''),[filter,tab,scope]);
  async function exportRows(){
    try{
      const n=await api<number>('exportAnnotations',{docId:scope?docId:undefined,query:filter});
      if(n)report('已导出 '+n+' 条批注');
    }catch(e){fail(e instanceof Error?e.message:'导出失败');}
  }
  const bookmark=rows.find(r=>r.doc_id===docId&&r.page===page);
  const sum=filtered.reduce((n,r)=>n+(r.seen||0),0);
  return <>
    <button className="text-button log-open" onClick={()=>show(docId?'书签':'历史')}>{docId?'书签与足迹':'阅读足迹'}</button>
    {tab&&<dialog ref={ref} className="desk-dialog reading-log" onClose={()=>choose('')}>
      <header><strong>阅读足迹</strong><button onClick={()=>ref.current?.close()}>关闭足迹</button></header>
      <div className="log-tabs">{['历史','书签','批注','进度'].map(name=><button key={name} aria-pressed={tab===name} onClick={()=>show(name)}>{name}</button>)}
        {docId&&<label><input type="checkbox" checked={scope} onChange={e=>limit(e.target.checked)}/> 仅本文</label>}</div>
      {tab==='书签'&&docId&&page&&!editing&&<button className="log-action" onClick={()=>start(bookmark||{doc_id:docId,page})}>{bookmark?'编辑本页书签':'添加本页书签'} · 第 {page} 页</button>}
      {editing?<form onSubmit={e=>{e.preventDefault();void save(label);}}>
        <p>第 {editing.page} 页</p>
        <input aria-label="书签名" maxLength={120} autoFocus value={label} placeholder="为本页添加书签名称" onChange={e=>rename(e.target.value)}/>
        <button className="log-action" type="submit">保存书签</button>
        {editing.text&&<button type="button" onClick={()=>void save(null)}>移除书签</button>}
        <button type="button" onClick={()=>edit(null)}>取消</button>
      </form>:<>
        <input type="search" aria-label="筛选足迹" placeholder={tab==='批注'?'搜索论文、画线、摘录或笔记':'搜索文献或书签'} value={filter} onChange={e=>{search(e.target.value);more(60);}}/>
        {tab==='批注'&&<div><button disabled={!filtered.length} className="log-action" onClick={exportRows}>导出筛选结果 · {filtered.length} 条</button> <span role="status">{exported}</span></div>}
        <p className="log-hint">{tab==='进度'?filtered.length+' 篇 · 浏览过 '+sum+' 页。前台停留 1.5 秒计入，同页只计一次。':tab==='历史'?'按最近一次浏览排序，最多展示 300 个不同页面。':tab==='批注'?'汇总文献笔记和手动画线，点击返回所在页。':'每篇文献的每一页可保存一个书签。'}</p>
        <div className="log-list">{filtered.slice(0,count).map((r,i)=><div className="log-row" key={i}>
          <button disabled={locked||!r.page} onClick={()=>{ref.current?.close();open(r.doc_id,r.page);}}>
            <small>{r.kind||''} {r.page?'第 '+r.page+' 页':'位置待核对'} {r.stamp&&' · '+new Date(r.stamp).toLocaleString('zh-CN')}</small>
            <strong>{r.title}</strong>
            {r.quote&&<div className="log-quote">{r.quote}</div>}{r.text&&<div>{r.text}</div>}
            {tab==='进度'&&<div><progress value={r.seen} max={r.pages}/> {r.seen} / {r.pages} 页 · {Math.round(100*r.seen! / r.pages!)}%</div>}
          </button>
          {tab==='书签'&&<button onClick={()=>start(r)}>编辑</button>}
        </div>)}
        {!filtered.length&&!error&&<p>没有匹配的记录</p>}
        {filtered.length>count&&<button onClick={()=>more(n=>n+60)}>显示更多</button>}</div>
      </>}
      {error&&<p role="alert">{error}</p>}
    </dialog>}
  </>;
}
