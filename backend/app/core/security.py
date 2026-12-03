from datetime import datetime, timedelta, timezone
from typing import Any, Union, Optional
import hashlib
import hmac
import secrets
import threading
from jose import jwt, JWTError
import bcrypt
from sqlalchemy.exc import IntegrityError, OperationalError, ProgrammingError
from sqlalchemy.orm import Session
from app.core.config import settings

def verify_password(plain_password: str, hashed_password: str) -> bool:
    try:
        return bcrypt.checkpw(plain_password.encode('utf-8')[:72], hashed_password.encode('utf-8'))
    except Exception:
        return False

def get_password_hash(password: str) -> str:
    pwd_bytes = password.encode('utf-8')[:72]
    salt = bcrypt.gensalt()
    return bcrypt.hashpw(pwd_bytes, salt).decode('utf-8')

def create_access_token(subject: Union[str, Any], role: str, expires_delta: Optional[timedelta] = None) -> str:
    now = datetime.now(timezone.utc)
    if expires_delta:
        expire = now + expires_delta
    else:
        expire = now + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    
    to_encode = {
        "exp": expire,
        "iat": now.timestamp(),
        "sub": str(subject),
        "role": role,
        "type": "access",
        "jti": secrets.token_urlsafe(16),
    }
    encoded_jwt = jwt.encode(to_encode, settings.SECRET_KEY, algorithm=settings.ALGORITHM)
    return encoded_jwt

def create_refresh_token(subject: Union[str, Any], role: str, db: Optional[Session] = None) -> str:
    now = datetime.now(timezone.utc)
    expire = now + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS)
    iat_ts = now.timestamp()
    with _REVOKED_REFRESH_LOCK:
        revoked_before = _REVOKED_USER_BEFORE.get(str(subject))
        if revoked_before is None and db is not None:
            revoked_before = _get_db_revoked_before(db, subject)
            if revoked_before is not None:
                _REVOKED_USER_BEFORE[str(subject)] = revoked_before
        if revoked_before is not None and iat_ts <= revoked_before:
            iat_ts = revoked_before + 0.001
    to_encode = {
        "exp": expire,
        "iat": iat_ts,
        "sub": str(subject),
        "role": role,
        "type": "refresh",
        "jti": secrets.token_urlsafe(16),
    }
    encoded_jwt = jwt.encode(to_encode, settings.SECRET_KEY, algorithm=settings.ALGORITHM)
    return encoded_jwt

def decode_token(token: str) -> Optional[dict]:
    try:
        payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
        return payload
    except JWTError:
        return None

def generate_verification_token() -> str:
    return secrets.token_urlsafe(32)

def hash_verification_token(token: str) -> str:
    return hashlib.sha256(token.strip().encode("utf-8")).hexdigest()


# Single-use password reset token tracking (keyed by jti -> expiration unix timestamp)
_USED_RESET_TOKEN_LOCK = threading.Lock()
_USED_RESET_TOKEN_JTIS: dict[str, float] = {}

# Thread-safe in-memory refresh token rotation & session revocation tracking
_REVOKED_REFRESH_LOCK = threading.Lock()
_REVOKED_REFRESH_JTIS: dict[str, float] = {}
_REVOKED_USER_BEFORE: dict[str, float] = {}


def _parse_int_user_id(user_id: Optional[Union[int, str]]) -> Optional[int]:
    if user_id is None or isinstance(user_id, bool):
        return None
    if isinstance(user_id, int):
        return user_id
    s = str(user_id).strip()
    return int(s) if s.isdigit() else None


def _get_db_revoked_before(db: Session, user_id: Union[int, str]) -> Optional[float]:
    uid = _parse_int_user_id(user_id)
    if uid is None:
        return None
    from app.models.refresh_session import RevokedUserSession

    try:
        row = db.query(RevokedUserSession).filter(RevokedUserSession.user_id == uid).first()
    except (ProgrammingError, OperationalError):
        db.rollback()
        return None
    return float(row.revoked_before_ts) if row is not None else None


def _prune_revoked_refresh_tokens(now_ts: float) -> None:
    expired = [jti for jti, exp_ts in _REVOKED_REFRESH_JTIS.items() if exp_ts <= now_ts]
    for jti in expired:
        _REVOKED_REFRESH_JTIS.pop(jti, None)


