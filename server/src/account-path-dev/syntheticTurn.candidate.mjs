// Synthetic-only activation boundary for the DEV rehearsal. Not mounted.
const fixtureText=new Set([
  '今天好累。',
  '开完会，最后那句话没人接。我还在想是不是我说错了。',
  '还是刚才那场会，我后来直接问了大家怎么看。',
  '朋友没回消息，我第一反应是自己是不是说错了。',
  '明天我想买一盆薄荷。',
]);
const hidden=()=>({status:'not-found'});
/**
 * isSyntheticAccount() must prove a currently authorized session belongs to the
 * dedicated test cohort from a server-owned assignment, not a client flag or a quiz account's opt-in.
 * The caller must validate the existing private ingress before invoking this wrapper.
 */
export function restrictToSyntheticDevPath({enabled=false,environment,isSyntheticAccount,send}={}) {
  if (enabled!==true||environment!=='DEV') return async()=>hidden();
  if (typeof isSyntheticAccount!=='function'||typeof send!=='function') throw new TypeError('missing path rehearsal dependencies');
  return async function syntheticOnly(verified,request,signal) {
    if (!verified || !fixtureText.has(request?.text)) return hidden();
    try {
      if (await isSyntheticAccount(verified)!==true) return hidden();
    } catch { return hidden(); }
    if (request.consent!==true) return {status:'consent-required'};
    if (signal?.aborted) return {status:'cancelled'};
    return send(verified,request,signal);
  };
}
