# ChatFlow AI — WhatsApp Business SaaS Platform

A full-stack WhatsApp Business SaaS platform similar to WATI / AiSensy / Interakt.

## Structure

```
d:\CRM\
├── chatflow-ai/      # Next.js 16 frontend (App Router)
├── api/              # NestJS 10 backend (REST + Socket.IO)
├── worker/           # BullMQ queue workers (standalone)
└── docker-compose.yml
```

## Quick Start

### 1. Start infrastructure

```bash
docker compose up -d
```

### 2. Start the API

```bash
cd api
cp .env.example .env   # already pre-filled for dev
npm install
npx prisma migrate dev --name init
npx ts-node prisma/seed.ts
npm run start:dev
```

API runs at: http://localhost:4000  
Swagger docs: http://localhost:4000/api/docs

### 3. Start the frontend

```bash
cd chatflow-ai
npm run dev
```

Frontend runs at: http://localhost:3000

### 4. (Optional) Start the worker

```bash
cd worker
npm install
npm run start:dev
```

## Demo credentials

```
Email:    admin@chatflow.ai
Password: Admin1234!
```

## Environment

| Variable | Default | Purpose |
|----------|---------|---------|
| `DATABASE_URL` | postgres://chatflow:chatflow_secret@localhost:5433/chatflow | PostgreSQL (Docker on 5433) |
| `REDIS_HOST` | localhost | Redis host |
| `JWT_SECRET` | chatflow_jwt_secret_dev_only | JWT signing key |
| `WHATSAPP_PROVIDER` | `mock` | `mock` or `meta` |
| `OPENAI_API_KEY` | (empty) | OpenAI for AI features |
| `STRIPE_SECRET_KEY` | (empty) | Stripe for billing |

## Implemented Modules

| Phase | Module | Status |
|-------|--------|--------|
| 0 | Foundation (NestJS, Prisma, Redis, Socket.IO) | ✅ |
| 1 | Auth (JWT, RBAC, email verify), Orgs, Teams | ✅ |
| 2 | WhatsApp adapter (Mock + Meta Cloud API) | ✅ |
| 2b | Instagram + Messenger (OAuth, inbox, media, 24h window) | ✅ |
| 3 | Inbox (conversations, messages, real-time) | ✅ |
| 4 | Contacts (CRUD, CSV import/export) | ✅ |
| 5 | Templates (create, submit to Meta, sync status) | ✅ |
| 6 | Campaigns (wizard, rate-limited BullMQ send) | ✅ |
| 7 | Chatbot builder (save/publish flows, runtime eval) | ✅ |
| 8 | CRM (leads, deals, tasks, agent presence) | ✅ |
| 9 | Analytics (dashboard KPIs, charts) | ✅ |
| 10 | Billing (Stripe), Integrations, AI (OpenAI), API Keys | ✅ |

## API Reference

Swagger UI: http://localhost:4000/api/docs

Key endpoints:

- `POST /api/v1/auth/register` — Register user + org
- `POST /api/v1/auth/login` — Get access + refresh tokens
- `GET  /api/v1/conversations` — List inbox conversations
- `POST /api/v1/conversations/:id/messages/text` — Send message
- `GET  /api/v1/analytics/dashboard` — Dashboard KPIs
- `POST /api/v1/webhooks/dev/simulate-inbound` — Simulate WhatsApp message (dev)

## WhatsApp Integration

Set `WHATSAPP_PROVIDER=mock` (default) to use the mock provider — outbound messages are logged, inbound can be simulated via:

```bash
curl -X POST http://localhost:4000/api/v1/webhooks/dev/simulate-inbound \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"from": "+15551234567", "body": "Hello!"}'
```

To use real Meta Cloud API:
1. Set `WHATSAPP_PROVIDER=meta`
2. Fill `META_APP_ID`, `META_APP_SECRET` in `.env`
3. Connect your WABA account via `POST /api/v1/whatsapp/accounts`
4. Point Meta webhook to `https://yourdomain.com/api/v1/webhooks/whatsapp`

## Instagram + Messenger

ChatFlow supports Instagram DMs and Facebook Messenger in the same Inbox (MVP+: text, media, delivery/read).

### Meta App setup

1. In [Meta Developers](https://developers.facebook.com/), create an app with **Messenger** and **Instagram** products.
2. Add Valid OAuth Redirect URI: `https://yourdomain.com/api/v1/meta/oauth/callback` (or the local value of `META_OAUTH_REDIRECT_URI`).
3. Subscribe webhooks for **Page** and **Instagram** to `https://yourdomain.com/api/v1/webhooks/meta` using `META_VERIFY_TOKEN`.
   - Subscribe to: `messages`, `messaging_postbacks`, `message_deliveries`, `message_reads` (and IG equivalents).
4. Instagram account must be **Business/Creator** and linked to a Facebook Page.
5. Set env vars: `META_APP_ID`, `META_APP_SECRET`, `META_MESSAGING_PROVIDER=meta` (or `mock` for local), `META_OAUTH_REDIRECT_URI`.

### Connect in the product

1. Open **Integrations** → **Connect with Meta** (Instagram / Messenger cards).
2. Authorize Pages; linked Instagram Business accounts are stored automatically.
3. Inbound messages appear in Inbox with channel badges; filter by WhatsApp / Instagram / Messenger.
4. Agents can reply with text or media **within the 24-hour customer care window**.

### Simulate inbound (dev)

```bash
# Instagram
curl -X POST http://localhost:4000/api/v1/webhooks/dev/simulate-inbound \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"from": "ig_user_psid", "body": "Hi from IG", "channel": "instagram"}'

# Messenger
curl -X POST http://localhost:4000/api/v1/webhooks/dev/simulate-inbound \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"from": "messenger_psid", "body": "Hi from Messenger", "channel": "messenger"}'
```

API endpoints:

- `GET /api/v1/meta/oauth/start` — start Meta OAuth (JWT)
- `GET /api/v1/meta/oauth/callback` — OAuth redirect
- `GET /api/v1/meta/pages` — list connected Pages
- `DELETE /api/v1/meta/pages/:id` — disconnect Page
- `GET/POST /api/v1/webhooks/meta` — Meta Page/Instagram webhooks
- `POST /api/v1/conversations/:id/messages/media` — send media by URL
