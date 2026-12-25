import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseAnswerMarkdown,parseAnswerInline} from '../src/answer-markdown.mjs';
test('soft wraps do not create fake paragraphs or Chinese spacing; real breaks survive',()=>{
 const nodes=parseAnswerMarkdown('这是同一段文字\n继续下面的说明。\n\nEnglish line\ncontinues here.  \nHard break.');
 assert.equal(nodes.length,2);assert.equal(nodes[0].text,'这是同一段文字继续下面的说明。');
 assert.equal(nodes[1].text,'English line continues here.\nHard break.');
 assert.ok(parseAnswerInline(nodes[1].text).some(x=>x.kind==='break'));
});
test('headings, sublists, ordered starts and continuation retain structure',()=>{
 const nodes=parseAnswerMarkdown('## 主要结果\n\n3. 第一项\n   延续一行\n   - 子项\n     更多说明\n4. 第二项\n\n### 解读\n\n结论。');
 assert.equal(nodes[0].kind,'heading');assert.equal(nodes[0].level,2);
 const l=nodes[1];assert.equal(l.kind,'list');assert.equal(l.start,3);
 assert.equal(l.items.length,2);assert.equal(l.items[1].value,4);
 assert.equal(l.items[0].children[0].text,'第一项延续一行');
 assert.equal(l.items[0].children[1].kind,'list');assert.equal(l.items[0].children[1].items[0].children[0].text,'子项更多说明');
 assert.equal(nodes[2].level,3);assert.equal(nodes[3].text,'结论。');
});
test('Markdown code preserves whitespace and never interprets html',()=>{
 const fence=String.fromCharCode(96).repeat(3);
 const nodes=parseAnswerMarkdown(fence+'python\n  x = 1\n  # <script>test</script>\n'+fence+'\n\n<script>alert(1)</script>');
 assert.equal(nodes[0].kind,'code');assert.equal(nodes[0].text,'  x = 1\n  # <script>test</script>');
 assert.equal(nodes[1].kind,'paragraph');assert.equal(nodes[1].text,'<script>alert(1)</script>');
});
test('citations inside emphasis remain tokens and adjacent CJK punctuation is compact',()=>{
 const nodes=parseAnswerInline('**证据（ [1] ）**； E. coli [2] H₂O₂ gene_A_B');
 assert.equal(nodes[0].kind,'strong');assert.deepEqual(nodes[0].children,[{kind:'text',text:'证据（'},{kind:'citation',text:'[1]',id:1},{kind:'text',text:'）'}]);
 assert.equal(nodes[2].kind,'citation');assert.equal(nodes[2].id,2);assert.ok(nodes[3].text.includes('H₂O₂ gene_A_B'));
});
test('scientific literal syntax and markdown code are preserved',()=>{
 const code=String.fromCharCode(96);
 const input='m⁶dAMP H2O2 10^{-3} gene_A_B '+code+'[1]  A_B'+code+' \\(\\frac{x}{y}\\)';
 const n=parseAnswerInline(input);
 assert.equal(n[0].text,'m⁶dAMP H2O2 10^{-3} gene_A_B ');assert.equal(n[1].kind,'code');assert.equal(n[1].text,'[1]  A_B');assert.equal(n[2].text,' \\(\\frac{x}{y}\\)');
});
