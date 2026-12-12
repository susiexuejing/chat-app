import assert from 'node:assert/strict';
import test from 'node:test';
import {normalizePathSummary,showPathSummary,responseCue} from './pathSummary.mjs';
const meeting={context:'meeting-no-reply',reaction:'questioned-own-words'};
test('allows a bounded event and response and makes a real follow-through optional',()=>{
  assert.deepEqual(normalizePathSummary(meeting),{...meeting,followThrough:null});
  assert.deepEqual(showPathSummary({...meeting,followThrough:'asked-for-views'}),{
    event:'会上发言后，没有收到回应。',response:'我先想自己是不是说错了。',
    followThrough:'后来我直接问了大家怎么看。',
  });
});
test('refuses transcripts, names, unsupported facts, unrelated actions and arbitrary strings',()=>{
  for (const invalid of [
    {...meeting,excerpt:'我先想自己是不是说错了'},
    {...meeting,event:'张三在某公司会议上没理我'},
    {...meeting,followThrough:'我后来直接问了大家怎么看'},
    {...meeting,followThrough:'asked-about-ownership'},
    {...meeting,reaction:'took-on-extra-work'},
    {reaction:'questioned-own-words'},
    {context:'今天好累',reaction:'questioned-own-words'},
    {context:'toString',reaction:'questioned-own-words'},
  ]) assert.equal(normalizePathSummary(invalid),null);
});
test('two different contexts can share a response cue without labeling the person',()=>{
  assert.equal(responseCue(meeting),responseCue({context:'message-no-reply',reaction:'questioned-own-words'}));
  assert.notEqual(responseCue(meeting),responseCue({context:'extra-task-assigned',reaction:'took-on-extra-work'}));
});
