from contextlib import asynccontextmanager
from fastapi import FastAPI, HTTPException, Depends
from fastapi.middleware.cors import CORSMiddleware
from app.core.config import settings
from app.core.database import Base, engine, SessionLocal
from app.models.user import User
from app.models.course import Course, Module
from app.core.security import get_password_hash

from app.api.v1 import auth, users, courses, affective, ai_tutor, quizzes, teacher, admin, videos, live_classes, explainer, ai_video, adaptive, calendar

import os
import app.models  # Ensure all models are registered in Base.metadata


def _ensure_dev_schema() -> None:
    """Create tables only in non-production environments when Alembic is not managing the DB."""
    if (settings.ENVIRONMENT or "").lower() == "production" or not settings.AUTO_CREATE_TABLES:
        return
    from sqlalchemy import inspect as sa_inspect
    if sa_inspect(engine).has_table("alembic_version"):
        return
    Base.metadata.create_all(bind=engine)


_ensure_dev_schema()


import os

@asynccontextmanager
async def lifespan(_app: FastAPI):
    _ensure_dev_schema()
    if os.getenv("DISABLE_STARTUP_SEED", "").strip().lower() not in ("1", "true", "yes"):
        seed_database()
    yield


def get_app_docs_config(environment: str | None = None) -> dict:
    env = (environment if environment is not None else settings.ENVIRONMENT) or ""
    if env.strip().lower() == "production":
        return {"openapi_url": None, "docs_url": None, "redoc_url": None}
    return {
        "openapi_url": f"{settings.API_V1_STR}/openapi.json",
        "docs_url": "/docs",
        "redoc_url": "/redoc",
    }


def get_cors_config(environment: str | None = None) -> dict:
    env = (environment if environment is not None else settings.ENVIRONMENT) or ""
    if env.strip().lower() == "production":
        return {
            "allow_origins": settings.BACKEND_CORS_ORIGINS,
            "allow_origin_regex": None,
            "allow_credentials": True,
            "allow_methods": ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
            "allow_headers": ["Authorization", "Content-Type", "Accept", "Origin", "X-Requested-With"],
        }
    return {
        "allow_origins": settings.BACKEND_CORS_ORIGINS,
        "allow_origin_regex": r"https?://(localhost|127\.0\.0\.1)(:\d+)?",
        "allow_credentials": True,
        "allow_methods": ["*"],
        "allow_headers": ["*"],
    }


app = FastAPI(
    title=settings.PROJECT_NAME,
    lifespan=lifespan,
    **get_app_docs_config(),
)

# CORS
app.add_middleware(
    CORSMiddleware,
    **get_cors_config(),
)

from fastapi import Request
from fastapi.responses import JSONResponse

@app.middleware("http")
async def maintenance_mode_middleware(request: Request, call_next):
    path = request.url.path or ""
    if request.method != "OPTIONS" and path.startswith(settings.API_V1_STR):
        allowed_prefixes = (
            f"{settings.API_V1_STR}/health",
            f"{settings.API_V1_STR}/auth/login",
            f"{settings.API_V1_STR}/auth/refresh",
            f"{settings.API_V1_STR}/auth/me",
            f"{settings.API_V1_STR}/auth/logout",
            f"{settings.API_V1_STR}/admin",
        )
        if not any(path.startswith(prefix) for prefix in allowed_prefixes):
            try:
                from app.api.v1.admin import _load_admin_settings
                from app.core.security import decode_token
                if _load_admin_settings().get("maintenance_mode"):
                    auth_header = request.headers.get("Authorization", "")
                    is_admin_token = False
                    if auth_header.lower().startswith("bearer "):
                        payload = decode_token(auth_header.split(" ", 1)[1].strip())
                        if payload and payload.get("type") == "access" and (payload.get("role") or "").lower() == "admin":
                            is_admin_token = True
                    if not is_admin_token:
                        return JSONResponse(
                            status_code=503,
                            content={"detail": "Platform is currently in maintenance mode. Please try again later."},
                        )
            except Exception:
                pass
    return await call_next(request)

@app.get("/health")
@app.get(f"{settings.API_V1_STR}/health")
def health_check():
    from sqlalchemy import text
    from fastapi.responses import JSONResponse
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        return {
            "status": "healthy",
            "database": "connected",
            "environment": settings.ENVIRONMENT,
            "single_worker_enforced": True,
        }
    except Exception as exc:
        return JSONResponse(
            status_code=503,
            content={
                "status": "unhealthy",
                "database": "disconnected",
                "environment": settings.ENVIRONMENT,
                "error": type(exc).__name__,
            },
        )


@app.middleware("http")
async def add_security_cache_headers(request: Request, call_next):
    response = await call_next(request)
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, private"
        response.headers["Pragma"] = "no-cache"
        response.headers["Expires"] = "0"
    return response

