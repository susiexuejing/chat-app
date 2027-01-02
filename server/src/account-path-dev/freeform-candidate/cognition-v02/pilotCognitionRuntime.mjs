// Initial current-conversation-only DEV experiment; no global unvalidated
// capability asset or personal memory/KR retrieval by default.
// This is not a validated understanding model or comprehensive control parser.
import {randomUUID} from 'node:crypto';
import {makeRuntimeCognitionFactory} from './cognitionRuntimeFactory.mjs';
import {directUserControls} from './explicitUserControls.mjs';
import {createPersonalMemoryReadRuntime} from './personalMemoryReadRuntime.mjs';
const nonempty=(x,n)=>typeof x==='string'&&x.trim()&&[...x].length<=n;
const factsFor=state=>(state.facts??[]).filter(f=>f.status==='active'&&['user_report','verified'].includes(f.origin)).slice(-4);
const constraintText={stop_topic:'用户明确停止旧话题；不要主动重开。用户另起话题时正常回应新意图',avoid_analysis:'用户明确要求不分析',avoid_suggestion:'用户明确要求不建议',correction:'用户明确更正了旧事实；如当前回合同时有停止要求，简短确认新事实并停止旧话题，不展开解释',other:'用户明确提出限制'};
function select({revision,state,controlKinds=[]}){
 const ctx=state.context, facts=factsFor(ctx);
 return {context:{revision,current_user_ref:'U1',topic:ctx.topic_summary??null,goal:ctx.goal??null,
  current_control_kinds:controlKinds,relevant_facts:facts.map((f,i)=>({ref_id:'F'+i,text:f.text,origin:f.origin})),
  constraints:(ctx.constraints??[]).filter(x=>x.active===true).slice(-4).map((x,i)=>({ref_id:'C'+i,kind:x.kind,text:constraintText[x.kind]??constraintText.other}))},
  initialEvidence:[],allowedRetrieval:[]};
}
// Independently enforce literal current-user source and only a small set of
// directly verifiable state operations in this pilot. No inferred personal
// traits, historical fact invented from assistant messages or broad fixed Type.
async function validatePatch({auth,turn,context,proposal}){
 if(!proposal||!Array.isArray(proposal.ops)||proposal.ops.length>8)return null;
 const current=turn.user_text, facts=factsFor(context), ops=[];
 for(const p of proposal.ops){
  const v=p?.value; if(p?.scope!=='current_conversation'||p.evidence_ref!=='U1'||!v||!nonempty(v.quote,600)||!current.includes(v.quote))return null;
  const common={op_id:randomUUID(),scope:'current_conversation',source_message_id:turn.user_message_id,source_quote:v.quote};
  if(p.op==='add_user_report'){
    if(!nonempty(v.text,240)||v.quote!==v.text)return null;
    if(facts.some(f=>f.text===v.text&&f.source_refs?.includes(turn.user_message_id)))continue;
    ops.push({...common,op:p.op,fact_id:randomUUID(),value:v.text});
  }else if(p.op==='correct_fact'){
    if(nonempty(v.text,240)&&v.quote.includes(v.text)&&/(不是|更正|说错|纠正)/u.test(v.quote)&&facts.some(f=>f.text===v.text&&f.source_refs?.includes(turn.user_message_id))&&(context.constraints??[]).some(c=>c.kind==='correction'&&c.source_ref===turn.user_message_id))continue;
    const index=/^F[0-3]$/.test(p.target_ref??'')?Number(p.target_ref.slice(1)):-1;
    const old=facts[index];
    if(!old||!nonempty(v.old_text,120)||!old.text.includes(v.old_text)||!v.quote.includes(v.old_text)||
      !nonempty(v.text,240)||!v.quote.includes(v.text)||!/(不是|更正|说错|纠正)/u.test(v.quote))return null;
    ops.push({...common,op:p.op,target_ref:old.fact_id,fact_id:randomUUID(),value:v.text});
  }else if(p.op==='set_topic'){
    if(!nonempty(v.summary,120))return null;
    if((context.constraints??[]).some(c=>c.kind==='stop_topic'&&c.source_ref===turn.user_message_id)&&/(别聊|不聊|停止讨论)/u.test(v.quote))continue;
    ops.push({...common,op:p.op,topic_id:randomUUID(),summary:v.summary});
  }else if(p.op==='set_goal'){
    if(!nonempty(v.text,100)||v.quote!==v.text)return null;
    ops.push({...common,op:p.op,value:v.text});
  }else if(p.op==='close_topic'){
    // Explicit literal STOP control is a conservative safety boundary, not an
    // emotion/intent classifier. Ambiguous paraphrases need real experiment.
    if(!/(别再聊|不想讨论|停止|换个话题|别聊)/u.test(v.quote))return null;
    if(!context.topic_id&&(context.constraints??[]).some(c=>c.kind==='stop_topic'&&c.source_ref===turn.user_message_id))continue;
    if(!context.topic_id)return null;
    ops.push({...common,op:p.op,target_ref:context.topic_id});
  }else if(p.op==='add_constraint'){
    const accepted={avoid_analysis:/(不用分析|不要分析|别分析|不想分析)/u,avoid_suggestion:/(不要建议|别建议|不想听建议|不给建议)/u,stop_topic:/(别再聊|不想讨论|停止|换个话题|别聊)/u};
    if(!accepted[v.kind]?.test(v.quote))return null;
    if((context.constraints??[]).some(c=>c.kind===v.kind&&c.active===true&&c.source_ref===turn.user_message_id))continue;
    ops.push({...common,op:p.op,constraint_id:randomUUID(),kind:v.kind,scope_ref:v.kind==='stop_topic'&&context.topic_id?context.topic_id:auth.conversation_id});
  }else return null;
 }
 return ops;
}
export function makeDevPilotCognitionFactory({enabled=false,auditSyntheticReceipt,recordSynthetic,derivedReceiptEnabled=false,onDerivedReceipt,memoryChatEnabled=false}={}){
 if(enabled!==true||typeof auditSyntheticReceipt!=='function')return undefined;
 return makeRuntimeCognitionFactory({
  derivedReceiptEnabled,onDerivedReceipt,recordSynthetic,validateExplicitControls:directUserControls,
  ...(memoryChatEnabled===true?{createPersonalMemoryRuntime:deps=>createPersonalMemoryReadRuntime({enabled:true,environment:'DEV',...deps})}:{}),
  selectContext:async input=>select(input),
  validatePatch,
  // Candidate quality is evaluated by independent real front-end QA. These are
  // only conservative structural/current evidence gates, not semantic truth.
  validateVisibleAndPatch:async({output})=>{
    if(!nonempty(output?.answer_text,600))return null;
    return {answer_text:output.answer_text,patch_proposal:output.state_patch_proposal};
  },
  validateResponse:async({providerResult})=>nonempty(providerResult?.answer_text,600)?{answer_text:providerResult.answer_text}:null,
  validateControl:async()=>false,
  authorizeRetrieval:async()=>null,retrieveEvidence:async()=>[],
  onProviderReceipts:async({conversation,logicalTurn,attemptId,receipts})=>auditSyntheticReceipt({conversation,logicalTurn,attemptId,receipts}),
  onDiagnostic:({stage,code})=>console.info(JSON.stringify({event:'ef421.dev.cognition.diagnostic',stage,code})),
 });
}
