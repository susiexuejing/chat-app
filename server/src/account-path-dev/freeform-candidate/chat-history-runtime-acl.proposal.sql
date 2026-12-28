-- EF-403 DEV candidate only; run separately after schema/retention review.
-- This grants no access to other schemas, accounts, credentials or existing chats.
BEGIN;
GRANT SELECT ON ef_quiz_account_dev.chat_history_thread, ef_quiz_account_dev.chat_history_turn
  TO ef_quiz_account_qa_runtime;
GRANT INSERT (id, account_id, title), UPDATE (title, updated_at) ON ef_quiz_account_dev.chat_history_thread
  TO ef_quiz_account_qa_runtime;
GRANT INSERT (conversation_id, account_id, request_id, user_text, assistant_text)
  ON ef_quiz_account_dev.chat_history_turn TO ef_quiz_account_qa_runtime;
COMMIT;