def revoke_refresh_token(
    jti: str,
    exp: Optional[Union[int, float]] = None,
    user_id: Optional[Union[int, str]] = None,
    db: Optional[Session] = None,
) -> None:
    """Mark a refresh token JTI as revoked until its expiration timestamp (persisted if db is provided)."""
    if not jti:
        return
    now_ts = datetime.now(timezone.utc).timestamp()
    exp_ts = float(exp) if exp else (now_ts + settings.REFRESH_TOKEN_EXPIRE_DAYS * 86400)
    with _REVOKED_REFRESH_LOCK:
        _prune_revoked_refresh_tokens(now_ts)
        _REVOKED_REFRESH_JTIS[jti] = exp_ts
        if db is not None:
            from app.models.refresh_session import RevokedRefreshToken

            try:
                db.query(RevokedRefreshToken).filter(
                    RevokedRefreshToken.expires_at_ts <= now_ts
                ).delete(synchronize_session=False)
                existing = db.query(RevokedRefreshToken).filter(RevokedRefreshToken.jti == jti).first()
                if existing is None:
                    db.add(
                        RevokedRefreshToken(
                            jti=jti,
                            user_id=_parse_int_user_id(user_id),
                            expires_at_ts=exp_ts,
                        )
                    )
                    try:
                        db.commit()
                    except IntegrityError:
                        db.rollback()
                else:
                    db.commit()
            except (ProgrammingError, OperationalError):
                db.rollback()


def revoke_user_refresh_tokens_before(
    user_id: Union[int, str],
    before_ts: Optional[float] = None,
    db: Optional[Session] = None,
) -> float:
    """Revoke all refresh tokens for `user_id` issued at or before `before_ts` (persisted if db is provided)."""
    ts = float(before_ts) if before_ts is not None else datetime.now(timezone.utc).timestamp()
    key = str(user_id)
    with _REVOKED_REFRESH_LOCK:
        existing = _REVOKED_USER_BEFORE.get(key)
        if existing is not None and existing >= ts:
            ts = existing
        if db is not None:
            uid = _parse_int_user_id(user_id)
            if uid is not None:
                from app.models.refresh_session import RevokedUserSession

                try:
                    row = db.query(RevokedUserSession).filter(RevokedUserSession.user_id == uid).first()
                    if row is not None:
                        if row.revoked_before_ts >= ts:
                            ts = float(row.revoked_before_ts)
                        else:
                            row.revoked_before_ts = ts
                            row.updated_at = datetime.now(timezone.utc)
                        db.commit()
                    else:
                        db.add(
                            RevokedUserSession(
                                user_id=uid,
                                revoked_before_ts=ts,
                                updated_at=datetime.now(timezone.utc),
                            )
                        )
                        try:
                            db.commit()
                        except IntegrityError:
                            db.rollback()
                            row = db.query(RevokedUserSession).filter(RevokedUserSession.user_id == uid).first()
                            if row is not None:
                                if row.revoked_before_ts >= ts:
                                    ts = float(row.revoked_before_ts)
                                else:
                                    row.revoked_before_ts = ts
                                    row.updated_at = datetime.now(timezone.utc)
                                db.commit()
                except (ProgrammingError, OperationalError):
                    db.rollback()
        _REVOKED_USER_BEFORE[key] = ts
    return ts


def is_refresh_token_revoked(
    jti: Optional[str],
    user_id: Union[int, str],
    iat: Optional[Union[int, float]],
    db: Optional[Session] = None,
) -> bool:
    """Return True if the refresh token JTI is revoked or was issued before user-level revocation."""
    now_ts = datetime.now(timezone.utc).timestamp()
    key = str(user_id)
    with _REVOKED_REFRESH_LOCK:
        _prune_revoked_refresh_tokens(now_ts)
        if jti and jti in _REVOKED_REFRESH_JTIS:
            return True
        revoked_before = _REVOKED_USER_BEFORE.get(key)
        if revoked_before is not None and (iat is None or float(iat) <= revoked_before):
            return True
        if db is not None:
            db_revoked_before = _get_db_revoked_before(db, user_id)
            if db_revoked_before is not None:
                _REVOKED_USER_BEFORE[key] = max(db_revoked_before, _REVOKED_USER_BEFORE.get(key, 0.0))
                if iat is None or float(iat) <= db_revoked_before:
                    return True
            if jti:
                from app.models.refresh_session import RevokedRefreshToken

                try:
                    row = db.query(RevokedRefreshToken).filter(RevokedRefreshToken.jti == jti).first()
                except (ProgrammingError, OperationalError):
                    db.rollback()
                    row = None
                if row is not None:
                    _REVOKED_REFRESH_JTIS[jti] = float(row.expires_at_ts)
                    return True
        return False


