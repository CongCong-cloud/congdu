import {useEffect,useState} from 'react';
import {Volume2} from 'lucide-react';
import {api} from './types';
import {wordMatches} from '../electron/word-card.mjs';

type Example={text:string;translation:string};
export type WordDetails={
  ipa:string;
  definitions:{pos:string;meanings:string[]}[];
  examples:Example[];
  sentence:string;
  sourceTranslation:string;
  dictionary?:'WordNet';
  contextSense?:{pos:string;meaning:string}|null;
};

function Highlighted({text,term}:{text:string;term:string}){
  let start=0;
  const parts=wordMatches(text,term).map(match=>{
    const index=match.index??0;
    const before=text.slice(start,index);
    start=index+match[0].length;
    return <span key={index}>{before}<mark>{match[0]}</mark></span>;
  });
  return <>{parts}{text.slice(start)}</>;
}

export function WordCard({id,term,details,role,pending,onEnrich,notify}:{
  id:string;term:string;details?:WordDetails|null;role:string;pending?:boolean;
  onEnrich:()=>void;notify:(message:string,error?:boolean)=>void;
}){
  const [source,setSource]=useState('');
  const [speaking,setSpeaking]=useState(false);
  useEffect(()=>{
    let active=true;
    if(!details)void api<string>('studyWordSource',id).then(value=>{if(active)setSource(value);}).catch(()=>{});
    return()=>{active=false;};
  },[id,details]);
  async function speak(text:string){
    setSpeaking(true);
    try{await api('studySpeak',text);}
    catch(error){notify(error instanceof Error?error.message:'无法播放发音。',true);}
    finally{setSpeaking(false);}
  }
  const play=(text:string,label:string)=><button type="button" className="icon-button word-card-play"
    aria-label={label} title={label} disabled={speaking} onClick={()=>void speak(text)}><Volume2 size={17}/></button>;
  const sentence=details?.sentence||source;
  const examples=[...(sentence?[{text:sentence,translation:details?.sourceTranslation??'',original:true}]:[]),
    ...(details?.examples??[]).map(example=>({...example,original:false}))];
  return <div className="word-card">
    <div className="word-card-pronunciation">
      {details?.ipa&&<span lang="en-US">{details.ipa}</span>}
      {play(term,'播放单词发音')}
    </div>
    <section><h3>释义</h3>
      {details?.dictionary&&<p className="muted">WordNet 义项 · 模型译释</p>}
      {details?.contextSense&&<p><strong>本篇用义</strong> · {details.contextSense.pos} {details.contextSense.meaning}</p>}
      {details?<dl className="word-card-definitions">{details.definitions.map(({pos,meanings},index)=><div key={index}>
        <dt>{pos}</dt><dd>{meanings.join('；')}</dd>
      </div>)}</dl>:<button type="button" className="button secondary small" disabled={pending} onClick={onEnrich}>
        {pending?'正在补充释义和例句…':'补充释义和例句'}
      </button>}
      {details&&!details.dictionary&&<button type="button" className="text-button" disabled={pending} onClick={onEnrich}>
        {pending?'正在匹配词典…':'用词典补充'}
      </button>}
    </section>
    {examples.length>0&&<section><h3>例句</h3>
      <ul className="word-card-examples">{examples.map(({text,translation,original},index)=><li key={index}>
        <div>{original&&<span className="word-card-source">原文</span>}
          <span lang="en"><Highlighted text={text} term={term}/></span>
          {translation&&<p className="muted">{translation}</p>}
        </div>{play(text,original?'朗读原文例句':`朗读例句 ${sentence?index:index+1}`)}
      </li>)}</ul>
    </section>}
    {role&&<section><h3>文中作用</h3><p className="word-card-role">{role}</p></section>}
  </div>;
}
