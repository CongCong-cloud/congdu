export const SYNC_FIELDS=['title','tags','favorite','page'];
export const fingerprint=value=>JSON.stringify(value);
const highlightKey=s=>s.syncId||fingerprint([s.target||'source',s.type||'manual',s.page||1,s.quote,s.color||'',s.sourceQuote||'']);
export function captureDocuments(documents,state,device,clock=Date.now(),retainedHashes=[]){
  state.docs||={};state.hiddenDocs||=[];state.hiddenNotes||=[];state.hiddenHighlights||=[];
  // The recycle bin is local. Do not turn a temporary absence into a permanent sync exclusion.
  const present=new Set([...retainedHashes,...documents.map(d=>d.hash)]);
  for(const [hash,prior] of Object.entries(state.docs))if(!present.has(hash)&&!state.hiddenDocs.includes(hash))state.hiddenDocs.push(hash);
  return documents.map(doc=>{
    const prior=state.docs[doc.hash]||{fields:{},notes:[],highlights:[]};
    const fields={};for(const name of SYNC_FIELDS){const value=doc[name]??(name==='page'?1:name==='favorite'?0:'');const old=prior.fields[name];const initial=name==='page'?Math.min(clock,Date.parse(doc.last_opened||doc.created)||0):clock;fields[name]=old&&fingerprint(old.value)===fingerprint(value)?old:{value,at:old?clock:initial,device};}
    const notes=(doc.notes||[]).map(n=>({id:n.id,page:n.page||1,quote:n.quote||'',content:n.content||'',color:n.color||'yellow',created:n.created}));
    const highlights=(doc.highlights||[]).filter(s=>s.type==='manual').map(s=>({syncId:s.syncId||'hl-'+shortHash(fingerprint([s.created,s.quote,s.page,s.target,s.color])),type:'manual',quote:s.quote,page:s.page||1,target:s.target||'source',color:s.color||'#ffe58a',created:s.created||doc.created,sourceQuote:s.sourceQuote||''}));
    const noteIds=new Set(notes.map(n=>n.id)),highlightIds=new Set(highlights.map(highlightKey));
    for(const old of prior.notes||[])if(!noteIds.has(old)&&!state.hiddenNotes.includes(old))state.hiddenNotes.push(old);
    for(const old of prior.highlights||[])if(!highlightIds.has(old)&&!state.hiddenHighlights.includes(old))state.hiddenHighlights.push(old);
    state.docs[doc.hash]={fields,notes:[...noteIds],highlights:[...highlightIds]};
    return {hash:doc.hash,filename:doc.filename,pages:doc.pages||1,created:doc.created,fields,notes,highlights};
  });
}
function later(a,b){return !a||b.at>a.at||b.at===a.at&&String(b.device)>String(a.device);}
function shortHash(text){let a=2166136261,b=2246822519;for(let i=0;i<text.length;i++){a=Math.imul(a^text.charCodeAt(i),16777619);b=Math.imul(b^text.charCodeAt(i),3266489917);}return (a>>>0).toString(16)+(b>>>0).toString(16);}
export function validateDocument(doc){
  if(!doc||!/^[a-f0-9]{64}$/.test(doc.hash)||typeof doc.filename!=='string'||doc.filename.length>500||!Number.isInteger(doc.pages)||doc.pages<1||doc.pages>1000||!doc.fields||!Array.isArray(doc.notes)||doc.notes.length>5000||!Array.isArray(doc.highlights)||doc.highlights.length>5000)throw Error('同步文献信息格式不正确');
  for(const key of SYNC_FIELDS){const f=doc.fields[key];if(!f||!Number.isFinite(f.at)||f.at<0||typeof f.device!=='string'||f.device.length>100)throw Error('同步版本信息不正确');if(['title','tags'].includes(key)&&(typeof f.value!=='string'||f.value.length>2000))throw Error('文献信息太长');if(key==='page'&&(!Number.isInteger(f.value)||f.value<1||f.value>doc.pages))throw Error('阅读页码不正确');if(key==='favorite'&&![0,1].includes(f.value))throw Error('收藏状态不正确');}
  for(const n of doc.notes)if(typeof n.id!=='string'||n.id.length>200||!Number.isInteger(n.page)||n.page<1||n.page>doc.pages||typeof n.quote!=='string'||n.quote.length>20000||typeof n.content!=='string'||n.content.length>20000||!['yellow','green','blue'].includes(n.color))throw Error('同步笔记格式不正确');
  for(const s of doc.highlights)if(s.type!=='manual'||typeof s.quote!=='string'||s.quote.length>20000||!Number.isInteger(s.page)||s.page<1||s.page>doc.pages||!['source','translation'].includes(s.target)||!/^#[a-f0-9]{6}$/i.test(s.color))throw Error('同步高亮格式不正确');
  return doc;
}
export function mergeDocument(local,incoming,state){
  validateDocument(incoming);if(state.hiddenDocs?.includes(incoming.hash))return local;
  if(!local)return {...incoming,notes:incoming.notes.filter(n=>!state.hiddenNotes?.includes(n.id)),highlights:incoming.highlights.filter(s=>!state.hiddenHighlights?.includes(highlightKey(s)))};
  const fields={...local.fields};for(const name of SYNC_FIELDS)if(later(fields[name],incoming.fields[name]))fields[name]=incoming.fields[name];
  const groups=new Map();
  for(const note of [...local.notes,...incoming.notes]){if(state.hiddenNotes?.includes(note.id))continue;const base=note.id.replace(/-conflict-[a-f0-9]+$/,'');const variants=groups.get(base)||new Map();const {id,...content}=note;variants.set(fingerprint(content),content);groups.set(base,variants);}
  const notes=[];for(const [base,variants] of groups){[...variants].sort(([a],[b])=>a.localeCompare(b)).forEach(([key,content],i)=>notes.push({id:i?base+'-conflict-'+shortHash(key):base,...content}));}
  const highlights=new Map(local.highlights.map(s=>[highlightKey(s),s]));for(const s of incoming.highlights)if(!state.hiddenHighlights?.includes(highlightKey(s)))highlights.set(highlightKey(s),s);
  return {...local,pages:Math.max(local.pages,incoming.pages),fields,notes,highlights:[...highlights.values()].sort((a,b)=>String(a.created).localeCompare(String(b.created)))};
}
export function rememberApplied(state,doc){state.docs||={};state.docs[doc.hash]={fields:doc.fields,notes:doc.notes.map(n=>n.id),highlights:doc.highlights.map(highlightKey)};}
