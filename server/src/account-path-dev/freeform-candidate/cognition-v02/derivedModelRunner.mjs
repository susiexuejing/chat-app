// Default-off DEV background candidate. Uses existing private budget owner
// through an injected authorized dispatch, never a direct model API or key.
// A claimed job is never automatically replayed after an ambiguous outcome.
// Structural parsing only; independently reviewed candidate storage is outside.
import {randomUUID} from 'node:crypto';
import {buildDerivedModelPayload,parseDerivedModelResponse} from './derivedModelContract.mjs';
const id=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][a-f0-9]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(x);
const fail=status=>({status});
export function createDerivedModelRunner({enabled=false,environment,claim,modelSources,authorizeDispatch,sendApproved,reviewCandidate,completeReviewed,recordAudit,now=Date.now}={}){
 if(enabled!==true||environment!=='DEV')return async()=>fail('disabled');
 if(![claim,modelSources?.read,modelSources?.verify,authorizeDispatch,sendApproved,reviewCandidate,completeReviewed,now].every(x=>typeof x==='function'))throw TypeError('trusted worker, authorization, budget and review required');
 return async function run(proof,{job_id,purpose,signal}={}){
  if(!id(job_id)||!['memory_extract','mode_path_analysis'].includes(purpose)||signal?.aborted)return fail('invalid');
  const deadline=now()+18000;
  const alive=()=>!signal?.aborted&&now()<deadline;
  let claimed;try{claimed=await claim(proof,{job_id,purpose});}catch{return fail('claim_failed');}
  if(claimed?.status!=='claimed')return fail('not_claimed');
  const args={proof,job_id,purpose,signal};
  let selected;try{selected=await modelSources.read(args);}catch{return fail('source_denied');}
  if(!selected||!alive())return fail('source_denied');
  // Initial experiment does not retrieve external theory unless a separate,
  // verified source mechanism is integrated. No fabricated theory citations.
  const plan=buildDerivedModelPayload({purpose,sources:selected.sources});
  if(!plan)return fail('invalid_payload');
  const provider_request_id=randomUUID();
  const verify=async()=>alive()&&await modelSources.verify({...args,receipt:selected.receipt})===true&&alive();
  let approval;try{if(!await verify())return fail('stale');approval=await authorizeDispatch({proof,claimed,provider_request_id,body_sha256:plan.body_sha256,purpose,signal});}catch{return fail('denied');}
  if(!approval||approval.approved!==true||!alive())return fail('denied');
  let provider;try{
   if(!await verify())return fail('stale');
   // Trusted budget owner must re-evaluate the immutable plan and source
   // authorization right before its actual single network dispatch.
   provider=await sendApproved({proof,claimed,plan,provider_request_id,approval,verify,signal});
  }catch{if(typeof recordAudit==='function')try{if(await verify())await recordAudit({proof,claimed,plan,provider:undefined,provider_request_id,signal});}catch{}return fail('unknown_attempt');}
  if(provider?.accountSendStatus==='limited')return fail('limited');
  if(!await verify().catch(()=>false))return fail('stale');
  if(typeof recordAudit==='function')try{await recordAudit({proof,claimed,plan,provider,provider_request_id,signal});}catch{/* audit failure never fabricates a reply */}
  if(provider?.model&&provider.model!=='qwen3.6-plus')return fail('model_mismatch');
  const candidate=parseDerivedModelResponse(provider,plan);if(!candidate)return fail('invalid_response');
  try{
   const reviewed=await reviewCandidate({proof,claimed,candidate,plan,provider_request_id,signal});if(!reviewed||reviewed.approved!==true)return fail('needs_review');
   if(!await verify())return fail('stale');
   const result=await completeReviewed({proof,claimed,reviewed,provider_request_id,signal});return ['stored','no_candidate'].includes(result?.status)?{status:result.status}:fail('not_saved');
  }catch{return fail('not_saved');}
 };
}
