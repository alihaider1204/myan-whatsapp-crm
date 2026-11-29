# Code audit — 2026-11-02

Status: in progress. This is a record of the first review batch, not a certification that every file or bug has been reviewed.

Subsequent feature work and current validation are tracked in [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md). The first-batch coverage and checks below are historical.

## Fixes in this batch

| Area | Verified defect | Change |
| --- | --- | --- |
| Shared pagination | Invalid, fractional, and enormous query values reach Prisma; string page numbers leak into response metadata | Normalise numbers consistently and bound database offsets |
| Scheduled jobs | Session advisory locks acquired/released through a pool can use different connections and leak or reenter locks | Acquire transaction advisory locks on a pinned connection |
| Contact imports | Final partial batch reports progress above 100% | Clamp completed row count |
| Contact imports | Conflicting WhatsApp identity permits creation of a disconnected duplicate contact | Reject and roll back the row transaction |
| Standalone worker | Queue consumer drops email/city/country/tags, ignores updates and identities, and omits completion notifications | Preserve import fields, honour update policy, link identities transactionally, return totals and persist notifications |
| Standalone worker | Ctrl+C bypasses graceful shutdown | Handle SIGINT and SIGTERM with a shutdown guard |
| API keys | Invalid expiry text silently creates a key without an expiry | Reject invalid dates |
| Bulk contact tagging | Non-array or non-string IDs reach invalid Prisma queries | Reject malformed ID lists |
| CRM tasks | Query defaults to 100 items but metadata defaults to 20 | Use the same pagination values |
| CRM deals / assignment | Fractional limits or priorities reach integer database fields | Normalise integer values |
| Labels | Rename bypasses case-insensitive duplicate checks used on creation | Check duplicate names before updating |
| Campaign processing | Pause/cancel is checked only between batches of 100 sends | Recheck before each recipient; an already in-flight send can still complete |
| Chatbot menus | Null options and non-string labels are accepted and later crash menu processing | Validate option shape before saving/publishing |
| Socket authentication | Missing JWT identity claims become undefined Prisma filters | Require user/workspace claims before querying |

## Coverage

Reviewed in full in this batch:

- API bootstrap, application module, JWT strategy, JWT/role/subscription guards, socket gateway.
- Shared pagination, phone, pick, business-hours and advisory-lock helpers.
- Auth service and DTOs; users service.
- Contacts service/controller/module and import processor; standalone worker and its package/config.
- Conversations service/controller; notifications service.
- Campaigns service, campaign scheduler and campaign processor.
- CRM service, task reminders; assignment service; labels service.
- API keys service; media service; billing controller.
- Integrations service; sequences service; chatbot service; automation CRUD service; events service.
- Frontend API client, authentication store and authentication hooks.
- Root README/package and API/frontend package/configuration files.

Other files remain pending, including the large messages and webhook services, channel providers, billing service, automation engine/actions, analytics, organisation management, schema/migrations, frontend views/components/hooks, and the alternate Vite app. Targeted searches of some pending files do not count as full reviews.

## Validation

- Final batch result: all 14 regression tests passed; API/frontend/worker type checks and frontend ESLint passed with the dependency-resolution setup below.
- Regression suite: `cd api` then `node --test scripts/regression.test.cjs`.
- API and frontend TypeScript: `npx.cmd tsc --noEmit --incremental false` in each project.
- Frontend ESLint: `npm.cmd run lint`.
- Worker TypeScript checked with installed API dependencies: `node ../api/node_modules/typescript/bin/tsc --noEmit --baseUrl ../api/node_modules --typeRoots ../api/node_modules/@types` from `worker` (worker dependencies are not installed).
- Regression tests use fakes; they do not establish live PostgreSQL/Redis/Meta/Stripe behavior. A real database concurrency test remains necessary for advisory locks and import rollback. The standalone worker persists notifications, but does not push them to connected Socket.IO clients.
- No root Git repository was present, so Git diff/status was unavailable. No database reset, migrations, campaign sends, or external-provider calls were performed.
