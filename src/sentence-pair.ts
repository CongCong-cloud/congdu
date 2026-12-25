import type {MouseEvent} from 'react';

const key='congdu-sentence';
const segmenter=new Intl.Segmenter('en',{granularity:'sentence'});
const cache=new WeakMap<Element,{text:string,parts:Intl.SegmentData[]}>();
function sentences(el:Element){
  const text=el.textContent??'';
  let entry=cache.get(el);
  if(!entry||entry.text!==text){
    entry={text,parts:Array.from(segmenter.segment(text))};
    cache.set(el,entry);
  }
  return entry.parts;
}
function span(el:Element,part:Intl.SegmentData){
  const walk=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
  const range=new Range();
  let n:Node|null,offset=0;
  while((n=walk.nextNode())){
    const next=offset+(n.textContent?.length||0);
    if(part.index>=offset&&part.index<next)range.setStart(n,part.index-offset);
    const end=part.index+part.segment.length;
    if(end<=next){range.setEnd(n,end-offset);return range}
    offset=next;
  }
  return null;
}
export function clearPair(){CSS.highlights.delete(key)}
export function pairSentence(e:MouseEvent){
  clearPair();
  if(e.buttons||!(e.target instanceof Element))return;
  const p=e.target.closest('p'),block=p?.closest('.reflow-block,.figure-caption');
  if(!p||!block||block.classList.contains('translation-folded'))return;
  const pair=block.querySelectorAll(':scope>p,:scope>.inline-translation>p');
  if(pair.length!==2||![...pair].includes(p))return;
  const caret=document.caretPositionFromPoint(e.clientX,e.clientY);
  if(!caret||!p.contains(caret.offsetNode))return;
  const before=new Range();before.selectNodeContents(p);before.setEnd(caret.offsetNode,caret.offset);
  const offset=before.toString().length;
  const a=sentences(p),other=pair[0]===p?pair[1]:pair[0],b=sentences(other);
  const i=a.findIndex(part=>offset<part.index+part.segment.length);
  if(i<0||!b.length)return;
  // Unequal counts can mean merged or split translations. Show the entire counterpart.
  const source=span(p,a[i]),target=a.length===b.length?span(other,b[i]):new Range();
  if(!source||!target)return;
  if(a.length!==b.length)target.selectNodeContents(other);
  CSS.highlights.set(key,new Highlight(source,target));
}
