import {suggestions} from './translation-check.mjs';
import {suggest,previewMerge} from './catalog-review.mjs';
import {duplicateGroups,metadata} from '../electron/library-index.mjs';
import {batches,extractRows,comparisons} from './evidence-core.mjs';
import {normalizeTerms} from './terms.mjs';
async function call(name,...args){
  const result=await window.paperdesk[name](...args);
  if(!result.ok)throw Error(result.error);
  return result.data;
}
function el(tag,text='',css=''){
  const node=document.createElement(tag);
  node.textContent=text;node.style.cssText=css;
  return node;
}
function button(text,action,danger=false){
  const node=el('button',text,'font:inherit;padding:8px 12px;border-radius:9px;border:1px solid #8a9bac65;cursor:pointer;white-space:nowrap;background:transparent;color:'+(danger?'#bf4943':'inherit'));
  node.type='button';node.onclick=action;return node;
}
const flex='display:flex;align-items:center;gap:8px;flex-wrap:wrap;';
function dialog(title){
  const d=el('dialog','','color:inherit;background:var(--paper,Canvas);width:min(640px,94vw);max-height:82dvh;border:1px solid #8798aa55;border-radius:16px;box-shadow:0 14px 75px #0004;padding:20px;font-size:15px;line-height:1.55');
  const head=el('div','',flex+'justify-content:space-between');
  head.append(el('strong',title,'font-size:19px'),button('关闭',()=>d.close()));
  const msg=el('p','','font-size:13px;opacity:.85'),body=el('div');
  msg.role='status';d.append(head,msg,body);document.body.append(d);d.onclose=()=>d.remove();d.showModal();
  return {d,msg,body};
}
export async function openBin(refresh){
  const {d,msg,body}=dialog('回收站');
  let saving=false;
  async function change(method,id){
    if(saving)return;
    saving=true;
    try{
      await call(method,id);await refresh();await draw();
      msg.textContent=method==='restore'?'已恢复到文献库':'已永久删除本机副本';
    }catch(e){msg.textContent=e.message;}finally{saving=false;}
  }
  async function draw(){
    const data=await call('trashList');body.replaceChildren();
    msg.textContent=data.length?'仅在本机保留，恢复后可继续阅读。':'回收站为空';
    for(const item of data){
      const row=el('div','','border-top:1px solid #8499ac44;padding:14px 0');
      const actions=el('div','',flex+'margin-top:10px');
      const normal=()=>actions.replaceChildren(button('恢复',()=>change('restore',item.id)),
        button('永久删除',()=>actions.replaceChildren(el('small','本机副本、笔记、证据表记录和关联卡片将被删除，无法撤销。'),
          button('取消',normal),button('确认永久删除',()=>change('purge',item.id),true)),true));
      normal();row.append(el('strong',item.title,'overflow-wrap:anywhere'),el('small',new Date(item.removed_at).toLocaleString(),'display:block;opacity:.7'),actions);
      body.append(row);
    }
  }
  try{await draw();}catch(e){msg.textContent=e.message;}
}
export function offerUndo(id,refresh){
  document.getElementById('congdu-undo')?.remove();
  const bar=el('div','已移入回收站',flex+'position:fixed;bottom:calc(70px + env(safe-area-inset-bottom));left:50%;transform:translateX(-50%);background:#203846;color:white;z-index:2147483630;padding:8px 14px;border-radius:12px;box-shadow:0 6px 22px #0003;white-space:nowrap');
  bar.id='congdu-undo';
  const timer=setTimeout(()=>bar.remove(),6500);
  bar.append(button('撤销',async()=>{
    clearTimeout(timer);
    try{await call('restore',id);await refresh();bar.remove();}
    catch(e){bar.textContent=e.message;setTimeout(()=>bar.remove(),5000);}
  }));
  document.body.append(bar);
}
export function catalogCheck(papers,refresh,open){
  const {d,msg,body}=dialog('文献查重与信息补全');
  const info=el('p','仅在本机读取已解析的 PDF 首页，补充明确标注的 DOI、PMID 和发表年份。已有字段保留，疑似重复文献由你核对，文件不会自动合并或删除。','font-size:13px;line-height:1.65');
  const run=button('补全缺失信息',async()=>{
    run.disabled=true;msg.textContent='正在读取已解析的首页…';
    try{
      const changes=await call('enrich');
      const docs=await refresh();
      render(docs,changes);
    }catch(e){msg.textContent=e.message;}
    finally{run.disabled=false;}
  });
  let current=papers;
  const tools=el('div','',flex);
  tools.append(run,button('联网补全',()=>onlineCatalog(current,async()=>{current=await refresh();render(current);})),button('引用关系',()=>showGraph(current,(p,page)=>{d.close();open(p,page);})));
  d.insertBefore(info,msg);d.insertBefore(tools,msg);
  function render(docs,changes){
    current=docs;
    body.replaceChildren();
    const groups=duplicateGroups(docs);
    const pdfs=docs.filter(p=>p.source_type==='pdf');
    const pending=pdfs.filter(p=>p.parser==='pending').length;
    msg.textContent=(changes?'本次补全 '+changes.length+' 篇 · ':'')+'疑似重复 '+groups.length+' 组 · '+pending+' 篇 PDF 尚待打开解析';
    for(const group of groups){
      body.append(el('strong',group.label,'display:block;margin:18px 0 6px;overflow-wrap:anywhere'));
      body.append(button('合并预览',()=>mergeDialog(group.docs)));
      for(const doc of group.docs){
        const m=metadata(doc);
        const row=button('',()=>{d.close();open(doc);});
        row.style.cssText+=';display:block;text-align:left;white-space:normal;overflow-wrap:anywhere;width:100%;margin:5px 0';
        row.append(el('div',doc.title),el('small',[doc.filename,m.date,m.DOI||m.doi,(doc.note_count||0)+' 条笔记'].filter(Boolean).join(' · '),'opacity:.78'));
        body.append(row);
      }
    }
    for(const c of changes||[])body.append(el('p',c.title+' · '+Object.entries(c.added).map(([k,v])=>(k==='date'?'年份':k)+' '+v).join(' · '),'font-size:13px;overflow-wrap:anywhere'));
  }
  render(papers);
}

