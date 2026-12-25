import http from 'node:http';
import {_electron} from 'playwright';
import {launchEnv} from './launch-env.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {unresolvedGlyphCount} from '../src/pdf-glyphs.mjs';
const data=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-real-journal-'));
const file=process.env.PAPERDESK_JOURNAL_PDF;
const output=process.env.PAPERDESK_SCREENSHOTS;fs.mkdirSync(output,{recursive:true});
assert.ok(file && output && process.env.PAPERDESK_TEST_EXECUTABLE);
assert.equal(fs.readFileSync(file).subarray(0,5).toString(),'%PDF-');
const name=path.basename(file,'.pdf');
let requests=0;
const service=http.createServer(async(req,res)=>{
  res.setHeader('Content-Type','application/json');
  if(req.url==='/v1/models')return res.end(JSON.stringify({data:[{id:'test-model'}]}));
  let raw='';for await(const chunk of req)raw+=chunk;
  const payload=JSON.parse(raw),source=payload.messages?.at(-1)?.content??'';
  requests++;
  res.end(JSON.stringify({choices:[{message:{content:'【模拟译文】'+source}}]}));
});
await new Promise(r=>service.listen(0,'127.0.0.1',r));
const app=await _electron.launch({executablePath:process.env.PAPERDESK_TEST_EXECUTABLE,env:{...launchEnv(data),CONGDU_CONNECTOR_PORT:'0'},timeout:45000});
try{
 const win=await app.firstWindow();win.setDefaultTimeout(20000);
 const button=t=>win.getByRole('button',{name:t,exact:true});
 const shot=t=>win.screenshot({path:path.join(output,name+'-'+t+'.png')});
 await win.locator('.library-footer').waitFor();
 await app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]});},file);
 const result=await win.evaluate(()=>window.paperdesk.importFiles());assert.ok(result.ok,result.error);
 const id=result.data[0].document.id;
 await win.reload();await win.locator('.paper-open').first().click();
 await win.locator('.pdf-sheet canvas').first().waitFor();
 if(process.env.PAPERDESK_GLYPH_REGRESSION==='1'&&name.includes('rsc')){
   await win.locator('.pdf-page-slot .textLayer').first().waitFor();
   await button('文内查找').click();await win.getByLabel('文内关键词').fill('flumequine');
   await win.waitForFunction(()=>CSS.highlights.get('paper-current')?.size>=1,{timeout:45000});
   const search=win.getByLabel('文内关键词');if(await search.isVisible())await search.press('Escape'); console.log('PASS original text-layer glyph search');
 }
 await shot('pdf');
 await button('重排').click();await win.locator('.reflow-block').first().waitFor();
 await win.getByLabel('自动翻译可见段落').uncheck();
 await win.getByLabel('重点高亮').uncheck();
 // The rendered article text and parser output can be inspected locally to find actual layout differences.
 let blocks=[];for(let i=0;i<120 && !blocks.length;i++){blocks=(await win.evaluate(async id=>await window.paperdesk.blocks(id),id)).data; if(!blocks.length)await new Promise(r=>setTimeout(r,500));} assert.ok(blocks.length,'No persisted parsed blocks');
 fs.writeFileSync(path.join(output,name+'-blocks.json'),JSON.stringify(blocks,null,2));
 console.log(JSON.stringify({pages:Math.max(...blocks.map(b=>b.page)),blocks:blocks.length,subscripts:await win.locator('.academic-native,sub.academic-script').count(),superscripts:await win.locator('sup.academic-script').count(),species:await win.locator('i.academic-species').count(),citation:await win.locator('sup.academic-citation').count()}));
 const joined=blocks.map(b=>b.text).join(' '),frontiers=name.includes('frontiers'),rsc=name.includes('rsc');
 if(process.env.PAPERDESK_OPENING_REGRESSION==='1'){
   const first=blocks.filter(b=>b.page===1),noteAt=first.findIndex(b=>b.kind==='publication-note');
   assert.ok(noteAt>0);assert.ok(first.slice(noteAt).every(b=>b.kind==='publication-note'));
   const body=first.slice(0,noteAt).map(b=>b.text).join(' '),notes=first.slice(noteAt).map(b=>b.text).join(' ');
   assert.doesNotMatch(body,/Cite this:|Received \d|Accepted \d|Reviewed by:|E-mail:/i);
   if(rsc){assert.match(body,/Kinetics and mechanisms/);assert.match(body,/vulnerable to attack/);assert.match(notes,/RSC Advances/);assert.match(notes,/Cite this/);assert.match(notes,/School of Marine Sciences/);assert.match(notes,/E-mail:/);assert.match(notes,/10\.1039\/d2ra00199c/i);}
   if(frontiers){assert.match(body,/Superoxide Generation and Its Involvement/);assert.match(notes,/Edited by:/);assert.match(notes,/Reviewed by:/);assert.match(notes,/Correspondence:/);assert.match(notes,/Dhiman Sarkar/);}
   const fold=win.locator('details[data-publication-notes]').first(),summary=fold.locator('summary');await summary.waitFor();
   assert.equal(await fold.evaluate(el=>el.open),false,'publication note starts collapsed');
   const note=fold.locator('article.publication-note').first();assert.equal(await note.isVisible(),false);
   await summary.scrollIntoViewIfNeeded();await shot('opening-note-collapsed');await summary.click();await note.waitFor({state:'visible'});
   assert.ok(await note.evaluate(el=>parseFloat(getComputedStyle(el).paddingBottom)<=8),'publication notes use compact spacing');await shot('opening-note-group');
   await summary.click();assert.equal(await fold.evaluate(el=>el.open),false);
   console.log(JSON.stringify({publicationNotes:first.length-noteAt,bodyBlocks:noteAt,notesAfterBody:true}));
 }
 if(process.env.PAPERDESK_GLYPH_REGRESSION==='1'){
   assert.equal(unresolvedGlyphCount(joined),0);assert.equal(await win.locator('.glyph-warning').count(),0);
   if(rsc){for(const exact of ['flumequine','SO₄˙⁻','Cl⁻','HCO₃⁻','μg','ΔE'])assert.ok(joined.includes(exact),'missing '+exact);assert.ok(joined.includes('×'));assert.ok(joined.includes('→'));assert.ok(joined.includes('1.6'));assert.doesNotMatch(joined,/¼|þ/);}
 }
 if(process.env.PAPERDESK_NEW_REGRESSION==='1'){
   if(frontiers){assert.match(joined,/Oberley-Deegan/);assert.match(joined,/well-known/);assert.match(joined,/ROS-mediated/);assert.match(joined,/2-hydroxyethidium/);assert.doesNotMatch(joined,/OberleyDeegan|wellknown/);}
   if(rsc){assert.match(joined,/treatment/);assert.doesNotMatch(joined,/treat-ment/);await button('参考文献 55').waitFor();assert.equal(await win.locator('sup.academic-citation').count(),0,'equation/list labels must not be citation links');const citation=win.locator('.academic-native-citation[data-citation="3"]').first();await citation.scrollIntoViewIfNeeded();assert.equal(await citation.textContent(),'³');await citation.hover();await win.locator('.desk-tip').filter({hasText:'G. Y. Ding'}).waitFor();await shot('citation-preview');await win.mouse.move(12,12);
     if(process.env.PAPERDESK_OPENING_REGRESSION==='1'){
       const group=win.locator('.academic-native-citation[data-citation="1,2"]').first();await group.scrollIntoViewIfNeeded();assert.equal(await group.textContent(),'¹,²');assert.equal(await group.locator('sup.native-cite-separator').textContent(),',');await group.hover();const preview=win.locator('.desk-tip');await preview.filter({hasText:'[1]'}).filter({hasText:'[2]'}).waitFor();await shot('combined-citation');
       const range=win.locator('.academic-native-citation[data-citation="17,18,19"]').first();await range.scrollIntoViewIfNeeded();assert.equal(await range.textContent(),'¹⁷–¹⁹');await range.hover();await preview.filter({hasText:'[17]'}).filter({hasText:'[18]'}).filter({hasText:'[19]'}).waitFor();await shot('range-citation');await win.mouse.move(12,12);
     }
   }
 }
 await win.getByRole('button',{name:'模型设置',exact:true}).click();
 await win.getByLabel('服务地址',{exact:true}).fill('http://127.0.0.1:'+service.address().port+'/v1');
 await button('保存并测试连接').click();await win.getByText('连接成功，发现 1 个模型。',{exact:true}).waitFor();
 await win.getByLabel('模型名称',{exact:true}).fill('test-model');await button('保存设置').click();
 const reflow=win.locator('.reflow-block');
 let i=0,found=-1;
 for(const block of await reflow.all()){if(await block.locator(':scope > p').count() && (frontiers?/Oberley-?Deegan/:/[₀-₉]|H2O|SO4|M\. smegmatis|O₂/).test(await block.locator(':scope > p').textContent())){found=i;break}i++;}
 assert.ok(found>=0,'Expected a real scientific paragraph');
 const block=reflow.nth(found),original=block.locator(':scope > p');
 const raw=await original.textContent();assert.ok(raw.length>12);
 await block.hover();await block.getByRole('button',{name:'翻译',exact:true}).click();
 await block.locator('.inline-translation').waitFor({timeout:45000});assert.ok(requests>0);
 await win.getByLabel('双语显示').selectOption('逐句对照');
 await block.scrollIntoViewIfNeeded();await shot('reflow');
 await win.getByLabel('双语显示').selectOption('双语');
 await win.evaluate(()=>Object.defineProperty(navigator.clipboard,'writeText',{value:async s=>{window.testCopy=s}}));
 await original.evaluate(el=>{const selection=getSelection(),range=new Range();range.selectNodeContents(el);selection.removeAllRanges();selection.addRange(range);el.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));});
 await win.locator('.selection-bar').getByRole('button',{name:'复制',exact:true}).click();assert.equal(await win.evaluate(()=>window.testCopy),raw);
 const term=frontiers&&raw.includes('Oberley-Deegan')?'Oberley-Deegan':rsc&&process.env.PAPERDESK_GLYPH_REGRESSION==='1'?'flumequine':raw.match(/\b[A-Za-z]{5,}\b/)?.[0];assert.ok(term);
 await button('文内查找').click();await win.getByLabel('文内关键词').fill(term);await win.waitForFunction(()=>CSS.highlights.get('paper-current')?.size>=1,{timeout:30000});
 console.log(JSON.stringify({pass:true,rawCopy:true,find:true,mockCalls:requests,term}));
 if(process.env.PAPERDESK_OPENING_REGRESSION==='1'){
   const fold=win.locator('details[data-publication-notes]').first(),summary=fold.locator('summary'),field=win.getByLabel('文内关键词');
   assert.equal(await fold.evaluate(el=>el.open),false,'body search must not open notes');
   const noteTerm=frontiers?'Reviewed by':'School of Marine Sciences';
   await field.fill(noteTerm);
   await win.waitForFunction(()=>{const h=CSS.highlights.get('paper-current'),range=h&&[...h][0];if(!range)return false;const note=range.startContainer.parentElement?.closest('details[data-publication-notes]'),rect=range.getBoundingClientRect(),scroller=document.querySelector('.reflow-scroll')?.getBoundingClientRect();return !!note?.open&&rect.height>0&&scroller&&rect.bottom>scroller.top&&rect.top<scroller.bottom;},null,{timeout:30000});
   assert.ok(await field.evaluate(el=>document.activeElement===el),'search retains input focus');await shot('note-search-highlight');
   await summary.click();await win.waitForTimeout(250);assert.equal(await fold.evaluate(el=>el.open),false,'manual collapse is respected during search');
   await field.focus();await field.press('Enter');await win.waitForFunction(()=>document.querySelector('details[data-publication-notes]')?.open===true);
   const note=fold.locator('article.publication-note').filter({hasText:noteTerm}).first(),originalNote=note.locator(':scope > p').first();
   await field.press('Escape');await originalNote.waitFor();
   const source=await originalNote.textContent(),noteId=await note.getAttribute('data-block-id'),sourceBlock=blocks.find(b=>b.id===noteId);assert.ok(sourceBlock);
   await originalNote.evaluate(el=>{const selection=getSelection(),range=new Range();range.selectNodeContents(el);selection.removeAllRanges();selection.addRange(range);el.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));});
   await win.locator('.selection-bar').getByRole('button',{name:'复制',exact:true}).click();assert.equal(await win.evaluate(()=>window.testCopy),source);
   await note.hover();await note.getByRole('button',{name:'翻译',exact:true}).click();await note.locator('.inline-translation').waitFor({timeout:45000});
   await win.getByLabel('双语显示').selectOption('逐句对照');assert.equal(await fold.evaluate(el=>el.open),true);assert.ok(await note.locator('.inline-translation').count());
   await summary.click();await win.getByLabel('双语显示').selectOption('双语');assert.equal(await fold.evaluate(el=>el.open),false,'mode change does not open collapsed notes');
   await summary.click();await note.scrollIntoViewIfNeeded();await note.hover();await note.getByRole('button',{name:'查看原文',exact:true}).click();
   const region=win.locator('.pdf-page-slot[data-page-number="1"] .block-region.selected').first();await region.waitFor();
   const location=await region.evaluate(el=>({x:Number.parseFloat(el.style.left)/100,y:Number.parseFloat(el.style.top)/100}));
   assert.ok(Math.abs(location.x-sourceBlock.bbox[0])<.001&&Math.abs(location.y-sourceBlock.bbox[1])<.001,'original note region must match source bbox');
   await win.waitForFunction(()=>{const r=document.querySelector('.pdf-page-slot[data-page-number="1"] .block-region.selected')?.getBoundingClientRect(),s=document.querySelector('.pdf-scroll')?.getBoundingClientRect();return r&&s&&r.bottom>s.top&&r.top<s.bottom;});
   await shot('note-original-position');await button('重排').click();await fold.locator('summary').waitFor();assert.equal(await fold.evaluate(el=>el.open),false,'normal mode switch should not re-open the note');
   console.log(JSON.stringify({foldDefault:true,manualToggle:true,bodySearchNoOpen:true,noteSearchOpen:true,focusPreserved:true,manualCollapseSearch:true,repeatedSearchReopens:true,noteCopy:true,noteBilingual:true,sourceCoordinates:true,mockCalls:requests}));
   if(process.env.PAPERDESK_LANGUAGE_SEARCH==='1'){
     const language=win.getByLabel('双语显示');
     const pref=value=>win.evaluate(v=>document.querySelector('.reading-area')?.dataset.language===v&&localStorage.getItem('congdu.languageView')===v,value);
     const countVisible=()=>win.locator('.reading-area .inline-translation:visible').count();
     const current=async (match,noteExpected)=>win.waitForFunction(({match,noteExpected})=>{
       const h=CSS.highlights.get('paper-current'),range=h&&[...h][0];
       if(!range)return false;
       const parent=range.startContainer.parentElement,rect=range.getBoundingClientRect(),scroller=document.querySelector('.reflow-scroll')?.getBoundingClientRect();
       return parent?.closest(match)&&!!parent.closest('details[data-publication-notes]')===noteExpected&&rect.height>0&&scroller&&rect.bottom>scroller.top&&rect.top<scroller.bottom&&
         document.querySelector('[role=search] [role=status]')?.textContent?.includes('等待文字层')===false;
     },{match,noteExpected},{timeout:30000});
     const noReveal=()=>win.waitForFunction(()=>!document.querySelector('[data-paper-find-match]')&&!CSS.highlights.has('paper-current'));
     assert.equal(await fold.evaluate(el=>el.open),false);
     await language.selectOption('原文');
     assert.equal(await countVisible(),0);
     await button('文内查找').click();
     assert.ok(await pref('原文'),'opening search must not switch entire document to bilingual');
     assert.equal(await countVisible(),0,'opening search must not expose unrelated translations');
     const auto=win.getByLabel('自动翻译可见段落');await auto.check();const beforeCalls=requests;
     await field.fill('模拟译文');await current('.inline-translation',false);
     assert.equal(await countVisible(),1,'reveal only the selected hidden translation');
     assert.equal(await fold.evaluate(el=>el.open),false);
     assert.ok(await field.evaluate(el=>document.activeElement===el));
     assert.ok(await pref('原文'));
     await shot('search-source-only-first');
     const bodyHits=(await win.locator('.reading-area .inline-translation:visible').first().textContent()).match(/模拟译文/g).length;
     for(let n=0;n<bodyHits;n++)await field.press('Enter');
     await current('.inline-translation',true);
     assert.equal(await countVisible(),1,'hide previous translation after next');
     assert.equal(await fold.evaluate(el=>el.open),true);
     await shot('search-source-only-note');
     await button('上一处').click();await current('.inline-translation',false);
     assert.equal(await countVisible(),1);
     await field.fill('没有该测试词汇notpresentxyz');await win.getByRole('status').filter({hasText:'未找到'}).waitFor();await noReveal();assert.equal(await countVisible(),0);
     await field.fill('');await noReveal();assert.equal(await countVisible(),0);
     await win.waitForTimeout(700);const callsDuringAutoSearch=requests-beforeCalls;assert.equal(callsDuringAutoSearch,0,'search must not enqueue automatic translation');
     assert.ok(await auto.isChecked(),'auto translation preference retained');assert.equal(await win.evaluate(()=>localStorage.getItem('congdu.autoTranslate')),'on');
     await auto.uncheck();
     await field.press('Escape');await noReveal();assert.ok(await pref('原文'));
     await language.selectOption('纯译文');assert.ok(await pref('纯译文'));
     const sourceOfNote=fold.locator('article.publication-note').filter({hasText:noteTerm}).first().locator(':scope > p').first();
     assert.equal(await sourceOfNote.isVisible(),false);
     await summary.click();assert.equal(await fold.evaluate(el=>el.open),false);
     await button('文内查找').click();await field.fill(noteTerm);
     await current('.publication-note>p:not(.inline-translation)',true);
     assert.ok(await pref('纯译文'));assert.equal(await sourceOfNote.isVisible(),true);
     assert.equal(await win.locator('.reflow-block:has(>.inline-translation)>p:not(.inline-translation):visible').count(),1);
     await shot('search-translation-only-original');
     await button('下一处').click();await current('.publication-note>.inline-translation',true);
     assert.equal(await sourceOfNote.isVisible(),false,'return hidden source to pure translation after next');
     await button('上一处').click();await current('.publication-note>p:not(.inline-translation)',true);
     // Copy the temporarily displayed source while search remains active.
     await sourceOfNote.evaluate(el=>{const selection=getSelection(),range=new Range();range.selectNodeContents(el);selection.removeAllRanges();selection.addRange(range);el.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));});
     await win.locator('.selection-bar').getByRole('button',{name:'复制',exact:true}).click();assert.equal(await win.evaluate(()=>window.testCopy),source);
     // A deliberate original jump takes precedence over any stale search hit.
     const jumpNote=fold.locator('article.publication-note').filter({hasText:noteTerm}).first();
     await jumpNote.hover();await jumpNote.getByRole('button',{name:'查看原文',exact:true}).click();
     await field.waitFor({state:'detached'});await noReveal();
     const targetRegion=win.locator('.pdf-page-slot[data-page-number="1"] .block-region.selected').first();await targetRegion.waitFor();
     const coord=await targetRegion.evaluate(el=>[Number.parseFloat(el.style.left)/100,Number.parseFloat(el.style.top)/100]);
     assert.ok(Math.abs(coord[0]-sourceBlock.bbox[0])<.001&&Math.abs(coord[1]-sourceBlock.bbox[1])<.001);
     await button('重排').click();await fold.locator('summary').waitFor();assert.ok(await pref('纯译文'));await noReveal();
     assert.equal(await fold.evaluate(el=>el.open),false);
     // Switching the reader's language keeps the active match and preference.
     await button('文内查找').click();await field.fill(noteTerm);
     await current('.publication-note>p:not(.inline-translation)',true);await language.selectOption('原文');
     await current('.publication-note>p:not(.inline-translation)',true);assert.ok(await pref('原文'));assert.equal(await countVisible(),0);
     await field.fill('模拟译文');await current('.inline-translation',false);
     // PDF has no mock text; search must clear its stale reflow reveal, then
     // re-index the same query when the user returns to reflow.
     await button('原版').click();await win.getByRole('search').getByRole('status').filter({hasText:'未找到'}).waitFor({timeout:30000});
     await noReveal();assert.equal(await field.inputValue(),'模拟译文');
     await button('重排').click();await current('.inline-translation',false);assert.ok(await pref('原文'));assert.equal(await countVisible(),1);
     // The saved per-paragraph fold stays folded when finding closes.
     await field.press('Escape');await noReveal();await language.selectOption('双语');
     const foldedBlock=win.locator('.reflow-block:has(>.inline-translation):not(.publication-note)').first();
     await foldedBlock.hover();await foldedBlock.getByRole('button',{name:'收起译文'}).click();assert.equal(await foldedBlock.locator('.inline-translation').isVisible(),false);
     await button('文内查找').click();await field.fill('模拟译文');await current('.inline-translation',false);
     assert.equal(await foldedBlock.locator('.inline-translation').isVisible(),true);
     await field.press('Escape');await noReveal();assert.equal(await foldedBlock.locator('.inline-translation').isVisible(),false);
     if(rsc&&process.env.PAPERDESK_CAPTION_SEARCH==='1'){
       const captionBlock=blocks.filter(b=>b.kind==='figure'&&b.caption).sort((a,b)=>b.caption.length-a.caption.length)[0];assert.ok(captionBlock?.caption.length>150);
       const figure=win.locator('.reflow-figure[data-block-id="'+captionBlock.id+'"]'),originalCaption=figure.locator('.figure-caption-text:not(.translation)'),translatedCaption=figure.locator('.figure-caption-text.translation');
       const captionText=await originalCaption.textContent(),beforeCaption=requests;await figure.scrollIntoViewIfNeeded();await figure.getByRole('button',{name:'翻译图注',exact:true}).click();await translatedCaption.waitFor();
       await language.selectOption('原文');assert.equal(await translatedCaption.isVisible(),false);
       await button('文内查找').click();await field.fill('模拟译文】'+captionText.slice(0,100));await current('.figure-caption-text.translation',false);
       assert.equal(await translatedCaption.isVisible(),true);assert.equal(await translatedCaption.evaluate(el=>getComputedStyle(el).overflow),'visible');assert.equal(await win.locator('.reading-area .inline-translation:visible').count(),1);await shot('caption-hidden-translation-search');
       await field.press('Escape');await noReveal();assert.equal(await translatedCaption.isVisible(),false);
       await language.selectOption('纯译文');assert.equal(await originalCaption.isVisible(),false);
       await button('文内查找').click();await field.fill(captionText);await current('.figure-caption-text:not(.translation)',false);
       assert.equal(await originalCaption.isVisible(),true);assert.equal(await originalCaption.evaluate(el=>getComputedStyle(el).overflow),'visible');await shot('caption-hidden-source-search');
       await field.press('Escape');await noReveal();assert.equal(await originalCaption.isVisible(),false);await language.selectOption('双语');
       console.log(JSON.stringify({longCaptionSearch:true,captionLength:captionText.length,localMockCalls:requests-beforeCaption}));
     }
     // A redundant import of the other public PDF is confined to this temporary
     // library; switching document tabs must unmount all search state.
     if(rsc){
       const other=path.join(path.dirname(file),'frontiers-2017-00105.pdf');
       await app.evaluate(({dialog},other)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[other]});},other);
       const imported=await win.evaluate(()=>window.paperdesk.importFiles());assert.ok(imported.ok,imported.error);
       await button('返回文献库').click();await win.locator('.library-footer').waitFor();
       await win.locator('.paper-open').filter({hasText:imported.data[0].document.title}).click();await button('重排').waitFor();
       await button('重排').click();await win.locator('.reflow-block').first().waitFor({timeout:45000});
       await button('文内查找').click();await field.fill('Superoxide');await current('.reflow-block>p',false);
       const otherTab=win.locator('.desk-tabs span:not(.chosen)>button[title]');assert.equal(await otherTab.count(),1);await otherTab.click();
       await field.waitFor({state:'detached'});await noReveal();assert.equal(await win.getByLabel('双语显示').inputValue(),'双语');
     }
     console.log(JSON.stringify({languageSwitch:true,readerModeSwitch:true,foldRestore:true,documentSwitch:rsc,searchSourceOnly:true,searchTranslationOnly:true,oneRevealAtATime:true,searchAcrossNotes:true,previousNext:true,clearAndEscape:true,sourceCopy:true,jumpOriginal:true,focusRetained:true,autoPreferenceRetained:true,searchAutoMockCalls:callsDuringAutoSearch}));
   }

 }
}finally{await app.close();service.close();}
