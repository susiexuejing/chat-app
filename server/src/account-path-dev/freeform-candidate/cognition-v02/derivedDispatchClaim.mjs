// DEV-only dispatch admission, independent from chat hot path. No raw text,
// model call, budget reservation, consent creation or automatic paid retry.
// Running is a durable ambiguous state after a crash: never claim it again.
const S='ef_quiz_account_dev';
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[0-9a-f]{12}$/.test(x);
const rev=x=>Number.isSafeInteger(x)&&x>=0;
const purposes=new Set(['memory_extract','mode_path_analysis']);
export async function verifyDerivedDispatchStorage(db){
 if(typeof db?.query!=='function')return false;
 try{const {rows}=await db.query(`SELECT current_database()='ef_quiz_qa_dev' AND current_user='ef_derived_dispatch_qa' AND session_user=current_user AND inet_server_addr() IS NULL
 AND has_table_privilege(current_user,'${S}.derived_authorized_fictional_source','SELECT')
 AND NOT has_any_column_privilege(current_user,'${S}.derived_fictional_scope','SELECT,INSERT,UPDATE')
 AND NOT has_any_column_privilege(current_user,'${S}.chat_history_turn','SELECT,INSERT,UPDATE')
 AND NOT has_any_column_privilege(current_user,'${S}.chat_logical_turn','SELECT,INSERT,UPDATE')
 AND NOT has_any_column_privilege(current_user,'${S}.personal_memory','SELECT,INSERT,UPDATE')
 AND NOT has_any_column_privilege(current_user,'${S}.personal_pattern','SELECT,INSERT,UPDATE')
 AND has_column_privilege(current_user,'${S}.memory_job','state','UPDATE')
 AND has_column_privilege(current_user,'${S}.memory_job','base_revision','UPDATE')
 AND has_column_privilege(current_user,'${S}.pattern_analysis_job','status','UPDATE')
 AND has_column_privilege(current_user,'${S}.pattern_analysis_job','base_revision','UPDATE')
 AND NOT has_column_privilege(current_user,'${S}.memory_job','source_turn_ids','UPDATE')
 AND NOT has_column_privilege(current_user,'${S}.pattern_analysis_job','source_turn_ids','UPDATE')
 AND NOT has_any_column_privilege(current_user,'${S}.memory_job','INSERT')
 AND NOT has_any_column_privilege(current_user,'${S}.pattern_analysis_job','INSERT')
 AND NOT has_table_privilege(current_user,'${S}.memory_job','DELETE,TRUNCATE')
 AND NOT has_table_privilege(current_user,'${S}.pattern_analysis_job','DELETE,TRUNCATE') AS ready`);
 return rows.length===1&&rows[0].ready===true;}catch{return false;}
}
export function createDerivedDispatchClaim({enabled=false,environment,transaction,authorizeWorker,verifyStorage}={}){
 if(enabled!==true||environment!=='DEV')return async()=>({status:'disabled'});
 if(![transaction,authorizeWorker,verifyStorage].every(f=>typeof f==='function'))throw TypeError('trusted dispatch admission required');
 return async function claim(proof,input){
  if(!input||!uuid(input.job_id)||!purposes.has(input.purpose)||Object.keys(input).some(k=>!['job_id','purpose'].includes(k)))return {status:'invalid'};
  try{if(await verifyStorage()!==true)return {status:'denied'};
   return await transaction(async tx=>{
    const purpose=input.purpose,mem=purpose==='memory_extract',auth=await authorizeWorker(tx,proof,purpose);
    if(!uuid(auth?.account_id)||!rev(auth.permission_epoch)||typeof auth.experiment_id!=='string'||!auth.experiment_id)return {status:'denied'};
    const a=auth.account_id,table=S+(mem?'.memory_job':'.pattern_analysis_job'),col=mem?'state':'status';
    await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,$2))',[a,mem?426:427]);
    const verified=await authorizeWorker(tx,proof,purpose);
    if(verified?.account_id!==a||verified.permission_epoch!==auth.permission_epoch||verified.experiment_id!==auth.experiment_id)return {status:'denied'};
    const row=(await tx.query('SELECT '+col+' AS status,base_revision::text,permission_epoch::text,source_turn_ids'+(mem?',grant_id':',from_watermark::text,to_watermark::text')+' FROM '+table+' WHERE account_id=$1 AND job_id=$2 FOR UPDATE',[a,input.job_id])).rows[0];
    if(!row)return {status:'denied'};
    if(row.status!=='queued')return {status:'not_queued'};
    const jrev=Number(row.base_revision),epoch=Number(row.permission_epoch),ids=row.source_turn_ids;
    if(!rev(jrev)||!rev(epoch)||!Array.isArray(ids)||!ids.length||ids.length>(mem?20:50)||!ids.every(uuid)||new Set(ids).size!==ids.length)return {status:'invalid'};
    const state=mem?(await tx.query('SELECT s.revision::text,s.permission_epoch::text FROM '+S+".memory_account_state s JOIN "+S+".memory_grant g ON g.account_id=s.account_id WHERE s.account_id=$1 AND g.grant_id=$2 AND g.purpose='memory_extract' AND g.status='active' AND g.permission_epoch=s.permission_epoch AND (g.expires_at IS NULL OR g.expires_at>clock_timestamp()) AND NOT EXISTS (SELECT 1 FROM "+S+".memory_tombstone t WHERE t.account_id=s.account_id AND t.target_kind='personalization')",[a,row.grant_id])).rows[0]:
     (await tx.query('SELECT revision::text,permission_epoch::text,watermark::text FROM '+S+".pattern_analysis_state s WHERE account_id=$1 AND analysis_enabled=true AND NOT EXISTS (SELECT 1 FROM "+S+".pattern_withdrawal t WHERE t.account_id=s.account_id AND t.target_kind='analysis')",[a])).rows[0];
    if(!state||!rev(Number(state.revision))||Number(state.revision)<jrev||Number(state.permission_epoch)!==epoch||!mem&&Number(state.watermark)!==Number(row.from_watermark)){
     await tx.query('UPDATE '+table+' SET '+col+"='stale' WHERE account_id=$1 AND job_id=$2 AND "+col+"='queued'",[a,input.job_id]);
     return {status:'stale'};
    }
    // Only a never-claimed queued job may rebase under the same unchanged
    // consent epoch and (pattern) watermark. Running/unknown attempts never
    // re-enter this path; exact source set is rechecked before the claim.
    const currentRevision=Number(state.revision);

    const sources=(await tx.query('SELECT turn_id FROM '+S+'.derived_authorized_fictional_source WHERE account_id=$1 AND purpose=$2 AND permission_epoch=$3 AND turn_id=ANY($4::uuid[]) AND experiment_id=$5',[a,purpose,auth.permission_epoch,ids,auth.experiment_id])).rows;
    if(sources.length!==ids.length||new Set(sources.map(r=>r.turn_id)).size!==ids.length||!ids.every(i=>sources.some(r=>r.turn_id===i)))return {status:'denied'};
    const claimed=(await tx.query('UPDATE '+table+' SET '+col+"='running',base_revision=$3 WHERE account_id=$1 AND job_id=$2 AND "+col+"='queued' RETURNING job_id",[a,input.job_id,currentRevision])).rows;
    if(claimed.length!==1)return {status:'not_queued'};
    return {status:'claimed',job_id:input.job_id,purpose,base_revision:currentRevision,permission_epoch:epoch,source_turn_ids:[...ids],...(mem?{grant_id:row.grant_id}:{from_watermark:Number(row.from_watermark),to_watermark:Number(row.to_watermark)})};
   });
  }catch{return {status:'failed'};}
 };
}
