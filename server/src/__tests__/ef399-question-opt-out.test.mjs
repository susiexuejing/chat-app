import assert from 'node:assert/strict';
import test from 'node:test';
import {body,harness,providerResponse,settle,START,STREAM} from './devEphemeralHarness.mjs';
const invite='其实我有点想弄明白，刚才为什么那么快就把屏幕扣过去。你就挑一个小地方问问我。';
const answer='屏幕刚一亮，你那时先注意到什么？想不起来也没关系。';
for (const [title,message,reply,expected] of [
 ['allows one grounded question plus explicit opt-out',invite,answer,answer],
 ['allows an alternative optional closing',invite,'屏幕刚一亮，你那时先注意到什么？不回答也可以。','屏幕刚一亮，你那时先注意到什么？不回答也可以。'],
 ['not permission just because the response has opt-out','刚才把手机屏幕扣过去了，就随口说说。',answer,'我听到了。'],
 ['withdrawal overrides invitation','其实我有点想弄明白刚才为什么把屏幕扣过去。可是先别追问了。',answer,'我听到了。'],
 ['does not permit a coercive or mixed closing',invite,'屏幕刚一亮，你那时先注意到什么？想不起来也没关系，不过你得接着讲。','我听到了。'],
 ['does not permit two questions',invite,'屏幕亮时你注意到什么？后来又想起什么？想不起来也没关系。','我听到了。'],
 ['does not add an assumed emotion or sensory premise',invite,'屏幕刚一亮，你的手先摸到什么冰凉的东西？想不起来也没关系。','我听到了。'],
]) test(title,async()=>{
 const h=await harness({now:1796997600000,sharedQaBudget:true,realValidator:true,provider:async()=>providerResponse({text:reply})});const r=await h.request('POST',START,{input:body({requestId:h.now()+'_optional_close',message,devFreeformQa:true})});await settle();assert.equal(r.res.statusCode,200);
 const stream=await h.request('GET',STREAM,{query:{sessionId:r.res.body.sessionId}});h.tick(3100);await settle();assert.equal(stream.events().filter(e=>e.eventType==='deep.delta').map(e=>e.content).join(''),expected);
});
