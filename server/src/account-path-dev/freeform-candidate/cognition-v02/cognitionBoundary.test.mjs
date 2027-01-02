import test from 'node:test';import assert from 'node:assert/strict';
import {createState,acceptTurn,beginAttempt,finishFailure,applyUserPatch,commitAnswer,cancelAttempt,invalidatePermission} from './cognitionBoundary.mjs';
const A={account_id:'A',conversation_id:'C1',permission_epoch:0};const B={...A,account_id:'B'};const C={...A,conversation_id:'C2'};
const accept=(s,t='t1',r='r1',msg='m1',text='我昨天在图书馆')=>acceptTurn(s,A,{turn_id:t,request_id:r,user_message_id:msg,text,expected_revision:s.revision});
const begin=(s,t='t1',a='a1',retry=false)=>beginAttempt(s,A,{turn_id:t,attempt_id:a,manual_retry:retry,expected_revision:s.revision});
const key=(s,t='t1',a='a1')=>({turn_id:t,attempt_id:a,expected_revision:s.revision});
const commit=(s,t='t1',a='a1')=>commitAnswer(s,A,{...key(s,t,a),assistant_message_id:'ans-'+t,answer_text:'知道了',validation_result:'valid'});
const fresh=()=>begin(accept(createState(A)).state).state;
test('owner/thread/epoch boundaries fail before data mutation',()=>{
 const s=createState(A);
 for(const auth of [B,C,{...A,permission_epoch:1}]){
  assert.equal(acceptTurn(s,auth,{turn_id:'t',request_id:'r',user_message_id:'m',text:'x',expected_revision:0}).status,'denied');
  assert.equal(beginAttempt(s,auth,{}).status,'denied');
 }
 assert.equal(s.revision,0);
});
test('same request is idempotent; different text conflicts; no mutation of original',()=>{
 const s=createState(A);const r=accept(s);
 assert.equal(r.status,'accepted');assert.equal(s.turns.length,0);
 assert.equal(accept(r.state,'t1','r1','m1').status,'already_accepted');
 assert.equal(accept(r.state,'t1','r1','m1','别的消息').status,'conflict');
});
test('failed request retains one user turn and retry uses new attempt only',()=>{
 let s=fresh();const old=key(s);
 s=finishFailure(s,A,old).state;
 assert.equal(s.turns[0].text,'我昨天在图书馆');assert.equal(s.turns.length,1);
 assert.equal(begin(s,'t1','a2',false).status,'retry_not_authorized');
 s=begin(s,'t1','a2',true).state;
 assert.equal(s.attempts.length,2);
 assert.equal(commitAnswer(s,A,{...old,assistant_message_id:'old',answer_text:'迟到',validation_result:'valid'}).status,'stale');
 s=commit(s,'t1','a2').state;
 assert.equal(s.turns[0].status,'committed');assert.equal(s.turns.length,1);
 assert.equal(commit(s,'t1','a2').status,'already_committed');
});
test('invalid or unverified patch rejects atomically; no invented facts',()=>{
 const s=fresh();const good={op:'add_user_report',op_id:'o1',scope:'current_conversation',source_message_id:'m1',source_quote:'我昨天在图书馆',fact_id:'f1',value:'我昨天在图书馆'};
 const bad={...good,op_id:'o2',fact_id:'f2',value:'工作很焦虑'};
 assert.equal(applyUserPatch(s,A,key(s),[good,bad]).status,'invalid_patch');
 assert.equal(s.facts.length,0);
 assert.equal(applyUserPatch(s,A,key(s),[{...good,scope:'global'}]).status,'invalid_patch');
 assert.equal(applyUserPatch(s,A,key(s),[{...good,source_message_id:'m-other'}]).status,'invalid_patch');
});
test('correction and topic stop in same patch apply together; old meaning suppressed',()=>{
 let s=fresh();let patch=[{op:'add_user_report',op_id:'o1',scope:'current_conversation',source_message_id:'m1',source_quote:'我昨天在图书馆',fact_id:'f1',value:'我昨天在图书馆'},
 {op:'set_topic',op_id:'o2',scope:'current_conversation',source_message_id:'m1',source_quote:'我昨天在图书馆',topic_id:'topic1',summary:'图书馆经历'}];
 s=applyUserPatch(s,A,key(s),patch).state;s=commit(s).state;
 s=accept(s,'t2','r2','m2','我说错了，是前天在图书馆。别再聊这件事。').state;s=begin(s,'t2','a2').state;
 patch=[{op:'correct_fact',op_id:'o3',scope:'current_conversation',source_message_id:'m2',source_quote:'是前天在图书馆',fact_id:'f2',target_ref:'f1',value:'前天在图书馆'},
 {op:'close_topic',op_id:'o4',scope:'current_conversation',source_message_id:'m2',source_quote:'别再聊这件事',target_ref:'topic1'},
 {op:'add_constraint',op_id:'o5',scope:'current_conversation',source_message_id:'m2',source_quote:'别再聊这件事',constraint_id:'c1',kind:'stop_topic',scope_ref:'topic1'}];
 const previous=key(s,'t2','a2');s=applyUserPatch(s,A,previous,patch).state;
 assert.equal(s.facts[0].status,'superseded');assert.equal(s.facts[1].text,'前天在图书馆');assert.equal(s.topic_id,null);assert.deepEqual(s.suppressed_refs,['topic1']);
 assert.equal(commitAnswer(s,A,{...previous,assistant_message_id:'late',answer_text:'旧话',validation_result:'valid'}).status,'stale');
 assert.equal(commit(s,'t2','a2').status,'committed');
});
test('control cancellation and revoked permission invalidate previous attempt',()=>{
 let s=fresh();const k=key(s);
 assert.equal(cancelAttempt(s,A,{...k,validated_control:false}).status,'stale');
 const c=cancelAttempt(s,A,{...k,validated_control:true}).state;
 assert.equal(c.turns[0].status,'cancelled');assert.equal(commit(c).status,'stale');
 const v=invalidatePermission(s,A,1).state;
 assert.equal(commit(v).status,'denied');assert.equal(v.attempts[0].status,'cancelled');
});
test('commit requires validated response; parallel equal or new attempt rejected',()=>{
 const s=fresh();assert.equal(begin(s).status,'already_started');
 assert.equal(accept(s,'t2','r2','m2','新消息').status,'in_flight');
 assert.equal(commitAnswer(s,A,{...key(s),assistant_message_id:'reply',answer_text:'有内容',validation_result:'invalid'}).status,'invalid_response');
});
test('same operation cannot be replayed under new version; exact source span remains required',()=>{
 let s=fresh();
 const o={op:'set_goal',op_id:'one',scope:'current_conversation',source_message_id:'m1',source_quote:'昨天在图书馆',value:'讨论图书馆'};
 let r=applyUserPatch(s,A,key(s),[o]);assert.equal(r.status,'applied');s=r.state;
 assert.equal(applyUserPatch(s,A,key(s),[o]).status,'invalid_patch');
 assert.equal(applyUserPatch(s,A,key(s),[{...o,op_id:'two',source_quote:'昨天去公园'}]).status,'invalid_patch');
});
test('same accepted ID with stale version safe only for exact own request; new request rejected',()=>{
 let s=accept(createState(A)).state;
 const duplicate={turn_id:'t1',request_id:'r1',user_message_id:'m1',text:'我昨天在图书馆',expected_revision:0};
 assert.equal(acceptTurn(s,A,duplicate).status,'already_accepted');
 assert.equal(acceptTurn(s,A,{...duplicate,request_id:'r2',turn_id:'t2',user_message_id:'m2'}).status,'stale');
});
