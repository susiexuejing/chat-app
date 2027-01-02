# DEV only: EF-426/427 staged deployment

No automatic migration or unit activation on merge, no production target, and
no new budget. The worker is deliberately a one-shot bounded tick for the
first synthetic experiment. The ordinary account socket is unchanged.
Use only a reviewed, protected merged commit; back up the existing signed
account service files, owner unit/drop-ins, schema/ACL (schema only), DEV
pg_hba/pg_ident, and static build. No user rows or credentials in an artifact.

1. Source + build verification. Generate SQL with
   node deployment/ef427/prepare-migration.mjs (ROLLBACK by default).
   Review exact hashes and source list, then run with psql -X -v ON_ERROR_STOP=1
   as postgres on the local socket /run/ef-quiz-postgres-dev, port 55439,
   database ef_quiz_qa_dev. Dry-run must report 5 new roles and 7 candidate
   objects (among checked objects), rollback; all remain absent afterward.
   Only after a successful dry run and exact DEV scope may the explicit
   --apply artifact be used. A partially applied or preexisting schema stops.
2. Provision new locked/no-shell OS identities ef427_dev_worker and
   ef_derived_scope_operator_qa, separate from root/ordinary account. Verify
   new identities not in sudo or ordinary account groups. The worker can use
   four narrowly granted local DB role identities; operator can only register
   the exact already-approved visible synthetic source hashes. No database
   passwords, broad role membership, external TCP, or raw history grants.
   Install exact peer/ident snippets ahead of general local rules in the
   actual local DEV PostgreSQL cluster, validate rule parse, reload only DEV,
   prove each role via peer and all storage readiness checks. Preserve existing
   rules, backups, guest401, ordinary account and public pages.
3. Create directories with the exact permissions required by code: root:worker
   /run/ef399-dev-derived-owner 0710, root:worker /run/ef427-dev-worker 0750,
   root:operator /run/ef427-dev-scope-operator 0750, worker-owned
   /var/lib/ef427-dev-worker-audit 0700. Manifests and environment files are
   root-owned group-readable only, not public repo/logged. Install the new
   socket and two disabled-by-default one-shot services from reviewed files.
   Do not enable the new socket until an explicit current paid short window.
   Verify existing socket descriptor, new distinct descriptor and kernel peer
   identities. A background approval is exact job ID + purpose + owner + expiry.
   The existing owner process and per-day ledger guard is the only paid model
   sender; both sockets must share it. A durable per-job marker prevents reuse.
4. Existing account runtime: enable EF427_DEV_SHOWN_RECEIPT only when the
   additive receipt table/column grant is verified. Do not expose source or
   grant user analysis from the receipt alone. Enable EF427_DEV_PATTERN_UI
   only with independent scope row and matching exact experiment, existing
   session verification, exact authorized source registry and separate pattern
   state approval. Manual DEV frontend build ef427_pattern_ui_qa is separate
   from EF421 cognition and both default off. No fixture mode fallback for
   this actual view. The UI permit remains independent of the paid short window.
5. Freeze a new synthetic scenario, the exact texts/hashes, independent review
   criteria, purpose and bounded expiry before sending. CEO's actual histories
   are excluded. Run natural dialogue from normal DEV front-end, not direct
   backend model calls. Record exact shown turn IDs and validate fingerprints
   within the new conversation. Register only those approvals using the
   operator one-shot manifest. An operator does not turn on memory or pattern
   consent; provision a separately approved account scoped purpose grant and
   pattern state only for the synthetic test, with existing personal data
   unchanged. A first worker tick may admit jobs while owner is not ready,
   without paid calls. Read back only job references; explicitly bind permitted
   job IDs/purpose in owner and worker env. Start the separate owner socket
   during the already-approved temporary key window and verify both listeners
   and private readiness; then run bounded worker tick. The worker never gets
   a provider key. No automatic paid replay after any running/ambiguous job.
6. Independently inspect actual generated proposal, frozen-source evidence,
   actual safe request/public response audit and storage result. No-candidate
   is valid; do not substitute fixture output. Verify two independent events
   vs repeated discussion rows, original discussion date, user rename and
   refresh in normal My > My Modes. Close the paid service and delete the
   temporary key; the approved read-only review permit can remain until its
   own expiry. Confirm user session/guest protection and unchanged ledger.
   Record all limitations and don't claim EF428 30–50-turn completion.

Rollback: disable new flags and worker/scope/socket units first, restore signed
account/owner files, peer files and previous static frontend (known SHA).
For a failed initial migration it is one atomic transaction (no partial
schema). After a successfully committed migration, preserve user data and
remove access/disable new roles rather than dropping populated tables without
explicit approved data retention handling. Never reset the budget ledger or
write production. The dry-run and default-off source release themselves make
no permission, paid call, or data changes.
