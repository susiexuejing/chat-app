import {readVisibleBailianReply} from './bailianReplyVerdict.mjs';
import {buildVisibleProviderHistory} from './visibleProviderHistory.mjs';

// The supplied server transport must already enforce DEV, authentication,
 // invocation reservation, approved model, egress and an abortable timeout.
export function createAccountReplyAdapter({enabled=false,sendAdmitted,readOwnedTurnContext}={}) {
  if(enabled!==true) return async()=>{throw new Error('account sender unavailable');};
  if(typeof sendAdmitted!=='function') throw new TypeError('missing admitted transport');
  if (readOwnedTurnContext!==undefined && typeof readOwnedTurnContext!=='function') throw new TypeError('invalid history reader');
  return async function generate(text,signal,verifiedSession,requestId) {
    if(signal?.aborted || typeof text!=='string'||!text.trim()||Array.from(text).length>1200)
      throw new Error('account sender unavailable');
    let history=[], scope;
    if (readOwnedTurnContext) {
      const context=await readOwnedTurnContext(verifiedSession);
      if(!context?.owner||!context?.thread||signal?.aborted) throw new Error('account context unavailable');
      scope=context.scope;
      history=buildVisibleProviderHistory(context.rows,{owner:context.owner,thread:context.thread});
    }
    const envelope=await sendAdmitted({text,signal,history,verifiedSession,requestId,...(scope?{scope}:{})});
    if(signal?.aborted) throw new Error('account send cancelled');
    if(envelope?.accountSendStatus==='limited')return {verdict:'not-visible',accountSendStatus:'limited'};
    const visible=readVisibleBailianReply(envelope);
    const u=envelope?.usage;
    const usage=Number.isSafeInteger(u?.prompt_tokens)&&u.prompt_tokens>=0&&
      Number.isSafeInteger(u?.completion_tokens)&&u.completion_tokens>=0
      ? {inputTokens:u.prompt_tokens,outputTokens:u.completion_tokens}:undefined;
    // Usage stays countable even when no reply is eligible to show or save.
    return visible?{...visible,usage}:{verdict:'not-visible',usage};
  };
}
