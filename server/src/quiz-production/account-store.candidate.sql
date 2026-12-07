-- Candidate ONLY: dedicated, empty production quiz database; no activation.
-- Owner and runtime must be distinct. All external callers go through an
-- authenticated runtime that hashes bearer sessions and performs quiz grading.
BEGIN;
DO $guard$ BEGIN
  IF current_database()<>'ef_quiz_prod' OR current_user='ef_quiz_prod_runtime' THEN
    RAISE EXCEPTION 'wrong production quiz database or owner';
  END IF;
END $guard$;
CREATE SCHEMA ef_quiz_accounts_prod;
REVOKE ALL ON SCHEMA ef_quiz_accounts_prod FROM PUBLIC;
CREATE TABLE ef_quiz_accounts_prod.account (
 id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
 phone_digest text UNIQUE NOT NULL CHECK (phone_digest ~ '^[0-9a-f]{64}$'),
 consent_version text NOT NULL CHECK (consent_version ~ '^prod-quiz-[a-z0-9-]{3,50}$'),
 consented_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE ef_quiz_accounts_prod.session (
 token_digest text PRIMARY KEY CHECK (token_digest ~ '^[0-9a-f]{64}$'),
 account_id uuid NOT NULL REFERENCES ef_quiz_accounts_prod.account(id) ON DELETE CASCADE,
 end_at timestamptz NOT NULL
);
CREATE INDEX quiz_session_end ON ef_quiz_accounts_prod.session(end_at);
CREATE TABLE ef_quiz_accounts_prod.report (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 account_id uuid NOT NULL REFERENCES ef_quiz_accounts_prod.account(id) ON DELETE CASCADE,
 test_key text NOT NULL CHECK (test_key IN ('personality','kindness')),
 submission_id text NOT NULL CHECK (submission_id ~ '^[0-9a-f]{32}$'),
 content jsonb NOT NULL CHECK (jsonb_typeof(content)='object' AND octet_length(content::text)<=1024),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE (account_id,test_key,submission_id)
);
CREATE INDEX quiz_report_history ON ef_quiz_accounts_prod.report(account_id,test_key,id DESC);
REVOKE ALL ON ALL TABLES IN SCHEMA ef_quiz_accounts_prod FROM PUBLIC,ef_quiz_prod_runtime;

-- Only runtime may execute. It must call this after a successful, one-time
-- provider verification; raw phone numbers and codes are never arguments.
CREATE FUNCTION ef_quiz_accounts_prod.open_verified_session(p_phone text, p_token text, p_policy text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $body$
DECLARE owner_id uuid;
BEGIN
 IF p_phone IS NULL OR p_phone !~ '^[0-9a-f]{64}$' OR p_token IS NULL OR p_token !~ '^[0-9a-f]{64}$' OR
    p_policy IS NULL OR p_policy !~ '^prod-quiz-[a-z0-9-]{3,50}$' THEN RETURN false; END IF;
 INSERT INTO ef_quiz_accounts_prod.account AS a (phone_digest,consent_version)
 VALUES (p_phone,p_policy)
 ON CONFLICT (phone_digest) DO UPDATE SET consent_version=EXCLUDED.consent_version,
    consented_at=CASE WHEN a.consent_version=EXCLUDED.consent_version THEN a.consented_at ELSE clock_timestamp() END
 RETURNING id INTO owner_id;
 INSERT INTO ef_quiz_accounts_prod.session(token_digest,account_id,end_at)
 VALUES (p_token,owner_id,clock_timestamp()+interval '15 minutes');
 RETURN true;
END $body$;

CREATE FUNCTION ef_quiz_accounts_prod.close_session(p_token text)
RETURNS void LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $body$
 DELETE FROM ef_quiz_accounts_prod.session WHERE token_digest=p_token
$body$;

-- Only reviewed grading output crosses the write boundary, not answers.
CREATE FUNCTION ef_quiz_accounts_prod.accept_report(p_test text,p_doc jsonb)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $body$
DECLARE item jsonb; k text; tally integer;
BEGIN
 IF p_doc IS NULL OR jsonb_typeof(p_doc)<>'object' OR octet_length(p_doc::text)>1024 THEN RETURN false; END IF;
 IF p_test='kindness' THEN
  IF (p_doc - 'winners'::text)<>'{}'::jsonb OR NOT p_doc ? 'winners' OR jsonb_typeof(p_doc->'winners')<>'array' THEN RETURN false; END IF;
  RETURN (p_doc->'winners') IN ('["A"]','["B"]','["C"]','["D"]','["A","B"]','["A","C"]','["A","D"]','["B","C"]','["B","D"]','["C","D"]');
 END IF;
 IF p_test IS DISTINCT FROM 'personality' OR (p_doc - ARRAY['scores','bankRevision']::text[])<>'{}'::jsonb OR
   NOT (p_doc ? 'scores' AND p_doc ? 'bankRevision') OR
   p_doc->>'bankRevision' !~ '^[0-9a-f]{64}$' OR jsonb_typeof(p_doc->'bankRevision')<>'string'
   OR jsonb_typeof(p_doc->'scores')<>'object' THEN RETURN false; END IF;
 IF ((p_doc->'scores') - ARRAY['EI','SN','TF','JP']::text[])<>'{}'::jsonb THEN RETURN false; END IF;
 FOREACH k IN ARRAY ARRAY['EI','SN','TF','JP'] LOOP
   item:=p_doc->'scores'->k;
   IF item IS NULL OR jsonb_typeof(item)<>'array' THEN RETURN false; END IF;
   IF jsonb_array_length(item)<>2 OR COALESCE(item->>0,'') !~ '^(0|[1-9][0-9]?)$' OR COALESCE(item->>1,'') !~ '^(0|[1-9][0-9]?)$' OR
      jsonb_typeof(item->0)<>'number' OR jsonb_typeof(item->1)<>'number' THEN RETURN false; END IF;
   tally:=(item->>0)::integer + (item->>1)::integer;
   IF tally <> (CASE WHEN k='EI' THEN 24 ELSE 23 END) THEN RETURN false; END IF;
 END LOOP;
 RETURN true;
END $body$;

CREATE FUNCTION ef_quiz_accounts_prod.store_report(p_token text,p_test text,p_submission text,p_doc jsonb)
RETURNS bigint LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $body$
DECLARE owner_id uuid; report_id bigint;
BEGIN
 IF p_submission IS NULL OR p_submission !~ '^[0-9a-f]{32}$' OR NOT ef_quiz_accounts_prod.accept_report(p_test,p_doc) THEN RETURN NULL; END IF;
 SELECT account_id INTO owner_id FROM ef_quiz_accounts_prod.session
  WHERE token_digest=p_token AND end_at>clock_timestamp() FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 INSERT INTO ef_quiz_accounts_prod.report AS r (account_id,test_key,submission_id,content)
 VALUES (owner_id,p_test,p_submission,p_doc)
 ON CONFLICT (account_id,test_key,submission_id) DO UPDATE SET submission_id=EXCLUDED.submission_id
    WHERE r.content=EXCLUDED.content
 RETURNING id INTO report_id;
 RETURN report_id;
END $body$;

CREATE FUNCTION ef_quiz_accounts_prod.read_reports(p_token text,p_test text)
RETURNS TABLE(report_id bigint,content jsonb,created_at timestamptz)
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $body$
 SELECT r.id,r.content,r.created_at FROM ef_quiz_accounts_prod.report r
 JOIN ef_quiz_accounts_prod.session s ON s.account_id=r.account_id
 WHERE s.token_digest=p_token AND s.end_at>clock_timestamp() AND r.test_key=p_test
 ORDER BY r.id DESC LIMIT CASE WHEN p_test='personality' THEN 1 ELSE 50 END
$body$;

-- Reads expose session existence and a saved receipt only to the authenticated
-- session that owns it; the caller still cannot access base tables.
CREATE FUNCTION ef_quiz_accounts_prod.session_active(p_token text)
RETURNS boolean LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $body$
 SELECT EXISTS (SELECT FROM ef_quiz_accounts_prod.session WHERE token_digest=p_token AND end_at>clock_timestamp())
$body$;
CREATE FUNCTION ef_quiz_accounts_prod.read_receipt(p_token text,p_test text,p_id bigint)
RETURNS TABLE(report_id bigint,content jsonb,created_at timestamptz)
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $body$
 SELECT r.id,r.content,r.created_at FROM ef_quiz_accounts_prod.report r
 JOIN ef_quiz_accounts_prod.session s ON s.account_id=r.account_id
 WHERE s.token_digest=p_token AND s.end_at>clock_timestamp() AND r.test_key=p_test AND r.id=p_id
$body$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA ef_quiz_accounts_prod FROM PUBLIC;
GRANT USAGE ON SCHEMA ef_quiz_accounts_prod TO ef_quiz_prod_runtime;
GRANT EXECUTE ON FUNCTION ef_quiz_accounts_prod.open_verified_session(text,text,text),
 ef_quiz_accounts_prod.close_session(text),ef_quiz_accounts_prod.store_report(text,text,text,jsonb),
 ef_quiz_accounts_prod.read_reports(text,text), ef_quiz_accounts_prod.session_active(text),
 ef_quiz_accounts_prod.read_receipt(text,text,bigint) TO ef_quiz_prod_runtime;
COMMIT;
