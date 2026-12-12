// The configured DEV model may write a reply, never the observation.
import {FIRST_PATTERN} from './pathStore.mjs';
const event=Object.freeze({context:'meeting-no-reply',reaction:'questioned-own-words'});
const examples=new Map([
  ['今天好累。',null],
  ['开完会，最后那句话没人接。我还在想是不是我说错了。',{summary:event,relation:'new-cue'}],
  ['还是刚才那场会，我后来直接问了大家怎么看。',{summary:{...event,followThrough:'asked-for-views'},relation:'same-event'}],
  ['朋友没回消息，我第一反应是自己是不是说错了。',{summary:{...event,context:'message-no-reply'},relation:'same-cue'}],
  ['明天我想买一盆薄荷。',null],
]);
const MAX_OUTPUT=160;
export function createSyntheticModelGenerator({environment,enabled=false,complete}={}) {
  if (environment!=='DEV'||enabled!==true) return async()=>{throw new Error('model disabled');};
  if (typeof complete!=='function') throw new TypeError('missing configured model completion');
  return async function generate(text,signal) {
    if (!examples.has(text)||signal?.aborted) throw new Error('test prompt unavailable');
    // One explicit model request only. No conversation history, identifiers, retries or model metadata.
    const response=await complete({text,maxOutputTokens:MAX_OUTPUT,signal});
    if (signal?.aborted||typeof response?.reply!=='string'||!response.reply.trim()
      ||Array.from(response.reply).length>900) throw new Error('model reply unavailable');
    const usage=response.usage;
    const typed=Number.isSafeInteger(usage?.inputTokens)&&usage.inputTokens>=0
      &&Number.isSafeInteger(usage?.outputTokens)&&usage.outputTokens>=0
      ?{inputTokens:usage.inputTokens,outputTokens:usage.outputTokens}:undefined;
    const sample=examples.get(text);
    return {reply:response.reply,usage:typed,
      observation:sample?{patternKey:FIRST_PATTERN,summary:{...sample.summary},relation:sample.relation,evidence:text}:null};
  };
}
