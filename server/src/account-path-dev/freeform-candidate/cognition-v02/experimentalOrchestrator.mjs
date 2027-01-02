// Candidate EF421 runtime orchestration. NO network/key created here.
// sendApproved must be the existing budget owner's independently verified,
// scoped dispatcher; never accept a frontend URL or credentials. Default off.
import {randomUUID,createHash} from 'node:crypto';
import {buildExperimentalPayload,parseExperimentalReply,diagnoseExperimentalReply,parseVerifiedControlReply,extractPersonalMemoryEvidence} from './modelEnvelope.mjs';
const failed=(status,receipts=[])=>({status,receipts});
const actualUsage=provider=>{
 const u=provider?.usage;
 return Number.isSafeInteger(u?.prompt_tokens)&&u.prompt_tokens>=0&&Number.isSafeInteger(u?.completion_tokens)&&u.completion_tokens>=0?
  {input_tokens:u.prompt_tokens,output_tokens:u.completion_tokens}:null;
};
export function createExperimentalOrchestrator({enabled=false,environment,verifyLiveScope,authorizeRetrieval,retrieveEvidence,sendApproved,validateVisibleAndPatch,verifyPersonalEvidence,recordSynthetic,now=Date.now,maxElapsedMs=18000}={}){
 if(enabled!==true||environment!=='DEV')return async()=>failed('disabled');
 if(![verifyLiveScope,authorizeRetrieval,retrieveEvidence,sendApproved,validateVisibleAndPatch,now].every(f=>typeof f==='function')||!Number.isSafeInteger(maxElapsedMs)||maxElapsedMs<1||maxElapsedMs>20000)throw TypeError('missing trusted dependencies');
 return async function orchestrate({proof,turn,variant,text,history,context,initialEvidence=[],allowedRetrieval=[],signal}={}){
  if(!turn?.turn_id||!turn?.attempt_id||!Number.isSafeInteger(turn.base_revision)||signal?.aborted)return failed('invalid');
  const start=now(),receipts=[];
  const live=async()=>{try{return !signal?.aborted&&now()-start<maxElapsedMs&&await verifyLiveScope(proof,turn)===true&&!signal?.aborted;}catch{return false;}};
  if(!await live())return failed('denied');
  let selected=initialEvidence,remaining=allowedRetrieval;
  // Model/cap exactly equal in both A/B. Owner guard must authorize this plan;
  // the existing A sender's normal 160-token config is NOT silently modified.
  for(let round=0;round<2;round++){
   const plan=buildExperimentalPayload({variant,text,history,context,selectedEvidence:selected,allowedRetrieval:remaining});
   if(!plan||!await live())return failed('invalid_plan',receipts);
   const memory=extractPersonalMemoryEvidence(plan.body);
   if(memory===null)return failed('invalid_plan',receipts);
   const verifyEvidence=async({evidence,signal:latestSignal}={})=>{
    if(!Array.isArray(evidence)||JSON.stringify(evidence)!==JSON.stringify(memory)||latestSignal?.aborted||signal?.aborted)return false;
    if(memory.length===0)return true;
    try{return typeof verifyPersonalEvidence==='function'&&await verifyPersonalEvidence({proof,turn,evidence,signal:latestSignal??signal})===true;}catch{return false;}
   };
   if(!await verifyEvidence({evidence:memory,signal}))return failed('denied',receipts);
   const providerRequestId=randomUUID();
   const audit=async(provider)=>{if(typeof recordSynthetic==='function')try{await recordSynthetic({proof,turn,plan,provider,provider_request_id:providerRequestId,signal});}catch{/* evidence failure is not a new response or retry */}};
   // This call is the sole paid dispatch per round, never retried on uncertainty.
   let provider;
   try{
    provider=await sendApproved({proof,turn,provider_request_id:providerRequestId,body:plan.body,body_sha256:plan.body_sha256,model:plan.model,verifyEvidence,signal});
   }catch{await audit(undefined);return failed('unknown_attempt',[...receipts,{provider_request_id:providerRequestId,body_sha256:plan.body_sha256,usage:null,outcome:'unknown'}]);}
   await audit(provider);
   const receipt={provider_request_id:providerRequestId,actual_provider_id:typeof provider?.id==='string'?provider.id:null,body_sha256:plan.body_sha256,actual_model:typeof provider?.model==='string'?provider.model:null,usage:actualUsage(provider),outcome:'returned',personal_memory_refs:memory.map(e=>({ref_id:e.ref_id,excerpt_sha256:createHash('sha256').update(e.excerpt,'utf8').digest('hex')}))};
   receipts.push(receipt);
   if(provider?.accountSendStatus==='limited')return failed('limited',receipts);
   if(!await live()||!await verifyEvidence({evidence:memory,signal}))return failed('stale',receipts);
   // Guard may omit actual model metadata; do not falsely label it as known.
   if(receipt.actual_model!==null&&receipt.actual_model!==plan.model)return failed('model_mismatch',receipts);
   const control=plan.controlOnly?parseVerifiedControlReply(provider,plan):null;
   const output=plan.controlOnly?control?.output:parseExperimentalReply(provider,plan);
   if(!output)return {...failed('invalid_response',receipts),failure_code:diagnoseExperimentalReply(provider,plan)};
   if(output.kind==='answer'){
    receipt.answer_source_refs=output.answer_source_refs; // verified short aliases only; no raw memory or reasoning
    // This trusted gate checks semantic support, actual sources and current
    // control/patch. Merely having parseable fields never grants persistence.
    const validated=await validateVisibleAndPatch({proof,turn,plan,output,selectedEvidence:selected});
    if(!validated||!await live())return failed('invalid_or_stale',receipts);
    return {status:'validated_candidate',validated,receipts,actual_supplied_refs:selected.map(e=>e.ref_id),...(control?.ignored?{control_patch_ignored:true}:{})};
   }
   if(round!==0||variant!=='B')return failed('retrieval_exhausted',receipts);
   // An independently authorized lookup may happen once, if the backend can
   // sanitize private query text, check remaining budget/time and source scope.
   const approved=await authorizeRetrieval({proof,turn,requests:output.retrieval_requests,initialEvidence:selected,deadline_ms:maxElapsedMs-(now()-start),receipts});
   if(!approved||!await live())return failed('retrieval_denied',receipts);
   const evidence=await retrieveEvidence({proof,turn,authorizedRequest:approved,signal});
   if(!Array.isArray(evidence)||!await live())return failed('retrieval_failed',receipts);
   // Empty valid lookup allows a cautious second response with no evidence,
   // only when the owner gate explicitly authorized a second send.
   if(approved.allow_second_send!==true)return failed('retrieval_budget_denied',receipts);
   selected=evidence;remaining=[];
  }
  return failed('retrieval_exhausted',receipts);
 };
}
