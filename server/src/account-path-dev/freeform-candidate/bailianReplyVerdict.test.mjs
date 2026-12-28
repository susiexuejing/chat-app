import test from 'node:test';
import assert from 'node:assert/strict';
import {readVisibleBailianReply as read} from './bailianReplyVerdict.mjs';
const reply=(choice={},message={})=>({choices:[{finish_reason:'stop',...choice,message:{role:'assistant',content:'嗯。',...message}}]});
test('keeps a normal short answer as visible',()=>assert.deepEqual(read(reply()),{verdict:'complete-visible',reply:'嗯。'}));
test('truncated, blocked, unconfirmed end and tools do not become visible',()=>{
  for(const finish_reason of ['length','content_filter',null,'tool_calls']) assert.equal(read(reply({finish_reason})),null);
  assert.equal(read(reply({content_filter_results:{filtered:true}})),null);
});
test('refusal, response error, nonassistant or meaningless output are not visible',()=>{
  for(const msg of [{refusal:'blocked'},{role:'user'},{content:' '},{content:'ok\u0000'},{tool_calls:[{}]}])
    assert.equal(read(reply({},msg)),null);
  assert.equal(read({...reply(),error:{code:'bad'}}),null);
});

test('keeps whitespace in an otherwise valid provider reply',()=>{
  const content='  嗯。\n真的。\n';
  assert.equal(read(reply({}, {content})).reply,content);
});
