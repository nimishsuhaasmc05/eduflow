# EduFlow 2.0 — Student Portal QA Audit Report

**Audit Date:** 2026-11-28  
**Target Environment:** Live Integrated Application (`http://127.0.0.1:5174` frontend / `http://127.0.0.1:8010` FastAPI + PostgreSQL backend, no route mocking)  
**Test Account:** `student@eduflow.ai` / `student123` (Alex Rivera, `@alex_learner`)  
**Viewports Tested:** Desktop (`1280×800`) and Mobile (`390×844`)  
**Tooling:** Headless Chrome via Playwright (`scratch/qa_student_portal_audit.mjs`, `scratch/qa_student_deep_check.mjs`, `scratch/qa_student_player_lobby.mjs`)

---

## 1. Executive Summary

All Student Portal routes, interactive workflows, and the new **Personal Study Calendar & Reminders** feature were audited end-to-end against the live integrated backend.

- **HTTP 500 Errors:** `0`
- **Uncaught `pageerror` Exceptions:** `0`
- **Horizontal Overflow (`1280×800` & `390×844`):** `0px` across all audited routes
- **Auth & Session Lifecycle:** Landing (`/`), Register (`/register`), Verify Email (`/verify-email`), Login (`/login` with Warm Editorial theme + Student quick-fill), and Logout (`Sign Out`) all work as expected.
- **Defects Logged:** `3` minor/low-severity defects (`STU-001`, `STU-002`, `STU-003`); no blocking or high-severity issues found.

---

## 2. Route-by-Route Verification Table

| Route | View / Feature | Desktop (`1280×800`) | Mobile (`390×844`) | Key Verified Elements & Notes |
|---|---|---|---|---|
| `/` | Landing Page | PASS (0px overflow) | — | Renders hero & Warm Editorial layout; 4 SVG `<circle>` console errors (`STU-001`) |
| `/register` | Registration | PASS (0px overflow) | — | 4 form inputs rendered cleanly |
| `/verify-email` | Email Verification | PASS (0px overflow) | — | Verification instructions rendered cleanly |
| `/login` | Login | PASS (0px overflow) | — | Warm Editorial bg (`rgb(239, 227, 208)`), Student quick-fill, redirects to `/dashboard`; background Firebase 400 (`STU-002`) |
| `/dashboard` | Student Dashboard | PASS (0px overflow) | PASS (0px overflow) | Welcome banner, 7-day streak, enrolled course `Resume (10%)`, recommended actions |
| `/explore` | Explore Courses | PASS (0px overflow) | PASS (0px overflow) | Search/filter input works; course cards navigate to `/course/:id` |
| `/course/5` | Course View & Player | PASS (0px overflow) | — | Module list (3 modules), `INTERACTIVE VIDEO PLAYER`, `⚡ Check-In`, `Interactive Quiz`, `Explainer` & `Tutor` AI panel (`[QA-STU]` message sent) |
| `/personalization-hub` | Personalization Hub | PASS (0px overflow) | PASS (0px overflow) | Adaptive recommendations, `Revision Planner`, `Practice` mode, `KnowledgeSphere3D`, Calendar & Reminders |
| `/live` | Online Classes | PASS (0px overflow) | PASS (0px overflow) | Lists active/ended sessions, `Copy Link`, `Enter Lobby`, `Join Live Room` |
| `/live/a743c45db91746f1bcbd47a4fa2aa2fb` | Live Class Lobby | PASS (0px overflow) | — | Gracefully displays `"This live class has already ended. Return to Live Classes"` |
| `/library` | Digital Library | PASS (0px overflow) | PASS (0px overflow) | Study archive & document-grounded Gemini AI assistant |
| `/play-zone` | Play Zone | PASS (0px overflow) | PASS (0px overflow) | Quick Brain Games, GK Arena, Study Quest, My Interests, 30m timer, Switch Theme |
| `/leaderboard` | Leaderboard & XP | PASS (0px overflow) | PASS (0px overflow) | Real leaderboard standings & XP totals |
| `/analytics` | Cognitive Reports | PASS (0px overflow) | PASS (0px overflow) | Concept mastery, difficulty indicators, revision recommendations |
| `/profile` | Profile & Certificates | PASS (0px overflow) | PASS (0px overflow) | Profile tabs, `CERTIFICATES` tab shows `2 CERTIFICATES EARNED` (`EDU-CERT-39-4-197FD79D`) & `VIEW CERTIFICATE` |
| Logout (`Sign Out`) | Session Termination | PASS | — | Clears session and redirects to `/login` |

