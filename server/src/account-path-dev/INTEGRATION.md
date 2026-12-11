# EF-399 account path candidate (not mounted)

The normal DEV workflow publishes the main application frontend and backend build. It does not deploy the standing phone-account listener or apply its schema. Keep the main anonymous chat session separate from the phone account, and do not widen the current scoped cookie.

Standing listener reference: repository commit 7fe3df5, quiz-public runtime plus Unix HTTP adapter. The listener passes an exact request path and a trusted second argument. The path transport takes a URL field. The composition tests cover translation and legacy delegation, with paths off by default. The existing listener route allowlist and DB grants do not yet cover this candidate.

Release gates before any live exposure:
- Verify the actual running listener version and target environment without printing credentials or account data.
- Start with a synthetic-only cohort. A server-owned lookup must admit an active synthetic session for every path operation (list, edit, unlink and rehearse). Missing, failed or negative lookup must not reach storage or the model. Leave account preference off by default; real-user recording is a separate product and release decision.
- Preserve the existing cookie names, scope and verification. Never trust a browser account ID or an ingress header for private verification.
- Apply least-privilege candidate DB changes only on the verified DEV target. No production data or deployments.
- Verify old quiz reads, candidate routes default-off, no provider/SMS side effects for reads, and rollback restores the previous routes.
- Run the end-to-end authenticated DEV journey with fictional data before claiming the live feature.

## DEV baseline observed 2026-12-11

The existing login gateway, account service and DEV PostgreSQL were running. Read-only peer verification confirmed the DEV database/role and Unix connection, the existing session table, and absence of the candidate preference and observation tables.

| File | Current DEV Git blob | Repository candidate at 7fe3df56 |
| --- | --- | --- |
| Unix HTTP listener | 315f46c54332891a366dd6dd6d7004ff6ba4294c | b18e867c7308d04f5dccfe1959a2a17e5d264281 |
| Account runtime | b44b3bbd9e833aad614ad06488e29f03fe4b8e0f | 38e8be67c234ca6b2e9d0b0402f1cd20b18bb902 |
| Existing cookie/quiz transport | 41ed48378ead154f6dfaafc78c91ab43d1f8c481 | 41ed48378ead154f6dfaafc78c91ab43d1f8c481 |

Do not replace the standing listener or runtime with the historical candidate. Preserve current quiz behavior, including login/verification, existing related policies and report history.

### Smallest next gate

1. Rehearse against a disposable, Unix-only service and fixture database, with generated synthetic accounts and no real login data. No public route, new host, SMS, or model request. Run in the ordinary code-review/DEV release channel, keeping the active service unchanged. Exercise the existing dispatch shape and fixture-only option.
2. Compare only the live program source sections needed for account guard configuration, exact route selection, successful response shape and active-session parsing, or use the already reviewed deployment diff if available. Do not display provider configuration, user data or session values. Capture a baseline guard before touching an existing listener.
3. Only once eligible release scope and syntax are verified may the eventual change mount the candidate for an isolated cohort. Check the old login/read boundaries before and after. Rollback disables the new option and restores the pinned prior source/route; do not erase existing quiz data or path data as a side effect.

No actual account path is deployed by this document or the main app workflow.


### Existing screen integration (current candidate)

- `client/app/demo.tsx` → `SyntheticDemoScreen`: keep the default /demo, both released local rehearsal modes, and the account-login return destination unchanged. Do not import or enable the normal guest chat provider from this account rehearsal.
- Select the account-backed rehearsal out of band in the DEV release, never based on a query string asserting privilege. The server must verify the existing session and authorized fixture account on all operations. A 401 shows login required; 404 shows the account rehearsal is unavailable. Never silently switch to local examples or send original chat as a fallback; a 409 leaves the draft in place and asks the operator to reload the record.
- Reuse 「我的 → 我的模式 → 模式详情 → 路径记录」. Do not mix rows from the existing local example repository into an account result or merge based on the displayed name. The existing path API exposes a fixed first `patternKey`. The first run should verify one proposed grouping only, two distinct matching events, one continuation, only the anchored reply, then an edit and unlink. An unlinked row retains its own facts; it stops contributing to future hints.
- The normal GitHub DEV deployment serves the app bundle; it does not activate the standing account listener, create schema/grants, or define fixture ownership. Release evidence must cover the standing service's exact deployed source/route, the operator-owned fixture assignment, the off/rollback default, and both unauthenticated old and new path behavior before opening the same UI. Do not ship an always-on fixture or use an owner's personal account as a fixture.
- Latest accepted baseline: exact `bcd701e` isolated DEV host 41/41 (Unix HTTP, temporary DB, no process restart), plus one independent fixed fictional model request at `4f67e08`. These do not establish whole-flow online browser acceptance. For the next candidate, record the browser-side route and user actions in addition to isolated CI, and do not send more paid model requests without a freshly bounded need.
