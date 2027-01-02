// Independent PRE-FROZEN QA reviewer for a synthetic manifest. Not a general
// psychology classifier and never supplies expected labels to the provider.
// Checks provider's actual proposal; never rewrites or fabricates a candidate.
const id=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[0-9a-f]{12}$/.test(x);
const sha=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const text=(v,n)=>typeof v==='string'&&v.trim()&&v.length<=n;
export function makeFrozenQaReviewer(manifest){
 if(!id(manifest?.account_id)||!text(manifest?.experiment_id,120)||!Array.isArray(manifest.memory)||!Array.isArray(manifest.incidents)||manifest.memory.length>8||manifest.incidents.length>8)return undefined;
 const memories=new Map(),incidents=new Map();
 for(const m of manifest.memory){if(!sha(m.source_hash)||!sha(m.memory_key)||!text(m.category,80)||!['ordinary','sensitive'].includes(m.sensitivity)||memories.has(m.source_hash))return undefined;memories.set(m.source_hash,Object.freeze({...m}));}
 for(const i of manifest.incidents){if(!sha(i.source_hash)||!sha(i.incident_key)||!['independent','same_event','uncertain'].includes(i.identity_assessment)||!['day','month','year','approx','unknown'].includes(i.temporal_precision)||i.event_date!==null&&!/^\d{4}-\d{2}-\d{2}$/.test(i.event_date)||incidents.has(i.source_hash))return undefined;incidents.set(i.source_hash,Object.freeze({...i}));}
 const rule=manifest.pattern;
 if(rule&&(!Array.isArray(rule.required_source_hashes)||rule.required_source_hashes.length<2||!rule.required_source_hashes.every(h=>incidents.has(h))||!Array.isArray(rule.required_terms)||!rule.required_terms.length||!rule.required_terms.every(t=>text(t,40))||!Array.isArray(rule.forbidden_terms)||!rule.forbidden_terms.every(t=>text(t,80))))return undefined;
 return async function review({candidate,plan}){
  if(!candidate||!Array.isArray(plan?.source_refs))return null;
  const get=ref=>plan.source_refs.find(s=>s.source_ref===ref&&s.verified===true&&s.role==='user');
  const base={approved:true,account_id:manifest.account_id,kind:candidate.kind};
  if(candidate.kind==='no_candidate')return {...base,no_candidate_verified:true}; // genuine no-candidate not a quality pass
  if(candidate.kind==='memory_candidate'){
   const s=get(candidate.source_ref),m=memories.get(s?.quote_hash);
   if(!s||!m||s.quote!==candidate.quote||m.category!==candidate.category||m.sensitivity!==candidate.sensitivity)return null;
   return {...base,memory:{source_ref:s.source_ref,durable:true,category:m.category,sensitivity:m.sensitivity,memory_key:m.memory_key}};
  }
  if(candidate.kind!=='pattern_candidate'||!rule||candidate.theories?.length||!Array.isArray(candidate.incidents)||!Array.isArray(candidate.support))return null;
  const combined=candidate.name+' '+candidate.description+' '+candidate.uncertainty;
  if(!rule.required_terms.every(t=>combined.includes(t))||rule.forbidden_terms.some(t=>combined.includes(t)))return null;
  const mapped=[];
  for(const c of candidate.incidents){const s=get(c.source_ref),i=incidents.get(s?.quote_hash);if(!s||!i||s.quote!==c.quote||c.event_date!==i.event_date||c.identity!==i.identity_assessment)return null;mapped.push({source_ref:s.source_ref,incident_key:i.incident_key,identity_assessment:i.identity_assessment,event_date:i.event_date,temporal_precision:i.temporal_precision,source_hash:s.quote_hash});}
  if(!rule.required_source_hashes.every(h=>mapped.some(i=>i.source_hash===h)))return null;
  const support=candidate.support.map(r=>mapped.find(i=>i.source_ref===r));
  if(support.length<2||support.some(i=>!i||i.identity_assessment!=='independent')||new Set(support.map(i=>i.incident_key)).size!==support.length)return null;
  return {...base,pattern_supported:true,theory_support_verified:true,incidents:mapped,theories:[]};
 };
}
