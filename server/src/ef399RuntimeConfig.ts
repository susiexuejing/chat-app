import type { guardedDispatch } from './ef399GuardedDispatch';
type ProviderConfig=NonNullable<Parameters<typeof guardedDispatch>[3]>;
type ReadyLedger=(data:{day:string;requestId:string;worstMicroYuan:number})=>Promise<boolean>;
type Approval = {
  runtimeEnv: string | undefined;
  enabled: boolean;
  owner: string | undefined;
  until: number;
  scopedProviderCredential: string | undefined;
  normalProviderCredential: string | undefined;
  confirmedWorstCase: number | undefined;
  reserveKnownDay?: ReadyLedger;
};
// This constructor takes only trusted server values, never request-supplied
// owner or price. Callers first authenticate the browser session.
export function buildFreeformRuntime(activeOwner:string, approved:Approval|undefined, now:()=>number):ProviderConfig|undefined {
  if (!approved || approved.runtimeEnv!=='development' || approved.enabled!==true
    || activeOwner!==approved.owner || !approved.owner || !approved.scopedProviderCredential
    || approved.scopedProviderCredential===approved.normalProviderCredential
    || !Number.isSafeInteger(approved.until) || !Number.isSafeInteger(approved.confirmedWorstCase)
    || approved.confirmedWorstCase===undefined || approved.confirmedWorstCase<1 || approved.confirmedWorstCase>10_000_000
    || typeof approved.reserveKnownDay!=='function') return;
  const t=now();
  if(!Number.isSafeInteger(t) || !(approved.until>t && approved.until-t<=600_000)) return;
  const worst=approved.confirmedWorstCase;
  return Object.freeze({
    enabled:true,environment:'development',approvedUntil:approved.until,owner:approved.owner,
    dedicatedCredential:approved.scopedProviderCredential,ordinaryCredential:approved.normalProviderCredential,
    // Worst-case cap is pre-verified for the full allowed encoded request and
    // output envelope. Larger envelopes are rejected before this callback.
    verifiedWorstMicroYuan:()=>worst,
    reserve:approved.reserveKnownDay,now,
  });
}