# Mount API Routers
app.include_router(auth.router, prefix=settings.API_V1_STR)
app.include_router(users.router, prefix=settings.API_V1_STR)
app.include_router(admin.router, prefix=settings.API_V1_STR)
app.include_router(courses.router, prefix=settings.API_V1_STR)
app.include_router(videos.router, prefix=settings.API_V1_STR)
app.include_router(affective.router, prefix=settings.API_V1_STR)
app.include_router(ai_tutor.router, prefix=settings.API_V1_STR)
app.include_router(quizzes.router, prefix=settings.API_V1_STR)
app.include_router(teacher.router, prefix=settings.API_V1_STR)
app.include_router(live_classes.router, prefix=settings.API_V1_STR)
app.include_router(explainer.router, prefix=settings.API_V1_STR)
app.include_router(ai_video.router, prefix=settings.API_V1_STR)
app.include_router(adaptive.router, prefix=settings.API_V1_STR)
app.include_router(calendar.router, prefix=settings.API_V1_STR)
app.include_router(live_classes.router, prefix="/api")
app.include_router(live_classes.router, prefix="/api/online-classes", tags=["online-classes"])
app.include_router(live_classes.router, prefix="/api/v1/online-classes", tags=["online-classes"])

# Direct WebRTC Signaling Route Alias
from fastapi import WebSocket
from sqlalchemy.orm import Session
from app.api.v1.live_classes import _handle_classroom_ws
from app.core.database import get_db

@app.websocket("/ws/class/{room_id}")
async def direct_signaling(websocket: WebSocket, room_id: str, db: Session = Depends(get_db)):
    await _handle_classroom_ws(websocket, room_id, db)

# Direct Route Aliases for Library & Tutor Ask
from app.schemas.ai import GeminiTopicRequest, GeminiTopicResponse, AITutorQuery, AITutorResponse
from app.services.gemini_service import GeminiService
from app.services.ai_tutor_service import AITutorService
from app.services.rate_limit import rate_limit_dependency
from app.api.deps import get_current_user

_direct_tutor_rate_limit = rate_limit_dependency(
    scope="tutor",
    limit_attr="RATE_LIMIT_TUTOR_REQUESTS",
    window_attr="RATE_LIMIT_TUTOR_WINDOW_SECONDS",
)

