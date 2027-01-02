// DEV-only read composition using existing verified account/session and exact
// synthetic source registration. No new role, grant, provider call or write.
import {createPersonalMemoryStore} from './personalMemoryStore.mjs';
import {createPersonalMemoryRetrieval} from './personalMemoryRetrieval.mjs';
import {createSourceGate} from './sourceGate.mjs';
import {createDerivedFictionalScope} from './derivedFictionalScope.mjs';
const S='ef_quiz_account_dev';const id=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(x);
const n=x=>Number.isSafeInteger(x)&&x>=0;
const categories=new Set(['life_event','identity_context','role_relationship','communication_preference','value_goal','interest_resource','life_background']);
const termsOk=x=>Array.isArray(x)&&x.length>0&&x.length<=6&&new Set(x).size===x.length&&x.every(t=>typeof t==='string'&&[...t].length>=2&&[...t].length<=60&&t.trim()===t);
const denies=async()=>false;const none=async()=>null;
export async function verifyPersonalMemoryReadStorage(db){
 const tables=['memory_account_state','memory_grant','personal_memory','memory_source','memory_index','memory_tombstone'];
 try{const {rows}=await db.query(`SELECT current_database()='ef_quiz_qa_dev' AND current_user='ef_quiz_account_qa_runtime' AND session_user=current_user AND inet_server_addr() IS NULL
  AND (SELECT count(*) FROM unnest($1::text[]) t WHERE to_regclass('${S}.'||t) IS NOT NULL)=cardinality($1::text[])
  AND (SELECT bool_and(has_table_privilege(current_user,to_regclass('${S}.'||t),'SELECT') AND NOT has_any_column_privilege(current_user,to_regclass('${S}.'||t),'INSERT,UPDATE') AND NOT has_table_privilege(current_user,to_regclass('${S}.'||t),'DELETE,TRUNCATE')) FROM unnest($1::text[]) t)
  AND has_table_privilege(current_user,'${S}.derived_authorized_fictional_source','SELECT') AND NOT has_any_column_privilege(current_user,'${S}.derived_fictional_scope','INSERT,UPDATE') AND NOT has_table_privilege(current_user,'${S}.derived_fictional_scope','DELETE,TRUNCATE') AS ready`,[tables]);return rows.length===1&&rows[0].ready===true;}catch{return false;}
}
// Initial QA-only attention policy: explicit recall intent and verified literal
// fragments from the actual current user message. No diagnosis or Type rules;
// no retrieval for ordinary conversation. Future semantic attention is separate.
const generic=new Set(['你还','记得','还记得','上次','之前','以前','说过','用户','什么','事情','自己','我们','告诉','记忆','一个','这个','那个','怎么','一下','哪些','多少','还是','帮我','可以','请问','曾经','过吗']);
export function resolveLiteralRecallAttention({text,signal}={}){
 if(typeof text!=='string'||signal?.aborted||!/(?:还记得|记不记得|能回忆|我以前说过|我之前提过|我们上次聊过)/u.test(text))return null;
 try{const sg=new Intl.Segmenter('zh-CN',{granularity:'word'});const terms=[];for(const x of sg.segment(text)){const t=x.segment.trim();if(!x.isWordLike||[...t].length<2||[...t].length>16||generic.has(t)||/^\d+$/u.test(t)||terms.includes(t))continue;terms.push(t);if(terms.length===6)break;}return termsOk(terms)?{purpose:'personalize_chat',relevant:true,terms}:null;}catch{return null;}
}
export function createPersonalMemoryReadRuntime({enabled=false,environment,db,transaction,enrollment,resolveRegistry,verifyStorage=verifyPersonalMemoryReadStorage,resolveAttention=resolveLiteralRecallAttention}={}){
 if(enabled!==true||environment!=='DEV'||![transaction,enrollment?.authorize,enrollment?.resolveExperiment,enrollment?.verifyPendingPlan,resolveRegistry,verifyStorage,resolveAttention].every(f=>typeof f==='function'))return undefined;
 const prepared=new WeakMap(),scopeCheck=createDerivedFictionalScope({enabled:true,environment});
 const validTurn=t=>id(t?.conversation_id)&&id(t?.turn_id)&&id(t?.attempt_id)&&n(t.base_revision);
 async function author(tx,proof,turn,terms){
  if(!validTurn(turn)||proof?.conversation!==turn.conversation_id||!termsOk(terms))return null;
  const auth=await enrollment.authorize(tx,proof,turn.conversation_id);if(!auth||!id(auth.account_id)||!n(auth.permission_epoch))return null;
  const a=auth.account_id,cur=(await tx.query(`SELECT t.user_text FROM ${S}.chat_context_state s JOIN ${S}.chat_turn_attempt z ON z.account_id=s.account_id AND z.conversation_id=s.conversation_id AND z.turn_id=s.active_turn_id JOIN ${S}.chat_logical_turn t ON t.account_id=z.account_id AND t.conversation_id=z.conversation_id AND t.turn_id=z.turn_id WHERE s.account_id=$1 AND s.conversation_id=$2 AND s.revision=$3 AND s.permission_epoch=$4 AND s.active_turn_id=$5 AND z.attempt_id=$6 AND z.status='running' AND z.expected_revision=s.revision AND z.permission_epoch=s.permission_epoch`,[a,turn.conversation_id,turn.base_revision,auth.permission_epoch,turn.turn_id,turn.attempt_id])).rows;
  if(cur.length!==1||!terms.every(t=>cur[0].user_text.includes(t)))return null;
  await tx.query('SELECT pg_advisory_xact_lock_shared(hashtextextended($1,426))',[a]);
  const rows=(await tx.query(`SELECT m.revision::text,m.permission_epoch::text,g.grant_id,g.category_scope,g.sensitivity_scope,g.source_scope FROM ${S}.memory_account_state m JOIN ${S}.memory_grant g ON g.account_id=m.account_id WHERE m.account_id=$1 AND m.personalization_enabled=true AND g.purpose='personalize_chat' AND g.status='active' AND g.expires_at>clock_timestamp() LIMIT 2`,[a])).rows;
  const g=rows[0],revision=Number(g?.revision),epoch=Number(g?.permission_epoch);
  if(rows.length!==1||!id(g.grant_id)||!n(revision)||!n(epoch)||!Array.isArray(g.category_scope)||!g.category_scope.length||!g.category_scope.every(c=>categories.has(c))||JSON.stringify(g.sensitivity_scope)!=='["ordinary"]'||!Array.isArray(g.source_scope)||!g.source_scope.length||g.source_scope.length>20||new Set(g.source_scope).size!==g.source_scope.length||!g.source_scope.every(id))return null;
  // Current chat enrollment and prior source approval are independent epochs.
  // Every allowed source must have a live explicit personalization registration.
  const s=(await tx.query(`SELECT c.source_ref,q.experiment_id,q.permission_epoch::text FROM ${S}.cognition_source c JOIN ${S}.derived_authorized_fictional_source q ON q.account_id=c.account_id AND q.conversation_id=c.conversation_id AND q.turn_id=c.turn_id AND q.user_message_id=c.message_id WHERE c.account_id=$1 AND c.source_ref=ANY($2::uuid[]) AND c.status='active' AND q.purpose='personalize_chat' ORDER BY c.source_ref`,[a,g.source_scope])).rows;
  const sourceEpoch=Number(s[0]?.permission_epoch),sourceExperiment=s[0]?.experiment_id;
  if(s.length!==g.source_scope.length||new Set(s.map(x=>x.source_ref)).size!==s.length||!n(sourceEpoch)||typeof sourceExperiment!=='string'||!sourceExperiment||!s.every(x=>Number(x.permission_epoch)===sourceEpoch&&x.experiment_id===sourceExperiment))return null;
  return Object.freeze({account_id:a,conversation_id:turn.conversation_id,permission_epoch:sourceEpoch,experiment_id:sourceExperiment,current_chat_epoch:auth.permission_epoch,grant_id:g.grant_id,memory_revision:revision,memory_epoch:epoch,categories:[...g.category_scope].sort(),source_scope:[...g.source_scope].sort()});
 }
 async function verifyConversation(proof,turn){
  if(!validTurn(turn)||proof?.conversation!==turn.conversation_id||!await verifyStorage(db))return false;
  const scope=await resolveRegistry(proof),exp=await enrollment.resolveExperiment(proof,turn.conversation_id);
  return !!scope&&scope.thread===turn.conversation_id&&scope.owner===exp?.account_id&&await enrollment.verifyPendingPlan(proof,scope,{owner:scope.owner,conversation_id:scope.thread,attempt_id:turn.attempt_id,state_revision:turn.base_revision,permission_epoch:exp.epoch})===true;
 }
 const sourceGate=createSourceGate({authorizePurpose:async(tx,a,p,s)=>p==='personalize_chat'&&a.source_scope.includes(s.source_ref)&&await scopeCheck(tx,a,p,s)===true,authorizeWithdrawal:denies});
 const store=createPersonalMemoryStore({transaction,authorize:async(tx,proof)=>{const p=prepared.get(proof);if(!p)return null;const live=await author(tx,proof,p.turn,p.terms);return JSON.stringify(live)===JSON.stringify(p.auth)?live:null;},validateConsent:none,validateSource:none,validateControl:denies,validateJobSources:denies,checkCurrentSources:(tx,a,refs)=>sourceGate.checkBundle(tx,a,refs,'personalize_chat')});
 const retrieval=createPersonalMemoryRetrieval({enabled:true,environment,memoryStore:{retrieve:(p,q)=>store.retrieve(p,q)},verifyConversation,
 resolveReadPlan:async(proof,turn,attention)=>{if(attention?.purpose!=='personalize_chat'||attention.relevant!==true||!termsOk(attention.terms))return null;const terms=[...attention.terms];let auth;try{auth=await transaction(tx=>author(tx,proof,turn,terms));}catch{return null;}if(!auth)return null;prepared.set(proof,{turn:Object.freeze({...turn}),terms,auth});return {authorized:true,relevant:true,purpose:'personalize_chat',grant_id:auth.grant_id,expected_revision:auth.memory_revision,permission_epoch:auth.memory_epoch,terms,categories:auth.categories};}});
 return Object.freeze({retrieval,resolveAttention});
}
