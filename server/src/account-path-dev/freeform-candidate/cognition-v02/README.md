# Cognition v0.2 candidate -- local-only design boundary
This module is not imported by the running application. No new provider, API,
scheduler, grants, migration execution or UI exposure. Candidate SQL requires
existing EF403 account/history and explicit DEV review. Trusted auth/current
permission and independent semantic evidence checks remain caller dependencies.
The local QA program creates isolated fake accounts and fictional inputs;
fixture responses are not actual model results.
Run node --test cognitionBoundary.test.mjs and optional qa checks via
npm ci --ignore-scripts in qa (PGlite 0.6.4), then node each *check.mjs.
Production/DEV authorization, actual DB ACL/version, async cleanup worker,
semantic validation, actual provider calls from normal UI, full QA all not run.

### Default-off current-context pilot (EF-421 / EF-425)
The actual existing account composition has been exercised with a disposable PGlite
database, two fictional accounts, the normal start/send/shown operations and a
fixture provider. The opted-in account negotiates cognition-v02, commits a
literal user report to the current-conversation state and existing chat history;
the other account retains the previous sender. A negated source may not be
truncated into a positive literal report. Provider quality, real frontend, and
remote deployment have not been exercised by these tests.

The account service and budget owner have separate DEV-only switches
(EF421_DEV_COGNITION_ACCOUNT and EF421_DEV_COGNITION_OWNER), both default-off.
The owner must additionally approve the exact model, output cap and expiry no
later than its existing bounded window. An owner-maintained enrollment is
mandatory, with verified fixture session, per-account epoch, and explicit
experiment variant. The client build switch alone confers no access.
The pilot deliberately passes no long-term memory, no capability corpus and no
knowledge retrieval to the provider. It does not establish EF-422 effectiveness.
No production activation or guest route changes are proposed.

Run `node qa/pilot-check.mjs` after `npm ci --prefix qa --ignore-scripts`, plus
the storage QA and Node unit tests listed above. The provider is a fixture;
independent real model evaluation must be initiated in the real DEV frontend.
