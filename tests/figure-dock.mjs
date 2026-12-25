import {_electron} from 'playwright';
import {launchEnv} from './launch-env.mjs';
import {figureInventory,figureStudyLinks,isFigureLegend} from '../src/figure-study.mjs';
import {splitLongBlocks} from '../electron/reading-segments.mjs';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import http from 'node:http';import assert from 'node:assert/strict';
const data=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-figure-dock-')),out=process.env.PAPERDESK_SCREENSHOTS;
const samples=process.env.PAPERDESK_REAL_SAMPLES;
assert.ok(out&&samples&&process.env.PAPERDESK_TEST_EXECUTABLE);
fs.mkdirSync(out,{recursive:true});
let requests=0;
const service=http.createServer(async(req,res)=>{
 res.setHeader('Content-Type','application/json');
 if(req.url==='/v1/models')return res.end(JSON.stringify({data:[{id:'test-model'}]}));
 let body='';for await(const chunk of req)body+=chunk;requests++;
 const p=JSON.parse(body),source=p.messages?.at(-1)?.content??'';
 res.end(JSON.stringify({choices:[{message:{content:'【模拟译文】'+source}}]}));
});
await new Promise(r=>service.listen(0,'127.0.0.1',r));
const app=await _electron.launch({executablePath:process.env.PAPERDESK_TEST_EXECUTABLE,env:{...launchEnv(data),CONGDU_CONNECTOR_PORT:'0',CONGDU_DEVICE_SYNC_PORT:'0'},timeout:45000});
const wait=async(check,ms=30000)=>{for(let i=0;i<ms/100;i++){if(await check())return;await new Promise(r=>setTimeout(r,100))}throw Error('condition not reached');};
try{
 const win=await app.firstWindow();win.setDefaultTimeout(20000);const button=name=>win.getByRole('button',{name,exact:true});
 const dock=win.getByRole('complementary',{name:'图表联动',exact:true});
 const auto=win.getByLabel('自动翻译可见段落');
 const shot=async name=>{await win.waitForTimeout(500);const b64=await app.evaluate(async({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].capturePage()).toPNG().toString('base64'));fs.writeFileSync(path.join(out,name+'.png'),Buffer.from(b64,'base64'));};
 const actualViewport=()=>win.evaluate(()=>[innerWidth,innerHeight,devicePixelRatio]);
 const viewport=async(w,h,z=1)=>{
  await app.evaluate(({BrowserWindow},{w,h,z})=>{const win=BrowserWindow.getAllWindows()[0];win.unmaximize();win.setContentSize(w,h);win.webContents.setZoomFactor(z);},{w,h,z});
  await win.waitForTimeout(800);
  const [x,y,d]=await actualViewport();console.log('viewport',JSON.stringify({requested:[w,h,z],css:[x,y],dpr:d}));return [x,y,d];
 };
 const capture=()=>win.evaluate(()=>{
   const root=document.querySelector('.reflow-scroll');const top=root.getBoundingClientRect().top+28;
   const block=[...root.querySelectorAll('[data-block-id]')].find(e=>e.getBoundingClientRect().bottom>top&&e.getBoundingClientRect().height>0);
   return {block:block?.dataset.blockId,scroll:root.scrollTop,top};
 });
 const selected=()=>dock.locator('[data-caption-original]').textContent();
 const ensureCanvas=async()=>{const c=dock.getByLabel('图表原图',{exact:true});await c.waitFor();await wait(()=>c.evaluate(el=>el.width>20&&el.height>20&&getComputedStyle(el).visibility==='visible'));return c;};
 const assertGeometry=async(expectedOverlay)=>{
   const geometry=await win.evaluate(()=>{
      const dock=document.querySelector('.figure-dock'),main=document.querySelector('.reading-area'),stage=dock?.querySelector('.figure-stage'),head=dock?.querySelector('.dock-top');
      const box=n=>{const r=n.getBoundingClientRect();return {x:r.x,right:r.right,width:r.width,height:r.height,top:r.top,bottom:r.bottom,scrollWidth:n.scrollWidth,clientWidth:n.clientWidth}};
      return {dock:box(dock),main:box(main),head:box(head),stage:box(stage),pane:box(dock.querySelector('.figure-pane')),footer:box(dock.querySelector('footer')),canvas:box(stage.querySelector('canvas')),position:getComputedStyle(dock).position,viewport:[innerWidth,innerHeight]};
   });
   assert.ok(geometry.dock.right<=geometry.viewport[0]+1&&geometry.dock.width>=260&&geometry.dock.bottom<=geometry.viewport[1]+1,JSON.stringify(geometry));
   assert.equal(geometry.position==='absolute',expectedOverlay,JSON.stringify(geometry));assert.ok(geometry.head.scrollWidth<=geometry.head.clientWidth+2);assert.ok(geometry.stage.height>=95);assert.ok(geometry.pane.scrollWidth<=geometry.pane.clientWidth+2,JSON.stringify(geometry));assert.ok(geometry.canvas.width<=geometry.stage.clientWidth+1,JSON.stringify(geometry));assert.ok(geometry.footer.scrollWidth<=geometry.footer.clientWidth+2,JSON.stringify(geometry));
   if(!expectedOverlay)assert.ok(geometry.main.right<=geometry.dock.x+2&&geometry.main.width>=450,JSON.stringify(geometry));
   return geometry;
 };
 const labels=['rsc-2022-d2ra00199c','frontiers-2017-00105'];
 await win.locator('.library-footer').waitFor();await viewport(1440,880);
 const paths=labels.map(n=>path.join(samples,n+'.pdf'));
 await app.evaluate(({dialog},files)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:files});},paths);
 const imported=await win.evaluate(()=>window.paperdesk.importFiles());assert.ok(imported.ok);assert.equal(imported.data.length,2);
 await win.reload();await win.locator('.library-footer').waitFor();
 await button('模型设置').count(); // settings are configured in the reader below.
 const stats=[];
 for(const name of labels){
  if(await button('返回文献库').isVisible()){await button('返回文献库').click();await win.locator('.library-footer').waitFor();}
  const row=imported.data.find(x=>x.document.filename.includes(name));const id=row.document.id;
  const title=await win.evaluate(async id=>(await window.paperdesk.list()).data.find(d=>d.id===id).title,id);
  await win.locator('.paper-open').filter({hasText:title}).click();await button('重排').click();await win.locator('.reflow-block[data-block-id]').first().waitFor();
  await auto.uncheck();await win.getByLabel('重点高亮').uncheck();
  await wait(async()=>{const p=await win.evaluate(id=>window.paperdesk.blocks(id),id);return p.ok&&p.data.length===(name.startsWith('rsc')?175:142)},45000);
  if(stats.length===0){
    await button('模型设置').click();await win.getByLabel('服务地址',{exact:true}).fill('http://127.0.0.1:'+service.address().port+'/v1');await button('保存并测试连接').click();
    await win.getByText('连接成功，发现 1 个模型。',{exact:true}).waitFor();await win.getByLabel('模型名称',{exact:true}).fill('test-model');await button('保存设置').click();
  }
  const blocks=(await win.evaluate(id=>window.paperdesk.blocks(id),id)).data,items=figureInventory(blocks),legends=new Set(items.map(x=>x.captionId));
  const target=items.find(x=>x.captionAssociation!=='unlabeled'&&/^(?:Fig\.|FIGURE) 2\b/i.test(x.caption));assert.ok(target);
  const loc=win.locator('[data-block-id='+JSON.stringify(target.captionId)+']');
  const translate=target.captionId===target.id?loc.getByRole('button',{name:'翻译图注',exact:true}):loc.getByRole('button',{name:'翻译',exact:true});
  await loc.scrollIntoViewIfNeeded();if(target.captionId!==target.id)await loc.hover();
  const beforeTranslate=requests;await translate.click();await wait(()=>requests>beforeTranslate);await loc.locator('.inline-translation').waitFor({timeout:45000});
  const readingBlocks=splitLongBlocks(blocks);
  const exact=readingBlocks.filter(b=>b.kind==='text'&&!isFigureLegend(b,items)).flatMap(b=>figureStudyLinks(items,b.text).filter(r=>r.status==='exact').map(r=>({b,r})));
  const missing=readingBlocks.filter(b=>b.kind==='text'&&!isFigureLegend(b,items)).flatMap(b=>figureStudyLinks(items,b.text).filter(r=>r.status==='missing').map(r=>({b,r})));
  assert.ok(exact.length>=(name.startsWith('rsc')?8:15));
  const targetRef=exact.find(({r})=>r.ids[0]===target.id);
  assert.ok(targetRef);
  const refButton=({b,r})=>win.locator('[data-block-id='+JSON.stringify(b.id)+'] [data-figure-key='+JSON.stringify(r.key)+']');
  const first=refButton(targetRef);
  await first.scrollIntoViewIfNeeded();const anchor=await capture();const calls=requests;
  await first.focus();await first.press('Enter');await ensureCanvas();
  assert.equal(await selected(),target.caption);
  const cached=await dock.locator('[data-caption-translation]').textContent();assert.ok(cached.includes('模拟译文'));
  await wait(async()=> (await capture()).block===anchor.block);const after=await capture();assert.equal(after.block,anchor.block);
  await assertGeometry(false);await shot(name+'-dock-light');
  // Verify pin, alternate link, explicit confirmation, and no unintended network traffic.
  await dock.getByRole('button',{name:'固定图表',exact:true}).click();
  const alt=exact.find(({r})=>r.ids[0]!==target.id);
  await refButton(alt).scrollIntoViewIfNeeded();await refButton(alt).click();
  await dock.getByRole('button',{name:'切换到此图',exact:true}).waitFor();assert.equal(await selected(),target.caption);
  await dock.getByRole('button',{name:'切换到此图',exact:true}).click();await ensureCanvas();assert.equal(await selected(),items.find(b=>b.id===alt.r.ids[0]).caption);
  await dock.getByRole('button',{name:'解除固定图表',exact:true}).click();
  // All exact references in both genuine articles: click the actual rendered link,
  // check original legend, original canvas, and note that panel suffix is whole-figure only.
  let clicked=0;
  for(const pair of exact){
    const btn=refButton(pair);await btn.scrollIntoViewIfNeeded();await btn.click();
    await ensureCanvas();const expected=items.find(b=>b.id===pair.r.ids[0]);assert.equal(await selected(),expected.caption);clicked++;
  }
  for(const pair of missing){
    const btn=refButton(pair);await btn.scrollIntoViewIfNeeded();await btn.click();
    await dock.getByText('未找到可唯一定位的图表',{exact:true}).waitFor();
    assert.equal(await dock.locator('[data-caption-original]').count(),0);
    // User explicitly choosing a concrete original is distinct from an automatic match.
    const manual=dock.getByRole('group',{name:'手动选择图表'}).getByRole('button').first();await manual.click();await ensureCanvas();assert.equal(await selected(),items[0].caption);
  }
  await first.scrollIntoViewIfNeeded();await first.click();await ensureCanvas();assert.equal(await selected(),target.caption);
  // Check reverse link and PDF location, the same dock stays mounted.
  const details=dock.locator('details');await details.locator('summary').click();const back=dock.getByRole('button',{name:'定位正文',exact:true}).first();
  const expectedMention=await back.evaluate(el=>el.parentElement.textContent.match(/第 (\d+) 页/)[1]);
  await back.click();await wait(async()=>await win.getByLabel('当前页码').inputValue()===expectedMention);
  assert.ok(await win.locator('.reflow-block.selected').first().evaluate(el=>{const r=el.getBoundingClientRect();const s=el.closest('.reflow-scroll').getBoundingClientRect();return r.bottom>s.top&&r.top<s.bottom}));
  await dock.getByRole('button',{name:'查看原页',exact:true}).click();await win.locator('.pdf-scroll').waitFor();
  await wait(async()=>await win.getByLabel('当前页码').inputValue()===String(target.page));await ensureCanvas();
  const selectedRegion=win.locator('.pdf-sheet[data-page-number='+JSON.stringify(String(target.page))+'] .block-region.selected');await selectedRegion.waitFor();
  const coords=await selectedRegion.evaluate(el=>[el.style.left,el.style.top,el.style.width,el.style.height].map(v=>parseFloat(v)/100));
  assert.ok(coords.every((v,i)=>Math.abs(v-target.bbox[i])<.00001),JSON.stringify({coords,expected:target.bbox}));
  await button('重排').click();await win.locator('.reflow-scroll').waitFor();await ensureCanvas();
  // Auto scheduler pause does not rewrite the preference or start an HTTP request.
  await auto.check();await win.waitForTimeout(1250);assert.equal(await auto.isChecked(),true);assert.equal(requests,calls);
  await auto.uncheck();
  // Theme and viewport tests with the active figure. Native window zoom exercises real Chromium CSS pixel viewport.
  if(name.startsWith('rsc')){
    const changeTheme=async(label,mode)=>{await button('更多阅读工具').click();const toggle=win.locator('.more-sheet').getByRole('button',{name:label,exact:true});await toggle.click();await wait(()=>win.evaluate(m=>document.documentElement.dataset.appearance===m,mode));if(await win.locator('.more-sheet').isVisible())await button('更多阅读工具').click();};
    await changeTheme('深色模式','dark');await viewport(1920,900);await ensureCanvas();await assertGeometry(false);await shot('dock-dark-wide');
    await changeTheme('深色模式','standard');await changeTheme('护眼模式','eye');await viewport(1280,840);await assertGeometry(false);await shot('dock-eye-1280');
    await viewport(1280,840,1.25);await ensureCanvas();await assertGeometry(true);assert.ok(await dock.getByRole('button',{name:'关闭图表联动'}).isVisible());
    assert.ok(await dock.evaluate(el=>{const r=el.querySelector('.figure-stage').getBoundingClientRect();return [r.x+20,r.right-20].every(x=>el.contains(document.elementFromPoint(x,r.y+r.height/2)))}),'overlay must sit above underlying image controls');
    await dock.locator('footer').evaluate(el=>el.scrollTo(0,0));await win.mouse.move(16,16);await shot('dock-125-overlay');
    await win.emulateMedia({reducedMotion:'reduce'});assert.equal(await dock.evaluate(el=>getComputedStyle(el.querySelector('button')).transitionDuration),'0s');
    await win.emulateMedia({reducedMotion:'no-preference'});await viewport(1440,880);await changeTheme('护眼模式','standard');
  }
  await dock.getByRole('button',{name:'关闭图表联动',exact:true}).focus();await win.keyboard.press('Escape');await dock.waitFor({state:'detached'});
  assert.equal(requests,calls);assert.equal(await auto.isChecked(),false);
  stats.push({name,assets:items.length,linkedCaptions:items.filter(b=>b.captionAssociation!=='unlabeled').length,associated:items.filter(b=>b.captionAssociation==='geometry').length,actualExactClicks:clicked,missing:missing.length,cacheReadCalls:requests-calls});
  console.log(JSON.stringify(stats.at(-1)));
 }
 console.log(JSON.stringify({stats,requests,pass:true,actualThemes:true,actualWindowWidths:true,zoom125:true,originalBbox:true,manualMissingChoice:true,pin:true,reverseNavigation:true,originalPage:true,keyboard:true,reducedMotion:true,autoRespected:true}));
}finally{await app.close();service.close();}
