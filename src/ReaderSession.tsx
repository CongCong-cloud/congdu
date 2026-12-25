import {useEffect,useState} from 'react';
import {api,type Paper} from './types';
import {normalizeAssistantTab} from './reading-assistant.mjs';
export type Session={id:string,tabs:string[],page:number,zoom:number,mode:'reflow'|'pdf',side?:{id:string,page:number,zoom:number},tools:boolean,tab:'notes'|'chat'|'translate'};

export function readSession(saved?:Session|null):Session|null{
  try{
    const s=saved||JSON.parse(localStorage.getItem('congdu.lastReader')||'null');
    const tabs=saved?.tabs||JSON.parse(localStorage.getItem('congdu.tabs')||'[]');
    if(!s||typeof s.id!=='string'||!Array.isArray(tabs)||!tabs.includes(s.id))return null;
    s.tab=normalizeAssistantTab(s.tab);
    s.tools=s.tools!==false;
    if(s.side&&(!Number.isInteger(s.side.page)||s.side.page<1||!(s.side.zoom>=.5&&s.side.zoom<=4)))delete s.side;
    return s;
  }catch{return null;}
}
export function ContinueReading({papers,resume}:{papers:Paper[],resume:(paper:Paper,session:Session)=>void}){
  const [s,set]=useState<Session|null>(null);
  useEffect(()=>{
    let live=true;
    api<Session|null>('readerResume').then(data=>{if(live)set(data?readSession(data):null);})
      .catch(()=>{if(live)set(readSession());});
    return()=>{live=false;};
  },[]);
  const paper=s&&papers.find(p=>p.id===s.id);
  if(!s||!paper)return null;
  return <button className="resume-reading" aria-label="继续阅读" title={paper.title} onClick={()=>resume(paper,s)}>继续阅读 <span>{paper.title}</span></button>;
}
