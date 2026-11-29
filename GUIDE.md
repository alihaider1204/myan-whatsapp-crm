# ChatFlow AI — Complete Run & Feature Guide

Your own WhatsApp Business messaging SaaS (like WATI / AiSensy / Interakt).

---

## 1. What you built

| Layer | Path | Tech | Port |
|-------|------|------|------|
| Frontend | `chatflow-ai/` | Next.js 16 + React Query + Zustand | **3000** |
| API | `api/` | NestJS + Prisma + Socket.IO | **4000** |
| Worker | `worker/` | BullMQ (campaigns, imports, webhooks) | — |
| Database | Docker | PostgreSQL 16 | **5433** |
| Cache/Queue | Docker | Redis 7 | **6379** |

```
Browser (localhost:3000)
    │  REST + JWT
    │  Socket.IO
    ▼
NestJS API (localhost:4000)
    ├── PostgreSQL (5433)
    ├── Redis (6379)
    └── BullMQ jobs → Worker
```

---

## 2. Features (all 20 modules)

### Auth & workspace
- Register / login / logout
- Forgot & reset password (link logged in API console in dev)
- Email verification (token logged in API console)
- JWT access + refresh tokens
- Roles: **Owner / Admin / Manager / Agent**
- Organization (workspace) settings
- Team invite / role change / remove

### Dashboard
- Total / open conversations
- Today’s messages
- Campaign counts
- Daily message chart
- Top agents

### WhatsApp
- Connect WABA (phone number ID, token, business ID)
- **Mock provider** (default) — no Meta account needed
- Real **Meta Cloud API** when `WHATSAPP_PROVIDER=meta`
- Webhook verify + ingest

### Inbox (core product)
- Live conversations
- Send / receive text
- Internal notes (not sent to WhatsApp)
- Assign / resolve / archive / pin
- Labels, unread counts
- Real-time via Socket.IO

### Contacts
- CRUD, tags, search
- CSV import (large files → queue)
- CSV export

### Templates
- Create Marketing / Utility / Authentication drafts
- Submit to Meta (or mock approval)
- Sync status (APPROVED / REJECTED)

### Campaigns & Broadcast
- Create campaign, attach template + contacts
- Schedule / send now / pause / resume / cancel
- Rate-limited sending via BullMQ
- Stats: sent / delivered / read / failed

### Chatbot
- Save node-based flows (simple list editor + advanced JSON)
- Publish / unpublish
- Keyword / exact / welcome triggers; edges-based runtime; human handover

### Automation
- Workflow rules (triggers → delayed actions via Bull)
- Drip sequences (stop on reply)
- Business hours OOO auto-reply
- Auto-assignment (round robin / least open)
- Order/cart event API: `POST /api/v1/events/order`
- Segmented campaign audiences (tags / lead status)
- Outbound org webhooks + Shopify/HubSpot/Zapier ingest

### CRM
- Leads (New / Qualified / Won / Lost) — status changes can fire automations
- Deals pipeline — stage changes can fire automations
- Tasks / reminders (due cron notifications)

### Teams & agents
- Member list + roles
- Presence: online / offline / busy
- Assignment rules (Teams → Assignment tab)

### Analytics & reports
- Dashboard KPIs
- Message / campaign / conversation aggregations

### Notifications
- In-app notifications (inbound, assign, campaign done, handover, tasks)
- Real-time push over Socket.IO

### Billing
- Plans / subscription record
- Stripe Checkout (when `STRIPE_SECRET_KEY` set)
- Mock mode without Stripe

### Settings / Integrations / API / AI / Media
- Org logo, timezone, language, currency, business hours, webhook URL
- Shopify / HubSpot / Zapier / Slack / webhook connectors
- Generate / revoke API keys
- AI: suggest reply, summarize, translate, sentiment (OpenAI or mock; gated by `aiEnabled`)
- File upload (local folder or S3/R2)

---

## 3. Prerequisites

1. **Node.js** 20+ (`node -v`)
2. **Docker Desktop** running (whale icon in system tray)
3. Ports free: **3000**, **4000**, **5433**, **6379**

> Note: Local Windows Postgres often uses **5432**, so ChatFlow Docker Postgres uses **5433**.

---

## 4. First-time setup (once)

Open **3–4 terminals** in `D:\CRM`.

### Terminal A — Docker

```bash
cd D:\CRM
docker compose up -d
docker ps
```

