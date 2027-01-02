import type {Server} from 'node:net';
import {guardedDispatch} from './ef399GuardedDispatch';
import {loadDevFreeformRuntime} from './ef399DevRuntime';
import {readyExistingBook} from './ef399RuntimeLedger';
import {verifyInheritedUnixListener} from './ef399InheritedUnixListener';
import {reserveDerivedJobOnce} from './ef427DerivedJobOnce';
const derivedSocket='/run/ef399-dev-derived-owner/owner.sock';
const id=(v:string)=>/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const nat=(v:string|undefined)=>v&&/^\d{1,9}$/.test(v)?Number(v):undefined;
const day=(ms:number)=>new Date(ms+8*60*60_000).toISOString().slice(0,10);
function exactListener(server:Server,env:NodeJS.ProcessEnv){
 if(!server.listening)return false;
 if(server.address()===derivedSocket)return true;
 if(server.address()!==null||env.LISTEN_PID!==String(process.pid)||env.LISTEN_FDS!=='2')return false;
 const fd=(server as Server&{_handle?:{fd?:number}})._handle?.fd;
 return verifyInheritedUnixListener(fd,derivedSocket);
}
// Separate job-specific short approval, same existing provider owner credential,
// existing ledger path and tariff guard. Never load a separate budget/key.
export function parseApprovedDerivedJobs(raw:string|undefined):Map<string,string>|null{
 if(!raw||raw.length>1000)return null;
 const entries=raw.split(',');if(!entries.length||entries.length>8)return null;
 const jobs=new Map<string,string>();
 for(const entry of entries){const [job,purpose,...more]=entry.split(':');if(more.length||!id(job)||!['memory_extract','mode_path_analysis'].includes(purpose)||jobs.has(job))return null;jobs.set(job,purpose);}
 return jobs;
}
export async function attachEf427DerivedOwnerRuntime(server:Server,{env=process.env,now=Date.now,dispatchProvider=fetch,ordinaryCredential}:{env?:NodeJS.ProcessEnv;now?:()=>number;dispatchProvider?:typeof fetch;ordinaryCredential:string|undefined}){
 if(env.NODE_ENV!=='development'||env.EF399_DEV_OWNER_PRIVATE!=='1'||env.EF427_DEV_BACKGROUND_OWNER!=='1'||!exactListener(server,env))return undefined;
 const ownerUid=process.getuid?.(),accountUid=nat(env.EF399_DEV_PRIVATE_ACCOUNT_UID),workerUid=nat(env.EF427_DEV_PRIVATE_WORKER_UID),workerGid=nat(env.EF427_DEV_PRIVATE_WORKER_GID),owner=env.EF399_DEV_FREEFORM_OWNER;
 const jobs=parseApprovedDerivedJobs(env.EF427_DEV_BACKGROUND_JOBS),until=env.EF427_DEV_BACKGROUND_UNTIL_MS&&/^\d+$/.test(env.EF427_DEV_BACKGROUND_UNTIL_MS)?Number(env.EF427_DEV_BACKGROUND_UNTIL_MS):NaN;
 if(ownerUid===undefined||accountUid===undefined||workerUid===undefined||workerGid===undefined||new Set([ownerUid,accountUid,workerUid]).size!==3||!owner||!id(owner)||!jobs||!Number.isSafeInteger(until)||env.EF427_DEV_BACKGROUND_MODEL!=='qwen3.6-plus'||env.EF427_DEV_BACKGROUND_MAX_OUTPUT!=='500')return undefined;
 const getApprovedBackgroundConfig=(account:string,job:string,purpose:string)=>{
  const config=loadDevFreeformRuntime(account,ordinaryCredential,env,now,ownerUid,false),t=now();
  if(account!==owner||jobs.get(job)!==purpose||!config||until<=t||until>config.approvedUntil)return undefined;
  return {owner:account,job_id:job,purpose,config:Object.freeze({...config,approvedUntil:until}),backgroundCognitionApproved:true,approvedModel:'qwen3.6-plus',approvedOutputCap:500};
 };
 const verifyBackgroundReadiness=()=>{
  const first=jobs.entries().next().value;const file=env.EF399_DEV_FREEFORM_LEDGER,t=now();
  if(!first||!file||!Number.isSafeInteger(t))return false;
  const a=getApprovedBackgroundConfig(owner,first[0],first[1]);if(!a)return false;
  const worst=a.config.verifiedWorstMicroYuan(8192,500);
  return typeof worst==='number'&&readyExistingBook(file,day(t),worst,ownerUid);
 };
 if(!verifyBackgroundReadiness())return undefined;
 try{const {bindStandingDerivedBudgetOwner}=await import('./account-path-dev/freeform-candidate/cognition-v02/derivedOwnerBindings.mjs');
  return bindStandingDerivedBudgetOwner({enabled:true,environment:'DEV',ownerUid,accountUid,workerUid,workerGid,server,getApprovedBackgroundConfig,verifyBackgroundReadiness,
   reserveJobOnce:async scope=>{const file=env.EF399_DEV_FREEFORM_LEDGER,t=now();return !!file&&!!getApprovedBackgroundConfig(scope.owner,scope.job_id,scope.purpose)&&reserveDerivedJobOnce(file,scope,ownerUid,t);},guardedDispatch,dispatchProvider});
 }catch{return undefined;}
}
