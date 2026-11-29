# Deployment and recovery

The production Compose stack runs migrations before the API and frontend start. It exposes only loopback HTTP ports; put a TLS reverse proxy in front and route WebSocket upgrades to the API. PostgreSQL and Redis are private to the Compose network. This is a single-host baseline, not a highly available cluster.

Copy `.env.production.example` to an uncommitted `production.env`, replace every placeholder, and configure your chosen providers. The required core settings are:

```dotenv
POSTGRES_PASSWORD=replace-with-a-random-password
DATABASE_URL=postgresql://chatflow:URL_ENCODED_PASSWORD@postgres:5432/chatflow
JWT_SECRET=replace-with-a-unique-random-secret-at-least-32-characters
JWT_REFRESH_SECRET=replace-with-a-different-random-secret-at-least-32-characters
ENCRYPTION_KEY=replace-with-a-random-32-character-key
FRONTEND_URL=https://app.example.com
APP_URL=https://api.example.com
PUBLIC_API_URL=https://api.example.com/api/v1
PUBLIC_WS_URL=https://api.example.com
BILLING_GRACE_DAYS=3
AI_DAILY_REQUEST_LIMIT=500
```

Add the SMTP, Meta, Stripe, AI and storage credentials for the providers you use. Keep the encryption key backed up separately: changing it invalidates encrypted channel tokens and webhook signing secrets. Configure the reverse proxy before enabling `TRUST_PROXY=true`. Public frontend URLs are build-time settings; rebuild the frontend when changing them.

```powershell
docker compose --env-file production.env -f compose.production.yml up -d --build
docker compose --env-file production.env -f compose.production.yml ps
```

For an existing non-container deployment, back up first, then run `npm.cmd run db:migrate:prod` in `api` before restarting the API. The new reporting tables deliberately do not reconstruct historical resolution times from unreliable `updatedAt` values. Existing past-due subscriptions without a recorded grace deadline are blocked until reconciled with Stripe. Old untracked automation jobs are discarded after this upgrade; review pending workflows before rollout.

## Backups and restore drills

Use an external scheduled backup service for PostgreSQL, local uploads (or object storage versioning), and the encryption key. Keep encrypted off-host copies and a retention policy. A Docker volume alone is not a backup.

For a manual database snapshot, use a unique name and copy a custom-format dump out of the container. This avoids PowerShell corrupting binary output through redirection:

```powershell
docker compose --env-file production.env -f compose.production.yml exec -T postgres pg_dump -U chatflow -d chatflow -Fc -f /tmp/chatflow-backup.dump
docker compose --env-file production.env -f compose.production.yml cp postgres:/tmp/chatflow-backup.dump ./chatflow-backup.dump
```

Check both exit codes. Copy the snapshot off-host. Verify it with `pg_restore --list`, then restore into a separate, disposable database with `pg_restore --exit-on-error --no-owner --no-privileges`. Run login, contact, message-history and reporting checks against that restored database. Do not point a restore command at the live database.

## Monitoring and provider acceptance

Monitor `/api/v1/health`, container restarts, disk space, PostgreSQL/Redis availability and queue failures. Check Automation → Execution history and Integrations → Webhook delivery history. Deliveries are at least once: consumers should deduplicate `X-ChatFlow-Delivery`. Automation retries can repeat a side effect if the provider accepted it before a process crashed; do not treat the queue as exactly once.

Before real customer traffic, verify Meta webhook signatures, inbound text/media, replies, receipts, expired-token reconnect, the 24-hour window, opt-out behavior and campaign pause/cancel using test accounts. Verify Stripe duplicate/out-of-order events, cancellation, payment failure, recovery and plan changes in test mode. Send verification/reset/invite emails through the actual SMTP provider. Test S3 upload/download/delete with a private test bucket.

CI runs schema validation, migration deployment and schema-drift checks against an isolated PostgreSQL service, API regression tests/build, and frontend lint/typecheck/build. CI and containers must be exercised on a Docker-enabled host before deployment.

## Phase 7 acceptance commands

Use a dedicated test database and Redis instance. Set `TEST_DATABASE_URL` and `TEST_REDIS_URL` explicitly; the acceptance scripts never load application credentials from `.env`. After deploying the repository migrations to that test database, run `npm run test:acceptance` from `api`. It refuses missing infrastructure settings, exercises real database/queue recovery, and runs a separate backup/restore drill. Ordinary `npm test` can skip unavailable infrastructure; it is not a substitute for the acceptance command. Tests run files serially because recovery intentionally scans pending work across workspaces.

`npm run test:restore` needs PostgreSQL client tools (`psql`, `pg_dump`, `pg_restore`) on PATH, or the directory in `PG_BIN`, and a test database role allowed to create/drop databases. It creates two randomly named databases, applies the older migrations, inserts legacy data, applies the publication migration, dumps/restores a separate copy, verifies records and immutable-version enforcement, and removes only its own databases. The connection's database name must contain `test` or `acceptance`. It does not restore into the configured application database. Keep regular off-host backup drills too; this small synthetic fixture does not measure production recovery time or verify encrypted uploads/secrets.

Monitoring endpoints:

- `GET /api/v1/health/live`: public process liveness, independent of database/Redis.
- `GET /api/v1/health`: public readiness. Database/Redis probes run together with two-second time limits; dependency failures return HTTP 503 with component status, without credentials or payloads. Timed-out client operations are not cancelled by the timer.
- `GET /api/v1/health/automation`: authenticated MANAGER-or-higher, scoped to the caller's workspace. Returns pending/failed run and reply counts, overdue runs/waits/replies, and unprocessed inbound webhook counts. `status: attention` requires investigation; the HTTP status stays 200. Overdue means more than two minutes beyond the due/deadline time. An unprocessed webhook is flagged after two minutes of age. No customer content is returned.

Poll readiness externally; alert on sustained 503, and poll workspace diagnostics with a manager JWT where operationally appropriate. Failed counts describe retained history and may remain nonzero after a successful replacement execution; do not restart workers repeatedly in response. Investigate queue state, API logs, source-event duplication and database execution history. If ingestion persistence/queueing fails, signed Meta endpoints now return 503 so the provider can retry, rather than acknowledging dropped work. A persisted event whose queue submission failed remains visible for investigation; it is not a general automatic webhook replay system. Delivery remains at least once.

`npm run test:provider` is an explicit sandbox send. It requires `SANDBOX_SEND=1`, `SANDBOX_WHATSAPP_TOKEN`, `SANDBOX_WHATSAPP_NUMBER_ID` and `SANDBOX_WHATSAPP_TO` for a designated test account/recipient. It sends one acceptance text and reports provider acceptance. It does not read existing application tokens, claim delivered/read status, or verify the full webhook round trip. Verify the inbound TEST reply, receipts, opt-out, expiry and takeover in the test workspace. Use a separate browser acceptance session for the visual builder and inbox. See PHASE7_ACCEPTANCE.md for the evidence obtained locally and remaining gates.
