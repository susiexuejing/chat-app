const requestId=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const match=(a,b)=>a?.owner===b?.owner&&a?.thread===b?.thread&&a?.session===b?.session;
const closed=()=>({choices:[]});

// Only an injected, authenticated local transport can resolve in-flight work.
// This queue is never exposed as HTTP and keeps no dialogue after the call ends.
export function composePendingTurnHandoff({
 enabled=false,environment,resolveScope,requestFromBudgetOwner,maxActive=4,
}={}){
 if(enabled!==true||environment!=='DEV'||![resolveScope,requestFromBudgetOwner].every(f=>typeof f==='function')||
    !Number.isSafeInteger(maxActive)||maxActive<1||maxActive>8)return undefined;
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
 return Object.freeze({resolvePending,sendWithSharedBudget});
}

