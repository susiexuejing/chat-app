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

test('optional durable history writes only a completed reply to its bound thread; storage failure does not fake or retry a reply',async()=>{
 const storage=[],sends=[];
 const db={query:async(sql)=>({rows:[sql.includes('p.capture_enabled')?{capture_enabled:false}:{id:owner}]})};
 const history={list:async()=>({status:'history',items:[]}),
   async append(...args){storage.push(args);if(storage.length===2)throw Error('unavailable');return {status:'stored'};}};
 const candidate=composeGenericAccountConversation({enabled:true,environment:'DEV',db,history,
   verifyStorage:async()=>true,transaction:async()=>assert.fail('unexpected path write'),
   sendWithSharedBudget:async p=>{
      sends.push(p.requestId);
      return sends.length===1?{choices:[]}:{choices:[{finish_reason:'stop',message:{role:'assistant',content:'  嗯。\n'}}]};
   },
 });
 const old=async()=>({http:404});
 await candidate.bindGenericStanding({baseStore,dispatchStanding:old,bindStore:async()=>old,resolveExistingSession:async()=>fixture});
 const account=candidate.accountConversation;
 assert.deepEqual(await account(fixture,'latest',{}),{status:'latest',thread:null});
 const {conversation}=await account(fixture,'start',{previous:null});
 assert.deepEqual(storage,[]);
 const input={conversation,requestId:randomUUID(),text:'今天天气不错。',consent:false};
 assert.equal((await account(fixture,'send',input)).status,'try-again');
 assert.deepEqual(storage,[]);
 const good={...input,requestId:randomUUID()};
 assert.equal((await account(fixture,'send',good)).reply,'  嗯。\n');
 assert.deepEqual(storage,[[owner,conversation,{requestId:good.requestId,userText:good.text,assistantText:'  嗯。\n'}]]);
 await account(fixture,'shown',{conversation,requestId:good.requestId});
 const withoutStorage=await account(fixture,'send',{...input,requestId:randomUUID()});
 assert.equal(withoutStorage.reply,'  嗯。\n');
 assert.equal(withoutStorage.historyStatus,'not-saved');
 assert.equal(sends.length,3);
});

test('resume uses only the stored account-owned thread and exact displayed boundary without calling the provider',async()=>{
 const thread=randomUUID(), req=randomUUID(), otherOwner=randomUUID();
 const newLogin={browserDigest:'c'.repeat(64),sessionDigest:'d'.repeat(64)};
 const outsider={browserDigest:'e'.repeat(64),sessionDigest:'f'.repeat(64)};
 const prior={requestId:req,userText:'傍晚去散步了。',reply:'走了多久？'};
 const sends=[];
 const db={query:async(sql,[browser,session])=>{
   const id=(browser===newLogin.browserDigest&&session===newLogin.sessionDigest)?owner:
        (browser===outsider.browserDigest&&session===outsider.sessionDigest)?otherOwner:null;
   return {rows:!id?[]:[sql.includes('p.capture_enabled')?{capture_enabled:false}:{id}]};
 }};
 const candidate=composeGenericAccountConversation({enabled:true,environment:'DEV',db,verifyStorage:async()=>true,
   history:{recent:async(id,key)=>id===owner&&key===thread?{status:'ready',rows:[prior]}:{status:'not-current'},
     append:async()=>({status:'stored'})},
   transaction:async()=>assert.fail('unexpected path mutation'),
   sendWithSharedBudget:async p=>{
     sends.push(p.history);
     return {choices:[{finish_reason:'stop',message:{role:'assistant',content:'走了十分钟。'}}]};
   },
 });
 const old=async()=>({http:404});
 await candidate.bindGenericStanding({baseStore,dispatchStanding:old,bindStore:async()=>old,resolveExistingSession:async()=>newLogin});
 const account=candidate.accountConversation;
 assert.equal((await account(outsider,'resume',{conversation:thread,through:req})).status,'not-current');
 assert.equal((await account(newLogin,'resume',{conversation:thread,through:randomUUID()})).status,'not-current');
 assert.deepEqual(sends,[]);
 assert.deepEqual(await account(newLogin,'resume',{conversation:thread,through:req}),{status:'ready',conversation:thread});
 assert.deepEqual(sends,[]);
 const turn={conversation:thread,requestId:randomUUID(),text:'十分钟。',consent:false};
 assert.equal((await account(outsider,'send',turn)).status,'not-current');
 assert.equal((await account(newLogin,'send',turn)).status,'complete');
 assert.deepEqual(sends,[[{role:'user',content:prior.userText},{role:'assistant',content:prior.reply}]]);
});

