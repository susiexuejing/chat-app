// Separate, opt-in worker-to-owner channel. Ordinary account channel cannot
// call this operation, and worker channel cannot request ordinary chat. Neither
// side trusts frame-provided peer identity. Socket deployment is separate.
import {createHash} from 'node:crypto';
import {attachFrames} from '../private-owner-channel.mjs';
import {createDerivedOwnerPlanGate} from './derivedOwnerPlanGate.mjs';
const id=x=>typeof x==='string'&&/^[a-f0-9]{8}-[0-9a-f]{4}-[1-8][a-f0-9]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(x);
const rev=x=>Number.isSafeInteger(x)&&x>=0;
const hash=x=>createHash('sha256').update(x,'utf8').digest('hex');
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const closed=()=>({choices:[]});
const timeout=signal=>{const d=AbortSignal.timeout(21000);return signal?AbortSignal.any([signal,d]):d;};
export function createDerivedBudgetOwnerChannel({enabled=false,environment,verifyWorkerPeer,verifyReady,resolveApproval,reserveJobOnce,guardedDispatch,dispatchProvider}={}){
 if(enabled!==true||environment!=='DEV'||![verifyWorkerPeer,verifyReady,resolveApproval,reserveJobOnce,guardedDispatch,dispatchProvider].every(f=>typeof f==='function'))return undefined;
 return async function accept(handle,outer){
  const socket=handle?.socket;if(!socket)return;const cancel=new AbortController(),signal=timeout(outer?AbortSignal.any([outer,cancel.signal]):cancel.signal);let channel;
  const closedSocket=()=>cancel.abort();socket.once('close',closedSocket);socket.once('error',closedSocket);
  try{
   if(await verifyWorkerPeer(handle)!==true||signal.aborted)return;
   channel=attachFrames(socket,signal);const req=await channel.get();
   if(exact(req,['op'])&&req.op==='derived-probe'){await channel.put({op:'readiness',ready:await verifyReady()===true});return;}
   if(!exact(req,['op','requestId'])||req.op!=='derived-request'||!id(req.requestId)||await verifyReady()!==true)return;
   let seq=0;
   const peer=async p=>p===handle&&!signal.aborted&&await verifyWorkerPeer(p)===true;
   const pending=async(p,request)=>{
    if(p!==handle||request!==req.requestId||seq>=6||!await peer(p))return null;
    const n=++seq;await channel.put({op:'resolve',requestId:request,n});const result=await channel.get();
    return exact(result,['op','n','pending'])&&result.op==='proof'&&result.n===n?result.pending:null;
   };
   const gate=createDerivedOwnerPlanGate({enabled:true,environment,isVerifiedPrivatePeer:peer,resolveRunningPlan:pending,resolveApproval,reserveJobOnce,guardedDispatch,dispatchProvider});
   const response=await gate(handle,{provider_request_id:req.requestId},signal);
   if(!signal.aborted)await channel.put({op:'result',response},4096);
  }catch{/* no automatic replay */}finally{socket.off('close',closedSocket);socket.off('error',closedSocket);channel?.close();if(!channel)socket.destroy();}
 };
}
export function makeDerivedBudgetHandoff({enabled=false,environment,connectOwner,verifyOwnerPeer,resolveWorkerScope}={}){
 if(enabled!==true||environment!=='DEV'||![connectOwner,verifyOwnerPeer,resolveWorkerScope].every(f=>typeof f==='function'))return undefined;
 return async function send({proof,claimed,plan,provider_request_id,approval,verify,signal:outer}={}){
  if(!id(provider_request_id)||!id(claimed?.job_id)||!rev(claimed.base_revision)||!rev(claimed.permission_epoch)||!['memory_extract','mode_path_analysis'].includes(claimed.purpose)||approval?.approved!==true||typeof verify!=='function'||typeof plan?.body!=='string'||Buffer.byteLength(plan.body)>8192||hash(plan.body)!==plan.body_sha256||outer?.aborted)return closed();
  const signal=timeout(outer);let socket,channel;
  try{
   const scope=await resolveWorkerScope(proof,claimed);if(!scope||!id(scope.account_id)||scope.job_id!==claimed.job_id||scope.purpose!==claimed.purpose||!await verify()||signal.aborted)return closed();
   const pending=Object.freeze({provider_request_id,owner:scope.account_id,job_id:claimed.job_id,purpose:claimed.purpose,base_revision:claimed.base_revision,permission_epoch:claimed.permission_epoch,body:plan.body,body_sha256:plan.body_sha256});
   const handle=await connectOwner(signal);socket=handle?.socket;if(!socket||!await verifyOwnerPeer(handle)||signal.aborted)return closed();
   socket.once('error',()=>{});channel=attachFrames(socket,signal);await channel.put({op:'derived-request',requestId:provider_request_id});
   for(let n=1;n<=7&&!signal.aborted;n++){
    const r=await channel.get();
    if(exact(r,['op','response'])&&r.op==='result')return Buffer.byteLength(JSON.stringify(r),'utf8')<=4096?r.response:closed();
    if(!exact(r,['op','requestId','n'])||r.op!=='resolve'||r.requestId!==provider_request_id||r.n!==n||n>6)return closed();
    const live=await resolveWorkerScope(proof,claimed);
    const allowed=live?.account_id===scope.account_id&&live.job_id===claimed.job_id&&live.purpose===claimed.purpose&&await verify()&&await verifyOwnerPeer(handle)&&!signal.aborted;
    await channel.put({op:'proof',n,pending:allowed?pending:null});
   }
  }catch{/* do not retry uncertain attempts */}finally{channel?.close();if(!channel)socket?.destroy();}
  return closed();
 };
}
