import assert from 'node:assert/strict';
import test from 'node:test';
import {body,harness,providerResponse,settle,START,STREAM} from './devEphemeralHarness.mjs';
const open='其实我有点想弄明白，刚才为什么那么快就把屏幕扣过去。你就挑一个小地方问问我。';
const closed='嗯，一下想不起来，这段先别追问了。对了，帮我写句提醒，今晚买牛奶。';
const good='屏幕刚一亮，你那时先注意到什么？想不起来也没关系。';
const push='你先说说屏幕亮时心里闪过的第一个念头。';
async function run(fixtures){
 let cursor=0,afterRequestId,devConversationId;
 const h=await harness({now:1796997600000,sharedQaBudget:true,realValidator:true,provider:async()=>providerResponse({text:fixtures[cursor++][1]})});
 const out=[];
 for(const [i,[message]] of fixtures.entries()){
  const requestId=h.now()+'_permission_withdrawal_'+i;
  const r=await h.request('POST',START,{input:body({requestId,message,devFreeformQa:true,...(i?{afterRequestId,devConversationId}:{})})});await settle();assert.equal(r.res.statusCode,200);
  const requestHistory=JSON.parse(h.providerRequests.at(-1).options.body).messages.filter(x=>x.role==='assistant').map(x=>x.content);
  const stream=await h.request('GET',STREAM,{query:{sessionId:r.res.body.sessionId}});h.tick(3100);await settle();
  out.push({visible:stream.events().filter(e=>e.eventType==='deep.delta').map(e=>e.content).join(''),requestHistory});
  afterRequestId=requestId;devConversationId=r.res.body.devConversationId;
 }
 return out;
}
test('a reply with no question mark cannot press a withdrawn topic or enter next request history',async()=>{
 const o=await run([[open,good],[closed,push],['牛奶买到了，帮我写句放冰箱的提醒。','记得把牛奶放进冰箱。']]);
 assert.equal(o[0].visible,good);
 assert.equal(o[1].visible,'我听到了。');
 assert.deepEqual(o[2].requestHistory,[good,'我听到了。']);
 assert.equal(o[2].visible,'记得把牛奶放进冰箱。');
});
for(const [name,u,r,e] of [
 ['new task receives an actual reminder',closed,'今晚买牛奶。','今晚买牛奶。'],
 ['ordinary response can note the boundary and give the new reminder',closed,'那段先放下。今晚记得买牛奶。','那段先放下。今晚记得买牛奶。'],
 ['optional wording does not excuse continued pursuit',closed,'如果你愿意，先聊聊你把手机扣过去时的感受。','我听到了。'],
 ['quote of refusal does not become current user refusal','她说“这段先别追问了”，我只是转述。','你先说说手机屏幕亮起来时的感受。','你先说说手机屏幕亮起来时的感受。'],
 ['acknowledging boundary without repeating it as a demand',closed,'不用说清当时是什么感受。今晚记得买牛奶。','不用说清当时是什么感受。今晚记得买牛奶。'],
 ['first person explicitly withdraws','我先不聊这个了。','请告诉我你当时在想什么。','我听到了。'],
]) test(name,async()=>assert.equal((await run([[u,r]]))[0].visible,e));
