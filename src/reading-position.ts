import type {Block} from './types';

export type ReadingMode='pdf'|'reflow';
export type ReadingPosition={mode:ReadingMode;page:number;ratio:number;y:number;blockId?:string;within?:number;zoom?:number};
const clamp=(value:number)=>Math.min(1,Math.max(0,value));
const ratio=(sample:number,rect:DOMRect)=>clamp((sample-rect.top)/Math.max(1,rect.height));

export function findScroller(root:HTMLElement|null,mode:ReadingMode){
  return root?.querySelector<HTMLElement>(mode==='pdf'?'.pdf-scroll':'.reflow-scroll')??null;
}

export function capturePosition(root:HTMLElement|null,mode:ReadingMode,blocks:Block[]):ReadingPosition|null{
  const scroller=findScroller(root,mode);
  if(!scroller)return null;
  const sample=scroller.getBoundingClientRect().top+28;
  const pages=[...scroller.querySelectorAll<HTMLElement>(mode==='pdf'?'[data-page-number]':'[data-page]')];
  const page=pages.find(node=>node.getBoundingClientRect().bottom>sample)??pages.at(-1);
  if(!page)return null;
  const pageRatio=ratio(sample,page.getBoundingClientRect()),number=Number(page.dataset.pageNumber??page.dataset.page);
  if(mode==='pdf')return {mode,page:number,ratio:pageRatio,y:pageRatio};
  const node=[...page.querySelectorAll<HTMLElement>('[data-block-id]')].find(el=>el.getBoundingClientRect().bottom>sample);
  const block=blocks.find(item=>item.id===node?.dataset.blockId);
  const bounds=node?.getBoundingClientRect();
  const within=bounds?ratio(sample,bounds):0;
  // If the viewport starts in the gap above the next paragraph, keep the
  // page offset instead of snapping to the start of that paragraph.
  const inside=bounds&&sample>=bounds.top;
  return {mode,page:number,ratio:pageRatio,y:block?clamp(block.bbox[1]+within*block.bbox[3]):pageRatio,blockId:inside?block?.id:undefined,within};
}

export function restorePosition(root:HTMLElement|null,mode:ReadingMode,blocks:Block[],position:ReadingPosition){
  const scroller=findScroller(root,mode);
  const page=scroller?.querySelector<HTMLElement>(mode==='pdf'?`[data-page-number="${position.page}"]`:`[data-page="${position.page}"]`);
  if(!scroller||!page)return false;
  let node=page,offset=mode===position.mode?position.ratio:position.y;
  if(mode==='reflow'){
    const nodes=[...page.querySelectorAll<HTMLElement>('[data-block-id]')];
    if(mode===position.mode&&position.blockId){
      const exact=nodes.find(el=>el.dataset.blockId===position.blockId);
      if(exact){node=exact;offset=position.within??0;}
    }else if(mode!==position.mode){
      const candidates=blocks.filter(b=>b.page===position.page).map(b=>{
        const [x,y,,height]=b.bbox;
        const distance=Math.max(y-position.y,position.y-(y+height),0);
        return {b,distance,x};
      }).sort((a,b)=>a.distance-b.distance||a.x-b.x);
      const best=candidates.find(({b})=>nodes.some(el=>el.dataset.blockId===b.id));
      if(best){
        node=nodes.find(el=>el.dataset.blockId===best.b.id)!;
        offset=clamp((position.y-best.b.bbox[1])/Math.max(.001,best.b.bbox[3]));
      }
    }
  }
  const rect=node.getBoundingClientRect();
  scroller.scrollTop+=rect.top-scroller.getBoundingClientRect().top+rect.height*offset-28;
  return true;
}
