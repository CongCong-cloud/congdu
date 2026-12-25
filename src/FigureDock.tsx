import {useEffect,useRef} from 'react';
import {Pin,PinOff,X,PanelRightClose} from 'lucide-react';
import type {PDFDocumentProxy} from 'pdfjs-dist';
import type {StudyRef,FigureStudyItem} from './FigureStudyContext';
import type {Block} from './types';
import {cachedFigureCaption} from './figure-study.mjs';
import {Pane,FigureViewer} from './FigureViewer';
import {useState} from 'react';
import './figure-dock.css';

export type FigureStudyState={docId:string;id?:string;ref:StudyRef;pinned:boolean;pending?:StudyRef};
type Props={state:FigureStudyState;title:string;items:FigureStudyItem[];blocks:Block[];pdf:PDFDocumentProxy|null;translations:Record<string,string>;close:()=>void;update:(s:FigureStudyState)=>void;original:(b:Block)=>void;mention:(b:Block)=>void};
export function chosenStudy(state:FigureStudyState,ref:StudyRef):FigureStudyState {
  return {...state,ref,id:ref.status==='exact'?ref.ids[0]:undefined,pending:undefined};
}
export function FigureDock({state,items,blocks,pdf,translations,title,close,update,original,mention}:Props){
  const root=useRef<HTMLElement>(null),[expanded,setExpanded]=useState(false);
  const index=items.findIndex(b=>b.id===state.id),item=items[index];
  const captionTranslations=Object.fromEntries(items.map(b=>[b.id,cachedFigureCaption(b,blocks,translations)]));
  useEffect(()=>{root.current?.focus({preventScroll:true});},[]);
  const candidates=state.ref.status==='ambiguous'?items.filter(b=>state.ref.ids.includes(b.id)):items;
  function choose(id:string){
    update({...state,id,ref:{key:'manual:'+id,label:items.find(b=>b.id===id)?.caption?.split(/[|.]/)[0]||'手动选择',labels:[],ids:[id],status:'exact'},pending:undefined});
  }
  return <aside className="figure-dock" aria-label="图表联动" tabIndex={-1} ref={root}
    onKeyDown={e=>{if(e.key==='Escape'&&!expanded){e.stopPropagation();e.preventDefault();close();}}}>
    <div className="dock-top">
      <div className="dock-heading"><strong>图表联动</strong><span>{state.pinned?'已固定 · ':'跟随点击 · '}{item?('第 '+item.page+' 页 · '+(item.kind==='table'?'表格':'插图')):state.ref.label}</span></div>
      {item&&<button type="button" aria-label={state.pinned?'解除固定图表':'固定图表'} aria-pressed={state.pinned} title={state.pinned?'解除固定图表':'固定图表'} onClick={()=>update({...state,pinned:!state.pinned})}>{state.pinned?<PinOff/>:<Pin/>}</button>}
      <button aria-label="关闭图表联动" title="关闭图表联动 (Esc)" onClick={close}><PanelRightClose/></button>
    </div>
    {state.pending&&<div className="dock-pending" role="status"><span>当前图表已固定。另有 {state.pending.label}。</span><button onClick={()=>update(chosenStudy(state,state.pending!))}>切换到此图</button><button aria-label="忽略新图" onClick={()=>update({...state,pending:undefined})}><X/></button></div>}
    {item?<Pane docId={state.docId} title={title} blocks={blocks} items={items} initial={index} pdf={pdf} translations={captionTranslations} close={()=>{}} original={original}
      compact selectedIndex={index} onIndex={i=>choose(items[i].id)} onMention={mention} onExpand={()=>setExpanded(true)} />:
      <div className="dock-choice" role="group" aria-label="手动选择图表">
        <strong>{state.ref.status==='ambiguous'?'有多个同名图表':state.ref.label==='全部图表'?'选择要联动的图表':'未找到可唯一定位的图表'}</strong>
        <p>{state.ref.status==='ambiguous'?'按题注和页码选择原图。':state.ref.label==='全部图表'?'选中图表后可同步查看题注与正文。':'当前提取未能确定 '+state.ref.label+'，以下仅供手动核对，不自动匹配。'}</p>
        {candidates.map(b=><button key={b.id} onClick={()=>choose(b.id)}><small>第 {b.page} 页 · {b.kind==='table'?'表格':'插图'}</small>{b.caption?.slice(0,160)||'未识别题注'}</button>)}
        {!candidates.length&&<p>当前文献没有已识别图表。请尝试原版阅读。</p>}
      </div>}
    {expanded&&item&&<FigureViewer docId={state.docId} blocks={blocks} items={items} initial={index} pdf={pdf} translations={captionTranslations} close={()=>setExpanded(false)} original={original}/>}
  </aside>;
}
