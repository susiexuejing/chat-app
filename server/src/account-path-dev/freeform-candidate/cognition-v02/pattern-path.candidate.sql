-- EF427 local candidate. No DEV migration, grants, scheduler, or model calls.
BEGIN;
CREATE TABLE ef_quiz_account_dev.pattern_analysis_state (
 account_id uuid PRIMARY KEY REFERENCES ef_quiz_account_dev.account(id) ON DELETE CASCADE,
 revision bigint NOT NULL DEFAULT 0 CHECK(revision>=0),
 permission_epoch bigint NOT NULL DEFAULT 0 CHECK(permission_epoch>=0),
 analysis_enabled boolean NOT NULL DEFAULT false,
 watermark bigint NOT NULL DEFAULT 0 CHECK(watermark>=0)
);
CREATE TABLE ef_quiz_account_dev.pattern_analysis_job (
 account_id uuid NOT NULL REFERENCES ef_quiz_account_dev.pattern_analysis_state(account_id) ON DELETE CASCADE,
 job_id uuid NOT NULL,
 dedup_key text NOT NULL CHECK(dedup_key ~ '^[a-f0-9]{64}$'),
 base_revision bigint NOT NULL CHECK(base_revision>=0),
 permission_epoch bigint NOT NULL CHECK(permission_epoch>=0),
 from_watermark bigint NOT NULL CHECK(from_watermark>=0),
 to_watermark bigint NOT NULL CHECK(to_watermark>=from_watermark),
 source_turn_ids uuid[] NOT NULL,
 status text NOT NULL CHECK(status IN ('queued','running','succeeded','failed','stale')),
 PRIMARY KEY(account_id,job_id),UNIQUE(account_id,dedup_key)
);
CREATE TABLE ef_quiz_account_dev.pattern_incident (
 account_id uuid NOT NULL REFERENCES ef_quiz_account_dev.pattern_analysis_state(account_id) ON DELETE CASCADE,
 incident_id uuid NOT NULL,incident_key text NOT NULL CHECK(incident_key ~ '^[a-f0-9]{64}$'),
 event_date date, temporal_precision text NOT NULL CHECK(temporal_precision IN ('day','month','year','approx','unknown')),
 description text NOT NULL CHECK(char_length(description) BETWEEN 1 AND 600),
 status text NOT NULL CHECK(status IN ('active','needs_review','withdrawn')),
 revision bigint NOT NULL CHECK(revision>=1),
 PRIMARY KEY(account_id,incident_id),UNIQUE(account_id,incident_key),
 CHECK(temporal_precision<>'unknown' OR event_date IS NULL)
);
CREATE TABLE ef_quiz_account_dev.pattern_discussion (
 account_id uuid NOT NULL,discussion_id uuid NOT NULL,incident_id uuid NOT NULL,
 source_ref uuid NOT NULL,conversation_id uuid NOT NULL,turn_id uuid NOT NULL,message_id uuid NOT NULL,
 source_version text NOT NULL,quote_hash text NOT NULL CHECK(quote_hash ~ '^[a-f0-9]{64}$'),
 discussion_date date NOT NULL, excerpt text NOT NULL CHECK(char_length(excerpt) BETWEEN 1 AND 600),
 status text NOT NULL CHECK(status IN ('active','withdrawn')),
 PRIMARY KEY(account_id,discussion_id),UNIQUE(account_id,source_ref),
 FOREIGN KEY(account_id,incident_id) REFERENCES ef_quiz_account_dev.pattern_incident(account_id,incident_id) ON DELETE CASCADE
);
CREATE TABLE ef_quiz_account_dev.personal_pattern (
 account_id uuid NOT NULL REFERENCES ef_quiz_account_dev.pattern_analysis_state(account_id) ON DELETE CASCADE,
 pattern_id uuid NOT NULL, name text NOT NULL CHECK(char_length(btrim(name)) BETWEEN 1 AND 80),
 user_named boolean NOT NULL DEFAULT false, description text NOT NULL CHECK(char_length(description) BETWEEN 1 AND 800),
 uncertainty text NOT NULL CHECK(char_length(uncertainty) BETWEEN 1 AND 500),
 evidence_state text NOT NULL CHECK(evidence_state IN ('observing','preliminary','repeated','needs_review')),
 activity_state text NOT NULL CHECK(activity_state IN ('active','less_recent','needs_review')),
 user_state text NOT NULL CHECK(user_state IN ('unseen','accepted','corrected','rejected','withdrawn')),
 visibility text NOT NULL CHECK(visibility IN ('candidate','visible','hidden')),
 revision bigint NOT NULL CHECK(revision>=1),
 PRIMARY KEY(account_id,pattern_id)
);
CREATE TABLE ef_quiz_account_dev.pattern_evidence (
 account_id uuid NOT NULL,pattern_id uuid NOT NULL,incident_id uuid NOT NULL,
 evidence_role text NOT NULL CHECK(evidence_role IN ('support','counter')),
 incident_revision bigint NOT NULL CHECK(incident_revision>=1),
 PRIMARY KEY(account_id,pattern_id,incident_id),
 FOREIGN KEY(account_id,pattern_id) REFERENCES ef_quiz_account_dev.personal_pattern(account_id,pattern_id) ON DELETE CASCADE,
 FOREIGN KEY(account_id,incident_id) REFERENCES ef_quiz_account_dev.pattern_incident(account_id,incident_id)
);
CREATE TABLE ef_quiz_account_dev.pattern_theory_reference (
 account_id uuid NOT NULL,pattern_id uuid NOT NULL,theory_id text NOT NULL,theory_version text NOT NULL,
 source_ref text NOT NULL, rationale text NOT NULL,
 PRIMARY KEY(account_id,pattern_id,theory_id,source_ref),
 FOREIGN KEY(account_id,pattern_id) REFERENCES ef_quiz_account_dev.personal_pattern(account_id,pattern_id) ON DELETE CASCADE
);
CREATE TABLE ef_quiz_account_dev.pattern_withdrawal (
 account_id uuid NOT NULL REFERENCES ef_quiz_account_dev.pattern_analysis_state(account_id) ON DELETE CASCADE,
 target_kind text NOT NULL CHECK(target_kind IN ('incident_key','source_ref','analysis')),
 target_ref text NOT NULL, permission_epoch bigint NOT NULL CHECK(permission_epoch>=0),
 PRIMARY KEY(account_id,target_kind,target_ref)
);
CREATE INDEX pattern_discussion_date ON ef_quiz_account_dev.pattern_discussion(account_id,incident_id,discussion_date,discussion_id);
REVOKE ALL ON ef_quiz_account_dev.pattern_analysis_state,ef_quiz_account_dev.pattern_analysis_job,ef_quiz_account_dev.pattern_incident,ef_quiz_account_dev.pattern_discussion,ef_quiz_account_dev.personal_pattern,ef_quiz_account_dev.pattern_evidence,ef_quiz_account_dev.pattern_theory_reference,ef_quiz_account_dev.pattern_withdrawal FROM PUBLIC;
COMMIT;
