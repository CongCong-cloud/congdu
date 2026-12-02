import crypto from 'node:crypto';

// Checkpoints contain evidence, not a model's unfinished response. Resuming starts
// a fresh answer request against the saved evidence and original conversation.
export class ResearchJobs {
  constructor(library){
    this.library=library;
    library.db.run(`CREATE TABLE IF NOT EXISTS research_jobs(
      id TEXT PRIMARY KEY,conversation_id TEXT NOT NULL REFERENCES research_conversations(id) ON DELETE CASCADE,
      request_id TEXT NOT NULL,question TEXT NOT NULL,input TEXT NOT NULL,
      status TEXT NOT NULL,stage TEXT NOT NULL,error TEXT NOT NULL DEFAULT '',
      search TEXT NOT NULL DEFAULT '{}',sources TEXT NOT NULL DEFAULT '[]',prepared INTEGER NOT NULL DEFAULT 0,
      turn_id TEXT,created TEXT NOT NULL,updated TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS research_jobs_conversation ON research_jobs(conversation_id,created);
      CREATE TABLE IF NOT EXISTS research_job_events(
      id INTEGER PRIMARY KEY AUTOINCREMENT,job_id TEXT NOT NULL REFERENCES research_jobs(id) ON DELETE CASCADE,
      status TEXT NOT NULL,stage TEXT NOT NULL,detail TEXT NOT NULL,created TEXT NOT NULL);`);
    for(const job of library.all("SELECT id FROM research_jobs WHERE status='running'")){
      this.save(job.id,{status:'interrupted',error:'应用在任务完成前关闭，可继续处理已保存的文献。'},'任务中断，已保留进度');
    }
    library.flush();
  }
  load(id){
    if(typeof id!=='string'||!id||id.length>100)throw new Error('研究任务标识不正确。');
    const row=this.library.one('SELECT * FROM research_jobs WHERE id=?',[id]);
    if(!row)throw new Error('研究任务不存在。');
    return {...row,input:JSON.parse(row.input),sources:JSON.parse(row.sources),search:JSON.parse(row.search),prepared:!!row.prepared};
  }
  list(conversationId){
    return this.library.all("SELECT id FROM research_jobs WHERE conversation_id=? AND status<>'completed' ORDER BY created,rowid",[conversationId]).map(({id})=>{
      const {input,...job}=this.load(id);
      return {...job,events:this.library.all('SELECT status,stage,detail,created FROM research_job_events WHERE job_id=? ORDER BY id',[id])};
    });
  }
  create({conversationId,requestId,question,input}){
    const id=crypto.randomUUID(),now=new Date().toISOString();
    this.library.transaction(()=>{
      this.library.db.run('INSERT INTO research_jobs(id,conversation_id,request_id,question,input,status,stage,created,updated) VALUES(?,?,?,?,?,?,?,?,?)',[id,conversationId,requestId,question,JSON.stringify(input),'running','starting',now,now]);
      this.event(id,'running','starting','任务已保存',now);
      this.library.db.run('UPDATE research_conversations SET updated=? WHERE id=?',[now,conversationId]);
    });
    return this.load(id);
  }
  event(id,status,stage,detail,now=new Date().toISOString()){
    this.library.db.run('INSERT INTO research_job_events(job_id,status,stage,detail,created) VALUES(?,?,?,?,?)',[id,status,stage,detail,now]);
  }
  // Can participate in the same transaction as committing the completed turn.
  write(id,patch,detail){
    const fields=[],values=[],now=new Date().toISOString();
    for(const key of ['request_id','status','stage','error','search','sources','prepared','turn_id'])if(Object.hasOwn(patch,key)){
      fields.push(`${key}=?`);values.push(['search','sources'].includes(key)?JSON.stringify(patch[key]):key==='prepared'?Number(patch[key]):patch[key]);
    }
    this.library.db.run(`UPDATE research_jobs SET ${fields.join(',')},updated=? WHERE id=?`,[...values,now,id]);
    if(detail){const job=this.library.one('SELECT status,stage FROM research_jobs WHERE id=?',[id]);this.event(id,job.status,job.stage,detail,now);}
  }
  save(id,patch,detail){
    if(['interrupted','cancelled','failed'].includes(patch.status)){
      const search=patch.search??this.load(id).search;
      if(search.providerStates)patch={...patch,search:{...search,providerStates:Object.fromEntries(Object.entries(search.providerStates).map(([key,value])=>[key,value.status==='running'?{...value,status:patch.status}:value]))}};
    }
    this.library.transaction(()=>this.write(id,patch,detail));return this.load(id);
  }
}
