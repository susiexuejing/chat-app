import {randomBytes} from 'node:crypto';
import {fromQuestionChoices} from '../../qa/ef394-pnvs-offline/approved-quiz93.mjs';

const HOST='ceshi.douhaoyu.cn', ORIGIN='https://'+HOST, ROOT='/ceshi/api/auth/v1/';
const BIND='__Secure-ef_ceshi_prod_bind', SESSION='__Secure-ef_ceshi_prod_session';
const HEX64=/^[0-9a-f]{64}$/, HEX32=/^[0-9a-f]{32}$/;
const JSON_TYPE=/^application\/json(?:\s*;\s*charset=utf-8)?$/i;
const actions=new Map([
 ['POST challenge',['send',['phone','requestId','consent']]],
 ['POST verify',['verify',['phone','code','challengeId','consent']]],
 ['POST result',['save',['submissionId','choices']]],
 ['GET result',['read',[]]],
 ['POST kindness-result',['saveKindness',['submissionId','answers']]],
 ['GET kindness-result',['readKindness',[]]],
 ['POST logout',['logout',[]]],
]);
const is=(regex,value)=>typeof value==='string'&&regex.test(value);
const cookie=(name,value,seconds)=>name+'='+value+'; Max-Age='+seconds+'; Path='+ROOT+'; Secure; HttpOnly; SameSite=Strict';
const result=(http,body,cookies=[])=>({http,body,headers:{
 'Cache-Control':'no-store','Content-Type':'application/json; charset=utf-8',
 'X-Content-Type-Options':'nosniff',...(cookies.length?{'Set-Cookie':cookies}:{}),
}});
const notFound=()=>result(404,{status:'not-found'});
const invalid=()=>result(400,{status:'invalid-request'});
const notVerified=()=>result(422,{status:'not-verified'});
const unavailable=()=>result(503,{status:'try-again'});
function cookiesOf(raw){
 if(raw===undefined)return {};
 if(typeof raw!=='string'||raw.length>8192)return null;
 const values={};
 for(const item of raw.split(';')){
  const s=item.trim(),eq=s.indexOf('='),name=eq<0?s:s.slice(0,eq).trim();
  const k=name===BIND?'bind':name===SESSION?'session':null;
  if(k===null)continue;
  if(eq<0||Object.hasOwn(values,k)||!is(HEX64,s.slice(eq+1)))return null;
  values[k]=s.slice(eq+1);
 }
 return values;
}

// Review candidate only. No listener and no credential discovery. verifiedIngress
// can only be supplied by the future native adapter after validating its HTTPS
// edge and Unix peer. It is never derived from a request header or JSON property.
export function createProductionQuizTransport({service,enabled=false}={}){
 return async function dispatch(req,verifiedIngress=false){
  if(enabled!==true||verifiedIngress!==true)return notFound();
  const {method,path,headers={},rawBody=''}=req??{};
  if(!headers||typeof headers!=='object'||headers.host!==HOST||typeof path!=='string'||!path.startsWith(ROOT))
   return notFound();
  const entry=actions.get(method+' '+path.slice(ROOT.length));
  if(!entry)return notFound();
  if((headers.origin!==undefined&&headers.origin!==ORIGIN)||
     (headers['sec-fetch-site']!==undefined&&headers['sec-fetch-site']!=='same-origin')||
     (method==='POST'&&headers.origin!==ORIGIN))return result(403,{status:'not-permitted'});
  const jar=cookiesOf(headers.cookie);
  if(!jar||typeof rawBody!=='string'||Buffer.byteLength(rawBody)>12288)return invalid();
  let body={};
  if(method==='POST'){
   if(!is(JSON_TYPE,headers['content-type']))return invalid();
   try{body=JSON.parse(rawBody);}catch{return invalid();}
   if(!body||typeof body!=='object'||Array.isArray(body))return invalid();
  }else if(rawBody!=='')return invalid();
  const [action,fields]=entry;
  if(Object.keys(body).length!==fields.length||fields.some(field=>!Object.hasOwn(body,field)))return invalid();
  try{
   if(action==='send'){
    if(body.consent!==true)return result(400,{status:'consent-required'});
    if(!is(HEX32,body.requestId))return invalid();
    const bind=jar.bind??randomBytes(32).toString('hex');
    const r=await service.send({bind,phone:body.phone,consent:true});
    return r?.status==='pending'&&is(HEX32,r.challengeId)?
     result(200,{status:'pending',challengeId:r.challengeId},[cookie(BIND,bind,900)]):notVerified();
   }
   if(action==='verify'){
    if(body.consent!==true)return result(400,{status:'consent-required'});
    if(!jar.bind)return notVerified();
    const r=await service.verify({bind:jar.bind,phone:body.phone,consent:true,code:body.code,challengeId:body.challengeId});
    return r?.status==='verified'&&is(HEX64,r.session)?
     result(200,{status:'verified'},[cookie(BIND,jar.bind,900),cookie(SESSION,r.session,900)]):notVerified();
   }
   let response;
   if(action==='save'){
    let answers;
    try{answers=fromQuestionChoices(body.choices);}catch{return result(400,{status:'invalid-submission'});}
    response=await service.save({...jar,submissionId:body.submissionId,answers});
   }else if(action==='saveKindness'){
    response=await service.saveKindness({...jar,submissionId:body.submissionId,answers:body.answers});
   }else response=await service[action](jar);
   const s=response?.status;
   if(s==='login-required')return result(401,{status:s});
   if(s==='submission-conflict')return result(409,{status:s});
   if(s==='invalid-submission')return result(400,{status:s});
   if(action==='logout'&&s==='signed-out')return result(200,{status:s},[cookie(SESSION,'',0),cookie(BIND,'',0)]);
   if((action==='save'&&s==='saved')||(action==='read'&&s==='signed-in'))
    return result(200,{status:s,report:response.report});
   if(action==='saveKindness'&&s==='saved')return result(200,{status:s,kindnessReport:response.kindnessReport});
   if(action==='readKindness'&&s==='signed-in')return result(200,{status:s,kindnessHistory:response.kindnessHistory});
   return unavailable();
  }catch{return unavailable();}
 };
}
