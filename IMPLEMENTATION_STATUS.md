# Feature advancement status

Updated 2026-11-05. This tracks implementation separately from deployment and external-provider acceptance. The larger enhancement list is not fully complete.

Phase 7 now supplies acceptance/restore/provider commands, CI Redis checks, bounded readiness, process liveness, manager-only workspace automation diagnostics and corrected webhook ingestion failure responses. Local evidence: 163 tests passed, one Redis integration check skipped; API build passed. All nine migrations applied successfully to an isolated PostgreSQL 17.4 database with no schema drift. The six previous database checks, a populated-schema upgrade/backup/restore drill, and a bounded 50-way duplicate/100-distinct-event database load check passed. The application database was not migrated or reset. Redis startup hung, live provider credentials/recipient were unavailable, and browser acceptance remains pending. Phase 7 tooling is implemented, but production acceptance is not signed off. Details: PHASE7_ACCEPTANCE.md and DEPLOYMENT.md.

Subsequent non-AI automation work is tracked in [AUTOMATION_PLAN.md](AUTOMATION_PLAN.md). Phase 1 adds typed rule conditions, content variables, a read-only test panel, cooldowns and event deduplication. Current checks: 48 passed tests and one skipped database integration test; database rollout remains pending. The validation counts below refer to the earlier upgrade batch.

Phase 2 now adds validated Question steps, answer/contact-field capture, explicit retry/failure/timeout paths, persistent guided sessions, reply recovery and a shared simulator. The latest checkpoint is 65 passed tests and two skipped PostgreSQL integration tests; see AUTOMATION_PLAN.md for rollout and limitations.

Phase 3 adds rule waits for replies, confirmed payments, deal stages and business hours, forward success/timeout paths, explicit End steps, persistent event correlation, atomic wait resumption and post-wait condition checks. Reply/deal events persist with their source transaction; STOP subscription changes precede reply resumption. Current tests: 84 passed, three PostgreSQL integration checks skipped locally. See AUTOMATION_PLAN.md for migration, usage, validation and remaining acceptance work.

Phase 4 adds persistent conversation ownership/modes, configurable flow/rule priority, inbox takeover/stop/resume and flow/answer visibility. Human text/media/template sends take control before dispatch. Sequence sends defer behind higher-priority flows; stale jobs and cleanup cannot affect newer generations. Current checkpoint: 108 passed tests, four PostgreSQL integration checks skipped locally; API/frontend production builds, Prisma validation/client generation and frontend lint/type checks passed. See AUTOMATION_PLAN.md for the orchestration migration, behavior and acceptance limits. Migrations remain unapplied locally while the database engine is unavailable.

Phase 5 adds separate drafts and immutable publications for flows and rules, version history/view/rollback, revision conflicts, version-pinned questions/replies/runs/waits and draft/historical simulation traces. New rules start as drafts; publication is explicit. Graph publication checks reachability, automatic loops, step limits and definite answer assignment; rule publication validates action settings and workspace references. Current checkpoint: 132 passed tests and five PostgreSQL checks skipped locally. Prisma validation/client generation, API/frontend production builds and frontend lint/type checks passed. The publication migration remains unapplied locally. Phase 5 supersedes the earlier edit-cancels-running-work behavior; explicit pause/deletion/agent controls still stop pending work.

## Implemented in this change

Phase 6 adds the visual branching canvas, keyboard/list editing, persistent positions, undo/redo, flow search/pagination, immutable reusable subflows, readable child traces/inbox details, and four business templates. Subflows compile into the caller's publication, preserve running versions, isolate answer names and enforce graph/nesting/step limits. There is no new migration or package dependency. Current automated checkpoint: 151 passed tests and six PostgreSQL checks skipped locally. API and frontend production builds, frontend lint and the production TypeScript check passed. Browser acceptance remains pending: the in-app browser could not reach the local preview and Windows Computer Use stopped because it could not verify Chrome's URL. Temporary preview files/server were removed. Earlier migrations are still unapplied locally. See AUTOMATION_PLAN.md for exact semantics, limits and rollout; Phase 7 remains next.

