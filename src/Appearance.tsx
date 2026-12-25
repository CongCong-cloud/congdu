import {useState} from 'react';
import {Leaf} from 'lucide-react';

type Appearance='standard'|'eye'|'dark';
const storageKey='congdu-appearance';
const motionKey='congdu-motion';
const readReducedMotion=()=>{try{return localStorage.getItem(motionKey)==='reduced';}catch{return false;}};
const applyMotion=(reduced:boolean)=>{document.documentElement.dataset.motion=reduced?'reduced':'full';};

function readAppearance():Appearance{
  try{const mode=localStorage.getItem(storageKey);return mode==='eye'||mode==='dark'?mode:'standard';}
  catch{return 'standard';}
}

function applyAppearance(appearance:Appearance){
  document.documentElement.dataset.appearance=appearance;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content',appearance==='eye'?'#eef0df':appearance==='dark'?'#151925':'#f1f3fa');
}

export function initializeAppearance(){applyAppearance(readAppearance());applyMotion(readReducedMotion());}

export function useAppearance(){
  const [appearance,setAppearance]=useState(readAppearance),[reducedMotion,setReducedMotion]=useState(readReducedMotion);
  function choose(next:Appearance){
    applyAppearance(next);
    try{localStorage.setItem(storageKey,next);}catch{}
    setAppearance(next);
  }
  function toggleMotion(){const reduced=!reducedMotion;applyMotion(reduced);try{localStorage.setItem(motionKey,reduced?'reduced':'full');}catch{}setReducedMotion(reduced);}
  return {eye:appearance==='eye',dark:appearance==='dark',toggle:()=>choose(appearance==='eye'?'standard':'eye'),toggleDark:()=>choose(appearance==='dark'?'standard':'dark'),reducedMotion,toggleMotion};
}

export function AppearanceButton({eye,toggle,compact=false}:{eye:boolean;toggle:()=>void;compact?:boolean}){
  return <button type="button" className={`appearance-toggle ${compact?'icon-button':'nav-item'}`}
    aria-label="护眼模式" aria-pressed={eye} title={eye?'关闭护眼模式':'开启护眼模式'} onClick={toggle}>
    <Leaf size={18}/>{!compact&&<><span>护眼模式</span><small aria-hidden="true">{eye?'开':'关'}</small></>}
  </button>;
}
