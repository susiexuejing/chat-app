// Independent private DEV background permit. Does not broaden the ordinary
// chat owner's approval or introduce another billing ledger. No network/key
// created here; the same existing guarded sender is injected by trusted owner.
import {createHash} from 'node:crypto';
import {readExperimentalReplyStream} from './experimentalReplyStream.mjs';
const endpoint='https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions';
const hash=x=>createHash('sha256').update(x,'utf8').digest('hex');
const id=x=>typeof x==='string'&&/^[a-f0-9]{8}-[0-9a-f]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[0-9a-f]{12}$/.test(x);
const rev=x=>Number.isSafeInteger(x)&&x>=0;
const closed=()=>({choices:[]});
function valid(p,request){
 if(!p||p.provider_request_id!==request||!id(p.job_id)||!id(p.owner)||!['memory_extract','mode_path_analysis'].includes(p.purpose)||!rev(p.base_revision)||!rev(p.permission_epoch)||typeof p.body!=='string'||Buffer.byteLength(p.body)>8192||hash(p.body)!==p.body_sha256)return false;
 let x;try{x=JSON.parse(p.body);}catch{return false;}
 return x?.model==='qwen3.6-plus'&&x.stream===true&&x.enable_thinking===false&&x.max_tokens===500&&x.temperature===0.35&&x.response_format?.type==='json_object'&&Object.keys(x.response_format).length===1&&
 Array.isArray(x.messages)&&x.messages.length===2&&x.messages[0]?.role==='system'&&x.messages[1]?.role==='user'&&x.messages.every(m=>typeof m.content==='string'&&Object.keys(m).sort().join(',')==='content,role');
}
const same=(a,b,rid)=>valid(b,rid)&&['job_id','owner','purpose','body_sha256','body','base_revision','permission_epoch'].every(k=>a[k]===b[k]);
export function createDerivedOwnerPlanGate({enabled=false,environment,isVerifiedPrivatePeer,resolveRunningPlan,resolveApproval,reserveJobOnce,guardedDispatch,dispatchProvider}={}){
 if(enabled!==true||environment!=='DEV'||![isVerifiedPrivatePeer,resolveRunningPlan,resolveApproval,reserveJobOnce,guardedDispatch,dispatchProvider].every(x=>typeof x==='function'))return async()=>closed();
 return async function send(peer,{provider_request_id,...extra}={},signal){
  if(!id(provider_request_id)||Object.keys(extra).length||signal?.aborted)return closed();
  try{
   if(await isVerifiedPrivatePeer(peer)!==true)return closed();
   const first=await resolveRunningPlan(peer,provider_request_id,signal);if(!valid(first,provider_request_id)||signal?.aborted)return closed();
   const approval=await resolveApproval(first.owner,first.job_id,first.purpose,signal);
   if(!approval||approval.owner!==first.owner||approval.job_id!==first.job_id||approval.purpose!==first.purpose||approval.config?.owner!==first.owner||approval.backgroundCognitionApproved!==true||approval.approvedModel!=='qwen3.6-plus'||approval.approvedOutputCap!==500)return closed();
   const live=async()=>!signal?.aborted&&await isVerifiedPrivatePeer(peer)===true&&same(first,await resolveRunningPlan(peer,provider_request_id,signal),provider_request_id)&&!signal?.aborted;
   if(!await live()||await reserveJobOnce({owner:first.owner,job_id:first.job_id,purpose:first.purpose,provider_request_id})!==true||!await live())return closed();
   const cap=AbortSignal.timeout(18000),active=signal?AbortSignal.any([cap,signal]):cap;
   const response=await guardedDispatch({owner:first.owner,approvedUntil:approval.config.approvedUntil,requestId:provider_request_id,signal:active},endpoint,first.body,{...approval.config,experimentalCognitionJson:true},async(url,init)=>{
    if(active.aborted||!await live())throw Error('expired background source scope');
    return dispatchProvider(url,init);
   });
   if(response==='budget_denied')return {choices:[],accountSendStatus:'limited'};
   if(active.aborted||!await live())return closed();
   const envelope=await readExperimentalReplyStream(response,active);
   return await live()?envelope:closed();
  }catch{return closed();}
 };
}
