// Compare literal tokens only. A changed notation can be valid, so this is a review aid.
function tokens(value){
  const text=value.normalize('NFKC').replace(/[−–]/g,'-').replace(/(\d)\s+%/g,'$1%')
    .replace(/(\d),(?=\d{3}(?!\d))/g,'$1');
  const items=[];
  for(const m of text.matchAll(/\[\s*\d+(?:\s*[,-]\s*\d+)*\s*\]|(?<![a-zA-Z0-9])(?:[<>≤≥]=?\s*)?[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?%?(?![a-zA-Z0-9])/g))
    items.push(m[0].replace(/\s/g,''));
  return items;
}
export function missingTokens(source,translation){
  if(!source||!translation)return [];
  const found=new Map();
  for(const token of tokens(translation))found.set(token,(found.get(token)||0)+1);
  const missing=new Set();
  for(const token of tokens(source)){
    if(found.get(token))found.set(token,found.get(token)-1);
    else missing.add(token);
  }
  return [...missing];
}