test('late reply persists to its original admitted thread after start; new chat and outsider do not inherit it',async()=>{
 const otherLogin={browserDigest:'c'.repeat(64),sessionDigest:'d'.repeat(64)}, otherOwner=randomUUID();
 const db={query:async(sql,[browser])=>({rows:[sql.includes('p.capture_enabled')?{capture_enabled:false}:
   {id:browser===fixture.browserDigest?owner:otherOwner}]})};
 let releaseReply, startedReply;
 const firstReplyEntered=new Promise(resolve=>{startedReply=resolve;});
 const held=new Promise(resolve=>{releaseReply=resolve;});
 const samples=[],stored=[];
 const candidate=composeGenericAccountConversation({enabled:true,environment:'DEV',db,
   verifyStorage:async()=>true,transaction:async()=>assert.fail('unexpected path write'),
   history:{append:async(...args)=>{stored.push(args);return {status:'stored'};},
     recent:async()=>({status:'not-current'})},
   sendWithSharedBudget:async p=>{
     samples.push({thread:p.scope.thread,history:p.history});const position=samples.length;
     if(position===1){startedReply();await held;}
     return {choices:[{finish_reason:'stop',message:{role:'assistant',content:position===1?'原来的回复。':'新的回复。'}}]};
   },
 });
 const old=async()=>({http:404});
 await candidate.bindGenericStanding({baseStore,dispatchStanding:old,bindStore:async()=>old,resolveExistingSession:async()=>fixture});
 const account=candidate.accountConversation;
 const first=(await account(fixture,'start',{previous:null})).conversation;
 const one={conversation:first,requestId:randomUUID(),text:'旧对话先发。',consent:false};
 const pending=account(fixture,'send',one);
 await firstReplyEntered;
 assert.equal((await account(otherLogin,'send',one)).status,'not-current');
 assert.equal((await account(fixture,'send',{...one,requestId:randomUUID()})).status,'not-current');
 const second=(await account(fixture,'start',{previous:first})).conversation;
 assert.notEqual(first,second);
 const next={conversation:second,requestId:randomUUID(),text:'新对话先完成。',consent:false};
 assert.equal((await account(fixture,'send',next)).reply,'新的回复。');
 releaseReply();
 assert.equal((await pending).reply,'原来的回复。');
 assert.deepEqual(samples,[{thread:first,history:[]},{thread:second,history:[]}]);
 assert.deepEqual(stored.map(([acct,thread,row])=>[acct,thread,row.requestId,row.assistantText]),[
   [owner,second,next.requestId,'新的回复。'],[owner,first,one.requestId,'原来的回复。'],
 ]);
});

test('draft title is attached to first successful write, never creates an empty history entry',async()=>{
 const outsider={browserDigest:'c'.repeat(64),sessionDigest:'d'.repeat(64)};
 const otherOwner=randomUUID(), persisted=[];
 const db={query:async(sql,[browser])=>({rows:[sql.includes('p.capture_enabled')?{capture_enabled:false}:
   {id:browser===fixture.browserDigest?owner:otherOwner}]})};
 const candidate=composeGenericAccountConversation({enabled:true,environment:'DEV',db,
   verifyStorage:async()=>true,transaction:async()=>assert.fail('no path mutation'),
   history:{rename:async()=>({status:'not-current'}),
     list:async()=>({status:'history',items:[...persisted]}),append:async(...args)=>{persisted.push(args);return {status:'stored'};}},
   sendWithSharedBudget:async()=>({choices:[{finish_reason:'stop',message:{role:'assistant',content:'嗯。'}}]}),
 });
 const old=async()=>({http:404});
 await candidate.bindGenericStanding({baseStore,dispatchStanding:old,bindStore:async()=>old,resolveExistingSession:async()=>fixture});
 const account=candidate.accountConversation;
 const blank=(await account(fixture,'start',{previous:null})).conversation;
 assert.equal((await account(outsider,'rename',{conversation:blank,title:'不应看到'})).status,'not-current');
 assert.deepEqual(await account(fixture,'rename',{conversation:blank,title:' 散步日记 '}),{status:'renamed',conversation:blank,title:'散步日记'});
 assert.deepEqual(await account(fixture,'latest',{}),{status:'latest',thread:null});
 assert.equal((await account(fixture,'send',{conversation:blank,requestId:randomUUID(),text:'今天走了一会儿。',consent:false})).status,'complete');
 assert.equal(persisted.length,1);
 assert.equal(persisted[0][2].defaultTitle,'散步日记');
});
