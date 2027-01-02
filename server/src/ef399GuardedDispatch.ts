import { Buffer } from 'node:buffer';
const official = 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions';
type Meta = { approvedUntil: number; owner: string; requestId: string; signal: AbortSignal };
type Config = {
  enabled: true; environment: 'development';
  dedicatedCredential: string; ordinaryCredential?: string;
  owner: string; approvedUntil: number;
  // Approved deployment must set this from a verified upper-bound tariff and
  // one shared same-day ledger; there is no implicit price or budget fallback.
  verifiedWorstMicroYuan: (serializedBytes: number, maxOutput: number) => number | undefined;
  reserve: (arg: { day: string; requestId: string; worstMicroYuan: number }) => Promise<boolean>;
  now: () => number;
  // Set only by the independently approved private cognition plan gate.
  experimentalCognitionJson?: true;
};
const chinaDay = (ts: number) => new Date(ts + 8*60*60_000).toISOString().slice(0,10);
export async function guardedDispatch(meta: Meta, url: string, body: string, config: Config | undefined,
  dispatch: (url: string, args: RequestInit) => Promise<Response>, beforeSend?: () => boolean): Promise<Response | 'not_available' | 'budget_denied'> {
  if (!config || config.environment !== 'development' || config.enabled !== true
    || meta.owner!==config.owner || !config.owner || meta.approvedUntil!==config.approvedUntil
    || !/^[\w-]{1,100}$/.test(meta.requestId)
    || !config.dedicatedCredential || config.dedicatedCredential===config.ordinaryCredential
    || url!==official || meta.signal.aborted) return 'not_available';
  try {
    const now = config.now();
    if (!Number.isSafeInteger(now) || !Number.isSafeInteger(meta.approvedUntil)
      || meta.approvedUntil<=now || meta.approvedUntil-now>600_000) return 'not_available';
    const bytes = Buffer.byteLength(body,'utf8');
    if (bytes<1 || bytes>8192) return 'not_available';
    const payload = JSON.parse(body);
    const allowedKeys=['model','messages','max_tokens','temperature','stream','enable_thinking'];
    if(config.experimentalCognitionJson===true)allowedKeys.push('response_format');
    if (!payload || Object.keys(payload).some(k=>!allowedKeys.includes(k))
      || payload.model!=='qwen3.6-plus' || payload.enable_thinking!==false || payload.stream!==true
      || !Number.isSafeInteger(payload.max_tokens) || payload.max_tokens<1 || payload.max_tokens>1200
      || !Array.isArray(payload.messages) || !payload.messages.every((m:unknown)=>{
        if (!m || typeof m!=='object' || Array.isArray(m) || Object.keys(m).some(k=>!['role','content'].includes(k))) return false;
        const item=m as {role?:string;content?:unknown};
        return ['system','user','assistant'].includes(item.role??'') && typeof item.content==='string';
      })) return 'not_available';
    if(Object.hasOwn(payload,'response_format')){
      const format=payload.response_format;
      if(config.experimentalCognitionJson!==true || !format || typeof format!=='object' ||
        Array.isArray(format) || Object.keys(format).length!==1 || format.type!=='json_object' ||
        payload.max_tokens!==500 || payload.temperature!==0.35 || payload.messages[0]?.role!=='system' ||
        !/json/i.test(payload.messages[0].content))return 'not_available';
    }
    const worst=config.verifiedWorstMicroYuan(bytes,payload.max_tokens);
    if (!Number.isSafeInteger(worst) || worst===undefined || worst<1 || worst>10_000_000) return 'not_available';
    const day=chinaDay(now);
    if (await config.reserve({day,requestId:meta.requestId,worstMicroYuan:worst})!==true) return 'budget_denied';
    const after=config.now();
    if (meta.signal.aborted || !Number.isSafeInteger(after) || after>=meta.approvedUntil || chinaDay(after)!==day) return 'not_available';
    if (beforeSend && !beforeSend()) return 'not_available';
    return await dispatch(url,{method:'POST',body,headers:{'Content-Type':'application/json',Authorization:'Bearer '+config.dedicatedCredential},signal:meta.signal,redirect:'error'});
  } catch {
    // A reservation followed by an ambiguous outcome is not released here.
    return 'not_available';
  }
}
