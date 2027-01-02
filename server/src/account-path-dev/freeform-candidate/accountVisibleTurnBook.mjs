const key=(v)=>typeof v==='string'&&v.length>=1&&v.length<=128;
const clean=(v,n)=>typeof v==='string'&&v.trim()&&Array.from(v).length<=n;

// Bounded in-memory continuity for DEV rehearsal, not a transcript database.
// The caller must revalidate the live account and resolve server-owned thread
// and session scope before any call; no browser-supplied owner or generation.
export function createAccountVisibleTurnBook({now=Date.now}={}) {
 const threads=new Map();
 const maxAge=15*60*1000;
 const makeKey=scope=>[scope?.owner,scope?.thread,scope?.session].every(key)
   ? JSON.stringify([scope.owner,scope.thread,scope.session]):null;
 function cleanUp(t) {
   for(const [id,value] of threads)if(t<value.t||t-value.t>maxAge)threads.delete(id);
 }
 function use(scope,create=false) {
   const k=makeKey(scope);
   const t=now();
   if(!k||!Number.isSafeInteger(t))return null;
   cleanUp(t);
   let value=threads.get(k);
   if(!value&&create&&threads.size<32){value={t,rows:[]};threads.set(k,value);}
   return value?{k,t,value}:null;
 }
 return Object.freeze({
   stage(scope,row) {
     if(row?.verdict!=='complete-visible'||!key(row.requestId)||!clean(row.userText,1200)||!clean(row.reply,900))return false;
     const e=use(scope,true);
     if(!e||e.value.rows.some(x=>x.requestId===row.requestId))return false;
     const rows=e.value.rows.filter(x=>x.visibility==='shown').slice(-5);
     rows.push({owner:scope.owner,thread:scope.thread,requestId:row.requestId,userText:row.userText,reply:row.reply,
       sentAt:e.t,visibility:'pending',verdict:'complete-visible',captureConfirmed:row.captureConfirmed===true});
     e.value.rows=rows;e.value.t=e.t;
     return true;
   },
   acknowledge(scope,requestId) {
     const e=use(scope), row=e?.value.rows.at(-1);
     if(!key(requestId)||row?.requestId!==requestId)return false;
     row.visibility='shown';
     return true;
   },
   read(scope) {
     return use(scope)?.value.rows.filter(r=>r.visibility==='shown').map(r=>({...r}))??[];
   },
   latestCompleted(scope) {
     const row=use(scope)?.value.rows.at(-1);
     return row?.verdict==='complete-visible'?row.requestId:null;
   },
   previous(scope) {
     const row=use(scope)?.value.rows.at(-1);
     return row?.visibility==='shown'?{...row}:null;
   },
   restore(scope, prior) {
     if(!Array.isArray(prior)||prior.length<1||prior.length>5||
       new Set(prior.map(row=>row?.requestId)).size!==prior.length||
       prior.some(row=>!key(row?.requestId)||!clean(row.userText,1200)||!clean(row.reply,900)))return false;
     const e=use(scope,true);
     if(!e)return false;
     // A reply may have committed to history before its shown request was lost.
     // Permit recovery only when every pending row is exactly in the persisted
     // owner-scoped snapshot; never overwrite an actually uncommitted reply.
     if(e.value.rows.some(row=>row.visibility==='pending'&&!prior.some(p=>p.requestId===row.requestId&&p.userText===row.userText&&p.reply===row.reply)))return false;
     e.value.rows=prior.map(row=>({owner:scope.owner,thread:scope.thread,requestId:row.requestId,
       userText:row.userText,reply:row.reply,sentAt:e.t,visibility:'shown',verdict:'complete-visible',captureConfirmed:false}));
     e.value.t=e.t;
     return true;
   },
   clear(scope) {const k=makeKey(scope);if(k)threads.delete(k);}
 });
}