export function fullSearch(open){
  const {d,msg,body}=dialog('全文搜索');
  const input=el('input','','box-sizing:border-box;width:100%;border-radius:9px;padding:10px;color:inherit;background:transparent;border:1px solid #8499ac88;font:inherit');
  input.placeholder='搜索标题、正文、译文和笔记';input.type='search';
  const form=el('form','',flex+'flex-wrap:nowrap;margin-top:14px');
  const submit=button('搜索',()=>{});submit.type='submit';form.append(input,submit);d.insertBefore(form,msg);
  input.focus();msg.textContent='在本机已解析的文献和已缓存的译文中查找。';
  const scope=el('div','',flex+'margin:12px 0;font-size:13px');
  scope.role='group';scope.setAttribute('aria-label','检索结果类型');
  d.insertBefore(scope,msg);
  let epoch=0;
  d.addEventListener('close',()=>epoch++);
  form.onsubmit=async e=>{
    e.preventDefault();const key=input.value.trim().toLowerCase(),run=++epoch;
    scope.replaceChildren();body.replaceChildren();if(!key){msg.textContent='请输入关键词';return;}
    let errors=0;
    const hits={'文献':[],'笔记':[],'原文':[],'译文':[]};
    function renderHit(doc,kind,value,index,page,block){
      const row=button('',()=>{d.close();open(doc,page,block);});
      row.style.cssText+=';display:block;width:100%;text-align:left;white-space:normal;overflow-wrap:anywhere;margin:8px 0';
      const snippet=el('div');
      snippet.append(value.slice(Math.max(index-44,0),index),el('mark',value.slice(index,index+key.length)),value.slice(index+key.length,index+key.length+70));
      row.append(el('small',kind+' · '+doc.title+(page?' · 第 '+page+' 页':''),'opacity:.75'),snippet);
      body.append(row);
    }
    try{
      const docs=await call('list');
      const lookup=new Map(docs.map(doc=>[doc.id,doc]));
      for(let offset=0;offset<docs.length;offset+=20){
        if(run!==epoch)return;
        msg.textContent='正在查找 '+offset+' / '+docs.length;
        const ids=docs.slice(offset,offset+20).map(d=>d.id);
        const batch=await call('searchBatch',{ids,query:key});
        if(run!==epoch)return;
        errors+=batch.errors;
        for(const [id,...hit] of batch.hits){
          if(lookup.has(id)&&hits[hit[0]])hits[hit[0]].push([lookup.get(id),...hit]);
        }
      }
      if(run!==epoch)return;
      const groups={全部:Object.values(hits).flat(),...hits};
      function display(name){
        body.replaceChildren();
        const list=groups[name];
        for(const item of scope.children){
          const current=item.dataset.group===name;
          item.setAttribute('aria-pressed',String(current));
          item.style.background=current?'var(--choice)':'transparent';
          item.style.fontWeight=current?'600':'400';
        }
        let cursor=0;
        const more=button('',append);
        function append(){
          more.remove();
          const end=Math.min(cursor+120,list.length);
          while(cursor<end)renderHit(...list[cursor++]);
          const left=list.length-cursor;
          if(left){more.textContent='继续显示 '+Math.min(120,left)+' 条（剩余 '+left+' 条）';body.append(more);}
        }
        append();
        msg.textContent='找到 '+list.length+' 条结果'+(errors?'，有 '+errors+' 篇未能完整检索':'');
      }
      for(const [name,list] of Object.entries(groups)){
        const item=button(name+' '+list.length,()=>display(name));
        item.dataset.group=name;
        item.disabled=!list.length;
        item.style.padding='5px 9px';
        scope.append(item);
      }
      display('全部');
    }catch(error){if(run===epoch)msg.textContent=error.message;}
  };
}

