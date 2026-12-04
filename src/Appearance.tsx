import {useState} from 'react';
import {Leaf} from 'lucide-react';

type Appearance='standard'|'eye';
const storageKey='congdu-appearance';

function readAppearance():Appearance{
  try{return localStorage.getItem(storageKey)==='eye'?'eye':'standard';}
  catch{return 'standard';}
}

function applyAppearance(appearance:Appearance){
  document.documentElement.dataset.appearance=appearance;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content',appearance==='eye'?'#eef0df':'#f1f3fa');
}

export function initializeAppearance(){applyAppearance(readAppearance());}

export function useAppearance(){
  const [appearance,setAppearance]=useState(readAppearance);
  function toggle(){
    const next=appearance==='eye'?'standard':'eye';
    applyAppearance(next);
    try{localStorage.setItem(storageKey,next);}catch{}
    setAppearance(next);
  }
  return {eye:appearance==='eye',toggle};
}

export function AppearanceButton({eye,toggle,compact=false}:{eye:boolean;toggle:()=>void;compact?:boolean}){
  return <button type="button" className={`appearance-toggle ${compact?'icon-button':'nav-item'}`}
    aria-label="护眼模式" aria-pressed={eye} title={eye?'关闭护眼模式':'开启护眼模式'} onClick={toggle}>
    <Leaf size={18}/>{!compact&&<><span>护眼模式</span><small aria-hidden="true">{eye?'开':'关'}</small></>}
  </button>;
}
