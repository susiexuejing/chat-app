import {composeVisibleFreeformAccount} from './composeVisibleFreeformAccount.mjs';
import {createStandingGuardedBailian} from './standingGuardedBailian.mjs';

const usable=x=>['owner','thread','session'].every(k=>typeof x?.[k]==='string'&&x[k].length>0);
const same=(a,b)=>usable(a)&&usable(b)&&a.owner===b.owner&&a.thread===b.thread&&a.session===b.session;

// Default off. Only this existing shared guard reserves provider budget.
// The first check below is account admission and never reserves a second time.
// The caller owns the live resolver, already-approved sender and database.
export function prepareStandingFreeformAccount({
 enabled=false,environment,resolveScope,resolveApproval,guardedDispatch,dispatch,transaction,onUsage,now=Date.now,
}={}) {
 if(enabled!==true||environment!=='DEV'||
   ![resolveScope,resolveApproval,guardedDispatch,dispatch,transaction,onUsage,now].every(v=>typeof v==='function'))return undefined;
 const resolve=async session=>{const scope=await resolveScope(session);return usable(scope)?scope:null;};
 const reserve=async session=>await resolve(session)?'admitted':'login-required';
 async function sendAdmitted(payload) {
   const scope=await resolve(payload.verifiedSession);
   if(!same(scope,payload.scope)||payload.signal?.aborted)return {choices:[]};
   const send=createStandingGuardedBailian({enabled:true,guardedDispatch,dispatch,
     resolveApproval:async session=>{
       if(!same(await resolve(session),scope))return null;
       const approval=await resolveApproval(session);
       return approval?.owner===scope.owner&&approval.config?.owner===scope.owner?approval:null;
     },
     revalidate:async (session,owner)=>owner===scope.owner&&same(await resolve(session),scope),
   });
   return send(payload);
 }
 return composeVisibleFreeformAccount({enabled,environment,resolveScope:resolve,reserve,sendAdmitted,transaction,onUsage,now});
}
