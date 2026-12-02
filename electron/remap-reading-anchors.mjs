import {baseBlockId} from './block-ids.mjs';
import {textFingerprint} from './highlight-anchors.mjs';
import {mapReadingRange,splitLongBlocks} from './reading-segments.mjs';

const normalize=value=>String(value??'').replace(/\s+/g,' ').trim();
function overlaps(a,b){
  if(!a||!b)return 0;
  const w=Math.min(a[0]+a[2],b[0]+b[2])-Math.max(a[0],b[0]);
  const h=Math.min(a[1]+a[3],b[1]+b[3])-Math.max(a[1],b[1]);
  return Math.max(0,w)*Math.max(0,h)/Math.max(.000001,Math.min(a[2]*a[3],b[2]*b[3]));
}

function occurrences(text,quote){
  const positions=[];
  let normalized='';
  for(const token of text.matchAll(/\s+|\S/gu)){
    const value=/^\s/u.test(token[0])?' ':token[0];
    for(let i=0;i<value.length;i++)positions.push({start:token.index+i,end:/^\s/u.test(value)?token.index+token[0].length:token.index+i+1});
    normalized+=value;
  }
  const hits=[];
  for(let at=normalized.indexOf(quote);at>=0;at=normalized.indexOf(quote,at+1)){
    hits.push({start:positions[at].start,end:positions[at+quote.length-1].end});
  }
  return hits;
}

const unresolvedId=id=>id.startsWith('unresolved:')?id:'unresolved:'+id;
const blockText=b=>['figure','table'].includes(b?.kind)?b.caption??'':b?.text??'';

