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

function createAccountFreeformClient({enabled=false,environment,origin,request}={}) {
 const active=enabled===true&&environment==='DEV'&&origin===ORIGIN&&typeof request==='function';
 const send=async function send({text,requestId,consent}={},signal) {
   if(!active)return {status:'not-available'};
   if(!clean(text,1200)||typeof requestId!=='string'||!UUID.test(requestId)||typeof consent!=='boolean')
     return {status:'invalid-request'};
   if(signal?.aborted)return {status:'cancelled'};
   try{
     const res=await request(PATH,{method:'POST',credentials:'same-origin',cache:'no-store',
       redirect:'error',signal,headers:{'Content-Type':'application/json'},
       body:JSON.stringify({text:text.trim(),requestId,consent})});
     if(!res?.ok)return {status:failure.get(res?.status)??'try-again'};
     const data=await res.json();
     if(signal?.aborted)return {status:'cancelled'};
     if(data?.status!=='complete'||data.requestId!==requestId||!clean(data.reply,1800))return {status:'try-again'};
     return {status:'complete',requestId,reply:data.reply,
       hint:data.hint?.anchor===requestId?{anchor:requestId}:null,
       ...(data.pathStatus==='not-saved'?{pathStatus:'not-saved'}:{})};
   }catch{return {status:signal?.aborted?'cancelled':'try-again'};}
 };
 async function acknowledgeShown(requestId,signal) {
   if(!active||typeof requestId!=='string'||!UUID.test(requestId)||signal?.aborted)return false;
   try {
     const res=await request(PATH+'/shown',{method:'POST',credentials:'same-origin',cache:'no-store',
       redirect:'error',signal,headers:{'Content-Type':'application/json'},
       body:JSON.stringify({requestId})});
     return res?.ok===true&&!signal?.aborted&&(await res.json())?.status==='shown'&&!signal?.aborted;
   }catch{return false;}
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
 return Object.assign(send,{acknowledgeShown,readCapturePreference:signal=>readOrChangePreference('GET',signal),
   setCapturePreference:(captureEnabled,signal)=>typeof captureEnabled==='boolean'?
     readOrChangePreference('POST',signal,captureEnabled):Promise.resolve(null)});
}

// Networking belongs in the existing browser-client boundary, not the screen.
function createBrowserAccountFreeform({enabled=false,environment,browser}={}) {
  return createAccountFreeformClient({enabled,environment,origin:browser?.location?.origin,
    request:typeof browser?.fetch==='function'?(path,options)=>browser.fetch(path,options):undefined});
}

exports.createAccountFreeformClient=createAccountFreeformClient;
exports.createBrowserAccountFreeform=createBrowserAccountFreeform;
