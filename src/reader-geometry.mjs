// Geometry and identity mapping only; no PDF mutation, no translated content assumptions.
export const clampUnit=v=>Math.min(1,Math.max(0,Number.isFinite(v)?v:0));
export function validRect(b){return Array.isArray(b?.bbox)&&b.bbox.length===4&&b.bbox.every(Number.isFinite)&&b.bbox[2]>0&&b.bbox[3]>0;}
const usable=b=>b&&!b.repeat&&!['publication-note'].includes(b.kind)&&validRect(b);
const ranges=b=>b.sourceRanges?.length?b.sourceRanges:[{blockId:b.id,page:b.page,start:0,end:(b.text||'').length,offset:0}];
export function sourcePoint(block,within,raw){
  if(!block||!validRect(block))return null;
  const frac=clampUnit(within),parts=ranges(block),offset=Math.floor((block.text||'').length*frac);
  const part=parts.find((p,i)=>offset>=p.start&&(offset<p.end||i===parts.length-1&&offset===p.end))??parts.reduce((a,b)=>Math.abs(b.start-offset)<Math.abs(a.start-offset)?b:a,parts[0]);
  const source=raw.find(b=>b.id===part.blockId&&b.page===part.page&&validRect(b))??block;
  const [x,y,w,h]=source.bbox,sourceOffset=Math.max(part.offset,Math.min(part.offset+part.end-part.start,part.offset+offset-part.start));
  const sourceWithin=['figure','table'].includes(source.kind)?frac:clampUnit(sourceOffset/Math.max(1,(source.text||'').length));
  return {sourceId:source.id,sourcePage:source.page,sourceOffset,x:clampUnit(x+w/2),y:clampUnit(y+h*sourceWithin),blockId:block.id,renderPage:block.page,within:frac};
}
export function pdfPoint(raw,page,x,y,hint){
  if(!Number.isFinite(x)||!Number.isFinite(y)||x<0||x>1||y<0||y>1)return null;
  const matches=raw.filter(b=>b.page===page&&!b.repeat&&validRect(b)&&x>=b.bbox[0]-.003&&x<=b.bbox[0]+b.bbox[2]+.003&&y>=b.bbox[1]-.003&&y<=b.bbox[1]+b.bbox[3]+.003);
  const match=hint?matches.find(b=>b.id===hint):matches.length===1?matches[0]:null;
  return {sourcePage:page,x,y,...(match?{sourceId:match.id,sourceOffset:Math.round(clampUnit((y-match.bbox[1])/match.bbox[3])*(match.text||'').length)}:{})};
}
function locateSource(position,reading,raw){
  const sourceId=position.sourceId,sourcePage=position.sourcePage??position.page;
  if(!sourceId)return null;
  const source=raw.find(b=>b.id===sourceId&&b.page===sourcePage);
  if(!source)return null;
  const offset=Number.isFinite(position.sourceOffset)?position.sourceOffset:Math.round(clampUnit((position.y-source.bbox[1])/Math.max(.001,source.bbox[3]))*(source.text||'').length);
  const candidates=reading.flatMap(b=>ranges(b).filter(r=>r.blockId===sourceId&&r.page===sourcePage).map(r=>({b,r,start:r.offset,end:r.offset+r.end-r.start})));
  const exact=candidates.filter(r=>offset>=r.start&&offset<r.end);
  const found=exact.length===1?exact[0]:!exact.length&&candidates.length===1?candidates[0]:!exact.length?candidates.find(r=>offset===r.end&&r.end===(source.text||'').length):null;
  if(!found)return null;
  const within=['figure','table'].includes(found.b.kind)?clampUnit((position.y-source.bbox[1])/Math.max(.001,source.bbox[3])):clampUnit((found.r.start+offset-found.start)/Math.max(1,(found.b.text||'').length));
  return {block:found.b,within,explicit:true};
}
function distance(a,start,end){return Math.max(start-a,a-end,0);}
export function resolveReadingPoint(position,reading,raw){
  // A previously visible reflow block is the most stable round-trip anchor,
  // provided it is still tied to the same original slice.
  const direct=position.blockId&&reading.find(b=>b.id===position.blockId&&b.page===(position.renderPage??position.page));
  if(direct){
    const mapped=position.sourceId?locateSource(position,[direct],raw):null;
    if(!position.sourceId||mapped){
      return {block:direct,within:clampUnit(position.within??mapped?.within??0),explicit:true};
    }
  }
  const fromSource=locateSource(position,reading,raw);if(fromSource)return fromSource;
  const page=position.sourcePage??position.page,y=position.y,x=position.x;
  const points=raw.filter(b=>b.page===page&&usable(b)).map(b=>{
    const [bx,by,bw,bh]=b.bbox;return {b,dy:distance(y,by,by+bh),dx:Number.isFinite(x)?distance(x,bx,bx+bw):0};
  }).filter(p=>p.dy<=.045&&p.dx<=.045);
  if(!points.length)return null;
  points.sort((a,b)=>a.dy+a.dx*2-b.dy-b.dx*2);
  const best=points[0],near=points.filter(p=>Math.abs(p.dy+p.dx*2-best.dy-best.dx*2)<.008);
  // Equal-depth columns cannot be disambiguated by vertical coordinates alone.
  // Nor guess overlapping figure/prose where no explicit ID survived.
  if(near.length!==1)return null;
  const derived={...position,sourceId:best.b.id,sourcePage:page,sourceOffset:Math.round(clampUnit((y-best.b.bbox[1])/best.b.bbox[3])*(best.b.text||'').length)};
  const found=locateSource(derived,reading,raw);
  return found?{...found,explicit:false}:null;
}
