'use strict';
/* global exports */
// Load and validate full persisted pairs before reactivating their server context.
async function restoreAccountThread(history,conversation,signal){
 const failure=(status='try-again')=>({status});
 const messages=[];
 let after=null,pending=null,title=null,readOnly=null;
 try{
   do {
     if(signal?.aborted)return failure('cancelled');
     const page=await history.read(conversation,after,signal);
     if(signal?.aborted)return failure('cancelled');
     if(page.status!=='transcript')return failure(page.status);
     const marked=page.readOnly===true;
     if(readOnly!==null&&readOnly!==marked)return failure();
     readOnly=marked;
     title=page.title;
     let last=after;
     for(const row of page.items){
       if(last!==null&&BigInt(row.position)<=BigInt(last))return failure();
       last=row.position;
       if(row.role==='user'&&!pending)pending=row;
       else if(row.role==='assistant'&&pending?.requestId===row.requestId){
         messages.push({id:row.requestId,requestId:row.requestId,text:pending.content,reply:row.content,restored:true});
         pending=null;
       }else return failure();
     }
     if(page.next!==null&&(last===after||page.next!==last))return failure();
     after=page.next;
   }while(after!==null);
   if(pending||!messages.length)return failure();
   if(readOnly)return {status:'read-only',messages,title};
   const opened=await history.resume(conversation,messages.at(-1).requestId,signal);
   if(signal?.aborted)return failure('cancelled');
   return opened.status==='ready'?{status:'ready',messages,title}:failure(opened.status);
 }catch{return failure(signal?.aborted?'cancelled':'try-again');}
}
exports.restoreAccountThread=restoreAccountThread;
