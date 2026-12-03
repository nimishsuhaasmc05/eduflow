import os
from typing import Annotated, List, Optional, Any
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict
from pydantic import field_validator, model_validator
from dotenv import load_dotenv

# Load .env as fallback only so environment-injected staging/production variables take precedence
env_file_path = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(__file__))), ".env")
if os.path.exists(env_file_path):
    load_dotenv(env_file_path, override=False)

root_env_path = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(__file__)))), ".env")
if os.path.exists(root_env_path) and root_env_path != env_file_path:
    load_dotenv(root_env_path, override=False)

class Settings(BaseSettings):
    PROJECT_NAME: str = "Edu-Flow Affective Adaptive Learning System"
    API_V1_STR: str = "/api/v1"
    ENVIRONMENT: str = os.getenv("ENVIRONMENT", "development")
    AUTO_CREATE_TABLES: bool = os.getenv("AUTO_CREATE_TABLES", "true").lower() in ("true", "1", "yes")
    SECRET_KEY: str = os.getenv("SECRET_KEY", "eduflow-super-secret-jwt-key-2026-affective-ai-closed-loop")
    ACCESS_TOKEN_EXPIRE_MINUTES: int = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "1440"))
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7
    ALGORITHM: str = "HS256"

    DATABASE_URL: str = os.getenv(
        "DATABASE_URL",
        "postgresql+psycopg://eduflow_user:eduflow_secure_password_2026@localhost:5432/eduflow"
    )
    
    REDIS_URL: str = os.getenv("REDIS_URL", "redis://localhost:6379/0")
    
    # AI & Generative Services (Gemini & OpenAI Abstraction)
    AI_PROVIDER: str = os.getenv("AI_PROVIDER", "gemini")
    GEMINI_API_KEY: Optional[str] = os.getenv("GEMINI_API_KEY", "")
    GEMINI_API_KEY_1: Optional[str] = os.getenv("GEMINI_API_KEY_1", "")
    GEMINI_API_KEY_2: Optional[str] = os.getenv("GEMINI_API_KEY_2", "")
    GEMINI_API_KEY_3: Optional[str] = os.getenv("GEMINI_API_KEY_3", "")
    GEMINI_MODEL: str = os.getenv("GEMINI_MODEL", "gemini-2.0-flash")
    GOOGLE_GENAI_USE_VERTEXAI: bool = os.getenv("GOOGLE_GENAI_USE_VERTEXAI", "false").lower() in ("true", "1", "yes")
    OPENAI_API_KEY: Optional[str] = os.getenv("OPENAI_API_KEY", "")
    OPENAI_MODEL: str = os.getenv("OPENAI_MODEL", "gpt-4o-mini")

    # Zoom Meeting Integration Settings
    ZOOM_SDK_KEY: str = os.getenv("ZOOM_SDK_KEY", "eduflow_zoom_sdk_key_2026")
    ZOOM_SDK_SECRET: str = os.getenv("ZOOM_SDK_SECRET", "eduflow_zoom_sdk_secret_2026")
    ZOOM_ACCOUNT_ID: Optional[str] = os.getenv("ZOOM_ACCOUNT_ID", "")

    # Affective Vision Thresholds
    CONFUSION_THRESHOLD: float = 0.65
    DISTRACTION_THRESHOLD: float = 0.70
    BOREDOM_THRESHOLD: float = 0.60
    HIGH_COGNITIVE_LOAD_THRESHOLD: float = 0.75
    
    # Email & Verification Settings
    SMTP_HOST: Optional[str] = os.getenv("SMTP_HOST", "")
    SMTP_PORT: int = int(os.getenv("SMTP_PORT", "587"))
    SMTP_USER: Optional[str] = os.getenv("SMTP_USER", "")
    SMTP_PASSWORD: Optional[str] = os.getenv("SMTP_PASSWORD", "")
    SMTP_TLS: bool = os.getenv("SMTP_TLS", "true").lower() in ("true", "1", "yes")
    EMAILS_FROM_EMAIL: str = os.getenv("EMAILS_FROM_EMAIL", "no-reply@eduflow.ai")
    EMAILS_FROM_NAME: str = os.getenv("EMAILS_FROM_NAME", "EduFlow Learning")
    FRONTEND_URL: str = os.getenv("FRONTEND_URL", "http://localhost:5173")
    EMAIL_VERIFICATION_TOKEN_EXPIRE_HOURS: int = int(os.getenv("EMAIL_VERIFICATION_TOKEN_EXPIRE_HOURS", "24"))
    EMAIL_RESEND_COOLDOWN_SECONDS: int = int(os.getenv("EMAIL_RESEND_COOLDOWN_SECONDS", "60"))
    PASSWORD_RESET_TOKEN_EXPIRE_MINUTES: int = int(os.getenv("PASSWORD_RESET_TOKEN_EXPIRE_MINUTES", "30"))
    EMAIL_DEV_OUTBOX_DIR: str = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(__file__))), ".dev_outbox")

    # Rate Limiting
    RATE_LIMIT_ENABLED: bool = os.getenv("RATE_LIMIT_ENABLED", "true").lower() in ("true", "1", "yes")
    RATE_LIMIT_AUTH_REQUESTS: int = int(os.getenv("RATE_LIMIT_AUTH_REQUESTS", "30"))
    RATE_LIMIT_AUTH_WINDOW_SECONDS: int = int(os.getenv("RATE_LIMIT_AUTH_WINDOW_SECONDS", "60"))
    RATE_LIMIT_TUTOR_REQUESTS: int = int(os.getenv("RATE_LIMIT_TUTOR_REQUESTS", "30"))
    RATE_LIMIT_TUTOR_WINDOW_SECONDS: int = int(os.getenv("RATE_LIMIT_TUTOR_WINDOW_SECONDS", "60"))
    TRUSTED_PROXY_IPS: Annotated[List[str], NoDecode] = [
        ip.strip()
        for ip in os.getenv("TRUSTED_PROXY_IPS", "127.0.0.1,::1").split(",")
        if ip.strip()
    ]

    @field_validator("TRUSTED_PROXY_IPS", mode="before")
    @classmethod
    def _parse_trusted_proxy_ips(cls, v: Any) -> List[str]:
        if isinstance(v, str):
            return [ip.strip() for ip in v.split(",") if ip.strip()]
        if isinstance(v, list):
            return [str(ip).strip() for ip in v if str(ip).strip()]
        return ["127.0.0.1", "::1"]
    
    # Firebase Configuration
    FIREBASE_PROJECT_ID: str = os.getenv("FIREBASE_PROJECT_ID", "eduflow-d3196")
    FIREBASE_CREDENTIALS_PATH: Optional[str] = os.getenv("FIREBASE_CREDENTIALS_PATH", None)
    
    # Video Upload & Media Storage Settings
    MAX_VIDEO_UPLOAD_SIZE_MB: int = int(os.getenv("MAX_VIDEO_UPLOAD_SIZE_MB", "500"))
    ALLOWED_VIDEO_EXTENSIONS: List[str] = [".mp4", ".webm", ".mov", ".avi"]
    MEDIA_DIR: str = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(__file__))), "media")

    # CORS
    BACKEND_CORS_ORIGINS: List[str] = [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:5174",
        "http://127.0.0.1:5174",
        "http://localhost:5175",
        "http://127.0.0.1:5175",
        "http://localhost:8000",
        "http://127.0.0.1:8000"
    ]

    @model_validator(mode="after")
    def validate_production_security(self) -> "Settings":
        if self.ENVIRONMENT and self.ENVIRONMENT.lower() == "production":
            insecure_secret_defaults = {
                "eduflow-super-secret-jwt-key-2026-affective-ai-closed-loop",
                "eduflow-production-super-secret-jwt-key-2026",
                "secret",
                "changeme",
            }
            secret_clean = (self.SECRET_KEY or "").strip()
            if not secret_clean or secret_clean in insecure_secret_defaults or len(secret_clean) < 32:
                raise ValueError(
                    "Production security violation: Insecure, default, or short (<32 chars) SECRET_KEY is not permitted when ENVIRONMENT=production."
                )
            
            insecure_db_patterns = [
                "localhost:5432/eduflow",
                "eduflow_secure_password_2026",
            ]
            if not self.DATABASE_URL or any(p in self.DATABASE_URL for p in insecure_db_patterns):
                raise ValueError(
                    "Production security violation: Default or missing database credentials/URL are not permitted when ENVIRONMENT=production."
                )

            insecure_zoom_secrets = {
                "eduflow_zoom_sdk_secret_2026",
                "secret",
                "changeme",
            }
            zoom_secret_clean = (self.ZOOM_SDK_SECRET or "").strip()
            if not zoom_secret_clean or zoom_secret_clean in insecure_zoom_secrets or len(zoom_secret_clean) < 16:
                raise ValueError(
                    "Production security violation: Insecure, default, or short (<16 chars) ZOOM_SDK_SECRET is not permitted when ENVIRONMENT=production."
                )

        if self.EMAIL_DEV_OUTBOX_DIR and self.MEDIA_DIR:
            try:
                outbox_real = os.path.realpath(os.path.abspath(self.EMAIL_DEV_OUTBOX_DIR))
                media_real = os.path.realpath(os.path.abspath(self.MEDIA_DIR))
                if os.path.commonpath([outbox_real, media_real]) == media_real:
                    raise ValueError(
                        "Security violation: EMAIL_DEV_OUTBOX_DIR must not be located inside MEDIA_DIR."
                    )
            except ValueError as exc:
                if "Security violation:" in str(exc):
                    raise
        return self

    model_config = SettingsConfigDict(
        case_sensitive=True,
        env_file=env_file_path,
        extra="ignore",
    )

settings = Settings()
