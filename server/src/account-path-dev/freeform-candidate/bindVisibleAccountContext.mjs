import {createAccountVisibleTurnBook} from './accountVisibleTurnBook.mjs';

// ResolveScope must bind the live login and the server-recognized current chat.
// The browser never submits owner/session IDs or the content of a receipt.
export function bindVisibleAccountContext({resolveScope,book=createAccountVisibleTurnBook(),previewHooks}={}) {
 if(typeof resolveScope!=='function')throw new TypeError('missing verified scope resolver');
 const scopeKey=s=>s?JSON.stringify([s.owner,s.thread,s.session]):null;
 return Object.freeze({
   async readOwnedTurnContext(session) {
     const scope=await resolveScope(session);
     return scope?{owner:scope.owner,thread:scope.thread,rows:book.read(scope),
       scope:Object.freeze({owner:scope.owner,thread:scope.thread,session:scope.session})}:null;
   },
   async readPreviousOwnedTurn(session) {
     const scope=await resolveScope(session);
     return scope?{owner:scope.owner,thread:scope.thread,previous:book.previous(scope)}:null;
   },
   async acknowledgeShown(session,requestId,signal) {
     if(signal?.aborted)return false;
     const scope=await resolveScope(session);
     if(!scope||signal?.aborted)return false;
     const already=book.previous(scope)?.requestId===requestId;
     const shown=book.acknowledge(scope,requestId);
     if(shown&&!already&&typeof previewHooks?.afterShown==='function'){
       try{await previewHooks.afterShown(session,scope,book.previous(scope),signal);}catch{}
     }
     return shown;
   }, 
   async latestCompleted(session){
     const scope=await resolveScope(session);
     return scope?book.latestCompleted(scope):null;
   },
   async latestShown(session){
     const scope=await resolveScope(session);
     return scope?book.previous(scope)?.requestId??null:null;
   },
   wrapTurn(send) {
     if(typeof send!=='function')throw new TypeError('missing turn handler');
     return async (session,input,signal)=>{
       if(signal?.aborted)return {status:'cancelled'};
       const start=await resolveScope(session);
       if(!start)return {status:'login-required'};
       const previous=book.previous(start);
       const result=await send(session,input,signal);
       if(result?.status!=='complete')return result;
       const end=await resolveScope(session);
       if(signal?.aborted)return {status:'cancelled'};
       if(!end||scopeKey(start)!==scopeKey(end))return {status:'login-required'};
       const staged=book.stage(end,{requestId:result.requestId,userText:input.text,reply:result.reply,
         captureConfirmed:input.consent===true,verdict:'complete-visible'});
       if(staged&&typeof previewHooks?.onCompleted==='function'){
         try{
           const candidate=await previewHooks.onCompleted(session,end,result,input,previous,signal);
           if(candidate?.requestId===result.requestId&&candidate?.reply===result.reply&&candidate?.status===result.status)
             return candidate;
         }catch{}
       }
       return result;
     };
   }
 });
}
