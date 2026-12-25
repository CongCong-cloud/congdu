/** Separate positively identified publisher sidebars and notes from page 1.
 * Do not move ordinary text based only on a small font or left-column position.
 * Items remain unchanged, including their original PDF positions.
 */
export function splitOpeningNotes(items,width,height,page){
  if(page!==1||!width||!height)return {body:items,groups:[]};
  const runs=items.flatMap((item,index)=>{
    if(typeof item.str!=='string'||!item.str.trim()||!Array.isArray(item.transform))return [];
    const [a,b,c,d,x,y]=item.transform;
    if(Math.abs(b)>Math.abs(a)*.32)return [];
    return [{index,text:item.str.trim(),x:x/width,right:(x+Math.abs(item.width))/width,y:1-y/height,size:Math.hypot(c,d)||Math.abs(a)}];
  });
  // Explicit publication labels must coexist with a distinct main text region.
  const strip=runs.filter(r=>r.x<.285&&r.right<=.288&&r.y>.15&&r.y<.94);
  const labels=pattern=>strip.filter(r=>pattern.test(r.text));
  const editorial=labels(/^Edited by:?$/i).length&&labels(/^Reviewed by:?$/i).length&&labels(/^\*?\s*Correspondence:?$/i).length;
  const dates=labels(/^(?:Received|Accepted|Published)\b/i);
  const cite=labels(/^Cite this\s*:/i),received=labels(/^Received\b/i),accepted=labels(/^Accepted\b/i),doi=labels(/^DOI\s*:/i);
  const citationSidebar=cite.length&&received.length&&accepted.length&&doi.length;
  const mainEvidence=runs.filter(r=>r.x>=.285&&r.right>.62&&r.right-r.x>.15&&r.y>.12&&r.y<.8).length;
  if((!editorial&&!citationSidebar)||mainEvidence<5)return {body:items,groups:[]};
  const anchors=editorial?[...labels(/^(?:Edited by|Reviewed by|\*?\s*Correspondence|Specialty section|Citation)\s*:?$/i),...dates]:[...cite,...received,...accepted,...doi];
  const first=Math.min(...anchors.map(r=>r.y))-.008,last=Math.max(...anchors.map(r=>r.y));
  const sizeCap=Math.max(...anchors.map(r=>r.size))*1.13;
  const end=editorial?Math.min(.939,last+.125):Math.min(.61,last+.035);
  const sidebar=strip.filter(r=>r.y>=first&&r.y<=end&&r.size<=sizeCap);
  const groups=[];
  const used=new Set();
  function add(rows){
    const unique=rows.filter(r=>!used.has(r.index));
    if(!unique.length)return;
    unique.forEach(r=>used.add(r.index));
    groups.push(unique.map(r=>items[r.index]));
  }
  // RSC's left masthead is not the article title. Confirm both the labels
  // and journal-specific citation line before removing the masthead.
  const isRsc=citationSidebar&&strip.some(r=>/^RSC Adv\.?$/i.test(r.text));
  if(isRsc){
    add(runs.filter(r=>r.y<.16&&r.x<.12&&r.right<=.31&&/^(?:RSC Advances|PAPER)$/i.test(r.text)));
    const footer=runs.filter(r=>r.y>=.95&&r.size<=sizeCap);
    if(footer.some(r=>/^RSC Adv\.?$/i.test(r.text)))add(footer);
  }
  add(sidebar);
  // The bottom-left author-affiliation/ESI note on this article layout
  // must not be inserted between the two body columns. Require small type,
  // recognizable affiliation and contact/ESI evidence together.
  if(citationSidebar){
    const lower=runs.filter(r=>r.x<.5&&r.right<=.512&&r.y>=.817&&r.y<=.945&&r.size<=sizeCap);
    const institution=lower.filter(r=>/\b(?:School|Department|Institute|University|Laborator(?:y|ies))\b/i.test(r.text));
    const contact=lower.some(r=>/\bE-?mail\s*:/i.test(r.text));
    const supplementary=lower.some(r=>/\(ESI\)|\bElectronic supplementary\b/i.test(r.text))||
      lower.some(r=>/^Electronic$/i.test(r.text))&&lower.some(r=>/^supplementary$/i.test(r.text));
    const marker=lower.some(r=>/^[ab†‡]$/.test(r.text));
    if(institution.length&&contact&&(supplementary||marker)){
      const top=Math.min(...institution.map(r=>r.y))-.016;
      add(lower.filter(r=>r.y>=top));
    }
  }
  if(!used.size)return {body:items,groups:[]};
  return {body:items.filter((_,i)=>!used.has(i)),groups};
}
