import test from 'node:test';
import assert from 'node:assert/strict';
import {readGuardedReplyStream as read} from './guardedReplyStream.mjs';
import {readVisibleBailianReply as visible} from './bailianReplyVerdict.mjs';
const f=(x)=>'data: '+JSON.stringify(x)+'\r\n\r\n';
const delta=f({choices:[{delta:{content:'嗯。'},finish_reason:null}]});
const stop=f({choices:[{delta:{content:''},finish_reason:'stop'}]});
const length=f({choices:[{delta:{content:''},finish_reason:'length'}]});
const usage=f({choices:[],usage:{prompt_tokens:42,completion_tokens:2}});
const done='data: [DONE]\r\n\r\n';
const stream=(s)=>new Response(new ReadableStream({start(c){
  const raw=new TextEncoder().encode(s);for(let i=0;i<raw.length;i+=7)c.enqueue(raw.subarray(i,i+7));c.close();
}}));
test('short reply with empty stop plus usage trailer survives arbitrarily split chunks',async()=>{
 const r=await read(stream(delta+stop+usage+done));
 assert.deepEqual(visible(r),{verdict:'complete-visible',reply:'嗯。'});assert.equal(r.usage.prompt_tokens,42);
});
test('same text with length, missing marker, missing stop or refusal stays hidden',async()=>{
 const refused=f({choices:[{delta:{refusal:'blocked'},finish_reason:'stop'}]});
 for(const s of [delta+length+usage+done,delta+stop+usage,delta+done,delta+refused+done])
  assert.equal(visible(await read(stream(s))),null);
});
