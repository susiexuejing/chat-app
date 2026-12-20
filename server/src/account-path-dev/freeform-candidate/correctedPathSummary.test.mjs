import test from 'node:test';
import assert from 'node:assert/strict';
import {showCorrectedPathSummary as show} from './correctedPathSummary.mjs';

const summary={context:'meeting-no-reply',reaction:'questioned-own-words',followThrough:'asked-for-views'};
test('corrected fact takes precedence without discarding reaction or follow-through',()=>{
  assert.deepEqual(show(summary,'reply-received'),{
    event:'会上发言后，其实有人回应了。',
    response:'我先想自己是不是说错了。',
    followThrough:'后来我直接问了大家怎么看。'
  });
});
test('legacy row without correction keeps the existing presentation',()=>{
  assert.equal(show(summary,null).event,'会上发言后，没有收到回应。');
});
test('invalid correction pairs fail closed rather than display an old or invented fact',()=>{
  assert.equal(show(summary,'invented'),null);
  assert.equal(show({...summary,context:'message-no-reply',followThrough:null},'reply-received'),null);
  assert.equal(show(null,'reply-received'),null);
});
