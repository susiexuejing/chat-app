-- Isolated design only. No grant, no live migration, no change to legacy paths.
CREATE TABLE ef_quiz_account_dev.chat_path_pending_episode (
 id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
 account_id uuid NOT NULL REFERENCES ef_quiz_account_dev.account(id) ON DELETE CASCADE,
 episode_id uuid NOT NULL,
 origin_request_id uuid NOT NULL,
 event_text text NOT NULL CHECK(char_length(event_text) BETWEEN 5 AND 120 AND event_text !~ '[[:cntrl:]<>]'),
 reaction_text text NOT NULL CHECK(char_length(reaction_text) BETWEEN 5 AND 68 AND reaction_text !~ '[[:cntrl:]<>]'),
 note text NOT NULL DEFAULT '' CHECK(char_length(note)<=500),
 revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
 unlinked_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(account_id,episode_id),
 UNIQUE(account_id,origin_request_id)
);
REVOKE ALL ON ef_quiz_account_dev.chat_path_pending_episode FROM PUBLIC;
CREATE INDEX ef399_pending_episode_owner_recent ON ef_quiz_account_dev.chat_path_pending_episode
 (account_id,created_at DESC,id DESC) WHERE unlinked_at IS NULL;