def consume_refresh_token(
    jti: Optional[str],
    user_id: Union[int, str],
    iat: Optional[Union[int, float]],
    exp: Optional[Union[int, float]] = None,
    db: Optional[Session] = None,
) -> bool:
    """
    Atomically validate and consume a refresh token for single-use rotation.
    Backward-compatible: tokens without a prior DB record are accepted unless their JTI is
    revoked/consumed or `iat <= revoked_before`.
    Returns True if the token was valid and has now been marked used; False if already revoked.
    """
    now_ts = datetime.now(timezone.utc).timestamp()
    exp_ts = float(exp) if exp else (now_ts + settings.REFRESH_TOKEN_EXPIRE_DAYS * 86400)
    key = str(user_id)
    with _REVOKED_REFRESH_LOCK:
        _prune_revoked_refresh_tokens(now_ts)
        revoked_before = _REVOKED_USER_BEFORE.get(key)
        if revoked_before is not None and (iat is None or float(iat) <= revoked_before):
            return False
        if jti and jti in _REVOKED_REFRESH_JTIS:
            return False
        if db is not None:
            db_revoked_before = _get_db_revoked_before(db, user_id)
            if db_revoked_before is not None:
                _REVOKED_USER_BEFORE[key] = max(db_revoked_before, _REVOKED_USER_BEFORE.get(key, 0.0))
                if iat is None or float(iat) <= db_revoked_before:
                    return False
            if jti:
                from app.models.refresh_session import RevokedRefreshToken

                try:
                    # Clean up expired DB entries opportunistically
                    db.query(RevokedRefreshToken).filter(
                        RevokedRefreshToken.expires_at_ts <= now_ts
                    ).delete(synchronize_session=False)
                    db.add(
                        RevokedRefreshToken(
                            jti=jti,
                            user_id=_parse_int_user_id(user_id),
                            expires_at_ts=exp_ts,
                        )
                    )
                    try:
                        db.commit()
                    except IntegrityError:
                        db.rollback()
                        _REVOKED_REFRESH_JTIS[jti] = exp_ts
                        return False
                except (ProgrammingError, OperationalError):
                    db.rollback()
        if jti:
            _REVOKED_REFRESH_JTIS[jti] = exp_ts
        return True


def reset_token_revocation_state() -> None:
    """Clear in-memory token revocation state (intended for test isolation)."""
    with _REVOKED_REFRESH_LOCK:
        _REVOKED_REFRESH_JTIS.clear()
        _REVOKED_USER_BEFORE.clear()
    with _USED_RESET_TOKEN_LOCK:
        _USED_RESET_TOKEN_JTIS.clear()


def password_reset_fingerprint(hashed_password: str) -> str:
    """Short cryptographic fingerprint of the user's current password hash."""
    return hashlib.sha256((hashed_password or "").encode("utf-8")).hexdigest()[:16]


def create_password_reset_token(
    user_id: Union[int, str],
    hashed_password: str,
    expires_delta: Optional[timedelta] = None,
) -> str:
    """Create a short-lived, single-use signed JWT for password reset."""
    now = datetime.now(timezone.utc)
    expire = now + (expires_delta or timedelta(minutes=settings.PASSWORD_RESET_TOKEN_EXPIRE_MINUTES))
    to_encode = {
        "exp": expire,
        "iat": now,
        "sub": str(user_id),
        "type": "password_reset",
        "jti": secrets.token_urlsafe(16),
        "pw_fp": password_reset_fingerprint(hashed_password),
    }
    return jwt.encode(to_encode, settings.SECRET_KEY, algorithm=settings.ALGORITHM)


def verify_password_reset_fingerprint(token_fp: Optional[str], hashed_password: str) -> bool:
    if not token_fp or not isinstance(token_fp, str):
        return False
    expected = password_reset_fingerprint(hashed_password)
    return hmac.compare_digest(token_fp, expected)


def _prune_used_reset_tokens(now_ts: float) -> None:
    expired = [jti for jti, exp_ts in _USED_RESET_TOKEN_JTIS.items() if exp_ts <= now_ts]
    for jti in expired:
        _USED_RESET_TOKEN_JTIS.pop(jti, None)


def is_password_reset_token_used(jti: Optional[str]) -> bool:
    if not jti:
        return True
    now_ts = datetime.now(timezone.utc).timestamp()
    with _USED_RESET_TOKEN_LOCK:
        _prune_used_reset_tokens(now_ts)
        return jti in _USED_RESET_TOKEN_JTIS


def mark_password_reset_token_used(jti: str, exp: Optional[Union[int, float]] = None) -> None:
    now_ts = datetime.now(timezone.utc).timestamp()
    exp_ts = float(exp) if exp else (now_ts + settings.PASSWORD_RESET_TOKEN_EXPIRE_MINUTES * 60)
    with _USED_RESET_TOKEN_LOCK:
        _prune_used_reset_tokens(now_ts)
        _USED_RESET_TOKEN_JTIS[jti] = exp_ts

import os
import time
import logging
import requests

try:
    import firebase_admin
    from firebase_admin import auth as firebase_auth, credentials
except ImportError:
    firebase_admin = None
    firebase_auth = None
    credentials = None

logger = logging.getLogger(__name__)

# In-memory certificate cache for Google public x509 certs with bounded timeout
_GOOGLE_CERTS_CACHE: dict = {"certs": {}, "expires_at": 0.0}

