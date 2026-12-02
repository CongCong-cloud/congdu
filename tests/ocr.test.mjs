import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateOcrImage} from '../electron/ocr.mjs';
test('OCR refuses paths, malformed images and unbounded bitmap sizes before launching a process',()=>{
 for(const input of [null,'C:\\private.png','data:image/jpeg;base64,AAAA','data:image/png;base64,AAAA'])assert.throws(()=>validateOcrImage(input));
 const b=Buffer.alloc(24);Buffer.from('89504e470d0a1a0a','hex').copy(b);b.writeUInt32BE(999999,16);b.writeUInt32BE(100,20);
 assert.throws(()=>validateOcrImage('data:image/png;base64,'+b.toString('base64')),/区域/);
});
