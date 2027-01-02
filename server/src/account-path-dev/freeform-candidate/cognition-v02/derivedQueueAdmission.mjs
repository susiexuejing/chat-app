// Background admission only. A caller must supply a separate authorized service
// transaction and source-eligibility verifier. No model calls, data extraction,
// consent creation, or purchase of capacity. Not wired to the live account.
import {createDerivedAdmissionPlanner} from './derivedAdmissionPlanner.mjs';
import {createDerivedJobCoordinator} from './derivedJobCoordinator.mjs';
const S='ef_quiz_account_dev';
const id=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const blocked=()=>({memory:{status:'skipped'},pattern:{status:'skipped'}});
const equalIds=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&[...a].sort().every((id,i)=>id===[...b].sort()[i]);
// Live readiness must be checked with this dedicated local role, never the
// account/owner runtime. The isolated PGlite test separately checks ACLs.
export async function verifyDerivedQueueStorage(db){
 if(typeof db?.query!=='function')return false;
 try{const {rows}=await db.query(`SELECT current_database()='ef_quiz_qa_dev' AND current_user='ef_derived_queue_qa' AND session_user=current_user AND inet_server_addr() IS NULL
 AND has_table_privilege(current_user,'${S}.derived_verified_shown_source','SELECT')
 AND has_table_privilege(current_user,'${S}.derived_authorized_fictional_source','SELECT')
 AND NOT has_any_column_privilege(current_user,'${S}.derived_fictional_scope','SELECT,INSERT,UPDATE')
 AND NOT has_table_privilege(current_user,'${S}.derived_fictional_scope','DELETE,TRUNCATE')
 AND NOT has_any_column_privilege(current_user,'${S}.chat_history_turn','SELECT,UPDATE,INSERT')
 AND NOT has_any_column_privilege(current_user,'${S}.chat_logical_turn','SELECT,UPDATE,INSERT')
 AND NOT has_any_column_privilege(current_user,'${S}.personal_memory','SELECT,UPDATE,INSERT')
 AND NOT has_any_column_privilege(current_user,'${S}.personal_pattern','SELECT,UPDATE,INSERT')
 AND has_column_privilege(current_user,'${S}.memory_job','job_id','INSERT')
 AND has_column_privilege(current_user,'${S}.pattern_analysis_job','job_id','INSERT')
 AND NOT has_any_column_privilege(current_user,'${S}.memory_job','UPDATE')
 AND NOT has_any_column_privilege(current_user,'${S}.pattern_analysis_job','UPDATE')
 AND NOT has_table_privilege(current_user,'${S}.memory_job','DELETE,TRUNCATE')
 AND NOT has_table_privilege(current_user,'${S}.pattern_analysis_job','DELETE,TRUNCATE') AS ready`);
 return rows.length===1&&rows[0].ready===true;}catch{return false;}
}
export function createDerivedQueueAdmission({enabled=false,environment,transaction,authorize,authorizeSource,verifyStorage,minNewTurns=4}={}){
 if(enabled!==true||environment!=='DEV')return async()=>blocked();
 if(![transaction,authorize,authorizeSource,verifyStorage].every(f=>typeof f==='function'))throw TypeError('trusted separate worker required');
 const plannerFor=t=>createDerivedAdmissionPlanner({enabled:true,environment,transaction:t,authorize,authorizeSource,verifiedSourceView:true,approvedSourceView:true});
 return async function admit(proof,trigger){
  if(!trigger||!id(trigger.turn_id)||!id(trigger.conversation_id)||Object.keys(trigger).some(k=>!['turn_id','conversation_id'].includes(k)))return blocked();
  try{if(await verifyStorage()!==true)return blocked();}catch{return blocked();}
  const planner=plannerFor(transaction);
  const scope=await planner.resolveCommittedScope(proof,trigger);if(!scope)return blocked();
  // Recheck exact current grant, receipt, source set and revision in the same
  // transaction as the queue insert. Same lock namespace as the stores.
  const enqueue=purpose=>async(_proof,i)=>transaction(async tx=>{
   const owner=scope.account_id,mem=purpose==='memory_extract';
   await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,$2))',[owner,mem?426:427]);
   const live=await plannerFor(fn=>fn(tx)).readAuthorizedPlan(proof,scope,purpose);
   if(!live||live.account_id!==owner||live.expected_revision!==i.expected_revision||live.permission_epoch!==i.permission_epoch||
     !equalIds(live.source_turn_ids,i.source_turn_ids)||mem&&live.grant_id!==i.grant_id||
     !mem&&(live.from_watermark!==i.from_watermark||live.to_watermark!==i.to_watermark))return {status:'stale'};
   const denied=mem?await tx.query("SELECT 1 FROM "+S+".memory_tombstone WHERE account_id=$1 AND target_kind='personalization' LIMIT 1",[owner]):
     await tx.query("SELECT 1 FROM "+S+".pattern_withdrawal WHERE account_id=$1 AND target_kind='analysis' LIMIT 1",[owner]);
   if(denied.rows.length)return {status:'denied'};
   const table=S+(mem?'.memory_job':'.pattern_analysis_job');
   const old=(await tx.query("SELECT job_id FROM "+table+" WHERE account_id=$1 AND dedup_key=$2",[owner,i.dedup_key])).rows[0];
   if(old)return {status:'duplicate',job_id:old.job_id};
   const inserted=mem?await tx.query("INSERT INTO "+table+"(account_id,job_id,dedup_key,grant_id,base_revision,permission_epoch,source_turn_ids,state) VALUES($1,$2,$3,$4,$5,$6,$7,'queued') ON CONFLICT(account_id,dedup_key) DO NOTHING RETURNING job_id",[owner,i.job_id,i.dedup_key,i.grant_id,i.expected_revision,i.permission_epoch,i.source_turn_ids]):
     await tx.query("INSERT INTO "+table+"(account_id,job_id,dedup_key,base_revision,permission_epoch,from_watermark,to_watermark,source_turn_ids,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,'queued') ON CONFLICT(account_id,dedup_key) DO NOTHING RETURNING job_id",[owner,i.job_id,i.dedup_key,i.expected_revision,i.permission_epoch,i.from_watermark,i.to_watermark,i.source_turn_ids]);
   return inserted.rows[0]?{status:'queued',job_id:inserted.rows[0].job_id}:{status:'conflict'};
  });
  const coordinator=createDerivedJobCoordinator({enabled:true,environment,minNewTurns,
   resolveCommittedScope:planner.resolveCommittedScope,readAuthorizedPlan:planner.readAuthorizedPlan,
   memoryStore:{enqueue:enqueue('memory_extract')},patternStore:{enqueue:enqueue('mode_path_analysis')}});
  return coordinator(proof,trigger);
 };
}
