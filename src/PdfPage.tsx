import {useEffect,useRef,useState} from 'react';
import type {PDFDocumentProxy,RenderTask} from 'pdfjs-dist';
import {pdfjs,readPdfText} from './pdf';
import type {Block,Note,HighlightSpan} from './types';
import {InkCanvas,type InkStroke} from './InkCanvas';

export function PdfPage({pdf,page,zoom,blocks,notes,selected,highlightColors={},manualHighlights=[],inkStrokes=[],inkActive=false,inkColor='#e0483d',inkWidth=3,onInkCommit,onSelect}:{pdf:PDFDocumentProxy;page:number;zoom:number;blocks:Block[];notes:Note[];selected:string|null;highlightColors?:Record<string,string>;manualHighlights?:HighlightSpan[];inkStrokes?:InkStroke[];inkActive?:boolean;inkColor?:string;inkWidth?:number;onInkCommit?:(stroke:Omit<InkStroke,'id'|'mode'|'page'>)=>void;onSelect:(block:Block,quote?:string)=>void}){
  const outer=useRef<HTMLDivElement>(null),canvas=useRef<HTMLCanvasElement>(null),textLayer=useRef<HTMLDivElement>(null);
  const [width,setWidth]=useState(700),[size,setSize]=useState({width:700,height:940});const [error,setError]=useState('');
  useEffect(()=>{const el=outer.current;if(!el)return;const resize=new ResizeObserver(entries=>setWidth(Math.max(300,entries[0].contentRect.width-56)));resize.observe(el);return()=>resize.disconnect();},[]);
  useEffect(()=>{
    let cancelled=false,render:RenderTask|undefined,layer:InstanceType<typeof pdfjs.TextLayer>|undefined;
    (async()=>{try{
      const p=await pdf.getPage(page);if(cancelled)return;const base=p.getViewport({scale:1});const viewport=p.getViewport({scale:width/base.width*zoom});setSize({width:viewport.width,height:viewport.height});
      const c=canvas.current!,container=textLayer.current!;const ratio=Math.min(window.devicePixelRatio||1,2);c.width=Math.floor(viewport.width*ratio);c.height=Math.floor(viewport.height*ratio);c.style.width=viewport.width+'px';c.style.height=viewport.height+'px';
      container.replaceChildren();container.style.setProperty('--scale-factor',String(viewport.scale));
      // PDF.js 5 uses this variable to size glyphs and align selection with canvas.
      container.style.setProperty('--total-scale-factor',String(viewport.scale*viewport.userUnit));
      const content=await readPdfText(p,pdf);if(cancelled)return;
      render=p.render({canvas:c,canvasContext:c.getContext('2d')!,viewport,transform:ratio===1?undefined:[ratio,0,0,ratio,0,0]});
      layer=new pdfjs.TextLayer({textContentSource:content,container,viewport});await Promise.all([render.promise,layer.render()]);setError('');
    }catch(e){if(!cancelled&&!(e instanceof Error&&e.name==='RenderingCancelledException'))setError(e instanceof Error?e.message:'页面显示失败。');}})();
    return()=>{cancelled=true;render?.cancel();layer?.cancel();};
  },[pdf,page,width,zoom]);
  function selectText(){
    const selection=window.getSelection();const quote=selection?.toString().trim();if(!quote||!selection?.rangeCount)return;
    const bounds=selection.getRangeAt(0).getBoundingClientRect();const box=textLayer.current!.getBoundingClientRect();
    const centerX=(bounds.left+bounds.width/2-box.left)/box.width,centerY=(bounds.top+bounds.height/2-box.top)/box.height;
    const b=blocks.find(b=>centerX>=b.bbox[0]-.02&&centerX<=b.bbox[0]+b.bbox[2]+.02&&centerY>=b.bbox[1]-.02&&centerY<=b.bbox[1]+b.bbox[3]+.02)??blocks[0];
    if(b)onSelect(b,quote.slice(0,16000));
  }
  return <div className="pdf-scroll" ref={outer}>
    {error&&<div className="inline-error">{error}</div>}
    <div className="pdf-sheet" style={{width:size.width,height:size.height}} onMouseUp={selectText}>
      <canvas ref={canvas}/><div className="textLayer" ref={textLayer}/>
      <div className="region-layer">{blocks.map(b=>{
        const marked=notes.some(n=>n.block_id===b.id||(n.page===b.page&&n.quote&&b.text.includes(n.quote)));
        const tone=highlightColors[b.id];
        return <button key={b.id} className={`block-region ${selected===b.id?'selected':''} ${marked?'marked':''}`} style={{left:b.bbox[0]*100+'%',top:b.bbox[1]*100+'%',width:b.bbox[2]*100+'%',height:b.bbox[3]*100+'%',...(tone?{background:tone+'88'}:{})}} aria-label={`选择段落：${b.text.slice(0,40)}`} onClick={()=>onSelect(b)}><span>选择段落</span></button>;
      })}</div>
      <div className="pdf-manual-highlights" aria-hidden="true">{manualHighlights.flatMap((span,i)=>(span.rects??[]).map((r,j)=><span key={`${i}-${j}`} className="pdf-manual-highlight" style={{left:r[0]*100+'%',top:r[1]*100+'%',width:r[2]*100+'%',height:r[3]*100+'%',background:span.color??'#ffe58a'}}/>))}</div>
      <InkCanvas strokes={inkStrokes} active={inkActive} color={inkColor} width={inkWidth} onCommit={stroke=>onInkCommit?.(stroke)} className="pdf-ink"/>
    </div>
    <p className="page-caption">第 {page} 页 · 可拖选文字，或点击段落左侧标记</p>
  </div>;
}
