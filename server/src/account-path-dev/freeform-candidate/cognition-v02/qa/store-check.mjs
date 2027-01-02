import {PGlite} from '@electric-sql/pglite';import {readFile} from 'node:fs/promises';import assert from 'node:assert/strict';
import {createCognitionStorePg} from '../cognitionStorePg.mjs';
import {createChatHistoryPg} from '../../chatHistoryPg.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const A=id(1),B=id(2),C=id(3),T=id(4),R=id(5),M=id(6),X=id(7),Y=id(8),Z=id(9);
const db=new PGlite();const schema='ef_quiz_account_dev';
const query=(q,args=[])=>db.query(q,args);
await db.exec('CREATE SCHEMA ef_quiz_account_dev; CREATE TABLE ef_quiz_account_dev.account(id uuid PRIMARY KEY)');
await query('INSERT INTO ef_quiz_account_dev.account VALUES($1),($2)',[A,B]);
await db.exec(await readFile(new URL('../../chat-history.postgres.candidate.sql',import.meta.url),'utf8'));
await db.exec(await readFile(new URL('../cognition-state.candidate.sql',import.meta.url),'utf8'));
let epoch=0;let failProjection=false;let validOp=true;let validReply=true;
const store=createCognitionStorePg({transaction:fn=>db.transaction(fn),
 authorize:async(tx,proof,conversation)=>(proof===A||proof==='permission-adapter')?{account_id:A,conversation_id:conversation,permission_epoch:epoch,allow_create:proof===A,allow_epoch_reconcile:proof==='permission-adapter'}:proof===B?{account_id:B,conversation_id:conversation,permission_epoch:epoch,allow_create:true}:null,
 validatePatch:async({proposal})=>validOp?proposal:null,
 validateResponse:async({providerResult})=>validReply?{answer_text:providerResult}:null,
 validateControl:async({control})=>control==='explicit trusted user cancellation',
 appendHistoryTx:async(tx,owner,conversation,payload)=>{
  const h=createChatHistoryPg({db:tx, transaction:fn=>fn(tx)});
  const stored=await h.append(owner,conversation,payload);
  if(failProjection)throw Error('fixture rollback after history insertion');
  return stored;
 }});
