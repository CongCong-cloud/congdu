import type {StudySource} from './Study';

const highlightName='congdu-study-source';
export function locateStudyQuote(root:HTMLElement,source:StudySource){
  const selector=`[data-page="${source.page}"],[data-page-number="${source.page}"]`;
  const page=root.querySelector<HTMLElement>(selector)??root;
  const paragraphs=[...page.querySelectorAll<HTMLElement>('.reflow-block > p, figcaption, .block-text, .metadata-text, .textLayer')];
  const preferred=paragraphs.filter(node=>{
    const id=node.closest<HTMLElement>('[data-block-id],[data-reading-id]')?.dataset;
    const blockId=id?.blockId??id?.readingId??'';
    return source.blockId&&(blockId===source.blockId||blockId.startsWith(source.blockId+'~'));
  });
  const quote=source.quote.replace(/\s+/g,' ').trim();
  if(!quote)return false;
  function find(nodes:HTMLElement[]){
    const points:{node:Text;offset:number}[]=[];
    let combined='';
    for(const parent of nodes){
      if(combined&&!combined.endsWith(' ')){combined+=' ';points.push(points[points.length-1]);}
      const walker=document.createTreeWalker(parent,NodeFilter.SHOW_TEXT);
      for(let next=walker.nextNode();next;next=walker.nextNode()){
        const node=next as Text;
        for(let offset=0;offset<node.length;offset++){
          const ch=node.data[offset];
          if(/\s/u.test(ch)&&(!combined||combined.endsWith(' ')))continue;
          combined+=/\s/u.test(ch)?' ':ch;
          points.push({node,offset});
        }
      }
    }
    const index=combined.indexOf(quote);
    if(index<0)return null;
    const start=points[index],end=points[index+quote.length-1];
    const range=document.createRange();
    range.setStart(start.node,start.offset);
    range.setEnd(end.node,end.offset+1);
    return range;
  }
  let range=find(preferred);
  for(const node of paragraphs){
    if(range)break;
    range=find([node]);
  }
  range??=find(paragraphs);
  if(!range)return false;
  if(CSS.highlights&&typeof Highlight!=='undefined')CSS.highlights.set(highlightName,new Highlight(range));
  const rect=range.getBoundingClientRect(),area=root.getBoundingClientRect();
  root.scrollTop+=rect.top-area.top-area.height*.35;
  return true;
}

export function waitForStudyQuote(root:HTMLElement,source:StudySource){
  let timer:number|undefined,tries=0;
  const locate=()=>{if(!locateStudyQuote(root,source)&&++tries<25)timer=window.setTimeout(locate,100);};
  timer=window.setTimeout(locate,90);
  return ()=>{window.clearTimeout(timer);CSS.highlights?.delete(highlightName);};
}
