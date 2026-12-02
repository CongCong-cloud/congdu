// 聪读 · 研究页的「能动手」层：工具循环（读文献库、读 vault、检索、提交改动、执行命令）。
// 设计约束（用户 2026-11-01 拍定）：
//   1. 复用「研究」页对话，不新开面板；
//   2. 任何文件改动都不直接落盘，一律进 agent_changes 待确认队列，由用户在界面点「应用」；
//   3. 命令默认在工作目录（vault）内直接执行，命中危险模式则同样进队列等用户确认。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {execFile} from 'node:child_process';

const MAX_STEPS=12;
const MAX_TOOL_CHARS=14000;
const CMD_TIMEOUT=60000;
const CMD_OUTPUT_LIMIT=8000;
const SKIP_DIRS=new Set(['.git','.obsidian','.trash','node_modules','.claudian','__pycache__']);

// 命中即不执行，改成「待确认命令」交给用户点。
const DANGEROUS=[
  /\brm\s+(-[a-z]*[rf][a-z]*\s+)+/i,/\bdel\s+\/[a-z]/i,/\bRemove-Item\b[^\n]*-Recurse/i,/\brmdir\s+\/s/i,
  /\bformat\b/i,/\bmkfs\b/i,/\bdiskpart\b/i,/\bdd\s+if=/i,/\bshutdown\b/i,/\breboot\b/i,
  /\bgit\s+(reset\s+--hard|clean\s+-[a-z]*f|push\s+--force)/i,/\breg\s+(delete|add)\b/i,
  /\b(taskkill)\b/i,/\bSet-ExecutionPolicy\b/i,/\bnew-item\b[^\n]*-force[^\n]*\.(exe|dll|bat|cmd|ps1)/i,
  />\s*[A-Za-z]:\\Windows/i,/\bcurl\b[^\n]*\|\s*(ba)?sh/i,/\biwr\b[^\n]*\|\s*iex/i,
];

const TOOLS=`list_docs()  列出聪读文献库里的文献（id、标题、页数）
read_doc(doc_id, from_page?, to_page?)  读某篇文献的正文段落，带上页码与段落 id
search_docs(query, limit?)  在全部文献正文里检索，返回命中的页码与片段
list_files(dir?)  列出 Obsidian 库里的目录与文件
read_file(path)  读 Obsidian 库里一个文件的全文
search_vault(query, limit?)  在 Obsidian 库的所有 .md 里检索关键词
propose_write(path, content, mode?)  提交一份文件改动给你确认（mode: replace 覆盖 | append 追加 | create 新建），不会立即落盘
run_command(command, timeout?)  在 Obsidian 库目录下执行命令（python、node、git、rg 等），返回标准输出`;

const SYSTEM=`你是一个能在用户电脑上动手的文献研究协作者，用中文工作。今天是 ${new Date().toISOString().slice(0,10)}，时区 Asia/Hong_Kong。

你可以调用工具去查证，而不是凭空回答。可用工具：
${TOOLS}

工作方式：
1. 需要事实时先调工具。不要假装读过没读过的内容，不要编造段落、页码、数字或结论。
2. 一次可以写多个工具调用。工具结果会以「工具结果」消息回给你。
3. 当你已经有足够依据，或需要用户补充信息时，直接用中文给出最终回答，不要再写工具调用。
4. 要修改或新建文件，必须调用 propose_write 提交，由用户本人点「应用」才会写进磁盘；你不能直接改文件。
5. 命令在工作目录（Obsidian 库根目录）内执行；危险命令会被拦下变成待确认项，这是预期行为，不要反复重试。
6. 引用文献时写清楚《标题》第 N 页；引用笔记时写相对路径。

输出工具调用的格式（必须是单独成行的一段）：
<tool>{"name":"read_doc","args":{"doc_id":"…","from_page":1,"to_page":3}}</tool>
不要用 markdown 代码块包裹 <tool> 行。本应用不启用原生函数调用，也不要输出 <｜｜DSML｜｜> 之类的专用标记；只认上面这种 <tool> 行。
当你已经能回答时，只输出中文正文，不要附带任何工具调用标记。`;

export class AgentRunner{
  constructor({library,client,obsidian}){
    this.library=library;this.client=client;this.obsidian=obsidian;
    this.active=new Map();
    this.ensureSchema();
  }

