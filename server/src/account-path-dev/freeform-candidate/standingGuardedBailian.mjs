import {readGuardedReplyStream} from './guardedReplyStream.mjs';
import {Buffer} from 'node:buffer';
const endpoint='https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions';
const localDayIndex=ms=>Math.floor((ms+8*3600000)/86400000);
const system='自然地用简短中文回应用户说的内容。不编造细节，不诊断，不为记录路径而追问。用户说不想分析或要停止时，就尊重这条边界。';

// The standing service supplies the existing guard/ledger and a genuinely
// active synthetic-account identity. No alternate transport if the guard denies.
export function createStandingGuardedBailian({
 enabled=false,resolveApproval,guardedDispatch,dispatch,revalidate
}={}) {
 if(enabled!==true)return async()=>({choices:[]});
 if(![resolveApproval,guardedDispatch,dispatch,revalidate].every(fn=>typeof fn==='function'))
   throw new TypeError('missing standing provider dependencies');
 return async ({text,history,signal,verifiedSession,requestId}={})=>{
   if(typeof text!=='string'||!text.trim()||Array.from(text).length>1200||!Array.isArray(history)||
      history.length>12||history.length%2!==0||typeof requestId!=='string'||signal?.aborted)return {choices:[]};
   for(const [i,entry] of history.entries()){
     if(entry?.role!==(i%2===0?'user':'assistant')||typeof entry.content!=='string'||
       !entry.content.trim()||Array.from(entry.content).length>(i%2===0?1200:900))return {choices:[]};
   }
   // Keep the newest whole displayed turn pairs, and the current user text
   // exactly as received. Never turn budget denial into a retry.
   const render=skip=>JSON.stringify({model:'qwen3.6-plus',stream:true,enable_thinking:false,
     max_tokens:160,temperature:0.35,messages:[{role:'system',content:system},
       ...history.slice(skip).map(({role,content})=>({role,content})),{role:'user',content:text}]});
   let skip=0,body=render(skip);
   while(Buffer.byteLength(body,'utf8')>8192&&skip<history.length){skip+=2;body=render(skip);}
   if(Buffer.byteLength(body,'utf8')>8192)return {choices:[]};
   const approved=await resolveApproval(verifiedSession);
   if(!approved?.owner||typeof approved.config?.now!=='function')return {choices:[]};
   const before=approved.config.now();
   if(!Number.isSafeInteger(before))return {choices:[]};
   const timeout=AbortSignal.timeout(18000);
   const activeSignal=signal?AbortSignal.any([timeout,signal]):timeout;
   const res=await guardedDispatch({owner:approved.owner,approvedUntil:approved.config.approvedUntil,
      requestId,signal:activeSignal},endpoint,body,approved.config,async(url,init)=>{
      if(activeSignal.aborted||await revalidate(verifiedSession,approved.owner)!==true||activeSignal.aborted)
        throw Error('account session unavailable');
      const after=approved.config.now();
      if(!Number.isSafeInteger(after)||after>=approved.config.approvedUntil||localDayIndex(after)!==localDayIndex(before))
        throw Error('account dispatch window closed');
      return dispatch(url,init);
   });
   if(res==='budget_denied')return {choices:[],accountSendStatus:'limited'};
   return readGuardedReplyStream(res,activeSignal);
 };
}