def get_google_public_certs() -> dict:
    """
    Retrieves Google's public x509 certificates used to verify Firebase ID tokens.
    Implements in-memory caching respecting Cache-Control max-age, and enforces
    strict bounded timeouts (1.5s connect, 2.5s read) to prevent hangs.
    """
    now = time.time()
    if _GOOGLE_CERTS_CACHE["certs"] and now < _GOOGLE_CERTS_CACHE["expires_at"]:
        return _GOOGLE_CERTS_CACHE["certs"]

    url = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com"
    try:
        resp = requests.get(url, timeout=(1.5, 2.5))
        if resp.status_code == 200:
            certs = resp.json()
            cache_ctrl = resp.headers.get("Cache-Control", "")
            max_age = 3600
            for part in cache_ctrl.split(","):
                if "max-age=" in part:
                    try:
                        max_age = int(part.split("max-age=")[1].strip())
                    except ValueError:
                        pass
            _GOOGLE_CERTS_CACHE["certs"] = certs
            _GOOGLE_CERTS_CACHE["expires_at"] = now + max(60, max_age)
            return certs
    except Exception as e:
        logger.debug("Google public cert fetch note: %s", type(e).__name__)
        return _GOOGLE_CERTS_CACHE.get("certs", {})
    return {}

def get_firebase_admin_app():
    """
    Initializes or retrieves the shared Firebase Admin app instance.
    Only attempts initialization if FIREBASE_CREDENTIALS_PATH is configured and exists.
    """
    if firebase_admin is None:
        return None

    if not firebase_admin._apps:
        cred_path = getattr(settings, "FIREBASE_CREDENTIALS_PATH", None)
        project_id = getattr(settings, "FIREBASE_PROJECT_ID", "eduflow-d3196")
        if cred_path and os.path.exists(cred_path):
            cred = credentials.Certificate(cred_path)
            return firebase_admin.initialize_app(cred, options={"projectId": project_id})
        else:
            return None
    return firebase_admin.get_app()

def verify_firebase_id_token(token: str) -> Optional[dict]:
    """
    Cryptographically verifies a Firebase ID token.
    1. Fast rejection for non-JWT, malformed, or local HS256 tokens (0ms, no network).
    2. Validates unverified header has RS256 algorithm and a key id (kid).
    3. Validates unverified issuer claims match securetoken.google.com and project_id.
    4. Retrieves verified Google public certs with bounded connection/read timeouts and caching.
    5. Cryptographically verifies signature, audience, issuer, and expiration.
    6. Never accepts unverified or expired tokens when external verification fails.
    """
    if not token or not isinstance(token, str):
        return None

    # Fast header check
    try:
        header = jwt.get_unverified_header(token)
    except Exception:
        return None

    # If algorithm is HS256, it is an EduFlow local token, NOT a Firebase token
    if header.get("alg") != "RS256":
        return None

    kid = header.get("kid")
    if not kid:
        return None

    # Fast claims check
    try:
        unverified_claims = jwt.get_unverified_claims(token)
    except Exception:
        return None

    project_id = getattr(settings, "FIREBASE_PROJECT_ID", "eduflow-d3196")
    aud = unverified_claims.get("aud", "")
    valid_audiences = [project_id, "eduflow-d3196", "edu-flow-app"]
    if not aud or aud not in valid_audiences:
        return None

    iss = unverified_claims.get("iss", "")
    if iss != f"https://securetoken.google.com/{aud}":
        return None

    exp = unverified_claims.get("exp")
    if not exp or datetime.fromtimestamp(exp, tz=timezone.utc) < datetime.now(timezone.utc):
        return None

    # Cryptographic verification via Firebase Admin SDK if credentials exist
    admin_app = get_firebase_admin_app()
    if admin_app and firebase_auth:
        try:
            return firebase_auth.verify_id_token(token, app=admin_app, check_revoked=False)
        except Exception as e:
            logger.debug("Firebase Admin SDK verification failed: %s", type(e).__name__)
            return None

    # Cryptographic verification using cached Google public x509 certificates
    certs = get_google_public_certs()
    cert_pem = certs.get(kid)
    if not cert_pem:
        logger.debug("Public certificate for kid %s not found or fetch timed out.", kid)
        return None

    try:
        claims = jwt.decode(
            token,
            cert_pem,
            algorithms=["RS256"],
            audience=aud,
            issuer=iss
        )
        return claims
    except JWTError as e:
        logger.debug("JWT RS256 signature verification failed: %s", type(e).__name__)
        return None

def decode_firebase_token(token: str) -> Optional[dict]:
    """
    Deprecated: Delegate to verify_firebase_id_token to guarantee cryptographic signature check.
    Unverified claims are never accepted.
    """
    return verify_firebase_id_token(token)
