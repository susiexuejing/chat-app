import {createAliyunPnvs, isPnvsScheme} from '../quiz-public/pnvs.mjs';

// Installer dependency only. The caller supplies the approved credential source
// and an independent activation guard. Does not discover roles or read secrets.
export function createRotatingProductionSms({config, loadCredentials, loadSdk, now=Date.now}){
 const {scheme,sign,template,active}=config ?? {};
 if(!isPnvsScheme(scheme)||typeof sign!=='string'||!sign||typeof template!=='string'||!template||
    typeof active!=='function'||typeof loadCredentials!=='function')throw new TypeError('invalid SMS configuration');
 const refreshAheadMs=60_000, retryDelayMs=5_000, loadTimeoutMs=4_000;
 let generation=null, inFlight=null, nextTry=0;
 const allowed=()=>{try{return active()===true;}catch{return false;}};
 const fresh=()=>generation!==null&&generation.expiresAt-now()>refreshAheadMs;
 async function refresh(){
  let timer;
  const abort=new AbortController();
  try{
   const creds=await Promise.race([
    Promise.resolve().then(()=>loadCredentials({signal:abort.signal})),
    new Promise((_,reject)=>{timer=setTimeout(()=>{abort.abort();reject(new Error('SMS credential source timed out'));},loadTimeoutMs);}),
   ]);
   const {expiresAt,keyId,keySecret,token}=creds ?? {};
   if(!allowed()||!Number.isSafeInteger(expiresAt)||expiresAt-now()<=refreshAheadMs||
      [keyId,keySecret,token].some(v=>typeof v!=='string'||!v.trim()))throw new Error('SMS credential unavailable');
   const provider=createAliyunPnvs({scheme,sign,template,keyId,keySecret,token,active:()=>allowed()&&now()<expiresAt},loadSdk);
   return generation={expiresAt,provider};
  }catch{
   generation=null;
   nextTry=now()+retryDelayMs;
   return null;
  }finally{clearTimeout(timer);}
 }
 async function ready(){
  if(!allowed())return null;
  if(fresh())return generation;
  if(now()<nextTry)return null;
  if(!inFlight)inFlight=refresh().finally(()=>{inFlight=null;});
  const current=await inFlight;
  return allowed()&&fresh()?current:null;
 }
 async function use(action,request){
  const current=await ready();
  if(!current)return null;
  // Never replay a provider operation, even if its outcome is uncertain.
  return current.provider[action](request);
 }
 return Object.freeze({
  send: request=>use('send',request),
  verify: request=>use('verify',request),
  health:async()=>({status:await ready()?'ready':'unavailable'}),
 });
}
