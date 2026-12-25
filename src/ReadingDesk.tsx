import {useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import type {PDFDocumentProxy} from 'pdfjs-dist';
import {api,type Block,type Paper} from './types';
import {loadPdf} from './pdf';
import {relatedPapers} from './catalog-review.mjs';
import {deskIndex} from './desk-index.mjs';
import {figureInventory} from './figure-study.mjs';
import {FigureStudyContext,type FigureStudyItem,type StudyRef} from './FigureStudyContext';
import {FigureDock,chosenStudy,type FigureStudyState} from './FigureDock';
import {PaperOutline,type OutlineItem} from './PaperOutline';
import type {ReadingPosition} from './reading-position';
import './reading-desk.css';

import type {Session} from './ReaderSession';
type Side={zoom?:number,paper:Paper,page:number,block?:Block,description?:string,translated?:string};
type Picker='打开文献'|'分屏对照'|'图表'|'参考文献';
type Props={zoom:number,mode:Session['mode'],resume:Session|null,tab:Session['tab'],controls:ReactNode,active:Paper,papers:Paper[],blocks:Block[],readingBlocks:Block[],pdf:PDFDocumentProxy|null,page:number,
  disabled:boolean,choose:(p:Paper,page?:number)=>void,home:()=>void,original:(b:Block)=>void,mention:(b:Block)=>void,preserveFigureLayout:()=>void,pauseFigureAuto:()=>void,
  tools:boolean,setTools:(on:boolean)=>void,children:ReactNode,translations:Record<string,string>;outlinePosition:ReadingPosition|null;jumpOutline:(item:OutlineItem)=>void;outlineVisibility:(open:boolean)=>void};
function readTabs():string[]{
  try{const ids=JSON.parse(localStorage.getItem('congdu.tabs')||'[]');if(Array.isArray(ids))return ids.filter(id=>typeof id==='string');}catch{}
  return [];
}

export function ReadingDesk(p:Props){
  const {active,papers,blocks}=p;
  const [outlineOpen,setOutlineOpen]=useState(()=>{try{return localStorage.getItem('congdu.outlineOpen')==='1'}catch{return false}});
  const outlineTrigger=useRef<HTMLButtonElement>(null);
  useEffect(()=>{p.outlineVisibility(outlineOpen);return()=>p.outlineVisibility(false);},[]);
  function toggleOutline(next:boolean){p.preserveFigureLayout();p.outlineVisibility(next);setOutlineOpen(next);try{localStorage.setItem('congdu.outlineOpen',next?'1':'0')}catch{}if(!next)requestAnimationFrame(()=>outlineTrigger.current?.focus({preventScroll:true}));}
  const [ids,setIds]=useState(()=>p.resume?.tabs??readTabs()),[picker,pick]=useState<Picker|null>(null),[query,search]=useState('');
  const [side,setSide]=useState<Side|null>(()=>{
    const choice=p.resume?.side;
    const paper=choice&&papers.find(item=>item.id===choice.id&&(!item.source_type||item.source_type==='pdf'));
    return choice&&paper?{paper,page:choice.page,zoom:choice.zoom}:null;
  }),wasOpen=useRef(!!side&&!!p.resume?.tools);
  const [study,setStudy]=useState<FigureStudyState|null>(null),figureWasOpen=useRef(false),figureTrigger=useRef<HTMLElement|null>(null);
  const activeStudy=study?.docId===active.id?study:null;
  const studyItems=useMemo(()=>figureInventory(blocks) as FigureStudyItem[],[blocks]);
  const studyAll:StudyRef={key:'all',label:'全部图表',labels:[],ids:[],status:'missing'};
  function closeStudy(restore=true){
    if(!study)return;
    if(restore)p.preserveFigureLayout();
    setStudy(null);if(figureWasOpen.current)p.setTools(true);figureWasOpen.current=false;
    if(restore)requestAnimationFrame(()=>{const node=figureTrigger.current;if(node?.isConnected&&node.getBoundingClientRect().bottom>0&&node.getBoundingClientRect().top<innerHeight)node.focus({preventScroll:true});else document.querySelector<HTMLElement>('[data-figure-dock-open]')?.focus({preventScroll:true});});
  }
  function openStudy(ref:StudyRef,trigger:HTMLElement){
    if(activeStudy){
      if(activeStudy.pinned&&!(ref.status==='exact'&&ref.ids[0]===activeStudy.id)){setStudy({...activeStudy,pending:ref});return;}
      setStudy(chosenStudy(activeStudy,ref));figureTrigger.current=trigger;return;
    }
    p.preserveFigureLayout();p.pauseFigureAuto();figureTrigger.current=trigger;
    figureWasOpen.current=side?wasOpen.current:p.tools;
    if(side){setSide(null);wasOpen.current=false;}
    p.setTools(false);
    setStudy({docId:active.id,ref,id:ref.status==='exact'?ref.ids[0]:undefined,pinned:false});
  }
  useEffect(()=>{if(study&&study.docId!==active.id)closeStudy(false);},[active.id]);
  useEffect(()=>{if(side)p.setTools(false);},[]);
  useEffect(()=>{
    if(!p.pdf)return;
    const snapshot:Session={id:active.id,tabs,page:p.page,mode:p.mode,zoom:p.zoom,tab:p.tab,tools:activeStudy?figureWasOpen.current:side?wasOpen.current:p.tools,
      side:side?{id:side.paper.id,page:side.page,zoom:side.zoom??1}:undefined};
    void api('readerSnapshot',snapshot).catch(()=>{});
    try{localStorage.setItem('congdu.lastReader',JSON.stringify(snapshot));}catch{}
  },[active.id,p.pdf,p.tab,p.tools,side,ids,p.page,p.mode,p.zoom,!!activeStudy]);
  const dialog=useRef<HTMLDialogElement>(null),current=useRef<HTMLSpanElement>(null);
  useEffect(()=>()=>{if(wasOpen.current||figureWasOpen.current)p.setTools(true);},[]);
  const [tip,preview]=useState<{text:string,x:number,y:number}|null>(null);
  const library=useMemo(()=>new Map([...papers.filter(b=>!b.source_type||b.source_type==='pdf'),active].map(b=>[b.id,b])),[papers,active]);
  const tabs=[...new Set([...ids,active.id])].filter(id=>library.has(id));
  const {figures,references}=useMemo(()=>deskIndex(blocks),[blocks]);
  function save(next:string[]){setIds(next);try{localStorage.setItem('congdu.tabs',JSON.stringify(next));}catch{}}
  useEffect(()=>{save(tabs);current.current?.scrollIntoView({inline:'nearest',block:'nearest'});preview(null);},[active.id]);
  useEffect(()=>{
    if(!references.length)return;
    function hover(e:MouseEvent){
      const citation=e.target instanceof Element?e.target.closest<HTMLElement>('[data-citation]'):null;
      if(citation?.dataset.citation){
        const ids=citation.dataset.citation.split(',').map(Number);
        const rows=ids.slice(0,3).map(n=>references.find(r=>r.number===n)).filter(Boolean);
        if(rows.length){
          const lines=rows.map(r=>r!.label+' '+r!.text.slice(0,rows.length>1?70:260));
          if(ids.length>3)lines.push('另有 '+(ids.length-3)+' 条，详见参考文献');
          preview({x:Math.max(8,Math.min(innerWidth-390,e.clientX+12)),y:Math.max(8,Math.min(innerHeight-260,e.clientY+18)),text:lines.join('\n')});
          return;
        }
      }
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
      if(other)p.choose(library.get(other)!);else {void api('readerSnapshot',null).catch(()=>{});p.home();}
    }
  }
  const [related,onlyRelated]=useState(false);
  function show(name:Picker){onlyRelated(false);search('');pick(name);dialog.current?.showModal();}
  function compare(next:Side|null){
    const prior=activeStudy?figureWasOpen.current:p.tools;
    if(next&&activeStudy)closeStudy(false);
    if(next&&!side){wasOpen.current=prior;p.setTools(false);}
    if(!next&&side&&wasOpen.current)p.setTools(true);
    if(!next)wasOpen.current=false;
    setSide(next);
  }
  function matches(text:string){return text.toLowerCase().includes(query.trim().toLowerCase());}
  const pickingPaper=picker==='打开文献'||picker==='分屏对照';
  const suggestions=useMemo(()=>related&&pickingPaper?relatedPapers([...library.values()],active):[],[pickingPaper,related,library,active]);
  const reasons=new Map<string,string>(suggestions.map(({paper,shared}:{paper:Paper,shared:string[]})=>[paper.id,shared.join(' · ')]));
  const candidates:Paper[]=!pickingPaper?[]:related?suggestions.map(({paper}:{paper:Paper})=>paper):[...library.values()];
  const choices=candidates.filter(b=>matches(b.title+' '+b.filename+' '+b.tags));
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
      <button onClick={()=>show('分屏对照')}>分屏对照</button><button ref={outlineTrigger} aria-expanded={outlineOpen} onClick={()=>toggleOutline(!outlineOpen)} disabled={!p.pdf}>目录</button>
      {p.controls}
      <button onClick={()=>show('图表')}>图表 {figures.length}</button><button data-figure-dock-open aria-expanded={!!activeStudy} aria-label="打开图表联动" disabled={!studyItems.length||p.disabled} onClick={e=>activeStudy?closeStudy():openStudy(studyAll,e.currentTarget)}>联动图表</button>
      <button onClick={()=>show('参考文献')}>参考文献 {references.length}</button>
    </nav>
    <dialog className="desk-dialog" ref={dialog} onClose={()=>pick(null)}>
      <header><strong>{picker}</strong><button onClick={()=>dialog.current?.close()}>关闭</button></header>
      <input type="search" autoFocus placeholder="输入关键词筛选" value={query} onChange={e=>search(e.target.value)}/>
      {pickingPaper&&<div className="related-switch"><button aria-pressed={related} onClick={()=>onlyRelated(!related)}>相关文献</button>
        <span>{related?'按标题和标签中的共同词排序，不代表引用关系。':'可选择库内任一 PDF。'}</span></div>}
      <div className="desk-list">
      {picker==='打开文献'||picker==='分屏对照'?choices.map(b=>
        <button key={b.id} onClick={()=>{
          dialog.current?.close();
          if(picker==='分屏对照')compare({paper:b,page:b.id===active.id?p.page:b.page||1});
          else if(active.id!==b.id)p.choose(b);
        }}>{b.title}<small>{b.id===active.id?'正在阅读 · ':''}{b.filename}</small>{related&&<small className="related-why">共同词 · {reasons.get(b.id)}</small>}</button>
      ):items.map((i,k)=><button key={k} onClick={()=>{
        dialog.current?.close();compare({paper:active,page:i.block.page,block:i.block,description:i.text,translated:p.translations[i.block.id]});
      }}><small>{i.label}</small>{i.text||'查看原图'}</button>)}
      {!(picker==='打开文献'||picker==='分屏对照'?choices:items).length&&<p>{query?'没有匹配结果':pickingPaper?'暂时没有其他标题或标签相近的文献。':picker==='图表'?'尚未识别到图表或题注，可用分屏对照查看原页。':'仅收录参考文献标题下带 [1]、1. 或 1) 编号的条目。'}</p>}
      </div>
    </dialog>
    {tip&&<div role="tooltip" className="desk-tip" style={{left:tip.x,top:tip.y}}>{tip.text}</div>}
    <div className="reader-workspace" data-outline-open={outlineOpen||undefined} data-figure-open={!!activeStudy||undefined}>{outlineOpen&&<PaperOutline key={active.id} pdf={p.pdf} blocks={p.readingBlocks} raw={blocks} position={p.outlinePosition} close={()=>toggleOutline(false)} jump={p.jumpOutline}/>}<FigureStudyContext.Provider value={{items:studyItems,open:openStudy,activeId:activeStudy?.id,pauseAuto:!!activeStudy}}>{p.children}</FigureStudyContext.Provider>
      {activeStudy&&<FigureDock key={active.id} state={activeStudy} title={active.title} items={studyItems} blocks={p.readingBlocks} pdf={p.pdf} translations={p.translations} close={()=>closeStudy()} update={setStudy} original={p.original} mention={p.mention}/>}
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
  const [own,setOwn]=useState<PDFDocumentProxy|null>(null),[error,fail]=useState('');
  const zoom=side.zoom??1;
  const scale=(zoom:number)=>change({...side,zoom});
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
  function go(n:number){if(Number.isInteger(n)&&n>0&&n<=total)change({paper:side.paper,page:n,zoom});}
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
