import {deskIndex} from './desk-index.mjs';

// A short allowlist avoids interpreting capitalized sentence openings as taxa.
// Full names in the paper also supply their abbreviated spellings.
const genera='Escherichia Salmonella Bacillus Staphylococcus Streptococcus Pseudomonas Mycobacterium Clostridium Clostridioides Klebsiella Lactobacillus Vibrio Helicobacter Acinetobacter Enterococcus Yersinia Listeria Corynebacterium Streptomyces Rhizobium Agrobacterium Thermus Saccharomyces Schizosaccharomyces Candida Aspergillus Penicillium Plasmodium Toxoplasma Trypanosoma Leishmania Arabidopsis Oryza Zea Solanum Triticum Nicotiana Glycine Populus Pinus Quercus Homo Mus Rattus Drosophila Caenorhabditis Danio Xenopus Gallus Bos Sus Canis Felis Apis'.split(' ');
const full=new RegExp('(?<![A-Za-z])('+genera.join('|')+')\\s+([a-z][a-z-]{2,35})(?![A-Za-z-])','g');
const stop=new Set('and are can was with from were strains strain cells species spp subsp var the that which show shows has have had this for but not containing may gene genes bacteria isolated infection infections growth group protein proteins complex family genus into under between through also compared'.split(' '));
const shortNames='E.coli B.subtilis S.aureus S.cerevisiae M.tuberculosis M.smegmatis M.bovis H.sapiens M.musculus D.melanogaster C.elegans A.thaliana D.rerio O.sativa Z.mays P.aeruginosa C.albicans H.pylori S.enterica'.split(' ');
const latin=/(?<![A-Za-z])([A-Z])\.\s*([a-z][a-z-]{2,35})(?![A-Za-z-])/g;
const citations=/\[\s*\d{1,4}(?:\s*[,，;；–—-]\s*\d{1,4})*\s*\]|\(\s*\d{1,4}(?:\s*[,;–—-]\s*\d{1,4})*\s*\)|（\s*\d{1,4}(?:\s*[,，；–—-]\s*\d{1,4})*\s*）/g;
export function referenceNumbers(value){
  const numbers=[];
  for(const group of value.slice(1,-1).split(/[,，;；]/)){
    const [a,b]=group.trim().split(/[–—-]/).map(Number);
    if(!a||a>=1900&&a<=2099||b!==undefined&&(b<a||b-a>50))return [];
    for(let n=a;n<=(b??a);n++)numbers.push(n);
  }
  return numbers;
}

