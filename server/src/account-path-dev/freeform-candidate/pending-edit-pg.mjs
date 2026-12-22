const hex=/^[a-f0-9]{64}$/;
const S='ef_quiz_account_dev';
const login=`SELECT s.account_id AS id FROM ${S}.session s
 JOIN ${S}.chat_path_fixture_account q USING(account_id)
 WHERE s.browser_digest=$1 AND s.token_digest=$2 AND s.expires_at>clock_timestamp()
 AND q.expires_at>clock_timestamp() FOR UPDATE OF s`;
const baseFilter=`WHERE account_id=$1 AND id=$2`;
const owned=(table)=>`SELECT id,account_id AS owner,revision,unlinked_at IS NOT NULL AS unlinked FROM ${S}.${table} ${baseFilter} FOR UPDATE`;
const update=(table,kind)=>`UPDATE ${S}.${table} SET
 ${kind==='note'?'note=$6':'unlinked_at=clock_timestamp()'+(table==='chat_path_observation'?',prior_id=NULL':'')},
 revision=revision+1 WHERE account_id=$1 AND id=$2 AND revision=$3 AND unlinked_at IS NULL
  AND EXISTS(SELECT 1 FROM ${S}.session s JOIN ${S}.chat_path_fixture_account q USING(account_id)
   WHERE s.account_id=$1 AND s.browser_digest=$4 AND s.token_digest=$5 AND s.expires_at>clock_timestamp()
   AND q.expires_at>clock_timestamp()) RETURNING revision`;

export function transactionalPendingEdit({transaction}={}){
 if(typeof transaction!=='function')throw TypeError('transaction required');
 return async (verified,id,apply)=>{
  const {browserDigest:b,sessionDigest:t}=verified??{};
  if(!hex.test(b??'')||!hex.test(t??''))return {status:'login-required'};
  return transaction(async db=>{
   const scope=(await db.query(login,[b,t])).rows;
   const owner=scope.length===1?scope[0].id:null;
   if(!owner)return {status:'login-required'};
   const legacy='chat_path_observation', pending='chat_path_pending_episode';
   const first=(await db.query(owned(legacy),[owner,id])).rows.map(x=>({...x,store:'legacy'}));
   const second=(await db.query(owned(pending),[owner,id])).rows.map(x=>({...x,store:'pending'}));
   const doFor=(table)=>async (op,input)=>{
    if(!['note','unlink'].includes(op)||input?.id!==id)return {status:'not-current'};
    const args=[owner,id,input.revision,b,t];if(op==='note')args.push(input.note);
    const v=(await db.query(update(table,op),args)).rows[0];
    return v?{status:op==='note'?'updated':'unlinked',revision:v.revision}:{status:'not-current'};
   };
   return apply({owner,rows:[...first,...second],applyLegacy:doFor(legacy),applyPending:doFor(pending)});
  });
 };
}
