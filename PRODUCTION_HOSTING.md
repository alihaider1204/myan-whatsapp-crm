# MYAN Group CRM — Always-On Production Hosting Guide

This guide covers running the MYAN Group CRM backend (`api/`) 24/7 so **WhatsApp QR-Scan sessions**, **Google Sheet Lead Sync**, **Company IMAP Mailbox Polling**, **15-minute SLA Auto-Transfer**, and **HR Attendance** stay online continuously without sleeping or losing QR credentials on redeploy.

---

## Why Always-On Matters for Option 2 (WhatsApp QR Bridge)
- Free cloud tiers (like Render Free) spin down after 15 minutes of inactivity and use an ephemeral filesystem.
- When a container sleeps or redeploys without a persistent disk, Baileys WhatsApp Web sockets disconnect and QR credentials in `WA_QR_AUTH_DIR` are wiped.
- With an **Always-On container + persistent volume at `/app/data/wa-qr-auth`**, the API automatically restores every connected company's WhatsApp session on boot (`QrSessionService.onModuleInit`) and gracefully closes sockets on `SIGTERM`.

---

## Option A — Render Starter + Persistent Disk (Recommended Simplest, ~$8/mo)
1. Open the Render Dashboard → **myan-crm-api** service.
2. Upgrade **Instance Type** from `Free` to **Starter ($7/mo)** (never sleeps, 512 MB RAM).
3. Go to **Disks → Add Disk**:
   - Name: `myan-crm-data`
   - Mount Path: `/app/data`
   - Size: `1 GB` (~$0.25/mo)
4. Verify Environment Variables:
   - `WHATSAPP_PROVIDER=qr` (switches from `mock` to live QR-Scan WhatsApp delivery; Meta Cloud API fallback still works per company)
   - `WA_QR_AUTH_DIR=/app/data/wa-qr-auth`
   - `DISABLE_QR_AUTOCONNECT=false`
   - `RUN_MIGRATIONS_ON_BOOT=true`
5. Trigger a deploy. Once live, each company Admin/CEO scans their WhatsApp QR code **once** in **Integrations → WhatsApp → QR Scan**.

---

## Option B — Dedicated VPS (Hetzner / DigitalOcean, ~$5–$10/mo)
1. Provision an Ubuntu 24.04 VPS with Docker & Docker Compose.
2. Clone the repo and create `api/.env` with your Neon `DATABASE_URL`, Upstash `REDIS_URL`, `JWT_SECRET`, `JWT_REFRESH_SECRET`, `ENCRYPTION_KEY`, `FRONTEND_URL`, and `WHATSAPP_PROVIDER=qr`.
3. Start the always-on stack:
   ```bash
   docker compose -f docker-compose.prod.yml up -d --build
   ```
4. Point a custom domain (e.g. `api.myangroup.com`) via Caddy or Nginx with automatic Let's Encrypt SSL to `127.0.0.1:4000`, and set `NEXT_PUBLIC_API_URL=https://api.myangroup.com/api/v1` in Vercel.

---

## Health Checks & 24/7 Uptime Monitoring
Configure UptimeRobot / BetterStack (free tier) to monitor every 5 minutes:
- **Liveness:** `GET /api/v1/health/live` → `200 { "status": "ok" }`
- **Readiness (Neon Postgres + Upstash Redis):** `GET /api/v1/health` → `200 { "status": "ok", "checks": { "database": "ok", "redis": "ok" } }`
