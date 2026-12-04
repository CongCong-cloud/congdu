const parts={n:'名词',v:'动词',a:'形容词',r:'副词'};

export function dictionaryBucket(lemma){
  let hash=2166136261;
  for(let index=0;index<lemma.length;index++)hash=Math.imul(hash^lemma.charCodeAt(index),16777619);
  return (hash>>>0)%64;
}

export function createStudyDictionary(load){
  const cache=new Map();
  async function entries(lemma){
    const bucket=dictionaryBucket(lemma);
    if(!cache.has(bucket)){
      if(cache.size>=8)cache.delete(cache.keys().next().value);
      cache.set(bucket,Promise.resolve().then(()=>load(bucket)).catch(error=>{cache.delete(bucket);throw error;}));
    }
    return (await cache.get(bucket))[lemma];
  }
  return async term=>{
    const lemma=term.normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();
    if(!/^[a-z][a-z' -]*$/.test(lemma))return [];
    const alternatives=[lemma];
    if(lemma.endsWith('ies'))alternatives.push(lemma.slice(0,-3)+'y');
    if(lemma.endsWith('ing'))alternatives.push(lemma.slice(0,-3),lemma.slice(0,-3)+'e',lemma.slice(0,-4));
    if(lemma.endsWith('ed'))alternatives.push(lemma.slice(0,-1),lemma.slice(0,-2),lemma.slice(0,-3));
    if(lemma.endsWith('es'))alternatives.push(lemma.slice(0,-2));
    if(lemma.endsWith('s'))alternatives.push(lemma.slice(0,-1));
    for(const alternative of alternatives.filter(Boolean)){
      const found=await entries(alternative);
      if(!found)continue;
      return Object.entries(parts).flatMap(([part,pos])=>(found[part]??[]).map((gloss,index)=>({
        id:part+(index+1),pos,gloss,lemma:alternative
      })));
    }
    return [];
  };
}
