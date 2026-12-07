-- Review candidate only. Dedicated production database and separate owner.
-- Deploys no listener, contacts no provider, and starts disabled with no quota.
BEGIN;
DO $guard$ BEGIN
  IF current_database() <> 'ef_quiz_prod' THEN
    RAISE EXCEPTION 'wrong quiz database';
  END IF;
END $guard$;
CREATE SCHEMA ef_quiz_sms_prod;
REVOKE ALL ON SCHEMA ef_quiz_sms_prod FROM PUBLIC;
CREATE TABLE ef_quiz_sms_prod.policy (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  enabled boolean NOT NULL DEFAULT false,
  global_limit integer CHECK (global_limit BETWEEN 1 AND 100000),
  number_limit integer CHECK (number_limit BETWEEN 1 AND 3),
  CHECK (NOT enabled OR (global_limit IS NOT NULL AND number_limit IS NOT NULL AND number_limit <= global_limit))
);
INSERT INTO ef_quiz_sms_prod.policy (singleton) VALUES (true);
CREATE TABLE ef_quiz_sms_prod.global_usage (beijing_day date PRIMARY KEY, used integer NOT NULL CHECK (used >= 0));
CREATE TABLE ef_quiz_sms_prod.recipient_usage (
  beijing_day date NOT NULL,
  subject_digest text NOT NULL CHECK (subject_digest ~ '^[a-f0-9]{64}$'),
  used integer NOT NULL CHECK (used > 0),
  PRIMARY KEY (beijing_day, subject_digest)
);
REVOKE ALL ON ALL TABLES IN SCHEMA ef_quiz_sms_prod FROM PUBLIC;
CREATE FUNCTION ef_quiz_sms_prod.reserve_send(p_subject text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $body$
DECLARE
  p_day date;
  p_global integer;
  p_per_number integer;
  used_global integer;
  accepted boolean;
BEGIN
  IF p_subject IS NULL OR p_subject !~ '^[a-f0-9]{64}$' THEN RETURN false; END IF;
  SELECT global_limit, number_limit INTO p_global,p_per_number
  FROM ef_quiz_sms_prod.policy WHERE singleton AND enabled FOR SHARE;
  IF NOT FOUND THEN RETURN false; END IF;
  p_day := (clock_timestamp() AT TIME ZONE 'Asia/Shanghai')::date;
  INSERT INTO ef_quiz_sms_prod.global_usage (beijing_day, used) VALUES (p_day, 0)
    ON CONFLICT DO NOTHING;
  SELECT used INTO used_global FROM ef_quiz_sms_prod.global_usage WHERE beijing_day=p_day FOR UPDATE;
  -- A waiter crossing midnight must ask with a fresh request rather than use yesterday's allowance.
  IF used_global >= p_global OR p_day <> (clock_timestamp() AT TIME ZONE 'Asia/Shanghai')::date
  THEN RETURN false; END IF;
  INSERT INTO ef_quiz_sms_prod.recipient_usage AS usage (beijing_day,subject_digest,used)
  VALUES (p_day,p_subject,1) ON CONFLICT (beijing_day,subject_digest) DO UPDATE SET used=usage.used+1
    WHERE usage.used < p_per_number
  RETURNING true INTO accepted;
  IF NOT COALESCE(accepted,false) THEN RETURN false; END IF;
  UPDATE ef_quiz_sms_prod.global_usage SET used=used+1 WHERE beijing_day=p_day;
  RETURN true;
END $body$;
REVOKE ALL ON FUNCTION ef_quiz_sms_prod.reserve_send(text) FROM PUBLIC;
GRANT USAGE ON SCHEMA ef_quiz_sms_prod TO ef_quiz_prod_runtime;
GRANT EXECUTE ON FUNCTION ef_quiz_sms_prod.reserve_send(text) TO ef_quiz_prod_runtime;
COMMIT;
