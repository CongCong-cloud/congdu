import test from 'node:test';import assert from 'node:assert/strict';
import {detectTables,outsideTables} from '../src/table-regions.mjs';import {splitLongBlocks} from '../electron/reading-segments.mjs';
const run=(str,x,y,width=90)=>({str,width,height:10,transform:[10,0,0,10,x,800-y]});
test('captioned tables preserve a single region and exclude only table text from prose',()=>{
 const items=[run('Above the table.',50,60,180),run('Table 1. Experimental values',50,120,250)];
 for(let i=0;i<5;i++)items.push(run('Condition '+i,50,145+i*18),run('1.234',220,145+i*18,45),run('98.70',350,145+i*18,45));
 items.push(run('Below the table.',50,310,180));
 const tables=detectTables(items,600,800,1);assert.equal(tables.length,1);assert.equal(tables[0].kind,'table');assert.match(tables[0].text,/Condition 4\t1.234\t98.70/);
 assert.deepEqual(outsideTables(items,600,800,tables).map(i=>i.str),['Above the table.','Below the table.']);
 assert.equal(splitLongBlocks([{...tables[0],text:tables[0].text.repeat(30)}]).length,1);
});
test('two body columns and a casual reference to a table do not become a table',()=>{
 const items=[run('Table 1 shows why the experiment was repeated.',50,100,220)];
 for(let i=0;i<6;i++)items.push(run('A paragraph with a long line of running text that must remain readable without being classified as a data cell.',50,130+i*16,240),run('Another long paragraph in the other column contains the experimental discussion rather than numeric data.',320,130+i*16,240));
 assert.deepEqual(detectTables(items,600,800,1),[]);
});
