import {locateQuote,textFingerprint} from './highlight-anchors.mjs';

/** Exact selected ranges win over automatic marks. New overlapping manual
 * colours replace only the overlap, while retaining both unselected tails. */
/** @param {string} text @param {any[]} spans @param {{renderId?:string,showAutomatic?:boolean}} options */
export function composeHighlightRanges(text,spans=[],{renderId,showAutomatic=true}={}){
  const marks=[];
  for(let index=0;index<spans.length;index++){
    const span=spans[index];if(span.type!=='manual'&&!showAutomatic)continue;
    if(span.anchor?.renderId&&span.anchor.renderId!==renderId)continue;
    const exact=span.anchor&&span.anchor.textHash===textFingerprint(text)&&Number.isInteger(span.anchor.start)&&Number.isInteger(span.anchor.end)&&span.anchor.start>=0&&span.anchor.end<=text.length&&span.anchor.end>span.anchor.start;
    let range=exact?{start:span.anchor.start,end:span.anchor.end}:locateQuote(text,span.quote);
    if(!range&&!span.anchor){
      // Older annotations can cross reading-segment boundaries. Restore only a
      // verified contiguous overlap, never colour a paragraph from a short hint.
      const normalized=text.replace(/\s+/g,' ').trim(),quote=String(span.quote??'').replace(/\s+/g,' ').trim();
      if(normalized.length>=12&&quote.includes(normalized))range=locateQuote(text,normalized);
      for(let at=normalized.indexOf(quote.slice(0,12));!range&&quote.length>=12&&at>=0;at=normalized.indexOf(quote.slice(0,12),at+1)){
        const overlap=normalized.slice(at);if(overlap.length>=12&&quote.startsWith(overlap))range=locateQuote(text,overlap);
      }
      for(let at=quote.indexOf(normalized.slice(0,12));!range&&normalized.length>=12&&at>=0;at=quote.indexOf(normalized.slice(0,12),at+1)){
        const overlap=quote.slice(at);if(overlap.length>=12&&normalized.startsWith(overlap))range=locateQuote(text,overlap);
      }
    }
    if(!range)continue;
    marks.push({...range,type:span.type,color:span.color,rank:span.type==='manual'?1:0,time:span.created??'',index});
  }
  const points=[...new Set(marks.flatMap(m=>[m.start,m.end]))].sort((a,b)=>a-b),result=[];
  for(let i=0;i<points.length-1;i++){
    const start=points[i],end=points[i+1];
    const winner=marks.filter(m=>m.start<=start&&m.end>=end).sort((a,b)=>b.rank-a.rank||b.time.localeCompare(a.time)||b.index-a.index)[0];
    if(!winner)continue;
    const previous=result.at(-1);
    if(previous&&previous.end===start&&previous.type===winner.type&&previous.color===winner.color)previous.end=end;
    else result.push({start,end,type:winner.type,color:winner.color});
  }
  return result;
}
