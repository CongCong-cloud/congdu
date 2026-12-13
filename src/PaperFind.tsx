import {useEffect,useRef,useState} from 'react';
import type {PDFDocumentProxy} from 'pdfjs-dist';
import {compact,indexes,ranges} from './paper-find.mjs';
import './reading-log.css';

type Match={page:number,ordinal:number};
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
export function PaperFind({pdf,mode,area,go,close}:{pdf:PDFDocumentProxy,mode:string,area:React.RefObject<HTMLDivElement|null>,go:(n:number)=>void,close:()=>void}){
  const [value,setValue]=useState(''),[hits,setHits]=useState<Match[]>([]),[index,select]=useState(0);
  const [repeat,again]=useState(0);
  const [status,report]=useState(''),[locating,setLocating]=useState(false);
  const cache=useRef(new Map<number,string>());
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
            if(!cache.current.has(n)){
              const sheet=await pdf.getPage(n);
              if(!alive)return;
              const text=await sheet.getTextContent();
              if(!alive)return;
              cache.current.set(n,compact(text.items.map(i=>'str' in i?i.str:'').join('')));
            }
            const offsets=indexes(cache.current.get(n),needle);
            offsets.forEach((_:number,ordinal:number)=>results.push({page:n,ordinal}));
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
      if(!target)return;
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
    observer.observe(root,{subtree:true,childList:true,characterData:true});schedule();
    return()=>{observer.disconnect();cancelAnimationFrame(frame);clear();};
  },[hit,mode,needle,area,repeat]);
  function move(delta:number){if(hits.length===1)again(n=>n+1);else if(hits.length)select(i=>(i+delta+hits.length)%hits.length);}
  return <div className="paper-find" role="search" aria-label="文内查找">
    <input autoFocus type="search" aria-label="文内关键词" placeholder={mode==='pdf'?'搜索 PDF 文字层':'搜索重排正文和译文'} value={value} onChange={e=>setValue(e.target.value)}
      onKeyDown={e=>{if(e.nativeEvent.isComposing)return;if(e.key==='Escape'){e.preventDefault();close();}if(e.key==='Enter'){e.preventDefault();move(e.shiftKey?-1:1);}}}/>
    <span role="status">{hit?((index+1)+' / '+hits.length+' · 第 '+hit.page+' 页'+(locating?' · 等待文字层':'')):''}{status}</span>
    <button disabled={!hit} onClick={()=>move(-1)}>上一处</button><button disabled={!hit} onClick={()=>move(1)}>下一处</button>
    <button onClick={close} aria-label="关闭文内查找">×</button>
  </div>;
}
