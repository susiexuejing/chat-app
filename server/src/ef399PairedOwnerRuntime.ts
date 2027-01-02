import type { Server } from 'node:net';
import { guardedDispatch } from './ef399GuardedDispatch';
import { loadDevFreeformRuntime } from './ef399DevRuntime';
import { readyExistingBook } from './ef399RuntimeLedger';
import { verifyInheritedUnixListener } from './ef399InheritedUnixListener';

const privateSocket='/run/ef399-dev-owner/owner.sock';
function isPrivateOwnerListener(server: Server, env: NodeJS.ProcessEnv): boolean {
  if (!server.listening) return false;
  const address = server.address();
  if (address === privateSocket) return true;
  if (address !== null || env.LISTEN_PID !== String(process.pid) || (env.LISTEN_FDS !== '1' && !(env.LISTEN_FDS==='2' && env.EF427_DEV_BACKGROUND_OWNER==='1'))) return false;
  // Verify the handle actually adopted by Node. Neither a path string in the
  // environment nor the existence of a filesystem socket proves its identity.
  const fd = (server as Server & { _handle?: { fd?: number } })._handle?.fd;
  return verifyInheritedUnixListener(fd, privateSocket);
}
const naturalId=(v:string|undefined)=>v&&/^[0-9]{1,9}$/.test(v)?Number(v):undefined;
const chinaDay=(ms:number)=>new Date(ms+8*60*60_000).toISOString().slice(0,10);

// The caller adopts the operator's already-bound private Unix listener and the
// existing daily budget owner environment. This does not create a socket,
// initialize a ledger, read a reply, call a provider or discover keys at import.
export async function attachEf399OwnerRuntime(server:Server,{
 env=process.env, now=Date.now, dispatchProvider=fetch, ordinaryCredential,
}:{env?:NodeJS.ProcessEnv;now?:()=>number;dispatchProvider?:typeof fetch;ordinaryCredential:string|undefined;}) {
 if(env.NODE_ENV!=='development'||env.EF399_DEV_OWNER_PRIVATE!=='1'||
     !isPrivateOwnerListener(server,env))return undefined;
 const ownerUid=process.getuid?.(),accountUid=naturalId(env.EF399_DEV_PRIVATE_ACCOUNT_UID);
 const accountGid=naturalId(env.EF399_DEV_PRIVATE_ACCOUNT_GID),owner=env.EF399_DEV_FREEFORM_OWNER;
 const getConfig=(id:string)=>loadDevFreeformRuntime(id,ordinaryCredential,env,now,ownerUid,false);
 if(ownerUid===undefined||accountUid===undefined||accountGid===undefined||!owner)return undefined;
 const verifyBudgetReadiness=()=>{
   const config=getConfig(owner), file=env.EF399_DEV_FREEFORM_LEDGER, t=now();
   if(!config||!file||!Number.isSafeInteger(t))return false;
   const worst=config.verifiedWorstMicroYuan(8192,160);
   return typeof worst==='number'&&readyExistingBook(file,chinaDay(t),worst,ownerUid);
 };
 // Experimental authorization is opt-in, owner-bound, time-bounded and no
 // broader than the current existing DEV approval / verified worst-case ledger.
 const cognitionEnabled=env.EF421_DEV_COGNITION_OWNER==='1';
 const getApprovedCognitionConfig=(id:string,_session:string)=>{
   const config=getConfig(id), t=now();
   const experimentalUntil=env.EF421_DEV_COGNITION_UNTIL_MS&&/^\d+$/.test(env.EF421_DEV_COGNITION_UNTIL_MS)?Number(env.EF421_DEV_COGNITION_UNTIL_MS):undefined;
   if(!cognitionEnabled||!config||id!==owner||env.EF421_DEV_COGNITION_MODEL!=='qwen3.6-plus'||
      env.EF421_DEV_COGNITION_MAX_OUTPUT!=='500'||experimentalUntil===undefined||
      !Number.isSafeInteger(experimentalUntil)||experimentalUntil<=t||experimentalUntil>config.approvedUntil)return undefined;
   // Keep the existing key, URL, guard, ledger and confirmed full-envelope tariff.
   // Use narrowed approval until, so both checks expire no later than experiment.
   return {owner:id,config:Object.freeze({...config,approvedUntil:experimentalUntil}),experimentalCognitionApproved:true,approvedModel:'qwen3.6-plus',approvedOutputCap:500};
 };
 const verifyCognitionReadiness=()=>{
   if(!owner)return false;
   const approval=getApprovedCognitionConfig(owner,''),file=env.EF399_DEV_FREEFORM_LEDGER,t=now();
   if(!approval||!file||!Number.isSafeInteger(t))return false;
   const worst=approval.config.verifiedWorstMicroYuan(8192,500);
   return typeof worst==='number'&&readyExistingBook(file,chinaDay(t),worst,ownerUid);
 };
 if(!verifyBudgetReadiness())return undefined;
 try{
   const {bindStandingBudgetOwner}=await import('./account-path-dev/freeform-candidate/paired-owner-bindings.mjs');
   return bindStandingBudgetOwner({enabled:true,environment:'DEV',ownerUid,accountUid,accountGid,server,
      verifyBudgetReadiness,getApprovedConfig:getConfig,guardedDispatch,dispatchProvider,
      enableCognition:cognitionEnabled,getApprovedCognitionConfig,verifyCognitionReadiness,
      onProviderTiming:receipt=>console.info(JSON.stringify(receipt))});
 }catch{return undefined;}
}
