import test from 'node:test';
import assert from 'node:assert/strict';
import {suggestions,missingNames} from '../src/translation-check.mjs';
test('recognizes expanded acronyms and checks identifier case without flagging ordinary words',()=>{
  assert.deepEqual(suggestions([{text:'The central processing unit (CPU) and IL-6, IL-6.'}]),[['CPU','central processing unit'],['IL-6','']]);
  assert.deepEqual(missingNames('BRCA1 and TNF-α with lacZ','BRCA1和TNF-α与lacz'),['lacZ']);
});
