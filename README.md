# Prestair System LLP — Complaint Management System (CMS)

Full-stack dual-portal Complaint Management System for commercial kitchen equipment sales and after-sales service (bakery ovens, cold storages, display counters, makelines, cooking lines).

## Portals & Roles

1. **Customer Portal**: Email + Password login, customer registration, and Google OAuth (first-time Google users are prompted to create a password). View purchased devices, warranty status & expiry, service history, raise complaints with photos/videos (up to 5 photos + 2 videos, 50 MB max each), track status live, download PDF service reports, confirm resolution, and submit feedback.
2. **Staff Portal (RBAC)**:
   - **Admin**: Full access including Staff Management & System Settings
   - **Complaint Executive**: Register complaints, quotations, customers/devices, payments
   - **Service Manager**: Technician workload & assignment, visits, resolutions, reports
   - **Service Technician**: Assigned complaints, service visits, resolution details, service book uploads
   - **Management**: Read-only access to Dashboard, Reports, and Audit Log

## Seeded Preview Accounts

- **Staff Accounts** (default password: `Prestair@2026`, override via `ADMIN_INITIAL_PASSWORD` env var):
  - Admin: `admin@prestairsystem.com`
  - Complaint Executive: `executive@prestairsystem.com`
  - Service Manager: `manager@prestairsystem.com`
  - Technician: `deepak@prestairsystem.com` (also `manoj@`, `girendar@`, `khemraj@`, `anand@`)
  - Management (read-only): `management@prestairsystem.com`
- **Customer Accounts** (default password: `Customer@2026`):
  - Blue Tokai Coffee Roasters: `operations@bluetokai.in`
  - H.R Hospitality Group: `maintenance@hrfoods.in`
  - Mangalam Rudrapur: `ops@mangalamrudrapur.in`

## Workflow Rules Enforced

- Complaint number auto-generation (`PS-YYMM-####`, configurable in Settings).
- **Out-of-Warranty Gate**: Technician assignment and service visits are blocked until a quotation is submitted and marked `Approved`.
- **Closure Gate**: A complaint cannot transition to `Closed` until Resolution Details are filled, Customer Confirmation is received, Equipment Serial No and Service Book Entry are saved, and a Signed Service Report is uploaded.
- **Reopen Reason**: Reopening requires a documented reason.
- **SLA Escalation**: Open complaints exceeding the configured SLA threshold (default 7 days) are flagged on the Dashboard and Reports.

## Local Setup & Scripts

```bash
npm install
npm run dev      # Starts Express API + Vite dev server on http://localhost:3000
npm run lint     # TypeScript type check
npm run build    # Production bundle
npx --yes tsx --test src/lib/workflow.test.ts firestore.rules.test.ts
```

## Optional Notification Environment Variables

Configure in `.env` or deployment secrets (see `.env.example`):
- `WHATSAPP_API_TOKEN` & `WHATSAPP_PHONE_NUMBER_ID` — WhatsApp Cloud API dispatch
- `RESEND_API_KEY` & `RESEND_FROM_EMAIL` — Resend transactional email dispatch
- `ADMIN_INITIAL_PASSWORD` — Initial admin password on clean seed
