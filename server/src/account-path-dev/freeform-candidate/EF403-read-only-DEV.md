# EF-403: DEV-only historical read candidate

This branch retains the read-only handler, existing-session scope and regression tests. It does not install or enable them. The primary DEV web deploy is a separate service; it does not deploy the independent account-service overlay.

- Use the real Unix dispatch shape: `dispatch({method, path, headers, rawBody}, true)`. Do not adapt to the browser's raw URL by bypassing the listener. Preserve the listener's trusted ingress and origin checks.
- Leave read-only disabled by default. An operator must use an explicitly approved existing DEV QA owner and a finite window, never a wildcard or a new/fabricated session. The server verifies the native DEV database role, existing browser-bound session and owner before the read and again before returning it.
- Enable no sender or billing window just to recover history. The handler only accepts latest/list/read; preserve the existing sender's separate gating. No phone values, credentials, account IDs or chat text in logs.
- Run `node --test server/src/account-path-dev/freeform-candidate/{readOnlyHistory,readOnlyScope,attachReadOnly}.test.mjs` from the repository root with Node 22.
- Before restarting the independent account service, compare the actual listener and runtime to the reviewed DEV baseline, validate import paths and preserve file metadata and rollback copies. Verify the captured response from the actual HTTP entry after restart, not only syntax or a mocked client. Check homepage and old questionnaire, anonymous session denial, anonymous history denial, and the allowed test account's transcript in the actual browser. Keep operational configuration and temporary QA grants out of Git.
- This does not certify online account switching, sending/retry or the browser's positive recovery result. Current evidence: [EF-403 QA checklist](https://douhaoyu.atlassian.net/browse/EF-403?focusedCommentId=14019).
