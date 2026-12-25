/** Reading questions use the same open research/search pipeline as research chat. */
export class ReadingQAService{
  constructor({library,research}){this.library=library;this.research=research;}
  history(docId){
    this.library.get(docId);
    const id=this.library.setting(`readingQA.conversation.${docId}`);
    if(!id)return [];
    try{return this.research.get(id).turns.map(turn=>({...this.toAnswer(turn),question:turn.question}));}
    catch{return [];}
  }
  toAnswer(turn){
    return {id:turn.id,anchor:turn.anchor??null,answer:turn.answer,method:turn.method,citations:turn.sources.map(s=>({id:s.id,kind:s.kind,doc_id:s.doc_id,block_id:s.block_id,page:s.page,title:s.title,url:s.kind==='external'?s.url:undefined,text:s.kind==='external'?(s.abstract||'仅检索到文献条目，未读取全文。'):s.text}))};
  }
  async ask({docId,question,requestId,excerpt,anchor,page,online=true}){
    this.library.get(docId);
    if(typeof question!=='string'||!question.trim()||question.length>4000)throw new Error('请输入不超过 4000 字的问题。');
    const key=`readingQA.conversation.${docId}`;
    let conversationId=this.library.setting(key);
    if(conversationId){try{this.research.get(conversationId);}catch{conversationId=null;}}
    if(!conversationId){conversationId=this.research.create().id;this.library.setSetting(key,conversationId);}
    const selectedAnswer=typeof excerpt==='string'?excerpt.trim().slice(0,2000):'';
    const turn=await this.research.ask({conversationId,contextDocId:docId,question,requestId,online:online!==false,selectedAnswer,readingAnchor:anchor,readingPage:page});
    return this.toAnswer(turn);
  }
}
