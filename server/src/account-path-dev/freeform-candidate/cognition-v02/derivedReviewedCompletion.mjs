// Atomic storage of independently reviewed model proposals. All calls use a
// single outer DB transaction and same existing stores/source validators.
// No automatic consent, model call, theoretical proof or raw model write.
const id=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][a-f0-9]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(x);
const rev=x=>Number.isSafeInteger(x)&&x>=0;
const failed=()=>({status:'not_saved'});
export function createDerivedReviewedCompletion({enabled=false,environment,transaction,resolveReview,makeStores}={}){
 if(enabled!==true||environment!=='DEV')return async()=>failed();
 if(![transaction,resolveReview,makeStores].every(f=>typeof f==='function'))throw TypeError('independent review and scoped transaction required');
 return async function complete({proof,claimed,reviewed,provider_request_id,signal}={}){
  if(signal?.aborted||!id(claimed?.job_id)||!['memory_extract','mode_path_analysis'].includes(claimed?.purpose)||!rev(claimed.base_revision)||!rev(claimed.permission_epoch)||!id(provider_request_id))return failed();
  try{return await transaction(async tx=>{
   const r=await resolveReview(tx,proof,claimed,reviewed,provider_request_id);
   // resolveReview must return only independently issued current, immutable
   // review material, never trust model or caller-supplied approved boolean.
   if(!r||r.approved!==true||r.job_id!==claimed.job_id||r.purpose!==claimed.purpose||!id(r.account_id)||signal?.aborted)throw Error('review invalid');
   const stores=await makeStores(tx,r),base={job_id:claimed.job_id,expected_revision:claimed.base_revision,permission_epoch:claimed.permission_epoch};
   if(r.purpose==='memory_extract'){
    if(!id(claimed.grant_id))throw Error('invalid grant');
    const req={...base,grant_id:claimed.grant_id};
    const saved=r.kind==='no_candidate'?await stores.memory.completeWithoutCandidate(proof,req,r.receipt):
     r.kind==='memory_candidate'?await stores.memory.save(proof,req,r.proposal):null;
    if(signal?.aborted||!saved||!['no_candidate','created','already_exists'].includes(saved.status))throw Error('memory not saved');
    return {status:saved.status==='no_candidate'?'no_candidate':'stored'};
   }
   let req=base;
   if(r.kind==='pattern_candidate'){
    if(!id(r.pattern_id)||!Array.isArray(r.incidents)||r.incidents.length<2||r.incidents.length>4||!Array.isArray(r.support)||r.support.length<2||!Array.isArray(r.counter))throw Error('review missing independent evidence');
    const resolved=new Map();
    const ordered=[...r.incidents].sort((a,b)=>Number(a.incident_review?.identity_assessment!=='independent')-Number(b.incident_review?.identity_assessment!=='independent'));
    for(const item of ordered){
     if(signal?.aborted||!id(item.source_ref)||resolved.has(item.source_ref))throw Error('invalid incident');
     const result=await stores.pattern.upsertIncident(proof,req,item.proposal);
     const uncertain=item.incident_review?.identity_assessment==='uncertain';
     if(!(['incident_created','discussion_added','already_recorded'].includes(result?.status)||uncertain&&result?.status==='needs_review'&&rev(result.revision))||!id(result.incident_id))throw Error('invalid incident');
     resolved.set(item.source_ref,result.incident_id);
     if(rev(result.revision))req={...req,expected_revision:result.revision,permission_epoch:result.permission_epoch};
    }
    const support=r.support.map(x=>resolved.get(x)),counter=r.counter.map(x=>resolved.get(x));
    if(!support.every(id)||!counter.every(id)||new Set(support).size!==support.length||new Set(counter).size!==counter.length||support.some(x=>counter.includes(x)))throw Error('not independent');
    const result=await stores.pattern.commitPattern(proof,{...req,pattern_id:r.pattern_id,...(rev(r.base_pattern_revision)?{base_pattern_revision:r.base_pattern_revision}:{})},{...r.proposal,support,counter});
    if(result?.status!=='stored'||!rev(result.revision))throw Error('pattern not saved');
    req={...req,expected_revision:result.revision,permission_epoch:result.permission_epoch};
   }else if(r.kind!=='no_candidate')throw Error('invalid kind');
   const complete=await stores.pattern.completeJob(proof,req,r.receipt);
   if(signal?.aborted||complete?.status!=='succeeded')throw Error('job not completed');
   return {status:r.kind==='no_candidate'?'no_candidate':'stored'};
  });}catch{return failed();}
 };
}
