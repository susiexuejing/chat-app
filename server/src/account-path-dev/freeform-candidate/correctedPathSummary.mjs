import {normalizePathSummary,showPathSummary} from '../pathSummary.mjs';

// Candidate projection only; accept a server-selected row, never client input.
export function showCorrectedPathSummary(summary, correctedFact) {
  const baseline = showPathSummary(summary);
  if (correctedFact == null) return baseline;
  if (!baseline || correctedFact !== 'reply-received'
      || normalizePathSummary(summary)?.context !== 'meeting-no-reply') return null;
  return Object.freeze({...baseline, event:'会上发言后，其实有人回应了。'});
}
