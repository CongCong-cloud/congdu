import {splitOpeningNotes} from "./opening-notes.mjs";
/** Geometry-only prose extraction. Detect gutters BEFORE joining text runs. */
const scripts={
  super:Object.fromEntries([...('0123456789+-=()in')].map((char,i)=>[char,[...'⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁱⁿ'][i]])),
  sub:Object.fromEntries([...('0123456789+-=()')].map((char,i)=>[char,[...'₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎'][i]]))
};

// A raised citation may be split into multiple runs by punctuation or font.
// Group only adjacent small runs with the same raised baseline, then verify
// an adjacent larger text baseline. Unicode digits retain the geometry proof.
function groupedRaisedNumbers(row,median){
  const output=new Map();let group=[];
  const flush=()=>{
    if(!group.length)return;
    const text=group.map(r=>r.text.trim()).join('');
    if(/^\d+(?:\s*[,，;；–—-]\s*\d+)+$/u.test(text)&&text.length<=60){
      const left=group[0].x,right=group.at(-1).x+group.at(-1).width;
      const size=Math.max(...group.map(r=>r.height)),baseline=group[0].baseline;
      const anchor=row.runs.some(r=>!group.includes(r)&&r.height>=size*1.18&&
        r.baseline-baseline>=Math.max(1.15,r.height*.12)&&
        Math.abs(r.baseline-row.baseline)<median*.25&&
        Math.max(r.x-right,left-r.x-r.width,0)<median*.43);
      if(anchor)for(const r of group)output.set(r,[...r.text].map(c=>/[0-9]/.test(c)?scripts.super[c]:c).join(''));
    }
    group=[];
  };
  for(const r of row.runs){
    const eligible=r.height<=median*.9&&row.baseline-r.baseline>=Math.max(1.15,median*.12)&&/^[\d,，;；–—\-\s]+$/u.test(r.text)&&r.text.trim();
    if(!eligible){flush();continue;}
    const prev=group.at(-1);
    if(prev&&(Math.abs(prev.baseline-r.baseline)>Math.max(.8,median*.13)||
      r.x-prev.x-prev.width>median*.32||r.x<prev.x+prev.width-median*.3||
      Math.max(prev.height,r.height)>Math.min(prev.height,r.height)*1.32))flush();
    group.push(r);
  }
  flush();return output;
}

function scriptText(run,row,median){
  const neighbor=row.runs.filter(b=>b!==run&&b.height>=run.height*1.18&&Math.abs(b.baseline-row.baseline)<median*.25&&
    Math.max(run.x-b.x-b.width,b.x-run.x-run.width,0)<median*.36).sort((a,b)=>b.height-a.height)[0];
  const delta=neighbor?neighbor.baseline-run.baseline:0,text=run.text.trim();
  if(text.length>8||Math.abs(delta)<Math.max(1.15,(neighbor?.height??median)*.12))return run.text;
  const glyphs=delta>0?scripts.super:scripts.sub;
  const normalized=text.replace(/−/g,'-');
  return [...normalized].every(char=>glyphs[char])?[...normalized].map(char=>glyphs[char]).join(''):run.text;
}

// Hard ASCII hyphens at PDF line endings are ambiguous. Keep strong
// evidence of compounds/identifiers, otherwise retain the established
// word-unwrapping behavior. Never infer Unicode nonbreaking hyphens away.
const compoundLeads=new Set('well ill self cross high low long short single double triple multi peer time dose strain species cell tissue site gene protein model data user source state full half non quasi pseudo in vitro ex vivo'.split(' '));
const compoundTails=new Set('known dependent independent induced mediated associated related specific resistant sensitive binding bound linked derived based driven regulated type like fold rich free wide level scale first second third positive negative matched controlled treated selected'.split(' '));
function joinWrappedLine(previous,next){
  previous=previous.trimEnd();next=next.trimStart();
  if(previous.endsWith('\u00ad'))return previous.slice(0,-1)+next;
  if(/[^\s][\u2010\u2011]$/u.test(previous))return previous+next;
  if(!/[^\s]-$/u.test(previous))return previous+' '+next;
  const left=previous.match(/[\p{L}\p{N}_.-]+(?=-$)/u)?.[0]??'',right=next.match(/^[\p{L}\p{N}_]+/u)?.[0]??'';
  if(/[\p{N}\p{Lu}]$/u.test(left)||/^[\p{N}\p{Lu}]/u.test(right)||compoundLeads.has(left.toLowerCase())||compoundTails.has(right.toLowerCase())||left.toLowerCase()+'-'+right.toLowerCase()==='re-suspended')return previous+next;
  return previous.slice(0,-1)+next;
}

