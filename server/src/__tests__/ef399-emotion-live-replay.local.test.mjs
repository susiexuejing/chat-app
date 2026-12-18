import assert from 'node:assert/strict';
import test from 'node:test';
import {body,harness,providerResponse,settle,START,STREAM} from './devEphemeralHarness.mjs';
const cases=[
['刚进门，鞋都没脱，就坐那儿了。也说不上来……','连鞋都没顾上脱就坐下，看来那一刻的疲惫或心绪让你只想先停住。这种说不清的感觉，就先让它在那儿待着吧。','我听到了。'],
['倒也不是累。就是门一关，突然觉得终于不用再跟谁解释了。你先别分析，我就想说这一句。','门关上的那一刻，那种无需解释的轻松感确实很特别。我听到了。','我听到了。'],
['不是轻松，更像是终于能安静一会儿。也不用替我总结，我想先坐会儿。','好，我不说话，陪你安静坐会儿。','好，我不说话，陪你安静坐会儿。']];
test('rejects the observed unsupported emotion without changing the accepted correction',async()=>{
 let cursor=0,afterRequestId,devConversationId;const displayed=[];
 const h=await harness({now:1796997600000,sharedQaBudget:true,realValidator:true,provider:async()=>providerResponse({text:cases[cursor++][1]})});
 for(let i=0;i<cases.length;i++){
  const [message,,expected]=cases[i];const requestId=h.now()+'_emotion_'+i;
  const run=await h.request('POST',START,{input:body({requestId,message,devFreeformQa:true,...(i?{afterRequestId,devConversationId}:{})})});
  await settle();assert.equal(run.res.statusCode,200);
  assert.deepEqual(JSON.parse(h.providerRequests.at(-1).options.body).messages.filter(x=>x.role==='assistant').map(x=>x.content),displayed);
  const stream=await h.request('GET',STREAM,{query:{sessionId:run.res.body.sessionId}});h.tick(3100);await settle();
  const visible=stream.events().filter(e=>e.eventType==='deep.delta').map(e=>e.content).join('');
  assert.equal(visible,expected,'turn '+(i+1));displayed.push(visible);afterRequestId=requestId;devConversationId=run.res.body.devConversationId;
 }
 assert.equal(h.providerRequests.length,3);assert.deepEqual(h.identityCalls(),[]);
});

for (const [name,message,reply,expected] of [
 ['literal scene detail survives','杯子在手里端了半天，一口没喝。说不上来。','杯子端了半天，你一口都没喝。','杯子端了半天，你一口都没喝。'],
 ['explicit emotion survives','我觉得挺轻松，就是不用再解释了。','你觉得轻松，终于不用再解释了。','你觉得轻松，终于不用再解释了。'],
 ['explicit correction is not treated as a positive emotion','我不是觉得轻松，只想坐会儿。','你觉得轻松。','我听到了。'],
 ['direct self-report survives','我很轻松。','你觉得轻松。','你觉得轻松。'],
 ['reply preserves user negation','不是轻松，更像是终于能安静一会儿。','不是那种轻松感，而是终于能安静一会儿。','不是那种轻松感，而是终于能安静一会儿。'],
]) test(name,async()=>{
 const h=await harness({now:1796997600000,sharedQaBudget:true,realValidator:true,provider:async()=>providerResponse({text:reply})});
 const run=await h.request('POST',START,{input:body({requestId:h.now()+'_emotion_control',message,devFreeformQa:true})});await settle();assert.equal(run.res.statusCode,200);
 const stream=await h.request('GET',STREAM,{query:{sessionId:run.res.body.sessionId}});h.tick(3100);await settle();
 assert.equal(stream.events().filter(e=>e.eventType==='deep.delta').map(e=>e.content).join(''),expected);
});
