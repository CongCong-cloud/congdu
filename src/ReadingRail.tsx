import {memo,useEffect,useMemo,useRef,useState,type PointerEvent} from 'react';
import type {PDFDocumentProxy,RenderTask} from 'pdfjs-dist';
import {api,type Block,type Note} from './types';
import './reading-rail.css';

type Props={docId:string,pdf:PDFDocumentProxy,blocks:Block[],notes:Note[],page:number,jump:(page:number)=>void};
type Mark={page:number,text:string};

// Keep rapid scrubbing out of the full-size PDF rendering queue.
const Thumbnail=memo(function Thumbnail({pdf,n}:{pdf:PDFDocumentProxy,n:number}){
  const canvas=useRef<HTMLCanvasElement>(null);
  const [status,setStatus]=useState('预览中…');
  useEffect(()=>{
    let active=true,task:RenderTask|undefined;
    const timer=setTimeout(async()=>{
      try{
        const sheet=await pdf.getPage(n);
        if(!active||!canvas.current)return;
        const dest=canvas.current,base=sheet.getViewport({scale:1});
        const viewport=sheet.getViewport({scale:Math.min(336/base.width,374/base.height)});
        dest.width=Math.ceil(viewport.width);dest.height=Math.ceil(viewport.height);
        task=sheet.render({canvas:dest,viewport});
        await task.promise;
        if(active)setStatus('');
      }catch{if(active)setStatus('暂无缩略图')}
    },125);
    return()=>{active=false;clearTimeout(timer);task?.cancel()};
  },[pdf,n]);
  return <div className="rail-image">{status&&<span>{status}</span>}<canvas hidden={!!status} ref={canvas}/></div>;
});

export function ReadingRail({docId,pdf,blocks,notes,page,jump}:Props){
  const total=pdf.numPages;
  const [marks,setMarks]=useState<Mark[]>([]);
  const [target,preview]=useState<number|null>(null);
  const drag=useRef<number|null>(null);
  useEffect(()=>{
    let revision=0;
    function refresh(event?:Event){
      if(event&&(event as CustomEvent).detail!==docId)return;
      const request=++revision;
      api<Mark[]>('readingLog','书签',docId).then(list=>{if(request===revision)setMarks(list)}).catch(()=>{});
    }
    refresh();window.addEventListener('bookmark-saved',refresh);
    return()=>{revision++;window.removeEventListener('bookmark-saved',refresh)};
  },[docId]);
  const headings=useMemo(()=>blocks.filter(b=>!b.repeat&&['heading','title'].includes(b.kind)&&b.text.trim())
    .sort((a,b)=>b.page-a.page),[blocks]);
  const counts=useMemo(()=>{
    const result=new Map<number,number>();
    for(const note of notes)result.set(note.page,(result.get(note.page)||0)+1);
    return result;
  },[notes]);
  const offset=(n:number)=>100*(n-1)/(total-1)+'%';
  const markers=useMemo(()=>{
    const tags=new Map<number,string>();
    for(const n of counts.keys())if(n>0&&n<=total)tags.set(n,'note');
    for(const m of marks)if(m.page>0&&m.page<=total)tags.set(m.page,'bookmark');
    return [...tags].map(([n,kind])=><i key={n} className={'rail-'+kind} style={{left:offset(n)}}/>);
  },[marks,counts,total]);
  const current=target??page;
  const mark=target===null?null:marks.find(m=>m.page===current);
  const heading=target===null?null:headings.find(b=>b.page<=current);
  function locate(e:PointerEvent<HTMLDivElement>){
    const box=e.currentTarget.getBoundingClientRect();
    return 1+Math.round(Math.max(0,Math.min(1,(e.clientX-box.left)/box.width))*(total-1));
  }
  function clear(){drag.current=null;preview(null)}
  function confirm(n:number){clear();if(n!==page)jump(n)}
  return <div className="reading-rail" onMouseUp={e=>e.stopPropagation()}>
    <div className="rail-track" role="slider" tabIndex={0} aria-label="阅读进度" aria-valuemin={1} aria-valuemax={total}
      aria-valuenow={current} aria-valuetext={'第 '+current+' 页，共 '+total+' 页'} aria-description="左右预览，回车跳转，Esc 取消"
      onPointerMove={e=>{if(drag.current===e.pointerId||(!e.buttons&&drag.current===null))preview(locate(e))}}
      onPointerLeave={()=>{if(drag.current===null)preview(null)}}
      onPointerDown={e=>{
        if(e.button!==0||drag.current!==null)return;
        e.currentTarget.focus({preventScroll:true});e.currentTarget.setPointerCapture(e.pointerId);
        drag.current=e.pointerId;preview(locate(e));
      }}
      onPointerUp={e=>{if(drag.current===e.pointerId)confirm(locate(e))}}
      onLostPointerCapture={e=>{if(drag.current===e.pointerId)clear()}}
      onPointerCancel={clear} onBlur={clear}
      onKeyDown={e=>{
        if(e.altKey||e.ctrlKey||e.metaKey||e.nativeEvent.isComposing)return;
        const delta=e.shiftKey?10:1;
        switch(e.key){
          case 'ArrowLeft':case 'ArrowDown':preview(Math.max(1,current-delta));break;
          case 'ArrowRight':case 'ArrowUp':preview(Math.min(total,current+delta));break;
          case 'Home':preview(1);break;
          case 'End':preview(total);break;
          case 'Enter':case ' ':confirm(current);break;
          case 'Escape':if(target===null)return;clear();break;
          default:return;
        }
        e.preventDefault();e.stopPropagation();
      }}>
      <div className="rail-line"><div style={{width:offset(page)}}/>{markers}{target!==null&&<i className="rail-cursor" style={{left:offset(target)}}/>}<i className="rail-thumb" style={{left:offset(page)}}/></div>
      {target!==null&&<div className="rail-peek" style={{left:'clamp(96px,'+offset(target)+',100% - 96px)'}}>
        <Thumbnail key={target} pdf={pdf} n={target}/>
        <strong>第 {target} 页 · {Math.round(target/total*100)}%</strong>
        {heading&&<span>{heading.text.slice(0,100)}</span>}
        {mark&&<b>★ {mark.text||'书签'}</b>}
        {counts.has(target)&&<span>{counts.get(target)} 条笔记</span>}
      </div>}
    </div>
    <span title="橙色为书签，绿色为笔记。拖动预览，松开跳转">{page} / {total}</span>
  </div>;
}
