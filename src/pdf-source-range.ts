import {textFingerprint} from '../electron/highlight-anchors.mjs';
import type {Block,SourceAnchor} from './types';

function compact(value:string){
  return value.normalize('NFKC').replace(/[\s\u00ad]/gu,'');
}

/** Match the original block context inside its PDF region before taking a range.
 * Ambiguous repeated text is left unresolved instead of marking another occurrence. */
export function pdfSourceRects(layer:HTMLElement,box:DOMRect,block:Block|undefined,source:SourceAnchor):number[][]{
  if(!block||!box.width||!box.height||source.end>block.text.length||textFingerprint(block.text)!==source.textHash)return [];
  const [left,top,width,height]=block.bbox;
  const chars:{node:Text;start:number;end:number}[]=[];
  let text='';
  const walker=document.createTreeWalker(layer,NodeFilter.SHOW_TEXT);
  for(let current=walker.nextNode();current;current=walker.nextNode()){
    const node=current as Text;
    const bounds=node.parentElement?.getBoundingClientRect();
    if(!bounds)continue;
    const x=(bounds.left+bounds.width/2-box.left)/box.width,y=(bounds.top+bounds.height/2-box.top)/box.height;
    if(x<left-.015||x>left+width+.015||y<top-.015||y>top+height+.015)continue;
    let i=0;
    for(const char of node.data){
      const normalized=compact(char);
      for(let j=0;j<normalized.length;j++)chars.push({node,start:i,end:i+char.length});
      text+=normalized;
      i+=char.length;
    }
  }
  const selected=compact(block.text.slice(source.start,source.end));
  if(!selected)return [];
  let index=-1;
  for(const padding of [40,15,0]){
    const prefix=compact(block.text.slice(Math.max(0,source.start-padding),source.start));
    const suffix=compact(block.text.slice(source.end,source.end+padding));
    const needle=prefix+selected+suffix;
    const hit=text.indexOf(needle);
    if(hit>=0&&text.indexOf(needle,hit+1)<0){index=hit+prefix.length;break;}
  }
  if(index<0)return [];
  const first=chars[index],last=chars[index+selected.length-1];
  const range=document.createRange();
  range.setStart(first.node,first.start);range.setEnd(last.node,last.end);
  return [...range.getClientRects()].flatMap(rect=>{
    const x=Math.max(0,(rect.left-box.left)/box.width),y=Math.max(0,(rect.top-box.top)/box.height);
    const w=Math.min(1-x,rect.width/box.width),h=Math.min(1-y,rect.height/box.height);
    return w>0&&h>0?[[x,y,w,h]]:[];
  });
}
