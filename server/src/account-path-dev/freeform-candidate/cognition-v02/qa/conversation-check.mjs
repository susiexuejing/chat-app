import {PGlite} from '@electric-sql/pglite';import {readFile} from 'node:fs/promises';import assert from 'node:assert/strict';
import {createCognitionStorePg} from '../cognitionStorePg.mjs';import {createCognitionConversationTurn} from '../cognitionConversationTurn.mjs';import {createChatHistoryPg} from '../../chatHistoryPg.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),A=id(1),C=id(2),db=new PGlite(),S='ef_quiz_account_dev';
await db.exec('CREATE SCHEMA ef_quiz_account_dev; CREATE TABLE ef_quiz_account_dev.account(id uuid PRIMARY KEY)');await db.query('INSERT INTO ef_quiz_account_dev.account VALUES($1)',[A]);
for(const p of ['../../chat-history.postgres.candidate.sql','../cognition-state.candidate.sql'])await db.exec(await readFile(new URL(p,import.meta.url),'utf8'));
const store=createCognitionStorePg({transaction:f=>db.transaction(f),authorize:async(tx,a,c)=>a===A&&c===C?{account_id:A,conversation_id:C,permission_epoch:0,allow_create:true}:null,validatePatch:async()=>[],validateResponse:async({providerResult})=>providerResult,validateControl:async()=>false,
 appendHistoryTx:(tx,a,c,x)=>createChatHistoryPg({db:tx,transaction:f=>f(tx)}).append(a,c,x)});
let calls=0,n=100,acked=0,receiptCount=0,unknown=false;
const turn=createCognitionConversationTurn({enabled:true,environment:'DEV',store,resolveExperiment:async(a,c)=>a===A&&c===C?{variant:'B'}:null,
 assembleContext:async()=>({history:[],context:{revision:0}}),orchestrate:async()=>{calls++;return unknown?{status:'unknown_attempt',receipts:[{}]}:calls===1?{status:'invalid_response',receipts:[{}]}:{status:'validated_candidate',validated:{answer_text:'本地fixture回复'},receipts:[{}]}},
 onProviderReceipts:async({receipts})=>{receiptCount+=receipts.length},onCommitted:async()=>{acked++},newId:()=>id(++n)});
const first={requestId:id(10),text:'虚构原话',consent:false};
assert.equal((await turn(A,C,first)).status,'try-again');assert.equal(calls,1);
assert.equal((await turn(A,C,first)).status,'try-again');assert.equal(calls,1);
assert.equal((await turn(A,C,{...first,requestId:id(11),retryOfRequestId:first.requestId,text:'不同文本'})).status,'not-current');assert.equal(calls,1);
const retry={...first,requestId:id(12),retryOfRequestId:first.requestId};const r=await turn(A,C,retry);assert.equal(r.status,'complete');assert.equal(r.requestId,retry.requestId);assert.equal(calls,2);
assert.equal((await db.query('SELECT count(*)::int n FROM '+S+'.chat_logical_turn')).rows[0].n,1);
assert.equal((await db.query('SELECT count(*)::int n FROM '+S+'.chat_turn_attempt')).rows[0].n,2);
assert.equal((await db.query('SELECT count(*)::int n FROM '+S+'.chat_history_turn')).rows[0].n,1);
assert.equal((await turn(A,C,retry)).reply,'本地fixture回复');assert.equal(calls,2);
console.log('PASS actual DB adapter: failed preserved input, explicit UI logical retry, one history row, no re-send on recovery');
assert.equal((await turn(id(3),C,first)).status,'not-found');assert.equal(calls,2);
unknown=true;const other={requestId:id(13),text:'未知结果',consent:false};assert.equal((await turn(A,C,other)).status,'try-again');assert.equal(calls,3);
assert.equal((await turn(A,C,{...other,requestId:id(14),retryOfRequestId:other.requestId})).status,'try-again');assert.equal(calls,3);assert.equal(receiptCount,3);assert.equal(acked,2);
console.log('PASS unknown provider attempt not auto replayed, pending status holds; other account rejected');
await db.close();
