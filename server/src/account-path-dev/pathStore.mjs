import {normalizePathSummary,showPathSummary} from './pathSummary.mjs';
import {createHash} from 'node:crypto';

const DIGEST = /^[a-f0-9]{64}$/;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export const FIRST_PATTERN = 'carry-responsibility-first';

const active = 'browser_digest=$1 AND token_digest=$2 AND expires_at > clock_timestamp()';
const pathEnabled = `SELECT c.account_id FROM ef_quiz_account_dev.chat_path_preference c
  JOIN owner o USING (account_id) WHERE c.capture_enabled IS TRUE FOR UPDATE OF c`;
const record = `WITH owner AS (
  SELECT account_id FROM ef_quiz_account_dev.session WHERE ${active} FOR UPDATE
), enabled AS (${pathEnabled}), eligible_prior AS (
  SELECT p.id FROM ef_quiz_account_dev.chat_path_observation p
  JOIN owner o ON o.account_id=p.account_id WHERE p.id=$6::uuid
    AND p.pattern_key=$4 AND (p.summary->>'reaction')=(($5::jsonb)->>'reaction') AND p.request_id<>$3::uuid AND p.unlinked_at IS NULL
  FOR UPDATE OF p
), saved AS (
  INSERT INTO ef_quiz_account_dev.chat_path_observation AS existing
    (account_id, request_id, pattern_key, summary, prior_id, payload_digest)
  SELECT account_id,$3::uuid,$4,$5::jsonb,(SELECT id FROM eligible_prior),$7 FROM enabled
  ON CONFLICT (account_id,request_id) DO UPDATE SET request_id=EXCLUDED.request_id
  WHERE existing.payload_digest=EXCLUDED.payload_digest
  RETURNING id,prior_id,unlinked_at
)
SELECT EXISTS(SELECT FROM owner) AS authorized,EXISTS(SELECT FROM enabled) AS path_enabled,saved.id,
  CASE WHEN saved.unlinked_at IS NULL AND saved.prior_id=(SELECT id FROM eligible_prior)
    THEN saved.prior_id ELSE NULL END AS prior_id
FROM (SELECT 1) AS control LEFT JOIN saved ON true`;
const list = `SELECT p.id,p.summary,p.created_at,p.note,p.revision,p.unlinked_at
FROM ef_quiz_account_dev.session s
LEFT JOIN LATERAL (
  SELECT id,summary,created_at,note,revision,unlinked_at FROM ef_quiz_account_dev.chat_path_observation
  WHERE account_id=s.account_id AND pattern_key=$3
  ORDER BY created_at DESC,id DESC LIMIT 25
) p ON true WHERE ${active} ORDER BY p.created_at DESC,p.id DESC`;
const continuePath = `WITH owner AS (
  SELECT account_id FROM ef_quiz_account_dev.session WHERE ${active} FOR UPDATE
), enabled AS (${pathEnabled}), existing AS (
  SELECT c.path_id,c.payload_digest,c.revision FROM ef_quiz_account_dev.chat_path_continuation c
  JOIN owner o USING (account_id) WHERE c.request_id=$3::uuid
), updated AS (
  UPDATE ef_quiz_account_dev.chat_path_observation p
  SET summary=$6::jsonb,revision=p.revision+1 FROM enabled
  WHERE p.account_id=enabled.account_id AND p.id=$4::uuid AND p.revision=$5
    AND (p.summary->>'context')=(($6::jsonb)->>'context')
    AND (p.summary->>'reaction')=(($6::jsonb)->>'reaction')
    AND NOT EXISTS (SELECT FROM existing)
  RETURNING p.account_id,p.id,p.revision
), saved AS (
  INSERT INTO ef_quiz_account_dev.chat_path_continuation
    (account_id,request_id,path_id,payload_digest,revision)
  SELECT account_id,$3::uuid,id,$7,revision FROM updated
  RETURNING path_id,revision
), matched AS (
  SELECT path_id,revision FROM saved
  UNION ALL SELECT path_id,revision FROM existing WHERE payload_digest=$7
)
SELECT EXISTS(SELECT FROM owner) AS authorized,EXISTS(SELECT FROM enabled) AS path_enabled,matched.path_id,matched.revision
FROM (SELECT 1) AS control LEFT JOIN matched ON true`;
const edit = `WITH owner AS (
  SELECT account_id FROM ef_quiz_account_dev.session WHERE ${active} FOR UPDATE
), updated AS (
  UPDATE ef_quiz_account_dev.chat_path_observation p
  SET note=$5, revision=p.revision+1 FROM owner
  WHERE p.account_id=owner.account_id AND p.id=$3::uuid AND p.revision=$4
  RETURNING p.id,p.revision
)
SELECT EXISTS(SELECT FROM owner) AS authorized,updated.revision
FROM (SELECT 1) AS control LEFT JOIN updated ON true`;

