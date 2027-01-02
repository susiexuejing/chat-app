// Optional DEV-only bridge: one process-local receipt per verified server attempt.
// This does not authorize memory access, select a search term, grant consent or
// make a model request. The supplied retrieval object owns all DB checks.
const uid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
const valid=t=>uid(t?.conversation_id)&&uid(t?.turn_id)&&uid(t?.attempt_id)&&Number.isSafeInteger(t.base_revision)&&t.base_revision>=0;
const key=t=>JSON.stringify([t.conversation_id,t.turn_id,t.attempt_id,t.base_revision]);
export function createPersonalMemoryTurnBinding({enabled=false,environment,retrieval}={}){
 const closed=Object.freeze({prepare:async()=>[],verify:async()=>false,clear:()=>{}});
 if(enabled!==true||environment!=='DEV'||typeof retrieval?.prepare!=='function'||typeof retrieval?.verify!=='function')return closed;
 const byProof=new WeakMap();
 const scope=(proof)=>proof&&typeof proof==='object'?byProof.get(proof):undefined;
 const clear=(proof,turn)=>{if(valid(turn)){const m=scope(proof);m?.delete(key(turn));if(m?.size===0)byProof.delete(proof);}};
 return Object.freeze({
  async prepare({proof,turn,attention,signal}={}){
   if(!proof||typeof proof!=='object'||!valid(turn)||!attention||signal?.aborted)return [];
   let m=scope(proof);if(!m){m=new Map();byProof.set(proof,m);}const k=key(turn);if(m.has(k)||m.size>=4)return [];
   // Mark before awaiting so concurrent preparations cannot replace a receipt.
   const slot=Object.freeze({});m.set(k,slot);
   const discard=()=>{if(scope(proof)===m&&m.get(k)===slot)clear(proof,turn);};
   try{
    const r=await retrieval.prepare({proof,turn,attention,signal});
    if(signal?.aborted||m.get(k)!==slot||scope(proof)!==m||r?.status!=='selected'||!r.receipt||!Array.isArray(r.evidence)||!r.evidence.length){discard();return [];}
    m.set(k,Object.freeze({attention,receipt:r.receipt}));return r.evidence.map(e=>({...e}));
   }catch{discard();return [];}
  },
  async verify({proof,turn,evidence,signal}={}){
   if(!valid(turn)||signal?.aborted)return false;const m=scope(proof),k=key(turn),row=m?.get(k);if(!row?.receipt)return false;
   try{return await retrieval.verify({proof,turn,attention:row.attention,receipt:row.receipt,evidence,signal})===true&&scope(proof)===m&&m.get(k)===row&&!signal?.aborted;}catch{return false;}
  },clear
 });
}
