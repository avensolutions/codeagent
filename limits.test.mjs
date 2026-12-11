import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseLimit,NO_LIMIT} from './limits.mjs';

test('* and 0 mean no limit, for amounts and counts',()=>{
 for(const raw of ['*',' * ','0','0.00',' 0 '])
  for(const whole of [false,true]) assert.equal(parseLimit(raw,{whole}),NO_LIMIT,`${JSON.stringify(raw)} whole=${whole}`);
});

test('amounts must be positive numbers',()=>{
 assert.equal(parseLimit('0.50'),0.5);
 assert.equal(parseLimit(' 25 '),25);
 for(const raw of ['-1','abc','Infinity','1,00','**','',' ',null,undefined]) assert.equal(parseLimit(raw),null,JSON.stringify(raw));
});

test('counts must be whole numbers of 1 or more',()=>{
 assert.equal(parseLimit('10',{whole:true}),10);
 assert.equal(parseLimit('1',{whole:true}),1);
 for(const raw of ['0.5','2.5','-3','ten','']) assert.equal(parseLimit(raw,{whole:true}),null,JSON.stringify(raw));
});