@app.post("/api/v1/tutor/ask", response_model=AITutorResponse, dependencies=[Depends(_direct_tutor_rate_limit)])
@app.post("/api/tutor/ask", response_model=AITutorResponse, dependencies=[Depends(_direct_tutor_rate_limit)])
def direct_tutor_ask(
    query: AITutorQuery,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    from app.api.v1.ai_tutor import resolve_and_verify_tutor_context
    resolve_and_verify_tutor_context(db, current_user, query)
    return AITutorService.generate_response(query, db=db)

@app.post("/api/library/ask-gemini", response_model=GeminiTopicResponse, dependencies=[Depends(_direct_tutor_rate_limit)])
@app.post("/api/v1/library/ask-gemini", response_model=GeminiTopicResponse, dependencies=[Depends(_direct_tutor_rate_limit)])
def direct_library_ask_gemini(req: GeminiTopicRequest, current_user: User = Depends(get_current_user)):
    return GeminiService.generate_topic_breakdown(req)

def _detect_configured_workers() -> int:
    """Detect worker count from WEB_CONCURRENCY or CLI --workers/-w flags."""
    import sys
    workers = 1
    raw_env = os.getenv("WEB_CONCURRENCY", "").strip()
    if raw_env:
        try:
            workers = max(workers, int(raw_env))
        except ValueError:
            pass
    argv = sys.argv
    for idx, arg in enumerate(argv):
        if arg.startswith("--workers="):
            try:
                workers = max(workers, int(arg.split("=", 1)[1]))
            except ValueError:
                pass
        elif arg in ("--workers", "-w") and idx + 1 < len(argv):
            try:
                workers = max(workers, int(argv[idx + 1]))
            except ValueError:
                pass
    return workers


def seed_database():
    import logging
    logger = logging.getLogger("uvicorn.error")

    # Enforce single-worker pilot mode (unless explicitly overridden)
    configured_workers = _detect_configured_workers()
    allow_multi = os.getenv("ALLOW_UNSAFE_MULTI_WORKER", "false").lower() in ("true", "1", "yes")
    if configured_workers > 1 and not allow_multi:
        raise RuntimeError(
            f"PILOT DEPLOYMENT ERROR: Multi-worker mode detected (workers={configured_workers}). "
            "EduFlow pilot architecture uses in-process server-authoritative state for adaptive session memory "
            "and requires single-worker execution (--workers 1 / WEB_CONCURRENCY=1)."
        )

    # Never seed default demo users in production
    if settings.ENVIRONMENT.lower() == "production":
        logger.info("Production environment active (ENVIRONMENT=production): skipping demo account seeding.")
        return

    db = SessionLocal()
    try:
        # Seed Admin
        admin_user = db.query(User).filter(User.email == "admin@eduflow.ai").first()
        if not admin_user:
            admin_user = User(
                email="admin@eduflow.ai",
                username="admin",
                full_name="EduFlow System Administrator",
                hashed_password=get_password_hash("admin123"),
                role="admin",
                is_verified=True
            )
            db.add(admin_user)
            db.commit()
            db.refresh(admin_user)
        elif not admin_user.is_verified:
            admin_user.is_verified = True
            db.commit()

        # Seed Teacher
        teacher_user = db.query(User).filter(User.email == "teacher@eduflow.ai").first()
        if not teacher_user:
            teacher_user = User(
                email="teacher@eduflow.ai",
                username="dr_sarah",
                full_name="Dr. Sarah Jenkins (AI & Cognitive Systems)",
                hashed_password=get_password_hash("teacher123"),
                role="teacher",
                is_verified=True
            )
            db.add(teacher_user)
            db.commit()
            db.refresh(teacher_user)
        elif not teacher_user.is_verified:
            teacher_user.is_verified = True
            db.commit()

        # Seed Student
        student_user = db.query(User).filter(User.email == "student@eduflow.ai").first()
        if not student_user:
            student_user = User(
                email="student@eduflow.ai",
                username="alex_learner",
                full_name="Alex Rivera",
                hashed_password=get_password_hash("student123"),
                role="student",
                is_verified=True,
                total_xp=1450,
                streak_days=7
            )
            db.add(student_user)
            db.commit()
            db.refresh(student_user)
        elif not student_user.is_verified:
            student_user.is_verified = True
            db.commit()

        # Seed Demo Courses (3 representative courses)
        if db.query(Course).count() == 0:
            from app.seed_courses import COURSES as SEED_COURSES
            for course_data in SEED_COURSES:
                c = Course(
                    title=course_data["title"],
                    description=course_data["description"],
                    category=course_data["category"],
                    difficulty=course_data["difficulty"],
                    thumbnail_url=course_data["thumbnail_url"],
                    status="published",
                    learning_objectives=course_data.get("learning_objectives"),
                    duration_hours=course_data.get("duration_hours", 5.0),
                    rating=course_data.get("rating", 4.8),
                    teacher_id=teacher_user.id
                )
                db.add(c)
                db.commit()
                db.refresh(c)

                for order, (title, desc, duration, video_url, transcript) in enumerate(course_data["modules"], start=1):
                    db.add(Module(
                        course_id=c.id,
                        title=title,
                        description=desc,
                        order=order,
                        duration_minutes=duration,
                        video_url=video_url,
                        transcript=transcript,
                    ))
                db.commit()

                # Auto-index for RAG
                try:
                    from app.services.rag_service import RAGService
                    RAGService.index_course_content(db, c.id)
                except Exception:
                    pass

        # Seed 1 representative active Live Class
        from app.models.live_class import LiveClass
        active_class = db.query(LiveClass).filter(LiveClass.class_code == "EDF-701").first()
        if not active_class:
            active_class = LiveClass(
                title="Real-Time Computer Vision & Socratic Tutoring Workshop",
                description="Live interactive classroom exploring client-side MediaPipe landmark calculation and closed-loop feedback.",
                teacher_id=teacher_user.id,
                course_id=1,
                module_id=1,
                class_code="EDF-701",
                join_token="live-class-showcase-token-701",
                status="LIVE"
            )
            db.add(active_class)
            db.commit()

    finally:
        db.close()

import os
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse

# Ensure local media directory exists for uploaded or static videos
media_dir = os.path.join(os.path.dirname(__file__), "media")
os.makedirs(os.path.join(media_dir, "uploads", "videos"), exist_ok=True)
os.makedirs(os.path.join(media_dir, "avatars"), exist_ok=True)
app.mount("/media", StaticFiles(directory=media_dir), name="media")

frontend_dist = os.path.join(os.path.dirname(os.path.dirname(__file__)), "frontend", "dist")

if os.path.exists(frontend_dist):
    assets_dir = os.path.join(frontend_dist, "assets")
    if os.path.exists(assets_dir):
        app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

    @app.get("/{full_path:path}")
    def serve_frontend_spa(full_path: str):
        if full_path.startswith("api/") or full_path == "api" or full_path.startswith("docs") or full_path.startswith("redoc") or full_path == "openapi.json" or full_path.startswith("media/"):
            raise HTTPException(status_code=404, detail="Resource not found")
        target_file = os.path.join(frontend_dist, full_path)
        if full_path and os.path.exists(target_file) and os.path.isfile(target_file):
            return FileResponse(target_file)
        return FileResponse(os.path.join(frontend_dist, "index.html"))
else:
    @app.get("/")
    def root():
        return {
            "system": "Edu-Flow Affective-Feedback Adaptive System",
            "status": "Online",
            "version": "1.0.0",
            "docs": "/docs"
        }