const statuses=['待核对','已核对','未报告','结论冲突','未读全文'];
const stages=['待阅读','阅读中','精读中','待复习','已整理'];
const defaults=['研究目的','主要发现','研究局限'].map((name,i)=>({name,id:'q'+i}));
const textOf=b=>(b.caption||b.text||'').trim();
const clean=s=>String(s??'').replace(/[\t\r\n]+/g,' ').trim();
const safe=s=>/^[=+@-]/.test(clean(s))?"'"+clean(s):clean(s);
const md=s=>clean(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/[\\|[\]*_`]/g,'\\$&');
const link=(id,source)=>'congdu://open?'+new URLSearchParams({doc:id,page:String(source.page),block:source.blockId});
export function exportMatrix(docs,rows,cols,format,desktop){
  if(format==='tsv'){
    const header=['文献','阅读状态',...cols.flatMap(c=>['结论','核对状态','页码','原文','定位'].map(f=>c.name+' · '+f))];
    const records=docs.map(d=>{
      const row=rows[d.id];
      return [d.title,row.stage||stages[0],...cols.flatMap(({id})=>{
        const cell=row.cells[id],s=cell?.source;
        return [cell?.answer,cell?.state||'未填写',s?.page,s?.quote,s?(desktop?link(d.id,s):s.blockId):''];
      })];
    });
    return [header,...records].map(r=>r.map(safe).join('\t')).join('\r\n');
  }
  return ['# 跨文献证据表',...docs.map(d=>{
    const row=rows[d.id];
    return ['## '+md(d.title),'阅读状态　'+md(row.stage||stages[0]),...cols.map(c=>{
      const cell=row.cells[c.id],s=cell?.source;
      const page=s?'第 '+s.page+' 页':'';
      return ['### '+md(c.name),md(cell?.state||'未填写'),md(cell?.answer),s?'> '+md(s.quote):'',s&&desktop?'['+page+']('+link(d.id,s)+')':page].filter(Boolean).join('\n\n');
    })].join('\n\n');
  })].join('\n\n');
}
function field(tag,label,placeholder=''){
  const node=el(tag,'','box-sizing:border-box;min-width:0;width:100%;padding:9px 11px;border:1px solid #8295a668;background:transparent;color:inherit;font:inherit;border-radius:9px');
  node.setAttribute('aria-label',label);node.placeholder=placeholder;return node;
}
function choose(label,options,value,action){
  const s=field('select',label);s.style.width='auto';
  for(const name of options)s.append(el('option',name,'color:CanvasText;background:Canvas'));
  s.value=value||options[0];s.onchange=()=>action?.(s.value);return s;
}
function primary(label,fn){
  const b=button(label,fn);b.style.background='#17645f';b.style.color='white';return b;
}
export async function evidence(open,desktop=false){
  const {d,msg,body}=dialog('跨文献证据表');
  d.style.width='min(1100px,96vw)';d.style.maxHeight='90dvh';d.style.padding='16px';
  d.style.background='Canvas';d.style.color='CanvasText';d.style.colorScheme='light dark';
  let docs,rows,cols,busy=false;
  try{
    docs=await call('list');
    const saved=await call('evidenceRead');
    rows=saved.rows;cols=saved.columns||defaults;
    for(const doc of docs)rows[doc.id]??={cells:{},active:false};
  }catch(e){msg.textContent=e.message;return;}
  const selected=()=>docs.filter(doc=>rows[doc.id].active);
  async function save(id,value,done){
    if(busy)return;
    busy=true;body.inert=true;
    try{
      await call('evidenceWrite',id,JSON.stringify(value),JSON.stringify(id?rows[id]:cols));
      if(id)rows[id]=value;else cols=value;
      done();
    }catch(err){msg.textContent='保存失败，'+err.message;}
    finally{body.inert=false;busy=false;}
  }
  const toolbar=()=>el('div','',flex+'margin:10px 0');
  function pick(){
    body.replaceChildren();msg.textContent='选择要对照的文献。取消选择会隐藏这一行，保留已填内容。';
    const find=field('input','筛选文献','按标题、标签或文件名筛选');
    const items=el('div','','max-height:48dvh;overflow:auto');
    const bar=toolbar(),finish=primary('查看证据表',grid);
    function count(){finish.textContent='查看证据表（'+selected().length+'）';}
    function render(){
      items.replaceChildren();count();
      for(const doc of docs.filter(p=>[p.title,p.tags,p.filename].join(' ').toLowerCase().includes(find.value.trim().toLowerCase()))){
        const label=el('label','',flex+'flex-wrap:nowrap;padding:12px 4px;cursor:pointer;border-bottom:1px solid #8295a63b;overflow-wrap:anywhere');
        const check=el('input','','width:18px;height:18px;flex:none;accent-color:#17645f');check.type='checkbox';check.checked=rows[doc.id].active;
        check.onchange=()=>save(doc.id,{...rows[doc.id],active:check.checked},count).then(()=>{check.checked=rows[doc.id].active;});
        label.append(check,doc.title);items.append(label);
      }
      if(!items.children.length)items.append(el('p',docs.length?'没有匹配的文献':'请先在文献库导入论文。'));
    }
    find.oninput=render;bar.append(finish);body.append(find,items,bar);render();
  }
  function question(col){
    body.replaceChildren();msg.textContent=col?'修改问题名称，已有答案和引文会保留。':'新增的问题会出现在每篇文献下。';
    const name=field('input','问题名称','例如：作者如何解释这一结果？');name.maxLength=90;name.value=col?.name||'';
    const bar=toolbar();bar.append(primary('保存问题',()=>{
      const value=name.value.trim();
      if(!value||cols.some(c=>c.id!==col?.id&&c.name===value)){msg.textContent='请输入不重复的问题名称';return;}
      save('',col?cols.map(c=>col.id===c.id?{...col,name:value}:c):[...cols,{id:crypto.randomUUID(),name:value}],grid);
    }),button('取消',grid));
    body.append(name,bar);name.focus();
  }
  async function jump(doc,source){
    try{
      const blocks=await call('searchBlocks',doc.id);
      const matches=blocks.filter(b=>b.page===source.page&&textOf(b).includes(source.quote));
      const exact=matches.find(b=>b.id===source.blockId)||(matches.length===1?matches[0]:null);
      if(!exact){
        msg.textContent='原文可能已重新解析，无法唯一定位。请重新选择引文，或打开原页核对。';
        const go=button('打开原页',()=>{d.close();open(doc,source.page,null);});
        msg.append(go);return;
      }
      d.close();open(doc,source.page,{...source,blockId:exact.id});
    }catch(e){msg.textContent=e.message;}
  }
  function edit(doc,col){
    const row=rows[doc.id],cell=row.cells[col.id];
    let source=cell?.source||null,blocks=[];
    body.replaceChildren();msg.textContent=doc.title;
    const answer=field('textarea','提取结果','填写提取结果或自己的判断');answer.rows=3;answer.maxLength=5000;answer.value=cell?.answer||'';
    const state=choose('核对状态',statuses,cell?.state);
    const quote=el('div','','padding:10px 12px;background:#558c8417;border-left:3px solid #37847a;border-radius:5px;overflow-wrap:anywhere;max-height:21dvh;overflow:auto');
    const actions=toolbar(),search=field('input','查找原文','输入关键词，从这篇论文中选取原文');
    const matches=el('div','','max-height:26dvh;overflow:auto');
    const form=toolbar();
    function showSource(){
      quote.replaceChildren();actions.replaceChildren();
      if(source){
        quote.textContent='第 '+source.page+' 页　'+source.quote;
        actions.append(button('移除引文',()=>{source=null;state.value=statuses[0];showSource();}));
      }else quote.textContent='尚未关联原文';
    }
    function filter(){
      const key=search.value.trim().toLowerCase();matches.replaceChildren();
      const found=blocks.filter(b=>textOf(b)&&textOf(b).toLowerCase().includes(key));
      for(const b of found.slice(0,50)){
        const t=textOf(b),i=key?t.toLowerCase().indexOf(key):0;
        const item=button('第 '+b.page+' 页 · '+(i>35?'…':'')+t.slice(Math.max(0,i-35),i+160)+(t.length>i+160?'…':''),()=>{
          source={page:b.page,blockId:b.id,quote:t};showSource();matches.replaceChildren();search.value='';answer.focus();
        });
        item.style.cssText+=';margin:4px 0;white-space:normal;width:100%;text-align:left;overflow-wrap:anywhere';matches.append(item);
      }
      if(found.length>50)matches.append(el('small','显示前 50 段，请输入更具体的关键词。'));
      if(!found.length)matches.textContent=blocks.length?'没有匹配段落':'请先打开论文完成文字提取。';
    }
    search.oninput=filter;search.onfocus=filter;
    const commit=(value)=>{
      const cells={...row.cells};if(value)cells[col.id]=value;else delete cells[col.id];
      save(doc.id,{...row,cells},grid);
    };
    form.append(state,primary('保存单元格',()=>{
      if(state.value==='已核对'&&!source){msg.textContent='标为已核对前，请先选取原文。';return;}
      if(!answer.value.trim()&&!source&&['待核对','已核对','结论冲突'].includes(state.value)){msg.textContent='请填写结果或关联原文。';return;}
      commit({answer:answer.value.trim(),state:state.value,source});
    }),button('取消',grid));
    if(cell)form.append(button('清空此格',e=>{e.currentTarget.replaceWith(button('确认清空',()=>commit(null),true));},true));
    body.append(el('strong',col.name),answer,form,quote,actions,search,matches);showSource();
    search.disabled=true;
    call('searchBlocks',doc.id).then(data=>{blocks=data;search.disabled=false;if(!blocks.length)filter();}).catch(e=>{matches.textContent=e.message;});
  }
  async function output(format){
    const text=exportMatrix(selected(),rows,cols,format,desktop);
    if(desktop){
      try{msg.textContent=await call('evidenceExport',format,text)?'已导出证据表':'已取消导出';}catch(e){msg.textContent=e.message;}
      return;
    }
    body.replaceChildren();msg.textContent='复制后可粘贴到'+(format==='tsv'?'电子表格':'Obsidian')+'。';
    const fieldText=field('textarea','导出内容');fieldText.rows=9;fieldText.readOnly=true;fieldText.value=text;
    const bar=toolbar();bar.append(primary('复制全部',async()=>{
      fieldText.focus();fieldText.select();
      try{await navigator.clipboard.writeText(text);msg.textContent='已复制';}
      catch{msg.textContent=document.execCommand('copy')?'已复制':'请长按已选内容，选择复制。';}
    }),button('返回表格',grid));
    body.append(fieldText,bar);
  }
  async function extract(){
    body.replaceChildren();
    msg.textContent='只处理空格。开始后，已解析正文和问题将分批发送给当前问答模型，可能产生费用。候选暂存在本机，不参与同步。';
    const bar=toolbar(),summary=el('p'),results=el('div'),errors=el('div');
    const targets=selected().filter(p=>cols.some(c=>!rows[p.id].cells[c.id]));
    let stopped=false,proposals=[],running=false;
    const leave=button('返回表格',()=>{stopped=true;grid();});
    body.append(bar,summary,errors,results);bar.append(leave);
    const show=(doc,col,cell,checked=true)=>{
      const check=el('input');check.type='checkbox';check.checked=checked;
      check.onchange=async()=>{
        try{await call('draftPut',doc.id,[{key:col.id,name:col.name,cell,checked:check.checked}]);}
        catch(e){check.checked=!check.checked;errors.textContent=e.message;}
      };
      const label=el('label','','display:block;padding:12px 0;border-top:1px solid #8295a650;overflow-wrap:anywhere;cursor:pointer');
      label.append(check,el('strong',' '+doc.title+' · '+col.name),el('div',cell.answer),el('small','第 '+cell.source.page+' 页 ｜ '+cell.source.quote));
      results.append(label);proposals.push({doc,col,cell,check});
    };
    const pendingFor=doc=>cols.filter(c=>!rows[doc.id].cells[c.id]&&!proposals.some(x=>x.doc.id===doc.id&&x.col.id===c.id));
    async function commit(){
      body.inert=true;let saved=0,skipped=0;
      try{
        const latest=await call('evidenceRead');
        for(const doc of targets){
          const row=latest.rows[doc.id],previous=JSON.stringify(row);
          const picked=proposals.filter(x=>x.doc.id===doc.id&&x.check.checked);
          if(!picked.length)continue;
          if(!row?.active){skipped+=picked.length;continue;}
          const blocks=await call('searchBlocks',doc.id);
          let changed=0;
          for(const x of picked){
            const s=x.cell.source;
            if(row.cells[x.col.id]||!(latest.columns||defaults).some(c=>c.id===x.col.id&&c.name===x.col.name)||
              !blocks.some(b=>b.page===s.page&&b.id===s.blockId&&textOf(b).includes(s.quote))){skipped++;continue;}
            row.cells[x.col.id]=x.cell;changed++;
          }
          if(changed){await call('evidenceWrite',doc.id,JSON.stringify(row),previous);saved+=changed;}
          rows[doc.id]=row;
        }
        grid();msg.textContent='写入 '+saved+' 条待核对结果，跳过 '+skipped+' 条已变更记录。未勾选的候选保留在本机。';
      }catch(e){msg.textContent='已写入 '+saved+' 条。'+e.message;}
      finally{body.inert=false;}
    }
    function controls(){
      const left=targets.filter(doc=>pendingFor(doc).length);
      bar.replaceChildren();
      if(left.length)bar.append(primary('开始提取（'+left.length+' 篇）',run));
      if(proposals.length){
        bar.append(primary('写入勾选项',commit),button('清除候选',e=>{
          e.currentTarget.replaceWith(button('确认清除所选论文的候选',async()=>{
            try{await call('draftClear',targets.map(x=>x.id));extract();}catch(e){errors.textContent=e.message;}
          },true));
        },true));
      }
      bar.append(leave);
    }
    async function run(){
      if(running)return;
      running=true;stopped=false;
      let rejected=0,done=0;
      errors.replaceChildren();
      const stop=button('停止后续请求',()=>{stopped=true;stop.disabled=true;});
      bar.replaceChildren(stop,leave);
      const remaining=targets.filter(doc=>pendingFor(doc).length);
      for(const doc of remaining){
        if(stopped||!d.open||!bar.isConnected)break;
        try{
          const chunks=batches(await call('searchBlocks',doc.id));
          if(!chunks.length)throw Error('未提取正文，请先打开论文');
          for(const [index,items] of chunks.entries()){
            const pending=pendingFor(doc);
            if(stopped||!d.open||!pending.length)break;
            summary.textContent='第 '+(done+1)+' / '+remaining.length+' 篇 · 第 '+(index+1)+' / '+chunks.length+' 批 · '+doc.title;
            for(let n=0;n<pending.length;n+=8){
              if(stopped||!d.open)break;
              const group=pending.slice(n,n+8);
              const raw=await call('evidenceAI',{mode:'extract',questions:group.map(c=>c.name),items:items.map(({text})=>({text}))});
              if(!d.open||!bar.isConnected)return;
              const parsed=extractRows(raw,items,group);rejected+=parsed.rejected;
              const candidates=[...parsed.cells].map(([key,cell])=>({key,cell,name:group.find(c=>c.id===key).name,checked:true}));
              if(candidates.length)await call('draftPut',doc.id,candidates);
              for(const x of candidates)show(doc,group.find(c=>c.id===x.key),x.cell);
            }
          }
        }catch(e){errors.append(el('p',doc.title+' · '+e.message));}
        done++;
      }
      running=false;controls();
      summary.textContent=(stopped?'已停止。':'提取结束。')+'候选 '+proposals.length+' 条，拒绝 '+rejected+' 条无效结果。无证据的格子保持空白。';
    }
    try{
      for(const doc of targets){
        if(!bar.isConnected)return;
        for(const draft of await call('draftRead',doc.id)){
          const col=cols.find(c=>c.id===draft.key&&c.name===draft.name);
          if(col&&!rows[doc.id].cells[col.id])show(doc,col,draft.cell,draft.checked);
        }
      }
      summary.textContent=proposals.length?'已恢复 '+proposals.length+' 条候选，继续提取时会跳过这些单元格。':targets.length?'请选择开始提取，已有记录不会被覆盖。':'所选论文均已填完。';
      controls();
    }catch(e){errors.textContent=e.message;}
  }
  function compare(){
    body.replaceChildren();
    const bar=toolbar(),list=el('div'),analysis=el('div');
    const fieldName=choose('对比问题',cols.map(c=>c.name),cols[0].name,render);
    fieldName.style.maxWidth='100%';
    const ai=primary('发送已核对引文给模型对比',async()=>{
      ai.disabled=fieldName.disabled=true;analysis.textContent='正在比较…';
      try{
        const raw=await call('evidenceAI',{mode:'compare',question:fieldName.value,items:verified.map(({cell})=>({answer:cell.answer,quote:cell.source.quote.slice(0,2000)}))});
        const groups=comparisons(raw,verified.length);
        analysis.replaceChildren(el('strong',groups.length?'模型对比草稿 · 请核对原文':'未返回有效的跨文献对比'));
        for(const g of groups){
          const line=el('div','','margin:10px 0;overflow-wrap:anywhere');line.append(el('strong',g.kind+'　'),g.summary);
          for(const i of new Set(g.refs))line.append(button('['+i+']',()=>verified[i-1].node.scrollIntoView({block:'center'})));
          analysis.append(line);
        }
        if(groups.length)analysis.append(button("导出对比报告",()=>exportReport(groups)));
      }catch(e){analysis.textContent=e.message;}
      finally{ai.disabled=fieldName.disabled=false;}
    });
    async function exportReport(groups){
      const lines=['# 结论对比 · '+md(fieldName.value),'模型对比草稿，需人工复核。','## 比较结果'];
      for(const g of groups)lines.push('**'+md(g.kind)+'**　'+md(g.summary)+'　'+[...new Set(g.refs)].map(i=>'['+i+']').join(' '));
      lines.push('## 已核对的引文');
      for(const [i,{doc,cell}] of verified.entries()){
        const source=cell.source;
        lines.push('### ['+(i+1)+'] '+md(doc.title),md(cell.answer),'> '+md(source.quote),'[第 '+source.page+' 页]('+link(doc.id,source)+')');
      }
      try{msg.textContent=await call('evidenceExport','md',lines.join('\n\n'),'comparison')?'已保存对比报告':'已取消导出';}
      catch(e){msg.textContent=e.message;}
    }
    const verified=[];
    function render(){
      verified.length=0;list.replaceChildren();analysis.replaceChildren();
      const col=cols.find(c=>c.name===fieldName.value);
      for(const doc of selected()){
        const cell=rows[doc.id].cells[col.id],node=el('section','','border-top:1px solid #8196aa55;padding:12px 0;overflow-wrap:anywhere');
        const checked=cell?.state==='已核对'&&cell.source;
        if(checked)verified.push({doc,cell,node});
        node.append(el('strong',(checked?'['+verified.length+'] ':'')+doc.title),el('small','　'+(cell?.state||'未填写')),el('div',cell?.answer||''));
        if(cell?.source)node.append(el('blockquote',cell.source.quote,'margin:8px 0;padding:10px;border-left:3px solid #37847a;background:#558c8417'),button('查看第 '+cell.source.page+' 页',()=>jump(doc,cell.source)));
        list.append(node);
      }
      ai.disabled=verified.length<2;
      msg.textContent='本地对照全部已选论文。模型对比只发送当前问题及已核对的结论和引文（'+verified.length+' 篇，至少 2 篇），不会修改表格。';
    }
    bar.append(fieldName,ai,button('返回表格',grid));body.append(bar,analysis,list);render();
  }
  function grid(){
    const papers=selected();
    body.replaceChildren();
    const bar=toolbar();bar.append(button('选择文献',pick),button('添加问题',()=>question()));
    
    body.append(bar);
    if(!papers.length){msg.textContent='还没有选择文献';return;}
    bar.append(primary('AI 批量提取',extract),button('结论对比',compare));
    bar.append(button('导出表格',()=>output('tsv')),button('导出 Markdown',()=>output('md')));
    let filled=0;
    const wrap=el('div','','overflow:auto;max-height:60dvh;border-radius:10px;border:1px solid #8196aa52');
    const table=el('table','','width:100%;border-collapse:separate;border-spacing:0;text-align:left;font-size:14px;color:inherit');
    function box(tr,header=false){
      const td=el(header?'th':'td','','min-width:clamp(142px,22vw,204px);max-width:320px;padding:10px;border-bottom:1px solid #8196aa42;border-right:1px solid #8196aa36;vertical-align:top;overflow-wrap:anywhere;'+(header?'position:sticky;top:0;background:Canvas;z-index:2;':''));
      tr.append(td);return td;
    }
    const head=table.createTHead().insertRow();box(head,true).textContent='文献 / 阅读状态';
    for(const col of cols){
      const rename=button(col.name,()=>question(col));rename.title='修改问题名称';rename.style.whiteSpace='normal';box(head,true).append(rename);
    }
    const tbody=table.createTBody();
    for(const doc of papers){
      const row=rows[doc.id],tr=tbody.insertRow(),first=box(tr);
      first.append(el('strong',doc.title,'display:block;margin-bottom:10px'),choose('阅读状态',stages,row.stage,stage=>save(doc.id,{...row,stage},grid)));
      for(const col of cols){
        const td=box(tr),cell=row.cells[col.id];
        if(cell)filled++;
        const entry=button(cell?.answer||cell?.state||'＋ 填写',()=>edit(doc,col));
        entry.setAttribute('aria-label','填写 '+col.name+' · '+doc.title);
        entry.style.cssText+=';display:block;width:100%;white-space:pre-wrap;overflow-wrap:anywhere;text-align:left;max-height:180px;overflow:auto';
        td.append(entry);
        if(cell){
          const foot=toolbar();foot.append(el('small',cell.state,'color:'+(cell.state==='已核对'?'#258576':'inherit')));
          if(cell.source)foot.append(button('第 '+cell.source.page+' 页 ↗',()=>jump(doc,cell.source)));
          td.append(foot);
        }
      }
    }
    msg.textContent=papers.length+' 篇文献 · 已填 '+filled+' / '+papers.length*cols.length+' 格 · 手机或平板可通过「手机同步」连接码合并证据';
    wrap.append(table);body.append(wrap);
  }
  if(selected().length)grid();else pick();
}

export async function learningTools(open,blocks=[],hooks={}){
  const {d,msg,body}=dialog('术语与复习');
  if(hooks.onClose)d.addEventListener('close',hooks.onClose,{once:true});
  d.style.background='Canvas';d.style.color='CanvasText';d.style.colorScheme='light dark';
  let prefs;
  try{prefs=await call('learningRead');}catch(e){msg.textContent=e.message;return;}
  const tabs=el('div','',flex+'margin:10px 0');d.insertBefore(tabs,msg);
  const actions=()=>el('div','',flex+'margin:10px 0');
  async function apply(next,render){
    d.inert=true;
    try{const before=JSON.stringify(prefs.terms);await call('learningWrite',next,prefs);prefs=await call('learningRead');if(JSON.stringify(prefs.terms)!==before)hooks.onTermsChanged?.();render();msg.textContent='已保存在本机。';}
    catch(e){msg.textContent=e.message;}finally{d.inert=false;}
  }
  function glossary(){
    msg.textContent='简体中文翻译时，只把当前片段命中的词对发给所选模型。原词匹配不区分大小写，原样保留时两栏填相同文字。';
    body.replaceChildren();
    const source=field('input','术语原词','原词，如 confidence interval');
    const target=field('input','指定译法','指定译法，如 置信区间');
    source.maxLength=target.maxLength=120;
    const bar=actions();let index=-1;
    const save=primary('保存术语',()=>{
      try{
        const terms=prefs.terms.slice();
        terms[index<0?terms.length:index]=[source.value,target.value];
        apply({...prefs,terms:normalizeTerms(terms)},glossary);
      }catch(e){msg.textContent=e.message;}
    });
    bar.append(save,button('重置输入',glossary));
    const list=el('div','','max-height:36dvh;overflow:auto');
    for(const [i,pair] of prefs.terms.entries()){
      const row=actions();row.style.borderTop='1px solid #8295a644';row.style.paddingTop='9px';
      row.append(el('span',pair.join(' → '),'flex:1;overflow-wrap:anywhere;min-width:120px'),button('编辑',()=>{
        index=i;[source.value,target.value]=pair;save.textContent='保存修改';source.focus();
      }),button('删除',e=>e.currentTarget.replaceWith(button('确认删除',()=>apply({...prefs,terms:prefs.terms.filter((_,j)=>i!==j)},glossary),true)),true));
      list.append(row);
    }
    if(blocks.length){
      const select=field('select','本文术语候选','');
      const candidates=suggestions(blocks).filter(([term])=>!prefs.terms.some(([word])=>word.toLowerCase()===term.toLowerCase()));
      select.append(new Option(candidates.length?'本文缩写与专名 · 选择后可改译法或原样保留':'暂无新候选',''));
      for(const [term,full] of candidates)select.append(new Option(full?term+' · '+full:term,term));
      select.onchange=()=>{
        if(!select.value)return;
        index=-1;source.value=target.value=select.value;save.textContent='保存术语';target.focus();
      };
      body.append(select);
    }
    body.append(source,target,bar,el('small','本机术语 · '+prefs.terms.length+' 条'),list);
  }
  async function difficult(){
    body.replaceChildren();
    msg.textContent='按累计选择「忘记」的次数筛选。此列表不改变复习计划。';
    const bar=actions(),list=el('div','','max-height:48dvh;overflow:auto');
    const threshold=choose('遗忘次数',Array.from({length:10},(_,i)=>String(i+1)),String(prefs.threshold),v=>apply({...prefs,threshold:Number(v)},difficult));
    bar.append('累计遗忘至少',threshold,'次');body.append(bar,list);
    try{
      const cards=(await call('studyList')).filter(c=>c.again_count>=prefs.threshold).sort((a,b)=>b.again_count-a.again_count);
      list.append(el('small',cards.length?'共 '+cards.length+' 张，展开可核对答案和语境。':'目前没有达到该次数的卡片。'));
      for(const card of cards){
        const row=el('details','','border-bottom:1px solid #8295a655;padding:12px 0;overflow-wrap:anywhere');
        row.append(el('summary',card.again_count+' 次 · '+(card.front||card.term),'cursor:pointer'),el('p',card.back||'暂无答案'),el('small',[card.context,card.doc_title,card.page?'第 '+card.page+' 页':''].filter(Boolean).join(' · ')));
        list.append(row);
      }
    }catch(e){list.textContent=e.message;}
  }
  tabs.append(button('术语库',glossary),button('检查译法',()=>checkTerms((id,page)=>{d.close();open(id,page);})),button('难记卡片',difficult));glossary();
}
export async function editTranslation(docId,block,expected,update){
  const {d,msg,body}=dialog('修订译文');
  const input={docId,blockId:block.id,source:block.text};
  try{
    const data=await call('revision',input);
    if(!d.open)return;
    msg.textContent='只修改本文当前段落，保留机器译文。';
    body.append(el('div',block.text,'line-height:1.6;max-height:20vh;overflow:auto;white-space:pre-wrap'));
    if(data.terms.length)body.append(el('p',data.terms.map(pair=>pair.join(' → ')).join(' · ')));
    const area=el('textarea','','width:100%;height:25vh;margin:12px 0;box-sizing:border-box;padding:10px;background:transparent;color:inherit;font:inherit;border:1px solid #8798aa89;border-radius:8px');
    area.setAttribute('aria-label','人工译文');area.value=expected;area.maxLength=32000;
    async function save(value){
      try{
        const result=await call('revision',{...input,expected,value});
        update(result.text);d.close();
      }catch(e){msg.textContent=e.message;}
    }
    body.append(area,button('保存修订',()=>save(area.value)));
    if(data.current)body.append(button(data.original?'恢复机器译文':'移除人工修订',()=>save(null)));
    area.focus();
  }catch(e){msg.textContent=e.message;}
}

async function checkTerms(open){
  const {d,msg,body}=dialog('跨文献术语检查');
  msg.textContent='正在检查当前翻译设置下的缓存与人工修订…';
  try{
    const report=await call('termReview');
    msg.textContent='检查 '+report.checked+' 段当前可用译文，'+report.rows.length+' 段未逐字匹配指定译法。仅供核对。';
    for(const row of report.rows){
      const item=button('',()=>{d.close();open(row.id,row.page);});
      item.style.cssText+=';display:block;text-align:left;white-space:normal;width:100%;margin:6px 0';
      item.append(el('strong',row.missing.map(pair=>pair.join(' → ')).join(' · ')),el('div',row.title+' · 第 '+row.page+' 页'),el('small',row.text));
      body.append(item);
    }
  }catch(e){msg.textContent=e.message;}
}

async function showGraph(papers,open){
  const {d,msg,body}=dialog('库内引用关系');
  const byId=new Map(papers.map(p=>[p.id,p]));
  msg.textContent='匹配参考文献中的 DOI…';
  try{
    const links=(await call('citationLinks')).filter(l=>byId.has(l.from)&&byId.has(l.to));
    msg.textContent='找到 '+links.length+' 条关系。仅匹配已解析参考文献里的库内 DOI。点击左侧查看引用页，右侧打开被引论文。';
    const select=el('select','','width:100%;padding:7px;margin:8px 0');
    select.setAttribute('aria-label','筛选引用关系');select.add(new Option('全部文献',''));
    for(const id of new Set(links.flatMap(l=>[l.from,l.to])))select.add(new Option(byId.get(id).title,id));
    const rows=el('div');
    function render(){
      rows.replaceChildren();
      for(const l of links){
        if(select.value&&select.value!==l.from&&select.value!==l.to)continue;
        const row=el('div','','display:grid;grid-template-columns:1fr auto 1fr;gap:8px;align-items:center;margin:9px 0');
        const node=(id,page)=>{const p=byId.get(id),b=button(p.title+(page?' · 第 '+page+' 页':''),()=>{d.close();open(p,page);});b.style.whiteSpace='normal';b.style.overflowWrap='anywhere';b.title=l.doi;return b;};
        row.append(node(l.from,l.page),el('span','引用 →'),node(l.to));rows.append(row);
      }
    }
    select.onchange=render;body.append(select,rows);render();
  }catch(e){msg.textContent=e.message;}
}

function onlineCatalog(papers,refresh){
  const {d,msg,body}=dialog('按 DOI 联网补全');
  const choices=papers.filter(p=>metadata(p).DOI||metadata(p).doi);
  msg.textContent=choices.length?'仅将选中文献的 DOI 发给 Crossref，核对后再写入空白字段。':'暂无 DOI，请先补全本地信息。';
  if(!choices.length)return;
  const select=el('select','','width:100%;padding:7px;margin:6px 0');
  select.setAttribute('aria-label','选择联网文献');
  for(const p of choices)select.add(new Option(p.title+' · '+(metadata(p).DOI||metadata(p).doi),p.id));
  const result=el('div');
  select.onchange=()=>result.replaceChildren();
  const query=button('查询 Crossref',async()=>{
    const id=select.value;result.replaceChildren();query.disabled=select.disabled=true;
    try{
      const data=await call('catalogPreview',id);
      if(!d.open)return;
      const f=data.fields;
      result.append(el('p',data.title),el('p',[f.publicationTitle,f.date,f.creators?.map(a=>(a.firstName+' '+a.lastName).trim()).join(', ')].filter(Boolean).join(' · ')||'没有可补充的空白字段。'));
      if(Object.keys(f).length)result.append(button('确认补全',async()=>{
        try{await call('catalogApply',data.token);await refresh();d.close();}catch(e){msg.textContent=e.message;}
      }));
    }catch(e){result.textContent=e.message;}
    finally{query.disabled=select.disabled=false;}
  });
  body.append(select,query,result);
}

export async function classify(papers,refresh){
  const {d,msg,body}=dialog('分区建议');
  try{
    const folders=await call('collectionsList');
    if(!folders.length){msg.textContent='请先在文献库新建分区，再查看分类建议。';return;}
    const folder=el('select','','max-width:100%;padding:8px');
    folder.setAttribute('aria-label','目标分区');
    for(const f of folders){const parent=folders.find(a=>a.id===f.parent_id);folder.add(new Option((parent?parent.name+' / ':'')+f.name,f.id));}
    const extra=field('input','补充关键词','可选，补充关键词，多个词用空格隔开');
    const selected=new Set();
    const apply=primary('加入所选分区',async()=>{
      const target=folder.value;
      if(!selected.size)return;
      apply.disabled=folder.disabled=extra.disabled=true;
      try{
        const {count}=await call('addToCollection',{document_ids:[...selected],collection_id:target});
        papers=await refresh();render();msg.textContent='已加入 '+count+' 篇，保留原有分区。';
      }catch(e){msg.textContent=e.message;}
      finally{folder.disabled=extra.disabled=false;apply.disabled=!selected.size;}
    });
    const tools=el('div','',flex);
    tools.append(folder,apply);
    d.insertBefore(el('p','根据分区名称和已收录文献的标题、文件名、标签与期刊，在本机匹配。只添加勾选的文献。','font-size:13px'),msg);
    d.insertBefore(tools,msg);d.insertBefore(extra,msg);
    function update(){apply.disabled=!selected.size;apply.textContent='加入所选分区（'+selected.size+'）';}
    function render(){
      body.replaceChildren();selected.clear();update();
      const rows=suggest(papers,folders.find(f=>f.id===folder.value),extra.value);
      msg.textContent=rows.length?'找到 '+rows.length+' 篇候选':'暂无候选，可补充关键词。';
      let pos=0;
      function append(){
        more.remove();
        for(const {p,matches} of rows.slice(pos,pos+80)){
          const label=el('label','',flex+'margin:12px 0;cursor:pointer');
          const box=el('input');box.type='checkbox';box.setAttribute('aria-label',p.filename);
          box.onchange=()=>{if(box.checked)selected.add(p.id);else selected.delete(p.id);update();};
          const title=el('div',p.title,'flex:1;overflow-wrap:anywhere');
          title.append(el('small',p.filename+' · 匹配词 '+matches.slice(0,8).join('、'),'display:block;opacity:.75'));
          label.append(box,title);body.append(label);
        }
        pos+=80;if(pos<rows.length)body.append(more);
      }
      const more=button('更多候选',append);append();
    }
    folder.onchange=extra.oninput=render;render();
  }catch(e){msg.textContent=e.message;}
}

async function mergeDialog(docs){
  const {d,msg,body}=dialog('合并预览');
  msg.textContent='选择一个主条目查看归并结果。仅预览，不会修改文件、转移批注或删除记录。';
  const select=el('select','','width:100%;padding:8px');select.setAttribute('aria-label','预览主条目');
  for(const p of docs)select.add(new Option(p.filename+' · '+p.title,p.id));
  d.insertBefore(select,msg);
  const folders=await call('collectionsList').catch(()=>[]);
  function render(){
    const plan=previewMerge(docs,select.value);
    body.replaceChildren();
    body.append(el('strong','拟保留标题 · '+plan.main.title),el('p','标签并集 · '+(plan.tags.join('、')||'无')),
      el('p','分区并集 · '+(plan.folders.map(id=>folders.find(f=>f.id===id)?.name||id).join('、')||'无')),
      el('p','共 '+plan.notes+' 条笔记，保留原页关联。不同版本的页码和批注位置需逐条核对。'));
    if(plan.conflicts.length)body.append(el('p','字段冲突 · '+plan.conflicts.join('、')+'。请保留各版本并核对。','color:#bc6621;font-weight:600'));
    for(const p of docs){
      const m=metadata(p);
      body.append(el('div',[p.id===select.value?'主条目':'候选',p.filename,p.pages+' 页',(p.note_count||0)+' 条笔记',m.DOI||m.doi,m.date||m.year].filter(Boolean).join(' · '),'margin:9px 0;overflow-wrap:anywhere;line-height:1.7'));
    }
  }
  select.onchange=render;render();
}
