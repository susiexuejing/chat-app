// Adapt the existing guarded streaming response to the account-turn envelope.
// No new network, key, or budget path. No text emitted before verified completion.
export async function readExperimentalReplyStream(response,signal,onSegment) {
 const reader=response?.ok?response.body?.getReader?.():undefined;
 if(!reader)return {choices:[]};
 const decoder=new TextDecoder('utf-8',{fatal:true});
 let buffer='',size=0,text='',stopped=false,ended=false,bad=false,usage,providerModel,providerId;
 function frame(line) {
   if(line===''||line.startsWith(':'))return;
   if(!line.startsWith('data:')||ended){bad=true;return;}
   const data=line.slice(5).trim();
   if(data==='[DONE]'){ended=true;if(!stopped)bad=true;return;}
   const value=JSON.parse(data);
   if(value?.error||value?.refusal||!Array.isArray(value?.choices)||value.choices.length>1){bad=true;return;}
   if(value.usage!=null)usage=value.usage;
   if(value.model!=null){if(typeof value.model!=='string'||value.model.length>128||providerModel&&providerModel!==value.model){bad=true;return;}providerModel=value.model;}
   if(value.id!=null){if(typeof value.id!=='string'||value.id.length>256||providerId&&providerId!==value.id){bad=true;return;}providerId=value.id;}
   if(value.choices.length===0){if(value.usage==null)bad=true;return;}
   if(stopped){bad=true;return;}
   const choice=value.choices[0], delta=choice?.delta;
   if(!choice||delta?.refusal||delta?.tool_calls?.length||choice.content_filter_results?.filtered){bad=true;return;}
   if(delta?.content!=null){
     if(typeof delta.content!=='string'){bad=true;return;}
     text+=delta.content;if(Array.from(text).length>900){bad=true;return;}
     if(delta.content.trim()&&!signal?.aborted)onSegment?.();
   }
   const reason=choice.finish_reason;
   if(reason!=null){if(reason==='stop')stopped=true;else bad=true;}
 }
 const cancel=()=>{void reader.cancel().catch(()=>{});};
 signal?.addEventListener('abort',cancel,{once:true});
 try {
   for(;;){
     if(signal?.aborted)return {choices:[],usage};
     const step=await reader.read();
     if(step.done){buffer+=decoder.decode();break;}
     size+=step.value.byteLength;if(size>64*1024)return {choices:[],usage};
     buffer+=decoder.decode(step.value,{stream:true});
     let i;while((i=buffer.indexOf('\n'))>=0){
       const line=buffer.slice(0,i).replace(/\r$/u,'');buffer=buffer.slice(i+1);frame(line);
     }
   }
   if(buffer.trim())frame(buffer);
   if(bad||!ended||!stopped||signal?.aborted)return {choices:[],usage};
   return {choices:[{finish_reason:'stop',message:{role:'assistant',content:text}}],usage,...(providerModel?{model:providerModel}:{}),...(providerId?{id:providerId}:{})};
 } catch {return {choices:[],usage};}
 finally {signal?.removeEventListener('abort',cancel);try{await reader.cancel();}catch{}reader.releaseLock();}
}
