import {Buffer} from 'node:buffer';
const origin='https://dev.douhaoyu.cn';
const path='/ceshi/api/auth/v1/chat-path/turn';
const baseHeaders={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const result=(http,status)=>({http,headers:baseHeaders,body:{status}});
const hidden=()=>result(404,'not-found');
const unavailable=()=>result(503,'try-again');
const ops=Object.freeze({latest:['operation'],list:['operation','before'],read:['operation','conversation','after']});
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));
export function createReadOnlyHistory({enabled=false,environment,dispatchExisting,resolveExistingSession,authorizeFixtureAccount,resolveAdmittedAccount,history}={}){
 if(typeof dispatchExisting!=='function')throw new TypeError('missing existing dispatcher');
 if(enabled!==true||environment!=='DEV')return dispatchExisting;
 if(![resolveExistingSession,authorizeFixtureAccount,resolveAdmittedAccount,history?.list,history?.read].every(fn=>typeof fn==='function'))
  throw new TypeError('missing history dependencies');
 return async function dispatch(req,trusted){
  if(req?.method!=='POST'||req?.path!==path)return dispatchExisting(req,trusted);
  if(trusted!==true||req.headers?.host!=='dev.douhaoyu.cn')return hidden();
  if(req.headers.origin!==origin||![undefined,'same-origin','none'].includes(req.headers['sec-fetch-site']))return result(403,'not-permitted');
  if(req.signal?.aborted)return unavailable();
  if(typeof req.rawBody!=='string'||Buffer.byteLength(req.rawBody)>4096||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type']??''))
    return result(400,'invalid-request');
  let input;
  try {input=JSON.parse(req.rawBody);} catch {return result(400,'invalid-request');}
  const op=input?.operation;
  if(typeof op!=='string'||!Object.hasOwn(ops,op))return hidden();
  if(!exact(input,ops[op])||(op==='list'&&input.before!==null&&!exact(input.before,['id','updatedAt'])))
    return result(400,'invalid-request');
  if(typeof req.headers.cookie!=='string'||!req.headers.cookie||Buffer.byteLength(req.headers.cookie)>8192)
    return result(401,'login-required');
  try {
   const proof=await resolveExistingSession(req.headers.cookie);
   if(!proof)return result(401,'login-required');
   if(await authorizeFixtureAccount(proof)!==true)return hidden();
   const owner=await resolveAdmittedAccount(proof);
   if(!owner?.id)return result(401,'login-required');
   if(req.signal?.aborted)return unavailable();
   const data=op==='read'?await history.read(owner.id,input.conversation,input.after):
      await history.list(owner.id,op==='latest'?null:input.before);
   const confirmed=await resolveAdmittedAccount(proof);
   if(req.signal?.aborted)return unavailable();
   if(confirmed?.id!==owner.id)return result(401,'login-required');
   if(!data||typeof data!=='object')return unavailable();
   if(data.status==='invalid-request')return result(400,'invalid-request');
   if(data.status==='not-current')return result(409,'not-current');
   if((op==='read'&&data.status!=='transcript')||(op!=='read'&&data.status!=='history'))return unavailable();
   return {http:200,headers:baseHeaders,body:op==='latest'?{status:'latest',thread:data.items[0]??null,readOnly:true}:{...data,readOnly:true}};
  } catch { return unavailable(); }
 };
}
