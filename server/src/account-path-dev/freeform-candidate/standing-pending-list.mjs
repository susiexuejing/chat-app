import {combinePendingView,boundedPendingResponse} from './pending-view.mjs';
const BASE='/ceshi/api/auth/v1/chat-path';
const login=()=>({http:401,headers:{'Cache-Control':'no-store','Content-Type':'application/json; charset=utf-8'},body:{status:'login-required'}});
const same=(a,b)=>a?.active===true&&b?.active===true&&a.fixture===true&&b.fixture===true&&
 typeof a.owner==='string'&&a.owner!==''&&a.owner===b.owner&&typeof a.session==='string'&&a.session!==''&&a.session===b.session;
export function withStandingPendingRead({
 dispatchStanding,enabled=false,environment,resolveCurrent,listOwnedPending,
}={}){
 if(typeof dispatchStanding!=='function')throw TypeError('existing dispatcher required');
 const active=enabled===true&&environment==='DEV'&&typeof resolveCurrent==='function'&&typeof listOwnedPending==='function';
 return async function dispatch(req,verified=false){
  if(!active||verified!==true||req?.method!=='GET'||req.url!==BASE)return dispatchStanding(req,verified);
  // Establish the exact fixture session before and after the legacy query, and
  // again after the new read. The legacy dispatcher keeps its own auth checks.
  const check=async()=>{try{return !req.signal?.aborted?await resolveCurrent(req.headers?.cookie,req.signal):null;}catch{return null;}};
  const first=await check();
  const old=await dispatchStanding(req,verified);
  if(old?.http!==200||old.body?.status!=='signed-in')return old;
  if(!same(first,await check())||req.signal?.aborted)return login();
  let rows;
  try{rows=await listOwnedPending(first.owner,first.session,req.signal,first.proof);}catch{
   // Existing entries are still usable when optional storage is offline.
   return same(first,await check())&&!req.signal?.aborted?old:login();
  }
  if(!same(first,await check())||req.signal?.aborted)return login();
  if(!Array.isArray(rows))return old;
  const all=combinePendingView({enabled:true,owner:first.owner,legacy:old.body,pending:rows});
  const safe=boundedPendingResponse({legacy:old.body,response:all});
  return safe===old.body?old:{...old,body:safe};
 };
}
