import {PGlite} from '@electric-sql/pglite';import {readFile} from 'node:fs/promises';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
import {composeGenericAccountConversation} from '../../composeGenericAccountConversation.mjs';import {createChatHistoryPg} from '../../chatHistoryPg.mjs';import {makeRuntimeCognitionFactory} from '../cognitionRuntimeFactory.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),A=id(1),B=id(2),db=new PGlite(),S='ef_quiz_account_dev';
const pa={browserDigest:'a'.repeat(64),sessionDigest:'b'.repeat(64)},pb={browserDigest:'c'.repeat(64),sessionDigest:'d'.repeat(64)};
await db.exec('CREATE SCHEMA ef_quiz_account_dev; CREATE TABLE ef_quiz_account_dev.account(id uuid PRIMARY KEY); CREATE TABLE ef_quiz_account_dev.session(account_id uuid,browser_digest text,token_digest text,expires_at timestamptz); CREATE TABLE ef_quiz_account_dev.chat_path_fixture_account(account_id uuid,expires_at timestamptz); CREATE TABLE ef_quiz_account_dev.chat_path_preference(account_id uuid,capture_enabled boolean)');
for(const [a,p] of [[A,pa],[B,pb]]){await db.query('INSERT INTO '+S+'.account VALUES($1)',[a]);await db.query("INSERT INTO "+S+".session VALUES($1,$2,$3,now()+interval '1 hour')",[a,p.browserDigest,p.sessionDigest]);await db.query("INSERT INTO "+S+".chat_path_fixture_account VALUES($1,now()+interval '1 hour')",[a]);await db.query('INSERT INTO '+S+'.chat_path_preference VALUES($1,false)',[a]);}
for(const p of ['../../chat-history.postgres.candidate.sql','../cognition-state.candidate.sql','../cognition-enrollment.candidate.sql'])await db.exec(await readFile(new URL(p,import.meta.url),'utf8'));
await db.query("INSERT INTO "+S+".cognition_enrollment VALUES($1,true,true,1,'B','fixture',now()+interval '1 hour',now())",[A]);
const transaction=f=>db.transaction(f),history=createChatHistoryPg({db,transaction});let ordinary=0,experiment=0,receipts=0;
const sender=async()=>{ordinary++;return{choices:[{finish_reason:'stop',message:{role:'assistant',content:'旧链路fixture'}}]}};
Object.defineProperty(sender,'sendCognitionPlan',{value:async plan=>{experiment++;assert.equal(plan.scope.owner,A);assert.equal(JSON.parse(plan.body).model,'qwen3.6-plus');return {model:'qwen3.6-plus',id:'fixture-provider-id',choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify({kind:'answer',answer_text:'新链路fixture',answer_source_refs:[],state_patch_proposal:null})}}]}}});
const factory=makeRuntimeCognitionFactory({
 selectContext:async({revision})=>({context:{revision,current_user_ref:'U1',relevant_facts:[],constraints:[]},initialEvidence:[],allowedRetrieval:[]}),
 validatePatch:async()=>[],validateResponse:async({providerResult})=>providerResult,validateControl:async()=>false,
 validateVisibleAndPatch:async({output})=>({answer_text:output.answer_text}),authorizeRetrieval:async()=>null,retrieveEvidence:async()=>[],
 onProviderReceipts:async({receipts:r})=>{receipts+=r.length}
});
const baseStore={listPaths:async()=>({status:'signed-in',records:[]}),editNote:async()=>({status:'not-current'}),unlinkObservation:async()=>({status:'not-current'})};
const candidate=composeGenericAccountConversation({enabled:true,environment:'DEV',db,transaction,history,verifyStorage:async()=>true,enableCognition:true,cognitionFactory:factory,sendWithSharedBudget:sender});
assert.equal(candidate.cognitionReady,true);
const old=async()=>({http:404});assert.equal((await candidate.bindGenericStanding({baseStore,dispatchStanding:old,bindStore:async()=>old,resolveExistingSession:async()=>pa})).ready,true);
const account=candidate.accountConversation;
const a=await account(pa,'start',{previous:null});assert.equal(a.cognitionContract,'cognition-v02');
const b=await account(pb,'start',{previous:null});assert.equal(b.cognitionContract,undefined);
const r1=randomUUID(),r2=randomUUID();
let r=await account(pa,'send',{conversation:a.conversation,requestId:r1,text:'虚构A用户',consent:false});assert.equal(r.reply,'新链路fixture');
assert.equal(await account(pa,'shown',{conversation:a.conversation,requestId:r1}).then(x=>x.status),'shown');
r=await account(pb,'send',{conversation:b.conversation,requestId:r2,text:'虚构B用户',consent:false});assert.equal(r.reply,'旧链路fixture');
assert.equal(ordinary,1);assert.equal(experiment,1);assert.equal(receipts,1);
assert.equal((await db.query('SELECT count(*)::int n FROM '+S+'.chat_history_turn')).rows[0].n,2);
assert.equal((await db.query('SELECT count(*)::int n FROM '+S+'.chat_logical_turn')).rows[0].n,1);
assert.equal((await account(pb,'send',{conversation:a.conversation,requestId:randomUUID(),text:'跨账号',consent:false})).status,'not-current');
console.log('PASS actual existing composition, real SQL enrollment: A negotiated candidate, B ordinary path, one each, existing history preserved, A shown receipt and B isolation');
await db.close();
