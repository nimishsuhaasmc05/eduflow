from typing import Optional
from pydantic import BaseModel, ConfigDict, EmailStr, Field
from datetime import datetime

class UserBase(BaseModel):
    email: EmailStr
    username: str
    full_name: str
    role: str = "student"
    avatar_url: Optional[str] = None

class UserCreate(UserBase):
    password: str
    role: Optional[str] = None

class UserLogin(BaseModel):
    email: str
    password: str

class UserResponse(UserBase):
    id: int
    is_active: bool
    is_verified: bool = False
    created_at: datetime
    learning_style: str
    cognitive_pace: str
    total_xp: int
    streak_days: int
    avg_attention_score: float
    verification_url: Optional[str] = None
    email_delivered: Optional[bool] = None
    delivery_method: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)

class Token(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    user: Optional[UserResponse] = None

class RefreshTokenRequest(BaseModel):
    refresh_token: str

class RefreshTokenResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"

class VerifyEmailRequest(BaseModel):
    token: str

class VerifyEmailResponse(BaseModel):
    message: str
    success: bool = True
    already_verified: bool = False

class ResendVerificationRequest(BaseModel):
    email: EmailStr

class ResendVerificationResponse(BaseModel):
    message: str
    cooldown_seconds: Optional[int] = None
    verification_url: Optional[str] = None
    email_delivered: Optional[bool] = None
    delivery_method: Optional[str] = None

class FirebaseVerifyRequest(BaseModel):
    email: EmailStr
    id_token: str = Field(..., min_length=1)


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ForgotPasswordResponse(BaseModel):
    message: str


class ResetPasswordRequest(BaseModel):
    token: str
    new_password: str


class ResetPasswordResponse(BaseModel):
    message: str
    success: bool = True