  ensureSchema(){
    this.library.db.run(`CREATE TABLE IF NOT EXISTS agent_changes(
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL DEFAULT '',
      turn_id TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL DEFAULT 'write',
      path TEXT NOT NULL DEFAULT '',
      mode TEXT NOT NULL DEFAULT 'replace',
      before TEXT NOT NULL DEFAULT '',
      after TEXT NOT NULL DEFAULT '',
      command TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      created TEXT NOT NULL
    )`);
    const turnColumns=this.library.db.exec('PRAGMA table_info(research_turns)')[0]?.values.map(row=>row[1])??[];
    if(!turnColumns.includes('trace'))this.library.db.run("ALTER TABLE research_turns ADD COLUMN trace TEXT NOT NULL DEFAULT '[]'");
    if(!turnColumns.includes('changes'))this.library.db.run("ALTER TABLE research_turns ADD COLUMN changes TEXT NOT NULL DEFAULT '[]'");
    this.library.flush();
  }

  vaultRoot(){
    const config=this.obsidian?.config?.();
    const root=config?.vault?path.resolve(config.vault):'';
    return root&&fs.existsSync(root)?root:'';
  }

  inside(root,target){
    const resolved=path.resolve(root,target);
    const relative=path.relative(root,resolved);
    return relative===''|| (!relative.startsWith('..')&&!path.isAbsolute(relative));
  }

  // ---- 工具实现 ----------------------------------------------------------
  listDocs(){
    return this.library.list().map(doc=>({id:doc.id,title:doc.title,pages:doc.pages,highlights:(this.library.highlights(doc.id)??[]).length}));
  }

  readDoc(args){
    const doc=this.library.get(String(args.doc_id??''));
    if(!doc)throw new Error('没有这篇文献，先用 list_docs 查 id。');
    const from=Number(args.from_page)||1,to=Number(args.to_page)||from;
    const blocks=this.library.blocks(doc.id)
      .filter(block=>block.kind!=='figure'&&block.text?.trim())
      .filter(block=>block.page>=from&&block.page<=Math.max(from,to));
    if(!blocks.length)return `《${doc.title}》第 ${from}-${to} 页没有可读正文。`;
    let total=0;const lines=[];
    for(const block of blocks){
      const line=`第 ${block.page} 页 · ${block.id}\n${block.text.trim()}`;
      if(total+line.length>MAX_TOOL_CHARS)break;
      lines.push(line);total+=line.length;
    }
    return `《${doc.title}》共 ${doc.pages} 页，取到 ${lines.length} 段：\n\n${lines.join('\n\n')}`;
  }

