-- Opt-in DEV experiment enrollment only, empty by default. Apply separately
-- after reviewed DEV ACL and scope; never use legacy path capture_enabled.
BEGIN;
CREATE TABLE ef_quiz_account_dev.cognition_enrollment (
 account_id uuid PRIMARY KEY REFERENCES ef_quiz_account_dev.account(id) ON DELETE CASCADE,
 enabled boolean NOT NULL DEFAULT false,
 current_context_enabled boolean NOT NULL DEFAULT false,
 epoch bigint NOT NULL DEFAULT 0 CHECK(epoch>=0),
 variant text NOT NULL CHECK(variant IN ('A','B')),
 experiment_id text NOT NULL,
 expires_at timestamptz NOT NULL,
 approved_at timestamptz NOT NULL
);
REVOKE ALL ON ef_quiz_account_dev.cognition_enrollment FROM PUBLIC;
COMMIT;
