-- Local integrated candidate only. Requires EF425 candidate and existing EF403 history.
BEGIN;
CREATE TABLE ef_quiz_account_dev.cognition_source (
 account_id uuid NOT NULL,
 source_ref uuid NOT NULL,
 conversation_id uuid NOT NULL,
 turn_id uuid NOT NULL,
 message_id uuid NOT NULL,
 span_start int NOT NULL CHECK(span_start>=0),
 span_end int NOT NULL CHECK(span_end>span_start),
 source_version text NOT NULL,
 quote_hash text NOT NULL CHECK(quote_hash ~ '^[a-f0-9]{64}$'),
 status text NOT NULL CHECK(status IN ('active','withdrawn')),
 PRIMARY KEY(account_id,source_ref),
 UNIQUE(account_id,conversation_id,turn_id,message_id,span_start,span_end,source_version),
 FOREIGN KEY(account_id,conversation_id,turn_id) REFERENCES ef_quiz_account_dev.chat_logical_turn(account_id,conversation_id,turn_id) ON DELETE CASCADE
);
CREATE TABLE ef_quiz_account_dev.cognition_source_revocation (
 account_id uuid NOT NULL REFERENCES ef_quiz_account_dev.account(id) ON DELETE CASCADE,
 message_id uuid NOT NULL,
 span_start int NOT NULL CHECK(span_start>=0),
 span_end int NOT NULL CHECK(span_end>span_start),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(account_id,message_id,span_start,span_end)
);
CREATE TABLE ef_quiz_account_dev.cognition_source_cleanup (
 account_id uuid NOT NULL REFERENCES ef_quiz_account_dev.account(id) ON DELETE CASCADE,
 source_ref uuid NOT NULL,
 target text NOT NULL CHECK(target IN ('memory','pattern')),
 action text NOT NULL CHECK(action IN ('suppress','delete_derived')),
 state text NOT NULL CHECK(state IN ('pending','completed','failed')),
 requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 completed_at timestamptz,
 PRIMARY KEY(account_id,source_ref,target,action)
);
REVOKE ALL ON ef_quiz_account_dev.cognition_source,ef_quiz_account_dev.cognition_source_revocation,ef_quiz_account_dev.cognition_source_cleanup FROM PUBLIC;
COMMIT;
