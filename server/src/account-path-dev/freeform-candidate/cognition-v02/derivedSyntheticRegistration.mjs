// Register only exact already-shown synthetic turns from an independently
// approved scenario manifest. No raw reads, no grant creation, no reactivation.
import {randomUUID} from 'node:crypto';
const S='ef_quiz_account_dev';
const id=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][a-f0-9]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(x);
const hash=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const rev=x=>Number.isSafeInteger(x)&&x>=0;
const purposes=['memory_extract','personalize_chat','mode_path_analysis'];
export async function verifyDerivedScopeOperatorStorage(db){
 try{const {rows}=await db.query(`SELECT current_database()='ef_quiz_qa_dev' AND current_user='ef_derived_scope_operator_qa' AND session_user=current_user AND inet_server_addr() IS NULL
 AND has_table_privilege(current_user,'${S}.derived_source_fingerprint','SELECT')
 AND has_column_privilege(current_user,'${S}.derived_fictional_scope','account_id','INSERT')
 AND has_column_privilege(current_user,'${S}.cognition_source','source_ref','INSERT')
 AND NOT has_any_column_privilege(current_user,'${S}.chat_history_turn','SELECT,UPDATE,INSERT')
 AND NOT has_any_column_privilege(current_user,'${S}.chat_logical_turn','SELECT,UPDATE,INSERT')
 AND NOT has_any_column_privilege(current_user,'${S}.memory_grant','INSERT,UPDATE')
 AND NOT has_any_column_privilege(current_user,'${S}.personal_pattern','INSERT,UPDATE')
 AND NOT has_any_column_privilege(current_user,'${S}.derived_fictional_scope','UPDATE')
 AND NOT has_table_privilege(current_user,'${S}.derived_fictional_scope','DELETE,TRUNCATE') AS ready`);
 return rows.length===1&&rows[0].ready===true;}catch{return false;}
}
export function createDerivedSyntheticRegistration({enabled=false,environment,transaction,authorizeManifest,verifyStorage,newId=randomUUID,now=Date.now}={}){
 if(enabled!==true||environment!=='DEV')return async()=>({status:'disabled'});
 if(![transaction,authorizeManifest,verifyStorage,newId,now].every(f=>typeof f==='function'))throw TypeError('operator and manifest authorization required');
 return async function register(proof,trigger){
  if(!trigger||!id(trigger.turn_id)||!id(trigger.conversation_id)||Object.keys(trigger).some(k=>!['turn_id','conversation_id'].includes(k)))return {status:'invalid'};
  try{if(await verifyStorage()!==true)return {status:'denied'};return await transaction(async tx=>{
   const p=await authorizeManifest(tx,proof,trigger);if(!p||p.approved!==true||!id(p.account_id)||p.conversation_id!==trigger.conversation_id||p.turn_id!==trigger.turn_id||!id(p.user_message_id)||!hash(p.user_sha256)||typeof p.experiment_id!=='string'||!p.experiment_id||p.experiment_id.length>120||!rev(p.permission_epoch)||!Array.isArray(p.purposes)||!p.purposes.length||p.purposes.some(x=>!purposes.includes(x))||new Set(p.purposes).size!==p.purposes.length||typeof p.approval_ref!=='string'||!p.approval_ref.trim()||p.approval_ref.length>120||!rev(p.expires_at_ms)||p.expires_at_ms<=now())return {status:'denied'};
   // Lock purpose namespaces in order; matches existing writer/queue readers.
   for(const n of [426,427])if(p.purposes.some(x=>n===(x==='mode_path_analysis'?427:426)))await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,$2))',[p.account_id,n]);
   const latest=await authorizeManifest(tx,proof,trigger);if(JSON.stringify(latest)!==JSON.stringify(p)||p.expires_at_ms<=now())return {status:'denied'};
   const {rows}=await tx.query('SELECT chars FROM '+S+'.derived_source_fingerprint WHERE account_id=$1 AND conversation_id=$2 AND turn_id=$3 AND user_message_id=$4 AND permission_epoch=$5 AND user_sha256=$6',[p.account_id,p.conversation_id,p.turn_id,p.user_message_id,p.permission_epoch,p.user_sha256]);
   const chars=rows[0]?.chars;if(rows.length!==1||!rev(chars)||chars<1||chars>600)return {status:'denied'};
   if((await tx.query('SELECT 1 FROM '+S+'.cognition_source_revocation WHERE account_id=$1 AND message_id=$2 AND span_start<$3 AND span_end>0 LIMIT 1',[p.account_id,p.user_message_id,chars])).rows.length)return {status:'denied'};
   // Do not extend or revive an old approval; even one revoked purpose fails
   // the requested registration without persisting a partial grant.
   for(const purpose of p.purposes){const r=(await tx.query('SELECT experiment_id,expected_user_sha256,permission_epoch::text,approval_ref,extract(epoch FROM expires_at)*1000 AS expires_ms,revoked_at FROM '+S+'.derived_fictional_scope WHERE account_id=$1 AND conversation_id=$2 AND turn_id=$3 AND purpose=$4',[p.account_id,p.conversation_id,p.turn_id,purpose])).rows[0];if(r&&(r.revoked_at!==null||r.experiment_id!==p.experiment_id||r.expected_user_sha256!==p.user_sha256||Number(r.permission_epoch)!==p.permission_epoch||r.approval_ref!==p.approval_ref||Number(r.expires_ms)!==p.expires_at_ms||Number(r.expires_ms)<=now()))return {status:'denied'};}
   const version='u-v1:'+p.user_sha256;
   const existing=(await tx.query('SELECT source_ref,status,quote_hash FROM '+S+'.cognition_source WHERE account_id=$1 AND conversation_id=$2 AND turn_id=$3 AND message_id=$4 AND span_start=0 AND span_end=$5 AND source_version=$6',[p.account_id,p.conversation_id,p.turn_id,p.user_message_id,chars,version])).rows[0];
   if(existing&&(existing.status!=='active'||existing.quote_hash!==p.user_sha256))return {status:'denied'};
   const ref=existing?.source_ref??newId();if(!id(ref))return {status:'invalid'};
   if(!existing)await tx.query("INSERT INTO "+S+".cognition_source(account_id,source_ref,conversation_id,turn_id,message_id,span_start,span_end,source_version,quote_hash,status) VALUES($1,$2,$3,$4,$5,0,$6,$7,$8,'active')",[p.account_id,ref,p.conversation_id,p.turn_id,p.user_message_id,chars,version,p.user_sha256]);
   for(const purpose of p.purposes)await tx.query('INSERT INTO '+S+'.derived_fictional_scope(account_id,conversation_id,turn_id,user_message_id,experiment_id,purpose,expected_user_sha256,permission_epoch,approval_ref,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::timestamptz) ON CONFLICT DO NOTHING',[p.account_id,p.conversation_id,p.turn_id,p.user_message_id,p.experiment_id,purpose,p.user_sha256,p.permission_epoch,p.approval_ref,new Date(p.expires_at_ms).toISOString()]);
   return {status:existing?'already_registered':'registered',source_ref:ref};
  });}catch{return {status:'failed'};}
 };
}
