// New optional EF421 owner-side boundary. No endpoint/key/ledger change.
// Caller must be the actual private owner relay, not a public HTTP request.
import {createHash} from 'node:crypto';
import {readExperimentalReplyStream} from './experimentalReplyStream.mjs';
const endpoint='https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions';
const hex=x=>createHash('sha256').update(x,'utf8').digest('hex');
const id=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
const closed=()=>({choices:[]});
function validPlan(p,rid){
 if(!p||p.provider_request_id!==rid||!p.owner||!p.session||!id(p.conversation_id)||!id(p.attempt_id)||
    typeof p.body!=='string'||Buffer.byteLength(p.body)>8192||hex(p.body)!==p.body_sha256)return false;
 let x;try{x=JSON.parse(p.body);}catch{return false;}
 return x?.model==='qwen3.6-plus'&&x.stream===true&&x.enable_thinking===false&&x.max_tokens===500&&
  x.temperature===0.35&&(!Object.hasOwn(x,'response_format')||(x.response_format?.type==='json_object'&&Object.keys(x.response_format).length===1))&&Array.isArray(x.messages)&&x.messages.length>=2&&x.messages[0]?.role==='system'&&x.messages.at(-1)?.role==='user';
}
const same=(a,b,rid)=>validPlan(b,rid)&&['owner','session','conversation_id','attempt_id','body_sha256','body','state_revision','permission_epoch'].every(k=>a[k]===b[k]);
export function createExperimentalOwnerPlanGate({enabled=false,environment,isVerifiedPrivatePeer,resolvePendingPlan,resolveApproval,guardedDispatch,dispatchProvider}={}){
 if(enabled!==true||environment!=='DEV'||![isVerifiedPrivatePeer,resolvePendingPlan,resolveApproval,guardedDispatch,dispatchProvider].every(f=>typeof f==='function'))return async()=>closed();
 return async function send(peer,{provider_request_id,...extra}={},signal){
  if(!id(provider_request_id)||Object.keys(extra).length||signal?.aborted)return closed();
  try{
   if(await isVerifiedPrivatePeer(peer)!==true)return closed();
   const first=await resolvePendingPlan(peer,provider_request_id,signal);if(!validPlan(first,provider_request_id)||signal?.aborted)return closed();
   const approval=await resolveApproval(first.owner,first.session,signal);
   // Separate experiment approval; do not broaden legacy runtime authorization.
   if(!approval||approval.owner!==first.owner||approval.config?.owner!==first.owner||
      approval.experimentalCognitionApproved!==true||approval.approvedModel!=='qwen3.6-plus'||approval.approvedOutputCap!==500)return closed();
   const live=async()=>!signal?.aborted&&await isVerifiedPrivatePeer(peer)===true&&same(first,await resolvePendingPlan(peer,provider_request_id,signal),provider_request_id)&&!signal?.aborted;
   if(!await live())return closed();
   const cap=AbortSignal.timeout(18000),active=signal?AbortSignal.any([cap,signal]):cap;
   // Only this verified private experiment can widen the shared sender by the exact JSON object switch.
   const structured=JSON.parse(first.body).response_format?.type==='json_object';
   const config={...approval.config,...(structured?{experimentalCognitionJson:true}:{})};
   const response=await guardedDispatch({owner:first.owner,approvedUntil:approval.config.approvedUntil,requestId:provider_request_id,signal:active},endpoint,first.body,config,async(url,init)=>{
    if(active.aborted||!await live())throw Error('expired cognition scope');
    return dispatchProvider(url,init);
   });
   if(response==='budget_denied')return {choices:[],accountSendStatus:'limited'};
   if(active.aborted||!await live())return closed();
   // Preserve actual provider model/id only if present and consistent across stream.
   const envelope=await readExperimentalReplyStream(response,active);
   return await live()?envelope:closed();
  }catch{return closed();}
 };
}
