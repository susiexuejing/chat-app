// DEV-only permission/readiness contract. Enrollment DB READ is separate from
// legacy path-capture preference, and there is no automatic insert/enrollment.
import { createCognitionIdentityGate } from './cognitionIdentityGate.candidate.mjs';
const S='ef_quiz_account_dev';const names=['cognition_enrollment','chat_context_state','chat_logical_turn','chat_turn_attempt','chat_context_op','cognition_source','cognition_source_revocation','cognition_source_cleanup'];
const check=`SELECT current_database()='ef_quiz_qa_dev' AND current_user='ef_quiz_account_qa_runtime' AND session_user=current_user AND inet_server_addr() IS NULL
  AND (SELECT count(*) FROM unnest($1::text[]) AS name WHERE pg_catalog.to_regclass('ef_quiz_account_dev.' || name) IS NOT NULL)=cardinality($1::text[])
  AND (SELECT bool_and(pg_catalog.has_table_privilege(current_user,pg_catalog.to_regclass('ef_quiz_account_dev.' || name),'SELECT'))
        FROM unnest($1::text[]) AS name)
  AND NOT pg_catalog.has_table_privilege(current_user,pg_catalog.to_regclass('ef_quiz_account_dev.cognition_enrollment'),'INSERT,UPDATE,DELETE,TRUNCATE')
  AND (SELECT bool_and(pg_catalog.has_table_privilege(current_user,pg_catalog.to_regclass('ef_quiz_account_dev.' || name),'INSERT') AND NOT pg_catalog.has_table_privilege(current_user,pg_catalog.to_regclass('ef_quiz_account_dev.' || name),'DELETE,TRUNCATE')) FROM unnest($1::text[]) AS name WHERE name<>'cognition_enrollment')
  AND pg_catalog.has_column_privilege(current_user,pg_catalog.to_regclass('ef_quiz_account_dev.chat_context_state'),'revision','UPDATE')
  AND pg_catalog.has_column_privilege(current_user,pg_catalog.to_regclass('ef_quiz_account_dev.chat_logical_turn'),'status','UPDATE')
  AND pg_catalog.has_column_privilege(current_user,pg_catalog.to_regclass('ef_quiz_account_dev.chat_turn_attempt'),'status','UPDATE')
  AND NOT pg_catalog.has_column_privilege(current_user,pg_catalog.to_regclass('ef_quiz_account_dev.chat_logical_turn'),'user_text','UPDATE')
  AND NOT pg_catalog.has_column_privilege(current_user,pg_catalog.to_regclass('ef_quiz_account_dev.chat_context_state'),'account_id','UPDATE') AS ready`;
export async function verifyCognitionStorage(db){
 if(typeof db?.query!=='function')return false;
 try{const r=await db.query(check,[names]);return r.rows?.length===1&&r.rows[0].ready===true;}catch{return false;}
}
export async function readCognitionEnrollment(tx,account){
 // SELECT-only runtime cannot use FOR SHARE; both authorization reader and
 // independently authorized enrollment writer must use this transaction lock.
 await tx.query('SELECT pg_advisory_xact_lock_shared(hashtextextended($1,424))',[account]);
 const {rows}=await tx.query(`SELECT epoch::text,variant,experiment_id,current_context_enabled FROM ${S}.cognition_enrollment WHERE account_id=$1 AND enabled=true AND current_context_enabled=true AND expires_at>clock_timestamp()`,[account]);
 const r=rows[0];if(rows.length!==1||!Number.isSafeInteger(Number(r.epoch))||!['A','B'].includes(r.variant)||typeof r.experiment_id!=='string'||!r.experiment_id)return null;
 return {epoch:Number(r.epoch),variant:r.variant,experiment_id:r.experiment_id,current_context_enabled:r.current_context_enabled};
}
export function makeCognitionEnrollGate({enabled=false,environment,resolveRegistry,transaction}={}){
 if(enabled!==true||environment!=='DEV'||typeof resolveRegistry!=='function'||typeof transaction!=='function')return undefined;
 const authorize=createCognitionIdentityGate({enabled:true,environment,resolveRegistry,readPermission:readCognitionEnrollment});
 return Object.freeze({
  authorize,
  async resolveExperiment(proof,conversation){
   return transaction(async tx=>{
    const auth=await authorize(tx,proof,conversation);if(!auth)return null;
    const enrolled=await readCognitionEnrollment(tx,auth.account_id);
    return enrolled?.epoch===auth.permission_epoch?{...enrolled,account_id:auth.account_id,conversation_id:conversation}:null;
   });
  },
  async verifyPendingPlan(proof,scope,plan,signal){
   if(signal?.aborted||!scope||!plan||scope.owner!==plan.owner||scope.thread!==plan.conversation_id)return false;
   return transaction(async tx=>{
    const auth=await authorize(tx,proof,scope.thread);
    if(!auth||auth.account_id!==scope.owner||auth.permission_epoch!==plan.permission_epoch||signal?.aborted)return false;
    const {rows}=await tx.query(`SELECT 1 FROM ${S}.chat_context_state s JOIN ${S}.chat_turn_attempt a ON a.account_id=s.account_id AND a.conversation_id=s.conversation_id AND a.turn_id=s.active_turn_id WHERE s.account_id=$1 AND s.conversation_id=$2 AND s.revision=$3 AND s.permission_epoch=$4 AND a.attempt_id=$5 AND a.status='running' AND a.expected_revision=s.revision AND a.permission_epoch=s.permission_epoch`,[auth.account_id,scope.thread,plan.state_revision,plan.permission_epoch,plan.attempt_id]);
    return rows.length===1&&!signal?.aborted;
   });
  }
 });
}
