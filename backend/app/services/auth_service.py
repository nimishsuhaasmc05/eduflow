import logging
from datetime import datetime, timedelta, timezone
from typing import Dict, Any, Optional
from sqlalchemy import func
from sqlalchemy.orm import Session
from fastapi import HTTPException, status

from app.models.user import User
from app.schemas.user import UserCreate, UserLogin
from app.core.config import settings
from app.core.security import (
    get_password_hash,
    verify_password,
    create_access_token,
    create_refresh_token,
    decode_token,
    consume_refresh_token,
    generate_verification_token,
    hash_verification_token
)
from app.services.email_service import EmailService

logger = logging.getLogger(__name__)


def _as_utc(dt: datetime) -> datetime:
    """Normalize a naive (SQLite) or aware datetime to UTC-aware."""
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)

def register_user(db: Session, user_in: UserCreate) -> User:
    normalized_email = user_in.email.strip().lower()
    normalized_username = user_in.username.strip()

    if len(user_in.password) < 6:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Password must be at least 6 characters long."
        )

    db_user = db.query(User).filter(func.lower(User.email) == normalized_email).first()
    if db_user:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists."
        )

    db_username = db.query(User).filter(func.lower(User.username) == normalized_username.lower()).first()
    if db_username:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Username is already taken. Please choose another."
        )

    # Security requirement 7: Only allow self-registration for student or teacher.
    # Never allow public registration to grant privileged roles like admin.
    allowed_self_roles = ["student", "teacher"]
    if user_in.role is not None and user_in.role.strip():
        raw_role = user_in.role.strip().lower()
    else:
        try:
            from app.api.v1.admin import _load_admin_settings
            raw_role = str(_load_admin_settings().get("default_user_role", "student")).strip().lower()
        except Exception:
            raw_role = "student"
        if raw_role not in allowed_self_roles:
            raw_role = "student"
    if raw_role not in allowed_self_roles:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot register as {raw_role}. Only student and teacher accounts may be self-registered."
        )
    role = raw_role

    # Generate single-use, secure verification token
    raw_token = generate_verification_token()
    token_hash = hash_verification_token(raw_token)
    expires_at = datetime.now(timezone.utc) + timedelta(hours=settings.EMAIL_VERIFICATION_TOKEN_EXPIRE_HOURS)
    sent_at = datetime.now(timezone.utc)

    user = User(
        email=normalized_email,
        username=normalized_username,
        full_name=user_in.full_name.strip(),
        hashed_password=get_password_hash(user_in.password),
        role=role,
        is_active=True,
        is_verified=False,
        verification_token_hash=token_hash,
        verification_token_expires_at=expires_at,
        verification_sent_at=sent_at
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    # Dispatch verification email (SMTP if configured, safe outbox if dev/test)
    try:
        EmailService.send_verification_email(
            email=user.email,
            full_name=user.full_name,
            token=raw_token
        )
    except Exception as e:
        logger.error("Failed to dispatch verification email during registration: %s", e)

    return user

def authenticate_user(db: Session, login_in: UserLogin):
    normalized_input = login_in.email.strip()
    user = db.query(User).filter(
        (func.lower(User.email) == normalized_input.lower()) |
        (User.username == normalized_input)
    ).first()

    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password."
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="User account has been deactivated. Please contact support."
        )
    if not verify_password(login_in.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password."
        )

    # Security requirement 2: Enforce verification status on backend
    if not user.is_verified:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Email address not verified. Please check your email for the verification link."
        )
    
    access_token = create_access_token(user.id, role=user.role)
    refresh_token = create_refresh_token(user.id, role=user.role, db=db)
    
    return {
        "access_token": access_token,
        "refresh_token": refresh_token,
        "token_type": "bearer",
        "user": user
    }


def verify_email_token(db: Session, token: str) -> Dict[str, Any]:
    if not token or not token.strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Verification token is required."
        )

    token_hash = hash_verification_token(token)
    user = db.query(User).filter(User.verification_token_hash == token_hash).first()

    if not user:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired verification link. Please request a new one."
        )

    if user.verification_token_expires_at and _as_utc(user.verification_token_expires_at) < datetime.now(timezone.utc):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Verification link has expired. Please request a fresh verification link."
        )

    # Mark as verified and invalidate token immediately to prevent reuse (Single-Use requirement)
    user.is_verified = True
    user.verification_token_hash = None
    user.verification_token_expires_at = None
    db.commit()
    db.refresh(user)

    return {
        "message": "Email verified successfully! You can now sign in.",
        "success": True,
        "already_verified": False
    }

