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
const failure=new Map([[401,'login-required'],[403,'not-permitted'],[404,'not-available'],[409,'not-current']]);

function createAccountFreeformClient({enabled=false,environment,origin,request,threadAware=false,previewsEnabled=false}={}) {
 const active=enabled===true&&environment==='DEV'&&origin===ORIGIN&&typeof request==='function';
 let conversation=null,generation=0,opening=false,activePreview=null,sendSequence=0;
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
       return signal?.aborted||openingRevision!==generation?'cancelled':failure.get(res?.status)??'try-again';
     }
     const data=await res.json();
     if(signal?.aborted||openingRevision!==generation)return 'cancelled';
     if(data?.status!=='ready'||typeof data.conversation!=='string'||!UUID.test(data.conversation))return 'try-again';
     conversation=data.conversation;return 'ready';
   }catch{return signal?.aborted||openingRevision!==generation?'cancelled':'try-again';}finally{if(openingRevision===generation)opening=false;}
 }
 const startConversation=async signal=>await startConversationStatus(signal)==='ready';
 const send=async function send({text,requestId,consent}={},signal) {
   if(!active)return {status:'not-available'};
   if(!clean(text,1200)||typeof requestId!=='string'||!UUID.test(requestId)||typeof consent!=='boolean')
     return {status:'invalid-request'};
   if(signal?.aborted)return {status:'cancelled'};
   if(threadAware===true&&(!conversation||opening))return {status:'not-current'};
   const at=generation,thread=conversation,sequence=++sendSequence;
   activePreview=null;
   try{
     const res=await request(PATH,{method:'POST',credentials:'same-origin',cache:'no-store',
       redirect:'error',signal,headers:{'Content-Type':'application/json'},
       body:JSON.stringify({text:text.trim(),requestId,consent,...(threadAware===true?{conversation:thread}:{})})});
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
       ...(data.pathStatus==='not-saved'?{pathStatus:'not-saved'}:{})};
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
 return Object.assign(send,{...(threadAware===true?{startConversation,startConversationStatus}:{}),acknowledgeShown,
   ...(previewsEnabled===true&&threadAware===true?{acknowledgePreview:async(id,signal)=>await previewOperation('preview-shown',id,signal)==='preview-shown',
     confirmPreview:(id,signal)=>previewOperation('accept-preview',id,signal),skipPreview}:{}),
   readCapturePreference:signal=>readOrChangePreference('GET',signal),
   setCapturePreference:(captureEnabled,signal)=>typeof captureEnabled==='boolean'?
     readOrChangePreference('POST',signal,captureEnabled):Promise.resolve(null)});
}

// Networking belongs in the existing browser-client boundary, not the screen.
function createBrowserAccountFreeform({enabled=false,environment,browser,threadAware=false,previewsEnabled=false}={}) {
  return createAccountFreeformClient({enabled,environment,threadAware,previewsEnabled,origin:browser?.location?.origin,
    request:typeof browser?.fetch==='function'?(path,options)=>browser.fetch(path,options):undefined});
}

exports.createAccountFreeformClient=createAccountFreeformClient;
exports.createBrowserAccountFreeform=createBrowserAccountFreeform;
