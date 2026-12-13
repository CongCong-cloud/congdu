import {useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import type {PDFDocumentProxy} from 'pdfjs-dist';
import {api,type Block,type Paper} from './types';
import {loadPdf} from './pdf';
import {deskIndex} from './desk-index.mjs';
import './reading-desk.css';

type Side={paper:Paper,page:number,block?:Block,description?:string,translated?:string};
type Picker='打开文献'|'分屏对照'|'图表'|'参考文献';
type Props={controls:ReactNode,active:Paper,papers:Paper[],blocks:Block[],pdf:PDFDocumentProxy|null,page:number,
  disabled:boolean,choose:(p:Paper,page?:number)=>void,home:()=>void,original:(b:Block)=>void,
  tools:boolean,setTools:(on:boolean)=>void,children:ReactNode,translations:Record<string,string>};
function readTabs():string[]{
  try{const ids=JSON.parse(localStorage.getItem('congdu.tabs')||'[]');if(Array.isArray(ids))return ids.filter(id=>typeof id==='string');}catch{}
  return [];
}

export function ReadingDesk(p:Props){
  const {active,papers,blocks}=p;
  const [ids,setIds]=useState(readTabs),[picker,pick]=useState<Picker|null>(null),[query,search]=useState('');
  const [side,setSide]=useState<Side|null>(null),wasOpen=useRef(false);
  const dialog=useRef<HTMLDialogElement>(null),current=useRef<HTMLSpanElement>(null);
  useEffect(()=>()=>{if(wasOpen.current)p.setTools(true);},[]);
  const [tip,preview]=useState<{text:string,x:number,y:number}|null>(null);
  const library=useMemo(()=>new Map([...papers.filter(b=>!b.source_type||b.source_type==='pdf'),active].map(b=>[b.id,b])),[papers,active]);
  const tabs=[...new Set([...ids,active.id])].filter(id=>library.has(id));
  const {figures,references}=useMemo(()=>deskIndex(blocks),[blocks]);
  function save(next:string[]){setIds(next);try{localStorage.setItem('congdu.tabs',JSON.stringify(next));}catch{}}
  useEffect(()=>{save(tabs);current.current?.scrollIntoView({inline:'nearest',block:'nearest'});preview(null);},[active.id]);
  useEffect(()=>{
    if(!references.length)return;
    function hover(e:MouseEvent){
      if(e.target instanceof Element&&e.target.closest('.reflow-block,.textLayer')){
        const pos=(document as any).caretPositionFromPoint(e.clientX,e.clientY);
        const s=pos?.offsetNode?.nodeValue||'';
        for(const m of s.matchAll(/\[(\d{1,4})\]/g)){
          if(pos.offset<m.index||pos.offset>m.index+m[0].length)continue;
          const item=references.find(r=>r.number===+m[1]);
          if(item){preview({x:Math.min(innerWidth-390,e.clientX+12),y:Math.max(8,Math.min(innerHeight-154,e.clientY+20)),text:item.label+' '+item.text});return;}
        }
      }
      preview(null);
    }
    const hide=()=>preview(null);
    document.addEventListener('mousemove',hover);document.addEventListener('scroll',hide,true);
    return ()=>{document.removeEventListener('mousemove',hover);document.removeEventListener('scroll',hide,true);};
  },[references]);
  function close(id:string){
    const next=tabs.filter(t=>t!==id);save(next);
    if(id===active.id){
      const other=next[Math.max(0,tabs.indexOf(id)-1)];
      if(other)p.choose(library.get(other)!);else p.home();
    }
  }
  function show(name:Picker){search('');pick(name);dialog.current?.showModal();}
  function compare(next:Side|null){
    if(next&&!side){wasOpen.current=p.tools;p.setTools(false);}
    if(!next&&side&&wasOpen.current)p.setTools(true);
    if(!next)wasOpen.current=false;
    setSide(next);
  }
  function matches(text:string){return text.toLowerCase().includes(query.trim().toLowerCase());}
  const choices=[...library.values()].filter(b=>matches(b.title+' '+b.filename+' '+b.tags));
  const items=(picker==='图表'?figures:references).filter(i=>matches(i.label+' '+i.text));
  return <>
    <nav className="desk-bar" aria-label="阅读标签">
      <div className="desk-tabs">{tabs.map(id=>{
        const paper=library.get(id)!;
        return <span key={id} ref={id===active.id?current:null} className={id===active.id?'chosen':''}>
          <button title={paper.title} aria-current={id===active.id} disabled={p.disabled} onClick={()=>id!==active.id&&p.choose(paper)}>{paper.title}</button>
          <button disabled={p.disabled} aria-label={'关闭标签 '+paper.title} onClick={()=>close(id)}>×</button>
        </span>;
      })}</div>
      <button disabled={p.disabled} onClick={()=>show('打开文献')}>＋ 打开文献</button>
      <button onClick={()=>show('分屏对照')}>分屏对照</button>
      {p.controls}
      <button onClick={()=>show('图表')}>图表 {figures.length}</button>
      <button onClick={()=>show('参考文献')}>参考文献 {references.length}</button>
    </nav>
    <dialog className="desk-dialog" ref={dialog} onClose={()=>pick(null)}>
      <header><strong>{picker}</strong><button onClick={()=>dialog.current?.close()}>关闭</button></header>
      <input type="search" autoFocus placeholder="输入关键词筛选" value={query} onChange={e=>search(e.target.value)}/>
      <div className="desk-list">
      {picker==='打开文献'||picker==='分屏对照'?choices.map(b=>
        <button key={b.id} onClick={()=>{
          dialog.current?.close();
          if(picker==='分屏对照')compare({paper:b,page:b.id===active.id?p.page:b.page||1});
          else if(active.id!==b.id)p.choose(b);
        }}>{b.title}<small>{b.id===active.id?'正在阅读 · ':''}{b.filename}</small></button>
      ):items.map((i,k)=><button key={k} onClick={()=>{
        dialog.current?.close();compare({paper:active,page:i.block.page,block:i.block,description:i.text,translated:p.translations[i.block.id]});
      }}><small>{i.label}</small>{i.text||'查看原图'}</button>)}
      {!(picker==='打开文献'||picker==='分屏对照'?choices:items).length&&<p>{query?'没有匹配结果':picker==='图表'?'尚未识别到图表或题注，可用分屏对照查看原页。':'仅收录参考文献标题下带 [1]、1. 或 1) 编号的条目。'}</p>}
      </div>
    </dialog>
    {tip&&<div role="tooltip" className="desk-tip" style={{left:tip.x,top:tip.y}}>{tip.text}</div>}
    <div className="reader-workspace">{p.children}
      {side&&<Preview key={side.paper.id+String(side.paper.id===active.id)} side={side.block&&side.paper.id===active.id?{...side,translated:p.translations[side.block.id]}:side} shared={side.paper.id===active.id?p.pdf:null}
        close={()=>compare(null)} change={setSide} disabled={p.disabled} jump={()=>{
          if(side.paper.id===active.id&&side.block)p.original(side.block);
          else if(side.paper.id===active.id)p.original({id:'preview:side',page:side.page,bbox:[0,0,1,1]} as Block);
          else {p.choose(side.paper,side.page);setSide({paper:active,page:p.page});}
        }} same={side.paper.id===active.id}/>}
    </div>
  </>;
}

function Preview({side,shared,close,change,jump,same,disabled}:{side:Side,shared:PDFDocumentProxy|null,close:()=>void,change:(s:Side)=>void,jump:()=>void,same:boolean,disabled:boolean}){
  const [own,setOwn]=useState<PDFDocumentProxy|null>(null),[error,fail]=useState(''),[zoom,scale]=useState(1);
  const host=useRef<HTMLDivElement>(null);
  const pdf=same?shared:own;
  useEffect(()=>{
    if(same)return;
    let live=true,loading:ReturnType<typeof loadPdf>|undefined;
    setOwn(null);fail('');
    api<Uint8Array>('readPdf',side.paper.id).then(async bytes=>{
      if(!live)return;
      loading=loadPdf(bytes);const doc=await loading.promise;if(live)setOwn(doc);
    }).catch(()=>{if(live)fail('无法打开对照文献，请检查原文件。');});
    return ()=>{live=false;void loading?.destroy().catch(()=>{});};
  },[side.paper.id,same]);
  const total=pdf?.numPages||side.paper.pages||1;
  const page=Math.min(total,Math.max(1,side.page));
  const crop=side.block&&['figure','table'].includes(side.block.kind)?side.block.bbox:null;
  useEffect(()=>{
    const box=host.current!;box.replaceChildren();box.scrollTo(0,0);
    if(!pdf)return;
    let live=true,task:ReturnType<Awaited<ReturnType<typeof pdf.getPage>>['render']>|undefined;
    fail('');
    pdf.getPage(page).then(async sheet=>{
      if(!live)return;
      const [x,y,w,h]=crop&&crop[2]>0&&crop[3]>0?crop:[0,0,1,1];
      const base=sheet.getViewport({scale:1});
      const viewport=sheet.getViewport({scale:Math.min(4,2400/(base.width*w),4000/(base.height*h))});
      const canvas=document.createElement('canvas');
      canvas.width=Math.ceil(viewport.width*w);canvas.height=Math.ceil(viewport.height*h);
      task=sheet.render({canvas,viewport,transform:[1,0,0,1,-x*viewport.width,-y*viewport.height]});
      await task.promise;if(live)box.replaceChildren(canvas);
    }).catch(()=>{if(live)fail('对照页渲染失败，请切换页码重试。');});
    return ()=>{live=false;task?.cancel();};
  },[pdf,page,crop]);
  function go(n:number){if(Number.isInteger(n)&&n>0&&n<=total)change({paper:side.paper,page:n});}
  return <aside className="desk-preview" aria-label="对照阅读">
    <header><strong title={side.paper.title}>{side.paper.title}</strong><button disabled={disabled} onClick={jump}>{same?'主窗定位':'交换左右'}</button><button aria-label="关闭对照" onClick={close}>×</button></header>
    <div className="desk-pages">
      <button disabled={page<=1} aria-label="对照上一页" onClick={()=>go(page-1)}>‹</button>
      <input key={page} type="number" min={1} max={total} aria-label="对照页码" defaultValue={page} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}} onBlur={e=>{if(+e.target.value!==page)go(+e.target.value);e.target.value=String(page);}}/> / {total}
      <button disabled={page>=total} aria-label="对照下一页" onClick={()=>go(page+1)}>›</button>
      <button aria-label="缩小对照" onClick={()=>scale(Math.max(.5,zoom-.25))}>−</button>
      <button onClick={()=>scale(1)}>{zoom*100}%</button>
      <button aria-label="放大对照" onClick={()=>scale(Math.min(3,zoom+.25))}>＋</button>
      {crop&&<button onClick={()=>go(page)}>整页</button>}
    </div>
    {error?<p role="alert">{error}</p>:!pdf&&<p>正在读取对照文献…</p>}
    <div ref={host} className="desk-canvas" style={{'--desk-width':zoom*100+'%'} as React.CSSProperties}/>
    {side.description&&<div className="desk-caption">{side.description}{side.translated&&<div className="desk-caption-translation">{side.translated}</div>}</div>}
  </aside>;
}
