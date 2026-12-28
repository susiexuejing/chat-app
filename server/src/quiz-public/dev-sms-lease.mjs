// DEV-only composition seam for the approved ECS workload's temporary PNVS
// credentials. It never enrolls a recipient, opens a lease, or fetches
// credentials by itself. Wrap it with the DEV recipient and daily-send gate.
const minRemainingMs=30_000;
const denied=()=>({status:'not-verified'});
export function createDevSmsLeaseProvider({readLease, createProvider, isActive, now=Date.now}) {
  if ([readLease,createProvider,isActive,now].some(x=>typeof x!=='function'))
    throw new TypeError('trusted DEV lease functions required');
  let cached,pending;
  const usable=entry=>{
    const t=now();
    return isActive()===true && Number.isSafeInteger(t) &&
      Number.isSafeInteger(entry?.expiresAt) && entry.expiresAt-t>minRemainingMs;
  };
  async function provider() {
    if(isActive()!==true)return null;
    if(usable(cached))return cached;
    if(!pending) {
      cached=null; // A refresh or source failure must never resurrect an expiring credential.
      pending=Promise.resolve().then(async()=>{
        if(isActive()!==true)return null;
        const lease=await readLease();
        if(!usable(lease)||!lease.credentials||typeof lease.credentials!=='object')return null;
        const api=createProvider(lease.credentials);
        if(typeof api?.send!=='function'||typeof api?.verify!=='function')return null;
        const entry={expiresAt:lease.expiresAt,api};
        if(!usable(entry))return null;
        cached=entry;
        return entry;
      }).finally(()=>{pending=null;});
    }
    return pending;
  }
  async function run(op,input) {
    try {
      const entry=await provider();
      if(!usable(entry))return denied();
      return await entry.api[op](input);
    } catch {return denied();} // No second provider attempt or raw errors.
  }
  return Object.freeze({send:input=>run('send',input),verify:input=>run('verify',input)});
}
