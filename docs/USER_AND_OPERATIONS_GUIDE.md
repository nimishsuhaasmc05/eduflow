# EduFlow 2.0 — User, API & Operations Guide

This guide covers end-user workflows (Student, Teacher, Admin), the REST/WebSocket API surface, database backup/recovery procedures, and common troubleshooting steps.

---

## 1. End-User Guides

### 1.1 Student Portal
1. **Sign In & Consent**: Register or log in at `/login`. Review the Privacy & Telemetry settings in **Profile → Privacy** (`/api/v1/users/me/privacy`). Facial affect detection runs locally in your browser via ONNX Runtime Web / MediaPipe; raw webcam frames are never uploaded to the backend.
2. **Data Rights**: From **Profile → Privacy**, you can toggle telemetry consent, export your personal data (`GET /api/v1/users/me/privacy/export`), or erase your telemetry history (`DELETE /api/v1/users/me/telemetry`).
3. **Courses & Adaptive Learning**: Browse courses, enroll, and watch lecture modules. Use the **In-Video AI Explainer** to ask context-aware questions, complete **Adaptive Quizzes** / **Playzone** activities, and track **Revision Tasks** and **Personalization Hub** recommendations.
4. **Live Classes**: Join scheduled live sessions via the **Live Classes** view using **Native WebRTC** (single-teacher-to-student P2P signaling over WebSockets, with in-session Q&A and live quizzes).

### 1.2 Teacher Portal
1. **Analytics & Heatmaps**: Sign in with a teacher account to inspect class-wide engagement scores, temporal affect heatmaps (`/api/v1/adaptive/class-analytics/{course_id}`), and student rosters (`/api/v1/teacher/students`).
2. **Course & Video Ingestion**: Upload course videos/documents (`/api/v1/videos/upload`) and monitor or re-trigger AI knowledge extraction (`/api/v1/videos/module/{module_id}/knowledge-status`, `/reextract`).
3. **Live Class Hosting**: Schedule, start (`/start`), and end (`/end`) live classes, launch real-time quizzes (`/quiz/launch`), answer AI-assisted questions, and download session reports or CSV exports (`/export-csv`).

### 1.3 Admin Portal
1. **System Monitoring**: Access `/admin` to view system health indicators, API latency metrics, and dashboard summaries (`/api/v1/admin/dashboard`).
2. **User & Role Management**: Search users (`/api/v1/admin/users`), update active status (`/users/{user_id}/status`), and assign roles (`/users/{user_id}/role`).
3. **Audit & Analytics**: Review security audit logs and platform-wide learning analytics.
   - *Note*: Database backup and migration operations are performed via CLI (`pg_dump` / `pg_restore` / `alembic`) by an operator/DBA rather than through the Admin UI.

---

## 2. API & WebSocket Reference Overview

Interactive OpenAPI / Swagger documentation is served at `http://localhost:8000/docs` (and `http://localhost:8000/openapi.json`) when the backend is running. Health endpoints are exposed at `/health` and `/api/v1/health`.

### REST Router Groups (`/api/v1`)

| Router Module | Base Prefix | Primary Responsibilities |
| :--- | :--- | :--- |
| `auth.py` | `/api/v1/auth` | Registration, JWT login/refresh, password & session auth |
| `users.py` | `/api/v1/users` | User profile, avatar upload, privacy consent, data export, telemetry erasure, leaderboard |
| `admin.py` | `/api/v1/admin` | Admin dashboard, user status/role management, audit/system metrics |
| `courses.py` | `/api/v1/courses` | Course catalog, modules, enrollments, certificates, course CRUD |
| `videos.py` | `/api/v1/videos` | Video upload, knowledge extraction/re-extraction, signed stream tokens |
| `affective.py` | `/api/v1/affective` | Privacy-preserving affect telemetry ingestion & closed-loop signals |
| `adaptive.py` | `/api/v1/adaptive` | Multimodal adaptive evaluation, prerequisites, revision tasks, practice generation, interventions |
| `ai_tutor.py` | `/api/v1/ai-tutor` | RAG-backed AI tutor queries and course chat |
| `explainer.py` | `/api/v1/explainer` | In-video timestamped AI explanations |
| `ai_video.py` | `/api/v1/ai-video` | AI educational video generation workflows |
| `quizzes.py` | `/api/v1/quizzes` | Adaptive quizzes, Playzone, and attention-activity generation/submission |
| `teacher.py` | `/api/v1/teacher` | Teacher course analytics and student roster endpoints |
| `live_classes.py` | `/api/v1/live-classes` | Live class lifecycle, telemetry, live quizzes, AI Q&A, CSV/report export |
| `calendar.py` | `/api/v1/calendar` | Student calendar events and study reminders |

*(Compatibility aliases for `live_classes.router` are also mounted at `/api`, `/api/online-classes`, and `/api/v1/online-classes`.)*

### WebSocket Endpoints
- `/api/v1/live-classes/ws/{class_token}` — Token-authenticated live class signaling & real-time events.
- `/api/v1/live-classes/ws/class/{room_id}` — Room-scoped WebRTC/class signaling channel.

---

## 3. Database Backup & Recovery (PostgreSQL)

Always take a backup before running migrations or maintenance in PostgreSQL:

```bash
# Create compressed custom-format backup
pg_dump -Fc -h <host> -U <user> -d eduflow -f eduflow_backup_$(date +%Y%m%d_%H%M%S).dump

# Restore into a target database
pg_restore -h <host> -U <user> -d eduflow --clean --if-exists eduflow_backup_YYYYMMDD_HHMMSS.dump
```

After restoring or upgrading, verify schema state from `backend/`:
```powershell
.\.venv_new\Scripts\python.exe -m alembic current
.\.venv_new\Scripts\python.exe -m alembic upgrade head
```

---

## 4. Troubleshooting

| Issue | Cause | Resolution |
| :--- | :--- | :--- |
| `ERESOLVE` during `npm install` or `npm ci` | Peer dependency mismatch between `react@^19.0.0` and `lucide-react@^0.354.0` | Run `npm install --legacy-peer-deps` (or `npm ci --legacy-peer-deps`). |
| Missing/corrupt ONNX or WASM files in `frontend/public/` | Git LFS objects not pulled | Run `git lfs install && git lfs pull` and verify non-pointer binary sizes. |
| Backend fails on startup with `ValueError` in `validate_production_security()` | `ENVIRONMENT=production` requires non-default `SECRET_KEY` and `ZOOM_SDK_SECRET` | Set strong `SECRET_KEY` and `ZOOM_SDK_SECRET` in `.env`, or set `ENVIRONMENT=development` for local non-production runs. |
| WebRTC / Live Class signaling drops or peers do not see each other | Backend launched with multiple workers (`--workers > 1`) | Start Uvicorn with `--workers 1` (`uvicorn main:app --workers 1`). |
| Windows Python dependency/path errors | Using system Python instead of project venv | Activate or invoke `backend\.venv_new\Scripts\python.exe`. |