const inp={turn_id:T,request_id:R,user_message_id:M,user_text:'我今天在图书馆',expected_revision:0};
assert.equal((await store.accept(null,C,inp)).status,'denied');
let r=await store.accept(A,C,inp);assert.equal(r.status,'accepted');assert.equal(r.revision,1);
const historyCount=async()=>(await query('SELECT count(*)::int n FROM '+schema+'.chat_history_thread')).rows[0].n;
assert.equal(await historyCount(),0);assert.equal((await store.read(B,C)).status,'not_current');assert.equal((await store.readTurn(B,C,R)).status,'not_current');console.log('PASS 1 authenticated draft accepts without empty visible history; B cannot read');
assert.equal((await store.accept(A,C,inp)).status,'already_accepted');assert.equal((await store.accept(A,C,{...inp,user_text:'different'})).status,'conflict');console.log('PASS 2 duplicate request and content conflict');
const k={turn_id:T,attempt_id:X,expected_revision:1};
assert.equal((await store.begin(A,C,{...k,manual_retry:false})).status,'started');assert.equal((await store.begin(A,C,{...k,attempt_id:Y,manual_retry:false})).status,'retry_not_authorized');console.log('PASS 3 sole attempt and explicit retry enforcement');
const op={op:'add_user_report',op_id:id(10),scope:'current_conversation',source_message_id:M,source_quote:'我今天在图书馆',fact_id:id(11),value:'我今天在图书馆'};
validOp=false;assert.equal((await store.patch(A,C,k,[op])).status,'invalid_patch');validOp=true;
assert.equal((await store.patch(A,C,k,[{...op,value:'虚构情绪'}])).status,'invalid_patch');
r=await store.patch(A,C,k,[op]);assert.equal(r.status,'applied');assert.equal(r.revision,2);
assert.equal((await store.read(A,C)).context.facts[0].text,'我今天在图书馆');
assert.equal((await store.patch(A,C,{...k,expected_revision:2},[op])).status,'invalid_patch');console.log('PASS 4 source verification and single-transaction persisted state/op revision');
assert.equal((await store.commit(A,C,{...k,assistant_message_id:Z},'迟到回复')).status,'stale');console.log('PASS 5 stale revision cannot commit');
const k2={...k,expected_revision:2};
validReply=false;assert.equal((await store.commit(A,C,{...k2,assistant_message_id:Z},'测试回复')).status,'invalid_response');validReply=true;
r=await store.fail(A,C,k2);assert.equal(r.status,'failed');assert.equal(r.revision,3);assert.equal(await historyCount(),0);assert.equal((await store.readTurn(A,C,R)).canRetry,true);
assert.equal((await store.begin(A,C,{...k2,attempt_id:Y,expected_revision:3,manual_retry:false})).status,'retry_not_authorized');
assert.equal((await store.begin(A,C,{...k2,attempt_id:Y,expected_revision:3,manual_retry:true})).status,'started');
const k3={...k2,attempt_id:Y,expected_revision:3,assistant_message_id:Z};
assert.equal((await store.commit(A,C,{...k2,expected_revision:3,assistant_message_id:Z},'迟到')).status,'stale');console.log('PASS 6 failed input retained; manual retry separate; invalid response/old attempt denied');
failProjection=true;r=await store.commit(A,C,k3,'真实测试字串（非模型）');assert.equal(r.status,'storage_failed');assert.equal(await historyCount(),0);
const t=(await query('SELECT status FROM '+schema+'.chat_logical_turn WHERE turn_id=$1',[T])).rows[0];assert.equal(t.status,'failed');assert.equal((await store.readTurn(A,C,R)).turn_status,'pending');assert.equal((await store.readTurn(A,C,R)).canRetry,false);
failProjection=false;console.log('PASS 7 actual existing history projection rolled back atomically after synthetic injected storage error');
r=await store.commit(A,C,k3,'真实测试字串（非模型）');assert.equal(r.status,'committed');assert.equal(await historyCount(),1);
assert.equal((await query('SELECT count(*)::int n FROM '+schema+'.chat_history_turn')).rows[0].n,1);
r=await store.commit(A,C,k3,'different');assert.equal(r.status,'already_committed');assert.equal(r.answer_text,'真实测试字串（非模型）');assert.equal((await store.readTurn(A,C,R)).answer_text,'真实测试字串（非模型）');assert.equal((await store.readTurn(A,C,R)).canRetry,false);
assert.equal((await query('SELECT count(*)::int n FROM '+schema+'.chat_history_turn')).rows[0].n,1);
console.log('PASS 8 same transaction existing history append once, idempotent readback');
epoch=1;assert.equal((await store.read(A,C)).status,'denied');assert.equal((await store.commit(A,C,k3,'旧epoch')).status,'denied');console.log('PASS 9 epoch change rejects old access/commit');
assert.equal((await store.reconcileEpoch(A,C)).status,'denied');r=await store.reconcileEpoch('permission-adapter',C);assert.equal(r.status,'reconciled');assert.deepEqual((await store.read(A,C)).context.facts,[]);assert.equal((await store.readTurn(A,C,R)).answer_text,'真实测试字串（非模型）');console.log('PASS 10 trusted epoch reconcile clears derived facts while preserving separately authorized history');
const t2=id(20),a2=id(21);r=await store.accept(A,C,{turn_id:t2,request_id:id(22),user_message_id:id(23),user_text:'我要发新消息',expected_revision:r.revision});
const q2={turn_id:t2,attempt_id:a2,expected_revision:r.revision};assert.equal((await store.begin(A,C,{...q2,manual_retry:false})).status,'started');
assert.equal((await store.cancel(A,C,q2,'model says stop')).status,'denied');
assert.equal((await store.cancel(A,C,q2,'explicit trusted user cancellation')).status,'cancelled');
assert.equal((await store.commit(A,C,{...q2,assistant_message_id:id(24)},'迟到')).status,'stale');
assert.equal((await store.readTurn(A,C,id(22))).turn_status,'cancelled');console.log('PASS 11 only validated explicit cancellation permits interruption and invalidates late attempt');
await db.close();
