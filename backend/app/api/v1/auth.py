import logging
from typing import Optional
from fastapi import APIRouter, Body, Depends, HTTPException, status
from fastapi.security import OAuth2PasswordRequestForm
from pydantic import BaseModel
from sqlalchemy import func
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.core.security import (
    create_password_reset_token,
    decode_token,
    get_password_hash,
    is_password_reset_token_used,
    mark_password_reset_token_used,
    revoke_refresh_token,
    revoke_user_refresh_tokens_before,
    verify_password_reset_fingerprint,
)
from app.schemas.user import (
    UserCreate, UserLogin, UserResponse, Token,
    RefreshTokenRequest, RefreshTokenResponse,
    VerifyEmailRequest, VerifyEmailResponse,
    ResendVerificationRequest, ResendVerificationResponse,
    FirebaseVerifyRequest,
    ForgotPasswordRequest, ForgotPasswordResponse,
    ResetPasswordRequest, ResetPasswordResponse,
)
from app.services.auth_service import (
    register_user, authenticate_user, refresh_access_token,
    verify_email_token, resend_verification_email,
    verify_firebase_user
)
from app.services.email_service import EmailService
from app.services.rate_limit import rate_limit_dependency
from app.api.deps import get_current_user
from app.models.user import User

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/auth", tags=["Authentication"])

_auth_rate_limit = rate_limit_dependency(
    scope="auth",
    limit_attr="RATE_LIMIT_AUTH_REQUESTS",
    window_attr="RATE_LIMIT_AUTH_WINDOW_SECONDS",
)

@router.post("/register", response_model=UserResponse, status_code=status.HTTP_201_CREATED, dependencies=[Depends(_auth_rate_limit)])
def register(user_in: UserCreate, db: Session = Depends(get_db)):
    return register_user(db, user_in)

@router.post("/login", response_model=Token, dependencies=[Depends(_auth_rate_limit)])
def login(login_in: UserLogin, db: Session = Depends(get_db)):
    return authenticate_user(db, login_in)

@router.post("/token", response_model=Token, dependencies=[Depends(_auth_rate_limit)])
def login_for_access_token(form_data: OAuth2PasswordRequestForm = Depends(), db: Session = Depends(get_db)):
    login_in = UserLogin(email=form_data.username.strip().lower() if form_data.username else "", password=form_data.password)
    return authenticate_user(db, login_in)

@router.post("/refresh", response_model=RefreshTokenResponse, dependencies=[Depends(_auth_rate_limit)])
def refresh_token(req: RefreshTokenRequest, db: Session = Depends(get_db)):
    return refresh_access_token(db, req.refresh_token)

@router.post("/verify-email", response_model=VerifyEmailResponse, dependencies=[Depends(_auth_rate_limit)])
def verify_email(req: VerifyEmailRequest, db: Session = Depends(get_db)):
    return verify_email_token(db, req.token)

@router.post("/verify-firebase", response_model=Token, dependencies=[Depends(_auth_rate_limit)])
def verify_firebase(req: FirebaseVerifyRequest, db: Session = Depends(get_db)):
    return verify_firebase_user(db, req.email, req.id_token)

@router.post("/resend-verification", response_model=ResendVerificationResponse, dependencies=[Depends(_auth_rate_limit)])
def resend_verification(req: ResendVerificationRequest, db: Session = Depends(get_db)):
    return resend_verification_email(db, req.email)

@router.post("/forgot-password", response_model=ForgotPasswordResponse, dependencies=[Depends(_auth_rate_limit)])
def forgot_password(req: ForgotPasswordRequest, db: Session = Depends(get_db)):
    generic_message = "If an account with that email exists, a password reset link has been sent."
    normalized_email = req.email.strip().lower()
    user = db.query(User).filter(func.lower(User.email) == normalized_email).first()
    if user and user.is_active:
        raw_token = create_password_reset_token(user.id, user.hashed_password)
        try:
            EmailService.send_password_reset_email(
                email=user.email,
                full_name=user.full_name,
                token=raw_token,
            )
        except Exception as exc:
            logger.error("Failed to dispatch password reset email: %s", exc)
    return {"message": generic_message}

@router.post("/reset-password", response_model=ResetPasswordResponse, dependencies=[Depends(_auth_rate_limit)])
def reset_password(req: ResetPasswordRequest, db: Session = Depends(get_db)):
    token = (req.token or "").strip()
    if not token:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired password reset token.",
        )

    if len(req.new_password or "") < 6:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Password must be at least 6 characters long.",
        )

    payload = decode_token(token)
    if not payload or payload.get("type") != "password_reset":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired password reset token.",
        )

    jti = payload.get("jti")
    sub = payload.get("sub")
    pw_fp = payload.get("pw_fp")
    if not jti or not sub or is_password_reset_token_used(jti):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired password reset token.",
        )

    try:
        user_id = int(sub)
    except (TypeError, ValueError):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired password reset token.",
        )

    user = db.query(User).filter(User.id == user_id).first()
    if not user or not user.is_active or not verify_password_reset_fingerprint(pw_fp, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired password reset token.",
        )

    user.hashed_password = get_password_hash(req.new_password)
    db.commit()
    mark_password_reset_token_used(jti, payload.get("exp"))
    revoke_user_refresh_tokens_before(user.id, db=db)

    return {
        "message": "Password has been reset successfully. You can now sign in with your new password.",
        "success": True,
    }


class LogoutRequest(BaseModel):
    refresh_token: Optional[str] = None


class LogoutResponse(BaseModel):
    message: str
    success: bool = True


@router.post("/logout", response_model=LogoutResponse, dependencies=[Depends(_auth_rate_limit)])
def logout(
    req: Optional[LogoutRequest] = Body(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    revoke_user_refresh_tokens_before(current_user.id, db=db)
    if req and req.refresh_token:
        payload = decode_token(req.refresh_token.strip())
        if (
            payload
            and payload.get("type") == "refresh"
            and str(payload.get("sub")) == str(current_user.id)
            and payload.get("jti")
        ):
            revoke_refresh_token(
                payload["jti"],
                payload.get("exp"),
                user_id=current_user.id,
                db=db,
            )
    return {"message": "Logged out successfully.", "success": True}

@router.get("/me", response_model=UserResponse)
def get_me(current_user: User = Depends(get_current_user)):
    return current_user