- Durable automation runs with action snapshots, sequential scheduling, bounded queue retries, restart recovery, stale/paused/deleted rule cancellation, history API/UI, and failed-run retry/cancel controls.
- Consistent first-step delays for automated sequence enrollment. Sequence outcomes distinguish sent, skipped outside the reply window and failed attempts. Enrollment history shows outcomes and supports stopping active contacts. Reply/unenroll races no longer overwrite stopped enrollments during advancement.
- Billing redirect origin validation, transactional event deduplication, customer-level locking, authoritative subscription/invoice refresh, finite past-due grace periods, unpaid blocking, and immediate access checks without a stale subscription cache. Background sends and AI also enforce subscription access.
- Resolution event storage. Analytics counts resolution events instead of conversation edits, and selected date ranges apply to campaign/conversation charts. Local calendar boundaries account for DST and fractional offsets.
- Separate Reports page, accessible in the sidebar, with custom UTC date ranges, empty-day filling and CSV export.
- Persistent outbound webhook deliveries with six attempts, exponential backoff, encrypted signing secrets, stable delivery IDs, delivery history and manual retry. Public/private endpoint validation still runs before every HTTP request.
- Chatbot publication validates missing connections and a single start step. Editing content returns the flow to draft.
- Atomic daily per-workspace AI request limits, provider token usage counters and usage display in Settings. Failed attempts consume request quota to bound retry abuse.
- API/frontend container definitions, a production Compose stack with migration ordering and private database/cache ports, CI checks, deployment instructions and backup/restore drill procedures.

## Validation and rollout

- 33 regression tests passed. Tests use fakes for provider calls and persistence; they do not establish live database concurrency or provider acceptance.
- Prisma schema validation and client generation passed. API production build passed.
- Frontend typecheck, lint and production build passed, including Reports and enrollment/execution history routes.
- Production Compose configuration validation passed. Container images and the CI workflow have not been run here.
- Docker's Linux engine is unavailable and the configured PostgreSQL database at localhost:5433 could not be inspected. The new migration has **not** been applied. Containers, migrations, live page rendering and database concurrency need verification on a running stack.
- Run the migration in `api/prisma/migrations/20261102000000_workflow_reliability` before starting this API version. Follow DEPLOYMENT.md and back up first.
- Resolution history starts after this upgrade. Old untracked automation jobs are intentionally discarded. Review pending workflows before upgrading.
- Queued side effects remain at least once; a provider acceptance followed by a crash can cause a duplicate on retry. Already running actions may finish after cancellation.

## Still remaining from the broader enhancement list

| Area | Remaining work |
| --- | --- |
| Messaging channels | Real Meta account acceptance, proactive token expiry/reconnect diagnostics, scale and recovery testing |
| Templates | Media-header creation/sending UI, authentication-specific templates and provider acceptance |
| Chatbot | Browser/keyboard/screen-reader acceptance and broader live graph, provider and load/failure coverage; canvas, subflows and business templates are implemented in Phase 6 |
| Integrations | Full Shopify/HubSpot account synchronization, field mapping UI, reconciliation and inbound event deduplication |
| Analytics | Saved reports, additional SLA/agent metrics, richer export formats and report scheduling |
| AI | Knowledge-grounded answers, quality evaluations and per-model monetary budgets; counters currently expose requests/tokens rather than guessed currency costs |
| Production operations | Run container/CI checks, configure TLS and monitoring, schedule encrypted off-host backups, verify a restore drill and disaster recovery |
| Tests | Live PostgreSQL/Redis integration tests, role/tenant boundary coverage and browser-based end-to-end tests |

The earlier GUIDE.md predates current behavior: campaigns/webhooks/automations are processed by the API, the optional standalone worker handles contact imports, AI is disabled without credentials, and billing without Stripe is trial-only rather than a simulated checkout.
