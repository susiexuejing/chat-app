// EF426/427 shared real-source adapters. Model proposals are untrusted; the
// source gate reads persisted user turns and checks account, version, hash,
// revocation and purpose. Independent semantic review supplies eligibility and
// classification; this adapter deliberately does not invent paraphrases or dates.
import {randomUUID,createHash} from 'node:crypto';
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const hash=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const length=(v,n)=>typeof v==='string'&&v.trim()&&[...v].length<=n;
const cats=new Set(['life_event','identity_context','role_relationship','communication_preference','value_goal','interest_resource','life_background']);
const precision=new Set(['day','month','year','approx','unknown']);
const cDay=v=>{const ms=Date.parse(v);return Number.isFinite(ms)?new Date(ms+8*3600*1000).toISOString().slice(0,10):null;};
const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
export function createDerivedSourceValidators({sourceGate,reviewMemory,reviewIncident,newId=randomUUID}={}){
 if(![sourceGate?.validate,sourceGate?.checkBundle,reviewMemory,reviewIncident,newId].every(f=>typeof f==='function'))throw TypeError('trusted source and independent review required');
 async function source(tx,auth,p,purpose){
  if(!uuid(auth?.account_id)||!p||!uuid(p.source_ref)||!hash(p.quote_hash)||!length(p.source_version,100))return null;
  const s=await sourceGate.validate(tx,auth,{source_ref:p.source_ref,source_version:p.source_version,quote_hash:p.quote_hash},purpose);
  if(!s||s.account_id!==auth.account_id||s.role!=='user'||!length(s.quote,600)||!cDay(s.created_at)||p.excerpt!==s.quote||createHash('sha256').update(s.quote,'utf8').digest('hex')!==s.quote_hash)return null;
  return s;
 }
 return Object.freeze({
  async validateMemory(tx,auth,p){
   const s=await source(tx,auth,p,'memory_extract');if(!s)return null;
   const r=await reviewMemory(tx,auth,{source:s,proposal:p});
   if(!r||r.approved!==true||r.durable!==true||!cats.has(r.category)||!['ordinary','sensitive'].includes(r.sensitivity)||!hash(r.memory_key))return null;
   if(r.memory_id!==undefined&&!uuid(r.memory_id)||r.subtype!==undefined&&!length(r.subtype,100))return null;
   return {memory_id:r.memory_id??newId(),memory_key:r.memory_key,category:r.category,subtype:r.subtype??null,value:{literal:s.quote},excerpt:s.quote,origin:'user_report',observed_at:s.created_at,temporal_precision:'unknown',sensitivity:r.sensitivity,source:s};
  },
  async validateIncident(tx,auth,p){
   const s=await source(tx,auth,p,'mode_path_analysis');if(!s)return null;
   const r=await reviewIncident(tx,auth,{source:s,proposal:p});
   if(!r||r.approved!==true||!hash(r.incident_key)||!['independent','same_event','uncertain'].includes(r.identity_assessment)||!precision.has(r.temporal_precision)||r.event_date!=null&&!date(r.event_date)||r.temporal_precision==='unknown'&&r.event_date!=null)return null;
   return {incident_id:newId(),discussion_id:newId(),incident_key:r.incident_key,identity_assessment:r.identity_assessment,description:s.quote,excerpt:s.quote,event_date:r.event_date??null,temporal_precision:r.temporal_precision,source:{...s,discussion_date:cDay(s.created_at)}};
  },
  checkMemorySources:(tx,auth,refs)=>sourceGate.checkBundle(tx,auth,refs,'personalize_chat'),
  checkPatternSources:(tx,auth,refs)=>sourceGate.checkBundle(tx,auth,refs,'mode_path_analysis'),
 });
}
