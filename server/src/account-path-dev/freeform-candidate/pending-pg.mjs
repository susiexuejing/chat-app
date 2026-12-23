const S='ef_quiz_account_dev', T=S+'.chat_path_pending_episode';
const hex=/^[a-f0-9]{64}$/;
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const active=`FROM ${S}.session s JOIN ${S}.chat_path_fixture_account f USING(account_id)`;
const valid=`s.browser_digest=$1 AND s.token_digest=$2 AND s.expires_at>clock_timestamp() AND f.expires_at>clock_timestamp()`;
const consent=`JOIN ${S}.chat_path_preference pref USING(account_id)`;
const current=(proof)=>hex.test(proof?.browserDigest??'')&&hex.test(proof?.sessionDigest??'')?[proof.browserDigest,proof.sessionDigest]:null;
const brief=(v,n)=>typeof v==='string'&&v.trim()===v&&Array.from(v).length>=5&&Array.from(v).length<=n&&!/[<>\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(v);

// Private candidate server adapter. All plans/anchors are server-established;
// writes must run through the current-thread transaction/visible receipt gate.
export function pendingPathsPg(db) {
 if(typeof db?.query!=='function')throw TypeError('private PG expected');
 return Object.freeze({
  async list(proof) {
   const args=current(proof);
   if(!args)return {status:'login-required'};
   const query=`SELECT s.account_id AS owner,p.id,p.event_text AS event,p.reaction_text AS reaction,p.note,p.revision,p.unlinked
    ${active} LEFT JOIN LATERAL (SELECT id,event_text,reaction_text,note,revision,created_at,unlinked_at IS NOT NULL AS unlinked FROM ${T}
      WHERE account_id=s.account_id ORDER BY unlinked_at IS NOT NULL,created_at DESC,id DESC LIMIT 25) p ON true
    WHERE ${valid} ORDER BY p.unlinked,p.created_at DESC,p.id DESC`;
   const {rows}=await db.query(query,args);
   return !rows.length?{status:'login-required'}:{status:'signed-in',owner:rows[0].owner,
     pending:rows.filter(r=>r.id).map(r=>({...r,state:'pending',unlinked:r.unlinked===true}))};
  },
  async anchor(proof,origin) {
   const args=current(proof);
   if(!args||!uuid.test(origin??''))return null;
   const query=`SELECT o.id,o.account_id AS account,o.event_text AS event,o.revision,true AS linked
    ${active} ${consent} JOIN ${T} o USING(account_id)
    WHERE ${valid} AND pref.capture_enabled AND o.origin_request_id=$3 AND o.unlinked_at IS NULL
    LIMIT 2`;
   const {rows}=await db.query(query,[...args,origin]);
   return rows.length===1?rows[0]:null;
  },
  async resolveSave(proof,{origin,episode}={}) {
   const args=current(proof);
   if(!args||!uuid.test(origin??'')||!uuid.test(episode??''))return {status:'unknown'};
   const query=`SELECT o.id,o.revision ${active} JOIN ${T} o USING(account_id)
    WHERE ${valid} AND o.origin_request_id=$3 AND o.episode_id=$4 AND o.unlinked_at IS NULL LIMIT 2`;
   const {rows}=await db.query(query,[...args,origin,episode]);
   return rows.length===1?{status:'saved',id:rows[0].id,revision:rows[0].revision}:{status:'unknown'};
  },
  async insert(proof,origin,plan) {
   const args=current(proof);
   if(!args||!uuid.test(origin??'')||plan?.kind!=='save-pending-once'||!uuid.test(plan.episode??'')||
     !brief(plan.summary?.event,72)||!brief(plan.summary?.reaction,68))return {status:'not-current'};
   const query=`INSERT INTO ${T}(account_id,episode_id,origin_request_id,event_text,reaction_text)
    SELECT s.account_id,$3,$4,$5,$6 ${active} ${consent} WHERE ${valid} AND pref.capture_enabled
    ON CONFLICT DO NOTHING RETURNING id,revision`;
   const {rows}=await db.query(query,[...args,plan.episode,origin,plan.summary.event,plan.summary.reaction]);
   return rows[0]?{status:'saved',...rows[0]}:{status:'not-current'};
  },
  async correct(proof,origin,plan) {
   const args=current(proof);
   if(!args||!uuid.test(origin??'')||plan?.kind!=='update-original'||!uuid.test(plan.id??'')||
     !Number.isSafeInteger(plan.expectedRevision)||plan.expectedRevision<1||!brief(plan.patch?.event,120))return {status:'not-current'};
   const query=`UPDATE ${T} o SET event_text=$3,revision=o.revision+1
    ${active} ${consent} WHERE ${valid} AND pref.capture_enabled
    AND o.account_id=s.account_id AND o.id=$4 AND o.origin_request_id=$5 AND o.revision=$6 AND o.unlinked_at IS NULL
    RETURNING o.id,o.revision`;
   const {rows}=await db.query(query,[...args,plan.patch.event,plan.id,origin,plan.expectedRevision]);
   return rows[0]?{status:'updated',...rows[0]}:{status:'not-current'};
  },
 });
}