def resend_verification_email(db: Session, email: str) -> Dict[str, Any]:
    normalized_email = email.strip().lower()
    
    # Generic safe response to prevent arbitrary account enumeration (Requirement 5)
    generic_msg = "If an account with that email exists and requires verification, a fresh link has been sent."

    user = db.query(User).filter(func.lower(User.email) == normalized_email).first()
    if not user:
        return {"message": generic_msg, "cooldown_seconds": None}

    if user.is_verified:
        return {
            "message": "Your email address is already verified. You can sign in directly.",
            "cooldown_seconds": None
        }

    # Rate limiting on verification email resends (Requirement 5 & 8)
    cooldown = settings.EMAIL_RESEND_COOLDOWN_SECONDS
    if user.verification_sent_at:
        elapsed = (datetime.now(timezone.utc) - _as_utc(user.verification_sent_at)).total_seconds()
        if elapsed < cooldown:
            remaining = int(cooldown - elapsed)
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=f"Please wait {remaining} seconds before requesting another verification email."
            )

    # Generate new token and refresh expiration
    raw_token = generate_verification_token()
    token_hash = hash_verification_token(raw_token)
    expires_at = datetime.now(timezone.utc) + timedelta(hours=settings.EMAIL_VERIFICATION_TOKEN_EXPIRE_HOURS)
    sent_at = datetime.now(timezone.utc)

    user.verification_token_hash = token_hash
    user.verification_token_expires_at = expires_at
    user.verification_sent_at = sent_at
    db.commit()

    try:
        EmailService.send_verification_email(
            email=user.email,
            full_name=user.full_name,
            token=raw_token
        )
    except Exception as e:
        logger.error("Failed to resend verification email: %s", e)

    return {"message": generic_msg, "cooldown_seconds": cooldown}

from app.core.security import verify_firebase_id_token

def verify_firebase_user(db: Session, email: str, id_token: str) -> Dict[str, Any]:
    """
    Validates a Firebase ID token and synchronizes user verification status in PostgreSQL.
    Cryptographically verifies the id_token, ensures the token contains a matching email
    with email_verified == True, and issues JWT tokens for the verified session.
    """
    normalized_email = email.strip().lower()

    if not id_token or not isinstance(id_token, str) or not id_token.strip():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Firebase ID token is required.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    claims = verify_firebase_id_token(id_token.strip())
    if not claims:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired Firebase ID token.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    token_email = claims.get("email")
    if not token_email or not isinstance(token_email, str) or token_email.strip().lower() != normalized_email:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Firebase ID token email does not match requested account.",
        )

    if claims.get("email_verified") is not True:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Firebase reports this email address is not yet verified. Please click the link in your email.",
        )

    user = db.query(User).filter(func.lower(User.email) == normalized_email).first()
    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No account found with this email address.",
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="User account has been deactivated. Please contact support.",
        )

    user.is_verified = True
    user.verification_token_hash = None
    user.verification_token_expires_at = None
    db.commit()
    db.refresh(user)

    access_token = create_access_token(user.id, role=user.role)
    refresh_token = create_refresh_token(user.id, role=user.role, db=db)

    return {
        "access_token": access_token,
        "refresh_token": refresh_token,
        "token_type": "bearer",
        "user": user
    }


def refresh_access_token(db: Session, refresh_token: str) -> Dict[str, Any]:
    """Validate a refresh token and issue rotated access/refresh tokens using the DB user's current role."""
    if not refresh_token or not refresh_token.strip():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired refresh token.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    payload = decode_token(refresh_token.strip())
    if payload is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired refresh token.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if payload.get("type") != "refresh":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token type. A refresh token is required.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    subject = payload.get("sub")
    if subject is None or not str(subject).isdigit():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid refresh token subject.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    user = db.query(User).filter(User.id == int(subject)).first()
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User not found.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User account has been deactivated.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if not consume_refresh_token(
        jti=payload.get("jti"),
        user_id=user.id,
        iat=payload.get("iat"),
        exp=payload.get("exp"),
        db=db,
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh token has been revoked or already used.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    # Always preserve authoritative role from DB, never trust role claims from token payload
    new_access_token = create_access_token(user.id, role=user.role)
    new_refresh_token = create_refresh_token(user.id, role=user.role, db=db)

    return {
        "access_token": new_access_token,
        "refresh_token": new_refresh_token,
        "token_type": "bearer",
    }