const unlink = `WITH owner AS (
  SELECT account_id FROM ef_quiz_account_dev.session WHERE ${active} FOR UPDATE
), updated AS (
  UPDATE ef_quiz_account_dev.chat_path_observation p
  SET prior_id=NULL,unlinked_at=clock_timestamp(),revision=p.revision+1 FROM owner
  WHERE p.account_id=owner.account_id AND p.id=$3::uuid AND p.revision=$4 AND p.unlinked_at IS NULL
  RETURNING p.revision
)
SELECT EXISTS(SELECT FROM owner) AS authorized,updated.revision
FROM (SELECT 1) AS control LEFT JOIN updated ON true`;

const isUuid = (v) => typeof v === 'string' && UUID.test(v);
const isDigest = (v) => typeof v === 'string' && DIGEST.test(v);
const bounded = (v, cap, allowEmpty = false) => typeof v === 'string'
  && (allowEmpty || v.trim().length > 0) && Array.from(v).length <= cap
  && !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/u.test(v);
const signedOut = Object.freeze({status:'login-required'});
const invalid = Object.freeze({status:'invalid-request'});
const unavailable = Object.freeze({status:'try-again'});
const credentials = (verified) => isDigest(verified?.browserDigest) && isDigest(verified?.sessionDigest)
  ? [verified.browserDigest,verified.sessionDigest] : null;

/** Server-only: authentication transport must derive these digests from the two verified cookies.
 * Never expose a route accepting account IDs, cookie digests, or observation classification as body inputs.
 * SQL re-checks the live session on every operation. This module does not send provider requests. */
export function createDevPathStore(db) {
  if (typeof db?.query !== 'function') throw new TypeError('invalid path store');
  return Object.freeze({
    async recordObservation(verified, input) {
      const auth=credentials(verified);
      if (!auth) return signedOut;
      const {requestId,patternKey,summary,priorId=null}=input??{};
      const normalized=normalizePathSummary(summary);
      if (!isUuid(requestId) || patternKey!==FIRST_PATTERN || !normalized
        || (priorId!==null && !isUuid(priorId))) return invalid;
      const encoded=JSON.stringify(normalized);
      const digest=createHash('sha256').update(JSON.stringify([patternKey,normalized,priorId])).digest('hex');
      try {
        const result=await db.query(record,[...auth,requestId,patternKey,encoded,priorId,digest]);
        const row=result.rows[0];
        if (!row?.authorized) return signedOut;
        if (!row.path_enabled) return {status:'path-disabled'};
        if (!row.id) return {status:'conflict'};
        return {status:'saved',id:row.id, priorId:row.prior_id??null, hintAnchor:row.prior_id?requestId:null};
      } catch {return unavailable;}
    },
    // Call only for a previously resolved continuation, not a new or ambiguous event.
    async continueObservation(verified,input) {
      const auth=credentials(verified);
      if (!auth) return signedOut;
      const {requestId,id,revision,summary}=input??{};
      const normalized=normalizePathSummary(summary);
      if (!isUuid(requestId)||!isUuid(id)||!Number.isInteger(revision)||revision<1||revision>=2147483647
        || !normalized?.followThrough) return invalid;
      const encoded=JSON.stringify(normalized);
      const digest=createHash('sha256').update(JSON.stringify([id,revision,normalized])).digest('hex');
      try {
        const row=(await db.query(continuePath,[...auth,requestId,id,revision,encoded,digest])).rows[0];
        if (!row?.authorized) return signedOut;
        if (!row.path_enabled) return {status:'path-disabled'};
        return row.path_id?{status:'updated',id:row.path_id,revision:row.revision}:{status:'not-current'};
      } catch {return unavailable;}
    },
    async listPaths(verified) {
      const auth=credentials(verified);
      if (!auth) return signedOut;
      try {
        const result=await db.query(list,[...auth,FIRST_PATTERN]);
        if (!result.rows.length) return signedOut;
        return {status:'signed-in',patternKey:FIRST_PATTERN,records:result.rows.filter(r=>r.id).map(r=>({
          id:r.id, summary:showPathSummary(r.summary), createdAt:new Date(r.created_at).toISOString(),
          note:r.note, revision:r.revision, unlinked:r.unlinked_at!=null
        }))};
      } catch {return unavailable;}
    },
    async unlinkObservation(verified,input) {
      const auth=credentials(verified);
      if (!auth) return signedOut;
      const {id,revision}=input??{};
      if (!isUuid(id)||!Number.isInteger(revision)||revision<1||revision>=2147483647) return invalid;
      try {
        const row=(await db.query(unlink,[...auth,id,revision])).rows[0];
        if (!row?.authorized) return signedOut;
        return row.revision==null?{status:'not-current'}:{status:'unlinked',revision:row.revision};
      } catch {return unavailable;}
    },
    async editNote(verified,input) {
      const auth=credentials(verified);
      if (!auth) return signedOut;
      const {id,revision,note}=input??{};
      if (!isUuid(id) || !Number.isInteger(revision) || revision<1 || revision>=2147483647
        || !bounded(note,500,true)) return invalid;
      try {
        const result=await db.query(edit,[...auth,id,revision,note.trim()]);
        const row=result.rows[0];
        if (!row?.authorized) return signedOut;
        // Intentionally indistinguishable for missing, wrong owner, or stale versions.
        return row.revision==null?{status:'not-current'}:{status:'updated',revision:row.revision};
      } catch {return unavailable;}
    }
  });
}
