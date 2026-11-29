---
name: Button Audit Report
overview: Buttons failing after seeder login are not caused by the seeder. Login as OWNER works; most feature pages are UI prototypes with mock data and unwired buttons, while backend APIs and React hooks already exist but are unused.
todos:
  - id: wire-contacts
    content: Wire Contacts.tsx to useContacts hooks (list/create/edit/delete/import)
    status: pending
  - id: wire-inbox
    content: Wire Inbox.tsx to useConversations / useSendMessage / assign
    status: pending
  - id: wire-campaigns-templates
    content: Wire Campaigns + Templates create/submit/send to existing hooks
    status: pending
  - id: wire-crm-teams-settings
    content: Replace CRM/Teams/Settings mocks with useCrm / useMembers / org APIs
    status: pending
  - id: placeholders-billing-integrations
    content: Wire Billing/Integrations/Chatbot or hide placeholder nav items
    status: pending
isProject: false
---

# Button / Feature Audit — Seeder Is Not the Cause

## Verdict

**The seeder is not related to broken buttons.**

Seed ([`api/prisma/seed.ts`](api/prisma/seed.ts)) creates `admin@chatflow.ai` / `Admin1234!` as org **OWNER** with a valid membership. That role passes every RBAC check. The frontend also **does not hide or disable buttons by role**.

**Real cause:** Most views under [`chatflow-ai/src/views/`](chatflow-ai/src/views/) are **UI mockups**. They use hardcoded arrays (`const contacts = [...]`, `const campaigns = [...]`, etc.) and either:
- have **no `onClick`** at all, or
- only flip local React state (open modal / change tab) **without calling the API**

Meanwhile, working hooks already exist in [`chatflow-ai/src/hooks/`](chatflow-ai/src/hooks/) (`useContacts`, `useConversations`, `useCampaigns`, etc.) and NestJS endpoints exist under `/api/v1` — they are simply **not wired into the views**.

```mermaid
flowchart LR
  Login[Seeder login OWNER] --> Shell[Sidebar Navbar Dashboard]
  Shell --> Views[Feature views]
  Views -->|mostly| Mock[Hardcoded mock data]
  Views -.->|hooks unused| Hooks[src/hooks]
  Hooks -.->|ready| API[NestJS /api/v1]
```

**Status legend used below**
- **Works** — real API call, navigation, or logout
- **UI only** — toggles local state / opens UI; no persistence or API
- **Dead** — no `onClick` / no effect / closes UI without saving
- **Placeholder page** — entire route is stub

---

## What actually works

| Area | What works |
|------|------------|
| Auth | Login, register, forgot-password API submit |
| Shell | Sidebar nav, logout, dark mode, language, notifications mark-read |
| Dashboard | KPI load via `useDashboardAnalytics`, range tabs, all “View all / Inbox / Campaigns / Teams / quick action” navigation |
| Onboarding | Step 1 org name update via `useUpdateOrg`; Go to Dashboard |
| Landing | Login / Register CTAs |

---

## Placeholder pages (no buttons to implement)

| Route | File | Status |
|-------|------|--------|
| `/automation` | [`app/(app)/automation/page.tsx`](chatflow-ai/src/app/(app)/automation/page.tsx) | PlaceholderPage |
| `/broadcast` | [`app/(app)/broadcast/page.tsx`](chatflow-ai/src/app/(app)/broadcast/page.tsx) | PlaceholderPage |
| `/reports` | [`app/(app)/reports/page.tsx`](chatflow-ai/src/app/(app)/reports/page.tsx) | PlaceholderPage |
| `/help` | [`app/(app)/help/page.tsx`](chatflow-ai/src/app/(app)/help/page.tsx) | PlaceholderPage |

---

## Module-by-module button inventory

### 1. Auth — [`views/Auth.tsx`](chatflow-ai/src/views/Auth.tsx)

| Control | Status |
|---------|--------|
| Sign in / Create account / Send reset link | Works (API) |
| Forgot password / Sign up / Sign in / show password | UI only |
| Sign in with Google | Dead |
| Verify email / 2FA continue | Dead / UI only (no verify API wired in that flow) |

### 2. Dashboard — [`views/Dashboard.tsx`](chatflow-ai/src/views/Dashboard.tsx)

| Control | Status |
|---------|--------|
| Range tabs, KPI cards, View all, Inbox, Campaigns, Teams, quick actions | Works (nav + analytics API) |

### 3. Contacts — [`views/Contacts.tsx`](chatflow-ai/src/views/Contacts.tsx) — **mock data; `useContacts` unused**

| Control | Status |
|---------|--------|
| Table/Grid toggle, search, checkboxes | UI only |
| Export, Import CSV, Add Contact, Filter | Dead |
| Delete, Add to campaign | Dead |
| Call, Edit, More, pagination | Dead |

Backend ready: full CRUD + import/export in contacts module. Hooks ready: `useContacts`, `useCreateContact`, `useDeleteContact`, `useImportContacts`.

### 4. Inbox — [`views/Inbox.tsx`](chatflow-ai/src/views/Inbox.tsx) — **mock; conversation hooks unused**

| Control | Status |
|---------|--------|
| Filter tabs, select conversation, info panel, AI suggest→input, close AI | UI only |
| Send | UI only (local fake reply timeout — **no API**) |
| Filter+, New+, Phone, Video, Assign, Label, Star | Dead |
| Smile, Attach, Image, Mic, +Add label | Dead |

Backend ready: conversations + messages + assign/resolve. Hooks ready: `useConversations`, `useSendMessage`, `useAssignConversation`, etc.

