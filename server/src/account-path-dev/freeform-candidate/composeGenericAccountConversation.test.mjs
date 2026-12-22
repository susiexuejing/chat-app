import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {composeGenericAccountConversation} from './composeGenericAccountConversation.mjs';

const fixture={browserDigest:'a'.repeat(64),sessionDigest:'b'.repeat(64)};
const owner='1d650e1a-36ee-4ce1-8d34-9f714c4568bd';
const baseStore={listPaths:async()=>({status:'signed-in',records:[]}),editNote:async()=>({status:'not-current'}),unlinkObservation:async()=>({status:'not-current'})};

test('generic DEV transport uses one injected sender and only displayed history even when capture is off',async()=>{
 let authorized=true;
 const db={query:async(sql,[browser,session])=>{
   if(!authorized||browser!==fixture.browserDigest||session!==fixture.sessionDigest)return {rows:[]};
   if(sql.includes('p.capture_enabled'))return {rows:[{capture_enabled:false}]};
   assert.match(sql,/chat_path_fixture_account/);
   return {rows:[{id:owner}]};
 }};
 const sends=[];
 const candidate=composeGenericAccountConversation({enabled:true,environment:'DEV',db,
   verifyStorage:async()=>true,
   transaction:async()=>{throw new Error('no write for chat-only');},
   sendWithSharedBudget:async p=>{
     sends.push({history:p.history,requestId:p.requestId});
     return {choices:[{finish_reason:'stop',message:{role:'assistant',content:'我在。'}}]};
   },
 });
 const old=async()=>({http:404});
 assert.equal((await candidate.bindGenericStanding({baseStore,dispatchStanding:old,bindStore:async()=>old,resolveExistingSession:async()=>fixture})).ready,true);
 const account=candidate.accountConversation;
 const start=await account(fixture,'start',{previous:null});
 assert.equal(start.status,'ready');
 assert.equal(sends.length,0);
 const conversation=start.conversation;
 const first={conversation,requestId:randomUUID(),text:'今天忙得忘了吃午饭。',consent:false};
 assert.equal((await account(fixture,'send',first)).reply,'我在。');
 assert.deepEqual(sends[0].history,[]);
 assert.equal((await account(fixture,'shown',{conversation,requestId:first.requestId})).status,'shown');
 const second={conversation,requestId:randomUUID(),text:'现在没事了。',consent:false};
 assert.equal((await account(fixture,'send',second)).status,'complete');
 assert.deepEqual(sends[1].history,[{role:'user',content:first.text},{role:'assistant',content:'我在。'}]);
 const fresh=await account(fixture,'start',{previous:conversation});
 assert.equal(fresh.status,'ready');
 assert.equal((await account(fixture,'send',{...first,requestId:randomUUID()})).status,'not-current');
 assert.equal((await account(fixture,'send',{...first,conversation:fresh.conversation,requestId:randomUUID()})).status,'complete');
 assert.deepEqual(sends[2].history,[]);
 authorized=false;
 assert.equal((await account(fixture,'send',{...first,conversation:fresh.conversation,requestId:randomUUID()})).status,'login-required');
 assert.equal(sends.length,3);
});
test('disabled or unready generic channel cannot dispatch a paid turn',async()=>{
 const db={query:async()=>({rows:[{id:owner}]})};
 const deps={enabled:true,db,verifyStorage:async()=>false,transaction:async()=>{},sendWithSharedBudget:async()=>assert.fail('unexpected test transport call')};
 assert.equal(composeGenericAccountConversation({...deps,environment:'PROD'}),undefined);
 const candidate=composeGenericAccountConversation({...deps,environment:'DEV'});
 const old=async()=>({http:404});
 assert.equal((await candidate.bindGenericStanding({baseStore,dispatchStanding:old,bindStore:async()=>old,resolveExistingSession:async()=>fixture})).ready,false);
 const started=await candidate.accountConversation(fixture,'start',{previous:null});
 assert.equal((await candidate.accountConversation(fixture,'send',{conversation:started.conversation,requestId:randomUUID(),text:'测试。',consent:false})).status,'login-required');
});