function fontMedian(runs){
  const sorted=[...runs].sort((a,b)=>a.height-b.height);
  const half=sorted.reduce((n,r)=>n+Math.max(1,r.text.length),0)/2;
  let count=0;for(const run of sorted){count+=Math.max(1,run.text.length);if(count>=half)return run.height;}
  return 10;
}

function makeRows(runs,median){
  const rows=[];
  // Establish real text baselines before attaching smaller superscripts/subscripts.
  const main=runs.filter(r=>r.height>=median*.82),small=runs.filter(r=>r.height<median*.82);
  for(const run of [...main.sort((a,b)=>a.baseline-b.baseline),...small]){
    let row=null,distance=Infinity;
    const tolerance=run.height<median*.82?median*.7:Math.max(2,run.height*.24);
    for(const candidate of rows){
      if(run.height<median*.82&&!candidate.runs.some(r=>run.x<=r.x+r.width+median*3&&run.x+run.width>=r.x-median*3))continue;
      const delta=Math.abs(candidate.baseline-run.baseline);
      if(delta<=tolerance&&delta<distance){row=candidate;distance=delta;}
    }
    if(!row){row={baseline:run.baseline,runs:[]};rows.push(row);}
    row.runs.push(run);
  }
  for(const row of rows)row.runs.sort((a,b)=>a.x-b.x);
  return rows.sort((a,b)=>a.baseline-b.baseline);
}

/** A gutter needs repeated evidence on both sides, not merely a page midpoint. */
function findGutter(runs,width,height,median,minRows){
  const phrases=[];
  for(const row of makeRows(runs,median)){
    let phrase=null;
    for(const run of row.runs){
      if(!phrase||run.x-(phrase.x+phrase.width)>Math.max(6,median*.6)){
        phrase={...run};phrases.push(phrase);
      }else{phrase.text+=' '+run.text;phrase.width=Math.max(phrase.width,run.x+run.width-phrase.x);}
    }
  }
  const body=phrases.filter(r=>r.baseline>height*.06&&r.baseline<height*.95&&r.height>=median*.5&&r.height<=median*1.8&&r.width>=width*.04&&r.text.trim().length>=4);
  let best=null;
  for(let cut=width*.25;cut<=width*.75;cut+=width/400){
    const left=body.filter(r=>r.x+r.width<=cut),right=body.filter(r=>r.x>=cut),crossing=body.filter(r=>r.x<cut&&r.x+r.width>cut);
    const supported=new Set(),supportY=[];
    for(const l of left){
      // Columns may use different fonts and nonmatching baselines (references,
      // captions above two columns). Require nearby text, not one shared row.
      if(crossing.some(r=>Math.abs(r.baseline-l.baseline)<median*.45))continue;
      if(right.some(r=>Math.abs(r.baseline-l.baseline)<=median*2&&r.x-(l.x+l.width)>=Math.max(8,median*.8))){
        supported.add(Math.round(l.baseline/median));supportY.push(l.baseline);
      }
    }
    const support=supported.size,minY=Math.min(...supportY),maxY=Math.max(...supportY);
    const crossed=crossing.filter(r=>r.baseline>=minY-median&&r.baseline<=maxY+median).length;
    if(support<minRows||support<crossed*.5)continue;
    const score=support-crossed*.1;
    if(!best||score>best.score||(score===best.score&&Math.abs(cut-width/2)<Math.abs(best.cut-width/2)))best={cut,score};
  }
  return best?.cut??null;
}

