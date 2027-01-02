-- DEV-only independent read/edit surface permit for reviewed synthetic results.
-- Not a provider, extraction or pattern-analysis grant; expires independently
-- of the paid chat/enrollment window without extending the login session.
BEGIN;
CREATE TABLE ef_quiz_account_dev.derived_pattern_ui_scope(
 account_id uuid PRIMARY KEY REFERENCES ef_quiz_account_dev.account(id) ON DELETE CASCADE,
 source_permission_epoch bigint NOT NULL CHECK(source_permission_epoch>=0),
 experiment_id text NOT NULL CHECK(char_length(btrim(experiment_id)) BETWEEN 1 AND 120),
 enabled boolean NOT NULL DEFAULT false,
 approved_at timestamptz NOT NULL,
 expires_at timestamptz NOT NULL CHECK(expires_at>approved_at)
);
REVOKE ALL ON ef_quiz_account_dev.derived_pattern_ui_scope FROM PUBLIC;
GRANT SELECT ON ef_quiz_account_dev.derived_pattern_ui_scope TO ef_quiz_account_qa_runtime;
COMMIT;
