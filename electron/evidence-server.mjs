import crypto from 'node:crypto';
import {questions,portable,fromWire} from './evidence-core.mjs';
import {normalizeTerms} from './terms.mjs';

export function exchangeEvidence(library,{hash,version,value}){
  const prefs=hash==='learning',cols=library.setting('evidenceColumns')||questions;
  let doc,row,snapshot;
  if(prefs){
    const {terms,threshold}=library.setting('learningPrefs',{terms:[],threshold:3});
    snapshot={terms,threshold};
  }else{
    if(!/^[a-f0-9]{64}$/.test(hash))throw Error('无效文献标识');
    doc=library.one("SELECT id FROM documents WHERE hash=? AND source_type='pdf'",[hash]);
    if(!doc||library.inTrash(doc.id))return {absent:true};
    const data=library.one('SELECT content FROM evidence_rows WHERE doc_id=?',[doc.id]);
    row=data?JSON.parse(data.content):null;
    snapshot=portable(row,cols);
  }
  const current=crypto.createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');
  if(value===undefined)return {version:current,value:snapshot};
  if(version!==current)throw Error('电脑记录发生变化，请重新检查差异。');
  if(prefs){
    if(!Number.isInteger(value.threshold)||value.threshold<1||value.threshold>10)throw Error('复习阈值无效');
    const terms=normalizeTerms(value.terms);
    if(snapshot.terms.some(([s])=>!terms.some(([t])=>s.toLowerCase()===t.toLowerCase())))throw Error('不能通过同步删除术语');
    library.setSetting('learningPrefs',{threshold:value.threshold,terms});
  }else{
    const next=fromWire(row,cols,value);
    if(next.cols.length>500)throw Error('问题列过多');
    const text=JSON.stringify(next.row);
    if(text.length>4000000)throw Error('证据表过大');
    library.transaction(()=>{
      library.db.run('INSERT OR REPLACE INTO settings VALUES(?,?)',['evidenceColumns',JSON.stringify(next.cols)]);
      library.db.run('INSERT OR REPLACE INTO evidence_rows VALUES(?,?)',[doc.id,text]);
    });
  }
  return {saved:true};
}
