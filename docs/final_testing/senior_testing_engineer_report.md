# EduFlow 2.0 — Senior Testing Engineer QA Audit Report

**Audit Date:** 2026-11-28  
**Environment:** Live Integrated Application (No route mocking; real PostgreSQL + FastAPI backend & Vite dev frontend)  
**Frontend URL:** `http://127.0.0.1:5174` (Vite dev server)  
**Backend URL:** `http://127.0.0.1:8010` (FastAPI + PostgreSQL, proxied via `/api` and `/media`)  
**Browser Engine:** Google Chrome (via Playwright `channel: 'chrome'`, headless)  
**Viewports Tested:** Desktop (`1280x800`), Tablet (`768x1024`), Mobile (`390x844`)  
**Test Data Hygiene:** All temporary records created during testing were prefixed with `[QA-STE]` and deleted via `DELETE /api/v1/calendar/events/{id}` (`Cleaned QA events: 3`).

---

## 1. Executive Summary

A cross-cutting, adversarial end-to-end browser and API QA audit was executed against the live EduFlow 2.0 application across Student, Teacher, and Admin roles.

- **Zero HTTP `>= 500` errors** and **zero uncaught `pageerror` exceptions** were observed across all tested routes and viewports.
- **Zero `vite-error-overlay` instances** occurred; all ONNX Runtime Web WASM/JSEP assets (`/wasm/ort-wasm-simd-threaded.jsep.mjs`, `.jsep.wasm`, `.mjs`, `.wasm`) served `HTTP 200`, and both `affectNetService` and `candidateBService` initialized cleanly (`isReady: true`).
- **Authentication, Session Persistence, Token Refresh, and Vertical/Horizontal RBAC** all passed in both browser route guards and direct API probes.
- **5 Reproducible Defects** were identified (0 Critical, 1 High, 3 Medium, 1 Low), primarily involving unexpected `403`/`404` API calls on `TeacherDashboard` mount, background Firebase `400` auth errors for demo accounts, SVG `<circle>` attribute `console.error` on `/`, and horizontally clipped tab/table action controls on Tablet/Mobile viewports.

---

## 2. Test Matrix

