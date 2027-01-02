// Bounded independent job tick. No browser proof, no raw chat, no automatic
// retry of running/unknown jobs. Operator freezes/registers a synthetic batch
// before the scheduled run. Provider owner remains the real budget guard.
const S='ef_quiz_account_dev';
const id=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[0-9a-f]{12}$/.test(x);
const purposes=['memory_extract','mode_path_analysis'];
export function createDerivedJobList({enabled=false,environment,transaction,authorizeWorker}={}){
 if(enabled!==true||environment!=='DEV')return async()=>[];
 if(![transaction,authorizeWorker].every(f=>typeof f==='function'))throw TypeError('trusted worker job list required');
 return async function list(proof,{maxJobs=2}={}){
  if(!Number.isSafeInteger(maxJobs)||maxJobs<1||maxJobs>10)return [];
  try{return await transaction(async tx=>{
   const jobs=[];
   for(const purpose of purposes){
    const a=await authorizeWorker(tx,proof,purpose);if(!a)continue;
    const table=S+(purpose==='memory_extract'?'.memory_job':'.pattern_analysis_job'),status=purpose==='memory_extract'?'state':'status';
    // Only jobs with every exact source authorized in this experiment. No raw
    // fields or personal profile are returned; claim rechecks current state.
    const {rows}=await tx.query(`SELECT j.job_id FROM ${table} j WHERE j.account_id=$1 AND j.${status}='queued'
       AND cardinality(j.source_turn_ids)>0 AND cardinality(j.source_turn_ids)=(SELECT count(*) FROM ${S}.derived_authorized_fictional_source q WHERE q.account_id=j.account_id AND q.purpose=$2 AND q.permission_epoch=$3 AND q.experiment_id=$4 AND q.turn_id=ANY(j.source_turn_ids))
       ORDER BY j.base_revision,(SELECT min(q.position) FROM ${S}.derived_authorized_fictional_source q WHERE q.account_id=j.account_id AND q.purpose=$2 AND q.permission_epoch=$3 AND q.experiment_id=$4 AND q.turn_id=ANY(j.source_turn_ids)),j.job_id LIMIT $5`,[a.account_id,purpose,a.source_permission_epoch,a.experiment_id,maxJobs]);
    if(rows.some(r=>!id(r.job_id)))return [];
    // Interleave purposes so a large memory batch doesn't starve pattern jobs.
    jobs.push(rows.map(r=>({job_id:r.job_id,purpose})));
   }
   const result=[];for(let i=0;i<maxJobs;i++)for(const x of jobs)if(x[i]&&result.length<maxJobs)result.push(x[i]);return result;
  });}catch{return [];}
 };
}
export function createDerivedWorkerScheduler({enabled=false,environment,sweep,listJobs,run,verifyOwnerReady,approveJob=async()=>true,maxJobsPerTick=2,maxSweepBatches=3}={}){
 if(enabled!==true||environment!=='DEV')return async()=>({status:'disabled'});
 if(![sweep,listJobs,run,verifyOwnerReady,approveJob].every(f=>typeof f==='function')||!Number.isSafeInteger(maxJobsPerTick)||maxJobsPerTick<1||maxJobsPerTick>10||!Number.isSafeInteger(maxSweepBatches)||maxSweepBatches<1||maxSweepBatches>10)throw TypeError('trusted scheduler required');
 let active=false;
 return async function tick(proof,{signal}={}){
  if(active||signal?.aborted)return {status:'busy'};active=true;
  try{
   // Scan the exact approved-source set, starting at zero each bounded tick.
   // Dedup makes recovery safe and later registration isn't lost by a cursor.
   let cursor=0,scanned=0;
   for(let n=0;n<maxSweepBatches;n++){
    if(signal?.aborted)return {status:'cancelled',scanned};
    const r=await sweep(proof,{after:cursor});
    if(r?.status!=='complete')return {status:'admission_'+(r?.status??'failed'),scanned};
    scanned+=r.processed;cursor=r.cursor;
    if(!r.has_more)break;
    if(n===maxSweepBatches-1)return {status:'batch_limit',scanned,processed:0}; // explicit scope split, no silent starvation
   }
   if(signal?.aborted)return {status:'cancelled',scanned};
   if(await verifyOwnerReady()!==true)return {status:'owner_not_ready',scanned,processed:0};
   const jobs=await listJobs(proof,{maxJobs:maxJobsPerTick});
   if(!Array.isArray(jobs)||jobs.length>maxJobsPerTick||jobs.some(j=>!id(j.job_id)||!purposes.includes(j.purpose)))return {status:'invalid_jobs',scanned};
   const outcomes=[];for(const j of jobs){
    if(signal?.aborted||await verifyOwnerReady()!==true)break;
    if(await approveJob(proof,j)!==true)continue;
    const r=await run(proof,{...j,signal});
    outcomes.push({purpose:j.purpose,status:typeof r?.status==='string'&&/^[a-z_]{1,40}$/.test(r.status)?r.status:'failed'});
    if(['limited','unknown_attempt','denied'].includes(r?.status))break; // no further spend after explicit budget/uncertain evidence
   }
   return {status:'complete',scanned,processed:outcomes.length,outcomes};
  }catch{return {status:'failed'};}finally{active=false;}
 };
}
