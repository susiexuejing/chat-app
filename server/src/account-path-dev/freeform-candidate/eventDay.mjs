// Resolve only an explicitly extracted temporal reference; never infer from savedAt.
const calendar = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',
  calendar:'gregory',numberingSystem:'latn',year:'numeric',month:'2-digit',day:'2-digit'});
export function resolveEventDay(reference, nowMs) {
  if (typeof reference !== 'string') return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(reference)) {
    const n = Date.parse(reference+'T00:00:00Z');
    return Number.isFinite(n) && new Date(n).toISOString().slice(0,10)===reference ? reference : null;
  }
  const offset = new Map([['今天',0],['昨天',-1],['前天',-2]]).get(reference);
  if (offset===undefined || !Number.isFinite(nowMs)) return null;
  const now = new Date(nowMs);
  if (!Number.isFinite(now.getTime())) return null;
  const p = Object.fromEntries(calendar.formatToParts(now).map(x=>[x.type,x.value]));
  const n = Date.parse(p.year+'-'+p.month+'-'+p.day+'T00:00:00Z');
  return Number.isFinite(n) ? new Date(n+offset*86400000).toISOString().slice(0,10) : null;
}
