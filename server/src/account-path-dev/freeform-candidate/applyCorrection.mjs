import {resolveCorrectionTarget} from './correctionTarget.mjs';

const noWrite = Object.freeze({status:'not-current'});

/** Server-only integration boundary. withinActiveAccount must resolve the live session,
 * lock the account's capture state and correction scope, and keep list+update atomic.
 * Never wire to a transaction implementation that simply accepts an account ID from a caller. */
export function createCorrectionService(withinActiveAccount) {
  if (typeof withinActiveAccount !== 'function') throw new TypeError('missing transaction boundary');
  return async function applyCorrection({session,completedReply,captureConfirmed,reference,replacementFact}={}) {
    if (completedReply !== true || captureConfirmed !== true
        || replacementFact !== 'reply-received') return noWrite;
    const {eventDay,eventKey} = reference ?? {};
    if (typeof eventDay !== 'string' || typeof eventKey !== 'string') return noWrite;
    try {
      const result = await withinActiveAccount(session, async tx => {
        const matches = await tx.readCorrectionMatches({eventDay,eventKey});
        const target = resolveCorrectionTarget(matches,{eventDay,eventKey});
        if (target.status !== 'resolved') return noWrite;
        const revision = await tx.updateOriginalFact({
          id:target.id,expectedRevision:target.revision,eventDay,eventKey,replacementFact
        });
        return revision === target.revision + 1 ? {status:'updated',id:target.id,revision} : noWrite;
      });
      return result?.status === 'updated' ? result : noWrite;
    } catch {
      return {status:'try-again'};
    }
  };
}