You should see `chatflow_postgres` (5433) and `chatflow_redis` (6379) as **healthy**.

### Terminal B — API (first time)

```bash
cd D:\CRM\api
npm install
npx prisma migrate dev --name init
npx ts-node prisma/seed.ts
npm run start:dev
```

Wait for:

```
ChatFlow API running on http://localhost:4000
```

### Terminal C — Frontend

```bash
cd D:\CRM\chatflow-ai
npm install
npm run dev
```

Open: http://localhost:3000

### Terminal D — Worker (optional, for campaigns/imports)

```bash
cd D:\CRM\worker
npm install
npm run start:dev
```

---

## 5. Everyday start (after first setup)

```bash
# 1) Docker
cd D:\CRM && docker compose up -d

# 2) API
cd D:\CRM\api && npm run start:dev

# 3) Frontend
cd D:\CRM\chatflow-ai && npm run dev

# 4) Worker (optional)
cd D:\CRM\worker && npm run start:dev
```

Stop Docker later with: `docker compose down` (data kept in volumes).

---

## 6. Demo login

| Field | Value |
|-------|--------|
| Email | `admin@chatflow.ai` |
| Password | `Admin1234!` |

Or register a new account at http://localhost:3000/register

---

## 7. How to check everything works

### A. Health & docs

| Check | URL / command |
|-------|----------------|
| API health | http://localhost:4000/api/v1/health |
| Swagger UI | http://localhost:4000/api/docs |
| Frontend | http://localhost:3000 |
| Docker | `docker ps` → both containers Up |

Expected health response:

```json
{ "status": "ok", "service": "ChatFlow AI API" }
```

### B. Login (UI)

1. Go to http://localhost:3000/login  
2. Use demo credentials  
3. You should land on **Dashboard** (or Onboarding if new)

Protected routes (`/dashboard`, `/inbox`, …) redirect to `/login` if not authenticated.

### C. Login (API / Swagger)

1. Open http://localhost:4000/api/docs  
2. `POST /api/v1/auth/login` with:

```json
{
  "email": "admin@chatflow.ai",
  "password": "Admin1234!"
}
```

3. Copy `accessToken`  
4. Click **Authorize** → `Bearer <accessToken>`  
5. Try `GET /api/v1/auth/me` and `GET /api/v1/analytics/dashboard`

### D. Auth flow checklist

| Action | How to verify |
|--------|----------------|
| Register | `/register` → success message; user in DB |
| Login | Tokens set; redirected into app |
| Forgot password | `/forgot` → check **API terminal** for reset link log |
| Logout | Clears cookies; back to login |

### E. Simulate a WhatsApp inbound message (mock)

With a valid Bearer token:

```bash
curl -X POST http://localhost:4000/api/v1/webhooks/dev/simulate-inbound ^
  -H "Authorization: Bearer YOUR_ACCESS_TOKEN" ^
  -H "Content-Type: application/json" ^
  -d "{\"from\": \"+15551234567\", \"body\": \"Hello from mock WhatsApp\"}"
```

Then:

1. Open **Inbox** in the UI  
2. You should see a conversation from `+15551234567`  
3. Reply from Inbox → check API logs for `[MOCK] Send text...`

### F. Module-by-module UI checklist

| Page | URL | What to try |
|------|-----|-------------|
| Dashboard | `/dashboard` | KPIs load (zeros OK on fresh DB) |
| Inbox | `/inbox` | After simulate-inbound: see chat, send reply |
| Contacts | `/contacts` | Create contact / import CSV |
| Campaigns | `/campaigns` | Create campaign (needs contacts + template) |
| Templates | `/templates` | Create draft → submit → sync status |
| Chatbot | `/chatbot` | Save / publish a flow |
| CRM | `/crm` | Create lead / deal / task |
| Teams | `/teams` | See members (you as Owner) |
| Analytics | `/analytics` | Charts from real aggregations |
| Billing | `/billing` | Shows trial/subscription (Stripe optional) |
| Settings | `/settings` | Org name / timezone |
| Integrations | `/integrations` | List / add connector stub |
| Onboarding | `/onboarding` | Workspace name saves via API |

### G. Quick API smoke tests (PowerShell)

