// Explicit DEV composition of four separate least-privilege local role pools.
// Trust starts with a configured synthetic experiment and private service
// identity. No API endpoint, user account cookie, raw chat or provider key.
import {makeDerivedWorkerAuthority} from './derivedWorkerAuthority.mjs';
import {createDerivedFictionalScope} from './derivedFictionalScope.mjs';
import {createDerivedQueueAdmission,verifyDerivedQueueStorage} from './derivedQueueAdmission.mjs';
import {createDerivedAdmissionSweep} from './derivedAdmissionSweep.mjs';
import {createDerivedDispatchClaim,verifyDerivedDispatchStorage} from './derivedDispatchClaim.mjs';
import {createDerivedModelSources,makeRunningJobResolver,verifyDerivedModelReaderStorage} from './derivedModelSources.mjs';
import {createDerivedModelRunner} from './derivedModelRunner.mjs';
import {makeDerivedResultStoreFactory,verifyDerivedResultWriterStorage} from './derivedResultStoreFactory.mjs';
import {createDerivedReviewedCompletion} from './derivedReviewedCompletion.mjs';
import {createDerivedReviewAuthority} from './derivedReviewAuthority.mjs';
import {createDerivedJobList,createDerivedWorkerScheduler} from './derivedWorkerScheduler.mjs';
const closed=reason=>Object.freeze({ready:false,reason,tick:async()=>({status:'disabled'})});
export function makeLocalRoleTransaction(pool){
 if(typeof pool?.connect!=='function')throw TypeError('dedicated role pool required');
 return async work=>{
  const connection=await pool.connect();
  try{await connection.query('BEGIN');await connection.query("SET LOCAL lock_timeout='450ms'");const value=await work(connection);await connection.query('COMMIT');return value;}
  catch(error){try{await connection.query('ROLLBACK');}catch{}throw error;}finally{connection.release();}
 };
}
export async function prepareDerivedWorkerRuntime({enabled=false,environment,pools,configuredAccount,configuredExperiment,configuredSourceEpoch,connectBudgetHandoff,approveJob,reviewEvidence,checkVerifiedTheory,recordAudit,minNewTurns=4,maxJobsPerTick=2,roleTransactions,roleReadiness}={}){
 if(enabled!==true||environment!=='DEV')return closed('disabled');
 if(![connectBudgetHandoff,approveJob,reviewEvidence,checkVerifiedTheory].every(x=>typeof x==='function'))return closed('missing-trusted-dependencies');
 try{
  // Production caller must use the exact per-role pools and native readiness.
  // Alternate dependencies exist only for isolated fixture tests.
  const names=['queue','dispatch','reader','writer'];
  if(!pools||!names.every(n=>pools[n]&&typeof pools[n].query==='function')||new Set(names.map(n=>pools[n])).size!==4)return closed('separate-roles-required');
  const readiness=roleReadiness??{queue:()=>verifyDerivedQueueStorage(pools.queue),dispatch:()=>verifyDerivedDispatchStorage(pools.dispatch),reader:()=>verifyDerivedModelReaderStorage(pools.reader),writer:()=>verifyDerivedResultWriterStorage(pools.writer)};
  if(!names.every(n=>typeof readiness[n]==='function'))return closed('storage-readiness');
  for(const n of names)if(await readiness[n]()!==true)return closed(n+'-storage');
  const tx=roleTransactions??Object.fromEntries(names.map(n=>[n,makeLocalRoleTransaction(pools[n])]));
  if(!names.every(n=>typeof tx[n]==='function'))return closed('transaction');
  const serviceProof=Object.freeze({}),authority=makeDerivedWorkerAuthority({enabled:true,environment,serviceProof,configuredAccount,configuredExperiment,configuredSourceEpoch});
  if(!await tx.dispatch(t=>authority.authorizeSweep(t,serviceProof)))return closed('worker-permit');
  const scope=createDerivedFictionalScope({enabled:true,environment}),queue=createDerivedQueueAdmission({enabled:true,environment,transaction:tx.queue,
   authorize:authority.authorizeQueue,authorizeSource:async(t,a,p,s)=>a.purposes.includes(p)&&await scope(t,a,p,s),verifyStorage:readiness.queue,minNewTurns});
  const sweep=createDerivedAdmissionSweep({enabled:true,environment,transaction:tx.queue,authorizeSweep:authority.authorizeSweep,verifyStorage:readiness.queue,admit:queue,approvedOnly:true});
  const claim=createDerivedDispatchClaim({enabled:true,environment,transaction:tx.dispatch,authorizeWorker:authority.authorizeWorker,verifyStorage:readiness.dispatch});
  const resolver=makeRunningJobResolver({authorizeWorker:authority.authorizeWorker});
  const modelSources=createDerivedModelSources({enabled:true,environment,transaction:tx.reader,resolveRunningJob:resolver,verifyStorage:readiness.reader});
  const resolveWorkerScope=async(proof,j)=>tx.reader(async t=>{const a=await resolver(t,proof,j.job_id,j.purpose);return a?{account_id:a.account_id,job_id:j.job_id,purpose:j.purpose}:null;});
  const budget=await connectBudgetHandoff({resolveWorkerScope});if(!budget||![budget.sendApproved,budget.verifyReady].every(f=>typeof f==='function'))return closed('private-budget-channel');
  const reviewer=createDerivedReviewAuthority({enabled:true,environment,reviewEvidence,authorizeCurrent:async(t,p,j,account)=>account===configuredAccount&&!!await resolver(t,p,j.job_id,j.purpose)});
  const factory=makeDerivedResultStoreFactory({enabled:true,environment,authorizeWriter:authority.authorizeWriter,checkVerifiedTheory});
  const complete=createDerivedReviewedCompletion({enabled:true,environment,transaction:tx.writer,resolveReview:reviewer.resolve,makeStores:factory});
  // await the callback; it can independently resolve a persisted permit.
  const isApproved=async(p,j)=>p===serviceProof&&await approveJob({account_id:configuredAccount,experiment_id:configuredExperiment,job_id:j.job_id,purpose:j.purpose})===true;
  const runner=createDerivedModelRunner({enabled:true,environment,claim,modelSources,
   authorizeDispatch:async({proof,claimed})=>({approved:await isApproved(proof,claimed)&&await budget.verifyReady()===true}),
   sendApproved:budget.sendApproved,reviewCandidate:reviewer.review,completeReviewed:complete,recordAudit});
  const listJobs=createDerivedJobList({enabled:true,environment,transaction:tx.dispatch,authorizeWorker:authority.authorizeWorker});
  const tick=createDerivedWorkerScheduler({enabled:true,environment,sweep,listJobs,run:runner,verifyOwnerReady:budget.verifyReady,approveJob:isApproved,maxJobsPerTick});
  return Object.freeze({ready:true,tick:options=>tick(serviceProof,options)});
 }catch{return closed('worker-runtime');}
}
