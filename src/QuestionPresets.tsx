import {AlignLeft,BookOpen,ClipboardList,Clock3,FileSearch,FolderTree,ListChecks,ChevronRight} from 'lucide-react';
import {questionPresets} from './reading-assistant.mjs';
const icons=[AlignLeft,FolderTree,BookOpen,ClipboardList,ListChecks,Clock3,FileSearch];
export function QuestionPresets({onChoose}:{onChoose:(prompt:string)=>void}){
 return <section className="assistant-presets" aria-label="常用阅读提问">
  <div className="assistant-presets-heading"><strong>常用操作</strong><span>先填入问题，再发送</span></div>
  <div className="assistant-presets-list">{questionPresets.map((item,index)=>{
    const Icon=icons[index];
    return <button type="button" key={item.id} className="assistant-preset" aria-label={item.title} onClick={()=>onChoose(item.prompt)}><span className="assistant-preset-icon"><Icon size={16}/></span><span><strong>{item.title}</strong><small>{item.detail}</small></span><ChevronRight size={14}/></button>
  })}</div>
 </section>
}
