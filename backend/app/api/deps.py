from typing import Optional
from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.core.security import decode_token, verify_firebase_id_token, decode_firebase_token
from app.models.user import User
from sqlalchemy import func

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/v1/auth/login")
oauth2_scheme_optional = OAuth2PasswordBearer(tokenUrl="/api/v1/auth/login", auto_error=False)

def _resolve_user_from_token(db: Session, token: str) -> Optional[User]:
    payload = decode_token(token)
    is_firebase_token = False
    if payload is None:
        payload = verify_firebase_id_token(token)
        if payload is not None:
            is_firebase_token = True

    if payload is None:
        return None
    if not is_firebase_token and payload.get("type") != "access":
        return None

    user_id = payload.get("sub") or payload.get("user_id")
    email = payload.get("email")

    if user_id is None and email is None:
        return None

    user = None
    if user_id and str(user_id).isdigit():
        user = db.query(User).filter(User.id == int(user_id)).first()
    elif email:
        user = db.query(User).filter(func.lower(User.email) == str(email).lower()).first()
    elif user_id:
        user = db.query(User).filter(func.lower(User.email) == str(user_id).lower()).first()

    if user is None or not user.is_active:
        return None

    if is_firebase_token and payload.get("email_verified") is True and not user.is_verified:
        user.is_verified = True
        db.commit()
        db.refresh(user)
    elif is_firebase_token and not user.is_verified:
        return None

    return user

def get_optional_current_user(
    db: Session = Depends(get_db),
    token: Optional[str] = Depends(oauth2_scheme_optional),
) -> Optional[User]:
    if not token:
        return None
    return _resolve_user_from_token(db, token)

def get_current_user(db: Session = Depends(get_db), token: str = Depends(oauth2_scheme)) -> User:
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    payload = decode_token(token)
    is_firebase_token = False
    if payload is None:
        payload = verify_firebase_id_token(token)
        if payload is not None:
            is_firebase_token = True

    if payload is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token invalid or expired",
            headers={"WWW-Authenticate": "Bearer"},
        )
    if not is_firebase_token and payload.get("type") != "access":
        raise credentials_exception
    
    user_id = payload.get("sub") or payload.get("user_id")
    email = payload.get("email")

    if user_id is None and email is None:
        raise credentials_exception
    
    user = None
    if user_id and str(user_id).isdigit():
        user = db.query(User).filter(User.id == int(user_id)).first()
    elif email:
        user = db.query(User).filter(func.lower(User.email) == str(email).lower()).first()
    elif user_id:
        user = db.query(User).filter(func.lower(User.email) == str(user_id).lower()).first()

    if user is None:
        raise credentials_exception
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="User account has been deactivated."
        )

    # Sync verification if Firebase ID token confirms email_verified
    if is_firebase_token and payload.get("email_verified") is True and not user.is_verified:
        user.is_verified = True
        db.commit()
        db.refresh(user)
    elif is_firebase_token and not user.is_verified:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Email address not verified. Please verify your email before accessing this resource."
        )
    elif is_firebase_token and not user.is_verified:
        return None

    return user
