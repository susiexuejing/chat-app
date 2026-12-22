// Internal pure resolver: entries must already be scoped to the verified account.
// Accepts trusted normalized event metadata, never a raw transcript or browser-supplied IDs.
const day = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0,10) === value;
};
const key = (value) => typeof value === 'string' && /^[a-z][a-z0-9-]{0,63}$/.test(value);
const unknown = Object.freeze({status:'not-current'});

export function resolveCorrectionTarget(rows, reference) {
  const {eventDay,eventKey} = reference ?? {};
  if (!Array.isArray(rows) || !day(eventDay) || !key(eventKey)) return unknown;

  // Include unlinked and stale matching rows in the ambiguity check. Otherwise
  // removing one match could redirect its intended correction to a different row.
  const matches = rows.filter(r => r != null && r.eventDay === eventDay && r.eventKey === eventKey);
  if (matches.length !== 1) return unknown;
  const row = matches[0];
  if (row.linkState !== 'linked' || row.correctionState !== 'open'
      || typeof row.id !== 'string' || row.id.length === 0
      || !Number.isInteger(row.revision) || row.revision < 1 || row.revision >= 2147483647) return unknown;
  return {status:'resolved',id:row.id,revision:row.revision};
}
