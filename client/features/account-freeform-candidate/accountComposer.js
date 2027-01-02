'use strict';
/* global exports */
// A user may explicitly retry a failed send on an already-open conversation.
// A fresh request still passes every server admission gate; no automatic retry.
const canRetryAccountSend=status=>['failed','timed-out','not-permitted','not-available'].includes(status);
// UI state for the authenticated branch. One attempt per user click.
function createAccountComposer({send,newId,update,timeoutMs=25000,cognitionRetryEnabled=false}) {
  if (![send,newId,update].every(x=>typeof x==='function')) throw new TypeError('missing UI dependencies');
  const initial=()=>({draft:'',messages:[],outgoing:null,status:'idle'});
  let state=initial(),pending=null,parking=null;
  const publish=(patch)=>{
    state={...state,...patch};
    if(parking){
      if(state.status!=='pending'){const settled=parking;parking=null;settled(state.status);}
      return;
    }
    update({...state,messages:state.messages.slice()});
  };
  const abandon=()=>{
    if(!pending)return;
    const attempt=pending;
    pending=null;
    attempt.abort();
  };
  const run=async(outgoing)=>{
    const attempt=new AbortController();
    // A retry is a new transport attempt (the server reserves attempt IDs),
    // but stays attached to the same user bubble.
    const requestId=outgoing.status==='pending'?outgoing.id:newId();
    pending=attempt;
    publish({draft:'',outgoing:{...outgoing,status:'pending'},status:'pending'});
    let timedOut=false, timer;
    let onAbort;
    const stopped=new Promise(resolve=>{
      onAbort=()=>resolve();
      attempt.signal.addEventListener('abort',onAbort,{once:true});
      timer=setTimeout(()=>{timedOut=true;attempt.abort();},timeoutMs);
    });
    let result;
    try{result=await Promise.race([send({text:outgoing.text,requestId,consent:outgoing.consent,...((typeof cognitionRetryEnabled==='function'?cognitionRetryEnabled()===true:cognitionRetryEnabled===true)&&requestId!==outgoing.id?{retryOfRequestId:outgoing.id}:{})},attempt.signal),stopped]);}catch{}
    finally{clearTimeout(timer);attempt.signal.removeEventListener('abort',onAbort);}
    if(pending!==attempt)return;
    pending=null;
    if(result?.status!=='complete'||result.requestId!==requestId||typeof result.reply!=='string'||!result.reply.trim()){
      const terminal=['login-required','limited','not-current','not-permitted','not-available'];
      const status=timedOut?'timed-out':terminal.includes(result?.status)?result.status:'failed';
      publish({outgoing:{...outgoing,status},status});
      return;
    }
    const preview=outgoing.consent===true&&result.pathPreview?.replyId===requestId?result.pathPreview:null;
    const messages=[...state.messages,{id:outgoing.id,requestId,text:outgoing.text,reply:result.reply,...(preview?{pathPreview:preview}:{}),...(result.hint?.anchor===requestId?{relatedHint:true}:{})}];
    publish({outgoing:null,messages,status:result.historyStatus==='not-saved'?'complete-history-not-saved':result.pathStatus==='not-saved'?'complete-path-not-saved':'idle'});
  };
  return Object.freeze({
    edit(draft) {
      if(!state.outgoing&&typeof draft==='string')publish({draft:draft.slice(0,1000),status:'idle'});
    },
    park(settled) {if(!pending||typeof settled!=='function')return false;parking=settled;return true;},
    dispose() {parking=null;abandon();state=initial();},
    reset() {abandon();publish(initial());},
    restore(messages) {abandon();publish({...initial(),messages:messages.slice()});},
    async submit(consent) {
      const text=state.draft.trim();
      if(pending||state.outgoing||!text||typeof consent!=='boolean')return;
      await run({id:newId(),text,consent,status:'pending'});
    },
    async retry() {
      if(pending||!canRetryAccountSend(state.outgoing?.status))return;
      await run(state.outgoing);
    },
  });
}

exports.createAccountComposer=createAccountComposer;
exports.canRetryAccountSend=canRetryAccountSend;
