import {showCorrectedPathSummary} from './correctedPathSummary.mjs';
const DIGEST=/^[a-f0-9]{64}$/;
const list=`SELECT p.id,p.summary,p.corrected_fact,p.created_at,p.note,p.revision,p.unlinked_at
 FROM ef_quiz_account_dev.session s
 LEFT JOIN LATERAL (
  SELECT id,summary,corrected_fact,created_at,note,revision,unlinked_at
  FROM ef_quiz_account_dev.chat_path_observation
  WHERE account_id=s.account_id AND pattern_key='carry-responsibility-first'
  ORDER BY created_at DESC,id DESC LIMIT 25
 ) p ON true
 WHERE s.browser_digest=$1 AND s.token_digest=$2 AND s.expires_at>clock_timestamp()
 ORDER BY p.created_at DESC,p.id DESC`;
export function createListCorrectedPathsPg(db) {
  return async session=>{
    if(!DIGEST.test(session?.browserDigest??'')||!DIGEST.test(session?.sessionDigest??''))
      return {status:'login-required'};
    try{
      const result=await db.query(list,[session.browserDigest,session.sessionDigest]);
      if(!result.rows.length)return {status:'login-required'};
      const records=result.rows.filter(r=>r.id).map(r=>({
        id:r.id,summary:showCorrectedPathSummary(r.summary,r.corrected_fact),
        createdAt:new Date(r.created_at).toISOString(),note:r.note,revision:r.revision,unlinked:r.unlinked_at!=null
      }));
      return records.some(r=>!r.summary)?{status:'try-again'}:{status:'signed-in',records};
    }catch{return {status:'try-again'};}
  };
}
