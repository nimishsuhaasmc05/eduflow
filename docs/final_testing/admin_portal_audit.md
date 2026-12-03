# EduFlow 2.0 — Admin Portal QA Audit Report

**Milestone:** Part E (Subtask 4) — Final Master Acceptance & Completion  
**Target Environment:** Live Integrated App (`http://127.0.0.1:5174` frontend -> `http://127.0.0.1:8010` FastAPI + PostgreSQL backend via `/api`)  
**Account Audited:** `admin@eduflow.ai` (plus RBAC negative checks with `student@eduflow.ai` and unauthenticated context)  
**Audit Tooling:** Playwright (Chromium headless) against live APIs with zero route mocking  
**Viewports Tested:** Desktop (`1280x800`) and Mobile (`390x844`)

---

## 1. Executive Summary

The Admin Portal renders cleanly across all 9 dedicated routes with **zero uncaught `pageerror` exceptions**, **zero `5xx` API responses**, and **zero horizontal page overflow** (`scrollWidth <= clientWidth`) at both `1280x800` and `390x844`. Role-based access control (`AdminRoleGuard`) properly redirects unauthenticated users to `/login` and non-admin (`student@eduflow.ai`) users to `/dashboard`.

Core read-only directories, KPIs, user role/status mutations (`POST /api/v1/admin/users/:id/role`, `POST /api/v1/admin/users/:id/status`), live class roster inspection, and audit log recording work end-to-end against PostgreSQL. However, **5 defects** were identified—most notably a **High-severity persistence defect on `/admin/settings` (`ADM-001`)** where clicking **Save Platform Settings** shows a success banner without sending any API request or persisting changes.

---

## 2. Route-by-Route Verification Table

| Route | Page Title / Heading | Live Data & Controls Verified | Desktop (`1280x800`) Overflow | Mobile (`390x844`) Overflow | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `/login` -> `/dashboard` | `Admin System Command` | Signed in as `admin@eduflow.ai`; redirected to `/dashboard` (renders `AdminDashboard`). | No (`1280/1280`) | No (`390/390`) | **Pass (with `ADM-002`, `ADM-005`)** |
| `/admin` | `Admin System Command` | KPIs loaded (`1288` Total Users / `1240` Active, `989` Students, `282` Teachers, `394` Courses, `3` Live Classes / `2` Connected). `Refresh Analytics` re-fetches `/api/v1/admin/dashboard` & `/platform-analytics` (`200`). `Monitor Roster ->` & `View All Live Classes ->` navigate to `/admin/live-classes`. Course completion table renders `394` rows. | No (`1280/1280`) | No (`390/390`); hamburger menu opens all nav links | **Pass (with `ADM-003`)** |
| `/admin/users` | `User Management` | Loaded `1288` user rows. Search (`admin@eduflow.ai` -> `1` row; nonexistent -> `0` rows) & Role filter (`teacher` -> `282` rows) hit `/api/v1/admin/users` (`200`). `Change Role` modal & `Activate`/`Deactivate` toggled test user `lb_student_cd34a865@testflow.ai` (ID `1299`) via `POST .../role` & `POST .../status` (`200`) and reverted cleanly. | No (`1280/1280`) | No (`390/390`) | **Pass (with `ADM-003`)** |
| `/admin/students` | `Student Management` | Loaded `989` student rows (`GET /api/v1/admin/students`, `200`). Search (`student@eduflow.ai` -> `5` matching rows) works. | No (`1280/1280`) | No (`390/390`) | **Pass (with `ADM-003`)** |
| `/admin/teachers` | `Teacher Management` | Loaded `282` teacher rows (`GET /api/v1/admin/teachers`, `200`). Search (`teacher@eduflow.ai` -> `3` matching rows) works. | No (`1280/1280`) | No (`390/390`) | **Pass (with `ADM-003`)** |
| `/admin/courses` | `Course Management` | Loaded `394` course rows (`GET /api/v1/admin/courses`, `200`). Search (`Audit Course` -> `1` row) works. | No (`1280/1280`) | No (`390/390`) | **Pass (with `ADM-003`)** |
| `/admin/live-classes` | `Live Class Management` | Loaded `6` live class rows (`GET /api/v1/admin/live-classes`, `200`). Clicking `Inspect Roster ->` on `EDF-701` populates the right-hand `Participant Roster Audit` panel with real participant join/leave records. | No (`1280/1280`) | No (`390/390`) | **Pass** |
| `/admin/system` | `System Monitoring` | Loaded service statuses (`PostgreSQL DB`, `Redis Signaling`, `WebSocket Hub`, `AI Tutor Engine` all `ONLINE`) and capacity summary (`1288` users, `3` broadcasting, `2` streams). `Ping Systems` re-fetches `GET /api/v1/admin/system` (`200`). | No (`1280/1280`) | No (`390/390`) | **Pass** |
| `/admin/audit-logs` | `Audit Logs & Security Ledger` | Loaded `100` rows (`GET /api/v1/admin/audit-logs`, `200`). Verified `[USER_ROLE_CHANGE]` and `[USER_STATUS_CHANGE]` events from our non-destructive test mutations were recorded. No search, filter, or pagination controls. | No (`1280/1280`) | No (`390/390`) | **Pass (with `ADM-004`)** |
| `/admin/settings` | `System Platform Settings` | Loads `GET /api/v1/admin/settings` (`200`). `Platform Name` and `Default User Role` are editable; `AI Model Strategy` and `Security Authorization Standard` are `disabled`. **Clicking `Save Platform Settings` fakes a success banner without calling any backend API or persisting changes.** | No (`1280/1280`) | No (`390/390`) | **Fail (`ADM-001`)** |

