// Independent DEV safety layer for a single already-enrolled test recipient.
// It never authorizes a recipient, starts a listener, or changes the QA plan.
// Reserve one persistent server-side slot before each provider dispatch.
// Uncertain/failed sends stay counted. Do not retry, refund, or expose provider details.
export const DAILY_RESERVATION_SQL =
  'SELECT ef_quiz_account_dev.reserve_daily_sms() AS reserved';
const denied = () => ({status:'not-verified'});
export function withDevDailySmsBudget({db, provider, isAllowed, isActive}) {
  if (typeof db?.query !== 'function' ||
      typeof provider?.send !== 'function' || typeof provider?.verify !== 'function' ||
      typeof isAllowed !== 'function' || typeof isActive !== 'function')
    throw new TypeError('DEV SMS budget requires an approved sender, gate and database');
  const eligible = req => isActive() === true && isAllowed(req?.phone) === true;
  return Object.freeze({
    async send(req) {
      try {
        if (!eligible(req)) return denied();
        const r = await db.query(DAILY_RESERVATION_SQL);
        if (r?.rows?.length !== 1 || r.rows[0]?.reserved !== true || !eligible(req)) return denied();
        return await provider.send(req);
      } catch { return denied(); }
    },
    async verify(req) {
      try { return eligible(req) ? await provider.verify(req) : denied(); }
      catch { return denied(); }
    },
  });
}
