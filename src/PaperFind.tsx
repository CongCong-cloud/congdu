import {useEffect,useRef,useState} from 'react';
import type {PDFDocumentProxy} from 'pdfjs-dist';
import {compact,indexes,ranges,markSearchTarget} from './paper-find.mjs';
import {readPdfText} from './pdf';
import {revealPublicationTarget} from './publication-notes.mjs';
import './reading-log.css';

type Match={page:number,ordinal:number};
const pagesByPdf=new WeakMap<PDFDocumentProxy,Map<number,Promise<string>>>();
function pageText(pdf:PDFDocumentProxy,n:number){
  let cache=pagesByPdf.get(pdf);
  if(!cache){cache=new Map();pagesByPdf.set(pdf,cache);}
  let pending=cache.get(n);
  if(!pending){
    pending=pdf.getPage(n).then(sheet=>readPdfText(sheet,pdf))
      .then(text=>String(compact(text.items.map(i=>'str' in i?i.str:'').join(''))))
      .catch(err=>{cache.delete(n);throw err});
    cache.set(n,pending);
  }
  return pending;
}
const keys=['paper-results','paper-current'];
function clear(){for(const k of keys)CSS.highlights.delete(k);}
function groups(root:HTMLElement,mode:string){
  const pages=new Map<number,HTMLElement[]>();
  const pdf=mode==='pdf';
  for(const n of root.querySelectorAll<HTMLElement>(pdf?'.pdf-page-slot .textLayer':'.reflow-block>p,.reflow-block>.inline-translation>p,.figure-caption-text')){
    const page=Number(n.closest(pdf?'[data-page-number]':'[data-page]')?.getAttribute(pdf?'data-page-number':'data-page'));
    if(page){if(!pages.has(page))pages.set(page,[]);pages.get(page)!.push(n);}
  }
  return pages;
}
export function PaperFind({pdf,mode,language,area,go,close}:{pdf:PDFDocumentProxy,mode:string,language:string,area:React.RefObject<HTMLDivElement|null>,go:(n:number)=>void,close:()=>void}){
  const [value,setValue]=useState(''),[hits,setHits]=useState<Match[]>([]),[index,select]=useState(0);
  const [repeat,again]=useState(0);
  const [status,report]=useState(''),[locating,setLocating]=useState(false);

  const needle=compact(value),hit=hits[index],jump=useRef(go);
  jump.current=go;
  useEffect(()=>{
    const root=area.current;
    clear();select(0);setHits([]);report('');setLocating(false);
    if(!root||!needle)return;
    let alive=true;
    const timer=setTimeout(async()=>{
      const results:Match[]=[];
      let failed=0;
      if(mode==='pdf'){
        for(let n=1;n<=pdf.numPages&&alive;n++){
          if(n===1||n%10===0)report('查找中 '+n+' / '+pdf.numPages);
          try{
            const text=await pageText(pdf,n);
            if(!alive)return;
            const offsets=indexes(text,needle);
            const before=results.length;
            offsets.forEach((_:number,ordinal:number)=>results.push({page:n,ordinal}));
            if(results.length&&(!before||n%20===0))setHits(results.slice());
            if(n%40===0)await new Promise(resolve=>setTimeout(resolve,0));
          }catch{failed++;}
        }
      }else{
        for(const [page,items] of groups(root,mode)){
          let ordinal=0;
          for(const item of items)for(const _ of ranges(item,needle))results.push({page,ordinal:ordinal++});
        }
      }
      if(!alive)return;
      report((results.length?'':'未找到')+(failed?' · '+failed+' 页未能读取':''));
      setHits(results);
    },180);
    return()=>{alive=false;clearTimeout(timer);clear();};
  },[needle,pdf,mode,area]);
  useEffect(()=>{
    const root=area.current;
    if(!root||!hit||!needle)return;
    let frame=0,located=false;
    let marked:Element|null=null;
    setLocating(true);
    jump.current(hit.page);
    const paint=()=>{
      const all:Range[]=[];let target:Range|undefined;
      for(const [n,nodes] of groups(root,mode)){
        const list:Range[]=nodes.flatMap(item=>ranges(item,needle));
        if(n===hit.page)target=list[hit.ordinal];
        all.push(...list);
      }
      clear();
      const highlight=new Highlight();
      for(const range of all)if(range!==target)highlight.add(range);
      CSS.highlights.set(keys[0],highlight);
      marked=markSearchTarget(marked,mode==='reflow'?target?.startContainer.parentElement:null);
      if(!target)return;
      // Search enumerates hidden notes too. Open only the chosen hit, then
      // wait until its geometry is visible before drawing/scrolling. An
      // explicit manual collapse after location is respected until navigation.
      if(!located&&mode==='reflow'&&revealPublicationTarget(target.startContainer.parentElement)){schedule();return;}
      CSS.highlights.set(keys[1],new Highlight(target));
      if(!located){
        const rect=target.getBoundingClientRect(),scroll=root.querySelector<HTMLElement>('.pdf-scroll,.reflow-scroll');
        if(!rect.height||!scroll)return;
        const parent=target.startContainer.parentElement?.closest(mode==='pdf'?'.pdf-page-slot':'[data-page]');
        const top=parent?.getBoundingClientRect().top??rect.top;
        scroll.scrollTop+=Math.max(top-10,rect.top-scroll.clientHeight*.34)-scroll.getBoundingClientRect().top;
        if(rect.right>scroll.getBoundingClientRect().right||rect.left<scroll.getBoundingClientRect().left)
          scroll.scrollLeft+=rect.left-scroll.getBoundingClientRect().left-scroll.clientWidth*.25;
        located=true;setLocating(false);
      }
    };
    const schedule=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(paint);};
    const observer=new MutationObserver(schedule);
    observer.observe(root,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['open']});schedule();
    return()=>{observer.disconnect();cancelAnimationFrame(frame);markSearchTarget(marked,null);clear();};
  },[hit,mode,needle,area,repeat,language]);
  function move(delta:number){if(hits.length===1)again(n=>n+1);else if(hits.length)select(i=>(i+delta+hits.length)%hits.length);}
  return <div className="paper-find" role="search" aria-label="文内查找">
    <input autoFocus type="search" aria-label="文内关键词" placeholder={mode==='pdf'?'搜索 PDF 文字层':'搜索重排正文和译文'} value={value} onChange={e=>setValue(e.target.value)}
      onKeyDown={e=>{if(e.nativeEvent.isComposing)return;if(e.key==='Escape'){e.preventDefault();close();}if(e.key==='Enter'){e.preventDefault();move(e.shiftKey?-1:1);}}}/>
    <span role="status">{hit?((index+1)+' / '+hits.length+' · 第 '+hit.page+' 页'+(locating?' · 等待文字层':'')):''}{hit&&status?' · ':''}{status}</span>
    <button disabled={!hit} onClick={()=>move(-1)}>上一处</button><button disabled={!hit} onClick={()=>move(1)}>下一处</button>
    <button onClick={close} aria-label="关闭文内查找">×</button>
  </div>;
}
