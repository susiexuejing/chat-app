const good=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
export function createAccountConversationBoundary({enabled=false, registry, resolveAccount, turn, acknowledge,enableCognitionRetry=false,resolveCognitionContract}={}){
 const out=(status)=>({status});
 if(enabled!==true)return async()=>out('not-found');
 if(typeof resolveAccount!=='function'||typeof turn!=='function'||typeof acknowledge!=='function'||!registry?.begin||!registry?.resolve)
   throw TypeError('missing conversation dependencies');
 return async (verified,operation,input,signal)=>{
   if(signal?.aborted)return out('cancelled');
   const keys=operation==='start'?['previous']:operation==='send'?['conversation','requestId','text','consent',...(enableCognitionRetry===true&&Object.hasOwn(input??{},'retryOfRequestId')?['retryOfRequestId']:[])]:operation==='shown'?['conversation','requestId']:null;
   if(!keys||!exact(input,keys))return out('invalid-request');
   if(operation==='start'?input.previous!==null&&(typeof input.previous!=='string'||!good.test(input.previous)):
      typeof input.conversation!=='string'||!good.test(input.conversation)||typeof input.requestId!=='string'||!good.test(input.requestId))return out('invalid-request');
   const login=await resolveAccount(verified);
   if(signal?.aborted)return out('cancelled');
   if(!login)return out('login-required');
   if(operation==='start'){
     const conversation=registry.begin(login,input.previous??undefined);
     if(!conversation)return out('not-current');
     const negotiated=enableCognitionRetry===true&&typeof resolveCognitionContract==='function'&&await resolveCognitionContract(verified,conversation)==='cognition-v02';
     return {status:'ready',conversation,...(negotiated?{cognitionContract:'cognition-v02'}:{})};
   }
   const scope=registry.resolve(login,input.conversation);
   if(!scope)return out('not-current');
   const proof=Object.freeze({verified,conversation:scope.thread});
   if(operation==='shown')return (await acknowledge(proof,input.requestId,signal))===true?out('shown'):out('not-current');
   if(typeof input.text!=='string'||!input.text.trim()||typeof input.consent!=='boolean'||input.retryOfRequestId!==undefined&&(!good.test(input.retryOfRequestId)||input.requestId===input.retryOfRequestId))return out('invalid-request');
   return turn(proof,{requestId:input.requestId,text:input.text,consent:input.consent,...(input.retryOfRequestId?{retryOfRequestId:input.retryOfRequestId}:{})},signal);
 };
}