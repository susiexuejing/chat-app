// Bounded one-off DEV completion. No mounted route, credentials, history, or retry.
// Provider contract: https://help.aliyun.com/zh/model-studio/qwen-api-via-openai-chat-completions/
const ENDPOINT='https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions';
const MODEL='qwen3.6-plus';
export const BAILIAN_DEV_FIXTURE='开完会，最后那句话没人接。我还在想是不是我说错了。';
const positive=n=>Number.isSafeInteger(n)&&n>=0;
export function createBailianDevFixtureCompletion({enabled=false,environment,apiKey,endpoint=ENDPOINT,request=fetch}={}) {
  if (enabled!==true||environment!=='DEV'||endpoint!==ENDPOINT||typeof apiKey!=='string'||!apiKey.trim()
    ||typeof request!=='function') return async()=>{throw new Error('DEV completion unavailable');};
  let used=false; // Only one attempt for this explicitly created rehearsal.
  return async function complete({text,maxOutputTokens,signal}={}) {
    if (text!==BAILIAN_DEV_FIXTURE||maxOutputTokens!==160||used||signal?.aborted) throw new Error('DEV completion unavailable');
    used=true;
    const time=AbortSignal.timeout(18000);
    const boundary=signal?AbortSignal.any([time,signal]):time;
    let parsed;
    try {
      const response=await request(ENDPOINT,{method:'POST',redirect:'error',signal:boundary,
        headers:{authorization:'Bearer '+apiKey,'content-type':'application/json'},
        body:JSON.stringify({model:MODEL,stream:false,enable_thinking:false,max_tokens:160,
          messages:[{role:'system',content:'用简短中文复述并接住用户此刻的感受，不做诊断、不追问。'},{role:'user',content:text}]})});
      if (!response?.ok || !response.body) throw new Error('unsuccessful');
      const read=response.body.getReader();
      const decoder=new TextDecoder();
      let raw='',size=0;
      try {
        for (;;) {
          const {done,value}=await read.read();
          if (done) break;
          size+=value.byteLength;
          if (size>16384) throw new Error('large reply');
          raw+=decoder.decode(value,{stream:true});
        }
        parsed=JSON.parse(raw+decoder.decode());
      } catch (e) { try { await read.cancel(); } catch {} throw e; }
      finally {read.releaseLock();}
    } catch { throw new Error('DEV provider request unsuccessful'); }
    const reply=parsed.choices?.[0]?.message?.content;
    const {prompt_tokens,completion_tokens}=parsed.usage??{};
    if (typeof reply!=='string'||!reply.trim()||Array.from(reply).length>900||!positive(prompt_tokens)
      ||!positive(completion_tokens)||completion_tokens>160) throw new Error('DEV provider receipt unavailable');
    return {reply,usage:{inputTokens:prompt_tokens,outputTokens:completion_tokens}};
  };
}
