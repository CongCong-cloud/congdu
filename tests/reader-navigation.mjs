import {_electron} from 'playwright';import {launchEnv} from './launch-env.mjs';
import {splitLongBlocks} from '../electron/reading-segments.mjs';
import {parsedOutline} from '../src/outline-model.mjs';
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import assert from 'node:assert/strict';
const data=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-reader-nav-')),out=process.env.PAPERDESK_SCREENSHOTS;
const exe=process.env.PAPERDESK_TEST_EXECUTABLE,files=['rsc-2022-d2ra00199c','frontiers-2017-00105'].map(n=>path.join(process.env.PAPERDESK_REAL_SAMPLES,n+'.pdf'));assert.ok(exe&&out);fs.mkdirSync(out,{recursive:true});
const wait=async(f,msg,ms=40000)=>{for(let t=0;t<ms;t+=100){if(await f())return;await new Promise(r=>setTimeout(r,100));}throw Error(msg)};
let app,w,verified=0,lastId,lastBlock,lastMode;
async function launch(){app=await _electron.launch({executablePath:exe,env:{...launchEnv(data),CONGDU_DATA_DIR:data,CONGDU_CONNECTOR_PORT:'0'},timeout:45000});w=await app.firstWindow();w.setDefaultTimeout(20000);await w.locator('.library-footer').waitFor();}
const btn=n=>w.getByRole('button',{name:n,exact:true});
const outline=()=>w.getByRole('complementary',{name:'章节目录',exact:true});
const readPos=id=>w.evaluate(id=>JSON.parse(localStorage.getItem('congdu.position.'+id)||'null'),id);
const reflowTop=()=>w.evaluate(()=>{const s=document.querySelector('.reflow-scroll');if(!s)return null;const top=s.getBoundingClientRect().top+28;return [...s.querySelectorAll('[data-block-id]')].find(e=>e.getBoundingClientRect().height>0&&e.getBoundingClientRect().bottom>top)?.dataset.blockId;});
const shot=async name=>{await w.waitForTimeout(250);const b64=await app.evaluate(async({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].capturePage()).toPNG().toString('base64'));fs.writeFileSync(path.join(out,name+'.png'),Buffer.from(b64,'base64'));};
const size=async(width,height,z=1)=>{await app.evaluate(({BrowserWindow},{width,height,z})=>{const win=BrowserWindow.getAllWindows()[0];win.unmaximize();win.setContentSize(width,height);win.webContents.setZoomFactor(z);},{width,height,z});await w.waitForTimeout(700);return w.evaluate(()=>[innerWidth,innerHeight,devicePixelRatio]);};
async function anchorTop(id,expected){
 await wait(async()=>{const pos=await readPos(id);return pos?.mode==='reflow'&&pos.blockId===expected&&await reflowTop()===expected},'Expected reflow anchor '+expected+'; actual '+await reflowTop(),9000);verified++;
}
async function enterPdf(id,expected){
 await btn('原版').click();await w.locator('.pdf-scroll').waitFor();
 await wait(async()=>{const pos=await readPos(id);return pos?.mode==='pdf'&&pos.sourceId===expected.id&&pos.sourcePage===expected.page&&Number.isFinite(pos.x)},'Expected original anchor '+expected.id,10000);
 const pos=await readPos(id);assert.ok(pos.x>=expected.bbox[0]-.01&&pos.x<=expected.bbox[0]+expected.bbox[2]+.01);
 const ok=await w.evaluate(({page,x,y})=>{const s=document.querySelector('.pdf-scroll').getBoundingClientRect(),b=document.querySelector('.pdf-sheet[data-page-number="'+page+'"]')?.getBoundingClientRect();if(!b)return false;const px=b.left+x*b.width,py=b.top+y*b.height;return px>=s.left-2&&px<=s.right+2&&py>=s.top-2&&py<=s.bottom+2},{page:pos.sourcePage,x:pos.x,y:pos.y});assert.ok(ok,'PDF anchor in visible viewport');verified++;
}
async function clickPdf(b){
 if(await w.locator('.reflow-scroll').isVisible()){await btn('原版').click();await w.locator('.pdf-scroll').waitFor();}
 await w.getByLabel('当前页码').fill(String(b.page));await w.getByLabel('当前页码').press('Enter');
 const target=w.locator('.pdf-sheet[data-page-number="'+b.page+'"] [data-source-block-id='+JSON.stringify(b.id)+']');await target.waitFor({state:'attached'});
 await target.evaluate(el=>{const s=el.closest('.pdf-scroll'),r=el.getBoundingClientRect(),v=s.getBoundingClientRect();s.scrollTop+=r.top-v.top-32;if(r.left<v.left||r.right>v.right)s.scrollLeft+=r.left+r.width/2-v.left-v.width/2;});
 await w.waitForTimeout(850);const bb=await target.boundingBox();const p={x:bb.x+bb.width*.55,y:bb.y+Math.min(15,bb.height/2)};
 await w.mouse.click(p.x,p.y);await w.waitForTimeout(300);
}
const candidates=(raw,display,side)=>raw.filter(b=>b.kind==='text'&&b.page>=2&&b.page<=5&&(side==='right'?b.bbox[0]>.49:b.bbox[0]<.35)&&b.bbox[1]>.10&&b.bbox[1]<.75&&b.bbox[2]>.2&&b.bbox[3]>.025&&b.bbox[3]<.20&&b.text.length>100&&display.some(d=>d.id===b.id&&d.text===b.text)&&raw.some(l=>l.page===b.page&&l.kind==='text'&&(side==='right'?l.bbox[0]<.35:l.bbox[0]>.49)&&l.bbox[2]>.2&&l.bbox[1]<=b.bbox[1]+.012&&l.bbox[1]+l.bbox[3]>=b.bbox[1]-.012));
try{
 await launch();await size(1440,880);await app.evaluate(({dialog},files)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:files});},files);
 const imported=await w.evaluate(()=>window.paperdesk.importFiles());assert.equal(imported.data.length,2);await w.reload();
 const stats=[];
 for(const {document:p} of imported.data){
  const startVerified=verified;
  if(await btn('返回文献库').isVisible())await btn('返回文献库').click();
  await w.locator('.paper-open').filter({hasText:await w.evaluate(async id=>(await window.paperdesk.list()).data.find(r=>r.id===id).title,p.id)}).click();await btn('重排').click();await w.locator('.reflow-block').first().waitFor();
  await w.getByLabel('自动翻译可见段落').uncheck();await w.getByLabel('重点高亮').uncheck();
  await wait(async()=>{const r=await w.evaluate(id=>window.paperdesk.blocks(id),p.id);return r.ok&&r.data.length===(p.filename.includes('rsc')?175:142)},'parse');
  const raw=(await w.evaluate(id=>window.paperdesk.blocks(id),p.id)).data,display=splitLongBlocks(raw);
  if(!(await outline().count()))await btn('目录').click();await outline().waitFor();
  await wait(async()=>await outline().getByRole('button',{name:'显示解析标题',exact:true}).count()>0,'native outline loaded');
  const nativeCount=await outline().locator('.outline-jump').count();assert.ok(nativeCount>=1);
  const nativeTarget=outline().locator('.outline-jump').first();const nativePage=await nativeTarget.getAttribute('data-outline-page');await nativeTarget.click();await wait(async()=>await w.getByLabel('当前页码').inputValue()===nativePage,'native destination page');assert.ok(await outline().isVisible());verified++;
  await outline().getByRole('button',{name:'显示解析标题',exact:true}).click();await w.waitForTimeout(400);
  const parsed=await outline().locator('.outline-jump').count();const catalog=parsedOutline(display);assert.ok(parsed>=7);
  const chapters=catalog.filter(b=>b.page>=2&&b.page<=5&&b.level>0).slice(0,3);assert.equal(chapters.length,3);
  for(const ch of chapters){
    const j=outline().locator('[data-outline-block='+JSON.stringify(ch.blockId)+']');
    await j.click();
    await anchorTop(p.id,ch.blockId);
    await wait(()=>j.getAttribute('aria-current').then(v=>v==='location'),'chapter highlight');
    assert.equal(await w.evaluate(()=>document.activeElement?.closest('.outline-dock')!==null),true,'directory did not steal focus after explicit click');
  }
  await shot(path.basename(p.filename,'.pdf')+'-outline');
  // Filter and keyboard access, then clear. A subsection can be collapsed and reopened.
  const search=outline().getByLabel('筛选章节');const query=chapters[1].title.slice(0,12);await search.fill(query);assert.ok(await outline().locator('.outline-jump').count()>=1);await search.fill('');
  const expanded=outline().locator('.outline-expand').first();if(await expanded.count()){assert.equal(await expanded.getAttribute('aria-expanded'),'true');await expanded.click();assert.equal(await expanded.getAttribute('aria-expanded'),'false');await expanded.click();}
  await btn('目录').click();await outline().waitFor({state:'detached'});
  const left=candidates(raw,display,'left').slice(0,2),right=candidates(raw,display,'right').slice(0,2);assert.equal(left.length,2);assert.equal(right.length,2);
  for(const b of [right[0],left[0],right[1],left[1]]){
    await clickPdf(b);
    await wait(async()=>{const pos=await readPos(p.id);return pos?.mode==='pdf'&&pos.sourceId===b.id},'explicit original click identity '+b.id,6000);
    await btn('重排').click();await w.locator('.reflow-scroll').waitFor();await anchorTop(p.id,b.id);
    await enterPdf(p.id,b);
    if(b.id===right[0].id){for(let i=0;i<5;i++)await btn('放大').click();await wait(async()=>{const pos=await readPos(p.id);return pos?.zoom===1.5&&pos.sourceId===b.id},'zoom preserves explicit right-column anchor',10000);await btn('缩小').click();await wait(async()=>{const pos=await readPos(p.id);return pos?.zoom===1.4&&pos.sourceId===b.id},'zoom-out preserves anchor',10000);for(let i=0;i<4;i++)await btn('缩小').click();await wait(async()=>{const pos=await readPos(p.id);return pos?.zoom===1&&pos.sourceId===b.id},'zoom reset preserves anchor',10000);verified+=3;}
    await btn('重排').click();await w.locator('.reflow-scroll').waitFor();await anchorTop(p.id,b.id);
    console.log(JSON.stringify({roundTrip:true,paper:p.filename,block:b.id,page:b.page,x:b.bbox[0]}));
  }
  // Navigate using two exact section links and browser-like back/forward.
  await btn('目录').click();await outline().waitFor();await wait(async()=>await outline().getByRole('button',{name:'显示解析标题',exact:true}).count()>0,'native');
  await outline().getByRole('button',{name:'显示解析标题',exact:true}).click();
  const [a,b]=chapters;
  await outline().locator('[data-outline-block='+JSON.stringify(a.blockId)+']').click();await anchorTop(p.id,a.blockId);
  await outline().locator('[data-outline-block='+JSON.stringify(b.blockId)+']').click();await anchorTop(p.id,b.blockId);
  await btn('返回阅读位置').click();await anchorTop(p.id,a.blockId);
  await btn('前进阅读位置').click();await anchorTop(p.id,b.blockId);
  // Both panes remain present, and the narrow viewport overlays without stacking one atop the other.
  const reference=w.locator('.figure-jumps [data-link-status=exact]').first();await reference.scrollIntoViewIfNeeded();await reference.click();const fig=w.getByRole('complementary',{name:'图表联动'});await fig.waitFor();await outline().waitFor();
  await size(1920,900);const both=await w.evaluate(()=>{const o=document.querySelector('.outline-dock').getBoundingClientRect(),f=document.querySelector('.figure-dock').getBoundingClientRect(),m=document.querySelector('.reading-area').getBoundingClientRect();return {o:o.right,f:f.left,m:[m.left,m.right],w:innerWidth}});assert.ok(both.o<=both.m[0]+2&&both.f>=both.m[1]-2);await shot(path.basename(p.filename,'.pdf')+'-both-wide');
  if(p.filename.includes('frontiers')){
    await btn('更多阅读工具').click();await w.locator('.more-sheet').getByRole('button',{name:'深色模式',exact:true}).click();if(await w.locator('.more-sheet').isVisible())await btn('更多阅读工具').click();await shot('both-dark');
    await size(1280,840,1.25);const overlay=await w.evaluate(()=>{const o=document.querySelector('.outline-dock'),f=document.querySelector('.figure-dock'),a=o.getBoundingClientRect(),b=f.getBoundingClientRect();return {op:getComputedStyle(o).position,fp:getComputedStyle(f).position,gap:b.left-a.right,w:innerWidth}});assert.equal(overlay.op,'absolute');assert.equal(overlay.fp,'absolute');assert.ok(overlay.gap>=-1);await shot('both-125');
    await w.emulateMedia({reducedMotion:'reduce'});assert.equal(await outline().locator('button').first().evaluate(e=>getComputedStyle(e).transitionDuration),'0s');await w.emulateMedia({reducedMotion:'no-preference'});
    await size(1440,880);await btn('更多阅读工具').click();await w.locator('.more-sheet').getByRole('button',{name:'深色模式',exact:true}).click();if(await w.locator('.more-sheet').isVisible())await btn('更多阅读工具').click();
  }else await size(1440,880);
  await fig.getByRole('button',{name:'关闭图表联动',exact:true}).click();await fig.waitFor({state:'detached'});
  await outline().locator('[data-outline-block='+JSON.stringify(b.blockId)+']').click();await anchorTop(p.id,b.blockId);
  await btn('返回文献库').click();await w.locator('.library-footer').waitFor();
  await w.locator('.paper-open').filter({hasText:await w.evaluate(async id=>(await window.paperdesk.list()).data.find(r=>r.id===id).title,p.id)}).click();await w.locator('.reflow-scroll').waitFor();await anchorTop(p.id,b.blockId);await outline().waitFor();
  lastId=p.id;lastBlock=b.blockId;lastMode='reflow';
  stats.push({paper:p.filename,nativeCount,parsed,roundTrips:4,verified:verified-startVerified});console.log(JSON.stringify(stats.at(-1)));
 }
 await app.close();app=null;await launch();await btn('继续阅读').click();await w.locator('.reflow-scroll').waitFor();await anchorTop(lastId,lastBlock);await outline().waitFor();await shot('resume-outline');
 console.log(JSON.stringify({actual:true,stats,verified,fullRestart:true,sideBySide:true,native:true,parsed:true,mode: lastMode,keyboardFocus:true,resize125:true}));
 assert.ok(verified>=30);
}finally{if(app)await app.close();}
