'use strict';
/* global exports */
// UI state for the authenticated branch. One attempt per user click.
function createAccountComposer({send,newId,update}) {
  if (![send,newId,update].every(x=>typeof x==='function')) throw new TypeError('missing UI dependencies');
  let state={draft:'',messages:[],status:'idle'};
  let pending=null;
  const publish=(patch)=>{
    state={...state,...patch};
    update({...state,messages:state.messages.slice()});
  };
  return Object.freeze({
    edit(draft) {
      if(!pending&&typeof draft==='string')publish({draft:draft.slice(0,1000),status:'idle'});
    },
    dispose() {pending?.abort();pending=null;state={draft:'',messages:[],status:'idle'};},
    reset() {
      pending?.abort();pending=null;publish({draft:'',messages:[],status:'idle'});
    },
    async submit(consent) {
      const text=state.draft.trim();
      if(pending||!text||typeof consent!=='boolean')return;
      const requestId=newId(), attempt=new AbortController();
      pending=attempt;publish({status:'pending'});
      let result;
      try{result=await send({text,requestId,consent},attempt.signal);}catch{}
      if(pending!==attempt||attempt.signal.aborted)return;
      pending=null;
      if(result?.status!=='complete'||result.requestId!==requestId||!result.reply?.trim()){
        publish({status:result?.status==='login-required'?'login-required':'failed'});
        return;
      }
      const preview=consent===true&&result.pathPreview?.replyId===requestId?result.pathPreview:null;
      const messages=[...state.messages,{requestId,text,reply:result.reply,...(preview?{pathPreview:preview}:{}),...(result.hint?.anchor===requestId?{relatedHint:true}:{})}];
      publish({draft:'',messages,status:result.pathStatus==='not-saved'?'complete-path-not-saved':'idle'});
    }
  });
}

exports.createAccountComposer=createAccountComposer;