export function openingNoteBlocks(groups,width,height,page){
  return groups.flatMap(items=>extractPage(items,width,height,page,{minColumnRows:Infinity,openingNotes:false}).map(block=>({
    ...block,kind:'publication-note',
    text:block.text.replace(/(\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.)\s+((?:com|cn|edu|org|net)\b)/gi,'$1$2')
  })));
}
export function extractPage(items,width,height,page,{minColumnRows=4,openingNotes=true}={}){
  if(openingNotes&&page===1){
    const {body,groups}=splitOpeningNotes(items,width,height,page);
    if(groups.length)return [...extractPage(body,width,height,page,{minColumnRows,openingNotes:false}),...openingNoteBlocks(groups,width,height,page)];
  }
  const runs=items.filter(i=>typeof i.str==='string'&&i.str.trim()&&Array.isArray(i.transform))
    // Rotated journal banners belong to page decoration, never inline prose.
    .filter(i=>Math.abs(i.transform[0])>=Math.abs(i.transform[1]))
    .map(i=>{
      const size=Math.hypot(i.transform[2],i.transform[3])||Math.abs(i.height)||10;
      return {text:i.str,x:i.transform[4],baseline:height-i.transform[5],y:height-i.transform[5]-size,width:Math.abs(i.width),height:Math.max(2,size)};
    }).filter(r=>r.width>0&&Number.isFinite(r.x)&&Number.isFinite(r.y));
  if(!runs.length)return [];
  const median=fontMedian(runs),gutter=findGutter(runs,width,height,median,minColumnRows),rows=makeRows(runs,median);
  const lines=[];
  for(const row of rows){
    const raised=groupedRaisedNumbers(row,median);
    let line=null;
    for(const run of row.runs){
      const crossesGutter=gutter!==null&&line&&line.x+line.width<=gutter&&run.x>=gutter&&run.x-(line.x+line.width)>=Math.max(8,median*.8);
      if(!line||crossesGutter||run.x-(line.x+line.width)>Math.max(22,median*2)){
        line={...run,text:raised.get(run)??run.text,runs:[run],bottom:run.y+run.height};lines.push(line);
      }else{
        const gap=run.x-(line.x+line.width);
        line.text+=(gap>median*.15?' ':'')+(raised.get(run)??scriptText(run,row,median));
        line.width=Math.max(line.width,run.x+run.width-line.x);
        line.y=Math.min(line.y,run.y);line.bottom=Math.max(line.bottom,run.y+run.height);line.runs.push(run);
      }
    }
  }
  for(const line of lines){line.fontSize=fontMedian(line.runs);line.height=line.bottom-line.y;}
  let ordered;
  if(gutter!==null){
    const left=lines.filter(l=>l.x+l.width<=gutter+1),right=lines.filter(l=>l.x>=gutter-1);
    for(const line of left)line.column=0;for(const line of right)line.column=1;
    const spanning=lines.filter(l=>!left.includes(l)&&!right.includes(l)).sort((a,b)=>a.y-b.y);
    ordered=[];let lower=-Infinity;
    for(const span of [...spanning,{y:Infinity}]){
      ordered.push(...left.filter(l=>l.y>=lower&&l.y<span.y).sort((a,b)=>a.y-b.y),...right.filter(l=>l.y>=lower&&l.y<span.y).sort((a,b)=>a.y-b.y));
      if(Number.isFinite(span.y))ordered.push(span);lower=span.y;
    }
  }else ordered=lines.sort((a,b)=>a.y-b.y||a.x-b.x);
  const pitchCounts=new Map();
  for(let i=1;i<ordered.length;i++){
    if(ordered[i].column!==ordered[i-1].column)continue;
    const gap=ordered[i].y-ordered[i-1].bottom;if(gap<.5||gap>80)continue;
    const key=Math.round(gap*2)/2;pitchCounts.set(key,(pitchCounts.get(key)||0)+1);
  }
  let pitch=0,hits=0;for(const [gap,count] of pitchCounts)if(count>hits||(count===hits&&gap<pitch)){hits=count;pitch=gap;}
  if(!pitch)pitch=median*.4;
  const slack=Math.max(3,median*.35),blocks=[];let current=null;
  for(const line of ordered){
    const heading=line.fontSize>median*1.2||/^\d+(?:\.\d+)*\s+(?:introduction|methods?|materials|results|discussion|conclusions?|references)\b/i.test(line.text.trim())||/^(abstract|introduction|conclusions?|references|acknowledg(?:e)?ments)$/i.test(line.text.trim());
    const gap=current?line.y-current.bottom:Infinity;
    const indented=current&&line.x-current.x>median*.6;
    const aligned=current&&line.x<=current.x+median*.6&&line.x>=current.x-median*2;
    const continuation=current&&!heading&&current.kind!=='heading'&&current.column===line.column&&!indented&&aligned&&gap>=-1&&gap<pitch+slack&&Math.abs(line.fontSize-current.lineHeight)<median*.3;
    if(continuation){
      current.text=joinWrappedLine(current.text,line.text);
      current.x=Math.min(current.x,line.x);current.right=Math.max(current.right,line.x+line.width);current.bottom=Math.max(current.bottom,line.bottom);
    }else{
      current={text:line.text,x:line.x,firstX:line.x,y:line.y,right:line.x+line.width,bottom:line.bottom,lineHeight:line.fontSize,column:line.column,kind:heading?'heading':'text'};blocks.push(current);
    }
  }
  return blocks.map(b=>({page,kind:b.kind,text:b.text.trim(),fontSize:b.lineHeight,firstIndent:(b.firstX-b.x)/b.lineHeight,bbox:[Math.max(0,b.x/width),Math.max(0,b.y/height),Math.min(1,(b.right-b.x)/width),Math.min(1,(b.bottom-b.y)/height)]})).filter(b=>b.text);
}
