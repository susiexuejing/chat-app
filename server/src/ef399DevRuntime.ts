import { isAbsolute } from 'node:path';
import { buildFreeformRuntime } from './ef399RuntimeConfig';
import { reserveOnExistingBook } from './ef399RuntimeLedger';
const positive=(s:string|undefined)=>s && /^[0-9]+$/u.test(s)?Number(s):undefined;
// Neither a browser flag nor an unconfigured endpoint can supply these values.
export function loadDevFreeformRuntime(owner:string, normalCredential:string|undefined,
  env:NodeJS.ProcessEnv=process.env, now:()=>number=Date.now, uid:number|undefined=process.getuid?.()){
  if(env.NODE_ENV!=='development'||env.EF399_DEV_FREEFORM_ENABLED!=='1')return undefined;
  const book=env.EF399_DEV_FREEFORM_LEDGER;
  const until=positive(env.EF399_DEV_FREEFORM_UNTIL_MS);
  if(!book||!isAbsolute(book)||until===undefined||uid===undefined)return undefined;
  return buildFreeformRuntime(owner,{
    runtimeEnv:env.NODE_ENV,enabled:true,owner:env.EF399_DEV_FREEFORM_OWNER,
    until,scopedProviderCredential:env.EF399_DEV_FREEFORM_API_KEY,normalProviderCredential:normalCredential,
    confirmedWorstCase:positive(env.EF399_DEV_FREEFORM_MAX_REQUEST_MICROYUAN),
    reserveKnownDay:async entry=>reserveOnExistingBook(book,entry,uid),
  },now);
}
