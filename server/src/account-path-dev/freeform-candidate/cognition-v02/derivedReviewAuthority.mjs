// Ephemeral server review receipts. A provider candidate is evidence for
// independent review; a caller/model boolean is never storage authorization.
import {randomUUID} from 'node:crypto';
const id=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][a-f0-9]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(x);
const hash=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const rev=x=>Number.isSafeInteger(x)&&x>=0;
const text=(x,n)=>typeof x==='string'&&x.trim()&&[...x].length<=n;
const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
const precision=new Set(['day','month','year','approx','unknown']);
export function createDerivedReviewAuthority({enabled=false,environment,reviewEvidence,authorizeCurrent,now=Date.now,newId=randomUUID}={}){
 if(enabled!==true||environment!=='DEV')return Object.freeze({review:async()=>null,resolve:async()=>null});
 if(![reviewEvidence,authorizeCurrent,now,newId].every(f=>typeof f==='function'))throw TypeError('independent evidence review and current job required');
 const issued=new WeakMap();
 function proposal(source,quote){return {source_ref:source.source_ref,source_version:source.source_version,quote_hash:source.quote_hash,excerpt:quote};}
 return Object.freeze({
 async review({proof,claimed,candidate,plan,provider_request_id,signal}={}){
  if(!candidate||!claimed||!id(claimed.job_id)||!id(provider_request_id)||!rev(claimed.base_revision)||!rev(claimed.permission_epoch)||signal?.aborted||plan?.purpose!==claimed.purpose)return null;
  try{
   const decision=await reviewEvidence({proof,claimed,candidate,plan,provider_request_id,signal});
   if(decision?.approved!==true||!id(decision.account_id)||decision.kind!==candidate.kind||signal?.aborted)return null;
   let material={approved:true,job_id:claimed.job_id,purpose:claimed.purpose,account_id:decision.account_id,kind:candidate.kind};
   const source=ref=>plan.source_refs.find(s=>s.source_ref===ref&&s.verified===true&&s.role==='user');
   if(candidate.kind==='memory_candidate'){
    const s=source(candidate.source_ref),m=decision.memory;
    if(claimed.purpose!=='memory_extract'||!s||s.quote!==candidate.quote||m?.source_ref!==candidate.source_ref||m.durable!==true||m.category!==candidate.category||m.sensitivity!==candidate.sensitivity||!hash(m.memory_key))return null;
    material={...material,proposal:proposal(s,candidate.quote),memory_review:{...m,approved:true}};
   }else if(candidate.kind==='pattern_candidate'){
    if(claimed.purpose!=='mode_path_analysis'||!Array.isArray(decision.incidents)||decision.incidents.length!==candidate.incidents.length||!text(candidate.name,80)||!text(candidate.description,800)||!text(candidate.uncertainty,500)||decision.pattern_supported!==true||decision.theory_support_verified!==true)return null;
    const mapped=[];
    for(const i of candidate.incidents){
     const s=source(i.source_ref),matches=decision.incidents.filter(x=>x.source_ref===i.source_ref),d=matches[0];
     if(matches.length!==1||!s||s.quote!==i.quote||!hash(d.incident_key)||!['independent','same_event','uncertain'].includes(d.identity_assessment)||!precision.has(d.temporal_precision)||d.event_date!==null&&!date(d.event_date)||d.temporal_precision==='unknown'&&d.event_date!==null)return null;
     mapped.push({source_ref:i.source_ref,proposal:proposal(s,i.quote),incident_review:{...d,approved:true}});
    }
    const support=candidate.support.map(r=>mapped.find(x=>x.source_ref===r));
    if(support.length<2||support.some(x=>!x||x.incident_review.identity_assessment!=='independent')||new Set(support.map(x=>x.incident_review.incident_key)).size!==support.length)return null;
    if(candidate.counter.some(r=>!mapped.some(x=>x.source_ref===r&&x.incident_review.identity_assessment!=='uncertain')))return null;
    if(candidate.theories.some(t=>!decision.theories?.some(x=>x.theory_id===t.theory_id&&x.version===t.version&&x.support_verified===true&&text(x.source_ref,300))))return null;
    const patternId=decision.pattern_id??newId();if(!id(patternId)||decision.pattern_id!==undefined&&!rev(decision.base_pattern_revision))return null;
    material={...material,pattern_id:patternId,...(decision.pattern_id?{base_pattern_revision:decision.base_pattern_revision}:{}),incidents:mapped,support:candidate.support,counter:candidate.counter,proposal:{name:candidate.name,description:candidate.description,uncertainty:candidate.uncertainty,theories:candidate.theories.map(t=>{const d=decision.theories.find(x=>x.theory_id===t.theory_id&&x.version===t.version);return {theory_id:t.theory_id,version:t.version,source_ref:d.source_ref,rationale:t.rationale}})}};
   }else if(candidate.kind!=='no_candidate'||decision.no_candidate_verified!==true)return null;
   const receipt=Object.freeze({approved:true});issued.set(receipt,{material:JSON.parse(JSON.stringify(material)),provider_request_id,base_revision:claimed.base_revision,permission_epoch:claimed.permission_epoch,expires_at:now()+600000});
   return receipt;
  }catch{return null;}
 },
 async resolve(tx,proof,claimed,reviewed,provider_request_id){
  const r=reviewed&&issued.get(reviewed);if(!r||r.expires_at<=now()||r.provider_request_id!==provider_request_id||r.material.job_id!==claimed?.job_id||r.material.purpose!==claimed?.purpose||r.base_revision!==claimed.base_revision||r.permission_epoch!==claimed.permission_epoch)return null;
  try{const a=await authorizeCurrent(tx,proof,claimed,r.material.account_id);if(a!==true)return null;return {...JSON.parse(JSON.stringify(r.material)),receipt:reviewed};}catch{return null;}
 }
 });
}
