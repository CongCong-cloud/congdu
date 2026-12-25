import {createContext,useContext} from 'react';
export type StudyRef={key:string;label:string;labels:string[];ids:string[];status:'exact'|'ambiguous'|'missing'};
export type FigureStudyItem=import('./types').Block&{captionId:string;captionAssociation:'native'|'geometry'|'unlabeled'};
export const FigureStudyContext=createContext<{items:FigureStudyItem[];open:(ref:StudyRef,trigger:HTMLElement)=>void;activeId?:string;pauseAuto:boolean}|null>(null);
export const useFigureStudy=()=>useContext(FigureStudyContext);
