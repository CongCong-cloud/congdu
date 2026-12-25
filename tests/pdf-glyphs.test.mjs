import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveGlyph,unresolvedGlyphCount,collectGlyphRepairs,applyGlyphRepairs,recoverPdfText} from '../src/pdf-glyphs.mjs';
const fingerprint=['42c9d9c3cae4eb5e5280a02e854342d1','44302d33432d39322d37382d36322d32'];
const src={fingerprints:fingerprint,fontName:'DHGGKG+AdvP4C4E74',glyphName:'onequarter',code:188,raw:'¼'};
test('document-scoped glyph repair requires both IDs, complete font name, raw character, code and glyph name',()=>{
 assert.deepEqual(resolveGlyph(src),{value:'=',evidence:'verified-profile'});
 for(const different of [{fingerprints:[fingerprint[0],'other']},{fontName:'Other+AdvP4C4E74'},{raw:'1'},{code:187},{glyphName:'other'}])assert.equal(resolveGlyph({...src,...different}),null);
 assert.equal(resolveGlyph({...src,glyphName:'onequarter',fontName:'normal'}),null);
 assert.deepEqual(resolveGlyph({...src,fontName:'DHGGKE+AdvPS3EA34C',glyphName:'c',code:99,raw:'c'}),{value:'˙',evidence:'verified-profile'});
});
test('generic repair accepts explicit assigned names, rejects unknown private glyphs and ordinary symbols',()=>{
 const bad={raw:'\ue100',code:1,fontName:'any'};
 for(const [name,expected] of [['fi','fi'],['uniFB02','fl'],['minus','−'],['uni2212','−'],['u1D6FC','𝛼']])
  assert.deepEqual(resolveGlyph({...bad,glyphName:name}),{value:expected,evidence:'standard-glyph-name'});
 for(const glyphName of ['uniE100','uD800','uni0001','uni200D','not-known','uni0378'])assert.equal(resolveGlyph({...bad,glyphName}),null);
 assert.equal(resolveGlyph({...bad,raw:'c',glyphName:'periodcentered'}),null);
 assert.equal(unresolvedGlyphCount('valid μ ₂ −\n\t\r\u0001\ue100\udb80\udc00\ufffd'),4);
});
const OPS={setFont:1,save:2,restore:3,paintFormXObjectBegin:4,paintFormXObjectEnd:5,beginGroup:6,endGroup:7,showText:8};
const glyph=(unicode,originalCharCode)=>({unicode,originalCharCode});
test('font-specific repairs retain source geometry and block conflicting mappings',()=>{
 const font={a:{name:'Normal',differences:{1:'fi',2:'uniE100'}},b:{name:'Other',differences:{1:'fl'}},c:{name:'C',differences:{1:'minus',2:'uniE100'}}};
 const op={fnArray:[1,8,2,1,8,3,8,1,8],argsArray:[['a'],[[glyph('\ue100',1)]],[],['b'],[[glyph('\ue100',1)]],[],[[glyph('\ue100',2)]],['c'],[[glyph('\ue100',1),glyph('\ue101',2)]]]};
 const compiled=collectGlyphRepairs(op,OPS,id=>font[id],[]);
 const first={str:'\ue100',fontName:'a',width:4,transform:[1,0,0,1,9,4]},second={...first,fontName:'b'},third={...first,fontName:'c'};
 const result=applyGlyphRepairs([first,second,third,{str:'x\ue101',fontName:'c'}],compiled);
 assert.equal(result.standard,2);assert.equal(result.unresolved,2);
 assert.deepEqual(result.items,[first,{...second,str:'fl'},{...third,str:'−'},{str:'x\ue101',fontName:'c'}]);
 assert.equal(result.items[1].transform,second.transform);
 assert.equal(compiled.ambiguous.has('a\0\ue100'),true);
});
test('healthy text avoids operator inspection, and uncertain glyph survives missing font metadata',async()=>{
 const healthy={items:[{str:'plain text',fontName:'a'}]},bad={items:[{str:'unknown \ue100',fontName:'a'}]};
 let calls=0;let p={getTextContent:async()=>healthy,getOperatorList:async()=>{calls++;throw new Error('no glyphs');}};
 assert.equal(await recoverPdfText(p,[],OPS),healthy);assert.equal(calls,0);
 p={getTextContent:async()=>bad,getOperatorList:async()=>{calls++;throw new Error('no glyphs');}};
 assert.equal(await recoverPdfText(p,[],OPS),bad);assert.equal(calls,1);
 assert.equal(await recoverPdfText(p,[],OPS),bad);assert.equal(calls,1);
});
