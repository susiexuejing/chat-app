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

### Derived job admission coordinator (EF-426 / EF-427 incremental candidate)
`derivedJobCoordinator.mjs` is an independently schedulable server-side adapter,
not a chat reply handler. It accepts only an authenticated, committed and shown
turn wake reference; a trusted permission planner supplies per-purpose source turn
IDs, revision/epoch and grant or analysis watermark. The existing durable stores
revalidate permissions and scope in their own transactions. It schedules memory
and analysis independently; the analysis threshold only controls scheduling,
not evidence independence or the decision to create a pattern. There is no
provider request, content copy, auto-consent, scheduler activation or live UI
binding in this increment. The same source set/permission epoch yields an existing
job; unrelated accounts and revoked or late work are rejected. Pattern job status
is now distinct from admission status so duplicate wakes are identifiable.

Run `node --test derivedJobCoordinator.test.mjs` and
`node qa/derived-job-check.mjs` (isolated PGlite, fictional accounts). A real
background scheduler, actual source/consent planner, extraction validator,
selective memory path, model quality and existing live mode UI integration remain
separate gates; no real provider calls or production changes.

`derivedSourceValidators.mjs` provides trusted adapters for an already registered,
persisted source. It derives the literal user report and Beijing discussion date
from the source gate, not from a proposal's invented fields. Independent review
must still authorize durable memory or incident identity/date; otherwise no
candidate is returned. Separate purpose permissions are checked at readback.
The source-adapter unit suite and the shared real-database source integration
fixture cover wrong account, source revocation, invented text and unknown dates.
These are structural/fixture gates, not a real semantic assessor.

`personalMemoryRetrieval.mjs` selects at most two authorized relevant excerpts and
assigns private short provider aliases. An opaque in-process receipt can be
revalidated for identical current scope, grant, revision, source versions and text
immediately before dispatch. The owner dispatcher integration and real permission
planner remain disabled; no memory is sent merely by building this adapter.

`patternUiBoundary.mjs` defines a default-off DEV account route for real list,
path detail and versioned edits. It exposes chronological discussion dates and
separate independent-event and discussion counts, never raw source refs or
account IDs. Real list/rename round trips are covered by the isolated DB fixture.
The client candidate `CognitionPatternPanel` is integrated into existing 我的 →
我的模式 behind the separate EXPO_PUBLIC_EF427_PATTERNS build switch, which is not
enabled by the EF421 cognition QA workflow. It has no mock fallback; the service
route and separate purpose authority must be registered before enabling. No
changes to live mode data or real UI acceptance are claimed.

The DEV actual role preflight found old chat history SELECT-only and the new
memory/pattern tables intentionally ungranted. Source locking now locks the
logical turn, not the immutable history projection, and rechecks the persisted
projection after obtaining the source lock. Memory reads use shared account
advisory locks; writers/cleanup use matching exclusive locks. The new isolated
request-role ACL candidate grants only SELECT for memory and SELECT plus narrow
user-edit columns for patterns: no history write, consent/epoch/analysis state
change, pattern creation or evidence mutation. `derivedAccountRuntime.mjs`
composes the mode route with existing verified session and fixture admission,
explicit analysis and current enrollment, independently authorized fictional
source scope and source checking. It passes all other existing routes unchanged.
The isolated dedicated-role fixture uses exact narrow grants to validate actual
memory read and authenticated pattern list, date detail, rename and cross-account
rejection. The grant bundle and route remain uninstalled on the real DEV service;
worker and independent live theory/source authorization remain separate.

### EF-426/427 eligible background wake
`derived-ack.candidate.sql` is an additive, not-yet-deployed migration for a durable receipt of a successfully committed and browser-acknowledged logical turn. It has no text and grants the existing account role only SELECT and insert of the four scope fields (no UPDATE or DELETE). A receipt does **not** grant memory or pattern analysis permission. A separate enabled runtime option records it only after the existing shown acknowledgement, verifies actual history and the current committed attempt epoch, and can pass only turn/conversation references to a trusted independent job scheduler. The live chat reply does not wait for derived analysis. An independent worker must still verify the applicable consent, source eligibility, permissions, and versions and recover from the receipt if its in-process wake was missed. There is no real worker activation or model call here. The role-bound pilot exercises no receipt before acknowledgement, duplicate replay, cross-account, stale epoch, actual browser-operation acknowledgment, and the single wake (with no raw text).

