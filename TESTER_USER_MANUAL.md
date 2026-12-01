# MYAN Group CRM — User Manual & Tester Guide

Welcome to the **MYAN Group WhatsApp CRM & HR Platform**. This manual gives testers step-by-step instructions to test every feature across **all 5 companies** and **all 3 user roles** (CEO, Branch Manager, and Salesman).

---

## 1. Live Demo Access

- **Web App URL:** https://myan-whatsapp-crm.vercel.app
- **Works on:** Desktop browser (Chrome / Edge / Safari) and Mobile browser (iOS / Android)
- **Password for ALL demo accounts:** `MyanGroup1234!`

> **Note (First Login Delay):** The demo backend runs on Render's free tier for testing. If nobody has used the app for 15 minutes, the very first login may take **30–50 seconds** to wake up. After that, everything is fast.

### Demo Accounts (5 Companies, 16 Users)

| Role | Company | Email |
|---|---|---|
| **CEO (Owner — All 5 Companies)** | All 5 Companies | `ceo@myangroup.com` |
| **Branch Manager** | MYQ Equipment Machinery Trading LLC | `manager.myq@myangroup.com` |
| **Salesman 1** | MYQ Equipment Machinery Trading LLC | `sales1.myq@myangroup.com` |
| **Salesman 2** | MYQ Equipment Machinery Trading LLC | `sales2.myq@myangroup.com` |
| **Branch Manager** | MYAN General Trading LLC | `manager.myan@myangroup.com` |
| **Salesman 1** | MYAN General Trading LLC | `sales1.myan@myangroup.com` |
| **Salesman 2** | MYAN General Trading LLC | `sales2.myan@myangroup.com` |
| **Branch Manager** | REMACH Services & Maintenance LLC | `manager.remach@myangroup.com` |
| **Salesman 1** | REMACH Services & Maintenance LLC | `sales1.remach@myangroup.com` |
| **Salesman 2** | REMACH Services & Maintenance LLC | `sales2.remach@myangroup.com` |
| **Branch Manager** | SA Trading | `manager.sa@myangroup.com` |
| **Salesman 1** | SA Trading | `sales1.sa@myangroup.com` |
| **Salesman 2** | SA Trading | `sales2.sa@myangroup.com` |
| **Branch Manager** | Asmach Traders | `manager.asmach@myangroup.com` |
| **Salesman 1** | Asmach Traders | `sales1.asmach@myangroup.com` |
| **Salesman 2** | Asmach Traders | `sales2.asmach@myangroup.com` |

---

## 2. Role Permissions at a Glance

| Feature | CEO (`OWNER`) | Branch Manager (`MANAGER`) | Salesman (`AGENT`) |
|---|:---:|:---:|:---:|
| Switch between all 5 companies | Yes | Own company only | Own company only |
| CEO Monitor (`/ceo`) | Yes | No | No |
| View all company chats | Yes | Yes (own company) | **Only own assigned chats** |
| View equipment purchase cost & profit margin | Yes | **Hidden** | **Hidden** |
| Approve high discounts on quotations | Yes | No | No |
| Connect WhatsApp QR, Lead Sheets & Mailbox | Yes | No | No |
| HR: GPS Check-In / Out & Apply for Leave | Yes | Yes | Yes |
| HR: Approve/Reject Team Leaves & View Team Register | Yes (all 5 companies) | Yes (own company) | **Hidden** |
| HR: Edit Employee Salaries & View Full Payroll | Yes (all 5 companies) | **Own salary slip only** | **Own salary slip only** |

---

## 3. Step-by-Step Testing Scenarios

### Test 1 — Login & 5-Company Isolation
1. Open https://myan-whatsapp-crm.vercel.app/login and sign in as **`ceo@myangroup.com`**.
2. Click the **Company Switcher** in the top-left sidebar and switch between `MYQ`, `MYAN`, `REMACH`, `SA Trading`, and `Asmach Traders`.
3. Sign out and sign in as **`sales1.myq@myangroup.com`**.
4. **Expected:**
   - [ ] CEO can see and switch between all 5 companies.
   - [ ] Salesman 1 is locked strictly to `MYQ Equipment Machinery Trading LLC` and cannot see data from any other company.

---

