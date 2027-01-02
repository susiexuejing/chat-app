// EF426 candidate: dynamic attention-driven, bounded, purpose-authorized reads.
// Never retrieve all user info; no direct provider or embedding/semantic service.
// Keep the authorization receipt server-private; verify again at dispatch.
// The runtime/owner must use the verify function before a paid send (not wired here).
const id=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const int=v=>Number.isSafeInteger(v)&&v>=0;
const text=(v,n)=>typeof v==='string'&&v.trim()&&[...v].length<=n;
const cats=new Set(['life_event','identity_context','role_relationship','communication_preference','value_goal','interest_resource','life_background']);
const list=(v,n,fn)=>Array.isArray(v)&&v.length>0&&v.length<=n&&v.every(fn)&&new Set(v).size===v.length;
const empty=()=>({status:'no_memory',evidence:[],receipt:null});
const canonicalItems=items=>items.map(r=>({id:r.memory_id,v:r.version,excerpt:r.excerpt,origin:r.origin,refs:[...r.source_refs].sort()}));
const equalEvidence=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((e,i)=>e&&Object.keys(e).length===4&&e.ref_id===b[i].ref_id&&e.excerpt===b[i].excerpt&&e.kind===b[i].kind&&e.usable===true&&b[i].usable===true);
export function createPersonalMemoryRetrieval({enabled=false,environment,memoryStore,resolveReadPlan,verifyConversation}={}){
 if(enabled!==true||environment!=='DEV')return Object.freeze({prepare:async()=>empty(),verify:async()=>false});
 if(![memoryStore?.retrieve,resolveReadPlan,verifyConversation].every(f=>typeof f==='function'))throw TypeError('trusted attention/read checks required');
 const issued=new WeakMap();
 async function read(proof,turn,attention,signal){
  if(!id(turn?.conversation_id)||!id(turn?.turn_id)||!id(turn?.attempt_id)||!int(turn?.base_revision)||signal?.aborted||await verifyConversation(proof,turn)!==true)return null;
  // Trusted backend verifies current priority/goal and explicit purpose grant;
  // raw model retrieval instructions cannot be used as an entitlement or query.
  const p=await resolveReadPlan(proof,turn,attention);
  if(!p||p.authorized!==true||p.relevant!==true||p.purpose!=='personalize_chat'||!id(p.grant_id)||!int(p.expected_revision)||!int(p.permission_epoch)||!list(p.terms,6,x=>text(x,60))||!list(p.categories,7,x=>cats.has(x))||signal?.aborted)return null;
  const query={grant_id:p.grant_id,expected_revision:p.expected_revision,permission_epoch:p.permission_epoch,terms:[...p.terms],categories:[...p.categories],max_items:2,max_utf8_bytes:1200};
  const r=await memoryStore.retrieve(proof,query);
  if(r?.status!=='found'||r.revision!==query.expected_revision||r.permission_epoch!==query.permission_epoch||!list(r.items,2,x=>id(x?.memory_id)&&int(x.version)&&text(x.excerpt,600)&&['user_report','user_confirmed','externally_verified'].includes(x.origin)&&list(x.source_refs,30,id)))return null;
  const items=canonicalItems(r.items);if(new Set(items.map(x=>x.id)).size!==items.length)return null;
  const evidence=items.map((i,n)=>({ref_id:'M'+n,excerpt:i.excerpt,kind:'approved_personal_memory',usable:true}));
  // Exact serialized envelope budget, including overhead.
  while(Buffer.byteLength(JSON.stringify(evidence),'utf8')>1600){evidence.pop();items.pop();}
  if(!evidence.length||signal?.aborted||await verifyConversation(proof,turn)!==true)return null;
  return {query,items,evidence};
 }
 return Object.freeze({
  async prepare({proof,turn,attention,signal}={}){
   if(!attention||signal?.aborted)return empty();
   let r;try{r=await read(proof,turn,attention,signal);}catch{return empty();}if(!r)return empty();
   // Only this instance can issue receipts: never trust a client/provider receipt.
   const receipt=Object.freeze({});issued.set(receipt,{turn_id:turn.turn_id,attempt_id:turn.attempt_id,conversation_id:turn.conversation_id,base_revision:turn.base_revision,query:r.query,items:r.items,evidence:r.evidence.map(e=>Object.freeze({...e}))});
   return {status:'selected',evidence:r.evidence.map(e=>({...e})),receipt};
  },
  async verify({proof,turn,attention,receipt,evidence,signal}={}){
   const prior=receipt&&issued.get(receipt);if(!prior||prior.turn_id!==turn?.turn_id||prior.attempt_id!==turn?.attempt_id||prior.conversation_id!==turn?.conversation_id||prior.base_revision!==turn?.base_revision||!equalEvidence(evidence,prior.evidence)||signal?.aborted)return false;
   try{const r=await read(proof,turn,attention,signal);return !!r&&JSON.stringify(r.query)===JSON.stringify(prior.query)&&JSON.stringify(r.items)===JSON.stringify(prior.items)&&equalEvidence(r.evidence,prior.evidence);}catch{return false;}
  },
 });
}
