import type {ReactNode} from 'react';
import {academicFormatter} from './academic-type.mjs';
import {parseAnswerMarkdown,parseAnswerInline} from './answer-markdown.mjs';

// Use the conservative reader formatter without changing original glyphs.
// Explicit/unknown TeX remains literal text, never HTML or evaluated math.
type AnnotationSpan={start:number;end:number;kind:string};
type InlineToken={kind:string;text?:string;id?:number;children?:InlineToken[]};
type AnswerNode={kind:string;text?:string;level?:number;children?:AnswerNode[];ordered?:boolean;start?:number|null;items?:{value:number|null;children:AnswerNode[]}[]};
const scientific=academicFormatter([]);
function scientificText(text:string):ReactNode[]{
 const spans=(scientific(text,'') as AnnotationSpan[]).filter(s=>['species','sub','sup'].includes(s.kind)
   && !/[_^{}\\]/.test(text.slice(Math.max(0,s.start-2),Math.min(text.length,s.end+1))));
 let cursor=0;const out:ReactNode[]=[];
 for(const s of spans){
  if(s.start>cursor)out.push(text.slice(cursor,s.start));
  const Tag=s.kind==='species'?'i':s.kind==='sub'?'sub':'sup';
  out.push(<Tag key={s.start}>{text.slice(s.start,s.end)}</Tag>);cursor=s.end;
 }
 if(cursor<text.length)out.push(text.slice(cursor));
 return out;
}
export function AnswerBody<T extends {id?:number}>({text,sources,onSource}:{text:string;sources:T[];onSource:(source:T)=>void}){
 const byId=new Map(sources.map(s=>[s.id,s]));
 function renderInline(tokens:InlineToken[]):ReactNode[]{
  return tokens.map((token,i)=>{
   if(token.kind==='text')return <span key={i}>{scientificText(token.text??'')}</span>;
   if(token.kind==='break')return <br key={i} />;
   if(token.kind==='code')return <code key={i}>{token.text}</code>;
   if(token.kind==='strong'||token.kind==='em'){
    const Tag=token.kind;
    return <Tag key={i}>{renderInline(token.children??[])}</Tag>;
   }
   if(token.kind==='citation'){
    const source=byId.get(token.id);
    if(source)return <button type="button" className="research-inline-citation" key={i} onClick={()=>onSource(source)} aria-label={'打开来源 '+source.id}>{token.text}</button>;
    return token.text;
   }
   return null;
  });
 }
 const inline=(s:string)=>renderInline(parseAnswerInline(s));
 function renderBlocks(nodes:AnswerNode[]):ReactNode[]{
  return nodes.map((n,i)=>{
   if(n.kind==='heading'){
    const Tag=(n.level??1)<=2?'h3':(n.level??1)<=4?'h4':'h5';
    return <Tag key={i} data-answer-level={n.level}>{inline(n.text??'')}</Tag>;
   }
   if(n.kind==='paragraph')return <p key={i}>{inline(n.text??'')}</p>;
   if(n.kind==='code')return <pre key={i}><code>{n.text}</code></pre>;
   if(n.kind==='quote')return <blockquote key={i}>{renderBlocks(n.children??[])}</blockquote>;
   if(n.kind==='rule')return <hr key={i}/>;
   if(n.kind==='list'){
    const Tag=n.ordered?'ol':'ul';
    return <Tag key={i} start={n.ordered?n.start??1:undefined}>{(n.items??[]).map((item,j)=><li key={j} value={n.ordered?item.value??undefined:undefined}>{renderBlocks(item.children)}</li>)}</Tag>;
   }
   return null;
  });
 }
 return <div className="research-answer-body">{renderBlocks(parseAnswerMarkdown(text))}</div>;
}
