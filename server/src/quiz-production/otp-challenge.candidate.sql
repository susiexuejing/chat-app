-- Review candidate only. No seed, listener, provider, or activation.
BEGIN;
DO $guard$ BEGIN
 IF current_database()<>'ef_quiz_prod' OR current_user='ef_quiz_prod_runtime' THEN
  RAISE EXCEPTION 'wrong production quiz database or owner';
 END IF;
END $guard$;
CREATE SCHEMA ef_quiz_otp_prod;
REVOKE ALL ON SCHEMA ef_quiz_otp_prod FROM PUBLIC;
CREATE TABLE ef_quiz_otp_prod.attempt (
 phone_digest text PRIMARY KEY CHECK (phone_digest ~ '^[0-9a-f]{64}$'),
 browser_digest text NOT NULL CHECK (browser_digest ~ '^[0-9a-f]{64}$'),
 challenge_id text UNIQUE NOT NULL CHECK (challenge_id ~ '^[0-9a-f]{32}$'),
 policy_version text NOT NULL CHECK (policy_version ~ '^prod-quiz-[a-z0-9-]{3,50}$'),
 sent_at timestamptz NOT NULL,
 expires_at timestamptz NOT NULL,
 ready boolean NOT NULL DEFAULT false,
 remaining smallint NOT NULL DEFAULT 3,
 in_flight text CHECK (in_flight ~ '^[0-9a-f]{32}$')
);
CREATE INDEX ef_quiz_otp_expiry ON ef_quiz_otp_prod.attempt(expires_at);
REVOKE ALL ON ALL TABLES IN SCHEMA ef_quiz_otp_prod FROM PUBLIC,ef_quiz_prod_runtime;

-- Reserve before attempting delivery. Uncertain sends are never automatically repeated.
-- Only the runtime supplies separate HMAC digests and random challenge/lease identifiers.
CREATE FUNCTION ef_quiz_otp_prod.reserve(p_phone text,p_browser text,p_challenge text,p_policy text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $f$
DECLARE t timestamptz:=clock_timestamp();
BEGIN
 IF p_phone IS NULL OR p_phone !~ '^[0-9a-f]{64}$' OR
    p_browser IS NULL OR p_browser !~ '^[0-9a-f]{64}$' OR
    p_challenge IS NULL OR p_challenge !~ '^[0-9a-f]{32}$' OR
    p_policy IS NULL OR p_policy !~ '^prod-quiz-[a-z0-9-]{3,50}$' THEN RETURN false; END IF;
 INSERT INTO ef_quiz_otp_prod.attempt AS current_attempt
  (phone_digest,browser_digest,challenge_id,policy_version,sent_at,expires_at)
 VALUES (p_phone,p_browser,p_challenge,p_policy,t,t+interval '5 minutes')
 ON CONFLICT (phone_digest) DO UPDATE SET browser_digest=p_browser,challenge_id=p_challenge,
  policy_version=p_policy,sent_at=t,expires_at=t+interval '5 minutes',ready=false,remaining=3,in_flight=NULL
 WHERE current_attempt.sent_at<=t-interval '60 seconds' AND current_attempt.challenge_id<>p_challenge
   AND (current_attempt.in_flight IS NULL OR current_attempt.expires_at<=t);
 RETURN FOUND;
END $f$;
CREATE FUNCTION ef_quiz_otp_prod.mark_accepted(p_phone text,p_challenge text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $f$
BEGIN
 UPDATE ef_quiz_otp_prod.attempt SET ready=true
 WHERE phone_digest=p_phone AND challenge_id=p_challenge AND expires_at>clock_timestamp()
  AND remaining=3 AND NOT ready AND in_flight IS NULL;
 RETURN FOUND;
END $f$;
CREATE FUNCTION ef_quiz_otp_prod.claim(p_phone text,p_browser text,p_challenge text,p_policy text,p_lease text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $f$
BEGIN
 IF p_lease IS NULL OR p_lease !~ '^[0-9a-f]{32}$' THEN RETURN false; END IF;
 UPDATE ef_quiz_otp_prod.attempt SET remaining=remaining-1,in_flight=p_lease
 WHERE phone_digest=p_phone AND browser_digest=p_browser AND challenge_id=p_challenge
  AND policy_version=p_policy AND ready AND remaining>0 AND in_flight IS NULL AND expires_at>clock_timestamp();
 RETURN FOUND;
END $f$;
-- Call only after the exact provider operation completes. Successful or ambiguous
-- verdicts consume the challenge, but the runtime issues a session only on PASS.
CREATE FUNCTION ef_quiz_otp_prod.finish(p_phone text,p_challenge text,p_lease text,p_consume boolean)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $f$
BEGIN
 UPDATE ef_quiz_otp_prod.attempt SET in_flight=NULL,
   ready=(NOT COALESCE(p_consume,true) AND remaining>0),
   remaining=CASE WHEN COALESCE(p_consume,true) THEN 0 ELSE remaining END
 WHERE phone_digest=p_phone AND challenge_id=p_challenge AND in_flight=p_lease AND expires_at>clock_timestamp();
 RETURN FOUND;
END $f$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA ef_quiz_otp_prod FROM PUBLIC;
GRANT USAGE ON SCHEMA ef_quiz_otp_prod TO ef_quiz_prod_runtime;
GRANT EXECUTE ON FUNCTION ef_quiz_otp_prod.reserve(text,text,text,text),
 ef_quiz_otp_prod.mark_accepted(text,text),ef_quiz_otp_prod.claim(text,text,text,text,text),
 ef_quiz_otp_prod.finish(text,text,text,boolean) TO ef_quiz_prod_runtime;
COMMIT;