---

## 3. Student Calendar & Reminders Detailed Test Results

Tested on `/personalization-hub` using real PostgreSQL-backed `/api/calendar/*` endpoints:

| Test Case | Result | Details |
|---|---|---|
| Open modal from `PageHeader` calendar icon (`aria-label="Open Personal Calendar & Reminders"`) | **PASS** | Modal opens cleanly with month grid and event form |
| Month navigation (`Prev` / `Next` / `Today`) | **PASS** | `November 2026` → `October 2026` → `November 2026` |
| Create `[QA-STU] Algebra Review` event (today at `00:01`) | **PASS** | Created and immediately visible in modal |
| Persistence after `page.reload()` | **PASS** | Event remained visible in modal after full page reload |
| Due-reminder banner & Dismiss (`acknowledge`) | **PASS** | `[role="region"][aria-label="Due calendar reminders"]` displayed `[QA-STU] Algebra Review`; clicking `Dismiss` acknowledged and removed it |
| Edit event (`[QA-STU] Algebra Review Edited`) | **PASS** | Updated title persisted in modal |
| Delete event with inline confirmation | **PASS** | Inline confirmation removed `[QA-STU]` event; zero `[QA-STU]` events left in DB |
| Mobile viewport (`390×844`) modal layout | **PASS (with polish note)** | `0px` horizontal overflow (`358px` modal width inside `390px` viewport); modal height `849.31px` relies on outer wrapper scroll (`STU-003`) |

---

## 4. Console & Network Error Summary

- **Backend HTTP 500s:** `0`
- **Uncaught `pageerror`:** `0`
- **Console Errors:**
  1. `Landing (/)`: `Error: <circle> attribute cx: Expected length, "undefined".` (×2) and `Error: <circle> attribute cy: Expected length, "undefined".` (×2).
  2. `Login (/login)`: `Failed to load resource: the server responded with a status of 400 ()` from `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?...` during background Firebase login attempt for the seeded backend-only student account.

---

## 5. Reproducible Defect List

### `STU-001` — SVG `<circle>` `cx`/`cy` `"undefined"` console errors on Landing Page
- **Severity:** Low
- **Route / Component:** `/` (`LandingPage`)
- **Steps to Reproduce:**
  1. Open `http://127.0.0.1:5174/` in Chrome with DevTools Console open.
- **Expected:** Zero `console.error` messages on initial load.
- **Actual:** Four SVG attribute errors logged: `Error: <circle> attribute cx: Expected length, "undefined".` (×2) and `cy: Expected length, "undefined".` (×2).
- **Evidence:** Captured in Playwright `console` listener during `Landing (/)` audit.

### `STU-002` — Background Firebase `signInWithPassword` returns HTTP 400 on seeded student login
- **Severity:** Low (Non-blocking)
- **Route / Component:** `/login` (`Login.tsx` → `loginWithFirebase`)
- **Steps to Reproduce:**
  1. Navigate to `http://127.0.0.1:5174/login`.
  2. Click Student quick-fill (`student@eduflow.ai` / `student123`) and submit.
- **Expected:** Clean login without failed network/console errors, or skip Firebase background auth for local/seeded accounts.
- **Actual:** Backend `/api/auth/login` succeeds and redirects to `/dashboard`, but the parallel background request to `identitytoolkit.googleapis.com/v1/accounts:signInWithPassword` returns HTTP `400` and logs `Failed to load resource: the server responded with a status of 400 ()`.
- **Evidence:** Captured in Playwright `response` (`status: 400`) and `console` listeners on `/login`.

### `STU-003` — `StudentCalendarModal` height exceeds `844px` mobile viewport
- **Severity:** Low (UI Polish)
- **Route / Component:** `/personalization-hub` (`StudentCalendarModal` / `Modal`)
- **Steps to Reproduce:**
  1. Set viewport to `390×844` on `/personalization-hub`.
  2. Click the `PageHeader` calendar icon (`Open Personal Calendar & Reminders`).
- **Expected:** Modal fits comfortably within `max-h-[90vh]` with internal scrolling.
- **Actual:** Modal renders with `width: 358px` (`0px` horizontal overflow) and `height: 849.31px` (`top: 532.34px`), exceeding the `844px` viewport height and relying on outer backdrop wrapper scrolling (`overflowY: auto`).
- **Evidence:** Measured via `getBoundingClientRect()` on `[role="dialog"]` in `390×844` mobile viewport.
