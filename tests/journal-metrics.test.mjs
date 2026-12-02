import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Library} from '../electron/library.mjs';
import {JournalMetrics,inspectTable,normalizeIssn,parseJif,parseDelimited} from '../electron/journal-metrics.mjs';
import {ResearchService} from '../electron/research.mjs';

async function fixture(){const root=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-jcr-')),library=await Library.open(root);return {root,library,metrics:new JournalMetrics(library)};}
function imported(f,text,year=2025,name='fixture-jcr.csv'){
  const file=path.join(f.root,name);fs.writeFileSync(file,text);const draft=f.metrics.previewFile(file);
  return f.metrics.commit({draftId:draft.id,year,columnIndex:draft.jifColumns[0].index});
}
const headers='Journal name,ISSN,eISSN,2025 JIF,JIF Quartile,5 Year JIF';
const table=headers+'\n"Fixture Journal, A",0028-0836,1476-4687,5.2,Q1,99\nFixture Journal B,0140-6736,1474-547X,4.9,Q1,99';

test('CSV imports handle BOM, metadata, quoted delimiters and embedded newlines without confusing annual JIF with other metrics',()=>{
  const parsed=inspectTable('\uFEFFExported for a test\n'+table);
  assert.equal(parsed.rows.length,2);assert.equal(parsed.rows[0][0],'Fixture Journal, A');assert.equal(parsed.jifColumns.length,1);assert.equal(parsed.jifColumns[0].year,2025);
  assert.deepEqual(parseDelimited('A\tB\n"line 1\nline 2"\t"say ""yes"""','\t'),[['A','B'],['line 1\nline 2','say "yes"']]);
  assert.equal(inspectTable('Journal Name;ISSN;Journal Impact Factor\nFixture;0028-0836;5.2').jifColumns[0].year,null);
  for(const text of ['Journal Name,ISSN,5 Year JIF\nA,0028-0836,9','Journal Name,ISSN,JCI\nA,0028-0836,9'])assert.throws(()=>inspectTable(text),/五年影响因子/);
  assert.throws(()=>parseDelimited('a,b\n"unclosed',','),/未闭合/);
  assert.deepEqual(parseDelimited('"Journal A","5.2","100"%,\n',','),[['Journal A','5.2','100%','']]);
  assert.throws(()=>parseDelimited('"Journal A"unexpected,5.2',','),/格式不正确/);
  assert.equal(normalizeIssn('1474547X'),'1474-547X');assert.equal(normalizeIssn('1234-5678'),null);assert.equal(normalizeIssn('0000-0000'),null);
});

test('JCR export metadata, percent suffix, empty final column and copyright footer preserve the annual JIF column',async()=>{
  const f=await fixture();try{
    const text='"Journal Data Filtered By: Selected JCR Year: 2025"\r\n\r\nJournal name,ISSN,eISSN,2025 JIF,% of Citable OA\r\n"Fixture A","0028-0836","1476-4687","5.2","100"%,\r\n"Fixture B","0140-6736","1474-547X","4.9","26.18"%,\r\n\r\nCopyright (c) 2026 Clarivate\r\nBy exporting the selected data; you agree to the data usage policy\r\n';
    const result=imported(f,text.replace('Copyright (c)', '"Fixture A","0028-0836","1476-4687","5.2","100"%,\r\nCopyright (c)'));assert.equal(result.imported,2);assert.equal(result.skipped,2);assert.equal(result.duplicateRows,1);
    const [matched]=f.metrics.annotate([{issn:'1476-4687'}],{minImpactFactor:5});assert.equal(matched.jif.value,5.2);assert.equal(matched.jif.eligibility,'pass');
  }finally{f.library.close();fs.rmSync(f.root,{recursive:true,force:true});}
});

test('JIF import binds the file hash and data year; matches print/electronic ISSNs, never title alone',async()=>{
  const f=await fixture();try{
    const result=imported(f,table);assert.equal(result.imported,2);assert.equal(result.status.selectedYear,2025);assert.equal(result.status.imports[0].sha256.length,64);
    const papers=f.metrics.annotate([{title:'Different article title',issn:'1476-4687'},{title:'Fixture Journal, A',issn:''},{title:'B',issn:'0140-6736'}],{minImpactFactor:5});
    assert.equal(papers[0].jif.value,5.2);assert.equal(papers[0].jif.eligibility,'pass');assert.equal(papers[0].jif.source,'用户导入的 JCR 表');assert.equal(papers[1].jif.status,'unmatched');assert.equal(papers[2].jif.eligibility,'fail');
    assert.equal(f.metrics.annotate([papers[0]],{year:2024,minImpactFactor:5})[0].jif.status,'unmatched');
    const duplicate=imported(f,table);assert.equal(duplicate.duplicate,true);assert.equal(f.metrics.status().imports.length,1);
    const draft=f.metrics.previewFile(path.join(f.root,'fixture-jcr.csv'));assert.throws(()=>f.metrics.commit({draftId:draft.id,year:2024,columnIndex:3}),/不一致/);assert.equal(f.metrics.status().imports.length,1);
    f.library.close();f.library=await Library.open(f.root);f.metrics=new JournalMetrics(f.library);assert.equal(f.metrics.annotate([{issn:'0028-0836'}])[0].jif.value,5.2);
  }finally{f.library.close();fs.rmSync(f.root,{recursive:true,force:true});}
});

test('suppressed/missing JIF stays unknown, zero is a value and censored upper bounds cannot silently pass',async()=>{
  const f=await fixture();try{
    imported(f,'Journal name,ISSN,2025 JIF\nA,0028-0836,N/A\nB,0140-6736,0\nC,0036-8075,<0.1');
    const result=f.metrics.annotate([{issn:'0028-0836'},{issn:'0140-6736'},{issn:'0036-8075'}],{minImpactFactor:5});
    assert.equal(result[0].jif.value,null);assert.equal(result[0].jif.eligibility,'pending');assert.equal(result[1].jif.value,0);assert.equal(result[1].jif.eligibility,'fail');assert.equal(result[2].jif.display,'<0.1');assert.equal(result[2].jif.eligibility,'fail');
    assert.equal(f.metrics.annotate([{issn:'0036-8075'}],{minImpactFactor:0.05})[0].jif.eligibility,'pending');
    assert.equal(parseJif('5%').value,null);assert.equal(parseJif('5.2 (2025)').value,null);
  }finally{f.library.close();fs.rmSync(f.root,{recursive:true,force:true});}
});

test('conflicting data for the same ISSN/year is not overwritten; removing an import clears the conflict',async()=>{
  const f=await fixture();try{
    imported(f,table);const second=imported(f,'Journal name,ISSN,2025 JIF\nA,0028-0836,8.2',2025,'second.csv');
    assert.equal(f.metrics.annotate([{issn:'0028-0836'}],{minImpactFactor:5})[0].jif.status,'conflict');
    const id=second.status.imports.find(i=>i.filename==='second.csv').id;f.metrics.remove(id);
    assert.equal(f.metrics.annotate([{issn:'0028-0836'}],{minImpactFactor:5})[0].jif.value,5.2);
    imported(f,'Journal name,ISSN,2024 JIF\nA,0028-0836,3.2',2024,'older.csv');
    assert.equal(f.metrics.annotate([{issn:'0028-0836'}],{minImpactFactor:5})[0].jif.eligibility,'fail');
    f.metrics.selectYear(2025);assert.equal(f.metrics.annotate([{issn:'0028-0836'}],{minImpactFactor:5})[0].jif.eligibility,'pass');
    assert.throws(()=>f.metrics.selectYear(2023),/已有导入数据/);
  }finally{f.library.close();fs.rmSync(f.root,{recursive:true,force:true});}
});

test('generic JIF columns require an explicit year, malformed rows are reported and mixed years cannot commit partially',async()=>{
  const f=await fixture();try{
    const file=path.join(f.root,'generic.csv');fs.writeFileSync(file,'Journal name,ISSN,JIF,Year\nA,0028-0836,5.2,2025\nInvalid,1234-5678,9,2025');
    let draft=f.metrics.previewFile(file);assert.throws(()=>f.metrics.commit({draftId:draft.id,year:0,columnIndex:2}),/年份/);
    const imported=f.metrics.commit({draftId:draft.id,year:2025,columnIndex:2});assert.equal(imported.imported,1);assert.equal(imported.skipped,1);
    fs.writeFileSync(file,'Journal name,ISSN,JIF,Year\nA,0028-0836,5.2,2025\nB,0140-6736,6.2,2024');draft=f.metrics.previewFile(file);
    assert.throws(()=>f.metrics.commit({draftId:draft.id,year:2025,columnIndex:2}),/分别导入/);assert.equal(f.metrics.status().imports.length,1);
  }finally{f.library.close();fs.rmSync(f.root,{recursive:true,force:true});}
});

test('research passes real imported JIF states to the model and preserves the metric snapshot across failure/resume',async()=>{
  const f=await fixture();try{
    imported(f,table);const calls=[];let fail=true;
    const client={completion:async messages=>{calls.push(messages);if(messages[0].content.includes('检索词转换器'))return JSON.stringify({query:'fixture resistance mechanisms',limit:3,minImpactFactor:5});if(fail)throw new Error('model unavailable');return 'One meets the imported JIF requirement [1]';},cancel(){}};
    const fetcher=async url=>Response.json(url.includes('crossref')?{message:{items:[{DOI:'10.1/a',title:['A'],ISSN:['1476-4687']},{DOI:'10.1/b',title:['B'],ISSN:['0140-6736']},{DOI:'10.1/c',title:['C'],ISSN:['0036-8075']}]}}:{resultList:{result:[]}});
    const service=new ResearchService({library:f.library,client,fetcher}),c=service.create();
    await assert.rejects(service.ask({conversationId:c.id,question:'检索耐药机制文献，IF≥5，3篇',requestId:'search'}),/unavailable/);
    const job=service.get(c.id).jobs[0];assert.deepEqual(job.search.metricSummary,{year:2025,pass:1,fail:1,pending:1});
    assert.ok(calls.at(-1).at(-1).content.includes('导入表 JIF 2025：5.2'));assert.ok(calls.at(-1).at(-1).content.includes('IF筛选状态：fail'));assert.ok(calls.at(-1)[0].content.includes('只把 pass 计入'));
    service.metrics.remove(service.metrics.status().imports[0].id);fail=false;
    const answer=await service.resume({jobId:job.id,requestId:'resume'});assert.deepEqual(answer.sources,job.sources);assert.deepEqual(answer.search.metricSummary,job.search.metricSummary);
  }finally{f.library.close();fs.rmSync(f.root,{recursive:true,force:true});}
});
