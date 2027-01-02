// Recovery for a lost asynchronous wake after a durable shown receipt. The
// scheduler supplies a trusted service proof, not a browser/account ID. Scans
// source IDs only and routes each through the same admission transaction.
// Default off and not yet wired to a production or DEV scheduler.
const S='ef_quiz_account_dev';
const id=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const count=v=>Number.isSafeInteger(v)&&v>=0;
const safe=new Set(['queued','duplicate','skipped','denied','stale','conflict','invalid','failed']);
export function createDerivedAdmissionSweep({enabled=false,environment,transaction,authorizeSweep,verifyStorage,admit,maxBatch=20,approvedOnly=false}={}){
 if(enabled!==true||environment!=='DEV')return async()=>({status:'disabled'});
 if(![transaction,authorizeSweep,verifyStorage,admit].every(f=>typeof f==='function')||!count(maxBatch)||maxBatch<1||maxBatch>50)throw TypeError('trusted scoped replay required');
 return async function replay(proof,{after=0}={}){
  if(!count(after))return {status:'invalid'};
  let scope,rows;
  try{
   if(await verifyStorage()!==true)return {status:'denied'};
   const result=await transaction(async tx=>{
    const a=await authorizeSweep(tx,proof);if(!a||!id(a.account_id)||!count(a.permission_epoch))return null;
    if(approvedOnly===true&&(typeof a.experiment_id!=='string'||!a.experiment_id||!Array.isArray(a.purposes)||!a.purposes.length))return null;
    const out=approvedOnly===true?await tx.query('SELECT r.conversation_id,r.turn_id,r.position::text FROM '+S+'.derived_verified_shown_source r WHERE r.account_id=$1 AND r.permission_epoch=$2 AND r.position>$3 AND EXISTS (SELECT 1 FROM '+S+'.derived_authorized_fictional_source q WHERE q.account_id=r.account_id AND q.conversation_id=r.conversation_id AND q.turn_id=r.turn_id AND q.permission_epoch=r.permission_epoch AND q.experiment_id=$5 AND q.purpose=ANY($6::text[])) ORDER BY r.position LIMIT $4',[a.account_id,a.permission_epoch,after,maxBatch+1,a.experiment_id,a.purposes]):
     await tx.query('SELECT conversation_id,turn_id,position::text FROM '+S+'.derived_verified_shown_source WHERE account_id=$1 AND permission_epoch=$2 AND position>$3 ORDER BY position LIMIT $4',[a.account_id,a.permission_epoch,after,maxBatch+1]);
    return {a,rows:out.rows};
   });if(!result)return {status:'denied'};scope=result.a;rows=result.rows;
  }catch{return {status:'failed'};}
  const outcomes=[];let cursor=after;
  for(const r of rows.slice(0,maxBatch)){
   const position=Number(r.position);
   if(!id(r.conversation_id)||!id(r.turn_id)||!count(position)||position<=cursor)return {status:'failed',cursor,processed:outcomes.length};
   let still;try{still=await transaction(tx=>authorizeSweep(tx,proof));}catch{return {status:'failed',cursor,processed:outcomes.length};}
   if(still?.account_id!==scope.account_id||still?.permission_epoch!==scope.permission_epoch||approvedOnly===true&&(still?.experiment_id!==scope.experiment_id||JSON.stringify(still?.purposes)!==JSON.stringify(scope.purposes)))return {status:'denied',cursor,processed:outcomes.length};
   let result;try{result=await admit(proof,{conversation_id:r.conversation_id,turn_id:r.turn_id});}catch{return {status:'failed',cursor,processed:outcomes.length};}
   const m=result?.memory?.status,p=result?.pattern?.status;
   if(!safe.has(m)||!safe.has(p)||[m,p].some(x=>['failed','stale','conflict','invalid'].includes(x)))return {status:'retry',cursor,processed:outcomes.length};
   outcomes.push({memory:m,pattern:p});cursor=position;
  }
  return {status:'complete',cursor,processed:outcomes.length,has_more:rows.length>maxBatch,outcomes};
 };
}