### RBAC & Guard Checks
- **Unauthenticated `/admin`**: Redirected to `http://127.0.0.1:5174/login`.
- **Student (`student@eduflow.ai`) visiting `/admin`**: `AdminRoleGuard` redirected to `http://127.0.0.1:5174/dashboard` (`Welcome back, Alex`).
- **Mobile Navigation (`390x844`)**: Desktop `<aside>` hides (`display: none`), and `button[aria-label="Open navigation menu"]` opens the mobile drawer with all 9 admin navigation links accessible.

---

## 3. Console & Network Error Summary

- **Uncaught `pageerror` exceptions:** `0` across all 9 routes and interactive flows.
- **Backend `/api/v1/*` `4xx` or `5xx` responses:** `0` across all tested admin endpoints (`auth/login`, `auth/me`, `admin/dashboard`, `admin/platform-analytics`, `admin/users`, `admin/users/:id/role`, `admin/users/:id/status`, `admin/students`, `admin/teachers`, `admin/courses`, `admin/live-classes`, `admin/system`, `admin/audit-logs`, `admin/settings` all returned `200 OK`).
- **External `4xx` / `console.error` observed:**
  - `1` error during login (`phase: "login"`):
    - **Network:** `POST https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=...` -> `HTTP 400`
    - **Console:** `Failed to load resource: the server responded with a status of 400 ()`

---

## 4. Reproducible Defect List

### `ADM-001` — Platform Settings Save Is a Non-Persisting UI Stub
- **Severity:** High
- **Route / Component:** `/admin/settings` (`frontend/src/pages/AdminSettings.tsx`)
- **Steps to Reproduce:**
  1. Sign in as `admin@eduflow.ai` and navigate to `/admin/settings`.
  2. Change **Platform Name** from `Edu-Flow SaaS Platform` to `Edu-Flow QA Test`.
  3. Click **Save Platform Settings**.
  4. Observe the `Saved: Platform settings updated successfully.` banner, then reload the page (`F5`).
