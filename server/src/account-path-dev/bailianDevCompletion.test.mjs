import test from 'node:test';
import assert from 'node:assert/strict';
import {BAILIAN_DEV_FIXTURE,createBailianDevFixtureCompletion} from './bailianDevCompletion.candidate.mjs';
const token=String.fromCharCode(102,105,120,116,117,114,101);
const opt={enabled:true,environment:'DEV',apiKey:token};
const input={text:BAILIAN_DEV_FIXTURE,maxOutputTokens:160};
test('default, wrong target, arbitrary text and repeated attempt do not reach the provider',async()=>{
  let calls=0;
  const request=async()=>{calls++;return new Response('',{status:502});};
  for(const opts of [{...opt,enabled:false},{...opt,environment:'production'},{...opt,endpoint:'https://example.test'}]) {
    await assert.rejects(createBailianDevFixtureCompletion({...opts,request})(input));
  }
  const run=createBailianDevFixtureCompletion({...opt,request});
  await assert.rejects(run({...input,text:'用户自己输入的内容'}));
  assert.equal(calls,0);
  await assert.rejects(run(input),/DEV provider request unsuccessful/);
  await assert.rejects(run(input),/DEV completion unavailable/);
  assert.equal(calls,1);
});
test('single capped completion reads only the reply and numeric provider receipt',async()=>{
  const request=async(url,options)=>{
    assert.equal(url,'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions');
    assert.equal(options.redirect,'error');
    const b=JSON.parse(options.body);
    assert.equal(b.enable_thinking,false);
    assert.equal(b.max_tokens,160);
    assert.equal(b.messages.length,2);
    assert.equal(b.messages[1].content,BAILIAN_DEV_FIXTURE);
    return Response.json({choices:[{message:{content:'没人接话之后，你还在想那句话。'}}],
      usage:{prompt_tokens:32,completion_tokens:15,ignored:'unneeded'}});
  };
  const run=createBailianDevFixtureCompletion({...opt,request});
  assert.deepEqual(await run(input),{reply:'没人接话之后，你还在想那句话。',usage:{inputTokens:32,outputTokens:15}});
});
test('missing usage is not treated as zero or retried',async()=>{
  const run=createBailianDevFixtureCompletion({...opt,request:async()=>Response.json({choices:[{message:{content:'我在听。'}}]})});
  await assert.rejects(run(input),/DEV provider receipt unavailable/);
  await assert.rejects(run(input),/DEV completion unavailable/);
});
