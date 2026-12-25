export const AUTO_BUDGET_MESSAGE='自动翻译本轮 HTTP 请求预算已用完。可手动翻译，或在「翻译调度」调整上限/重置预算。';
export const isAutoBudgetPause=error=>(typeof error==='string'?error:error?.message)===AUTO_BUDGET_MESSAGE;
export function validateAutoBudgetLimit(value){
  if(typeof value!=='number'||!Number.isSafeInteger(value)||value<0||value>100000)throw new Error('自动请求上限需为 0（不限）或 1–100000 的整数。');
  return value;
}
export class AutomaticTranslationBudget {
  constructor(limit=0,onChanged=()=>{}){
    try{this.limit=validateAutoBudgetLimit(limit);}catch{this.limit=0;}
    this.used=0;this.revision=0;this.onChanged=onChanged;
  }
  status(){return {limit:this.limit,used:this.used,exhausted:this.limit>0&&this.used>=this.limit,revision:this.revision};}
  changed(){this.revision++;const status=this.status();try{this.onChanged(status);}catch{/* A UI event must never break model dispatch. */}return status;}
  setLimit(value){this.limit=validateAutoBudgetLimit(value);return this.changed();}
  reset(){this.used=0;return this.changed();}
  reserve(){
    // Synchronous, called immediately before each actual network attempt.
    if(this.status().exhausted)return false;
    this.used++;this.changed();return true;
  }
}