### 5. Campaigns — [`views/Campaigns.tsx`](chatflow-ai/src/views/Campaigns.tsx) — **mock**

| Control | Status |
|---------|--------|
| Create Campaign, wizard Back/Continue, status filters | UI only |
| Launch | UI only (closes wizard — **no create/send API**) |
| Play (draft) | UI only (reopens wizard) |
| Audience segment buttons, Pause, Eye, More | Dead |

Hooks ready: `useCampaigns`, `useCreateCampaign`, `useSendCampaign`, `usePauseCampaign`.

### 6. Templates — [`views/Templates.tsx`](chatflow-ai/src/views/Templates.tsx) — **mock**

| Control | Status |
|---------|--------|
| Create / Back / category filters / Eye preview | UI only |
| Submit for Approval | UI only (`setCreating(false)` only) |
| Header type, +CTA, Copy, Edit, More | Dead |

Hooks ready: `useTemplates`, `useCreateTemplate`, `useSubmitTemplate`.

### 7. CRM — [`views/CRM.tsx`](chatflow-ai/src/views/CRM.tsx) — **mock**

| Control | Status |
|---------|--------|
| Pipeline / List toggle | UI only |
| Add Deal | Dead (sets `addingDeal=true` but **no modal rendered**) |
| Stage +, More | Dead |

Hooks ready: `useDeals`, `useCreateDeal`, `useLeads`, `useTasks` — unused by view. Backend deals/tasks also lack delete + get-by-id.

### 8. Teams — [`views/Teams.tsx`](chatflow-ai/src/views/Teams.tsx) — **mock**

| Control | Status |
|---------|--------|
| Invite / Cancel / Members-Roles tabs | UI only |
| Send Invitation | Dead (closes modal only) |
| More, Edit role | Dead |

Hooks ready: `useMembers`, `useInviteMember`, `useRemoveMember`. Mock roles (`Admin`/`Supervisor`/`Read-only`) do not match Prisma (`OWNER`/`ADMIN`/`MANAGER`/`AGENT`).

### 9. Settings — [`views/Settings.tsx`](chatflow-ai/src/views/Settings.tsx) — **mock**

| Control | Status |
|---------|--------|
| Section nav, business-hours day toggles | UI only |
| Save Changes, Save Hours, Save Profile | Dead |
| Upload avatar, Generate Key, Revoke | Dead |
| Workspace / Branding / Notifications / Security panels | Empty UI shells |

### 10. Billing — [`views/Billing.tsx`](chatflow-ai/src/views/Billing.tsx) — **mock**

| Control | Status |
|---------|--------|
| Upgrade Plan, Upgrade/Downgrade, Change Card, Download PDF | Dead |

Hooks ready: `useSubscription`, `useCreateCheckout` — unused. Stripe may still be mock without keys.

### 11. Integrations — [`views/Integrations.tsx`](chatflow-ai/src/views/Integrations.tsx) — **mock**

| Control | Status |
|---------|--------|
| Category filters | UI only |
| Connect | UI only (fake 1.5s timeout → local Set) |
| Configure, Disconnect, API Documentation | Dead |

Backend integrations API exists; view does not call it.

### 12. Analytics — [`views/Analytics.tsx`](chatflow-ai/src/views/Analytics.tsx) — **static charts**

| Control | Status |
|---------|--------|
| Period 7d/30d/90d/1y | UI only (does not refetch) |
| Export | Dead |

Dashboard uses real analytics; this page does not.

### 13. Chatbot Builder — [`views/ChatbotBuilder.tsx`](chatflow-ai/src/views/ChatbotBuilder.tsx) — **mock**

| Control | Status |
|---------|--------|
| Open Builder, Back, select node, close panel | UI only |
| Create Bot, Test Bot, Publish, FAB +, Delete Node, Add/remove reply | Dead |

Hooks ready: `useChatbotFlows`, `useCreateFlow`, `usePublishFlow`.

### 14. Onboarding — [`views/Onboarding.tsx`](chatflow-ai/src/views/Onboarding.tsx)

| Control | Status |
|---------|--------|
| Continue step 1 (org update) | Works (partial) |
| Continue steps 2–5 / Complete | UI only |
| Connect with Meta, Copy webhook/token | Dead |
| Go to Dashboard | Works |

### 15. Navbar / Sidebar

| Control | Status |
|---------|--------|
| Nav links, logout, notifications mark read / mark all | Works |
| Search, quick actions, profile menu, collapse, dark mode | Works / UI only |

---

## Summary counts (approx.)

| Tier | Modules |
|------|---------|
| Mostly working | Auth login, Dashboard, Navbar/Sidebar |
| Partial | Onboarding |
| Almost all dead / UI-only | Contacts, Inbox, Campaigns, Templates, CRM, Teams, Settings, Billing, Integrations, Analytics, Chatbot |
| Entire page stub | Automation, Broadcast, Reports, Help |

**Empty inbox / empty contacts after seed is expected:** seeder only creates user, org, labels, mock WABA — **no contacts, conversations, campaigns, deals, or templates**.

---

## If you want a follow-up implementation

Wire each view to its existing hook (highest impact first):

1. **Contacts** — list/create/edit/delete/import via `useContacts*`
2. **Inbox** — list + send via `useConversations` / `useSendMessage`
3. **Campaigns / Templates** — create + submit/send
4. **CRM / Teams / Settings** — replace mocks with `useCrm*` / `useMembers*` / org APIs
5. Placeholder pages last (or remove from sidebar until built)

No seeder change is required for buttons to work; optional seed of demo contacts/conversations would only fill empty lists after wiring.
