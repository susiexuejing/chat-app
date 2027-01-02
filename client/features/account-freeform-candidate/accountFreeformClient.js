'use strict';
/* global exports */
// DEV-only browser adapter. Do not fall back to fixture/anonymous endpoints.
const ORIGIN='https://dev.douhaoyu.cn';
const BASE='/ceshi/api/auth/v1/chat-path';
const PATH=BASE+'/turn';
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const clean=(s,max)=>typeof s==='string'&&s.trim()&&Array.from(s).length<=max&&
  Array.from(s).every(char=>{
    const code=char.charCodeAt(0);
    return code!==127 && (code>=32 || code===9 || code===10 || code===13);
  });
const cursor=v=>typeof v==='string'&&/^[1-9]\d{0,18}$/.test(v);
const dateTime=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/.test(v);
const titleRow=r=>UUID.test(r?.conversation??'')&&clean(r?.title,80)&&dateTime(r.updatedAt);
const listCursor=r=>UUID.test(r?.id??'')&&dateTime(r?.updatedAt);
const transcriptRow=r=>['user','assistant'].includes(r?.role)&&UUID.test(r?.requestId??'')&&
   cursor(r.position)&&clean(r.content,r.role==='user'?1200:900);
const failure=new Map([[401,'login-required'],[403,'not-permitted'],[404,'not-available'],[409,'not-current']]);

