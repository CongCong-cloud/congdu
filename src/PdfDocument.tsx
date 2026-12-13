import {useEffect,useMemo,useRef,useState} from 'react';
import type {PDFDocumentProxy} from 'pdfjs-dist';
import type {Block,Note,HighlightSpan} from './types';
import type {QuestionLinks} from './QuestionMarkers';
import {PdfSheet} from './PdfSheet';
import type {InkStroke} from './InkCanvas';

/**
 * 原版连续滚动：整篇 PDF 竖向排列，滚到哪页就加载哪页；
 * 顶部页码跟随滚动更新，点页码/上下页会滚到对应页。
 */
export function PdfDocument({docId,pdf,page,zoom,blocks,notes,selected,highlightColors={},manualHighlights=[],inkStrokes=[],inkActive=false,inkColor='#e0483d',inkWidth=3,onInkCommit,onSelect,questions,onQuestion}:QuestionLinks&{
  docId:string;pdf:PDFDocumentProxy;page:number;zoom:number;blocks:Block[];notes:Note[];selected:string|null;
  highlightColors?:Record<string,string>;manualHighlights?:HighlightSpan[];
  inkStrokes?:InkStroke[];inkActive?:boolean;inkColor?:string;inkWidth?:number;
  onInkCommit?:(stroke:{points:[number,number][];color:string;width:number;page?:number})=>void;
  onSelect:(block:Block,quote?:string)=>void;
}){
  const outer=useRef<HTMLDivElement>(null);
  const slots=useRef<Map<number,HTMLDivElement>>(new Map());
  const [width,setWidth]=useState(700);
  const [mounted,setMounted]=useState<Set<number>>(()=>new Set([page]));
  const ratios=useRef(new Map<number,number>());
  const total=pdf.numPages;
  const pages=useMemo(()=>Array.from({length:total},(_,index)=>index+1),[total]);
  const blocksByPage=useMemo(()=>{
    const map=new Map<number,Block[]>();
    for(const block of blocks){const list=map.get(block.page);if(list)list.push(block);else map.set(block.page,[block]);}
    return map;
  },[blocks]);

  useEffect(()=>{
    const el=outer.current;
    if(!el)return;
    const measure=()=>setWidth(Math.max(300,el.clientWidth-56));
    measure();
    const observer=new ResizeObserver(measure);
    observer.observe(el);
    return()=>observer.disconnect();
  },[]);

  // 只挂载视口附近两屏的页面，滚动时再补。
  useEffect(()=>{
    const root=outer.current;
    if(!root)return;
    const observer=new IntersectionObserver(entries=>{
      setMounted(previous=>{
        let next=previous;
        for(const entry of entries){
          const number=Number((entry.target as HTMLElement).dataset.pageNumber);
          if(!Number.isFinite(number)||next.has(number)===entry.isIntersecting)continue;
          if(next===previous)next=new Set(previous);
          if(entry.isIntersecting)next.add(number);
          else next.delete(number);
        }
        return next;
      });
    },{root,rootMargin:'900px 0px'});
    for(const el of slots.current.values())observer.observe(el);
    return()=>observer.disconnect();
  },[pages.length,width]);

  return <div className="pdf-scroll pdf-continuous" ref={outer}>
    <div className="pdf-pages">
      {pages.map(number=><div key={number} className="pdf-page-slot" data-page-number={number} ref={el=>{
        if(el){slots.current.set(number,el);}
        else slots.current.delete(number);
      }}>
        {mounted.has(number)||number===page?<PdfSheet ratios={ratios.current} questions={questions} onQuestion={onQuestion} docId={docId} pdf={pdf} page={number} zoom={zoom} width={width} blocks={blocksByPage.get(number)??[]} notes={notes} selected={selected} highlightColors={highlightColors} manualHighlights={manualHighlights.filter(span=>span.sources?.length?span.sources.some(source=>source.page===number):span.page===number)} inkStrokes={inkStrokes.filter(stroke=>stroke.page===number)} inkActive={inkActive} inkColor={inkColor} inkWidth={inkWidth} onInkCommit={onInkCommit} onSelect={onSelect} label={number===1}/>:<div className="pdf-page-placeholder" style={{width:width*zoom,height:width*zoom*(ratios.current.get(number)??1.414)}}><span>第 {number} 页</span></div>}
      </div>)}
    </div>
  </div>;
}
