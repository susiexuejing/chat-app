// EF421/428 optional DEV-only evidence recorder. No logs by default. The caller
// must independently prove that every included user message, prior answer and
// retrieval item belongs to a frozen, approved synthetic test scope before any
// data is written. Never record credentials or hidden provider reasoning.
import {createHash} from 'node:crypto';
const digest=x=>createHash('sha256').update(x,'utf8').digest('hex');
const id=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][a-f0-9]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(x);
const text=(x,n)=>typeof x==='string'&&x.length<=n;
const number=x=>Number.isSafeInteger(x)&&x>=0;
export function createSyntheticExperimentAudit({enabled=false,environment,authorizeRecord,storeRestricted}={}){
 if(enabled!==true||environment!=='DEV')return async()=>false;
 if(![authorizeRecord,storeRestricted].every(x=>typeof x==='function'))throw TypeError('independent synthetic authorization and private store required');
 return async function record({proof,turn,plan,provider,provider_request_id,signal}={}){
  if(signal?.aborted||!id(turn?.turn_id)||!id(turn?.attempt_id)||!id(provider_request_id)||!plan||!['A','B'].includes(plan.variant)||!text(plan.body,40000)||digest(plan.body)!==plan.body_sha256)return false;
  let request;try{request=JSON.parse(plan.body);}catch{return false;}
  try{
   // Provider request body is exact serialized JSON, but no auth headers.
   if(!request||!Array.isArray(request.messages)||!request.messages.length||request.messages.some(m=>!['system','user','assistant'].includes(m.role)||!text(m.content,12000)||Object.keys(m).some(k=>!['role','content'].includes(k))))return false;
   const permit=await authorizeRecord({proof,turn,provider_request_id,variant:plan.variant,body_sha256:plan.body_sha256,request,signal});
   if(!permit||permit.approved!==true||!text(permit.experiment_id,120)||signal?.aborted)return false;
   const c=provider?.choices?.[0],m=c?.message;
   const visible=provider&&typeof provider==='object'?{
    ...(text(provider.id,200)?{id:provider.id}:{}),...(text(provider.model,200)?{model:provider.model}:{}),
    ...(number(provider.created)?{created:provider.created}:{}),
    ...(number(provider.usage?.prompt_tokens)&&number(provider.usage?.completion_tokens)?{usage:{prompt_tokens:provider.usage.prompt_tokens,completion_tokens:provider.usage.completion_tokens}}:{}),
    ...(Array.isArray(provider.choices)&&provider.choices.length===1&&m?.role==='assistant'&&text(m.content,16000)?{choices:[{index:number(c.index)?c.index:0,finish_reason:text(c.finish_reason,80)?c.finish_reason:null,message:{role:'assistant',content:m.content}}]}:{})
   }:null;
   // Explicit allowlist of public response envelope only; raw HTTP headers,
   // provider error strings, reasoning_content, tool calls and private metadata
   // are never collected. Unknown/invalid responses remain distinguishable.
   const receipt={experiment_id:permit.experiment_id,logical_turn_id:turn.turn_id,attempt_id:turn.attempt_id,provider_request_id,variant:plan.variant,request_body:plan.body,body_sha256:plan.body_sha256,response_public:visible,response_received:provider!=null};
   return await storeRestricted(permit,receipt)===true;
  }catch{return false;}
 };
}
