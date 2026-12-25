import {loadPdf} from './pdf';
import type {Paper} from './types';
import {figureLinks} from './desk-index.mjs';
import {figureMentions} from './figure-study.mjs';
import {useMemo} from 'react';
import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {ChevronLeft,ChevronRight,Minus,Plus,X,ExternalLink} from 'lucide-react';
import type {PDFDocumentProxy,RenderTask} from 'pdfjs-dist';
import {api,type Block} from './types';
import './figure-viewer.css';

type Props={docId:string,blocks:Block[],items:Block[],initial:number,pdf:PDFDocumentProxy|null,translations:Record<string,string>,close:()=>void,original:(b:Block)=>void};
export function FigureViewer(props:Props){
  const dialog=useRef<HTMLDialogElement>(null);
  const [papers,setPapers]=useState<Paper[]>([]),[other,compare]=useState('');
  const [error,warn]=useState('');
  useEffect(()=>{
    const node=dialog.current;
    node?.showModal();node?.querySelector<HTMLElement>('.figure-pane')?.focus();
    api<Paper[]>('list').then(setPapers).catch(()=>warn('无法读取文献列表'));
    return()=>node?.close();
  },[]);
  const title=papers.find(p=>p.id===props.docId)?.title||'当前文献';
  return createPortal(<dialog ref={dialog} className="figure-viewer" aria-label="图表查看器" onCancel={props.close}>
    <header><strong title={title}>{title}</strong>
      <select aria-label="对照文献" value={other} onChange={e=>compare(e.target.value)}>
        <option value="">单图查看 · 选择对照文献</option>
        {papers.filter(p=>p.id!==props.docId).map(p=><option key={p.id} value={p.id}>{p.title}</option>)}
      </select>{error}
      <button aria-label="关闭图表查看器" onClick={props.close}><X/></button>
    </header>
    <div className="figure-panes">
      <Pane {...props} title={title}/>
      {other&&<Comparison key={other} id={other} title={papers.find(p=>p.id===other)?.title||'对照文献'}/>}
    </div>
  </dialog>,document.body);
}

export function Comparison({id,title,figureId,open}:{id:string,title:string,figureId?:string,open?:(id:string,page:number)=>void}){
  const [content,ready]=useState<Props|null>(null),[message,report]=useState('读取对照图表…');
  useEffect(()=>{
    let live=true,loading:ReturnType<typeof loadPdf>|undefined;
    async function read(){
      const blocks=await api<Block[]>('blocks',id);
      const items=blocks.filter(b=>!b.repeat&&['table','figure'].includes(b.kind));
      if(!live)return;
      if(!items.length){report('未找到已解析的图表，请先在该文献中打开重排。');return}
      const initial=figureId?items.findIndex(b=>b.id===figureId):0;
      if(initial<0){report('此图表已变更，请返回收藏列表刷新。');return}
      const translations=await api<Record<string,string>>('cachedTranslations',id).catch(()=>({}));
      let pdf:PDFDocumentProxy|null=null;
      if(items.some(b=>b.kind==='table')){
        try{
          const bytes=await api<Uint8Array>('readPdf',id);
          if(!live)return;
          loading=loadPdf(bytes);pdf=await loading.promise;
        }catch{/* Cached images remain available if the source PDF was moved. */}
      }
      if(live)ready({items,blocks,docId:id,initial,pdf,translations,close:()=>{},original:()=>{}});
    }
    read().catch(()=>{if(live)report('无法读取对照文献')});
    return()=>{live=false;void loading?.destroy().catch(()=>{})};
  },[id,figureId]);
  return content?<Pane {...content} title={title} secondary={!open} original={b=>open?.(id,b.page)}/>:<div role="status">{message}</div>;
}

