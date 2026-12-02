import type {CSSProperties} from 'react';
import type {QuestionAnchor} from './types';

export type ReadingMarker={id:string;anchor:QuestionAnchor};
export type QuestionLinks={questions?:ReadingMarker[];onQuestion?:(id:string)=>void};

export function QuestionLink({id,onQuestion,style}:{id:string;onQuestion:(id:string)=>void;style?:CSSProperties}){
  return <sup className="qa-marker" style={style}><button type="button" aria-label="查看对应问答" title="查看对应问答"
    onMouseDown={e=>e.preventDefault()} onClick={e=>{e.stopPropagation();onQuestion(id);}}/></sup>;
}
