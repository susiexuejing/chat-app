-- EF-426 isolated local candidate. No migration/application grants executed in DEV.
BEGIN;
CREATE TABLE ef_quiz_account_dev.memory_account_state (
 account_id uuid PRIMARY KEY REFERENCES ef_quiz_account_dev.account(id) ON DELETE CASCADE,
 revision bigint NOT NULL DEFAULT 0 CHECK(revision>=0),
 permission_epoch bigint NOT NULL DEFAULT 0 CHECK(permission_epoch>=0),
 personalization_enabled boolean NOT NULL DEFAULT false
);
CREATE TABLE ef_quiz_account_dev.memory_grant (
 account_id uuid NOT NULL REFERENCES ef_quiz_account_dev.memory_account_state(account_id) ON DELETE CASCADE,
 grant_id uuid NOT NULL,
 purpose text NOT NULL CHECK(purpose IN ('personalize_chat','memory_extract','mode_path_analysis')),
 category_scope text[] NOT NULL,
 sensitivity_scope text[] NOT NULL,
 source_scope uuid[],
 consent_source_ref uuid NOT NULL,
 granted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 expires_at timestamptz,
 status text NOT NULL CHECK(status IN ('active','revoked','expired')),
 permission_epoch bigint NOT NULL CHECK(permission_epoch>=0),
 PRIMARY KEY(account_id,grant_id)
);
CREATE TABLE ef_quiz_account_dev.personal_memory (
 account_id uuid NOT NULL REFERENCES ef_quiz_account_dev.memory_account_state(account_id) ON DELETE CASCADE,
 memory_id uuid NOT NULL,
 memory_key text NOT NULL CHECK(memory_key ~ '^[0-9a-f]{64}$'),
 category text NOT NULL CHECK(category IN ('life_event','identity_context','role_relationship','communication_preference','value_goal','interest_resource','life_background')),
 subtype text,
 value jsonb NOT NULL CHECK(jsonb_typeof(value)='object'),
 excerpt text NOT NULL CHECK(char_length(btrim(excerpt)) BETWEEN 1 AND 600),
 origin text NOT NULL CHECK(origin IN ('user_report','user_confirmed','externally_verified')),
 observed_at timestamptz NOT NULL,
 valid_from timestamptz,valid_to timestamptz,
 temporal_precision text NOT NULL CHECK(temporal_precision IN ('exact','day','month','year','approx','unknown')),
 sensitivity text NOT NULL CHECK(sensitivity IN ('ordinary','sensitive')),
 status text NOT NULL CHECK(status IN ('active','suppressed')),
 current_version bigint NOT NULL CHECK(current_version>=1),
 permission_epoch bigint NOT NULL CHECK(permission_epoch>=0),
 grant_id uuid NOT NULL,
 PRIMARY KEY(account_id,memory_id),
 UNIQUE(account_id,memory_key),
 FOREIGN KEY(account_id,grant_id) REFERENCES ef_quiz_account_dev.memory_grant(account_id,grant_id),
 CHECK(valid_from IS NULL OR valid_to IS NULL OR valid_from<=valid_to)
);
CREATE TABLE ef_quiz_account_dev.memory_source (
 account_id uuid NOT NULL,
 memory_id uuid NOT NULL,
 memory_version bigint NOT NULL CHECK(memory_version>=1),
 source_ref uuid NOT NULL,
 conversation_id uuid NOT NULL,
 turn_id uuid NOT NULL,
 message_id uuid NOT NULL,
 source_version text NOT NULL,
 quote_hash text NOT NULL CHECK(quote_hash ~ '^[0-9a-f]{64}$'),
 source_visibility text NOT NULL CHECK(source_visibility IN ('active','withdrawn')),
 PRIMARY KEY(account_id,memory_id,memory_version,source_ref),
 FOREIGN KEY(account_id,memory_id) REFERENCES ef_quiz_account_dev.personal_memory(account_id,memory_id) ON DELETE CASCADE
);
CREATE TABLE ef_quiz_account_dev.memory_version (
 account_id uuid NOT NULL,
 memory_id uuid NOT NULL,
 version bigint NOT NULL CHECK(version>=1),
 change_kind text NOT NULL CHECK(change_kind IN ('created','corrected','suppressed')),
 permission_epoch bigint NOT NULL CHECK(permission_epoch>=0),
 changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(account_id,memory_id,version),
 FOREIGN KEY(account_id,memory_id) REFERENCES ef_quiz_account_dev.personal_memory(account_id,memory_id) ON DELETE CASCADE
);
CREATE TABLE ef_quiz_account_dev.memory_index (
 account_id uuid NOT NULL,
 memory_id uuid NOT NULL,
 memory_version bigint NOT NULL,
 search_text text NOT NULL,
 permission_epoch bigint NOT NULL CHECK(permission_epoch>=0),
 PRIMARY KEY(account_id,memory_id),
 FOREIGN KEY(account_id,memory_id) REFERENCES ef_quiz_account_dev.personal_memory(account_id,memory_id) ON DELETE CASCADE
);
CREATE TABLE ef_quiz_account_dev.memory_job (
 account_id uuid NOT NULL REFERENCES ef_quiz_account_dev.memory_account_state(account_id) ON DELETE CASCADE,
 job_id uuid NOT NULL,
 dedup_key text NOT NULL CHECK(dedup_key ~ '^[0-9a-f]{64}$'),
 grant_id uuid NOT NULL,
 base_revision bigint NOT NULL CHECK(base_revision>=0),
 permission_epoch bigint NOT NULL CHECK(permission_epoch>=0),
 source_turn_ids uuid[] NOT NULL,
 state text NOT NULL CHECK(state IN ('queued','running','completed','stale','skipped','failed')),
 PRIMARY KEY(account_id,job_id),
 UNIQUE(account_id,dedup_key),
 FOREIGN KEY(account_id,grant_id) REFERENCES ef_quiz_account_dev.memory_grant(account_id,grant_id)
);
CREATE TABLE ef_quiz_account_dev.memory_tombstone (
 account_id uuid NOT NULL REFERENCES ef_quiz_account_dev.memory_account_state(account_id) ON DELETE CASCADE,
 target_kind text NOT NULL CHECK(target_kind IN ('memory_key','source_ref','category','personalization')),
 target_ref text NOT NULL,
 revoke_epoch bigint NOT NULL CHECK(revoke_epoch>=0),
 reason text NOT NULL CHECK(reason IN ('suppress','delete','correct')),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(account_id,target_kind,target_ref)
);
CREATE INDEX personal_memory_owner_active ON ef_quiz_account_dev.personal_memory(account_id,category,status,current_version);
REVOKE ALL ON ef_quiz_account_dev.memory_account_state,ef_quiz_account_dev.memory_grant,ef_quiz_account_dev.personal_memory,ef_quiz_account_dev.memory_source,ef_quiz_account_dev.memory_version,ef_quiz_account_dev.memory_index,ef_quiz_account_dev.memory_job,ef_quiz_account_dev.memory_tombstone FROM PUBLIC;
COMMIT;