export function readingAnchorRemapper(oldBlocks,newBlocks){
  const raw=new Map(oldBlocks.map(b=>[b.id,b]));
  const oldRendered=new Map(splitLongBlocks(oldBlocks).map(b=>[b.id,b]));
  const newRendered=splitLongBlocks(newBlocks);
  const byPage=new Map();
  for(const block of newBlocks){
    const page=byPage.get(block.page)??[];
    page.push(block);byPage.set(block.page,page);
  }
  function find(page,quote,old,position){
    const needle=normalize(quote);
    if(!needle)return null;
    const oldText=blockText(old);
    const priorHits=oldText&&!position?occurrences(oldText,needle):[];
    const prior=position??(priorHits.length===1?priorHits[0]:undefined);
    const left=prior?normalize(oldText.slice(Math.max(0,prior.start-36),prior.start)):'';
    const right=prior?normalize(oldText.slice(prior.end,prior.end+36)):'';
    const candidates=[];
    for(const block of byPage.get(page)??[]){
      const text=blockText(block);
      if(!normalize(text).includes(needle))continue;
      for(const hit of occurrences(text,needle)){
        const context=(left.length>=8&&normalize(text.slice(0,hit.start)).endsWith(left)?2:0)+(right.length>=8&&normalize(text.slice(hit.end)).startsWith(right)?2:0);
        const exact=oldText&&text===oldText?2:0;
        const offset=position&&exact&&position.start===hit.start?4:0;
        const geometry=overlaps(old?.bbox,block.bbox);
        if(old&&!geometry&&!context&&!exact&&needle.length<40)continue;
        candidates.push({block,...hit,score:context+exact+offset+geometry});
      }
    }
    candidates.sort((a,b)=>b.score-a.score);
    return candidates.length===1||(candidates[0]&&candidates[0].score-candidates[1].score>.02)?candidates[0]:null;
  }
  const asSource=({block,start,end})=>({blockId:block.id,page:block.page,start,end,textHash:textFingerprint(blockText(block))});

  function sourcesFor(item,old){
    if(item.sources?.length)return item.sources.flatMap(source=>{
      const b=raw.get(source.blockId);
      if(!b||textFingerprint(blockText(b))!==source.textHash)return [];
      const found=find(source.page,blockText(b).slice(source.start,source.end),b,source);
      return found?[asSource(found)]:[];
    });
    const a=item.anchor,rendered=oldRendered.get(a?.renderId);
    if(rendered&&textFingerprint(rendered.text)===a.textHash&&!['figure','table'].includes(rendered.kind)){
      return mapReadingRange(rendered,a.start,a.end).flatMap(range=>{
        const b=raw.get(range.blockId),start=range.offset,end=start+range.end-range.start;
        if(!b)return [];
        const found=find(range.page,b.text.slice(start,end),b,{start,end});
        return found?[asSource(found)]:[];
      });
    }
    const found=find(item.page??old?.page,item.quote,old);
    return found?[asSource(found)]:[];
  }

  function projections(sources){
    const hits=[];
    for(const block of newRendered){
      const text=blockText(block);
      for(const range of block.sourceRanges??[{blockId:block.id,page:block.page,start:0,end:text.length,offset:0}]){
        for(const source of sources){
          if(source.blockId!==range.blockId||source.page!==range.page)continue;
          const start=Math.max(range.offset,source.start),end=Math.min(range.offset+range.end-range.start,source.end);
          if(start>=end)continue;
          const a=range.start+start-range.offset,b=a+end-start;
          hits.push({block,quote:text.slice(a,b),anchor:{renderId:block.id,start:a,end:b,textHash:textFingerprint(text)},source:{...source,start,end}});
        }
      }
    }
    return hits;
  }

  function translated(item,old){
    const fragment=oldRendered.get(item.anchor?.renderId);
    const previous=fragment??old;
    if(!previous)return null;
    const text=blockText(previous);
    const candidates=newRendered.filter(b=>b.page===previous.page&&blockText(b)===text)
      .sort((a,b)=>overlaps(previous.bbox,b.bbox)-overlaps(previous.bbox,a.bbox));
    if(candidates.length>1&&overlaps(previous.bbox,candidates[0].bbox)-overlaps(previous.bbox,candidates[1].bbox)<=.02)return null;
    const block=candidates[0];
    const suffix=item.anchor&&!fragment?item.anchor.renderId.slice(baseBlockId(item.anchor.renderId).length):'';
    return block?{blockId:baseBlockId(block.id),anchor:item.anchor?{...item.anchor,renderId:block.id+suffix}:undefined}:null;
  }

  return {
    note(note){
      const previous=raw.get(note.block_id);
      return find(note.page,note.anchor_quote||note.quote||blockText(previous),previous)?.block.id??null;
    },
    highlight(item){
      const old=raw.get(baseBlockId(item.blockId));
      if(item.target==='translation'){
        const match=translated(item,old);
        return [match?{...item,...match}:{...item,blockId:unresolvedId(item.blockId),anchor:undefined}];
      }
      const sources=sourcesFor(item,old),hits=projections(sources);
      if(!hits.length||(item.type==='manual'&&item.sources?.length>sources.length))return item.type==='manual'?[{...item,blockId:item.rects?.length?'page:'+item.page:unresolvedId(item.blockId),anchor:undefined,sources:undefined}]:[];
      if(item.type!=='manual'||item.rects?.length){
        const hit=hits[0];
        return [{...item,blockId:baseBlockId(hit.block.id),page:hit.source.page,anchor:hit.anchor,sources:item.sources?sources:undefined}];
      }
      return hits.map(hit=>({...item,blockId:baseBlockId(hit.block.id),page:hit.source.page,originalQuote:item.originalQuote??item.quote,quote:hit.quote,anchor:hit.anchor,sources:[hit.source]}));
    },
    question(item){
      const old=raw.get(baseBlockId(item.block_id));
      if(item.target==='translation'){
        const match=translated(item,old);
        return {...item,block_id:match?.blockId,anchor:match?.anchor,unresolved:!match};
      }
      const sources=sourcesFor(item,old),hit=projections(sources).at(-1);
      const located=!!hit&&!(item.sources?.length>sources.length);
      return {...item,block_id:located?hit.source.blockId:undefined,anchor:located?hit.anchor:undefined,sources:located?sources:undefined,unresolved:!located&&!item.rect};
    }
  };
}
