import {createAccountVisibleTurnBook} from './accountVisibleTurnBook.mjs';

// ResolveScope must bind the live login and the server-recognized current chat.
// The browser never submits owner/session IDs or the content of a receipt.
export function bindVisibleAccountContext({resolveScope,book=createAccountVisibleTurnBook()}={}) {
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
     return Boolean(scope&&!signal?.aborted&&book.acknowledge(scope,requestId));
   },
   wrapTurn(send) {
     if(typeof send!=='function')throw new TypeError('missing turn handler');
     return async (session,input,signal)=>{
       if(signal?.aborted)return {status:'cancelled'};
       const start=await resolveScope(session);
       if(!start)return {status:'login-required'};
       const result=await send(session,input,signal);
       if(result?.status!=='complete')return result;
       const end=await resolveScope(session);
       if(signal?.aborted)return {status:'cancelled'};
       if(!end||scopeKey(start)!==scopeKey(end))return {status:'login-required'};
       book.stage(end,{requestId:result.requestId,userText:input.text,reply:result.reply,
         captureConfirmed:input.consent===true,verdict:'complete-visible'});
       return result;
     };
   }
 });
}
