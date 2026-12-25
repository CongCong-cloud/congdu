import {textFingerprint} from '../electron/highlight-anchors.mjs';
import {mapReadingRange} from '../electron/reading-segments.mjs';
import type {Block,ReadingSource,SourceAnchor} from './types';
export type PickSegment={block_id?:string;page:number;quote:string;target:'source'|'translation';anchor?:{renderId:string;start:number;end:number;textHash:string};rects?:number[][];sources?:SourceAnchor[]};

/** Range.start/end are in document order even for a backwards drag. Intersect
 * each paragraph separately so cross-paragraph selections have distinct anchors. */
export function selectedReadingSegments(root:HTMLElement,range:Range,page:number,rendered:Block[],original:Block[]):PickSegment[]{
  const parts:PickSegment[]=[];
  const from=range.cloneRange(),until=range.cloneRange();from.collapse(true);until.collapse(false);
  for(const host of root.querySelectorAll<HTMLElement>('.reflow-block > p,.reflow-block .inline-translation > p,.reflow-figure .figure-caption-text')){
    const all=document.createRange();all.selectNodeContents(host);
    const hostEnd=all.cloneRange();hostEnd.collapse(false);
    if(until.compareBoundaryPoints(Range.START_TO_START,all)<=0||from.compareBoundaryPoints(Range.START_TO_START,hostEnd)>=0)continue;
    const selected=range.cloneRange();
    if(selected.compareBoundaryPoints(Range.START_TO_START,all)<0)selected.setStart(all.startContainer,all.startOffset);
    if(selected.compareBoundaryPoints(Range.END_TO_END,all)>0)selected.setEnd(all.endContainer,all.endOffset);
    const quote=selected.toString();if(!quote.trim())continue;
    const article=host.closest<HTMLElement>('[data-block-id]'),renderId=article?.dataset.blockId;if(!renderId)continue;
    const before=all.cloneRange();before.setEnd(selected.startContainer,selected.startOffset);
    let start=before.toString().length,text=host.textContent??'';
    const target=host.closest('.inline-translation')||host.classList.contains('translation')?'translation':'source';
    // Anchors are relative to the original paragraph, even when sentences alternate.
    if(host.hasAttribute('data-part')){
      const siblings=[...article!.querySelectorAll<HTMLElement>(target==='source'?':scope>p':':scope>.inline-translation>p')];
      start+=siblings.slice(0,siblings.indexOf(host)).reduce((n,p)=>n+(p.textContent?.length||0),0);
      text=siblings.map(p=>p.textContent).join('');
    }
    const block=rendered.find(b=>b.id===renderId);
    const end=start+quote.length;
    const sources=target==='source'&&block?.text===text&&block.sourceRanges?
      (mapReadingRange(block,start,end) as ReadingSource[]).flatMap(range=>{
        const raw=original.find(b=>b.id===range.blockId);
        return raw?[{blockId:range.blockId,page:range.page,start:range.offset,end:range.offset+range.end-range.start,textHash:textFingerprint(raw.text)}]:[];
      }):[];
    parts.push({block_id:renderId,page:Number(host.closest<HTMLElement>('[data-page]')?.dataset.page)||page,quote,target,anchor:{renderId,start,end,textHash:textFingerprint(text)},...(sources.length?{sources}:{})});
  }
  if(parts.length)return parts;
  const selectionRects=[...range.getClientRects()];
  for(const sheet of root.querySelectorAll<HTMLElement>('.pdf-sheet')){
    const box=sheet.getBoundingClientRect();
    if(!box.width||!box.height)continue;
    const rects=selectionRects.filter(r=>r.width>0&&r.height>0&&r.right>box.left&&r.left<box.right&&r.bottom>box.top&&r.top<box.bottom).map(r=>{
      const x=Math.max(0,(r.left-box.left)/box.width),y=Math.max(0,(r.top-box.top)/box.height);
      return [x,y,Math.min(1-x,r.width/box.width),Math.min(1-y,r.height/box.height)];
    });
    if(!rects.length)continue;
    const layer=sheet.querySelector('.textLayer');if(!layer)continue;
    const bounds=document.createRange();bounds.selectNodeContents(layer);
    const selected=range.cloneRange();
    if(selected.compareBoundaryPoints(Range.START_TO_START,bounds)<0)selected.setStart(bounds.startContainer,bounds.startOffset);
    if(selected.compareBoundaryPoints(Range.END_TO_END,bounds)>0)selected.setEnd(bounds.endContainer,bounds.endOffset);
    const quote=selected.toString();
    if(quote.trim())parts.push({page:Number(sheet.dataset.pageNumber)||page,quote,target:'source',rects});
  }
  return parts;
}
