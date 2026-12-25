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

// Case-sensitive candidates only. Keep the decision to lock a spelling with the reader.
export function identifiers(text){
  return [...new Set(text.match(/(?<![A-Za-z0-9_])(?:[A-Za-z]{2,9}-?\d{1,5}[A-Za-z]{0,3}|[A-Z]{2,8}-[α-ωΑ-Ω]|[a-z]{2,5}[A-Z][0-9]?)(?![A-Za-z0-9_])/gu)||[])];
}
export function suggestions(blocks){
  const found=new Map();
  for(const b of blocks){
    const text=b.caption||b.text||'';
    for(const m of text.matchAll(/\(([A-Z]{2,8})\)/g)){
      const words=text.slice(Math.max(0,m.index-140),m.index).trim().split(/\s+/).slice(-m[1].length);
      if(words.map(w=>w[0]).join('').toUpperCase()===m[1])found.set(m[1],words.join(' '));
    }
    for(const name of identifiers(text))if(!found.has(name))found.set(name,'');
    if(found.size>=200)break;
  }
  return [...found].sort((a,b)=>Number(!!b[1])-Number(!!a[1])).slice(0,200);
}
export function missingNames(source,translation){
  const present=new Set(identifiers(translation));
  return identifiers(source).filter(t=>!present.has(t));
}
