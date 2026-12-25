import {useEffect,useState,type RefObject} from 'react';
import {readingPercent} from './reading-assistant.mjs';
import type {ReadingMode} from './reading-position';
import './reading-assistant.css';

type Location={percent:number;page:number};
/** Independent small renderer: scroll events never update the entire reader,
 * issue IPC or write reading-position storage. Existing persistence stays intact. */
export function ReadingProgress({root,mode,total}:{root:RefObject<HTMLElement|null>;mode:ReadingMode;total:number}){
 const [position,setPosition]=useState<Location|null>(null);
 useEffect(()=>{
   const current=root.current;if(!current)return;const area:HTMLElement=current;
   let frame=0,scroller:HTMLElement|null=null,layout:HTMLElement|null=null,items:HTMLElement[]=[];
   const relevant=mode==='pdf'?'.pdf-page-slot[data-page-number]':'section[data-page]';
   const resize=new ResizeObserver(schedule);
   const child=new MutationObserver(()=>{refreshPages();schedule()});
   function refreshPages(){items=layout?Array.from(layout.querySelectorAll<HTMLElement>(relevant)):[]}
   function measure(){
     frame=0;
     if(!scroller||!items.length)return;
     const view=scroller.getBoundingClientRect();
     if(!view.height||!view.width)return;
     const top=scroller.scrollTop,max=Math.max(0,scroller.scrollHeight-scroller.clientHeight);
     const sample=view.top+Math.min(28,view.height/2);
     // Page elements are ordered in vertical reading order. Binary search
     // touches only log(n) geometry boxes for even a very long PDF.
     let low=0,high=items.length-1;
     while(low<high){const mid=Math.floor((low+high)/2);if(items[mid].getBoundingClientRect().bottom>sample)high=mid;else low=mid+1}
     const item=items[low],page=Number(item.dataset.pageNumber??item.dataset.page),rect=item.getBoundingClientRect();
     const percent=readingPercent(page,total,(sample-rect.top)/Math.max(1,rect.height),{atStart:top<=1,atEnd:max-top<=1});
     if(percent!==null)setPosition(old=>old?.percent===percent&&old.page===page?old:{percent,page});
   }
   function schedule(){if(!frame)frame=requestAnimationFrame(measure)}
   function bind(){
     const next=area.querySelector<HTMLElement>(mode==='pdf'?'.pdf-scroll':'.reflow-scroll');
     const nextLayout=next?.querySelector<HTMLElement>(mode==='pdf'?'.pdf-pages':'.reflow-document')??null;
     if(next===scroller&&nextLayout===layout){schedule();return}
     scroller?.removeEventListener('scroll',schedule);resize.disconnect();child.disconnect();
     scroller=next;layout=nextLayout;
     if(scroller){scroller.addEventListener('scroll',schedule,{passive:true});resize.observe(scroller)}
     if(layout){resize.observe(layout);child.observe(layout,{childList:true})}
     refreshPages();schedule();
   }
   // The slot starts as a loading view and may be replaced by the actual
   // scroller. Observe only direct reading-area children, not PDF text layers.
   const changed=new MutationObserver(bind);changed.observe(area,{childList:true});
   bind();window.addEventListener('resize',schedule,{passive:true});
   return()=>{changed.disconnect();resize.disconnect();child.disconnect();scroller?.removeEventListener('scroll',schedule);window.removeEventListener('resize',schedule);cancelAnimationFrame(frame)};
 },[root,mode,total]);
 const value=position?.percent;
 return <div className="reader-location-progress" title="当前位置：按原论文页码与当前视口页内位置估算；与翻译完成量无关" role="progressbar" aria-label="实时阅读进度" aria-valuemin={0} aria-valuemax={100} aria-valuenow={value} aria-valuetext={position?`阅读位置 ${value}%（第 ${position.page} / ${total} 页）`:'正在定位阅读位置'}>
   <span className="reader-location-track" aria-hidden="true"><i style={{width:`${value??0}%`}}/></span><span className="reader-location-label">阅读位置 <strong>{value===undefined?'—':value+'%'}</strong></span>
 </div>
}
