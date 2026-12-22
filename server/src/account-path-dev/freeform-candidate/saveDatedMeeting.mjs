import {createHash} from 'node:crypto';
import {resolveEventDay} from './eventDay.mjs';
const S='ef_quiz_account_dev';
const digest=/^[a-f0-9]{64}$/;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const ownerQuery=`SELECT s.account_id FROM ${S}.session s
 JOIN ${S}.chat_path_preference p USING (account_id)
 WHERE s.browser_digest=$1 AND s.token_digest=$2 AND s.expires_at>clock_timestamp()
 AND p.capture_enabled IS TRUE FOR UPDATE OF s,p`;
const existingQuery=`SELECT id,request_id,payload_digest FROM ${S}.chat_path_observation
 WHERE account_id=$1 AND (request_id=$2 OR (event_day=$3 AND event_key=$4))`;
const priorQuery=`SELECT id FROM ${S}.chat_path_observation
 WHERE account_id=$1 AND event_day<$2 AND event_key=$3
   AND pattern_key='carry-responsibility-first'
   AND summary->>'context'='meeting-no-reply'
   AND summary->>'reaction'='questioned-own-words'
   AND unlinked_at IS NULL AND corrected_fact IS NULL
 ORDER BY event_day DESC,id LIMIT 1 FOR UPDATE`;
const insertQuery=`INSERT INTO ${S}.chat_path_observation
 (account_id,request_id,pattern_key,summary,payload_digest,event_day,event_key)
 VALUES($1,$2,'carry-responsibility-first',$3::jsonb,$4,$5,$6)
 ON CONFLICT(account_id,request_id) DO NOTHING RETURNING id`;
const status=s=>({status:s});

// transaction must resolve all operations on one real database connection, at
// read-committed isolation. The preference row lock serializes dated writers.
export function createSaveDatedMeeting(transaction) {
 if(typeof transaction!=='function')throw new TypeError('missing transaction');
 return async (session,{requestId,eventDay,eventKey}={})=>{
  if(!digest.test(session?.browserDigest??'')||!digest.test(session?.sessionDigest??''))return status('login-required');
  if(!uuid.test(requestId??'')||!/^\d{4}-\d{2}-\d{2}$/.test(eventDay??'')||
    !resolveEventDay(eventDay)||eventKey!=='meeting')return status('invalid-request');
  const summary=JSON.stringify({context:'meeting-no-reply',reaction:'questioned-own-words',followThrough:null});
  const hash=createHash('sha256').update(JSON.stringify([eventDay,eventKey,summary])).digest('hex');
  try{return await transaction(async db=>{
    const owner=(await db.query(ownerQuery,[session.browserDigest,session.sessionDigest])).rows[0]?.account_id;
    if(!owner)return status('not-current');
    const matches=(await db.query(existingQuery,[owner,requestId,eventDay,eventKey])).rows;
    const exact=matches.find(row=>row.request_id===requestId&&row.payload_digest===hash);
    if(exact&&matches.length===1)return {status:'saved',id:exact.id};
    if(matches.length)return status('not-current');
    const related=(await db.query(priorQuery,[owner,eventDay,eventKey])).rows.length===1;
    const row=(await db.query(insertQuery,[owner,requestId,summary,hash,eventDay,eventKey])).rows[0];
    return row?{status:'saved',id:row.id,...(related?{hintAnchor:requestId}:{})}:status('not-current');
  },session);}catch{return status('try-again');}
 };
}
