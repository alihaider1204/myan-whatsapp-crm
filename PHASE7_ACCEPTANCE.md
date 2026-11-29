# Phase 7 acceptance evidence

Checkpoint: 2026-11-05 (Asia/Karachi). Implementation and local database acceptance are complete; production sign-off remains open.

| Gate | Local evidence | Result |
| --- | --- | --- |
| Migration on empty database | All nine migrations deployed to a new PostgreSQL 17.4 cluster/database on 127.0.0.1:55437 | Passed |
| Schema drift | Prisma migration diff against the current schema | No difference |
| Existing-data upgrade | Older schema populated with contact and published-flow fixtures before publication migration | Passed |
| Restore drill | Custom-format dump, archive inspection, restore into a second generated database, record equality, immutable trigger enforcement | Passed |
| Database concurrency | Six integration checks previously skipped in earlier phases now executed | Passed |
| Bounded database load | 50 duplicate entries concurrently; 100 more distinct entries in batches of 10; four concurrent action executions | 101 completed executions and 101 tasks; sampled elapsed time 888 ms |
| Provider transport contract | Normalized recipient, authenticated text/template payloads, provider token rejection | Passed with intercepted HTTP; no live send |
| Inbound reliability | Signed raw-body verification, invalid-signature rejection, persistence/queue failures return 503 | Passed |
| Monitoring/access | Bounded readiness failure, independent liveness, manager role checks, API-key rejection, workspace-only counts | Passed |
| Redis recovery/load/retry limits | Test implemented with random test-only queue, transient failure, database-to-queue recovery, replay, 100 events and three-attempt permanent failure | Pending: Docker startup hung; no Redis instance available |
| Live provider round trip | Explicit sandbox CLI supplied | Pending: designated sandbox credentials/recipient and receipt checks |
| Browser/keyboard/screen reader | Phase 6 editor implemented | Pending: prior browser-control session could not verify Chrome URL |
| Production-scale load/restore, off-host backups, alert routing | Runbook and synthetic checks supplied | Pending on target infrastructure |

The local full-suite result is recorded in IMPLEMENTATION_STATUS.md. Acceptance commands, limits and monitoring endpoints are documented in DEPLOYMENT.md. CI now provisions PostgreSQL 16 and Redis 7, runs tests serially, and performs the restore drill; CI itself was not executed from this workspace.

No application database was migrated or reset, no production deployment was performed, and no live provider message was sent. Only generated test organisations/databases were deleted. The local acceptance cluster is ignored under `.acceptance/` and is shut down after verification.

Delivery remains at least once: provider acceptance followed by a crash can still duplicate a send; cancellation cannot retract an in-flight message. The bounded load test does not certify throughput, exactly-once side effects or outage recovery for a production-sized tenant.