export function academicFormatter(blocks){
  const names=new Set(shortNames);
  for(const b of blocks){
    for(const m of (b.caption||b.text||'').matchAll(full)){
      if(!stop.has(m[2]))names.add(m[1][0]+'.'+m[2]);
    }
  }
  const {references:refs,bibliographyIds,bareNumbered}=deskIndex(blocks);
  const numbers=new Set(refs.map(r=>r.number));
  const bibliography=new Set([...bibliographyIds,...blocks.filter(b=>b.kind==='publication-note').map(b=>b.id)]);
  const cache=new Map();
  return function format(text,id){
    const isRef=bibliography.has(id);
    const key=Number(isRef)+text;
    if(cache.has(key))return cache.get(key);
    const spans=[];
    function put(start,end,kind,refs){
      if(end>start)spans.push({start,end,kind,refs});
    }
    for(const m of text.matchAll(full))if(!stop.has(m[2]))put(m.index,m.index+m[0].length,'species');
    for(const m of text.matchAll(latin))if(names.has(m[1]+'.'+m[2]))put(m.index,m.index+m[0].length,'species');
    if(!isRef&&numbers.size)for(const m of text.matchAll(citations)){
      // Bare-number bibliography styles (e.g. RSC) use raised references;
      // plain parenthesized numbers commonly label equations or list items.
      if(bareNumbered&&!m[0].startsWith('['))continue;
      const before=text.slice(Math.max(0,m.index-32),m.index);
      if(!before.trim()||(/\b[a-zA-Z]$/.test(before)&&m[0].startsWith('['))||/(?:\b(?:fig(?:ure)?|eq(?:uation|n)?|table|section|appendix|step|panel|chapter)s?\.?|图|表|式|公式|方程|步骤|第|[=+×÷])\s*$/i.test(before))continue;
      const ids=referenceNumbers(m[0]);
      if(ids.length&&ids.every(n=>numbers.has(n)))put(m.index,m.index+m[0].length,'cite',ids.join(','));
    }

    // Leave identifiers in web addresses and file paths intact.
    // Preserve already-raised PDF glyphs and only link unambiguous complete
    // numeric citations after prose punctuation. Keep powers/chemical
    // charges, unresolved groups and partially raised ranges untouched.
    if(!isRef&&numbers.size)for(const m of text.matchAll(/[⁰¹²³⁴⁵⁶⁷⁸⁹]+(?:\s*[,，;；–—-]\s*[⁰¹²³⁴⁵⁶⁷⁸⁹]+)*/gu)){
      const before=text.slice(Math.max(0,m.index-16),m.index),after=text.slice(m.index+m[0].length);
      const proseEnd=/[\p{L})\]’”][.,;]$/u.test(before);
      // A clearly separated raised group may follow a scientific token at
      // the end of prose (e.g. L⁻¹.⁶,⁷ or HO˙.⁵⁰,⁵¹). Require a grouped
      // reference, not an isolated exponent; ordinary arithmetic remains raw.
      const scientificEnd=/[,，;；–—-]/u.test(m[0])&&/(?:[A-Z][A-Za-z0-9]{0,8}(?:[₀-₉˙]+[⁺⁻⁰¹²³⁴⁵⁶⁷⁸⁹]*|[⁺⁻][⁰¹²³⁴⁵⁶⁷⁸⁹]+)|(?:μ?g|mg|mL|L|s|min|h|mol|cm|mm|nm|μm)[⁻⁺][⁰¹²³⁴⁵⁶⁷⁸⁹]+)[.,;]$/u.test(before);
      if((!proseEnd&&!scientificEnd)||/^(?:\s*[,，;；–—-]\s*)?[\d⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼]/u.test(after)||/^[\p{L}]/u.test(after))continue;
      const decoded=m[0].replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]/gu,c=>String('⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(c)));
      const ids=referenceNumbers('['+decoded+']');
      if(ids.length&&ids.every(n=>numbers.has(n)))put(m.index,m.index+m[0].length,'native-cite',ids.join(','));
    }
    const protectedRanges=[...text.matchAll(/(?:https?:\/\/|www\.|doi:|10\.\d{4,9}\/)\S+/gi)].map(m=>[m.index,m.index+m[0].length]);
    // Identify formula atom counts separately from a polyatomic ion charge. A
    // whitelist avoids turning arbitrary model numbers into chemical notation.
    for(const m of text.matchAll(/(?<![A-Za-z0-9_])(?<formula>H2PO4|HPO4|PO4|SO4|SO3|HCO3|CO3|NO3|NO2|NH4|OH)(?<mark>\^\{?|)(?<charge>[1-4]?[+−-])(?<end>\}?)(?![A-Za-z0-9_+−-])/g)){
      const {formula,mark,charge,end}=m.groups;
      if((mark==='^{')!==Boolean(end))continue;
      for(const d of formula.matchAll(/\d+/g))put(m.index+d.index,m.index+d.index+d[0].length,'sub');
      const start=m.index+formula.length,at=start+mark.length;
      put(start,at,'syntax');put(at,at+charge.length,'sup');put(at+charge.length,at+charge.length+end.length,'syntax');
    }
    // Explicit notation stays in the text layer, including delimiters.
    for(const m of text.matchAll(/(?<=[a-zA-Z0-9α-ωΑ-Ω)])([_^])(?:\{([a-zA-Z0-9α-ωΑ-Ω+−-]{1,12})\}|([+−-]?\d{1,4}|[ijkmnxyzdt]))(?![a-zA-Z0-9_])/gu)){
      if(m[1]==='_'&&/[A-Za-z]{2}$/.test(text.slice(Math.max(0,m.index-2),m.index)))continue;
      const start=m.index+(m[2]?2:1),end=start+(m[2]||m[3]).length;
      put(m.index,start,'syntax');put(start,end,m[1]==='^'?'sup':'sub');put(end,m.index+m[0].length,'syntax');
    }
    for(const m of text.matchAll(/(?<![A-Za-z0-9])(?:H2O2?|CO2|O2|N2|H2|NH3|CH4|H2SO4|H2CO3|Na2SO4|CaCO3|C6H12O6|NO2|SO2|MgCl2|CaCl2|NaHCO3|H2PO4|HPO4|HCO3|NH4|PO4|SO4|SO3|CO3|NO3)(?![A-Za-z0-9])/g)){
      for(const digit of m[0].matchAll(/\d+/g))put(m.index+digit.index,m.index+digit.index+digit[0].length,'sub');
    }
    for(const m of text.matchAll(/(?<![A-Za-z0-9])(?:Na|K|H|Cl|NADP?|Ca|Mg|Fe|Zn|Cu|Mn|Al|Li|NH4|HCO3|SO4|PO4)([23]?[+−-])(?![A-Za-z0-9+−])/g)){
      const end=m.index+m[0].length;
      put(end-m[1].length,end,'sup');
    }
    for(const m of text.matchAll(/(?<![A-Za-z0-9])(?:OD(?:260|280|600)|K[dDmM]|IC50|EC50|Vmax)(?![A-Za-z0-9])/g)){
      const length=/^(OD|EC|IC)/.test(m[0])?2:1;
      put(m.index+length,m.index+m[0].length,'sub');
    }
    for(const m of text.matchAll(/(?<![A-Za-z0-9])m[56](?:d?A(?:MP)?|C)(?![A-Za-z0-9])/g)){
      put(m.index+1,m.index+2,'sup');
    }
    for(const m of text.matchAll(/(?<![A-Za-z])(?:mg|kg|g|mL|L|mm|cm|nm|m|s|min|h|mol|μmol|µmol)([−-][123])(?![A-Za-z0-9])/g)){
      const end=m.index+m[0].length;put(end-2,end,'sup');
    }
    for(const m of text.matchAll(/[α-ωΑ-Ωµ±×÷≈≠≤≥∞∑∏∫√∂∇∈∝→←↔⇌−°‰]+/gu))put(m.index,m.index+m[0].length,'symbol');
    for(const m of text.matchAll(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁱⁿ₀-₉₊₋₌₍₎]+/gu))put(m.index,m.index+m[0].length,'native');
    const clean=[];
    for(const span of spans.sort((a,b)=>a.start-b.start||b.end-a.end)){
      if(protectedRanges.some(([a,b])=>span.start<b&&span.end>a))continue;
      if(!clean.length||clean.at(-1).end<=span.start)clean.push(span);
    }
    if(cache.size>=3000)cache.delete(cache.keys().next().value);
    cache.set(key,clean);return clean;
  };
}
