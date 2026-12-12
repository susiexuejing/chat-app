import {normalizePathSummary} from './pathSummary.mjs';
import {FIRST_PATTERN} from './pathStore.mjs';

const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const isUuid=(v)=>typeof v==='string'&&UUID.test(v);
const normalized=(v,max)=>typeof v==='string'&&Array.from(v).length<=max&&
  !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/u.test(v)?v.trim():'';
const known=(v)=>['same-cue','new-cue','same-event'].includes(v);
const validUsage=(v)=>Number.isSafeInteger(v?.inputTokens)&&v.inputTokens>=0&&
  Number.isSafeInteger(v?.outputTokens)&&v.outputTokens>=0;

/**
 * Server-only candidate. reserve() must atomically verify the existing phone account and
 * reserve a bounded provider attempt for (account,requestId); expiry/retry never refunds it.
 * generate() must use the existing configured DEV provider with an abortable bounded request.
 * compare() is local only (no provider call) and may return only a known own record ID based on the current observed cue.
 * resolveContinuation() is local only and must establish the episode from server-owned, account-scoped turn context.
 * Missing or ambiguous continuity never falls back to new entry. No caller-supplied classifier, owner ID, prompt history or reporting data.
 */
export function createDevAccountTurn({enabled=false,reserve,generate,compare,resolveContinuation=async()=>null,store,onUsage=()=>{}}={}) {
  if (enabled!==true) return async()=>({status:'not-found'});
  if (![reserve,generate,compare,resolveContinuation,store?.recordObservation,onUsage].every(f=>typeof f==='function')) {
    throw new TypeError('missing turn dependencies');
  }
  return async function send(verifiedSession,input,signal) {
    if (!verifiedSession) return {status:'login-required'};
    if (input?.consent!==true) return {status:'consent-required'};
    if (!input || Object.keys(input).length!==3 || !['requestId','text','consent'].every(k=>Object.hasOwn(input,k))) return {status:'invalid-request'};
    const text=normalized(input?.text,1200), requestId=input?.requestId;
    if (!text||!isUuid(requestId)) return {status:'invalid-request'};
    if (signal?.aborted) return {status:'cancelled'};
    let decision;
    try { decision=await reserve(verifiedSession,requestId,signal); } catch { return {status:'try-again'}; }
    if (decision!=='admitted') return {status:['login-required','limited','already-attempted'].includes(decision)?decision:'try-again'};
    if (signal?.aborted) return {status:'cancelled'};
    let response;
    try { response=await generate(text,signal); } catch {return {status:'try-again'};}
    if (validUsage(response?.usage)) {
      const {inputTokens,outputTokens}=response.usage;
      try {await onUsage({inputTokens,outputTokens});} catch {/* An accounting error must not retry generation. */}
    }
    if (signal?.aborted) return {status:'cancelled'};
    const reply=normalized(response?.reply,1800);
    if (!reply) return {status:'try-again'};
    const done={status:'complete',requestId,reply,hint:null};
    const observation=response?.observation;
    if (observation?.patternKey!==FIRST_PATTERN||!known(observation?.relation)) return done;
    const summary=normalizePathSummary(observation.summary);
    const evidence=normalized(observation.evidence,360);
    if (!summary||!evidence||!text.includes(evidence)) return done;
    try {
      if (observation.relation==='same-event') {
        if (!summary.followThrough||typeof store.continueObservation!=='function') return done;
        const target=await resolveContinuation(verifiedSession,{requestId,summary});
        if (signal?.aborted) return {status:'cancelled'};
        if (!isUuid(target?.id)||!Number.isSafeInteger(target?.revision)||target.revision<1) return done;
        const updated=await store.continueObservation(verifiedSession,{
          requestId,id:target.id,revision:target.revision,summary
        });
        return ['updated','path-disabled'].includes(updated.status)?done:{...done,pathStatus:'not-saved'};
      }
      const id=observation.relation==='same-cue'?await compare(verifiedSession,{summary}):null;
      if (signal?.aborted) return {status:'cancelled'};
      const saved=await store.recordObservation(verifiedSession,{
        requestId,patternKey:FIRST_PATTERN,summary,priorId:isUuid(id)?id:null
      });
      if (saved.status==='path-disabled') return done;
      if (saved.status!=='saved') return {...done,pathStatus:'not-saved'};
      return saved.priorId&&saved.hintAnchor===requestId?{...done,hint:{anchor:requestId}}:done;
    } catch { return {...done,pathStatus:'not-saved'}; }
  };
}
