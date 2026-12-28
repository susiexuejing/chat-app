import {createStandingGuardedBailian} from './standingGuardedBailian.mjs';
// Pure adapter in the existing budget-owning service. No listener or credentials
// is created here. The eventual private transport must bind an authenticated
// peer out of band and resolve the pending turn under the existing account session.
const ID=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const unavailable=()=>Object.freeze({status:'unavailable'});
const valid=(p,requestId)=>p?.active===true&&p?.fixture===true&&p.requestId===requestId&&
 typeof p.owner==='string'&&p.owner.length>0&&typeof p.session==='string'&&p.session.length>0&&
 ID.test(p.conversation??'')&&typeof p.text==='string'&&p.text.trim()&&Array.isArray(p.history)&&p.history.length<=16;
const same=(a,b)=>valid(b,a.requestId)&&['owner','session','conversation','requestId','text']
 .every(k=>a[k]===b[k])&&a.history.length===b.history.length&&
 a.history.every((m,i)=>m?.role===b.history[i]?.role&&m?.content===b.history[i]?.content);

export function createOwnerModelRelay({enabled=false,environment,isVerifiedPrivatePeer,resolvePending,
 resolveApproval,createSender=createStandingGuardedBailian,guardedDispatch,dispatchProvider,onProviderTiming}={}){
 if(enabled!==true||environment!=='DEV'||![isVerifiedPrivatePeer,resolvePending,resolveApproval,createSender,guardedDispatch,dispatchProvider].every(x=>typeof x==='function'))
  return async()=>unavailable();
 return async function requestTurn(peer,{requestId,...unexpected}={},signal){
  if(!ID.test(requestId??'')||Object.keys(unexpected).length||signal?.aborted)return unavailable();
  try{
   if(await isVerifiedPrivatePeer(peer)!==true||signal?.aborted)return unavailable();
   const incoming=await resolvePending(peer,requestId,signal);
   if(!valid(incoming,requestId)||signal?.aborted)return unavailable();
   const first={...incoming,history:incoming.history.map(m=>Object.freeze({role:m?.role,content:m?.content}))};
   const stillCurrent=async()=>!signal?.aborted&&await isVerifiedPrivatePeer(peer)===true&&
      !signal?.aborted&&same(first,await resolvePending(peer,requestId,signal))&&!signal?.aborted;
   const send=createSender({enabled:true,guardedDispatch,dispatch:dispatchProvider,onProviderTiming,
    resolveApproval:async session=>{
     if(session!==first.session||!await stillCurrent())return null;
     const a=await resolveApproval(first.owner,first.session,signal);
     return a?.owner===first.owner&&a?.config?.owner===first.owner&&!signal?.aborted?a:null;
    },
    revalidate:async(session,owner)=>session===first.session&&owner===first.owner&&await stillCurrent()});
   return await send({requestId,verifiedSession:first.session,text:first.text,history:first.history,signal});
  }catch{return unavailable();}
 };
}
