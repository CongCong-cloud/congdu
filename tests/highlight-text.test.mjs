import {test} from 'node:test';
import assert from 'node:assert/strict';
import {locateQuote} from '../src/highlight-text.mjs';

test('locates a quote verbatim',()=>{
  const text='Bacteria sense virus-induced genome degradation and respond.';
  const spot=locateQuote(text,'virus-induced genome degradation');
  assert.deepEqual(spot,{start:15,end:15+'virus-induced genome degradation'.length});
  assert.equal(text.slice(spot.start,spot.end),'virus-induced genome degradation');
});

test('tolerates whitespace differences from PDF text layers',()=>{
  const text='Peptides  were eluted\tfrom the cartridge and dried.';
  const spot=locateQuote(text,'Peptides were eluted from the cartridge');
  assert.ok(spot);
  assert.equal(text.slice(spot.start,spot.end),'Peptides  were eluted\tfrom the cartridge','下标仍落在原文上');
});

test('handles translated text with full-width punctuation',()=>{
  const text='流动相 A（2% 乙腈，用氨水调节 pH 至 10.0）和 B 用于建立梯度。';
  const spot=locateQuote(text,'和 B 用于建立梯度');
  assert.ok(spot);
  assert.equal(text.slice(spot.start,spot.end),'和 B 用于建立梯度');
});

test('returns null instead of guessing',()=>{
  assert.equal(locateQuote('hello world','not here'),null);
  assert.equal(locateQuote('','anything'),null);
  assert.equal(locateQuote('text',''),null);
});
