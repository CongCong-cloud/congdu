import type {Block} from './types';
import {foldedPublicationRegion,revealPublicationTarget} from './publication-notes.mjs';
import {clampUnit,sourcePoint,pdfPoint,resolveReadingPoint} from './reader-geometry.mjs';

export type ReadingMode='pdf'|'reflow';
export type SourcePoint={sourcePage:number;x:number;y:number;sourceId?:string;sourceOffset?:number;blockId?:string;renderPage?:number;within?:number};
export type ReadingPosition={mode:ReadingMode;page:number;ratio:number;y:number;x?:number;sourcePage?:number;sourceId?:string;sourceOffset?:number;renderPage?:number;blockId?:string;within?:number;scrollX?:number;zoom?:number;explicitTarget?:boolean};
const ratio=(sample:number,rect:DOMRect)=>clampUnit((sample-rect.top)/Math.max(1,rect.height));
const cssEscape=(v:string)=>CSS.escape(v);
export function findScroller(root:HTMLElement|null,mode:ReadingMode){return root?.querySelector<HTMLElement>(mode==='pdf'?'.pdf-scroll':'.reflow-scroll')??null;}
function pdfSheet(scroller:HTMLElement,page:number){
  return scroller.querySelector<HTMLElement>('.pdf-sheet[data-page-number="'+page+'"]');
}
export function pointVisible(root:HTMLElement|null,point:SourcePoint|null){
  const scroller=findScroller(root,'pdf');if(!scroller||!point)return false;
  const page=pdfSheet(scroller,point.sourcePage);if(!page)return false;
  const b=page.getBoundingClientRect(),s=scroller.getBoundingClientRect();
  const x=b.left+point.x*b.width,y=b.top+point.y*b.height;
  return x>=s.left-2&&x<=s.right+2&&y>=s.top-2&&y<=s.bottom+2;
}
export function capturePdfPoint(root:HTMLElement|null,raw:Block[],target:EventTarget|null,clientX:number,clientY:number):SourcePoint|null{
  if(!(target instanceof Element))return null;
  const page=target.closest<HTMLElement>('.pdf-sheet[data-page-number]');
  if(!page||!root?.contains(page))return null;
  const b=page.getBoundingClientRect();
  return pdfPoint(raw,Number(page.dataset.pageNumber),(clientX-b.left)/Math.max(1,b.width),(clientY-b.top)/Math.max(1,b.height),target.closest<HTMLElement>('[data-source-block-id]')?.dataset.sourceBlockId);
}
export function pointFromBlock(block:Block,raw:Block[],within=0):SourcePoint|null {return sourcePoint(block,within,raw);}
export function pointFromPosition(p:ReadingPosition|null):SourcePoint|null{
  if(!p||!Number.isFinite(p.x)||!Number.isFinite(p.y)||!Number.isInteger(p.sourcePage??p.page))return null;
  return {sourcePage:p.sourcePage??p.page,x:p.x!,y:p.y,sourceId:p.sourceId,sourceOffset:p.sourceOffset,blockId:p.blockId,renderPage:p.renderPage,within:p.within};
}
export function capturePosition(root:HTMLElement|null,mode:ReadingMode,blocks:Block[],raw:Block[]=blocks,pdfAnchor:SourcePoint|null=null):ReadingPosition|null{
  const scroller=findScroller(root,mode);
  if(!scroller)return null;
  const sample=scroller.getBoundingClientRect().top+28;
  const pages=[...scroller.querySelectorAll<HTMLElement>(mode==='pdf'?'.pdf-page-slot[data-page-number]':'[data-page]')];
  const page=pages.find(node=>node.getBoundingClientRect().bottom>sample)??pages.at(-1);
  if(!page)return null;
  const pageRatio=ratio(sample,page.getBoundingClientRect()),number=Number(page.dataset.pageNumber??page.dataset.page);
  if(mode==='pdf'){
    const pos:ReadingPosition={mode,page:number,ratio:pageRatio,y:pageRatio,scrollX:scroller.scrollLeft/Math.max(1,scroller.scrollWidth-scroller.clientWidth)};
    if(pointVisible(root,pdfAnchor))return {...pos,...pdfAnchor!};
    // If both columns fit on the screen, the horizontal centre is NOT a reading
    // preference. Only an explicitly zoomed/panned, horizontally cropped view
    // supplies an implicit x coordinate.
    const sheet=pdfSheet(scroller,number),s=scroller.getBoundingClientRect(),b=sheet?.getBoundingClientRect();
    if(b&&b.width>s.width*1.18){
      const left=Math.max(b.left,s.left),right=Math.min(b.right,s.right);
      if(right>left)pos.x=clampUnit(((left+right)/2-b.left)/b.width);
    }
    if(b)pos.y=ratio(sample,b);return pos;
  }
  const node=[...page.querySelectorAll<HTMLElement>('[data-block-id]')].find(el=>!foldedPublicationRegion(el)&&el.getBoundingClientRect().height>0&&el.getBoundingClientRect().bottom>sample);
  const block=blocks.find(item=>item.id===node?.dataset.blockId),bounds=node?.getBoundingClientRect();
  if(!block||!bounds)return {mode,page:number,ratio:pageRatio,y:pageRatio};
  const within=ratio(sample,bounds),point=pointFromBlock(block,raw,within);
  return {mode,page:number,ratio:pageRatio,y:pageRatio,...point,blockId:block.id,renderPage:block.page,within};
}
export function targetPage(position:ReadingPosition,mode:ReadingMode,blocks:Block[],raw:Block[]=blocks){
  if(mode==='pdf')return position.mode==='pdf'?position.page:position.sourcePage??position.page;
  return resolveReadingPoint(position,blocks,raw)?.block.page??(position.mode==='pdf'?position.sourcePage??position.page:position.page);
}
/** Returns actual target page; false means its layout is not yet available. */
export function restorePosition(root:HTMLElement|null,mode:ReadingMode,blocks:Block[],position:ReadingPosition,raw:Block[]=blocks):number|false{
  const scroller=findScroller(root,mode);if(!scroller)return false;
  const match=mode==='reflow'?resolveReadingPoint(position,blocks,raw):null;
  const target=match?.block.page??targetPage(position,mode,blocks,raw);
  const page=scroller.querySelector<HTMLElement>(mode==='pdf'?'.pdf-page-slot[data-page-number="'+target+'"]':'[data-page="'+target+'"]');
  if(!page)return false;
  let node=page,offset=mode===position.mode?position.ratio:mode==='pdf'?position.y:0;
  if(mode==='reflow'&&match){
    const exact=page.querySelector<HTMLElement>('[data-block-id="'+cssEscape(match.block.id)+'"]');
    // Matching a source block is not permission to unfold auxiliary notes.
    // Only a direct jump to that note (not a mode change or layout restoration)
    // may reopen its collapsed region.
    if(exact&&(!foldedPublicationRegion(exact)||position.explicitTarget===true)){
      if(position.explicitTarget)revealPublicationTarget(exact);node=exact;offset=match.within;
    }
  }
  if(mode==='pdf'&&position.mode!=='pdf')node=pdfSheet(scroller,target)??page;
  const rect=node.getBoundingClientRect(),view=scroller.getBoundingClientRect();
  scroller.scrollTop+=rect.top-view.top+rect.height*clampUnit(offset)-28;
  if(mode==='pdf'){
    const sheet=pdfSheet(scroller,target);
    if(position.mode==='pdf'&&Number.isFinite(position.scrollX))scroller.scrollLeft=clampUnit(position.scrollX!)*Math.max(0,scroller.scrollWidth-scroller.clientWidth);
    const b=sheet?.getBoundingClientRect();
    if(b&&Number.isFinite(position.x)&&(position.sourcePage??target)===target){
      const x=b.left+b.width*position.x!;
      if(x<view.left+24||x>view.right-24)scroller.scrollLeft+=x-(view.left+view.width/2);
      // Resizing/zooming may shrink the formerly visible point outside the
      // viewport. Keep an explicit source block in view, not merely the old ratio.
      if(position.mode==='pdf'&&position.sourceId){const y=b.top+b.height*position.y;if(y<view.top||y>view.bottom)scroller.scrollTop+=y-(view.top+28);}
    }
  }
  return target;
}
