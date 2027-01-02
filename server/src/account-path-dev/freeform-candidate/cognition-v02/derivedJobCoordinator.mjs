// EF426/427: independently scheduled admission of derived jobs, never the UI
// reply hot path. No model calls, plaintext payload, automatic consent or worker
// activation. Existing stores re-check grants and revisions transactionally.
import {createHash,randomUUID} from 'node:crypto';
const isId=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const revision=v=>Number.isSafeInteger(v)&&v>=0;
const sha=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const uniqueIds=(v,max)=>Array.isArray(v)&&v.length>0&&v.length<=max&&v.every(isId)&&new Set(v).size===v.length;
const safeStatuses=new Set(['queued','duplicate','denied','stale','skipped','conflict','invalid']);
const outcome=(r)=>safeStatuses.has(r?.status)?{status:r.status,...(isId(r.job_id)?{job_id:r.job_id}:{})}:{status:'failed'};
const noWork=()=>({memory:{status:'skipped'},pattern:{status:'skipped'}});
export function createDerivedJobCoordinator({enabled=false,environment,resolveCommittedScope,readAuthorizedPlan,memoryStore,patternStore,newId=randomUUID,minNewTurns=4}={}){
 if(enabled!==true||environment!=='DEV')return async()=>noWork();
 if(![resolveCommittedScope,readAuthorizedPlan,memoryStore?.enqueue,patternStore?.enqueue,newId].every(x=>typeof x==='function')||!Number.isSafeInteger(minNewTurns)||minNewTurns<2||minNewTurns>50)throw TypeError('trusted background dependencies required');
 const baseValid=(p,a,max)=>p?.account_id===a&&revision(p.expected_revision)&&revision(p.permission_epoch)&&uniqueIds(p.source_turn_ids,max);
 return async function admit(proof,trigger){
  // This is a server-issued wake reference, not user/model payload or a request
  // to transmit every chat. No source text or identity from untrusted input.
  if(!trigger||!isId(trigger.turn_id)||!isId(trigger.conversation_id)||Object.keys(trigger).some(k=>!['turn_id','conversation_id'].includes(k)))return noWork();
  let scope;try{scope=await resolveCommittedScope(proof,trigger);}catch{return {memory:{status:'failed'},pattern:{status:'failed'}};}
  if(!scope||!isId(scope.account_id)||scope.turn_id!==trigger.turn_id||scope.conversation_id!==trigger.conversation_id||scope.status!=='committed'||scope.shown!==true)return noWork();
  const a=scope.account_id;
  // Separate decisions: one missing permission, stale revision or queue failure
  // never suppresses the other purpose. Plan must come from trusted server code.
  const admitMemory=async()=>{
   const p=await readAuthorizedPlan(proof,scope,'memory_extract');
   if(!baseValid(p,a,20)||p.granted!==true||!isId(p.grant_id)||!p.source_turn_ids.includes(scope.turn_id))return {status:'skipped'};
   const ids=[...p.source_turn_ids].sort();
   return outcome(await memoryStore.enqueue(proof,{job_id:newId(),grant_id:p.grant_id,dedup_key:sha(['memory',a,p.grant_id,p.permission_epoch,ids]),source_turn_ids:ids,expected_revision:p.expected_revision,permission_epoch:p.permission_epoch}));
  };
  const admitPattern=async()=>{
   const p=await readAuthorizedPlan(proof,scope,'mode_path_analysis');
   if(!baseValid(p,a,50)||p.granted!==true||!revision(p.from_watermark)||!revision(p.to_watermark)||p.to_watermark<=p.from_watermark||!p.source_turn_ids.includes(scope.turn_id))return {status:'skipped'};
   // Scheduling threshold only; multiple turns do NOT imply multiple incidents.
   // An independently authenticated review request can wake the same queue early.
   if(p.user_requested!==true&&p.source_turn_ids.length<minNewTurns)return {status:'skipped'};
   const ids=[...p.source_turn_ids].sort();
   return outcome(await patternStore.enqueue(proof,{job_id:newId(),dedup_key:sha(['pattern',a,p.permission_epoch,p.from_watermark,p.to_watermark,ids]),source_turn_ids:ids,expected_revision:p.expected_revision,permission_epoch:p.permission_epoch,from_watermark:p.from_watermark,to_watermark:p.to_watermark}));
  };
  const [m,p]=await Promise.allSettled([admitMemory(),admitPattern()]);
  const unwrap=r=>r.status==='fulfilled'?r.value:{status:'failed'};
  return {memory:unwrap(m),pattern:unwrap(p)};
 };
}
