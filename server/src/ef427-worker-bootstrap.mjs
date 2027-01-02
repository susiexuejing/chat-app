// DEV-only one-shot/dry worker. Never run as root, ordinary account user, or
// with a provider key. Four local peer-auth roles; no network provider client.
import {Pool} from 'pg';
import {constants as C} from 'node:fs';
import {lstat,open} from 'node:fs/promises';
import {prepareDerivedWorkerRuntime} from './account-path-dev/freeform-candidate/cognition-v02/prepareDerivedWorkerRuntime.mjs';
import {bindStandingDerivedWorkerToOwner} from './account-path-dev/freeform-candidate/cognition-v02/derivedOwnerBindings.mjs';
import {makeFrozenQaReviewer} from './account-path-dev/freeform-candidate/cognition-v02/derivedFrozenQaReview.mjs';
import {createDerivedWorkerAudit} from './account-path-dev/freeform-candidate/cognition-v02/derivedWorkerAudit.mjs';
const id=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[0-9a-f]{12}$/.test(x);
const nat=x=>typeof x==='string'&&/^\d{1,9}$/.test(x)?Number(x):NaN;
function jobs(raw){
 const out=new Map();if(!raw)return out;
 for(const x of raw.split(',')){const [j,p,...extra]=x.split(':');if(extra.length||!id(j)||!['memory_extract','mode_path_analysis'].includes(p)||out.has(j)||out.size>=8)return null;out.set(j,p);}return out;
}
async function manifest(workerGid){
 const path='/run/ef427-dev-worker/manifest.json';let f;
 try{const dir=await lstat('/run/ef427-dev-worker');if(!dir.isDirectory()||dir.uid!==0||dir.gid!==workerGid||(dir.mode&0o027)!==0)return null;
 f=await open(path,C.O_RDONLY|C.O_NOFOLLOW|C.O_NONBLOCK);const s=await f.stat();if(!s.isFile()||s.uid!==0||s.gid!==workerGid||s.nlink!==1||(s.mode&0o027)!==0||s.size>65536)return null;
 return JSON.parse(await f.readFile('utf8'));}catch{return null;}finally{await f?.close().catch(()=>{});}
}
async function main(env=process.env){
 const actual=process.getuid?.(),workerUid=nat(env.EF427_DEV_PRIVATE_WORKER_UID),workerGid=nat(env.EF427_DEV_PRIVATE_WORKER_GID),ownerUid=nat(env.EF399_STANDING_BUDGET_OWNER_UID),accountUid=nat(env.EF399_DEV_PRIVATE_ACCOUNT_UID),sourceEpoch=nat(env.EF427_DEV_WORKER_SOURCE_EPOCH);
 if(env.NODE_ENV!=='development'||env.EF427_DEV_WORKER!=='1'||!actual||actual!==workerUid||process.getgid?.()!==workerGid||![ownerUid,accountUid,workerUid,workerGid,sourceEpoch].every(Number.isSafeInteger)||new Set([ownerUid,accountUid,workerUid]).size!==3||env.DASHSCOPE_API_KEY||env.DASHSCOPE_API_KEY_LIGHT||env.PGPASSWORD||env.PGPASSFILE||!id(env.EF427_DEV_WORKER_ACCOUNT)||!env.EF427_DEV_WORKER_EXPERIMENT)return {status:'disabled'};
 const m=await manifest(workerGid),review=makeFrozenQaReviewer(m),approvedJobs=jobs(env.EF427_DEV_BACKGROUND_JOBS);
 if(!m||!review||!approvedJobs||m.account_id!==env.EF427_DEV_WORKER_ACCOUNT||m.experiment_id!==env.EF427_DEV_WORKER_EXPERIMENT||m.source_permission_epoch!==sourceEpoch)return {status:'manifest_denied'};
 const roles={queue:'ef_derived_queue_qa',dispatch:'ef_derived_dispatch_qa',reader:'ef_derived_model_reader_qa',writer:'ef_derived_result_writer_qa'};
 const pools=Object.fromEntries(Object.entries(roles).map(([name,user])=>[name,new Pool({host:'/run/ef-quiz-postgres-dev',port:55439,database:'ef_quiz_qa_dev',user,max:1,connectionTimeoutMillis:1500,idleTimeoutMillis:1500,allowExitOnIdle:true})]));
 const approveJob=async j=>j.account_id===m.account_id&&j.experiment_id===m.experiment_id&&approvedJobs.get(j.job_id)===j.purpose;
 const recordAudit=createDerivedWorkerAudit({enabled:true,environment:'DEV',workerUid,authorizeAudit:async({claimed})=>approvedJobs.get(claimed.job_id)===claimed.purpose?{approved:true,experiment_id:m.experiment_id}:null});
 try{
  const runtime=await prepareDerivedWorkerRuntime({enabled:true,environment:'DEV',pools,configuredAccount:m.account_id,configuredExperiment:m.experiment_id,configuredSourceEpoch:sourceEpoch,reviewEvidence:review,checkVerifiedTheory:async()=>false,approveJob,recordAudit,minNewTurns:4,maxJobsPerTick:2,
   connectBudgetHandoff:async({resolveWorkerScope})=>bindStandingDerivedWorkerToOwner({enabled:true,environment:'DEV',ownerUid,accountUid,workerUid,workerGid,resolveWorkerScope})});
  if(!runtime.ready)return {status:'not_ready',code:runtime.reason};
  return await runtime.tick();
 }finally{await Promise.all(Object.values(pools).map(p=>p.end().catch(()=>{})));}
}
const out=await main().catch(()=>({status:'failed'}));
console.info(JSON.stringify({event:'ef427.dev.worker',...out}));
if(!['complete','owner_not_ready'].includes(out.status))process.exitCode=1;
