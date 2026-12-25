import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import assert from 'node:assert/strict';
import {launchEnv} from './launch-env.mjs';
const require=createRequire(import.meta.url);
const {_electron}=require('playwright');
const {PDFDocument,StandardFonts}=require('pdf-lib');
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const data=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-figure-'));
const screenshots=process.env.PAPERDESK_SCREENSHOTS||path.join(root,'test-results/figures');fs.mkdirSync(screenshots,{recursive:true});

function crc32(buffer){
  let crc=0xffffffff;
  for(const byte of buffer){
    crc^=byte;
    for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);
  }
  return (crc^0xffffffff)>>>0;
}
function png(width,height,[r,g,b]){
  const stride=width*3+1,raw=Buffer.alloc(stride*height);
  for(let y=0;y<height;y++){
    raw[y*stride]=0;
    for(let x=0;x<width;x++){const offset=y*stride+1+x*3;raw[offset]=r;raw[offset+1]=g;raw[offset+2]=b;}
  }
  const chunk=(type,payload)=>{
    const length=Buffer.alloc(4);length.writeUInt32BE(payload.length);
    const body=Buffer.concat([Buffer.from(type,'ascii'),payload]);
    const crc=Buffer.alloc(4);crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length,body,crc]);
  };
  const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(width,0);ihdr.writeUInt32BE(height,4);ihdr[8]=8;ihdr[9]=2;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),chunk('IDAT',zlib.deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
}
async function makePdf(file){
  const doc=await PDFDocument.create();
  const font=await doc.embedFont(StandardFonts.Helvetica);
  const image=await doc.embedPng(png(240,160,[64,126,160]));
  const page=doc.addPage([612,792]);
  page.drawText('Figure test document',{x:60,y:730,size:16,font});
  page.drawText('The paragraph above the figure explains the reading workflow in detail.',{x:60,y:700,size:11,font});
  page.drawText('It ends here so the figure can follow in the same column.',{x:60,y:684,size:11,font});
  page.drawImage(image,{x:150,y:430,width:300,height:200});
  page.drawText('Figure 1. A colored block standing in for a paper figure.',{x:150,y:412,size:9,font});
  page.drawText('The paragraph below the figure continues the argument after the caption.',{x:60,y:370,size:11,font});
  page.drawText('It is placed last so the reading order can be checked.',{x:60,y:354,size:11,font});
  fs.writeFileSync(file,Buffer.from(await doc.save()));
}
let app;
try{
  const pdfPath=path.join(data,'figure-test.pdf');await makePdf(pdfPath);
  app=await _electron.launch({executablePath:process.env.PAPERDESK_TEST_EXECUTABLE||require('electron'),args:process.env.PAPERDESK_TEST_EXECUTABLE?[]:[root],env:launchEnv(data),timeout:40000});
  const page=await app.firstWindow();
  page.on('console',m=>console.log('PAGE',m.type(),m.text()));
  await page.getByRole('heading',{name:'我的文献库'}).waitFor({timeout:30000});
  await app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]});},pdfPath);
  await page.getByRole('button',{name:'导入 PDF',exact:true}).click();
  // Wait until parsing has actually stored its blocks, not just until the reader opens.
  for(let i=0;i<120;i++){const docs=await page.evaluate(async()=>window.paperdesk.list());if(docs.data[0]&&docs.data[0].parser!=='pending')break;await page.waitForTimeout(500);}
  const docId=await page.evaluate(async()=>{const r=await window.paperdesk.list();return r.data[0].id;});
  const blocks=(await page.evaluate(async id=>window.paperdesk.blocks(id),docId)).data;
  const figures=blocks.filter(b=>b.kind==='figure');
  assert.equal(figures.length,1,'one painted image becomes one figure block');
  assert.match(figures[0].text,/\.png$/);assert.equal(figures[0].page,1);
  await page.getByRole('button',{name:'重排',exact:true}).click();
  const image=page.locator('.reflow-figure img');
  await image.waitFor({timeout:20000});
  await page.waitForFunction(()=>{const img=document.querySelector('.reflow-figure img');return img&&img.naturalWidth>0;},null,{timeout:20000});
  const box=await image.boundingBox();
  const above=await page.locator('.reflow-block').filter({hasText:'The paragraph above the figure'}).boundingBox();
  const below=await page.locator('.reflow-block').filter({hasText:'The paragraph below the figure'}).boundingBox();
  assert.ok(box&&above&&below,'figure and paragraphs are rendered');
  assert.ok(box.y>above.y+above.height-1,'the figure follows the paragraph above it');
  assert.ok(box.y+box.height<below.y+1,'the figure precedes the paragraph below it');
  assert.equal(await page.locator('.reflow-block .reflow-block-actions').count(),3,'only text blocks expose translation actions');
  const caption=(await page.locator('.reflow-figure figcaption').innerText()).trim();
  assert.match(caption,/^Figure 1\./,'the caption keeps the original numbering');
  assert.ok(caption.includes('colored block'),'the caption keeps the original wording');
  assert.equal(await page.locator('.reflow-block').filter({hasText:'Figure 1.'}).count(),0,'the caption is not repeated as a paragraph');
  await page.screenshot({path:path.join(screenshots,'figure-in-flow.png'),timeout:60000});
  // Existing documents can be re-parsed to pick up figures without re-importing.
  await app.evaluate(({dialog})=>{dialog.showMessageBox=async()=>({response:1});});
  await page.getByRole('button',{name:'重新解析',exact:true}).click();
  await page.getByText('已重新解析，插图已按原页面顺序插入',{exact:true}).waitFor({timeout:90000});
  const reparsed=(await page.evaluate(async id=>window.paperdesk.blocks(id),docId)).data;
  assert.equal(reparsed.filter(b=>b.kind==='figure').length,1,'re-parsing keeps the figure');
  assert.equal(reparsed.filter(b=>b.kind!=='figure').length,3,'re-parsing keeps the text blocks');
  await app.close();app=null;
  const again=await _electron.launch({executablePath:process.env.PAPERDESK_TEST_EXECUTABLE||require('electron'),args:process.env.PAPERDESK_TEST_EXECUTABLE?[]:[root],env:launchEnv(data),timeout:40000});
  const reopened=await again.firstWindow();
  await reopened.locator('.paper-open').first().click();
  await reopened.getByRole('button',{name:'重排',exact:true}).click();
  await reopened.locator('.reflow-figure img').waitFor({timeout:20000});
  await reopened.waitForFunction(()=>{const img=document.querySelector('.reflow-figure img');return img&&img.naturalWidth>0;},null,{timeout:20000});
  await again.close();
  console.log(JSON.stringify({passed:true,figures:figures.length,order:true,imageLoaded:true,restartImage:true,screenshots}));
}finally{if(app)await app.close();}
