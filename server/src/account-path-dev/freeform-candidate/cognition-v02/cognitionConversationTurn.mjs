// Optional normal chat operation adapter. Not active until caller supplies
// verified experiment, existing owner runtime and actual semantic validators.
import {randomUUID} from 'node:crypto';
const id=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
const out=status=>({status});
export function createCognitionConversationTurn({enabled=false,environment,store,resolveExperiment,assembleContext,orchestrate,onProviderReceipts,onCommitted,onDiagnostic=()=>{},newId=randomUUID}={}){
 if(enabled!==true||environment!=='DEV')return async()=>out('not-found');
 if(![store?.read,store?.readTurn,store?.accept,store?.begin,store?.patch,store?.commit,store?.fail,resolveExperiment,assembleContext,orchestrate,onProviderReceipts,onCommitted,onDiagnostic,newId].every(f=>typeof f==='function'))throw TypeError('missing trusted integration dependencies');
 return async function turn(proof,conversation,input,signal){
  if(!id(conversation)||!input||!id(input.requestId)||typeof input.text!=='string'||!input.text.trim()||[...input.text].length>1200||typeof input.consent!=='boolean'||
    input.retryOfRequestId!==undefined&&(!id(input.retryOfRequestId)||input.requestId===input.retryOfRequestId))return out('invalid-request');
  if(signal?.aborted)return out('cancelled');
  let experiment;try{experiment=await resolveExperiment(proof,conversation);}catch{return out('try-again');} // trusted per-account gate
  if(!experiment||!['A','B'].includes(experiment.variant))return out('not-found');
  const logicalId=input.retryOfRequestId??input.requestId;
  let stage='read_turn';const codes=new Set(['invalid_plan','invalid_provider_envelope','invalid_json','invalid_top_level_fields','invalid_observation','invalid_answer_fields','unverified_answer_ref','invalid_patch_shape_or_revision','invalid_patch_op','control_patch_ignored','invalid_retrieval_scope','unknown_kind','denied','invalid_response','invalid_or_stale','stale','unknown_attempt','limited','model_mismatch','retrieval_exhausted','retrieval_denied','retrieval_failed','retrieval_budget_denied','invalid_patch','invalid_op','invalid_state','state_limit','not_current','not_saved','invalid_response','conflict','in_flight','invalid','try_again','failed','exception','missing_context']);
  const note=(where,code)=>{try{onDiagnostic({stage:where,code:codes.has(code)?code:'other'});}catch{/* diagnostic never changes user result */}};
  let existing;try{existing=await store.readTurn(proof,conversation,logicalId);}catch{return out('try-again');}
  let logicalTurn,revision,manual=false;
  try{
   stage='accept';
   if(existing.status==='ready'){
    if(existing.user_text!==input.text)return out('not-current');
    if(existing.turn_status==='committed'){
     await onCommitted({proof,conversation,requestId:input.requestId,logicalRequestId:logicalId,userText:input.text,reply:existing.answer_text,recovered:true});
     return signal?.aborted?out('cancelled'):{status:'complete',requestId:input.requestId,reply:existing.answer_text,hint:null};
    }
    if(!input.retryOfRequestId||existing.canRetry!==true)return out('try-again'); // no implicit replay
    logicalTurn=existing.turn_id;revision=existing.revision;manual=true;
   }else{
    if(input.retryOfRequestId||existing.status==='denied')return out(existing.status==='denied'?'login-required':'not-current');
    const snapshot=await store.read(proof,conversation);
    if(!['ready','not_current'].includes(snapshot.status))return out('try-again');
    const accepted=await store.accept(proof,conversation,{turn_id:newId(),request_id:logicalId,user_message_id:newId(),user_text:input.text,expected_revision:snapshot.revision??0});
    if(accepted.status!=='accepted')return out('not-current');
    logicalTurn=accepted.turn_id;revision=accepted.revision;
   }
   if(signal?.aborted)return out('cancelled');
   const attemptId=newId();
   const k={turn_id:logicalTurn,attempt_id:attemptId,expected_revision:revision};
   stage='begin';const started=await store.begin(proof,conversation,{...k,manual_retry:manual});if(started.status!=='started')return out('try-again');
   let controlKinds=[];
   if(experiment.variant==='B'&&typeof store.patchExplicitControls==='function'){
    stage='explicit_control';const control=await store.patchExplicitControls(proof,conversation,k);
    if(!['applied','no_change'].includes(control.status)){note('explicit_control',control.status);await store.fail(proof,conversation,k);return out('try-again');}
    revision=control.revision??revision;k.expected_revision=revision;controlKinds=control.verified_control_kinds??[];
   }
   stage='context';const context=await assembleContext({proof,conversation,logicalTurn,attemptId,revision,controlKinds,text:input.text,variant:experiment.variant,signal});
   if(!context){note('context','missing_context');await store.fail(proof,conversation,k);return out('try-again');}
   // The caller must bind the experiment to this actual current registered UI turn.
   stage='orchestrate';const generated=await orchestrate({proof,turn:{turn_id:logicalTurn,attempt_id:attemptId,base_revision:revision},variant:experiment.variant,text:input.text,history:context.history,context:context.context,initialEvidence:context.initialEvidence,allowedRetrieval:context.allowedRetrieval,signal});
   await onProviderReceipts({proof,conversation,logicalTurn,attemptId,receipts:generated?.receipts??[]});
   if(signal?.aborted||generated?.status==='unknown_attempt'||generated?.status==='stale'){if(!signal?.aborted)note('orchestrate',generated?.status);return out(signal?.aborted?'cancelled':'try-again');} // retain pending until verified recovery
   if(generated?.status!=='validated_candidate'){note('orchestrate',generated?.failure_code??generated?.status);await store.fail(proof,conversation,k);return out(generated?.status==='limited'?'limited':'try-again');}
   if(generated.control_patch_ignored===true)note('orchestrate','control_patch_ignored');
   const v=generated.validated;
   if(v.patch_proposal!=null){
    stage='patch';const patch=await store.patch(proof,conversation,k,v.patch_proposal);
    if(!['applied','no_change'].includes(patch.status)){note('patch',patch.status);await store.fail(proof,conversation,k);return out('try-again');}
    k.expected_revision=patch.revision??k.expected_revision;
   }
   stage='commit';const saved=await store.commit(proof,conversation,{...k,assistant_message_id:newId()},v);
   if(!['committed','already_committed'].includes(saved.status)){note('commit',saved.status);return out('try-again');}
   // Stage shown receipt separately; history is already committed, so a client
   // disconnect should read the stored answer, not regenerate or duplicate history.
   await onCommitted({proof,conversation,requestId:input.requestId,logicalRequestId:logicalId,userText:input.text,reply:saved.answer_text,recovered:false});
   return signal?.aborted?out('cancelled'):{status:'complete',requestId:input.requestId,reply:saved.answer_text,hint:null};
  }catch{note(stage,'exception');return out(signal?.aborted?'cancelled':'try-again');}
 };
}
