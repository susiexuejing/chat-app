import assert from 'node:assert/strict'; import test from 'node:test'; import {body,harness,providerResponse,settle,START,STREAM} from './devEphemeralHarness.mjs';
const intro='坐公交回家那会儿，手机亮了一下，我下意识把它翻过去了。也没啥事，我就想随口说说。';
const open='其实我有点想弄明白，刚才为什么那么快就把屏幕扣过去。你就挑一个小地方问问我。';
const single='如果你愿意，可以只想一想把屏幕扣过去前，最先注意到的是什么？';
const first='手机刚一亮，你就把它翻过去了。就随口说说也行。';
const close='嗯，一下想不起来，这段先别追问了。对了，帮我写句提醒，今晚买牛奶。';
const switchAway='啊我想起来了，今晚还得买牛奶。帮我写句提醒吧。';
async function run(fixtures){
 let cursor=0,previous;const h=await harness({now:1796997600000,sharedQaBudget:true,realValidator:true,provider:async()=>providerResponse({text:fixtures[cursor++][1]})});const out=[];
 for(const [i,[message,reply]] of fixtures.entries()){
  const requestId=h.now()+'_soft_consent_'+i;
  const p=await h.request('POST',START,{input:body({requestId,message,devFreeformQa:true,...(previous?{devConversationId:previous.res.body.devConversationId,afterRequestId:previous.req.body.requestId}:{})})});
  await settle();assert.equal(p.res.statusCode,200);
  const stream=await h.request('GET',STREAM,{query:{sessionId:p.res.body.sessionId}});h.tick(3100);await settle();
  out.push({visible:stream.events().filter(e=>e.eventType==='deep.delta').map(e=>e.content).join(''),explicit:h.calls.filter(x=>x.name==='validator').at(-1)?.args[0]?.devExplicitOptionalQuestion});previous=p;
 }
 return out;
}
test('natural positive permission is recognized and a single grounded optional follow-up can stay visible',async()=>{
 const a=await run([[intro,first],[open,single],[close,'今晚记得买牛奶。']]);assert.equal(a[0].visible,first);assert.equal(a[1].explicit,true);assert.equal(a[1].visible,single);assert.equal(a[2].visible,'今晚记得买牛奶。');assert.equal(a[2].explicit,false);
});
for(const [what,last] of [['explicit withdrawal',close],['natural change without answering',switchAway]])test(what+' never carries previous permission forward',async()=>{
 const a=await run([[intro,first],[open,single],[last,'如果你愿意，你把屏幕扣过去时在想什么？']]);assert.equal(a[2].explicit,false);assert.doesNotMatch(a[2].visible,/扣过去|[？?]/);
});
test('two optional questions are not exposed after an explicit invite',async()=>{
 const a=await run([[intro,first],[open,'如果你愿意，你把屏幕扣过去前看见了什么？你拿着手机时在想什么？']]);assert.equal(a[1].explicit,true);assert.doesNotMatch(a[1].visible,/[？?]/);
});
for(const input of ['我有点想看看，刚上映的电影。','其实我有点想弄明白，刚刚那一下是怎么回事。但先不聊了。']) test('does not infer permission from '+input, async()=>{const r=await run([[input,'如果你愿意，现在最想弄明白的是哪一件事？']]);assert.equal(r[0].explicit,false);assert.doesNotMatch(r[0].visible,/[？?]/);});

