const hash=/^[a-f\d]{64}$/i;
const fields=['kind','term','term_key','front','back','context','source_quote','source_line','chapter','page','created','modified_at','word_details'];
const scheduleFields=['due_at','retry_at','long_due_at','long_reviewed_at','half_life','difficulty','interval_days','first_reviewed_at','last_attempt','last_review_at'];
export const reviewFields=['attempt','grade','reviewed_at','previous_due_at','elapsed_days','interval_days','long_due_at','retry_at','due_at'];
const bounded=(value,limit)=>typeof value==='string'&&value.length<=limit;
const validDate=value=>typeof value==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)&&Number.isFinite(Date.parse(value));
const optionalDate=value=>value==null||validDate(value);
const pick=(value,keys)=>Object.fromEntries(keys.filter(key=>value[key]!==undefined).map(key=>[key,value[key]]));

export function studyKey(card){
  return JSON.stringify([card.doc_hash??null,card.import_hash??null,card.kind,card.term_key]);
}

export function wireStudyCard(card,source,history=[]){
  return {
    doc_hash:source.doc_hash??null,import_hash:source.import_hash??null,source_name:source.source_name??null,
    ...Object.fromEntries(fields.map(key=>[key,card[key]??null])),
    ...Object.fromEntries(scheduleFields.map(key=>[key,card[key]??(['half_life','difficulty','interval_days'].includes(key)?0:null)])),
    reviews:history.map(review=>Object.fromEntries(reviewFields.map(key=>[key,review[key]??null])))
  };
}

export function validateStudyBatch(cards){
  if(!Array.isArray(cards)||cards.length>20)throw Error('复习同步批次无效。');
  const keys=new Set();
  return cards.map(card=>{
    if(!card||((card.doc_hash==null)===(card.import_hash==null))||typeof (card.doc_hash??card.import_hash)!=='string'||!hash.test(card.doc_hash??card.import_hash)
      ||!['word','concept'].includes(card.kind)||(!card.doc_hash&&card.kind!=='concept')
      ||!bounded(card.term_key,220)||!card.term_key||!bounded(card.term,120)||!bounded(card.front,1000)||!card.front.trim()
      ||!bounded(card.back,2500)||!bounded(card.context,12000)||!bounded(card.chapter??'',500)
      ||!bounded(card.source_quote??'',6000)||!bounded(card.source_name??'',240)
      ||!Number.isInteger(card.page)||card.page<0||card.page>20000
      ||(card.source_line!=null&&(!Number.isInteger(card.source_line)||card.source_line<1))
      ||!validDate(card.created)||!validDate(card.due_at)
      ||!['modified_at','retry_at','long_due_at','long_reviewed_at','last_review_at','first_reviewed_at'].every(key=>optionalDate(card[key]))
      ||!bounded(card.last_attempt??'',100)
      ||!['half_life','difficulty','interval_days'].every(key=>card[key]==null||(Number.isFinite(card[key])&&card[key]>=0))
      ||!Array.isArray(card.reviews)||card.reviews.length>10000)throw Error('同步卡片格式无效。');
    if(card.word_details!=null){
      const details=card.word_details;
      if(typeof details!=='object'||!Array.isArray(details.definitions)||!Array.isArray(details.examples)
        ||!bounded(details.ipa,80)||!bounded(details.sentence,12000)||!bounded(details.sourceTranslation,500)
        ||(details.dictionary!=null&&details.dictionary!=='WordNet')
        ||(details.contextSense!=null&&(!bounded(details.contextSense.pos,24)||!bounded(details.contextSense.meaning,160)))
        ||details.definitions.length>128||details.examples.length>2
        ||details.definitions.some(row=>!row||!bounded(row.pos,24)||!Array.isArray(row.meanings)||row.meanings.some(value=>!bounded(value,160)))
        ||details.examples.some(row=>!row||!bounded(row.text,600)||!bounded(row.translation,400)))throw Error('同步词卡详情格式无效。');
    }
    for(const review of card.reviews){
      if(!review||!bounded(review.attempt,100)||!review.attempt||!['again','hard','good'].includes(review.grade)
        ||!['reviewed_at','previous_due_at','long_due_at','due_at'].every(key=>validDate(review[key]))
        ||!optionalDate(review.retry_at)||!Number.isInteger(review.interval_days)||review.interval_days<0
        ||(review.elapsed_days!=null&&!Number.isInteger(review.elapsed_days)))throw Error('同步复习记录格式无效。');
    }
    const key=studyKey(card);
    if(keys.has(key))throw Error('同步批次中有重复卡片。');
    keys.add(key);
    return wireStudyCard(card,{doc_hash:card.doc_hash,import_hash:card.import_hash,source_name:card.source_name},card.reviews);
  });
}

const contentOrder=card=>[card.modified_at??card.created,card.front,card.back,card.source_quote??''].join('\0');
const reviewOrder=card=>[card.last_review_at??card.long_reviewed_at??'',card.last_attempt??'',card.due_at].join('\0');
export function mergeStudyCard(local,incoming){
  if(!local)return incoming;
  const content=contentOrder(local)>=contentOrder(incoming)?local:incoming;
  const schedule=reviewOrder(local)>=reviewOrder(incoming)?local:incoming;
  const reviews=new Map();
  for(const review of [...local.reviews,...incoming.reviews]){
    const previous=reviews.get(review.attempt);
    if(!previous||JSON.stringify(review)<JSON.stringify(previous))reviews.set(review.attempt,review);
  }
  const history=[...reviews.values()].sort((a,b)=>a.reviewed_at.localeCompare(b.reviewed_at)||a.attempt.localeCompare(b.attempt));
  const first=[local.first_reviewed_at,incoming.first_reviewed_at,history[0]?.reviewed_at].filter(Boolean).sort()[0];
  const details=content.word_details??(content===local?incoming.word_details:local.word_details);
  return wireStudyCard({...pick(content,fields),...pick(schedule,scheduleFields),
    created:[local.created,incoming.created].sort()[0],word_details:details,first_reviewed_at:first??null},local,history);
}