### Test 2 — Unified Inbox (WhatsApp + Email) & Salesman Chat Isolation
1. Sign in as **`sales1.myq@myangroup.com`** and open **Inbox** (`/inbox`).
2. Note the conversations visible and send a reply inside an open chat.
3. Check the **Channel Filter** dropdown (`All channels`, `WhatsApp`, `Email`, `Instagram`, `Messenger`).
4. Sign out and sign in as **`sales2.myq@myangroup.com`** and open **Inbox**.
5. **Expected:**
   - [ ] Salesman 1 and Salesman 2 only see their own assigned conversations (they cannot see each other's leads).
   - [ ] Branch Manager (`manager.myq@myangroup.com`) and CEO (`ceo@myangroup.com`) can see **all** MYQ conversations.
   - [ ] `Email` and `WhatsApp` channel filters work cleanly.

---

### Test 3 — Equipment Catalog & Hidden Cost/Margin Privacy
1. Sign in as **`ceo@myangroup.com`** → go to **Quotations** (`/quotations`) → **Equipment Catalog** tab.
2. Add or inspect an equipment item (note its **Purchase Cost** and **Selling Price / Profit Margin**).
3. Sign out and sign in as **`sales1.myq@myangroup.com`** → go to **Quotations** → **Equipment Catalog**.
4. **Expected:**
   - [ ] CEO sees Purchase Cost and Profit Margin.
   - [ ] Salesman (and Branch Manager) see Selling Price and technical specs, while **Purchase Cost and Profit Margin are completely hidden**.

---

### Test 4 — Multi-Page PDF Quotations & CEO Discount Approval
1. Sign in as **`sales1.myq@myangroup.com`** → go to **Quotations** (`/quotations`) → click **New Quotation**.
2. Select a contact, add an equipment item, and enter a **high discount** (above the salesman's allowed discount limit, e.g., `25%`). Save the quotation.
3. Try to **Send** that quotation.
4. Now sign in as **`ceo@myangroup.com`** → go to **Quotations** → open the pending approval quotation → click **Approve** (or **Revise** / **Reject**).
5. Click **Download PDF** to inspect the multi-page quotation PDF.
6. **Expected:**
   - [ ] High-discount quotation is marked **`PENDING APPROVAL`** and **cannot be sent** until CEO approves.
   - [ ] After CEO approves, status changes to approved and the **multi-page PDF** (cover page, equipment specs, pricing table, terms & conditions, back cover) downloads cleanly.

---

### Test 5 — Multi-Channel Quotation Delivery (WhatsApp / Email / Both)
1. On an approved quotation in **Quotations** (`/quotations`), click **Send**.
2. Inspect the **Send Quotation** popup modal.
3. Test selecting:
   - **WhatsApp**
   - **Email** (sends with the PDF attached!)
   - **Both (WhatsApp + Email)**
4. **Expected:**
   - [ ] All 3 delivery options appear cleanly in the Send modal and record the delivery status.

---

### Test 6 — CEO 5-Company Monitor (`/ceo`)
1. Sign in as **`ceo@myangroup.com`** and open **CEO Monitor** (`/ceo`) from the sidebar.
2. Review the 5-company cards, open leads, SLA breaches/transfers, quotation revenue, and per-salesman breakdown.
3. Sign in as **`sales1.myq@myangroup.com`** and verify **CEO Monitor** is NOT in the sidebar.
4. **Expected:**
   - [ ] CEO sees all 5 companies side by side in one view.
   - [ ] Salesmen and Managers cannot access `/ceo`.

---

### Test 7 — WhatsApp Connect (QR Scan & Meta Cloud API)
1. Sign in as **`ceo@myangroup.com`** → open **Integrations** (`/integrations`) → click **Connect WhatsApp**.
2. Check both tabs inside the modal:
   - **Scan QR Code (WhatsApp Web)** — used for MYAN Group's 5 company WhatsApp numbers (salesmen do **not** scan QR codes; they reply from CRM Inbox through the company number).
   - **Meta Cloud API** — optional official Meta API tab.
3. **Expected:**
   - [ ] Both tabs open cleanly.
   - [ ] Salesmen and Managers do not have permission to connect/disconnect WhatsApp.

> **Note:** On the live demo server, `WHATSAPP_PROVIDER` is currently in `mock` demo mode so testers can test safely without sending real messages to external phones. When switching to production live WhatsApp, follow `PRODUCTION_HOSTING.md`.

---

### Test 8 — Google Sheet Lead Intake (Instagram Lead Ads)
1. Sign in as **`ceo@myangroup.com`** → open **Integrations** (`/integrations`) → scroll to **Google Sheets Lead Intake (Instagram Lead Ads)**.
2. Click **Add Lead Sheet** and review the configuration fields (Sheet Name, Google Sheet CSV URL, Welcome WhatsApp Message template, Sync Interval, Auto-Start WhatsApp toggle).
3. Test entering a sample public Google Sheet CSV link (with columns `name`, `phone`, `email`, `interest`) and click **Sync Now** (or test the webhook endpoint).
4. **Expected:**
   - [ ] New rows from the sheet create contacts, auto-assign leads alternating between Salesman 1 and Salesman 2, and trigger the welcome WhatsApp message while keeping the 15-minute SLA active until a human salesman replies.
   - [ ] Duplicate rows are automatically skipped on re-sync.

---

### Test 9 — Company Mailbox (`info@...` IMAP / SMTP Unified Inbox)
1. Sign in as **`ceo@myangroup.com`** → open **Integrations** (`/integrations`) → scroll to **Company Mailbox (IMAP / SMTP Unified Inbox)**.
2. Click **Connect Mailbox** and review IMAP + SMTP fields (e.g., `info@myq.ae`, IMAP host/port, SMTP host/port, username/password, auto-assign toggle).
3. **Expected:**
   - [ ] Modal opens cleanly with validation (blocks invalid/private hosts).
   - [ ] Incoming emails to `info@...` appear in **Inbox** under the **Email** filter and auto-assign to salesmen just like WhatsApp leads.

---

### Test 10 — Built-in HR & Field Attendance System (Indraaj ESS Style)
Open **HR & Attendance** (`/hr`) from the sidebar. Test with **both** CEO (Desktop) and Salesman (Mobile or Desktop):

#### A. Salesman Flow (`sales1.myq@myangroup.com`)
1. Go to **My Attendance**:
   - Allow browser location permission (optional — works with or without GPS).
   - Optionally check **Mark as Field Sales / Client Site Visit** and add a remark (e.g. `"Visiting Jebel Ali client yard"`).
   - Click **GPS Check In**, then later click **GPS Check Out**.
2. Go to **Leaves** → click **Apply for Leave** → choose leave type (`Annual`, `Sick`, `Casual`, or `Unpaid`), pick dates, enter a reason, and submit.
3. Go to **My Salary Slip**:
   - Verify you see **only your own** monthly salary slip (Base Salary, Present/Late days, Unpaid days, Deductions, Net Payable).
4. **Expected:**
   - [ ] **Team Register** tab is **hidden** for Salesman.
   - [ ] GPS Check-In / Out records time, late minutes (if after shift + grace period), and Field Visit tag.
   - [ ] Salesman cannot approve his own leave and cannot see any other employee's salary.

#### B. Branch Manager Flow (`manager.myq@myangroup.com`)
1. Open **HR & Attendance** (`/hr`).
2. Check **Team Register** to see MYQ team attendance & GPS/Field Visit distance badges.
3. Check **Leaves** → click **Approve** or **Reject** on a pending salesman leave request.
4. Check **My Salary Slip** → verify Manager sees only his own salary slip (cannot see other staff salaries).

#### C. CEO Flow (`ceo@myangroup.com`)
1. Open **HR & Attendance** (`/hr`).
2. Check **My Attendance** → shows only CEO's own personal attendance history.
3. Check **Team Register** → toggle **All 5 Companies** in the top-right to see attendance across the entire group.
4. Check **Employees & Payroll** → toggle **All 5 Companies** (shows all 20 staff across 5 companies).
5. Click **Edit** on any employee to update Employee Code, Department, Designation, Shift Hours, Monthly Base Salary (AED), Leave Quotas, or Office GPS Geofence coordinates/radius.
6. **Expected:**
   - [ ] CEO can view and manage HR profiles and payroll across all 5 companies.
   - [ ] Unpaid leave deductions and late deductions (3 lates = 0.5 day) calculate automatically in Monthly Payroll.

---

## 4. Mobile Testing Checklist (Phone Browser)
Open https://myan-whatsapp-crm.vercel.app on a phone (or Chrome DevTools mobile view `390×844`) as **`sales1.myq@myangroup.com`**:
- [ ] Tap the top-left menu icon (`☰`) to open the mobile sidebar drawer — confirm **Inbox**, **Quotations**, and **HR & Attendance** are easy to tap.
- [ ] Test **GPS Check In / Out** on **HR & Attendance** → **My Attendance**.
- [ ] Test **Apply for Leave** popup fits cleanly on mobile screen.
- [ ] Test replying to a lead in **Inbox** on mobile.

---

## 5. How to Report a Bug or Feedback
If you find any issue during testing, please send:
1. **Account used:** (e.g. `sales1.myq@myangroup.com`)
2. **Page / Feature:** (e.g. `HR & Attendance → Leaves`)
3. **Device:** (Desktop Chrome / iPhone Safari / Android Chrome)
4. **What you did** and **what happened**
5. **Screenshot** (if possible)
