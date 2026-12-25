// Bounded Markdown parser for generated answers. Never interprets HTML,
// executes links or evaluates TeX; retains literal scientific tokens.
const listMatch=/^(\s*)([-+*]|\d+[.)])\s+(.*)$/;
const heading=/^ {0,3}(#{1,6})\s+(.+)$/;
const fence=/^ {0,3}(\x60{3,}|~{3,})[^\n]*$/;
const rule=/^ {0,3}(?:-{3,}|\*{3,}|_{3,})\s*$/;
const quote=/^ {0,3}>\s?/;
const indentOf=l=>(l.match(/^\s*/)?.[0]??'').replace(/\t/g,'    ').length;
function marker(line){
 const m=line.match(listMatch);if(!m)return null;
 const ordered=/^\d/.test(m[2]);
 return {indent:indentOf(line),ordered,start:ordered?Number.parseInt(m[2],10):null,text:m[3]};
}
const special=line=>heading.test(line)||fence.test(line)||rule.test(line)||quote.test(line)||!!marker(line);
const joinSoft=(left,right)=>{
 const a=left.trimEnd(),b=right.trimStart();
 if(!a||!b)return a+b;
 // Soft line wrap is not a paragraph break; avoid artificial CJK gaps.
 return a+(/[-‐‑]$/.test(a)||/[\p{Script=Han}，。；：！？、）】》]$/u.test(a)&&/^[\p{Script=Han}，。；：！？、）】》]/u.test(b)||/^[，。；：！？、）】》,.!?;:]/u.test(b)?'':' ')+b;
};
function paragraph(lines){
 let result='';
 for(const [i,line] of lines.entries()){
  const hard=/ {2,}$/.test(line),content=line.trim();
  result=i===0?content:result.endsWith('\n')?result+content:joinSoft(result,content);
  if(hard&&i<lines.length-1)result+='\n';
 }
 return result;
}
export function parseAnswerMarkdown(value,depth=0){
 const lines=Array.isArray(value)?value:String(value??'').replace(/\r\n?/g,'\n').split('\n');
 if(depth>8)return [{kind:'paragraph',text:paragraph(lines)}];
 const blocks=[];let i=0;
 while(i<lines.length){
  const raw=lines[i],trim=raw.trim();
  if(!trim){i++;continue}
  const fm=raw.match(fence);
  if(fm){
   const char=fm[1][0],length=fm[1].length,content=[];i++;
   while(i<lines.length&&!new RegExp('^ {0,3}'+(char==='~'?'~':'\\x60')+'{'+length+',}\\s*$').test(lines[i]))content.push(lines[i++]);
   if(i<lines.length)i++;
   blocks.push({kind:'code',text:content.join('\n')});continue;
  }
  const hm=raw.match(heading);
  if(hm){blocks.push({kind:'heading',level:hm[1].length,text:hm[2].replace(/\s+#+\s*$/,'')});i++;continue}
  if(rule.test(raw)){blocks.push({kind:'rule'});i++;continue}
  if(quote.test(raw)){
   const quoted=[];while(i<lines.length&&quote.test(lines[i]))quoted.push(lines[i++].replace(quote,''));
   blocks.push({kind:'quote',children:parseAnswerMarkdown(quoted,depth+1)});continue;
  }
  const first=marker(raw);
  if(first){
   const items=[],base=first.indent,ordered=first.ordered;
   while(i<lines.length){
    const m=marker(lines[i]);if(!m||m.indent!==base||m.ordered!==ordered)break;
    const content=[m.text];i++;let afterBlank=false;
    while(i<lines.length){
     const l=lines[i],next=marker(l),indent=indentOf(l);
     if(!l.trim()){
      const following=lines[i+1];
      if(following!==undefined&&following.trim()&&(indentOf(following)>base||marker(following)?.indent===base)){
       content.push('');i++;afterBlank=true;continue;
      }
      break;
     }
     if(next&&next.indent<=base)break;
     if(indent>base){content.push(l.replace(/\t/g,'    ').slice(Math.min(indent,base+2)));i++;afterBlank=false;continue;}
     if(afterBlank||special(l))break;
     // Lazy continuation, never swallowing a new heading/list.
     content.push(l);i++;
    }
    items.push({value:m.start,children:parseAnswerMarkdown(content,depth+1)});
   }
   blocks.push({kind:'list',ordered,start:first.start,items});continue;
  }
  const plain=[raw];i++;
  while(i<lines.length&&lines[i].trim()&&!special(lines[i]))plain.push(lines[i++]);
  blocks.push({kind:'paragraph',text:paragraph(plain)});
 }
 return blocks;
}
export function parseAnswerInline(value,depth=0){
 const text=String(value??'');
 if(depth>5)return [{kind:'text',text}];
 const out=[];
 const pattern=/(\x60[^\x60\n]+\x60|\*\*.+?\*\*|__.+?__|\*(?!\*)[^*\n]+\*|\[\d+\]|\n)/g;
 let cursor=0;
 const pushPlain=s=>{if(s)out.push({kind:'text',text:s})};
 for(const m of text.matchAll(pattern)){
  let before=text.slice(cursor,m.index),part=m[0];
  // Only citation-adjacent punctuation spacing, not English words/code.
  if(/^\[\d+\]$/.test(part))before=before.replace(/([（(【])\s+$/u,'$1');
  pushPlain(before);
  if(part==='\n')out.push({kind:'break'});
  else if(part[0]==='\x60')out.push({kind:'code',text:part.slice(1,-1)});
  else if(part.startsWith('**')||part.startsWith('__'))out.push({kind:'strong',children:parseAnswerInline(part.slice(2,-2),depth+1)});
  else if(part.startsWith('*'))out.push({kind:'em',children:parseAnswerInline(part.slice(1,-1),depth+1)});
  else if(/^\[\d+\]$/.test(part))out.push({kind:'citation',text:part,id:Number(part.slice(1,-1))});
  cursor=m.index+part.length;
  if(/^\[\d+\]$/.test(part)){const trailing=text.slice(cursor).match(/^\s+(?=[）)】。，；：！？])/u);if(trailing)cursor+=trailing[0].length;}
 }
 pushPlain(text.slice(cursor));return out;
}
