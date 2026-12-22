-- Review/isolated fixture only. It must not be run against live DEV without
-- the exact approved paired candidate. Existing tables and rights unchanged.
GRANT SELECT (id, account_id, episode_id, origin_request_id, event_text,
              reaction_text, note, revision, unlinked_at, created_at)
  ON ef_quiz_account_dev.chat_path_pending_episode TO ef_quiz_account_qa_runtime;
GRANT INSERT (account_id, episode_id, origin_request_id, event_text, reaction_text)
  ON ef_quiz_account_dev.chat_path_pending_episode TO ef_quiz_account_qa_runtime;
GRANT UPDATE (event_text, note, revision, unlinked_at)
  ON ef_quiz_account_dev.chat_path_pending_episode TO ef_quiz_account_qa_runtime;