- **Expected:** Submitting the form sends a `PUT`/`POST`/`PATCH` request to `/api/v1/admin/settings`, persists the updated configuration in the backend, and retains `Edu-Flow QA Test` after reload.
- **Actual:** Zero network requests are dispatched on submit (`handleSave` in `AdminSettings.tsx` only sets local `saved = true` state for 3 seconds, and the inputs use uncontrolled `defaultValue`). Reloading the page reverts **Platform Name** to `Edu-Flow SaaS Platform`.
- **Evidence:** Network capture during `settings-save` phase recorded only `GET /api/v1/admin/settings` (`200`) before and after reload; `nameAfterReload` returned `"Edu-Flow SaaS Platform"`.

### `ADM-002` — Admin Login Fires Failing Firebase `signInWithPassword` Request Before Local Fallback
- **Severity:** Medium
- **Route / Component:** `/login` (Auth login flow)
- **Steps to Reproduce:**
  1. Navigate to `http://127.0.0.1:5174/login`, select **Admin**, enter `admin@eduflow.ai` / `admin123`, and click **Sign In as Admin**.
- **Expected:** Clean authentication against `/api/v1/auth/login` with zero `4xx` responses or `console.error` logs.
- **Actual:** The client first sends `POST https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?...`, which fails with `HTTP 400` and logs `console.error: Failed to load resource: the server responded with a status of 400 ()`, before falling back to `POST /api/v1/auth/login` (`200 OK`).
- **Evidence:** Playwright `response` and `console` listeners captured the `400` response and console error during the `login` phase.

### `ADM-003` — Unpaginated Directory & Analytics Tables Render Full Dataset Into DOM
- **Severity:** Medium
- **Route / Component:** `/admin`, `/admin/users`, `/admin/students`, `/admin/teachers`, `/admin/courses`
- **Steps to Reproduce:**
  1. Navigate to `/admin/users`, `/admin/students`, `/admin/teachers`, `/admin/courses`, or `/admin`.
- **Expected:** Tables should paginate (e.g., 25–50 rows per page) to maintain bounded DOM size and smooth rendering as platform data grows.
- **Actual:** Every record is rendered into a single `<tbody>`: `1,288` rows on `/admin/users`, `989` rows on `/admin/students`, `282` rows on `/admin/teachers`, `394` rows on `/admin/courses`, and `394` course rows on `/admin`.
- **Evidence:** DOM `tbody tr` counts measured on Desktop (`1280x800`) across all 5 routes.

### `ADM-004` — Audit Logs Page Lacks Search, Filtering, and Pagination
- **Severity:** Low
- **Route / Component:** `/admin/audit-logs` (`frontend/src/pages/AdminAuditLogs.tsx`)
- **Steps to Reproduce:**
  1. Navigate to `/admin/audit-logs`.
- **Expected:** Controls to filter by action type (`USER_ROLE_CHANGE`, `USER_STATUS_CHANGE`, `PROCTORING_RETRY_APPROVED`, etc.), operator email, or date range, plus pagination beyond 100 entries.
- **Actual:** Displays a flat 100-row table with zero `<input>`, `<select>`, or pagination controls.
- **Evidence:** Playwright element inventory on `/admin/audit-logs` found `0` inputs, `0` page-level action buttons, and `100` `<tr>` rows.

### `ADM-005` — Post-Login Redirect Uses `/dashboard` Instead of Canonical `/admin`
- **Severity:** Low
- **Route / Component:** `/login` -> `/dashboard` vs `/admin`
- **Steps to Reproduce:**
  1. Sign in as `admin@eduflow.ai` on `/login`.
- **Expected:** Consistent canonical URL (`/admin`) for the Admin Command dashboard.
- **Actual:** Login redirects to `/dashboard` (which renders `AdminDashboard` via `DashboardRoute`), and the sidebar **Dashboard** link points to `/dashboard`, while `/admin` also renders `AdminDashboard`.
- **Evidence:** `postLoginUrl` recorded as `http://127.0.0.1:5174/dashboard`; sidebar `Dashboard` `<a href="/dashboard">`.
