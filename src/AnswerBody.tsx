import type {ReactNode} from 'react';

export function AnswerBody<T extends {id?:number}>({text,sources,onSource}:{text:string;sources:T[];onSource:(source:T)=>void}){
  function inline(line:string){
    return line.split(/(\*\*[^*\n]+\*\*|__[^_\n]+__|\*[^*\n]+\*|\[\d+\]|`[^`]+`)/g).map((part,i)=>{
      if(/^(\*\*|__)/.test(part)&&part.length>4&&part.endsWith(part.slice(0,2)))return <strong key={i}>{part.slice(2,-2)}</strong>;
      if(part.startsWith('`')&&part.endsWith('`')&&part.length>1)return <code key={i}>{part.slice(1,-1)}</code>;
      if(part.startsWith('*')&&part.endsWith('*')&&part.length>2)return <em key={i}>{part.slice(1,-1)}</em>;
      if(/^\[\d+\]$/.test(part)){
        const source=sources.find(s=>s.id===Number(part.slice(1,-1)));
        if(source)return <button type="button" className="research-inline-citation" key={i} onClick={()=>onSource(source)} aria-label={`打开来源 ${source.id}`}>{part}</button>;
      }
      return part;
    });
  }
  const output:ReactNode[]=[];
  let items:ReactNode[]=[],list:'ul'|'ol'='ul',code:string[]|null=null;
  function flush(){
    if(!items.length)return;
    const Tag=list;output.push(<Tag key={output.length}>{items}</Tag>);items=[];
  }
  for(const raw of text.split(/\r?\n/)){
    const line=raw.trim();
    if(line.startsWith('```')){
      flush();
      if(code){output.push(<pre key={output.length}><code>{code.join('\n')}</code></pre>);code=null;}
      else code=[];
      continue;
    }
    if(code){code.push(raw);continue;}
    const item=/^([-*+]|\d+[.)])\s+(.+)$/.exec(line);
    if(item){const next=/^\d/.test(item[1])?'ol':'ul';if(next!==list)flush();list=next;items.push(<li key={items.length}>{inline(item[2])}</li>);continue;}
    flush();
    if(!line)continue;
    if(/^(?:-{3,}|\*{3,}|_{3,})$/.test(line))output.push(<hr key={output.length}/>);
    else if(/^#{1,6}\s/.test(line))output.push(<h3 key={output.length}>{inline(line.replace(/^#+\s+/,''))}</h3>);
    else if(/^>\s?/.test(line))output.push(<blockquote key={output.length}>{inline(line.replace(/^>\s?/,''))}</blockquote>);
    else output.push(<p key={output.length}>{inline(line)}</p>);
  }
  flush();
  if(code)output.push(<pre key={output.length}><code>{code.join('\n')}</code></pre>);
  return <div className="research-answer-body">{output}</div>;
}
