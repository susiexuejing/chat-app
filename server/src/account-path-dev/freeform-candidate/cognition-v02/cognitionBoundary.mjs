// EF-425 local candidate: deterministic ownership/revision boundaries only.
// Semantic decisions, history projection, auth, persistence and any model use
// belong to the eventual verified adapter; this code never calls a provider.
const clone=structuredClone;
const id=x=>typeof x==='string'&&x.length>0&&x.length<=160;
const rev=x=>Number.isSafeInteger(x)&&x>=0;
const out=(status,data={})=>({status,...data});
const validAuth=a=>a&&id(a.account_id)&&id(a.conversation_id)&&rev(a.permission_epoch);
const owned=(s,a)=>validAuth(a)&&s.account_id===a.account_id&&s.conversation_id===a.conversation_id&&s.permission_epoch===a.permission_epoch;
const same=(a,b)=>a===b;
const text=(x,max=1200)=>typeof x==='string'&&x.trim().length>0&&Array.from(x).length<=max;
export function createState(auth){
 if(!validAuth(auth))throw new TypeError('Invalid verified scope');
 return {account_id:auth.account_id,conversation_id:auth.conversation_id,permission_epoch:auth.permission_epoch,
  revision:0,topic_id:null,topic_summary:null,goal:null,facts:[],unknowns:[],constraints:[],suppressed_refs:[],status:'open',
  turns:[],attempts:[],applied_op_ids:[],active_turn_id:null};
}
// Request identity is generated/checked by trusted server; no account id from web payload.
export function acceptTurn(state,auth,input){
 if(!owned(state,auth))return out('denied');
 if(!input||![input.turn_id,input.request_id,input.user_message_id].every(id)||!text(input.text))return out('invalid');
 const existing=state.turns.find(t=>t.request_id===input.request_id);
 if(existing)return out(existing.text===input.text?'already_accepted':'conflict',{turn_id:existing.turn_id});
 if(input.expected_revision!==state.revision)return out('stale');
 if(state.turns.some(t=>t.turn_id===input.turn_id||t.user_message_id===input.user_message_id))return out('conflict');
 // Do not implicitly supersede in-flight messages. Only a separately validated
 // interruption may cancel them; initial adapter may choose one in flight.
 if(state.attempts.some(a=>a.status==='running'))return out('in_flight');
 const s=clone(state);s.revision++;s.active_turn_id=input.turn_id;
 s.turns.push({turn_id:input.turn_id,request_id:input.request_id,user_message_id:input.user_message_id,text:input.text,status:'accepted',assistant_message_id:null});
 return out('accepted',{state:s,turn_id:input.turn_id,revision:s.revision});
}
export function beginAttempt(state,auth,input){
 if(!owned(state,auth))return out('denied');
 if(!input||!id(input.turn_id)||!id(input.attempt_id)||typeof input.manual_retry!=='boolean')return out('invalid');
 if(input.expected_revision!==state.revision)return out('stale');
 const existing=state.attempts.find(a=>a.attempt_id===input.attempt_id);
 if(existing)return out(existing.turn_id===input.turn_id?'already_started':'conflict');
 const t=state.turns.find(x=>x.turn_id===input.turn_id);
 if(!t||t.turn_id!==state.active_turn_id||t.status==='committed'||t.status==='cancelled')return out('not_current');
 const prior=state.attempts.filter(a=>a.turn_id===t.turn_id);
 if(prior.some(a=>a.status==='running'))return out('in_flight');
 if(prior.length===0&&input.manual_retry||prior.length>0&&(!input.manual_retry||t.status!=='failed'))return out('retry_not_authorized');
 const s=clone(state);s.attempts.push({attempt_id:input.attempt_id,turn_id:t.turn_id,expected_revision:s.revision,status:'running'});
 return out('started',{state:s});
}
const running=(s,input)=>s.attempts.find(a=>a.attempt_id===input.attempt_id&&a.turn_id===input.turn_id&&a.status==='running');
const live=(s,input)=>running(s,input)&&s.active_turn_id===input.turn_id&&s.revision===input.expected_revision;
export function finishFailure(state,auth,input){
 if(!owned(state,auth))return out('denied');
 if(!input||!live(state,input))return out('stale');
 const s=clone(state);running(s,input).status='failed';s.turns.find(x=>x.turn_id===input.turn_id).status='failed';s.revision++;
 return out('failed',{state:s,canRetry:true});
}
// validatedOps MUST come from the future server's verified semantic gate; this
// additional structural guard ensures every source is literally anchored to
// this accepted user message. Never call this with raw model output.
export function applyUserPatch(state,auth,input,validatedOps){
 if(!owned(state,auth))return out('denied');
 if(!input||!live(state,input)||!Array.isArray(validatedOps)||validatedOps.length>12)return out('stale');
 const t=state.turns.find(x=>x.turn_id===input.turn_id);
 const s=clone(state),seen=new Set();
 for(const o of validatedOps){
   if(!o||!id(o.op_id)||seen.has(o.op_id)||s.applied_op_ids.includes(o.op_id)||o.scope!=='current_conversation'||o.source_message_id!==t.user_message_id||
      !text(o.source_quote)||!t.text.includes(o.source_quote))return out('invalid_patch');
   seen.add(o.op_id);
   if(o.op==='add_user_report'||o.op==='correct_fact'){
     if(!id(o.fact_id)||!text(o.value)||!o.source_quote.includes(o.value)||s.facts.some(f=>f.fact_id===o.fact_id))return out('invalid_patch');
     if(o.op==='correct_fact'){
       const target=s.facts.find(f=>f.fact_id===o.target_ref&&f.status==='active');
       if(!target)return out('invalid_patch');
       target.status='superseded';target.revision=s.revision+1;
     }
     s.facts.push({fact_id:o.fact_id,text:o.value,origin:'user_report',source_refs:[t.user_message_id],status:'active',revision:s.revision+1});
   }else if(o.op==='close_topic'){
     if(!id(o.target_ref)||o.target_ref!==s.topic_id)return out('invalid_patch');
     if(!s.suppressed_refs.includes(o.target_ref))s.suppressed_refs.push(o.target_ref);
     s.topic_id=null;s.topic_summary=null;s.goal=null;
   }else if(o.op==='set_topic'){
     if(!id(o.topic_id)||!text(o.summary,240)||s.suppressed_refs.includes(o.topic_id))return out('invalid_patch');
     s.topic_id=o.topic_id;s.topic_summary=o.summary;
   }else if(o.op==='add_constraint'){
     if(!id(o.constraint_id)||!['stop_topic','avoid_analysis','avoid_suggestion','correction','other'].includes(o.kind)||
        !id(o.scope_ref)||s.constraints.some(c=>c.id===o.constraint_id))return out('invalid_patch');
     if(o.scope_ref!==s.conversation_id&&o.scope_ref!==s.topic_id&&!s.suppressed_refs.includes(o.scope_ref))return out('invalid_patch');
     s.constraints.push({id:o.constraint_id,kind:o.kind,scope_ref:o.scope_ref,source_ref:t.user_message_id,active:true});
   }else if(o.op==='set_goal'){
     if(!text(o.value,240))return out('invalid_patch');
     s.goal=o.value;
   }else return out('invalid_patch');
 }
 if(validatedOps.length===0)return out('no_change',{state});
 // atomic: validate the full patch before returning a replacement state.
 s.applied_op_ids.push(...seen);s.revision++;running(s,input).expected_revision=s.revision;
 return out('applied',{state:s,revision:s.revision});
}
export function commitAnswer(state,auth,input){
 if(!owned(state,auth))return out('denied');
 if(!input||!id(input.assistant_message_id)||!text(input.answer_text,900))return out('invalid');
 const t=state.turns.find(x=>x.turn_id===input.turn_id);
 if(t?.status==='committed')return out(t.committed_attempt_id===input.attempt_id&&same(t.assistant_message_id,input.assistant_message_id)&&t.answer_text===input.answer_text?'already_committed':'conflict');
 const a=running(state,input);
 if(!a||!live(state,input)||a.expected_revision!==input.expected_revision)return out('stale');
 // Only the future adapter can assert the structural/semantic/visible response
 // gate succeeded. This reducer never certifies the answer itself.
 if(input.validation_result!=='valid')return out('invalid_response');
 const s=clone(state);running(s,input).status='committed';
 const record=s.turns.find(x=>x.turn_id===input.turn_id);record.status='committed';record.committed_attempt_id=input.attempt_id;record.assistant_message_id=input.assistant_message_id;record.answer_text=input.answer_text;
 s.revision++;s.active_turn_id=null;
 return out('committed',{state:s,revision:s.revision});
}
// Explicit API cancellation only. Real authorization and interrupt semantics
// are provided by existing client action + the trusted server (not by model).
export function cancelAttempt(state,auth,input){
 if(!owned(state,auth))return out('denied');
 if(!input||!live(state,input)||input.validated_control!==true)return out('stale');
 const s=clone(state);running(s,input).status='cancelled';
 s.turns.find(t=>t.turn_id===input.turn_id).status='cancelled';
 s.active_turn_id=null;s.revision++;
 return out('cancelled',{state:s,revision:s.revision});
}
// Permission revision comes ONLY from verified authorization service.
// Existing rows remain available for separately authorized history policy;
// invalidation prevents old in-flight commits and does not itself erase data.
export function invalidatePermission(state,auth,newEpoch){
 if(!owned(state,auth)||!rev(newEpoch)||newEpoch<=state.permission_epoch)return out('denied');
 const s=clone(state);for(const a of s.attempts.filter(x=>x.status==='running')){
   a.status='cancelled';s.turns.find(t=>t.turn_id===a.turn_id).status='cancelled';
 }
 s.permission_epoch=newEpoch;s.revision++;s.active_turn_id=null;
 return out('invalidated',{state:s});
}