export function Pane({docId,blocks,items,initial,pdf,translations,close,original,title,secondary,compact=false,selectedIndex,onIndex,onMention,onExpand}:Props&{title:string,secondary?:boolean;compact?:boolean;selectedIndex?:number;onIndex?:(i:number)=>void;onMention?:(b:Block)=>void;onExpand?:()=>void}){
  const stage=useRef<HTMLDivElement>(null),canvas=useRef<HTMLCanvasElement>(null),foot=useRef<HTMLElement>(null);
  const [internalIndex,select]=useState(initial),[zoom,setZoom]=useState(1),[status,report]=useState('载入中…');
  const index=selectedIndex??internalIndex;
  const drag=useRef<{x:number,y:number}|null>(null);
  const block=items[index];
  const storage='congdu.figureTags.'+docId;
  function readTags():Record<string,string>{
    try{return JSON.parse(localStorage.getItem(storage)||'{}')||{}}catch{return {}}
  }
  const [tags,update]=useState(readTags);
  useEffect(()=>{
    const sync=()=>update(readTags());
    window.addEventListener('figure-tags',sync);
    return()=>window.removeEventListener('figure-tags',sync);
  },[storage]);
  const [ocr,setOcr]=useState<Record<string,string>>({});
  const mentions=useMemo(()=>{
    if(compact&&block)return figureMentions(blocks,items,block.id) as Block[];
    const links=figureLinks(items);
    return blocks.filter(b=>!['figure','table'].includes(b.kind)&&links(b.text).some(link=>link.index===index));
  },[blocks,items,index,compact,block]);
  async function recognize(){
    const c=canvas.current;if(!c)return;
    const copy=document.createElement('canvas'),scale=Math.min(1,2000/Math.max(c.width,c.height));
    copy.width=Math.round(c.width*scale);copy.height=Math.round(c.height*scale);
    copy.getContext('2d')!.drawImage(c,0,0,copy.width,copy.height);
    const write=(text:string)=>setOcr(prev=>({...prev,[block.id]:text}));
    write('识别中…');
    try{const result=await api<{text:string}>('recognizeImage',{docId,dataUrl:copy.toDataURL()});write(result.text||'未识别到文字')}
    catch(err){write(String(err))}
  }
  function download(){
    const c=canvas.current;if(!c)return;
    const html=document.implementation.createHTMLDocument(title);
    const image=html.createElement('img');image.src=c.toDataURL();image.style.maxWidth='100%';
    html.body.append(image);
    for(const text of [block.caption,translations[block.id],title+' · 第 '+block.page+' 页']){
      if(text){const p=html.createElement('p');p.textContent=text;html.body.append(p)}
    }
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob(['<!doctype html><meta charset="utf-8">',html.documentElement.outerHTML],{type:'text/html'}));
    a.download='聪读-第'+block.page+'页-图表'+(index+1)+'.html';a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  }
  useEffect(()=>{
    const target=canvas.current,host=stage.current;
    if(!block||!target||!host)return;
    let live=true,task:RenderTask|undefined;
    setZoom(1);report('载入中…');host.scrollTo(0,0);if(compact)foot.current?.scrollTo(0,0);
    const observer=new ResizeObserver(fit);
    function fit(){
      if(!target||!host)return;
      const width=Math.min(host.clientWidth-40,(host.clientHeight-40)*target.width/target.height);
      target.style.setProperty('--fit',Math.max(1,width)+'px');
    }
    async function paint(dest:HTMLCanvasElement){
      const context=dest.getContext('2d',{alpha:false});
      if(!context)throw Error();
      if(block.kind==='figure'&&block.doc_id){
        const bytes=await api<Uint8Array>('figure',block.doc_id,block.text);
        if(!live)return;
        const bitmap=await createImageBitmap(new Blob([bytes.slice().buffer]));
        try{
          if(!live)return;
          const scale=Math.min(1,6000/Math.max(bitmap.width,bitmap.height),Math.sqrt(16000000/(bitmap.width*bitmap.height)));
          dest.width=Math.max(1,Math.round(bitmap.width*scale));dest.height=Math.max(1,Math.round(bitmap.height*scale));
          context.fillStyle='white';context.fillRect(0,0,dest.width,dest.height);
          context.drawImage(bitmap,0,0,dest.width,dest.height);
        }finally{bitmap.close();}
      }else{
        if(!pdf)throw Error();
        const sheet=await pdf.getPage(block.page);
        if(!live)return;
        const [x,y,w,h]=block.bbox,base=sheet.getViewport({scale:1});
        const width=w*base.width,height=h*base.height;
        if(!(width>0&&height>0))throw Error();
        const scale=Math.min(6,6000/Math.max(width,height),Math.sqrt(16000000/(width*height)));
        const viewport=sheet.getViewport({scale});
        dest.width=Math.ceil(width*scale);dest.height=Math.ceil(height*scale);
        task=sheet.render({canvas:dest,canvasContext:context,viewport,transform:[1,0,0,1,-x*viewport.width,-y*viewport.height]});
        await task.promise;
      }
      if(live){fit();observer.observe(stage.current!);report('');}
    }
    paint(target).catch(()=>{if(live)report('未能加载图表，可前往原页核对。');});
    return()=>{live=false;observer.disconnect();task?.cancel();};
  },[block,pdf]);
  function change(next:number){
    if(next>=0&&next<items.length&&next!==index){report('载入中…');if(onIndex)onIndex(next);else select(next);}
  }
  function magnify(delta:number){
    const next=delta===0?1:Math.min(5,Math.max(.5,zoom+delta));
    const host=stage.current,el=canvas.current;
    if(!host||!el)return;
    const box=el.getBoundingClientRect(),outer=host.getBoundingClientRect();
    const x=(outer.left+host.clientWidth/2-box.left)/box.width,y=(outer.top+host.clientHeight/2-box.top)/box.height;
    setZoom(next);
    requestAnimationFrame(()=>{
      const rect=el.getBoundingClientRect();
      host.scrollBy(rect.left+x*rect.width-outer.left-host.clientWidth/2,rect.top+y*rect.height-outer.top-host.clientHeight/2);
    });
  }
  if(!block)return null;
  return <section className="figure-pane" tabIndex={0} autoFocus={!secondary&&!compact}
    onKeyDown={e=>{
      if(e.target instanceof HTMLSelectElement)return;
      if(e.key==='ArrowLeft')change(index-1);
      else if(e.key==='ArrowRight')change(index+1);
      else if(e.key==='+'||e.key==='=')magnify(.25);
      else if(e.key==='-')magnify(-.25);
      else if(e.key==='0')magnify(0);else return;
      e.preventDefault();
    }}>
    <header>
      <button aria-label="上一图表" disabled={index===0} onClick={()=>change(index-1)}><ChevronLeft/></button>
      <strong>{index+1} / {items.length}</strong>
      <button aria-label="下一图表" disabled={index===items.length-1} onClick={()=>change(index+1)}><ChevronRight/></button>
      <span>第 {block.page} 页</span>
      <div className="figure-magnify">
        <button aria-label="缩小图表" disabled={!!status||zoom<=.5} onClick={()=>magnify(-.25)}><Minus/></button>
        <button aria-label="适应窗口" disabled={!!status} title="适应窗口 (0)" onClick={()=>magnify(0)}>{zoom*100}%</button>
        <button aria-label="放大图表" disabled={!!status||zoom>=5} onClick={()=>magnify(.25)}><Plus/></button>
      </div>
      {!secondary&&<button onClick={()=>{if(!compact)close();original(block);}}><ExternalLink/>查看原页</button>}
    </header>
    <header>
      <select aria-label="选择图表" value={index} onChange={e=>change(+e.target.value)}>
        {items.map((b,i)=><option key={b.id} value={i}>{tags[b.id]?'★ '+tags[b.id]+' · ':''}{i+1}. {b.caption||'第 '+b.page+' 页'}</option>)}
      </select>
      <select aria-label="图表收藏分类" value={tags[block.id]||''} onChange={e=>{
        const next=readTags();
        if(e.target.value)next[block.id]=e.target.value;else delete next[block.id];
        try{if(Object.keys(next).length)localStorage.setItem(storage,JSON.stringify(next));else localStorage.removeItem(storage);
          window.dispatchEvent(new Event('figure-tags'))}catch{setOcr({...ocr,[block.id]:'无法保存分类'})}
      }}>
        <option value="">☆ 收藏</option>{['重点','方法','结果','待核对'].map(t=><option key={t} value={t}>★ {t}</option>)}
      </select>
      <button disabled={!!status||ocr[block.id]==='识别中…'} onClick={recognize}>识别文字</button>
      <button disabled={!!status} onClick={download}>导出图文</button>{compact&&<button onClick={onExpand}>大图对照</button>}
    </header>
    <div className="figure-stage" ref={stage}
      onPointerDown={e=>{if(e.button!==0)return;e.currentTarget.setPointerCapture(e.pointerId);drag.current={x:e.clientX,y:e.clientY};}}
      onLostPointerCapture={()=>{drag.current=null;}}
      onPointerMove={e=>{const d=drag.current;if(d){e.currentTarget.scrollBy(d.x-e.clientX,d.y-e.clientY);d.x=e.clientX;d.y=e.clientY;}}}>
      {status&&<span role="status">{status}</span>}
      <canvas key={block.id} ref={canvas} aria-label="图表原图" style={{width:'calc(var(--fit) * '+zoom+')',visibility:status?'hidden':'visible'}}/>
    </div>
    <footer ref={foot}>
      <div><strong>{compact?'原文':title+' · '}{block.kind==='figure'?'图注':'表题'}</strong><p data-caption-original>{block.caption||'暂无题注'}</p>
        {ocr[block.id]&&<p role="status">{ocr[block.id]}</p>}
        {!compact&&!!mentions.length&&<details><summary>正文提及 {mentions.length} 处</summary>
          {mentions.map(b=><p key={b.id}>第 {b.page} 页 · {b.text}{!secondary&&<button onClick={()=>{close();original(b)}}>定位原页</button>}</p>)}
        </details>}
      </div>
      {translations[block.id]?<div className={compact?'dock-caption-translation':undefined}><strong>{compact?'已缓存译文':'译文'}</strong><p data-caption-translation>{translations[block.id]}</p></div>:compact&&<p className="dock-local-note">暂无缓存译文。可在正文手动翻译；本窗不会自动翻译。</p>}
      {compact&&<><p className="dock-local-note">图窗开启时暂停自动翻译，关闭恢复；可继续手动翻译。</p>{!!mentions.length&&<details><summary>正文提及 {mentions.length} 处</summary>{mentions.map(b=><p key={b.id}>第 {b.page} 页 · {b.text}<button onClick={()=>onMention?.(b)}>定位正文</button></p>)}</details>}</>}
    </footer>
  </section>;
}
