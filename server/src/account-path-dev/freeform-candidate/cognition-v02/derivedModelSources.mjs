// Separately authorize the current running job and actual synthetic sources
// both before reading and immediately before a paid dispatch. No provider or
// data writes; caller must implement the existing budget-owner private gate.
const S='ef_quiz_account_dev';
const id=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][a-f0-9]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(x);
const rev=x=>Number.isSafeInteger(x)&&x>=0;
export async function verifyDerivedModelReaderStorage(db){
 if(typeof db?.query!=='function')return false;
 try{const {rows}=await db.query(`SELECT current_database()='ef_quiz_qa_dev' AND current_user='ef_derived_model_reader_qa' AND session_user=current_user AND inet_server_addr() IS NULL
 AND has_table_privilege(current_user,'${S}.derived_model_source','SELECT')
 AND has_table_privilege(current_user,'${S}.derived_running_job','SELECT')
 AND NOT has_any_column_privilege(current_user,'${S}.chat_history_turn','SELECT,INSERT,UPDATE')
 AND NOT has_any_column_privilege(current_user,'${S}.chat_logical_turn','SELECT,INSERT,UPDATE')
 AND NOT has_any_column_privilege(current_user,'${S}.derived_fictional_scope','SELECT,INSERT,UPDATE')
 AND NOT has_any_column_privilege(current_user,'${S}.cognition_source','SELECT,INSERT,UPDATE')
 AND NOT has_any_column_privilege(current_user,'${S}.personal_memory','SELECT,INSERT,UPDATE')
 AND NOT has_any_column_privilege(current_user,'${S}.personal_pattern','SELECT,INSERT,UPDATE')
 AND NOT has_any_column_privilege(current_user,'${S}.memory_job','INSERT,UPDATE')
 AND NOT has_any_column_privilege(current_user,'${S}.pattern_analysis_job','INSERT,UPDATE')
 AND NOT has_table_privilege(current_user,'${S}.memory_job','DELETE,TRUNCATE')
 AND NOT has_table_privilege(current_user,'${S}.pattern_analysis_job','DELETE,TRUNCATE') AS ready`);
 return rows.length===1&&rows[0].ready===true;}catch{return false;}
}
export function makeRunningJobResolver({authorizeWorker}={}){
 if(typeof authorizeWorker!=='function')throw TypeError('independent worker identity required');
 return async function resolve(tx,proof,jobId,purpose){
  const auth=await authorizeWorker(tx,proof,purpose);if(!id(auth?.account_id)||!rev(auth.source_permission_epoch)||typeof auth.experiment_id!=='string'||!auth.experiment_id)return null;
  const {rows}=await tx.query('SELECT account_id,status,base_revision::text,permission_epoch::text,source_permission_epoch::text,source_turn_ids,source_scope,experiment_id FROM '+S+'.derived_running_job WHERE account_id=$1 AND job_id=$2 AND purpose=$3 AND source_permission_epoch=$4 AND experiment_id=$5',[auth.account_id,jobId,purpose,auth.source_permission_epoch,auth.experiment_id]);
  if(rows.length!==1)return null;const r=rows[0];return {...r,base_revision:Number(r.base_revision),permission_epoch:Number(r.permission_epoch),source_permission_epoch:Number(r.source_permission_epoch)};
 };
}
export function createDerivedModelSources({enabled=false,environment,transaction,resolveRunningJob,verifyStorage}={}){
 if(enabled!==true||environment!=='DEV')return Object.freeze({read:async()=>null,verify:async()=>false});
 if(![transaction,resolveRunningJob,verifyStorage].every(x=>typeof x==='function'))throw TypeError('independent scope required');
 const issued=new WeakMap();
 async function read(proof,jobId,purpose,signal){
  if(!id(jobId)||!['memory_extract','mode_path_analysis'].includes(purpose)||signal?.aborted)return null;
  try{if(await verifyStorage()!==true)return null;return await transaction(async tx=>{
   const a=await resolveRunningJob(tx,proof,jobId,purpose);
   if(!a||a.status!=='running'||typeof a.experiment_id!=='string'||!a.experiment_id||!id(a.account_id)||!rev(a.source_permission_epoch)||!rev(a.base_revision)||!rev(a.permission_epoch)||!Array.isArray(a.source_turn_ids)||!a.source_turn_ids.length||a.source_turn_ids.length>(purpose==='memory_extract'?4:8)||!a.source_turn_ids.every(id)||new Set(a.source_turn_ids).size!==a.source_turn_ids.length)return null;
   await tx.query('SELECT pg_advisory_xact_lock_shared(hashtextextended($1,$2))',[a.account_id,purpose==='memory_extract'?426:427]);
   const b=await resolveRunningJob(tx,proof,jobId,purpose);if(JSON.stringify(a)!==JSON.stringify(b)||signal?.aborted)return null;
   const {rows}=await tx.query('SELECT turn_id,source_ref,source_version,quote_hash,quote,discussion_date FROM '+S+'.derived_model_source WHERE account_id=$1 AND purpose=$2 AND permission_epoch=$3 AND turn_id=ANY($4::uuid[]) AND experiment_id=$5 ORDER BY position',[a.account_id,purpose,a.source_permission_epoch,a.source_turn_ids,a.experiment_id]);
   if(rows.length!==a.source_turn_ids.length||new Set(rows.map(r=>r.turn_id)).size!==rows.length||!a.source_turn_ids.every(i=>rows.some(r=>r.turn_id===i))||signal?.aborted)return null;
   if(a.source_scope!=null&&(!Array.isArray(a.source_scope)||rows.some(r=>!a.source_scope.includes(r.source_ref))))return null;
   const sources=rows.map(({turn_id:_turn,...source})=>({...source,role:'user',verified:true}));
   return {a,sources};});}catch{return null;}
 }
 return Object.freeze({
  async read({proof,job_id,purpose,signal}={}){const r=await read(proof,job_id,purpose,signal);if(!r)return null;const receipt=Object.freeze({});issued.set(receipt,{job_id,purpose,scopeJson:JSON.stringify(r.a),sourceJson:JSON.stringify(r.sources)});return {sources:Object.freeze(r.sources.map(x=>Object.freeze({...x}))),receipt};},
  async verify({proof,job_id,purpose,receipt,signal}={}){const previous=receipt&&issued.get(receipt);if(!previous||previous.job_id!==job_id||previous.purpose!==purpose)return false;const r=await read(proof,job_id,purpose,signal);return !!r&&JSON.stringify(r.a)===previous.scopeJson&&JSON.stringify(r.sources)===previous.sourceJson;}
 });
}
