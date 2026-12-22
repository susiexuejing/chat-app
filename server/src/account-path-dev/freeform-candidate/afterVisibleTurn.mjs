import {recognizeExplicitMeetingCorrection} from './explicitMeetingCorrection.mjs';

// Server-side adapter for a finalized, deliverable response. The caller must
// supply server-authenticated session, provider verdict and consent snapshot.
export async function applyCorrectionAfterVisibleTurn(apply, {
  input, nowMs, session, verdict, captureConfirmed, aborted=false
}={}) {
  if (typeof apply!=='function') throw new TypeError('missing correction handler');
  if (verdict!=='complete-visible' || aborted!==false || captureConfirmed!==true) return {status:'not-current'};
  const action=recognizeExplicitMeetingCorrection(input,nowMs);
  if (!action) return {status:'not-current'};
  return apply({session,completedReply:true,captureConfirmed:true,...action});
}