```powershell
# Health
Invoke-RestMethod http://localhost:4000/api/v1/health

# Login
$login = Invoke-RestMethod -Method POST http://localhost:4000/api/v1/auth/login `
  -ContentType "application/json" `
  -Body '{"email":"admin@chatflow.ai","password":"Admin1234!"}'
$token = $login.accessToken
$h = @{ Authorization = "Bearer $token" }

# Me
Invoke-RestMethod http://localhost:4000/api/v1/auth/me -Headers $h

# Org
Invoke-RestMethod http://localhost:4000/api/v1/orgs/me -Headers $h

# Dashboard analytics
Invoke-RestMethod http://localhost:4000/api/v1/analytics/dashboard -Headers $h

# Contacts
Invoke-RestMethod http://localhost:4000/api/v1/contacts -Headers $h

# Simulate inbound
Invoke-RestMethod -Method POST http://localhost:4000/api/v1/webhooks/dev/simulate-inbound `
  -Headers $h -ContentType "application/json" `
  -Body '{"from":"+15559876543","body":"Hi team"}'

# Conversations
Invoke-RestMethod http://localhost:4000/api/v1/conversations -Headers $h
```

---

## 8. Important URLs cheat sheet

| What | URL |
|------|-----|
| Landing | http://localhost:3000 |
| Login | http://localhost:3000/login |
| Register | http://localhost:3000/register |
| Dashboard | http://localhost:3000/dashboard |
| Inbox | http://localhost:3000/inbox |
| API health | http://localhost:4000/api/v1/health |
| Swagger | http://localhost:4000/api/docs |
| Prisma Studio (optional) | `cd api && npx prisma studio` → http://localhost:5555 |

---

## 9. Environment notes

### Already configured for local dev

- `api/.env` — DB on **5433**, Redis, JWT, `WHATSAPP_PROVIDER=mock`
- `chatflow-ai/.env.local` — API + WebSocket URLs

### Optional keys (later)

| Variable | Effect when set |
|----------|-----------------|
| `OPENAI_API_KEY` | Real AI suggest/summarize |
| `STRIPE_SECRET_KEY` + price IDs | Real checkout |
| `WHATSAPP_PROVIDER=meta` + Meta secrets | Real WhatsApp Cloud API |
| `SMTP_*` or Resend | Real emails instead of console logs |
| `STORAGE_PROVIDER=s3` + AWS keys | Cloud uploads |

Without these keys, features still run in **mock / log-only** mode.

---

## 10. Common problems

| Problem | Fix |
|---------|-----|
| `failed to connect to the docker API` | Start **Docker Desktop**, wait until running |
| `P1000 Authentication failed` on 5432 | Use port **5433** (already in `.env`) |
| Nest: `JwtService` missing in Gateway | Already fixed in `gateway.module.ts` — restart API |
| Frontend can’t call API | Confirm API is up; check CORS / `NEXT_PUBLIC_API_URL` |
| Port 3000 busy | Stop other Next apps or change port: `npm run dev -- -p 3001` |
| Seed already ran | OK to skip; or reset DB: `npx prisma migrate reset` (wipes data) |
| Campaigns don’t send | Start the **worker** (`worker/ npm run start:dev`) |

---

## 11. Recommended first demo path (15 minutes)

1. `docker compose up -d`  
2. Start API + frontend  
3. Login as `admin@chatflow.ai` / `Admin1234!`  
4. Open Swagger → login → copy token  
5. Simulate inbound message (section 7E)  
6. Open **Inbox** → reply  
7. Create a **Contact**  
8. Create a **Template** → Submit → Sync  
9. Create a **Campaign** with that template + contact → Send (start worker)  
10. Check **Dashboard** KPIs update  

---

## 12. Project map (where code lives)

```
D:\CRM\
├── docker-compose.yml
├── README.md
├── GUIDE.md                 ← this file
├── api/
│   ├── prisma/schema.prisma
│   ├── prisma/seed.ts
│   └── src/
│       ├── main.ts
│       ├── modules/         ← auth, contacts, campaigns, …
│       ├── gateway/         ← Socket.IO
│       └── workers/         ← BullMQ processors (in API)
├── worker/src/main.ts       ← standalone queue consumers
└── chatflow-ai/
    ├── src/app/             ← Next.js routes
    ├── src/views/           ← UI pages
    ├── src/hooks/           ← React Query hooks
    ├── src/lib/api.ts       ← Axios client
    └── src/store/           ← Auth + Socket Zustand stores
```

You now have a full local SaaS stack: start Docker → API → frontend → login → simulate WhatsApp → exercise each module.