### EF-426/427 reviewed background worker (isolated integration, default off)

The candidate has a complete isolated database/role chain; no real DEV worker,
consent, additional role/migration, model dispatch, or public user interface flag
has been enabled by these files. No production use. Run the isolated
PostgreSQL-compatible PGlite checks from this directory:

    node --test *.test.mjs
    node qa/queue-check.mjs
    node qa/completion-check.mjs
    node qa/worker-flow-check.mjs
    node qa/integration-check.mjs

The worker flow check uses a local deterministic transport and independently
predeclared **synthetic** semantic decisions, not real Bailian or general QA
acceptance. Its database exercises the real stores, role ACLs, and dated paths.

Sequence and trust boundaries:
1. Normal account UI commits, then explicitly acknowledges a visible reply
   (cognition_shown_receipt). A silent prefetch or failed attempt is not a source.
2. An independently approved frozen synthetic manifest binds exact account,
   conversation, logical turn, user message, SHA256, purpose, epoch, and expiry.
   Operator registration reads only hashes/IDs and stores provenance plus purpose,
   only for a matched shown original. No prefix-based authorization, no extension
   or revival of a revoked source; no automatic grant from a receipt.
3. Queue-only role admits IDs and revisions for memory/pattern independently;
   lost wake recovery scans bounded durable receipts and deduplicates.
4. Dispatch role claims a particular queued job once, at current permission and
   revision. Running after an ambiguous process/transport failure is not retried
   automatically. It cannot read chat text or write derived data.
5. Model reader obtains only independently approved, registered exact synthetic
   quotes through the restricted view. A private opaque receipt is checked
   immediately before dispatch and after return. It is not an entitlement itself.
6. Payload is the same fixed model/cap with source aliases, literal quote,
   discussion date and optional separately verified theory excerpts. Response
   allows no candidate, one durable self-reported memory candidate, or a pattern
   proposal with independent experience candidates/support/counter, uncertainty
   and actual provided theory IDs. Aliases are mapped server-side, never sent as
   account or grant IDs. No theory is invented when no material was provided.
7. Private owner gate requires separate purpose/job permit and existing common
   budget guard; ordinary chat approval does not authorize background model work.
   No automatic provider retry; UI-initiated synthetic job proof must survive.
8. Independent evidence review issues a short-lived receipt tied to provider
   request and current job. Two discussions of one incident do not qualify as
   two supports. One transaction writes any approved memory or pattern, distinct
   experiences, dated discussions and completion/watermark. On any reject no
   partial candidate becomes visible. User edits and revoked sources are protected
   by stores plus restricted role/DB trigger. No-candidate is a valid outcome.
9. Existing My → My Modes route reads only verified allowed records, not fixtures.

DEV migration order (explicit review and rollback backups first; never run from
application import): existing baseline tables → derived-ack → derived-queue-acl
→ derived-fictional-scope → derived-dispatch-acl → derived-model-source
→ derived-result-writer → derived-synthetic-registration → derived-ui-runtime-acl.
Provision distinct, non-inherited roles before applying their grants and enforce
exact existing fixture identity, artifact hashes, local role/ACL readiness checks.
Do not grant raw history access to queue, dispatch, model reader or result writer.
The separately configured operator may authorize only an already approved exact
synthetic manifest; do not reuse real user history or silently activate opt-in.
No change to production or protected GitHub gates.

Outstanding before any actual provider worker: wire real private worker identity
and authorization, durable scheduling, exact approved source registration and
reviewer policy, budget-owner transport, role-local DB connections, safe failure
and rollback, front-end shown acknowledgement and existing mode route + build
flag. Validate these on DEV using a newly scoped synthetic interaction. Provider
audit of actual payload/public response requires a separately authorized private
store and exact synthetic request/complete-history scope; no hidden reasoning,
credentials, or ordinary user chats. Do not claim real mode generation or final
30–50-turn EF-428 acceptance solely from isolated fixtures.
