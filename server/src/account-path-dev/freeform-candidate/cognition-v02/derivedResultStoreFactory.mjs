// Adapter to existing reviewed stores, created for one transaction only.
// Source/meaning approval is issued independently; default deny every other
// store action. No browser route receives this privileged writer object.
import {createDerivedWorkerSourceGate} from './derivedWorkerSourceGate.mjs';
import {createDerivedSourceValidators} from './derivedSourceValidators.mjs';
import {createPersonalMemoryStore} from './personalMemoryStore.mjs';
import {createPatternPathStore} from './patternPathStore.mjs';
const S='ef_quiz_account_dev';
const id=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][a-f0-9]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(x);
const deny=async()=>false,none=async()=>null;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export async function verifyDerivedResultWriterStorage(db){
 if(typeof db?.query!=='function')return false;
 try{const {rows}=await db.query(`SELECT current_database()='ef_quiz_qa_dev' AND current_user='ef_derived_result_writer_qa' AND session_user=current_user AND inet_server_addr() IS NULL
 AND has_table_privilege(current_user,'${S}.derived_model_source','SELECT')
 AND has_table_privilege(current_user,'${S}.derived_running_job','SELECT')
 AND NOT has_any_column_privilege(current_user,'${S}.chat_history_turn','SELECT,UPDATE,INSERT')
 AND NOT has_any_column_privilege(current_user,'${S}.chat_logical_turn','SELECT,UPDATE,INSERT')
 AND NOT has_any_column_privilege(current_user,'${S}.derived_fictional_scope','SELECT,UPDATE,INSERT')
 AND NOT has_any_column_privilege(current_user,'${S}.memory_grant','UPDATE,INSERT')
 AND NOT has_column_privilege(current_user,'${S}.memory_account_state','personalization_enabled','UPDATE')
 AND NOT has_column_privilege(current_user,'${S}.memory_account_state','permission_epoch','UPDATE')
 AND NOT has_column_privilege(current_user,'${S}.pattern_analysis_state','analysis_enabled','UPDATE')
 AND NOT has_column_privilege(current_user,'${S}.pattern_analysis_state','permission_epoch','UPDATE')
 AND NOT has_column_privilege(current_user,'${S}.personal_pattern','user_named','UPDATE')
 AND NOT has_column_privilege(current_user,'${S}.personal_pattern','user_state','UPDATE')
 AND has_table_privilege(current_user,'${S}.personal_memory','INSERT')
 AND has_table_privilege(current_user,'${S}.personal_pattern','INSERT')
 AND EXISTS(SELECT 1 FROM pg_catalog.pg_trigger WHERE tgrelid='${S}.personal_pattern'::regclass AND tgname='derived_result_preserve_user_pattern' AND tgenabled='O' AND NOT tgisinternal) AS ready`);
 return rows.length===1&&rows[0].ready===true;}catch{return false;}
}
export function makeDerivedResultStoreFactory({enabled=false,environment,authorizeWriter,checkVerifiedTheory}={}){
 if(enabled!==true||environment!=='DEV')return async()=>null;
 if(![authorizeWriter,checkVerifiedTheory].every(f=>typeof f==='function'))throw TypeError('trusted scoped writer/theory review required');
 const gate=createDerivedWorkerSourceGate({enabled:true,environment});
 return async function makeStores(tx,material){
  if(!material?.approved||!id(material.account_id)||!id(material.job_id)||!['memory_extract','mode_path_analysis'].includes(material.purpose))return null;
  // Outer orchestration owns the single real transaction. No savepoint or inner
  // commit: a failed downstream operation throws, rolling back earlier writes.
  const transaction=fn=>fn(tx),authorize=async(t,proof)=>{
   const a=await authorizeWriter(t,proof,material);
   return a?.account_id===material.account_id&&Number.isSafeInteger(a.source_permission_epoch)&&a.source_permission_epoch>=0&&typeof a.experiment_id==='string'&&a.experiment_id?a:null;
  };
  const validators=createDerivedSourceValidators({sourceGate:gate,
   reviewMemory:async(_tx,_auth,{source,proposal})=>material.kind==='memory_candidate'&&source.source_ref===material.proposal?.source_ref&&same(proposal,material.proposal)?material.memory_review:null,
   reviewIncident:async(_tx,_auth,{source,proposal})=>{const r=material.incidents?.find(i=>i.source_ref===source.source_ref);return r&&same(proposal,r.proposal)?r.incident_review:null;}});
  const validatedJobSources=async(t,auth,ids,grant)=>{
   if(!Array.isArray(ids)||!ids.length||ids.length>20||!ids.every(id))return false;
   const {rows}=await t.query('SELECT turn_id,source_ref FROM '+S+'.derived_model_source WHERE account_id=$1 AND purpose=$2 AND permission_epoch=$3 AND turn_id=ANY($4::uuid[]) AND experiment_id=$5',[auth.account_id,material.purpose,auth.source_permission_epoch,ids,auth.experiment_id]);
   return rows.length===ids.length&&new Set(rows.map(r=>r.turn_id)).size===ids.length&&ids.every(x=>rows.some(r=>r.turn_id===x))&&(!grant?.source_scope||rows.every(r=>grant.source_scope.includes(r.source_ref)));
  };
  const verifiedReceipt=async(_tx,auth,job,receipt)=>auth.account_id===material.account_id&&job.job_id===material.job_id&&receipt===material.receipt;
  const theory=async(t,ref)=>Array.isArray(material.proposal?.theories)&&material.proposal.theories.some(x=>same(x,ref))&&await checkVerifiedTheory(t,material,ref)===true;
  return Object.freeze({
   memory:createPersonalMemoryStore({transaction,authorize,validateConsent:none,validateSource:validators.validateMemory,validateControl:deny,validateJobSources:validatedJobSources,checkCurrentSources:validators.checkMemorySources,validateCompletion:verifiedReceipt}),
   pattern:createPatternPathStore({transaction,authorize,validateConsent:deny,validateJob:deny,validateIncident:validators.validateIncident,
    validatePattern:async(_tx,_auth,p)=>{
     const r=material.proposal;if(material.kind!=='pattern_candidate'||!r||!p||!same({name:p.name,description:p.description,uncertainty:p.uncertainty,theories:p.theories},r)||p.support?.length!==material.support.length||p.counter?.length!==material.counter.length)return null;
     return p; // incident IDs created/verified by the same outer transaction
    },checkTheory:theory,checkSources:validators.checkPatternSources,validateControl:deny,validateCompletion:verifiedReceipt})
  });
 };
}
