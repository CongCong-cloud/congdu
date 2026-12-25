import {translatableBlock} from './reader-helpers.mjs';

// Keep the existing four-block default; the explicit zero preference must survive reload.
export function normalizePrefetch(value){
  const n=value===null||value===undefined||value===''?4:Number(value);
  return [0,2,4].includes(n)?n:4;
}
export function viewportTranslationQueue(elements,byId,translations,errors,box,prefetch){
  const screen=elements.filter(el=>{
    const r=el.getBoundingClientRect();
    return r.bottom>box.top+8&&r.top<box.bottom-12;
  });
  const usable=el=>{
    const id=el.dataset.blockId,b=byId.get(id);
    return b&&!translations[id]&&!errors[id]&&translatableBlock(b);
  };
  const visible=screen.filter(usable);
  // A fully cached viewport needs no speculative translation.
  if(!visible.length)return [];
  const tail=elements.indexOf(screen[screen.length-1]);
  const ahead=elements.slice(tail+1).filter(usable).slice(0,normalizePrefetch(prefetch));
  const seen=new Set();
  return [...visible,...ahead].flatMap(el=>{
    const id=el.dataset.blockId;
    if(seen.has(id))return [];
    seen.add(id);return [byId.get(id)];
  });
}