| ID | Category | Scenario | Viewport | Expected | Actual | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `AUTH-01` | Theme & Overlay | Landing Page (`/`) Warm Editorial theme & Vite overlay check | `1280x800` | Warm Editorial palette, `vite-error-overlay` count = 0 | `bg=rgb(244, 235, 221)`, `color=rgb(29, 36, 33)`, `viteOverlay=0` | **PASS** |
| `AUTH-02` | Theme & Overlay | Login Page (`/login`) Warm Editorial theme check | `1280x800` | Warm cream/card surface (`#F4EBDD` / `#EFE3D0`) | `rootBg=rgb(239, 227, 208)`, `bodyBg=rgb(244, 235, 221)` | **PASS** |
| `AUTH-03` | Route Protection | Unauthenticated access to `/dashboard`, `/teacher`, `/admin`, `/profile`, `/analytics`, `/live`, `/explore` | `1280x800` | All 7 protected routes redirect to `/login` | 7/7 redirected to `/login`, 0 leaked | **PASS** |
| `AUTH-04` | Auth Flow | Student login (`student@eduflow.ai`) & token storage | `1280x800` | Redirects to `/dashboard`; stores access & refresh tokens | Landed on `/dashboard`, `hasAccess=true`, `hasRefresh=true` | **PASS** |
| `AUTH-05` | Session | Student session persistence across `page.reload()` | `1280x800` | Remains authenticated on `/dashboard` | Remained on `/dashboard` | **PASS** |
| `AUTH-06` | Token Refresh | Corrupt/expire `eduflow_token` with valid `eduflow_refresh_token`, then reload | `1280x800` | Single-flight refresh restores valid access token and stays on `/dashboard` | Refreshed token issued, remained on `/dashboard` | **PASS** |
| `AUTH-07` | Token Expiry | Corrupt both access and refresh tokens, then reload | `1280x800` | Clears session and redirects cleanly to `/login` | Redirected to `/login` without crash | **PASS** |
| `AUTH-08` | Logout | Click Logout button | `1280x800` | Redirects to `/login` and clears `eduflow_token` | Redirected to `/login`, `tokenAfter=null` | **PASS** |
| `AUTH-09` | Auth Flow | Admin login (`admin@eduflow.ai`) & access to `/admin/users` | `1280x800` | Lands on `/dashboard` and loads `/admin/users` | `loginPath=/dashboard`, `/admin/users` loaded | **PASS** |
| `RBAC-01` | Browser RBAC | Student accessing `/teacher`, `/teacher/analytics`, `/admin`, `/admin/users`, `/admin/settings` | `1280x800` | All 5 routes blocked and redirected to `/dashboard` | 5/5 redirected to `/dashboard`, 0 leaked | **PASS** |
| `RBAC-02` | Browser RBAC | Teacher accessing `/admin`, `/admin/users` | `1280x800` | Redirected to `/dashboard` | `/admin->/dashboard`, `/admin/users->/dashboard` | **PASS** |
| `RBAC-03` | API Vertical RBAC | Student -> `GET /admin/users`, `/admin/audit-logs`, `/admin/settings`, `POST /courses`, `POST /live-classes`; Teacher -> `GET /admin/users`, `/admin/settings` | API | All return `403 Forbidden` | All 7 requests returned `403` | **PASS** |
| `RBAC-04` | API Horizontal RBAC | Student probing `/api/v1/analytics/student/3`, `/api/v1/calendar/events?user_id=3`, `/api/v1/personalization/hub?user_id=2` | API | No cross-user data leakage | `/analytics/student/3=404`, `/calendar/events?user_id=3=200` (scoped to own `student_id`), `/personalization/hub?user_id=2=404` | **PASS** |
| `VAL-01` | Form Validation | Login empty submit (after clearing pre-filled demo values) | `1280x800` | Stays on `/login` with validation error | Stayed on `/login` | **PASS** |
| `VAL-02` | Form Validation | Login bad credentials (`wrong_password_123`) | `1280x800` | Stays on `/login`, shows friendly error without traceback | `err="Incorrect email or password."` | **PASS** |
| `VAL-03` | Form Validation | Register (`/register`) empty submit & invalid email / short password | `1280x800` | Blocks submission and remains on `/register` | `emptyBlocked=true`, `invalidBlocked=true` | **PASS** |
| `CAL-01` | Form Validation | Student Calendar Modal (`/personalization-hub`) empty title submit | `1280x800` | Blocks submit and displays inline error | `err="Please enter an event title."` | **PASS** |
| `CAL-02` | Input Bounds | Student Calendar Modal oversized title (500 chars) & description (3000 chars) | `1280x800` | Clamped or rejected cleanly without 5xx | Clamped via `maxLength` to `titleLen=120`, `descLen=500` | **PASS** |
| `CAL-03` | Double-Submit | Student Calendar Modal rapid double-click on `Add to Calendar` | `1280x800` | `submitting` guard creates only 1 event in DB | Verified via `GET /api/v1/calendar/events?month=2026-11`: exactly 1 event created (`id: 4`), then cleaned up | **PASS** |
| `FORM-04` | Profile/Settings | Profile Page (`/profile`) render & controls | `1280x800` | Renders user profile & settings cleanly | Heading `"Alex Rivera"` rendered, no 5xx | **PASS** |
| `EDGE-01` | Error State | Non-existent course URL (`/course/999999`) | `1280x800` | Graceful not-found state without crash | Rendered `"COURSE NOT FOUND Course not found"` | **PASS** |
| `EDGE-02` | Error State | Non-existent live class URL (`/live/non-existent-token-999`) | `1280x800` | Graceful not-found state with return link | Rendered `"UNABLE TO JOIN CLASS Class code or join link not found. Return to Live Classes"` | **PASS** |
| `EDGE-03` | Webcam Denied | Live Classes (`/live`) & Course Player (`/course/5`) with `NotAllowedError` from `getUserMedia` | `1280x800` | Both views remain interactive and degrade gracefully | `liveLen=1050`, `coursePlayer(5)Len=1099`, 0 `pageerror` | **PASS** |
| `ONNX-01` | WASM Assets | Fetch `/wasm/ort-wasm-simd-threaded.jsep.mjs`, `.jsep.wasm`, `.mjs`, `.wasm` | `1280x800` | All return HTTP 200 with valid MIME types | All 4 returned `200` (`application/javascript` / `application/wasm`) | **PASS** |
| `ONNX-02` | ONNX Services | Browser import & `initialize()` of `affectNetService` & `candidateBService` | `1280x800` | Both initialize with `isReady: true` and `viteOverlay=0` | `affectNet: {imported:true, initResult:true, isReady:true}`, `candidateB: {imported:true, initResult:true, isReady:true}`, `viteOverlay: 0` | **PASS** |
| `RESP-01` | Responsiveness | Desktop (`1280x800`) across all public, student, teacher, admin routes | `1280x800` | `scrollWidth <= clientWidth`, no clipped controls | All 19 route checks passed (`scrollW=1280 <= 1280`, 0 clipped) | **PASS** |
| `RESP-02` | Responsiveness | Tablet (`768x1024`) across public & student routes | `768x1024` | `scrollWidth <= clientWidth`, no clipped controls | `scrollW=768 <= 768`, but tab buttons clipped on `/personalization-hub` & `/library` | **FAIL** (`STE-005`) |
| `RESP-03` | Responsiveness | Mobile (`390x844`) across public, student, teacher, admin routes | `390x844` | `scrollWidth <= clientWidth`, no clipped controls | `scrollW=390 <= 390`, but tab/table buttons clipped on `/personalization-hub`, `/library`, `/admin/users` | **FAIL** (`STE-005`) |

