-- Separately approved DEV worker capability for a frozen synthetic experiment.
-- Does not create memory grants, analysis opt-in, source scope or budget.
BEGIN;
CREATE TABLE ef_quiz_account_dev.derived_worker_permit(
 account_id uuid NOT NULL REFERENCES ef_quiz_account_dev.account(id) ON DELETE CASCADE,
 experiment_id text NOT NULL CHECK(char_length(btrim(experiment_id)) BETWEEN 1 AND 120),
 source_permission_epoch bigint NOT NULL CHECK(source_permission_epoch>=0),
 purposes text[] NOT NULL CHECK(cardinality(purposes)>0 AND purposes<@ARRAY['memory_extract','mode_path_analysis']::text[]),
 enabled boolean NOT NULL DEFAULT false,
 approved_at timestamptz NOT NULL,
 expires_at timestamptz NOT NULL CHECK(expires_at>approved_at),
 PRIMARY KEY(account_id,experiment_id)
);
REVOKE ALL ON ef_quiz_account_dev.derived_worker_permit FROM PUBLIC;
GRANT SELECT ON ef_quiz_account_dev.derived_worker_permit TO ef_derived_queue_qa,ef_derived_dispatch_qa,ef_derived_model_reader_qa,ef_derived_result_writer_qa;
COMMIT;
