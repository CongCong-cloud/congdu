import {PDFDocument,StandardFonts,rgb} from 'pdf-lib';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));fs.mkdirSync(path.join(root,'assets'),{recursive:true});
const pdf=await PDFDocument.create();pdf.setTitle('A practical guide to reading research papers');pdf.setAuthor('Congdu example document');
const font=await pdf.embedFont(StandardFonts.TimesRoman),bold=await pdf.embedFont(StandardFonts.TimesRomanBold),sans=await pdf.embedFont(StandardFonts.Helvetica);
const chapters=[
  {title:'A practical guide to reading research papers',subtitle:'A local reading example for Congdu',sections:[
    ['Abstract','Reading a research paper is an active process. The goal is not to understand every sentence on the first pass, but to identify the question, the evidence, and the limitations. This short example demonstrates paragraph selection, notes, bilingual reading, and questions grounded in the document.'],
    ['1  Begin with the question','Before reading the methods, write down the problem the authors are trying to solve. Ask why the problem matters, what existing approaches cannot explain, and which claim would change your understanding. A useful question is specific enough to be tested against the evidence.'],
    ['2  Read in three passes','On the first pass, read the title, abstract, headings, figures, and conclusion. On the second pass, follow the argument and inspect the main experiments. On the third pass, examine assumptions, alternative explanations, and the details necessary to reproduce the work.'],
    ['3  Separate claims from evidence','A claim is what the authors want you to believe. Evidence is the observation or analysis that supports it. Keep the two separate in your notes. For each important claim, record the figure, table, or paragraph that allows you to check it later.'],
    ['4  Leave a trace of your thinking','Good notes contain more than copied text. Record what surprised you, what remains unclear, and how the work connects to your own question. A short note attached to an exact passage is often more useful than a long summary without a source.']
  ]},
  {title:'Evaluate methods and limitations',subtitle:'Reading notes / evidence and uncertainty',sections:[
    ['5  Inspect the comparison','A reported improvement is meaningful only when the comparison is fair. Check whether the baseline uses similar data, compute, and tuning. Look for missing controls, possible data leakage, and differences between the evaluation setting and the intended real-world use.'],
    ['6  Ask what the data cannot show','An experiment can support a narrow conclusion without supporting a broader one. A result on one dataset does not establish universal performance. Small samples, unmeasured confounders, and selective reporting can limit the strength of the evidence.'],
    ['7  Preserve technical details','When translating a scientific passage, preserve numbers, formulas, units, and reference markers. A fluent translation can still be wrong if it changes a qualification such as "may", "under these conditions", or "not statistically significant". Always compare consequential claims with the original.'],
    ['8  Use AI as a reading aid','An assistant can explain terminology and suggest questions, but it cannot replace checking the source. Ask for page-level evidence, inspect the retrieved passages, and treat unsupported statements as questions to investigate. A citation is useful only when it supports the associated claim.'],
    ['9  A small reproducibility checklist','Record the data source, selection criteria, important parameters, evaluation metric, and uncertainty estimates. If code or data is missing, note what would be needed to repeat the experiment. Distinguish a reproducible procedure from a result that you have independently reproduced.']
  ]},
  {title:'Turn reading into a research habit',subtitle:'A reusable workflow / from a paper to a question',sections:[
    ['10  Summarize with boundaries','Write a brief summary that names the question, the approach, the strongest evidence, and the main limitation. Avoid describing the paper as solving an entire field. State precisely what was tested and where the conclusion may fail.'],
    ['11  Make the next action concrete','End each reading session with one next action: inspect a cited paper, reproduce one figure, compare an alternative method, or refine your research question. The value of a reading library comes from the connections and decisions it helps you make.'],
    ['12  Keep the original nearby','Reflowed text and translations improve accessibility, but geometry and context matter. Figures, tables, and mathematical expressions may lose information during extraction. Return to the original PDF whenever the layout, symbols, or exact wording affect your interpretation.'],
    ['Conclusion','A productive reading workflow combines overview, close inspection, and deliberate note taking. Keep evidence attached to its source, acknowledge uncertainty, and use tools to support your own judgment. This example is original demonstration content, not a published research study.']
  ]}
];
function lines(text,font,size,max){const words=text.split(/\s+/);const result=[];let line='';for(const word of words){const next=line?line+' '+word:word;if(font.widthOfTextAtSize(next,size)>max&&line){result.push(line);line=word;}else line=next;}if(line)result.push(line);return result;}
for(let i=0;i<chapters.length;i++){
  const ch=chapters[i],page=pdf.addPage([595,842]);
  page.drawRectangle({x:0,y:810,width:595,height:32,color:rgb(.1,.22,.28)});page.drawText('CONGDU  /  READING NOTES',{x:46,y:821,size:8,font:sans,color:rgb(.78,.88,.9)});
  let y=767;for(const line of lines(ch.title,bold,23,500)){page.drawText(line,{x:46,y,size:23,font:bold,color:rgb(.12,.22,.29)});y-=28;}page.drawText(ch.subtitle,{x:46,y:y-5,size:10,font:sans,color:rgb(.4,.53,.56)});y-=48;
  const start=y;let column=0;const colWidth=238;
  for(const [title,text] of ch.sections){const body=lines(text,font,11,colWidth);const needed=body.length*16+50;if(y-needed<75){column++;y=start;}
    const x=46+column*269;page.drawText(title,{x,y,size:12,font:bold,color:rgb(.13,.38,.38)});y-=24;
    for(const line of body){page.drawText(line,{x,y,size:11,font,color:rgb(.22,.28,.32)});y-=16;}y-=24;
  }
  page.drawLine({start:{x:46,y:51},end:{x:549,y:51},thickness:.5,color:rgb(.78,.83,.85)});page.drawText('Original demonstration content. No external service is needed to read this PDF.',{x:46,y:34,size:8,font:sans,color:rgb(.5,.6,.64)});page.drawText(String(i+1),{x:542,y:34,size:9,font:sans,color:rgb(.3,.45,.5)});
}
fs.writeFileSync(path.join(root,'assets','reading-guide.pdf'),await pdf.save());
// Keep PDF.js fonts and character maps local in the production build.
for(const dir of ['cmaps','standard_fonts','wasm']){const source=path.join(root,'node_modules','pdfjs-dist',dir);if(fs.existsSync(source))fs.cpSync(source,path.join(root,'public','pdf-assets',dir),{recursive:true});}
console.log('Created reading example and local PDF assets.');
