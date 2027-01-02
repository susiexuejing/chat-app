import test from 'node:test';import assert from 'node:assert/strict';
import client from '../../../../../client/features/account-freeform-candidate/accountFreeformClient.js';
import composerModule from '../../../../../client/features/account-freeform-candidate/accountComposer.js';
import {createAccountConversationBoundary} from '../accountConversationBoundary.mjs';
import {createDevPathTransport} from '../overlay/pathTransport.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),C=id(1),scope={owner:'fixture-a',session:'s',thread:C};const proof={verified:true},origin='https://dev.douhaoyu.cn';
function setup(enable,clientFlag=enable){
 let observed=[],sent=[],states=[],n=100;
 const boundary=createAccountConversationBoundary({enabled:true,enableCognitionRetry:enable,resolveCognitionContract:async()=>enable?'cognition-v02':null,registry:{begin:()=>C,resolve:(_account,c)=>c===C?scope:null},
 resolveAccount:async p=>p===proof?scope:null,acknowledge:async()=>true,turn:async(_p,i)=>{observed.push(i);return observed.length===1?{status:'try-again'}:{status:'complete',requestId:i.requestId,reply:'本地fixture回复'};}});
 const transport=createDevPathTransport({enabled:true,enableAccountTurn:true,enableCognitionRetry:enable,accountConversation:boundary,
 resolveExistingSession:async()=>proof,authorizeFixtureAccount:async()=>true,store:{listPaths:async()=>[],editNote:async()=>null,unlinkObservation:async()=>null}});
 const request=async(url,init)=>{
   sent.push(JSON.parse(init.body));const r=await transport({method:init.method,url,headers:{host:'dev.douhaoyu.cn',origin,'content-type':'application/json',cookie:'fixture-cookie'},rawBody:init.body,signal:init.signal},true);
   return {ok:r.http===200,status:r.http,json:async()=>r.body};
 };
 const send=client.createAccountFreeformClient({enabled:true,environment:'DEV',origin,threadAware:true,cognitionRetryEnabled:clientFlag,request});
 const composer=composerModule.createAccountComposer({send,newId:()=>id(++n),update:s=>states.push(s),cognitionRetryEnabled:()=>send.cognitionRetryEnabled===true});
 return {send,composer,observed,sent,states,transport};
}
test('actual composer/client/backend boundary: one user bubble, explicit retry refers original logical ID',async()=>{
 const s=setup(true);assert.equal(await s.send.startConversation(),true);
 s.composer.edit('虚构用户原话');await s.composer.submit(false);
 assert.equal(s.states.at(-1).outgoing.status,'failed');const original=s.observed[0].requestId;
 await s.composer.retry();
 assert.equal(s.observed[1].retryOfRequestId,original);assert.notEqual(s.observed[1].requestId,original);
 assert.equal(s.states.at(-1).messages.length,1);assert.equal(s.states.at(-1).messages[0].id,original);
});
test('legacy default leaves exact payload unchanged and rejects injected retry field',async()=>{
 const s=setup(false);await s.send.startConversation();s.composer.edit('旧聊天');await s.composer.submit(false);await s.composer.retry();
 assert.equal('retryOfRequestId' in s.observed[1],false);
 const r=await s.transport({method:'POST',url:'/ceshi/api/auth/v1/chat-path/turn',headers:{host:'dev.douhaoyu.cn',origin,'content-type':'application/json',cookie:'fixture-cookie'},rawBody:JSON.stringify({conversation:C,text:'x',requestId:id(90),retryOfRequestId:id(91),consent:false})},true);
 assert.equal(r.http,400);
});

test('client build flag alone does not negotiate new retry contract on normal account',async()=>{const s=setup(false,true);assert.equal(s.send.cognitionRetryEnabled,false);await s.send.startConversation();assert.equal(s.send.cognitionRetryEnabled,false);s.composer.edit('旧聊天正常');await s.composer.submit(false);await s.composer.retry();assert.equal('retryOfRequestId' in s.observed[1],false);});

test('shown recovery requires independent exact resume negotiation; ordinary readonly or missing flag cannot activate',async()=>{
 for(const [flag,cognition,recovery,expected] of [[true,true,true,true],[false,true,true,false],[true,true,false,false],[true,false,true,false]]){
  const send=client.createAccountFreeformClient({enabled:true,environment:'DEV',origin,threadAware:true,cognitionRetryEnabled:flag,
   request:async(_url,init)=>{const body=JSON.parse(init.body);assert.equal(body.operation,'resume');return {ok:true,status:200,json:async()=>({status:'ready',conversation:C,...(cognition?{cognitionContract:'cognition-v02'}:{}),...(recovery?{derivedReceiptContract:'shown-recovery-v1'}:{})})};}});
  assert.notEqual(send.derivedReceiptRecoveryEnabled,true);
  assert.equal((await send.history.resume(C,id(99))).status,'ready');
  assert.equal(send.derivedReceiptRecoveryEnabled===true,expected);
 }
});
