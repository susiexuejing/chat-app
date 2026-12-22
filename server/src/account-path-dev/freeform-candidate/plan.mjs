// Isolated prototype only. All arguments must be assembled from server-owned
// session, path records and an explicitly confirmed factual edit. No raw chat.
export function planConfirmedFact({scope, target, confirmed}) {
  const reject = reason => ({kind:'skip',reason});
  if (!scope?.account || !scope.thread || scope.active !== true || scope.capture !== true) return reject('not-authorized');
  if (!target?.id || target.account !== scope.account || target.thread !== scope.thread || target.linked !== true ||
      !Number.isSafeInteger(target.revision) || target.revision < 1) return reject('target-not-current');
  if (!confirmed || confirmed.explicit !== true ||
      confirmed.targetId !== target.id || confirmed.revision !== target.revision ||
      confirmed.field !== 'event' || confirmed.before !== target.event) return reject('not-confirmed');
  const event = typeof confirmed.after === 'string' ? confirmed.after.trim() : '';
  if (!event || Array.from(event).length > 120 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(confirmed.after)) return reject('not-a-brief-event');
  if (event === target.event) return reject('unchanged');
  return {kind:'update-original',id:target.id,expectedRevision:target.revision,patch:{event}};
}