  searchDocs(args){
    const query=String(args.query??'').trim();
    if(!query)throw new Error('检索词不能为空。');
    const limit=Math.min(Number(args.limit)||8,20);
    const terms=[...new Set((query.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu)??[]))];
    const hits=[];
    for(const doc of this.library.list()){
      for(const block of this.library.blocks(doc.id)){
        if(block.kind==='figure'||!block.text?.trim())continue;
        const text=block.text.toLowerCase();
        let score=0;for(const term of terms)if(text.includes(term))score+=1;
        if(score>0)hits.push({score,title:doc.title,doc_id:doc.id,page:block.page,block_id:block.id,text:block.text.trim().slice(0,400)});
      }
    }
    hits.sort((a,b)=>b.score-a.score);
    if(!hits.length)return `没有找到与「${query}」相关的段落。`;
    return hits.slice(0,limit).map(hit=>`[${hit.score} 命中] 《${hit.title}》第 ${hit.page} 页 · ${hit.block_id}\n${hit.text}`).join('\n\n');
  }

  listFiles(args){
    const root=this.vaultRoot();
    if(!root)throw new Error('还没有配置 Obsidian 库路径，先在模型设置里填好。');
    const dir=String(args.dir??'').trim();
    if(dir&&!this.inside(root,dir))throw new Error('只能访问 Obsidian 库里的文件。');
    const base=dir?path.resolve(root,dir):root;
    if(!fs.existsSync(base))throw new Error(`目录不存在：${dir||'（根目录）'}`);
    const entries=fs.readdirSync(base,{withFileTypes:true}).filter(entry=>!SKIP_DIRS.has(entry.name)).slice(0,200)
      .map(entry=>`${entry.isDirectory()?'[目录]':'      '} ${path.join(dir,entry.name).replace(/\\/g,'/')}`);
    return entries.join('\n')||'（空目录）';
  }

  readFile(args){
    const root=this.vaultRoot();
    if(!root)throw new Error('还没有配置 Obsidian 库路径。');
    const target=String(args.path??'').trim();
    if(!target)throw new Error('要给出文件路径。');
    if(!this.inside(root,target))throw new Error('只能访问 Obsidian 库里的文件。');
    const full=path.resolve(root,target);
    if(!fs.existsSync(full))throw new Error(`文件不存在：${target}`);
    const text=fs.readFileSync(full,'utf8');
    return text.length>MAX_TOOL_CHARS?`${text.slice(0,MAX_TOOL_CHARS)}\n\n（已截断，原文件 ${text.length} 字）`:text;
  }

  searchVault(args){
    const root=this.vaultRoot();
    if(!root)throw new Error('还没有配置 Obsidian 库路径。');
    const query=String(args.query??'').trim();
    if(!query)throw new Error('检索词不能为空。');
    const limit=Math.min(Number(args.limit)||10,30);
    const results=[];
    const walk=(dir,depth)=>{
      if(depth>4||results.length>=limit)return;
      for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
        if(results.length>=limit)return;
        if(SKIP_DIRS.has(entry.name))continue;
        const full=path.join(dir,entry.name);
        if(entry.isDirectory()){walk(full,depth+1);continue;}
        if(!entry.name.endsWith('.md'))continue;
        const text=fs.readFileSync(full,'utf8');
        const index=text.toLowerCase().indexOf(query.toLowerCase());
        if(index<0)continue;
        const relative=path.relative(root,full).replace(/\\/g,'/');
        const start=Math.max(0,index-80);
        results.push(`${relative}\n…${text.slice(start,index+query.length+160).replace(/\n+/g,' ')}…`);
      }
    };
    try{walk(root,0);}catch(error){throw new Error(`检索失败：${error.message}`);}
    if(!results.length)return `库里没有提到「${query}」的笔记。`;
    return results.join('\n\n');
  }

  proposeWrite(args){
    const root=this.vaultRoot();
    if(!root)throw new Error('还没有配置 Obsidian 库路径。');
    const target=String(args.path??'').trim().replace(/\\/g,'/');
    if(!target)throw new Error('要给出文件路径。');
    if(!this.inside(root,target))throw new Error('只能写 Obsidian 库里的文件。');
    if(!/\.md$/i.test(target))throw new Error('只处理 .md 文件。');
    const mode=['replace','append','create'].includes(args.mode)?args.mode:'replace';
    const full=path.resolve(root,target);
    const exists=fs.existsSync(full);
    const before=exists?fs.readFileSync(full,'utf8'):'';
    if(mode!=='create'&&!exists)throw new Error(`文件不存在：${target}（新建请用 mode=create）`);
    const content=String(args.content??'');
    if(!content.trim())throw new Error('内容为空。');
    const after=mode==='replace'?content:mode==='append'?`${before.trimEnd()}\n\n${content.trim()}\n`:content;
    if(after===before)return '内容与现有文件一致，没有需要确认的改动。';
    return {path:target,mode,before,after};
  }

  async runCommand(args){
    const root=this.vaultRoot();
    if(!root)throw new Error('还没有配置 Obsidian 库路径，命令只能在库里执行。');
    const command=String(args.command??'').trim();
    if(!command)throw new Error('命令不能为空。');
    if(command.length>2000)throw new Error('命令太长。');
    const absolute=command.match(/[A-Za-z]:\\[^\s"']+/g)??[];
    for(const candidate of absolute){
      if(!this.inside(root,candidate))throw new Error(`命令里出现了嗅探库外路径的写法：${candidate}。工作目录限定在 ${root}。`);
    }
    if(/(^|[^\w])\.\.([\\/]|$)/.test(command))throw new Error('命令里不允许出现 .. ，避免越出工作目录。');
    if(!args.__confirmed&&DANGEROUS.some(pattern=>pattern.test(command)))return {dangerous:true,command};
    const timeout=Math.min(Number(args.timeout)||CMD_TIMEOUT,180000);
    const output=await new Promise((resolve,reject)=>{
      execFile('powershell.exe',['-NoProfile','-NonInteractive','-Command',command],{cwd:root,timeout,maxBuffer:4*1024*1024,encoding:'utf8'},(error,stdout,stderr)=>{
        if(error&&error.killed)return reject(new Error(`命令超时（${Math.round(timeout/1000)} 秒）。`));
        const text=`${stdout??''}${stderr?`\n[stderr]\n${stderr}`:''}`.trim();
        if(error&&!text)return reject(new Error(`命令失败：${error.message}`));
        resolve(text);
      });
    });
    return {text:output.length>CMD_OUTPUT_LIMIT?`${output.slice(0,CMD_OUTPUT_LIMIT)}\n\n（输出已截断）`:output||'（命令没有输出）'};
  }

  // ---- 工具调度 ----------------------------------------------------------
  async execute(name,args,state){
    switch(name){
      case 'list_docs':return JSON.stringify(this.listDocs(),null,1);
      case 'read_doc':return this.readDoc(args??{});
      case 'search_docs':return this.searchDocs(args??{});
      case 'list_files':return this.listFiles(args??{});
      case 'read_file':return this.readFile(args??{});
      case 'search_vault':return this.searchVault(args??{});
      case 'run_command':{
        const result=await this.runCommand(args??{});
        if(result.dangerous){
          const change=this.queueChange({...state,kind:'command',command:result.command,path:'',mode:'command',before:'',after:''});
          return `这条命令被判定为危险，没有执行。已提交给用户确认（编号 ${change.id}），等用户点「执行」。`;
        }
        return result.text;
      }
      case 'propose_write':{
        const proposal=this.proposeWrite(args??{});
        if(typeof proposal==='string')return proposal;
        const change=this.queueChange({...state,kind:'write',...proposal});
        return `已提交待确认（编号 ${change.id}）：${proposal.path}（${proposal.mode}）。等用户点「应用」后才会写入。`;
      }
      default:return `没有这个工具：${name}。可用工具：list_docs、read_doc、search_docs、list_files、read_file、search_vault、propose_write、run_command。`;
    }
  }

  queueChange({conversationId,turnId,kind,path:filePath,mode,before,after,command}){
    const row={
      id:crypto.randomUUID(),conversation_id:conversationId??'',turn_id:turnId??'',
      kind:kind??'write',path:filePath??'',mode:mode??'replace',
      before:before??'',after:after??'',command:command??'',
      status:'pending',created:new Date().toISOString(),
    };
    this.library.db.run('INSERT INTO agent_changes(id,conversation_id,turn_id,kind,path,mode,before,after,command,status,created) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
      [row.id,row.conversation_id,row.turn_id,row.kind,row.path,row.mode,row.before,row.after,row.command,row.status,row.created]);
    this.library.flush();
    return row;
  }

  // ---- 主循环 ------------------------------------------------------------
  async run({conversationId,question,requestId}){
    if(typeof question!=='string'||!question.trim()||question.length>4000)throw new Error('请输入不超过 4000 字的任务。');
    if(typeof requestId!=='string'||!requestId||requestId.length>100)throw new Error('请求标识不正确。');
    if(this.active.has(requestId))throw new Error('这个任务正在执行。');
    const conversation=this.library.one('SELECT * FROM research_conversations WHERE id=?',[conversationId]);
    if(!conversation)throw new Error('对话不存在。');
    const controller=new AbortController();
    this.active.set(requestId,controller);
    const check=()=>{if(controller.signal.aborted)throw new Error('操作已取消。');};
    const turnId=crypto.randomUUID();
    const trace=[];
    const changes=[];
    const messages=[{role:'system',content:SYSTEM}];
    const history=this.library.all('SELECT question,answer FROM research_turns WHERE conversation_id=? ORDER BY created DESC,rowid DESC LIMIT 4',[conversationId]).reverse();
    for(const item of history)messages.push({role:'user',content:item.question},{role:'assistant',content:stripToolBlocks(String(item.answer)).slice(0,4000)||'（上一轮未生成正文）'});
    messages.push({role:'user',content:question.trim()});
    let answer='';
    try{
      for(let step=0;step<MAX_STEPS;step++){
        check();
        const raw=await this.client.completion(messages,`${requestId}:${step}`,'qa');
        check();
        const calls=parseToolCalls(raw);
        if(!calls.length){
          answer=stripToolBlocks(raw).trim();
          break;
        }
        messages.push({role:'assistant',content:raw});
        const results=[];
        for(const call of calls){
          check();
          let output;
          try{output=await this.execute(call.name,call.args,{conversationId,turnId});}
          catch(error){output=`工具执行失败：${error.message}`;}
          trace.push({step,name:call.name,args:call.args,output:String(output).slice(0,600),at:new Date().toISOString()});
          results.push(`工具结果（${call.name}）：\n${String(output).slice(0,8000)}`);
        }
        messages.push({role:'user',content:results.join('\n\n')});
        // 工具调用越多、越接近上限，越要逼模型收口成结论，而不是继续翻文件。
        if(step>=MAX_STEPS-3)messages.push({role:'user',content:'材料已经足够，请立即用中文给出最终回答，不要再调用任何工具。'});
      }
      if(!answer){
        const final=await this.client.completion([...messages,{role:'user',content:'请基于上面的工具结果直接给出最终回答，不要再调用工具。'}],`${requestId}:final`,'qa');
        answer=stripToolBlocks(final).trim()||'（模型没有给出回答）';
      }
      const pending=this.library.all('SELECT id FROM agent_changes WHERE turn_id=? AND status=?',[turnId,'pending']).map(row=>row.id);
      const now=new Date().toISOString();
      this.library.transaction(()=>{
        this.library.db.run('INSERT INTO research_turns(id,conversation_id,question,answer,sources,method,created,search_context,trace,changes) VALUES(?,?,?,?,?,?,?,?,?,?)',
          [turnId,conversationId,question.trim(),answer,'[]',trace.length?`执行了 ${trace.length} 次工具调用`:'直接回答',now,'{}',JSON.stringify(trace),JSON.stringify(pending)]);
        this.library.db.run('UPDATE research_conversations SET title=?,updated=? WHERE id=?',[history.length?'':question.trim().slice(0,42),now,conversationId]);
      });
      return {turn:{id:turnId,question:question.trim(),answer,sources:[],trace,changes:pending,created:now},changes:this.library.agentChanges(turnId)};
    }finally{
      this.active.delete(requestId);
    }
  }

  cancel(requestId){this.active.get(requestId)?.abort();}
  cancelAll(){for(const key of [...this.active.keys()])this.cancel(key);}

  // ---- 待确认项 ----------------------------------------------------------
  applyChange(id){
    const row=this.library.one('SELECT * FROM agent_changes WHERE id=?',[id]);
    if(!row)throw new Error('找不到待确认项。');
    if(row.status!=='pending')throw new Error('这一项已经处理过了。');
    if(row.kind==='command'){
      return this.execConfirmedCommand(row);
    }
    const root=this.vaultRoot();
    if(!root)throw new Error('还没有配置 Obsidian 库路径。');
    if(!this.inside(root,row.path))throw new Error('路径越出了 Obsidian 库。');
    const full=path.resolve(root,row.path);
    fs.mkdirSync(path.dirname(full),{recursive:true});
    fs.writeFileSync(full,row.after,'utf8');
    this.library.db.run('UPDATE agent_changes SET status=? WHERE id=?',['applied',id]);
    this.library.flush();
    return {ok:true,path:row.path};
  }

  async execConfirmedCommand(row){
    const root=this.vaultRoot();
    if(!root)throw new Error('还没有配置 Obsidian 库路径。');
    const output=await this.runCommand({command:row.command,__confirmed:true}).catch(error=>{
      this.library.db.run('UPDATE agent_changes SET status=? WHERE id=?',['failed',row.id]);
      this.library.flush();
      throw error;
    });
    if(output?.dangerous)throw new Error('命令仍然被判定为危险。');
    this.library.db.run('UPDATE agent_changes SET status=? WHERE id=?',['applied',row.id]);
    this.library.flush();
    return {ok:true,command:row.command,output:output?.text??''};
  }

  discardChange(id){
    this.library.db.run('UPDATE agent_changes SET status=? WHERE id=?',['discarded',id]);
    this.library.flush();
    return {ok:true};
  }
}

// 解析 <tool>{...}</tool>；容错 markdown 代码块、裸 JSON 行，以及 DeepSeek 原生的 DSML 工具调用块。
// DSML 形如：<｜｜DSML｜｜ invoke name="read_doc"><｜｜DSML｜｜ parameter name="args" string="false">{…}</…>
const DSML_BAR='[\\uFF5C|]{2}';
const DSML_KIND='(?:calls|invoke|parameter)';

// 把一段 DSML 参数体解析成工具参数：string="false" 视为 JSON，其余按文本。
function dsmlArgs(body){
  const args={};const param=new RegExp(`<${DSML_BAR}DSML${DSML_BAR}\\s*parameter\\b([^>]*)>([\\s\\S]*?)<\\/${DSML_BAR}DSML${DSML_BAR}\\s*parameter>`,'g');
  let match;
  while((match=param.exec(body))){
    const key=(/name="([^"]+)"/.exec(match[1])??[])[1];
    if(!key)continue;
    const asText=/string="true"/.test(match[1]);const value=match[2].trim();
    if(!asText&&/^[[{]/.test(value)){
      try{
        const parsed=JSON.parse(value);
        if(parsed&&typeof parsed==='object'){
          if(key==='args'&&!Array.isArray(parsed))Object.assign(args,parsed);else args[key]=parsed;
          continue;
        }
      }catch{}
    }
    if(key==='args'){
      try{const parsed=JSON.parse(value);if(parsed&&typeof parsed==='object'&&!Array.isArray(parsed)){Object.assign(args,parsed);continue;}}catch{}
      args.args=value;continue;
    }
    args[key]=value;
  }
  return args;
}

export function parseDsmlCalls(raw){
  const text=String(raw??''),calls=[];
  const invoke=new RegExp(`<${DSML_BAR}DSML${DSML_BAR}\\s*invoke\\b([^>]*)>([\\s\\S]*?)<\\/${DSML_BAR}DSML${DSML_BAR}\\s*invoke>`,'g');
  let match;
  while((match=invoke.exec(text))){
    const name=(/name="([^"]+)"/.exec(match[1])??[])[1];
    if(name)calls.push({name,args:dsmlArgs(match[2])});
  }
  return calls;
}

export function parseToolCalls(raw){
  const text=String(raw??'');
  const calls=[];
  const push=value=>{
    try{
      const parsed=JSON.parse(value);
      if(parsed&&typeof parsed.name==='string')calls.push({name:parsed.name,args:parsed.args&&typeof parsed.args==='object'?parsed.args:{}});
    }catch{}
  };
  const tagged=/<tool>([\s\S]*?)<\/tool>/g;
  let match;
  while((match=tagged.exec(text)))push(match[1].trim());
  if(!calls.length){
    const fenced=/```(?:json)?\s*(\{[\s\S]*?\})\s*```/g;
    while((match=fenced.exec(text)))push(match[1].trim());
  }
  // 同一轮里可能既有 <tool> 行又有原生 DSML 块，两种都要收。
  calls.push(...parseDsmlCalls(text));
  return calls;
}

// 工具标记一律留在工具层，绝不进入回答正文。
export function stripToolBlocks(raw){
  let out=String(raw??'')
    .replace(/<tool>[\s\S]*?<\/tool>/g,'')
    .replace(/```(?:json)?\s*\{"name":[\s\S]*?```/g,'');
  const block=new RegExp(`<${DSML_BAR}DSML${DSML_BAR}\\s*${DSML_KIND}\\b[\\s\\S]*?<\\/${DSML_BAR}DSML${DSML_BAR}\\s*${DSML_KIND}>`,'g');
  for(let pass=0;pass<3;pass++){
    const next=out.replace(block,'');
    if(next===out)break;
    out=next;
  }
  return out
    .replace(new RegExp(`^[ \\t]*<${DSML_BAR}DSML${DSML_BAR}.*$`,'gm'),'')
    .replace(new RegExp(`<\\/?${DSML_BAR}DSML${DSML_BAR}\\s*${DSML_KIND}?[^>]*>`,'g'),'')
    .replace(/\n{3,}/g,'\n\n')
    .trim();
}
