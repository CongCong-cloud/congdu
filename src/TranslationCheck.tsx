import {memo} from 'react';
import {missingTokens,missingNames} from './translation-check.mjs';

export const TranslationCheck=memo(function TranslationCheck({source,result}:{source:string,result:string}){
  const missing=[...missingTokens(source,result),...missingNames(source,result)];
  if(!missing.length)return null;
  return <div className="translation-review" style={{fontSize:12,lineHeight:1.65,padding:'6px 10px',margin:'6px 0',background:'rgba(224,154,30,.12)',borderLeft:'3px solid #c18a28',overflowWrap:'anywhere'}}
    title={'以下原文标记在译文中未逐项匹配，可能是写法变化。请对照原文核实。\n'+missing.join('、')}>
    请核对数字、引用或专名 · {missing.slice(0,6).join('、')}{missing.length>6?' 等 '+missing.length+' 项':''}
  </div>;
});
