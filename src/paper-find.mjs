// Keep a map from the normalized stream to the text layer's UTF-16 offsets.
export function compact(text,map){
  let out='';
  for(let i=0;i<text.length;i++){
    if(/[\s\u00ad\u200b]/u.test(text[i]))continue;
    const folded=text[i].normalize('NFKC').toLowerCase();
    out+=folded;
    if(map)for(let j=0;j<folded.length;j++)map.push(i);
  }
  return out;
}
export function indexes(text,needle){
  if(!needle)return [];
  const offsets=[];
  for(let i=text.indexOf(needle);i>=0;i=text.indexOf(needle,i+needle.length))offsets.push(i);
  return offsets;
}
export function ranges(node,needle){
  const walker=document.createTreeWalker(node,NodeFilter.SHOW_TEXT);
  const nodes=[],map=[];
  let source='';
  while(walker.nextNode()){
    const part=walker.currentNode;
    if(part.parentElement.closest('button,.question-marker,[aria-hidden=true]'))continue;
    nodes.push({part,offset:source.length});source+=part.nodeValue;
  }
  let cursor=0;
  function locate(offset){
    while(cursor+1<nodes.length&&nodes[cursor+1].offset<=offset)cursor++;
    const item=nodes[cursor];
    return [item.part,offset-item.offset];
  }
  return indexes(compact(source,map),needle).map(i=>{
    const range=document.createRange(),[start,a]=locate(map[i]),[end,b]=locate(map[i+needle.length-1]);
    range.setStart(start,a);range.setEnd(end,b+1);return range;
  });
}

// Mark only the current source/translation container for a temporary CSS reveal.
// Each search effect owns its marker and clears it on navigation or teardown.
export function markSearchTarget(previous,element){
  const next=element?.closest?.(".inline-translation,.figure-caption-text,.reflow-block>p")??null;
  if(previous===next)return next;
  previous?.removeAttribute("data-paper-find-match");
  next?.setAttribute("data-paper-find-match","");
  return next;
}
