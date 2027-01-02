// Separate runtime binding. Default off and not called from standing owner or
// account service yet. Worker cannot gain permission via ordinary chat config.
import {makeUnixDerivedWorkerConnector,acceptUnixDerivedBudgetConnections} from './derivedUnixOwnerChannel.mjs';
import {makeDerivedBudgetHandoff,createDerivedBudgetOwnerChannel} from './derivedPrivateOwnerChannel.mjs';
import {attachFrames} from '../private-owner-channel.mjs';
const id=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[0-9a-f]{12}$/.test(x);
export async function probeDerivedBudgetOwner({connectOwner,verifyOwnerPeer,signal}={}){
 if(![connectOwner,verifyOwnerPeer].every(f=>typeof f==='function'))return false;
 const t=AbortSignal.timeout(1200),s=signal?AbortSignal.any([t,signal]):t;let channel,socket;
 try{const h=await connectOwner(s);socket=h?.socket;if(!socket||!await verifyOwnerPeer(h)||s.aborted)return false;socket.once('error',()=>{});channel=attachFrames(socket,s);await channel.put({op:'derived-probe'});const r=await channel.get();return r?.op==='readiness'&&r.ready===true&&!s.aborted;}catch{return false;}finally{channel?.close();if(!channel)socket?.destroy();}
}
export function bindStandingDerivedWorkerToOwner(options={}){
 const c=makeUnixDerivedWorkerConnector(options);if(!c)return undefined;
 const sendApproved=makeDerivedBudgetHandoff({...options,...c});return sendApproved?Object.freeze({sendApproved,verifyReady:()=>probeDerivedBudgetOwner(c)}):undefined;
}
export function bindStandingDerivedBudgetOwner({enabled=false,environment,ownerUid,accountUid,workerUid,workerGid,server,getApprovedBackgroundConfig,reserveJobOnce,guardedDispatch,dispatchProvider,verifyBackgroundReadiness}={}){
 if(enabled!==true||environment!=='DEV'||![getApprovedBackgroundConfig,reserveJobOnce,guardedDispatch,dispatchProvider,verifyBackgroundReadiness].every(f=>typeof f==='function'))return undefined;
 let ingress;
 const channel=createDerivedBudgetOwnerChannel({enabled,environment,verifyWorkerPeer:h=>ingress?.verifyWorkerPeer(h)??false,verifyReady:verifyBackgroundReadiness,reserveJobOnce,guardedDispatch,dispatchProvider,
  resolveApproval:async(owner,job,purpose,signal)=>{
   if(!id(owner)||!id(job)||!['memory_extract','mode_path_analysis'].includes(purpose)||signal?.aborted)return null;
   const a=await getApprovedBackgroundConfig(owner,job,purpose);
   return a?.owner===owner&&a.job_id===job&&a.purpose===purpose&&a.backgroundCognitionApproved===true&&a.approvedModel==='qwen3.6-plus'&&a.approvedOutputCap===500&&a.config?.owner===owner&&a.config.enabled===true&&a.config.environment==='development'&&!signal?.aborted?a:null;
  }});
 ingress=acceptUnixDerivedBudgetConnections({enabled,environment,ownerUid,accountUid,workerUid,workerGid,server,onConnection:channel});
 return ingress?Object.freeze({ready:true}):undefined;
}
