// Text-layer recovery is deliberately separate from canvas rendering.
// Only source-code/font evidence may change a glyph, never nearby words.
const suspicious=/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\uFFFD\p{Co}]/u;
export function unresolvedGlyphCount(value=''){return [...value].filter(char=>suspicious.test(char)).length;}
const named=new Map(Object.entries({
  minus:'−',multiply:'×',divide:'÷',plus:'+',plusminus:'±',equal:'=',notequal:'≠',lessequal:'≤',greaterequal:'≥',
  arrowleft:'←',arrowright:'→',arrowboth:'↔',bullet:'•',periodcentered:'·',degree:'°',
  fi:'fi',fl:'fl',ff:'ff',ffi:'ffi',ffl:'ffl',ft:'ft',
  f_i:'fi',f_l:'fl',f_f:'ff',f_f_i:'ffi',f_f_l:'ffl',f_t:'ft'
}));
const ligatures=new Map([['ﬀ','ff'],['ﬁ','fi'],['ﬂ','fl'],['ﬃ','ffi'],['ﬄ','ffl'],['ﬅ','st'],['ﬆ','st']]);
function safeNamedGlyph(name){
  if(typeof name!=='string')return null;
  if(named.has(name))return named.get(name);
  // An explicit Unicode glyph name is evidence only when it names an
  // assigned, non-private, non-control scalar; reject surrogates.
  const match=name.match(/^uni([0-9a-f]{4}(?:[0-9a-f]{4})*)$/i)||name.match(/^u([0-9a-f]{4,6})$/i);
  if(!match)return null;
  const codes=(name.startsWith('uni')?match[1].match(/.{4}/g):[match[1]]).map(x=>parseInt(x,16));
  if(codes.some(n=>n<0x21||n>0x10ffff||n>=0xd800&&n<=0xdfff))return null;
  const decoded=String.fromCodePoint(...codes);
  if([...decoded].some(c=>suspicious.test(c)||/[\p{Cn}\p{Cf}\p{Z}]/u.test(c)))return null;
  return [...decoded].map(c=>ligatures.get(c)??c).join('');
}
// Verified against the rendered, open-access RSC PDF:
// 10.1039/d2ra00199c, exact PDF ID pair, original font and character codes.
// SHA-256 of audited file: a609c41bae38f86db9946ba4523592a55a2832d86ca0a30bfb2e59743a7274cf.
// Valid-but-false Latin characters are repaired ONLY in this profile.
const RSC_FINGERPRINTS=['42c9d9c3cae4eb5e5280a02e854342d1','44302d33432d39322d37382d36322d32'];
const profile=new Map();
function record(font,code,raw,name,value){profile.set(font+'|'+code+'|'+raw,{name,value});}
record('DHGGKG+AdvP4C4E74',1,'\u0001','C0','−');
record('DHGGKG+AdvP4C4E74',3,'\u0003','C2','×');
record('DHGGKG+AdvP4C4E74',188,'¼','onequarter','=');
record('DHGGKG+AdvP4C4E74',33,'!','exclam','→');
record('DHGGKG+AdvP4C4E74',254,'þ','thorn','+');
record('DHGGKE+AdvPS3EA34C',99,'c','c','˙');
record('DHGGPG+AdvPS44A44B',36,'$','dollar','˙');
record('DHGGPH+AdvPS40C6FB',47,'/','slash','→');
record('DHGGLN+AdvPS3F4C13',109,'m','m','μ');
record('DHGGLN+AdvPS3F4C13',68,'D','D','Δ');
record('DHGGPJ+AdvP4C4E51',58,':','colon','.');
record('DHGGKM+AdvOT999035f4+e1',1,'\ue104','uniE104','fl');
record('DHGGKM+AdvOT999035f4+e1',3,'\ue103','uniE103','fi');
record('DHGGLP+AdvOT999035f4+e0',1,'\ue09d','uniE09D','ft');
record('DHGHAJ+AdvOTaa6301a5.B+e1',1,'\ue103','uniE103','fi');
export function hasVerifiedProfile(fingerprints){return Array.isArray(fingerprints)&&fingerprints.length===2&&RSC_FINGERPRINTS.every((f,i)=>f===fingerprints[i]);}
export function resolveGlyph({fingerprints,fontName,code,raw,glyphName}){
  if(hasVerifiedProfile(fingerprints)){
    const known=profile.get(fontName+'|'+code+'|'+raw);
    if(known&&known.name===glyphName)return {value:known.value,evidence:'verified-profile'};
  }
  if([...String(raw??'')].length!==1||!suspicious.test(raw))return null;
  const value=safeNamedGlyph(glyphName);
  return value?{value,evidence:'standard-glyph-name'}:null;
}
export function collectGlyphRepairs(operators,OPS,getFont,fingerprints){
  const candidates=new Map(),stack=[];
  let current=null;
  for(let i=0;i<operators.fnArray.length;i++){
    const op=operators.fnArray[i],args=operators.argsArray[i];
    if(op===OPS.setFont){current=args?.[0]??null;continue;}
    if(op===OPS.save||op===OPS.paintFormXObjectBegin||op===OPS.beginGroup){stack.push(current);continue;}
    if(op===OPS.restore||op===OPS.paintFormXObjectEnd||op===OPS.endGroup){current=stack.pop()??null;continue;}
    if(op!==OPS.showText||!current||!Array.isArray(args?.[0]))continue;
    let font;try{font=getFont(current)}catch{continue;}
    for(const glyph of args[0]){
      if(!glyph||typeof glyph!=='object'||typeof glyph.unicode!=='string'||[...glyph.unicode].length!==1||!Number.isInteger(glyph.originalCharCode))continue;
      const code=glyph.originalCharCode,raw=glyph.unicode;
      const glyphName=font?.differences?.[code]??font?.defaultEncoding?.[code];
      const fix=resolveGlyph({fingerprints,fontName:font?.name,code,raw,glyphName});
      // Retain unchanged candidates too: two codes mapped to the same raw
      // character in one font must never be repaired ambiguously.
      const key=current+'\0'+raw;
      if(!candidates.has(key))candidates.set(key,new Map());
      const value=fix?.value??raw, choices=candidates.get(key);
      choices.set(value,fix?.evidence??null);
    }
  }
  const repairs=new Map(),ambiguous=new Set();
  for(const [key,choices] of candidates){
    if(choices.size!==1){ambiguous.add(key);continue;}
    const [value,evidence]=choices.entries().next().value;
    if(evidence)repairs.set(key,{value,evidence});
  }
  return {repairs,ambiguous};
}
export function applyGlyphRepairs(items,compiled){
  let standard=0,verified=0,unresolved=0;
  const repaired=items.map(item=>{
    if(typeof item.str!=='string'||typeof item.fontName!=='string')return item;
    let changed=false;
    const str=[...item.str].map(raw=>{
      const entry=compiled.repairs.get(item.fontName+'\0'+raw);
      if(!entry){if(suspicious.test(raw))unresolved++;return raw;}
      changed=true;if(entry.evidence==='verified-profile')verified++;else standard++;return entry.value;
    }).join('');
    return changed?{...item,str}:item;
  });
  return {items:repaired,standard,verified,unresolved};
}
const pageCache=new WeakMap();
export function recoverPdfText(page,fingerprints,OPS){
  let pending=pageCache.get(page);
  if(pending)return pending;
  pending=(async()=>{
    const content=await page.getTextContent();
    if(!hasVerifiedProfile(fingerprints)&&!content.items.some(item=>typeof item.str==='string'&&unresolvedGlyphCount(item.str)))return content;
    // Load operator/font records only for potentially damaged pages or a
    // verified profile; a failed inspection leaves raw text untouched.
    try{
      const ops=await page.getOperatorList();
      const result=applyGlyphRepairs(content.items,collectGlyphRepairs(ops,OPS,id=>page.commonObjs.get(id),fingerprints));
      return result.standard||result.verified?{...content,items:result.items}:content;
    }catch{return content;}
  })().catch(error=>{pageCache.delete(page);throw error;});
  pageCache.set(page,pending);return pending;
}
