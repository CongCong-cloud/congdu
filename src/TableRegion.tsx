import {useEffect,useRef,useState} from 'react';
import type {PDFDocumentProxy,RenderTask} from 'pdfjs-dist';
import type {Block} from './types';
import {ImageSelection} from './ImageSelection';

/** Keep the PDF's exact rows, superscripts and rules instead of guessing cells. */
export function TableRegion({pdf,block,onOriginal,disabled=false,equation=false}:{equation?:boolean;pdf:PDFDocumentProxy|null;block:Block;onOriginal:()=>void;disabled?:boolean}){
 const host=useRef<HTMLDivElement>(null),canvas=useRef<HTMLCanvasElement>(null);
 const [visible,setVisible]=useState(false),[error,setError]=useState('');
 useEffect(()=>{
  if(!host.current)return;
  const observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){setVisible(true);observer.disconnect();}},{root:host.current.closest('.reflow-scroll'),rootMargin:'400px'});
  observer.observe(host.current);return()=>observer.disconnect();
 },[]);
 useEffect(()=>{
  if(!pdf||!visible||!canvas.current)return;
  let alive=true,task:RenderTask|undefined;
  const render=async()=>{
   try{
    const page=await pdf.getPage(block.page);if(!alive||!canvas.current)return;
    const base=page.getViewport({scale:1}),[x,y,w,h]=block.bbox;
    const scale=Math.min(3,2400/Math.max(1,base.width*w),4000/Math.max(1,base.height*h));
    const viewport=page.getViewport({scale}),target=canvas.current;
    target.width=Math.ceil(viewport.width*w);target.height=Math.ceil(viewport.height*h);
    const context=target.getContext('2d');if(!context)throw new Error('无法绘制表格');
    task=page.render({canvas:target,canvasContext:context,viewport,transform:[1,0,0,1,-x*viewport.width,-y*viewport.height]});
    await task.promise;
   }catch(e){if(alive)setError('局部预览未加载，请查看原页。');}
  };
  render();return()=>{alive=false;task?.cancel();};
 },[pdf,block.id,visible]);
 return <div ref={host} className="table-region">
  <div className="table-region-top"><span>{equation?'原版公式 · 核对符号和上下标':'原版表格 · 保留行列和数值'}</span><button type="button" className="text-button" onClick={onOriginal}>查看原版第 {block.page} 页</button></div>
  {error?<p role="alert">{error}</p>:<div className="table-region-scroll"><div className="ocr-surface"><canvas ref={canvas} role="img" aria-label={equation?'原版公式':block.caption||'原版表格'}/><ImageSelection surface={canvas} docId={block.doc_id??''} disabled={disabled}/></div></div>}
 </div>;
}
