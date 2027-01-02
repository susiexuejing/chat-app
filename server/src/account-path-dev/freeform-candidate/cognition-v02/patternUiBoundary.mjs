// New account-scoped candidate route; no registration in the running account
// service yet. Existing EF404/417 UI/data routes are not replaced. No demo
// fallback or practice-generation API. Same-origin verified DEV session only.
import {Buffer} from 'node:buffer';
const BASE='/ceshi/api/auth/v1/cognition-pattern',HOST='dev.douhaoyu.cn',ORIGIN='https://'+HOST;
const id=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const rev=v=>Number.isSafeInteger(v)&&v>=0;
const text=(v,m)=>typeof v==='string'&&v.trim()&&[...v].length<=m;
const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const res=(http,body)=>({http,headers:{'Cache-Control':'no-store','Content-Type':'application/json; charset=utf-8'},body});
const status=(n,s)=>res(n,{status:s});
const gone=()=>status(404,'not-found');const bad=()=>status(400,'invalid-request');const unavailable=()=>status(503,'try-again');
function bounded(base,items,partial=false){const shown=[];for(const row of items){if(Buffer.byteLength(JSON.stringify({...base,items:[...shown,row],partial:true}))>7900){partial=true;break;}shown.push(row);}if(!shown.length&&items.length)return null;return {...base,items:shown,...(partial?{partial:true}:{})};}
function listBody(r){if(!rev(r.revision)||!rev(r.permission_epoch)||!Array.isArray(r.items)||r.items.length>50)return null;const seen=new Set(),items=[];for(const p of r.items){const v=Number(p.revision);if(!id(p.pattern_id)||seen.has(p.pattern_id)||!text(p.name,80)||!text(p.description,800)||!text(p.uncertainty,500)||!rev(v)||!rev(p.independent_count)||p.independent_count<2||!rev(p.discussion_count)||p.discussion_count<p.independent_count||!['unseen','accepted','corrected'].includes(p.user_state))return null;seen.add(p.pattern_id);items.push({pattern_id:p.pattern_id,name:p.name,description:p.description,uncertainty:p.uncertainty,pattern_revision:v,independent_count:p.independent_count,discussion_count:p.discussion_count,user_state:p.user_state});}return bounded({status:'ready',revision:r.revision,permission_epoch:r.permission_epoch},items,r.items.length===50);}
function pathBody(r,idArg){if(r.pattern_id!==idArg||!text(r.name,80)||!rev(r.pattern_revision)||!rev(r.revision)||!rev(r.permission_epoch)||!Array.isArray(r.items)||r.items.length>100)return null;const seen=new Set(),items=[];for(const p of r.items){if(!id(p.path_id)||!id(p.incident_id)||seen.has(p.path_id)||!date(p.discussion_date)||p.event_date!==null&&!date(p.event_date)||!text(p.excerpt,600)||!['support','counter'].includes(p.evidence_role)||p.entry_type!=='EXPERIENCE_DISCUSSION')return null;seen.add(p.path_id);items.push({path_id:p.path_id,incident_id:p.incident_id,discussion_date:p.discussion_date,event_date:p.event_date,excerpt:p.excerpt,evidence_role:p.evidence_role,entry_type:p.entry_type});}return bounded({status:'ready',pattern_id:r.pattern_id,name:r.name,pattern_revision:r.pattern_revision,revision:r.revision,permission_epoch:r.permission_epoch},items,r.partial===true);}
export function createPatternUiBoundary({enabled=false,environment,resolveExistingSession,authorizePatternSurface,store}={}){
 if(enabled!==true||environment!=='DEV')return async()=>gone();
 if(![resolveExistingSession,authorizePatternSurface,store?.list,store?.path,store?.edit].every(f=>typeof f==='function'))throw TypeError('trusted mode dependencies required');
 return async function dispatch({method,url,headers,rawBody,signal}={},verifiedIngress=false){
  if(verifiedIngress!==true||url!==BASE||headers?.host!==HOST||method!=='POST')return gone();
  if(headers.origin!==ORIGIN||headers['sec-fetch-site']!==undefined&&!['same-origin','none'].includes(headers['sec-fetch-site']))return status(403,'not-permitted');
  if(headers.cookie===undefined)return status(401,'login-required');
  if(typeof headers.cookie!=='string'||Buffer.byteLength(headers.cookie)>8192||typeof rawBody!=='string'||Buffer.byteLength(rawBody)>2048||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(headers['content-type']??''))return bad();
  let p;try{p=JSON.parse(rawBody);}catch{return bad();}
  const list=p?.operation==='list'&&exact(p,['operation']);const path=p?.operation==='detail'&&exact(p,['operation','pattern_id'])&&id(p.pattern_id);
  const edit=['rename','accept','reject','withdraw'].includes(p?.operation)&&exact(p,['operation','pattern_id','expected_revision','permission_epoch','base_pattern_revision',...(p.operation==='rename'?['name']:[])])&&id(p.pattern_id)&&[p.expected_revision,p.permission_epoch,p.base_pattern_revision].every(rev)&&(p.operation!=='rename'||text(p.name,80));
  if(!list&&!path&&!edit)return bad();if(signal?.aborted)return unavailable();
  try{const proof=await resolveExistingSession(headers.cookie);if(!proof)return status(401,'login-required');if(await authorizePatternSurface(proof,p.operation)!==true)return gone();if(signal?.aborted)return unavailable();
   const r=list?await store.list(proof):path?await store.path(proof,p.pattern_id):await store.edit(proof,{action:p.operation,pattern_id:p.pattern_id,expected_revision:p.expected_revision,permission_epoch:p.permission_epoch,base_pattern_revision:p.base_pattern_revision,...(p.operation==='rename'?{name:p.name.trim()}: {})});
   if(r?.status==='ready'){const body=list?listBody(r):path?pathBody(r,p.pattern_id):null;return body?res(200,body):unavailable();}
   if(r?.status==='updated'&&edit&&rev(r.pattern_revision)&&rev(r.revision)&&rev(r.permission_epoch))return res(200,{status:'updated',pattern_revision:r.pattern_revision,revision:r.revision,permission_epoch:r.permission_epoch});
   if(['denied','not_found'].includes(r?.status))return gone();if(['stale','conflict'].includes(r?.status))return status(409,'not-current');if(r?.status==='invalid')return bad();return unavailable();
  }catch{return unavailable();}
 };
}
