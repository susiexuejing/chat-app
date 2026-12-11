# EF-399 account path candidate (not mounted)

The normal DEV workflow publishes the main application frontend and backend build. It does not deploy the standing phone-account listener or apply its schema. Keep the main anonymous chat session separate from the phone account, and do not widen the current scoped cookie.

Standing listener reference: repository commit 7fe3df5, quiz-public runtime plus Unix HTTP adapter. The listener passes an exact request path and a trusted second argument. The path transport takes a URL field. The composition tests cover translation and legacy delegation, with paths off by default. The existing listener route allowlist and DB grants do not yet cover this candidate.

Release gates before any live exposure:
- Verify the actual running listener version and target environment without printing credentials or account data.
- Start with a synthetic-only cohort. Leave account preference off by default and make the proposed consent copy and off control visible before real capture.
- Preserve the existing cookie names, scope and verification. Never trust a browser account ID or an ingress header for private verification.
- Apply least-privilege candidate DB changes only on the verified DEV target. No production data or deployments.
- Verify old quiz reads, candidate routes default-off, no provider/SMS side effects for reads, and rollback restores the previous routes.
- Run the end-to-end authenticated DEV journey with fictional data before claiming the live feature.