function createAccountFreeformClient({enabled=false,environment,origin,request,threadAware=false,previewsEnabled=false,cognitionRetryEnabled=false}={}) {
 const active=enabled===true&&environment==='DEV'&&origin===ORIGIN&&typeof request==='function';
 let conversation=null,generation=0,opening=false,activePreview=null,sendSequence=0,cognitionNegotiated=false,recoveryNegotiated=false;
 async function startConversationStatus(signal) {
   if(!active||threadAware!==true)return 'not-available';
   if(signal?.aborted)return 'cancelled';
   const opened=conversation, openingRevision=++generation;
   opening=true;activePreview=null;
   try {
     const res=await request(PATH,{method:'POST',credentials:'same-origin',cache:'no-store',
       redirect:'error',signal,headers:{'Content-Type':'application/json'},
       body:JSON.stringify({operation:'start',previous:opened})});
     if(signal?.aborted||openingRevision!==generation||!res?.ok) {
       if(!signal?.aborted&&openingRevision===generation&&res?.status===409)conversation=null;
       if(!conversation){cognitionNegotiated=false;recoveryNegotiated=false;}
       return signal?.aborted||openingRevision!==generation?'cancelled':failure.get(res?.status)??'try-again';
     }
     const data=await res.json();
     if(signal?.aborted||openingRevision!==generation)return 'cancelled';
     if(data?.status!=='ready'||typeof data.conversation!=='string'||!UUID.test(data.conversation))return 'try-again';
     conversation=data.conversation;recoveryNegotiated=false;cognitionNegotiated=cognitionRetryEnabled===true&&data.cognitionContract==='cognition-v02';return 'ready';
   }catch{return signal?.aborted||openingRevision!==generation?'cancelled':'try-again';}finally{if(openingRevision===generation)opening=false;}
 }
 const startConversation=async signal=>await startConversationStatus(signal)==='ready';
 const send=async function send({text,requestId,consent,retryOfRequestId}={},signal) {
   if(!active)return {status:'not-available'};
   if(!clean(text,1200)||typeof requestId!=='string'||!UUID.test(requestId)||typeof consent!=='boolean'||retryOfRequestId!==undefined&&(!cognitionNegotiated||threadAware!==true||!UUID.test(retryOfRequestId)||retryOfRequestId===requestId))
     return {status:'invalid-request'};
   if(signal?.aborted)return {status:'cancelled'};
   if(threadAware===true&&(!conversation||opening))return {status:'not-current'};
   const at=generation,thread=conversation,sequence=++sendSequence;
   activePreview=null;
   try{
     const res=await request(PATH,{method:'POST',credentials:'same-origin',cache:'no-store',
       redirect:'error',signal,headers:{'Content-Type':'application/json'},
       body:JSON.stringify({text:text.trim(),requestId,consent,...(threadAware===true?{conversation:thread}:{}),...(retryOfRequestId?{retryOfRequestId}:{})})});
     if(res?.status===409){
       const data=await res.json().catch(()=>null);
       return {status:data?.status==='limited'?'limited':'not-current'};
     }
     if(!res?.ok)return {status:failure.get(res?.status)??'try-again'};
     const data=await res.json();
     if(signal?.aborted||generation!==at||(threadAware===true&&thread!==conversation))return {status:'cancelled'};
     if(data?.status!=='complete'||data.requestId!==requestId||!clean(data.reply,1800))return {status:'try-again'};
     const offered=data.pathPreview;
     const preview=previewsEnabled===true&&consent===true&&threadAware===true&&offered?.status==='unsaved'&&
       offered.conversation===thread&&offered.replyId===requestId&&UUID.test(offered.previewId??'')&&
       clean(offered.event,72)&&clean(offered.reaction,68)&&
       !/[<>@\p{Cc}\p{Cf}]/u.test(offered.event+offered.reaction)?Object.freeze({
        previewId:offered.previewId,replyId:offered.replyId,conversation:thread,event:offered.event,
        reaction:offered.reaction,status:'unsaved'
       }):null;
     if(preview&&sequence===sendSequence)activePreview={preview,shown:false,attempted:false};
     return {status:'complete',requestId,reply:data.reply,...(preview?{pathPreview:preview}:{}),
       hint:data.hint?.anchor===requestId?{anchor:requestId}:null,
       ...(data.pathStatus==='not-saved'?{pathStatus:'not-saved'}:{}),
       ...(data.historyStatus==='not-saved'?{historyStatus:'not-saved'}:{})};
   }catch{return {status:signal?.aborted?'cancelled':'try-again'};}
 };
 async function acknowledgeShown(requestId,signal) {
   if(!active||typeof requestId!=='string'||!UUID.test(requestId)||signal?.aborted)return false;
   if(threadAware===true&&(!conversation||opening))return false;
   const at=generation,thread=conversation;
   try {
     const res=await request(PATH+'/shown',{method:'POST',credentials:'same-origin',cache:'no-store',
       redirect:'error',signal,headers:{'Content-Type':'application/json'},
       body:JSON.stringify({requestId,...(threadAware===true?{conversation:thread}:{})})});
     return res?.ok===true&&!signal?.aborted&&(await res.json())?.status==='shown'&&!signal?.aborted&&generation===at&&thread===conversation;
   }catch{return false;}
 }
 function skipPreview(id){
   if(activePreview?.preview.previewId===id)activePreview=null;
 }
 async function previewOperation(operation,id,signal){
   const current=activePreview,at=generation;
   const confirm=operation==='accept-preview';
   if(!active||previewsEnabled!==true||signal?.aborted||opening||
     !current||current.preview.previewId!==id||current.preview.conversation!==conversation)
     return 'not-current';
   if(confirm&&(!current.shown||current.attempted))return 'not-current';
   if(confirm)current.attempted=true;
   const {conversation:thread,replyId,previewId}=current.preview;
   try{
     const res=await request(PATH,{method:'POST',credentials:'same-origin',cache:'no-store',
       redirect:'error',signal,headers:{'Content-Type':'application/json'},
       body:JSON.stringify({operation,conversation:thread,replyId,previewId})});
     if(signal?.aborted||activePreview!==current||at!==generation)return 'not-current';
     if(!res?.ok)return confirm&&res?.status>=500?'check-saved':'not-current';
     const data=await res.json();
     if(signal?.aborted||activePreview!==current||at!==generation)return 'not-current';
     if(!confirm&&data?.status==='preview-shown'){current.shown=true;return 'preview-shown';}
     return confirm&&['saved','check-saved'].includes(data?.status)?data.status:'not-current';
   }catch{
     return confirm&&activePreview===current&&at===generation?'check-saved':'not-current';
   }
 }
 async function readOrChangePreference(method,signal,captureEnabled) {
   if(!active||signal?.aborted)return null;
   try {
     const write=method==='POST';
     const res=await request(BASE+'/preference',{method,credentials:'same-origin',cache:'no-store',
       redirect:'error',signal,...(write?{headers:{'Content-Type':'application/json'},body:JSON.stringify({captureEnabled})}:{})});
     if(!res?.ok||signal?.aborted)return null;
     const data=await res.json();
     return !signal?.aborted&&data?.status==='ready'&&typeof data.captureEnabled==='boolean'&&
       (!write||data.captureEnabled===captureEnabled)?data.captureEnabled:null;
   }catch{return null;}
 }
 async function historyOperation(operation,input,signal) {
   if(!active||threadAware!==true)return {status:'not-available'};
   if(signal?.aborted)return {status:'cancelled'};
   try{
     const res=await request(PATH,{method:'POST',credentials:'same-origin',cache:'no-store',
       redirect:'error',signal,headers:{'Content-Type':'application/json'},body:JSON.stringify({operation,...input})});
     if(signal?.aborted)return {status:'cancelled'};
     if(!res?.ok)return {status:failure.get(res?.status)??'try-again'};
     const data=await res.json();
     if(signal?.aborted)return {status:'cancelled'};
     if(operation==='latest'&&data?.status==='latest'&&(data.thread===null||titleRow(data.thread)))
       return {status:'latest',thread:data.thread};
     if(operation==='list'&&data?.status==='history'&&Array.isArray(data.items)&&data.items.length<=21&&
         data.items.every(titleRow)&&(data.next===null||listCursor(data.next)))return {status:'history',items:data.items,next:data.next};
     if(operation==='read'&&data?.status==='transcript'&&data.conversation===input.conversation&&
         clean(data.title,80)&&Array.isArray(data.items)&&data.items.length<=21&&data.items.every(transcriptRow)&&
         (data.next===null||cursor(data.next)&&data.next===data.items.at(-1)?.position))
       return {status:'transcript',conversation:data.conversation,title:data.title,items:data.items,next:data.next,...(data.readOnly===true?{readOnly:true}:{})};
     if(operation==='rename'&&data?.status==='renamed'&&data.conversation===input.conversation&&data.title===input.title)
       return {status:'renamed',conversation:data.conversation,title:data.title};
     return {status:'try-again'};
   }catch{return {status:signal?.aborted?'cancelled':'try-again'};}
 }
 let resumeRevision=0;
 async function resume(conversationId,through,signal) {
   if(!active||threadAware!==true)return {status:'not-available'};
   if(!UUID.test(conversationId??'')||!UUID.test(through??''))return {status:'invalid-request'};
   if(signal?.aborted)return {status:'cancelled'};
   const revision=++resumeRevision,openingRevision=++generation;
   opening=true;activePreview=null;
   try{
     const res=await request(PATH,{method:'POST',credentials:'same-origin',cache:'no-store',
       redirect:'error',signal,headers:{'Content-Type':'application/json'},
       body:JSON.stringify({operation:'resume',conversation:conversationId,through})});
     if(signal?.aborted||openingRevision!==generation||revision!==resumeRevision)return {status:'cancelled'};
     if(!res?.ok)return {status:failure.get(res?.status)??'try-again'};
     const data=await res.json();
     if(signal?.aborted||openingRevision!==generation)return {status:'cancelled'};
     if(data?.status!=='ready'||data.conversation!==conversationId)return {status:'try-again'};
     conversation=conversationId;cognitionNegotiated=cognitionRetryEnabled===true&&data.cognitionContract==='cognition-v02';recoveryNegotiated=cognitionNegotiated&&data.derivedReceiptContract==='shown-recovery-v1';
     return {status:'ready'};
   }catch{return {status:signal?.aborted?'cancelled':'try-again'};}finally{
     if(openingRevision===generation)opening=false;
   }
 }
 const history={
   current:()=>conversation,
   resume,
   latest:(signal)=>historyOperation('latest',{},signal),
   list:(before,signal)=>(before===null||listCursor(before))?historyOperation('list',{before},signal):Promise.resolve({status:'invalid-request'}),
   read:(conversation,after,signal)=>UUID.test(conversation??'')&&(after===null||cursor(after))?
      historyOperation('read',{conversation,after},signal):Promise.resolve({status:'invalid-request'}),
   rename:(conversation,title,signal)=>UUID.test(conversation??'')&&clean(title,80)?
      historyOperation('rename',{conversation,title:title.trim()},signal):Promise.resolve({status:'invalid-request'}),
 };
 if(cognitionRetryEnabled===true&&threadAware===true){Object.defineProperty(send,'cognitionRetryEnabled',{get:()=>cognitionNegotiated,enumerable:false});Object.defineProperty(send,'derivedReceiptRecoveryEnabled',{get:()=>recoveryNegotiated,enumerable:false});}
 return Object.assign(send,{...(threadAware===true?{startConversation,startConversationStatus,history}:{}),acknowledgeShown,
   ...(previewsEnabled===true&&threadAware===true?{acknowledgePreview:async(id,signal)=>await previewOperation('preview-shown',id,signal)==='preview-shown',
     confirmPreview:(id,signal)=>previewOperation('accept-preview',id,signal),skipPreview}:{}),
   readCapturePreference:signal=>readOrChangePreference('GET',signal),
   setCapturePreference:(captureEnabled,signal)=>typeof captureEnabled==='boolean'?
     readOrChangePreference('POST',signal,captureEnabled):Promise.resolve(null)});
}

// Networking belongs in the existing browser-client boundary, not the screen.
function createBrowserAccountFreeform({enabled=false,environment,browser,threadAware=false,previewsEnabled=false,cognitionRetryEnabled=false}={}) {
  return createAccountFreeformClient({enabled,environment,threadAware,previewsEnabled,cognitionRetryEnabled,origin:browser?.location?.origin,
    request:typeof browser?.fetch==='function'?(path,options)=>browser.fetch(path,options):undefined});
}

exports.createAccountFreeformClient=createAccountFreeformClient;
exports.createBrowserAccountFreeform=createBrowserAccountFreeform;
