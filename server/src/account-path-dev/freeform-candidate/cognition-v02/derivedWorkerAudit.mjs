// Only called after verified scoped source read and private provider response.
// Root prepares one worker-owned private directory. No credentials, headers,
// provider reasoning, or ordinary user chat are collected.
import {constants as C} from 'node:fs';
import {lstat,open} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
const id=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
const sha=x=>createHash('sha256').update(x,'utf8').digest('hex');
const int=x=>Number.isSafeInteger(x)&&x>=0;
const str=(x,n)=>typeof x==='string'&&x.length<=n;
const fixedDirectory='/var/lib/ef427-dev-worker-audit';
export function createDerivedWorkerAudit({enabled=false,environment,workerUid,authorizeAudit,directory=fixedDirectory}={}){
 if(enabled!==true||environment!=='DEV')return async()=>false;
 if(!int(workerUid)||typeof authorizeAudit!=='function'||directory!==fixedDirectory)throw TypeError('fixed approved worker audit directory required');
 return async function record({proof,claimed,plan,provider,provider_request_id,signal}={}){
  if(signal?.aborted||!id(claimed?.job_id)||!id(provider_request_id)||!['memory_extract','mode_path_analysis'].includes(claimed.purpose)||plan?.purpose!==claimed.purpose||!str(plan.body,8192)||Buffer.byteLength(plan.body)>8192||sha(plan.body)!==plan.body_sha256)return false;
  let file;try{
   const approval=await authorizeAudit({proof,claimed,plan,provider_request_id,signal});
   if(approval?.approved!==true||!str(approval.experiment_id,120)||signal?.aborted)return false;
   const d=await lstat(directory);if(!d.isDirectory()||d.uid!==workerUid||(d.mode&0o077)!==0)return false;
   const c=provider?.choices?.[0],m=c?.message;
   const response=provider&&typeof provider==='object'?{...(str(provider.id,200)?{id:provider.id}:{}),...(str(provider.model,200)?{model:provider.model}:{}),...(int(provider.usage?.prompt_tokens)&&int(provider.usage?.completion_tokens)?{usage:{prompt_tokens:provider.usage.prompt_tokens,completion_tokens:provider.usage.completion_tokens}}:{}),...(provider.choices?.length===1&&m?.role==='assistant'&&str(m.content,5000)?{choices:[{finish_reason:str(c.finish_reason,80)?c.finish_reason:null,message:{role:'assistant',content:m.content}}]}:{})}:null;
   const row=JSON.stringify({experiment_id:approval.experiment_id,job_id:claimed.job_id,purpose:claimed.purpose,provider_request_id,body_sha256:plan.body_sha256,request_body:plan.body,response_public:response,received:provider!=null})+'\n';
   file=await open(join(directory,provider_request_id+'.json'),C.O_CREAT|C.O_EXCL|C.O_WRONLY|C.O_NOFOLLOW,0o600);await file.writeFile(row,'utf8');await file.sync();return true;
  }catch{return false;}finally{await file?.close().catch(()=>{});}
 };
}