---

## 3. Console, Page Error & Network Summary

- **Uncaught `pageerror`:** `0` across all scripts and viewports.
- **HTTP `>= 500` Responses:** `0` across all scripts and viewports.
- **Unexpected HTTP `4xx` & `console.error` Events:**
  1. `GET /api/v1/teacher/courses/1/students` -> `403 (Forbidden)` (fired twice on Teacher `/dashboard` and `/teacher` load).
  2. `GET /api/v1/courses/5/final-assessment/proctoring/report` -> `404 (Not Found)` (fired twice on Teacher `/dashboard` and `/teacher` load).
  3. `POST https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?...` -> `400` on every demo account login (`student@eduflow.ai`, `teacher@eduflow.ai`, `admin@eduflow.ai`).
  4. `Error: <circle> attribute cx: Expected length, "undefined".` and `Error: <circle> attribute cy: Expected length, "undefined".` (4 SVG console errors on `/` Landing Page).

---

## 4. Reproducible Defect List

### `STE-001` — Teacher Dashboard fires `403 Forbidden` on `/api/v1/teacher/courses/1/students` on initial load
- **Severity:** High
- **Route / Component:** `/dashboard`, `/teacher` (`frontend/src/pages/TeacherDashboard.tsx`)
- **Steps to Reproduce:**
  1. Navigate to `http://127.0.0.1:5174/login`.
  2. Sign in as Teacher (`teacher@eduflow.ai` / `teacher123`).
  3. Observe network requests and browser console on `/dashboard` (and `/teacher`).
- **Expected:** `TeacherDashboard` should only request student rosters for courses owned by the logged-in teacher (or handle non-owned courses without firing unauthorized requests).
- **Actual:** `fetchTeacherCourses()` (`TeacherDashboard.tsx:108-113`) calls `courseApi.getCourses()`, selects `data[0].id` (`1`), and immediately calls `fetchClassIntelligence(1)`, which requests `GET /api/v1/teacher/courses/1/students` and fails with `403 Forbidden` (fired twice).
- **Console / HTTP Evidence:**
  - `GET http://127.0.0.1:5174/api/v1/teacher/courses/1/students` -> `HTTP 403`
  - `console.error`: `Failed to load resource: the server responded with a status of 403 (Forbidden)`

---

