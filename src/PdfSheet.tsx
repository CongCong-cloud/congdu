import {ImageSelection} from './ImageSelection';
import {useEffect,useRef,useState} from 'react';
import type {PDFDocumentProxy,RenderTask} from 'pdfjs-dist';
import {pdfjs,readPdfText} from './pdf';
import {noteTurnId,type Block,type Note,type HighlightSpan} from './types';
import {pdfSourceRects} from './pdf-source-range';
import {locateQuote} from '../electron/highlight-anchors.mjs';
import {QuestionLink,type QuestionLinks} from './QuestionMarkers';
import {InkCanvas,type InkStroke} from './InkCanvas';

/** 单页渲染：画布 + 文本层 + 段落区域 + 高亮 + 涂改。连续滚动时由 PdfDocument 逐页挂载。 */
export function PdfSheet({ratios,docId,pdf,page,zoom,width,blocks,notes,selected,highlightColors={},manualHighlights=[],inkStrokes=[],inkActive=false,inkColor='#e0483d',inkWidth=3,onInkCommit,onSelect,label=true,questions,onQuestion}:QuestionLinks&{
  ratios:Map<number,number>;docId:string;pdf:PDFDocumentProxy;page:number;zoom:number;width:number;blocks:Block[];notes:Note[];selected:string|null;
  highlightColors?:Record<string,string>;manualHighlights?:HighlightSpan[];
  inkStrokes?:InkStroke[];inkActive?:boolean;inkColor?:string;inkWidth?:number;onInkCommit?:(stroke:{points:[number,number][];color:string;width:number;page?:number})=>void;
  onSelect:(block:Block,quote?:string)=>void;label?:boolean;
}){
  const canvas=useRef<HTMLCanvasElement>(null),textLayer=useRef<HTMLDivElement>(null);
  const [size,setSize]=useState(()=>({width:width*zoom,height:width*zoom*(ratios.get(page)??1.414)}));
  const [error,setError]=useState('');
  const [textReady,setTextReady]=useState(0);
  const [questionRects,setQuestionRects]=useState<{id:string;rect:number[]}[]>([]);
  const [projectedHighlights,setProjectedHighlights]=useState<{rect:number[];color?:string}[]>([]);
  useEffect(()=>{
    const layer=textLayer.current,box=layer?.getBoundingClientRect();
    const project=(source:NonNullable<HighlightSpan['sources']>[number])=>
      layer&&box?pdfSourceRects(layer,box,blocks.find(b=>b.id===source.blockId),source):[];
    setProjectedHighlights(manualHighlights.flatMap(span=>
      (span.sources??[]).filter(source=>source.page===page).flatMap(source=>project(source).map(rect=>({rect,color:span.color})))));
    const anchors=questions?.filter(({anchor})=>anchor.page===page&&anchor.target==='source')??[];
    const nodes:{node:Text;start:number}[]=[];
    let text='';
    if(layer&&box?.width&&box.height&&anchors.some(({anchor})=>!anchor.rect)){
      const walker=document.createTreeWalker(layer,NodeFilter.SHOW_TEXT);
      for(let n=walker.nextNode();n;n=walker.nextNode()){
        const node=n as Text;
        if(text&&!text.endsWith(' ')&&!node.data.startsWith(' '))text+=' ';
        nodes.push({node,start:text.length});
        text+=node.data;
      }
    }
    setQuestionRects(anchors.flatMap(({id,anchor})=>{
      if(anchor.rect)return [{id,rect:anchor.rect}];
      const source=anchor.sources?.at(-1);
      if(source){const rect=project(source).at(-1);return rect?[{id,rect}]:[];}
      const hit=locateQuote(text,anchor.quote);
      if(!box||!hit||locateQuote(text.slice(hit.end),anchor.quote))return [];
      const last=nodes.find(({node,start})=>hit.end>start&&hit.end<=start+node.length);
      if(!last)return [];
      const range=document.createRange(),end=hit.end-last.start;
      range.setStart(last.node,end-1);range.setEnd(last.node,end);
      const rect=range.getBoundingClientRect();
      return [{id,rect:[(rect.left-box.left)/box.width,(rect.top-box.top)/box.height,rect.width/box.width,rect.height/box.height]}];
    }));
  },[page,questions,textReady,manualHighlights,blocks]);
  useEffect(()=>{
    let cancelled=false,render:RenderTask|undefined,layer:InstanceType<typeof pdfjs.TextLayer>|undefined;
    (async()=>{try{
      const p=await pdf.getPage(page);if(cancelled)return;
      const base=p.getViewport({scale:1});const viewport=p.getViewport({scale:width/base.width*zoom});
      ratios.set(page,base.height/base.width);
      setSize({width:viewport.width,height:viewport.height});
      const c=canvas.current,container=textLayer.current;
      if(!c||!container)return;
      const ratio=Math.min(window.devicePixelRatio||1,2);
      c.width=Math.floor(viewport.width*ratio);c.height=Math.floor(viewport.height*ratio);
      c.style.width=viewport.width+'px';c.style.height=viewport.height+'px';
      container.replaceChildren();
      container.style.setProperty('--scale-factor',String(viewport.scale));
      container.style.setProperty('--total-scale-factor',String(viewport.scale*viewport.userUnit));
      const content=await readPdfText(p,pdf);if(cancelled)return;
      render=p.render({canvas:c,canvasContext:c.getContext('2d')!,viewport,transform:ratio===1?undefined:[ratio,0,0,ratio,0,0]});
      layer=new pdfjs.TextLayer({textContentSource:content,container,viewport});
      await Promise.all([render.promise,layer.render()]);
      if(!cancelled){setError('');setTextReady(version=>version+1);}
    }catch(e){if(!cancelled&&!(e instanceof Error&&e.name==='RenderingCancelledException'))setError(e instanceof Error?e.message:'页面显示失败。');}})();
    return()=>{cancelled=true;render?.cancel();layer?.cancel();};
  },[pdf,page,width,zoom]);
  const markerPositions=new Map<string,number>();
  function selectText(){
    const selection=window.getSelection();const quote=selection?.toString().trim();
    if(!quote||!selection?.rangeCount||!textLayer.current)return;
    const bounds=selection.getRangeAt(0).getBoundingClientRect();const box=textLayer.current.getBoundingClientRect();
    if(!box.width||!box.height)return;
    const centerX=(bounds.left+bounds.width/2-box.left)/box.width,centerY=(bounds.top+bounds.height/2-box.top)/box.height;
    const b=blocks.find(b=>centerX>=b.bbox[0]-.02&&centerX<=b.bbox[0]+b.bbox[2]+.02&&centerY>=b.bbox[1]-.02&&centerY<=b.bbox[1]+b.bbox[3]+.02)??blocks[0];
    if(b)onSelect(b,quote.slice(0,16000));
  }
  return <div className="pdf-sheet" style={{width:size.width||undefined,height:size.height||undefined}} onMouseUp={selectText} data-page-number={page}>
    {error&&<div className="inline-error">{error}</div>}
    <canvas ref={canvas}/><div className="textLayer" ref={textLayer}/>
    <div className="region-layer">{blocks.map(b=>{
      const marked=notes.some(n=>!noteTurnId(n)&&!n.needs_review&&(n.block_id===b.id||(n.page===b.page&&n.quote&&b.text.includes(n.quote))));
      const tone=highlightColors[b.id];
      return <button key={b.id} data-source-block-id={b.id} className={`block-region ${selected===b.id?'selected':''} ${marked?'marked':''}`} style={{left:b.bbox[0]*100+'%',top:b.bbox[1]*100+'%',width:b.bbox[2]*100+'%',height:b.bbox[3]*100+'%',...(tone?{background:tone+'88'}:{})}} aria-label={`选择段落：${b.text.slice(0,40)}`} onClick={()=>onSelect(b)}><span>选择段落</span></button>;
    })}</div>
    <div className="pdf-manual-highlights" aria-hidden="true">{[...manualHighlights.flatMap(span=>(span.rects??[]).map(rect=>({rect,color:span.color}))),...projectedHighlights].map(({rect:r,color},i)=><span key={i} className="pdf-manual-highlight" style={{left:r[0]*100+'%',top:r[1]*100+'%',width:r[2]*100+'%',height:r[3]*100+'%',background:color??'#ffe58a'}}/>)}</div>
    {onQuestion&&!inkActive&&<div className="pdf-qa-layer">{questionRects.map(({id,rect})=>{
      const left=Math.max(0,Math.min(98,(rect[0]+rect[2])*100));
      const top=Math.max(0,rect[1]*100);
      const location=`${left.toFixed(2)}:${top.toFixed(2)}`;
      const count=markerPositions.get(location)??0;
      markerPositions.set(location,count+1);
      return <QuestionLink key={id} id={id} onQuestion={onQuestion} style={{
        left:`calc(${left}% ${left>85?'-':'+'} ${count*19}px)`,top:top+'%'
      }}/>;
    })}</div>}
    <InkCanvas strokes={inkStrokes} active={inkActive} color={inkColor} width={inkWidth} onCommit={stroke=>onInkCommit?.({...stroke,page})} className="pdf-ink"/>
    <ImageSelection surface={canvas} docId={docId} disabled={inkActive}/>
    {label&&<p className="page-caption">第 {page} 页 · 可拖选文字，或点击段落左侧标记</p>}
  </div>;
}
