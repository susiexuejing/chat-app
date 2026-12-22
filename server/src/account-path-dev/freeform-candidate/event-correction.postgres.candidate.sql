-- Isolated rehearsal candidate only. Not a DEV migration instruction.
-- Run against a disposable schema initialized with the pinned baseline SQL.
BEGIN;
ALTER TABLE ef_quiz_account_dev.chat_path_observation
  ADD COLUMN event_day date,
  ADD COLUMN event_key text,
  ADD COLUMN corrected_fact text,
  ADD CONSTRAINT ef399_event_metadata_pair CHECK (
    (event_day IS NULL AND event_key IS NULL)
    OR (event_day IS NOT NULL AND event_key IS NOT NULL AND event_key ~ '^[a-z][a-z0-9-]{0,63}$')
  ),
  ADD CONSTRAINT ef399_corrected_fact_scope CHECK (
    corrected_fact IS NULL OR (corrected_fact='reply-received' AND event_day IS NOT NULL
      AND summary->>'context'='meeting-no-reply')
  );
CREATE INDEX ef399_correction_event_lookup
  ON ef_quiz_account_dev.chat_path_observation(account_id,event_day,event_key)
  WHERE event_day IS NOT NULL;
COMMIT;