### `STE-002` — Teacher Dashboard fires `404 Not Found` on `/api/v1/courses/5/final-assessment/proctoring/report` on load
- **Severity:** Medium
- **Route / Component:** `/dashboard`, `/teacher` (`frontend/src/pages/TeacherDashboard.tsx`, `FinalAssessmentProctoringReport`)
- **Steps to Reproduce:**
  1. Sign in as Teacher (`teacher@eduflow.ai` / `teacher123`).
  2. Load `/dashboard` or `/teacher`.
- **Expected:** Proctoring report panel should either receive an empty/200 payload when no proctoring report exists, or only query courses with a configured final assessment.
- **Actual:** `FinalAssessmentProctoringReport` fires `GET /api/v1/courses/5/final-assessment/proctoring/report` and receives `404 Not Found` (fired twice), generating console errors.
- **Console / HTTP Evidence:**
  - `GET http://127.0.0.1:5174/api/v1/courses/5/final-assessment/proctoring/report` -> `HTTP 404`
  - `console.error`: `Failed to load resource: the server responded with a status of 404 (Not Found)`

---

### `STE-003` — Demo account logins trigger background Firebase `400` error on `accounts:signInWithPassword`
- **Severity:** Medium
- **Route / Component:** `/login` (`frontend/src/pages/Login.tsx`)
- **Steps to Reproduce:**
  1. Navigate to `http://127.0.0.1:5174/login`.
  2. Log in with any demo account (`student@eduflow.ai`, `teacher@eduflow.ai`, or `admin@eduflow.ai`).
- **Expected:** Local PostgreSQL demo accounts should authenticate cleanly without firing failing external Firebase `signInWithPassword` requests that emit HTTP `400` console errors.
- **Actual:** `Login.tsx` invokes `loginWithFirebase(input, password)` in the background for all email inputs, causing a `400` response from `identitytoolkit.googleapis.com` on every demo login.
- **Console / HTTP Evidence:**
  - `POST https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=...` -> `HTTP 400`
  - `console.error`: `Failed to load resource: the server responded with a status of 400 ()`

---

### `STE-004` — Landing Page (`/`) emits SVG `<circle>` `cx`/`cy` `"undefined"` console errors
- **Severity:** Low
- **Route / Component:** `/` (`frontend/src/pages/LandingPage.tsx`)
- **Steps to Reproduce:**
  1. Navigate to `http://127.0.0.1:5174/` at `1280x800`.
  2. Inspect browser `console.error` output.
- **Expected:** Zero SVG attribute console errors on initial mount.
- **Actual:** 4 console errors are logged on `/` due to `<circle>` elements receiving `undefined` for `cx` and `cy` during initial render/animation.
- **Console / HTTP Evidence:**
  - `Error: <circle> attribute cx: Expected length, "undefined".` (x2)
  - `Error: <circle> attribute cy: Expected length, "undefined".` (x2)

---

### `STE-005` — Clipped horizontal tab strips and table action buttons on Tablet (`768x1024`) & Mobile (`390x844`)
- **Severity:** Medium
- **Route / Component:** `/personalization-hub`, `/library`, `/admin/users`
- **Steps to Reproduce:**
  1. Open `/personalization-hub` or `/library` at `768x1024` (Tablet) or `390x844` (Mobile).
  2. Open `/admin/users` at `390x844` (Mobile) as Admin.
  3. Inspect bounding boxes of tab buttons and row action buttons against `window.innerWidth`.
- **Expected:** Tab bars should wrap (`flex-wrap`) or provide clear visual scroll affordance without clipping primary navigation tabs off-screen; mobile user management rows should stack or collapse actions into a responsive card/menu.
- **Actual:** While `document.documentElement.scrollWidth === clientWidth`, inner containers clip interactive buttons past the right viewport edge:
  - `/personalization-hub` (Tablet & Mobile): `"Revision Planner (0)"`, `"AI Practice Studio"`, `"Learning Outcomes"` clipped past viewport right edge.
  - `/library` (Tablet & Mobile): `"Research Papers"`, `"Notes"`, `"Books"`, `"Saved"` clipped past viewport right edge.
  - `/admin/users` (Mobile): `"Change Role"`, `"Activate"`, `"Deactivate"` table action buttons clipped past viewport right edge.
