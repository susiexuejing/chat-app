import {createHash} from 'node:crypto';
import {extractPersonalMemoryEvidence} from './cognition-v02/modelEnvelope.mjs';
const requestId=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const match=(a,b)=>a?.owner===b?.owner&&a?.thread===b?.thread&&a?.session===b?.session;
const closed=()=>({choices:[]});

// Only an injected, authenticated local transport can resolve in-flight work.
// This queue is never exposed as HTTP and keeps no dialogue after the call ends.
export function composePendingTurnHandoff({
 enabled=false,environment,resolveScope,requestFromBudgetOwner,maxActive=4,enableCognition=false,verifyCognitionPlan,
}={}){
 if(enabled!==true||environment!=='DEV'||![resolveScope,requestFromBudgetOwner].every(f=>typeof f==='function')||
    !Number.isSafeInteger(maxActive)||maxActive<1||maxActive>8||enableCognition===true&&typeof verifyCognitionPlan!=='function')return undefined;
 const active=new Map();
 function copyHistory(rows){
   if(!Array.isArray(rows)||rows.length>12)return null;
   const data=[];
   for(const [i,x] of rows.entries()){
     if(x?.role!==(i%2===0?'user':'assistant')||typeof x.content!=='string'||
        !x.content.trim()||Array.from(x.content).length>(i%2===0?1200:900))return null;
     data.push(Object.freeze({role:x.role,content:x.content}));
   }
   return data.length%2===0?Object.freeze(data):null;
 }
 async function resolvePending(id,signal){
   const row=active.get(id);
   if(!row||signal?.aborted||row.signal.aborted)return null;
   const live=await resolveScope(row.proof);
   if(!live||!match(row.scope,live)||active.get(id)!==row||signal?.aborted||row.signal.aborted)return null;
   if(row.cognition===true&&(await verifyCognitionPlan(row.proof,row.scope,row.turn,signal)!==true||row.verifyEvidence&&await row.verifyEvidence(signal)!==true))return null;
   if(active.get(id)!==row||signal?.aborted||row.signal.aborted)return null;
   return row.turn;
 }
 async function sendWithSharedBudget(payload){
   const id=payload?.requestId;
   if(!requestId.test(id??'')||typeof payload.text!=='string'||!payload.text.trim()||
      Array.from(payload.text).length>1200||payload.signal?.aborted||
      active.has(id)||active.size>=maxActive)return closed();
   const history=copyHistory(payload.history);
   if(!history)return closed();
   const scope=await resolveScope(payload.verifiedSession);
   if(!scope||!match(scope,payload.scope)||!requestId.test(scope.thread??'')||payload.signal?.aborted||
      active.has(id)||active.size>=maxActive)return closed();
   const deadline=AbortSignal.timeout(20000);
   const signal=payload.signal?AbortSignal.any([payload.signal,deadline]):deadline;
   const turn=Object.freeze({active:true,fixture:true,owner:scope.owner,session:scope.session,
     conversation:scope.thread,requestId:id,text:payload.text,history});
   const row=Object.freeze({scope,proof:payload.verifiedSession,turn,signal});
   active.set(id,row);
   const clear=()=>{if(active.get(id)===row)active.delete(id);};
   signal.addEventListener('abort',clear,{once:true});
   try{
     const result=await requestFromBudgetOwner({requestId:id},signal);
     return signal.aborted?closed():result;
   }catch{return closed();}
   finally{signal.removeEventListener('abort',clear);clear();}
 }
 async function sendCognitionPlan(payload){
   if(enableCognition!==true||!payload||payload.signal?.aborted)return closed();
   const id=payload.provider_request_id;
   if(!requestId.test(id??'')||!requestId.test(payload.attempt_id??'')||typeof payload.body!=='string'||Buffer.byteLength(payload.body)>8192||
      createHash('sha256').update(payload.body,'utf8').digest('hex')!==payload.body_sha256||
      !Number.isSafeInteger(payload.state_revision)||!Number.isSafeInteger(payload.permission_epoch)||active.has(id)||active.size>=maxActive)return closed();
   const scope=await resolveScope(payload.verifiedSession);
   if(!scope||!match(scope,payload.scope)||!requestId.test(scope.thread??'')||payload.signal?.aborted||active.has(id)||active.size>=maxActive)return closed();
   // Plan is immutable, associated with the same verified owner/session/thread.
   // verifyCognitionPlan is trusted DB-based caller validation, not a body flag.
   const turn=Object.freeze({provider_request_id:id,owner:scope.owner,session:scope.session,conversation_id:scope.thread,
     attempt_id:payload.attempt_id,state_revision:payload.state_revision,permission_epoch:payload.permission_epoch,body:payload.body,body_sha256:payload.body_sha256});
   const window=AbortSignal.timeout(20000);
   const signal=payload.signal?AbortSignal.any([payload.signal,window]):window;
   const memory=extractPersonalMemoryEvidence(turn.body);
   if(memory===null||memory.length&&typeof payload.verifyEvidence!=='function')return closed();
   const verifySelected=payload.verifyEvidence;
   const verifyEvidence=memory.length?async latestSignal=>{try{return !latestSignal?.aborted&&await verifySelected({evidence:memory.map(e=>({...e})),signal:latestSignal??signal})===true;}catch{return false;}}:null;
   if(await verifyCognitionPlan(payload.verifiedSession,scope,turn,signal)!==true||verifyEvidence&&await verifyEvidence(signal)!==true||signal.aborted||active.has(id)||active.size>=maxActive)return closed();
   const row=Object.freeze({scope,proof:payload.verifiedSession,turn,signal,cognition:true,verifyEvidence});
   active.set(id,row);const clear=()=>{if(active.get(id)===row)active.delete(id);};signal.addEventListener('abort',clear,{once:true});
   try{const result=await requestFromBudgetOwner({requestId:id,cognition:true},signal);return signal.aborted?closed():result;}
   catch{return closed();}finally{signal.removeEventListener('abort',clear);clear();}
 }
 return Object.freeze({resolvePending,sendWithSharedBudget,...(enableCognition===true?{sendCognitionPlan}:{})});
}

