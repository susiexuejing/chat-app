import test from 'node:test';
import assert from 'node:assert/strict';
import {createSyntheticModelGenerator} from './syntheticModelGenerator.candidate.mjs';
const fixture='开完会，最后那句话没人接。我还在想是不是我说错了。';
test('only an enabled DEV fixture reaches the configured model',async()=>{
  const disallowed=()=>assert.fail('no provider request');
  for (const option of [{},{enabled:true,environment:'production'}]) {
    await assert.rejects(createSyntheticModelGenerator({...option,complete:disallowed})(fixture));
  }
  const gen=createSyntheticModelGenerator({enabled:true,environment:'DEV',complete:disallowed});
  await assert.rejects(gen('自由输入的真实内容'));
  const c=new AbortController();c.abort();
  await assert.rejects(gen(fixture,c.signal));
});
test('one bounded model reply, deterministic fixture summary, actual numeric usage only',async()=>{
  let requests=0;
  const gen=createSyntheticModelGenerator({enabled:true,environment:'DEV',complete:async value=>{
    requests++;
    assert.deepEqual(value,{text:fixture,maxOutputTokens:160,signal:undefined});
    return {reply:'你还在想那句话为什么没人接。',usage:{inputTokens:32,outputTokens:17,ignored:'private'},
      observation:{summary:'never trust the model to classify this fixture'}};
  }});
  const response=await gen(fixture);
  assert.equal(requests,1);
  assert.equal(response.observation.summary.context,'meeting-no-reply');
  assert.equal(response.observation.summary.reaction,'questioned-own-words');
  assert.deepEqual(response.usage,{inputTokens:32,outputTokens:17});
});
test('provider failure is never retried; unrelated fixture does not create an observation',async()=>{
  let requests=0;
  const gen=createSyntheticModelGenerator({enabled:true,environment:'DEV',complete:async()=>{
    requests++;
    if(requests===1)throw Error('private upstream error');
    return {reply:'听起来今天有点累。',usage:{inputTokens:null,outputTokens:15}};
  }});
  await assert.rejects(gen(fixture));
  assert.equal(requests,1);
  const result=await gen('今天好累。');
  assert.equal(result.observation,null);
  assert.equal(result.usage,undefined);
});
