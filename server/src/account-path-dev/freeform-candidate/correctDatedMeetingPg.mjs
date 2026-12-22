import {createCorrectionService} from './applyCorrection.mjs';
import {resolveEventDay} from './eventDay.mjs';
const schema='ef_quiz_account_dev';
const digest=/^[a-f0-9]{64}$/;
const active=`SELECT s.account_id FROM ${schema}.session s
 JOIN ${schema}.chat_path_preference p USING(account_id)
 WHERE s.browser_digest=$1 AND s.token_digest=$2 AND s.expires_at>clock_timestamp()
 AND p.capture_enabled IS TRUE FOR UPDATE OF s,p`;
const targets=`SELECT id,revision,event_day::text AS "eventDay",event_key AS "eventKey",
 CASE WHEN unlinked_at IS NULL THEN 'linked' ELSE 'unlinked' END AS "linkState",
 CASE WHEN corrected_fact IS NULL THEN 'open' ELSE 'closed' END AS "correctionState"
 FROM ${schema}.chat_path_observation WHERE account_id=$1 AND event_day=$2 AND event_key=$3
 LIMIT 2 FOR UPDATE`;
const write=`UPDATE ${schema}.chat_path_observation SET corrected_fact='reply-received',revision=revision+1
 WHERE account_id=$1 AND id=$2 AND revision=$3 AND event_day=$4 AND event_key=$5
 AND unlinked_at IS NULL AND corrected_fact IS NULL AND summary->>'context'='meeting-no-reply' RETURNING revision`;

export function createCorrectDatedMeetingPg(transaction) {
 if(typeof transaction!=='function')throw new TypeError('missing transaction');
 return createCorrectionService((session,doCorrection)=>{
   if(!digest.test(session?.browserDigest??'')||!digest.test(session?.sessionDigest??''))return null;
   return transaction(async db=>{
     const owner=(await db.query(active,[session.browserDigest,session.sessionDigest])).rows[0]?.account_id;
     if(!owner)return null;
     return doCorrection({
      readCorrectionMatches:async ({eventDay,eventKey})=>{
        if(!/^\d{4}-\d{2}-\d{2}$/.test(eventDay)||!resolveEventDay(eventDay)||eventKey!=='meeting')return [];
        return (await db.query(targets,[owner,eventDay,eventKey])).rows;
      },
      updateOriginalFact:async ({id,expectedRevision,eventDay,eventKey})=>
        (await db.query(write,[owner,id,expectedRevision,eventDay,eventKey])).rows[0]?.revision
     });
   },session);
 });
}
