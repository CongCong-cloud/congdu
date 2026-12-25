export function orderColumns(blocks,cut){
  if(!Number.isFinite(cut)||cut<.25||cut>.75)return blocks;
  const ordered=[],left=[],right=[];
  const flush=()=>{ordered.push(...left,...right);left.length=right.length=0;};
  for(const b of [...blocks].sort((a,b)=>a.bbox[1]-b.bbox[1]||a.bbox[0]-b.bbox[0])){
    const [x,,w]=b.bbox;
    if(x<cut-.025&&x+w>cut+.025){flush();ordered.push(b);}
    else (x+w/2<cut?left:right).push(b);
  }
  flush();return ordered;
}
export function isEquation(text){
  return text.length<=250&&(/[∑∫∏√∂∇≃≈≡]/u.test(text)||/[\p{L}\d)\]²³]\s*=\s*[-+(\p{L}\d]/u.test(text)&&/[+\-−×÷^/²³⁻α-ω]/u.test(text));
}
export function translatableBlock(b){
  if(b.kind==='byline'||b.repeat)return false;
  const source=['figure','table'].includes(b.kind)?b.caption||'':b.text;
  return source.trim().length>3&&/\p{L}/u.test(source);
}
// Stable order within the visible part, the following pages and earlier pages.
export function prioritize(queue,page,visible){
  const now=[],next=[],earlier=[];
  for(const block of queue){
    if(visible.has(block.id))now.push(block);
    else if(block.page>=page)next.push(block);
    else earlier.push(block);
  }
  return [...now,...next,...earlier];
}
export function batchItems(blocks,plan,translations){
  return blocks.filter(b=>b.page>=plan.from&&b.page<=plan.to&&!translations[b.id]&&translatableBlock(b)&&(!plan.captions||['figure','table'].includes(b.kind)||/^(?:(?:fig(?:ure)?\.?|table)\s*\d+|[图表]\s*\d+)\s*[.:：。]/i.test(b.text.trim())));
}
