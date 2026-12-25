import {extractPage,openingNoteBlocks} from './extract.mjs';
import {splitOpeningNotes} from './opening-notes.mjs';

/** Keep cropped visual labels out of prose and position the image by column. */
export function outsideFigures(items,width,height,figures){
  return items.filter(item=>{
    if(!item.transform||!item.str?.trim())return true;
    const x=(item.transform[4]+Math.abs(item.width)/2)/width;
    const y=1-(item.transform[5]+Math.abs(item.height)*.45)/height;
    return !figures.some(({imageBounds:[left,top,w,h]})=>x>=left&&x<=left+w&&y>=top&&y<=top+h);
  });
}

function insertColumnVisual(blocks,visual){
  const [x,y,w]=visual.bbox;
  const overlaps=b=>{
    const [left,,width]=b.bbox;
    return Math.min(x+w,left+width)-Math.max(x,left)>.25*Math.min(w,width);
  };
  const below=blocks.findIndex(b=>overlaps(b)&&b.bbox[1]>y);
  if(below>=0){blocks.splice(below,0,visual);return;}
  const after=blocks.findLastIndex(overlaps);
  blocks.splice(after<0?blocks.length:after+1,0,visual);
}

const startsCaption=/^\s*(?:[Ff][Ii][Gg](?:[Uu][Rr][Ee])?\.?|图)\s*\d+[a-z]?(?:\s*\p{P}|\s+[A-Z])/u;

function findFigureCaption(blocks,figure){
  const [x,y,w,h]=figure.bbox,bottom=y+h;
  const nearby=blocks.map((block,index)=>({block,index})).filter(({block})=>{
    if(block.kind==='figure'||block.kind==='table'||!startsCaption.test(block.text))return false;
    const [left,top,width]=block.bbox;
    const overlap=Math.min(x+w,left+width)-Math.max(x,left);
    return top>=bottom-.015&&top<=bottom+.09&&overlap>.35*Math.min(w,width);
  }).sort((a,b)=>a.block.bbox[1]-b.block.bbox[1]);
  return nearby[0]?.index??-1;
}

/** Full-width objects divide the page before column inference and prose grouping. */
export function layoutPageWithVisuals(items,width,height,page,visuals){
  const {body,groups}=splitOpeningNotes(items,width,height,page);
  const sorted=[...visuals].sort((a,b)=>a.bbox[1]-b.bbox[1]||a.bbox[0]-b.bbox[0]);
  const spanning=sorted.filter(({bbox:[x,,w]})=>w>=.55&&x<.38&&x+w>.62);
  const bands=Array.from({length:spanning.length+1},()=>[]);
  for(const item of body){
    const y=1-((item.transform?.[5]??0)+Math.abs(item.height??0)/2)/height;
    const next=spanning.findIndex(block=>y<block.bbox[1]);
    bands[next<0?spanning.length:next].push(item);
  }
  const blocks=[];
  bands.forEach((band,i)=>{
    const prose=extractPage(band,width,height,page,{minColumnRows:spanning.length?2:4,openingNotes:false});
    blocks.push(...prose);
    if(spanning[i])blocks.push(spanning[i]);
  });
  for(const visual of sorted){
    const index=visual.kind==='figure'&&!visual.caption?findFigureCaption(blocks,visual):-1;
    const figure=index<0?visual:{...visual,caption:blocks.splice(index,1)[0].text};
    const at=blocks.indexOf(visual);
    if(at>=0)blocks[at]=figure;
    else insertColumnVisual(blocks,figure);
  }
  return [...blocks,...openingNoteBlocks(groups,width,height,page)];
}
