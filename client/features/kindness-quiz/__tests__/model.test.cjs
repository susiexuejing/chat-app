/* global require */
'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {grade,options,questions,results}=require('../model.cjs');

test('five complete questions, four unique choices each, and full result copy',()=>{
  assert.equal(questions.length,5);
  for(const question of questions){
    assert.equal(question.length,5);
    assert.equal(new Set(question.slice(1)).size,4);
    assert.ok(question.every(text=>typeof text==='string'&&text.trim()));
  }
  for(const letter of options){
    assert.equal(results[letter].length,6);
    assert.ok(results[letter].every(text=>text.trim()));
    assert.deepEqual(grade(Array(5).fill(letter)),[letter]);
  }
});
test('incomplete or invalid answers never generate results',()=>{
 for(const bad of [null,[],['A','B','C','D'],Array(6).fill('A'),['A','B','C','D',null],['A','B','C','D','a'],Array(5)]) {
   assert.equal(grade(bad),null);
 }
});
test('all 1,024 combinations count all five votes equally and show only joint leaders',()=>{
  let checked=0;
  for(const a of options)for(const b of options)for(const c of options)for(const d of options)for(const e of options){
    const answers=[a,b,c,d,e];
    const count=letter=>answers.filter(choice=>choice===letter).length;
    const expected=options.filter(letter=>options.every(other=>count(letter)>=count(other)));
    assert.deepEqual(grade(answers),expected);
    assert.ok(expected.length===1||expected.length===2);
    checked++;
  }
  assert.equal(checked,1024);
  assert.deepEqual(grade('AABBC'.split('')),['A','B']);
  assert.deepEqual(grade('BBAAC'.split('')),['A','B']);
  assert.deepEqual(grade('AABBD'.split('')),['A','B']);
  assert.deepEqual(grade('AAABB'.split('')),['A']);
  assert.deepEqual(grade('AABCD'.split('')),['A']);
});
