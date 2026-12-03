"""Pydantic schemas for student personal calendar & reminders."""
from datetime import date, datetime
import re
from typing import Optional
from pydantic import BaseModel, ConfigDict, Field, field_validator

_TIME_RE = re.compile(r"^(?:[01]\d|2[0-3]):[0-5]\d$")


def _validate_title(value: str) -> str:
    cleaned = value.strip()
    if not cleaned:
        raise ValueError("Title cannot be empty or whitespace")
    if len(cleaned) > 120:
        raise ValueError("Title must be 120 characters or fewer")
    return cleaned


def _validate_time(value: str) -> str:
    cleaned = value.strip()
    if not _TIME_RE.match(cleaned):
        raise ValueError("event_time must be in HH:MM 24-hour format (00:00 to 23:59)")
    return cleaned


def _validate_description(value: Optional[str]) -> Optional[str]:
    if value is None:
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    if len(cleaned) > 500:
        raise ValueError("Description must be 500 characters or fewer")
    return cleaned


class CalendarEventCreate(BaseModel):
    """Payload for creating a student calendar event."""

    title: str = Field(..., min_length=1, max_length=120)
    event_date: date
    event_time: str = Field(..., min_length=5, max_length=5)
    description: Optional[str] = Field(default=None, max_length=500)

    @field_validator("title")
    @classmethod
    def check_title(cls, v: str) -> str:
        return _validate_title(v)

    @field_validator("event_time")
    @classmethod
    def check_time(cls, v: str) -> str:
        return _validate_time(v)

    @field_validator("description")
    @classmethod
    def check_description(cls, v: Optional[str]) -> Optional[str]:
        return _validate_description(v)


class CalendarEventUpdate(BaseModel):
    """Payload for updating a student calendar event."""

    title: Optional[str] = Field(default=None, min_length=1, max_length=120)
    event_date: Optional[date] = None
    event_time: Optional[str] = Field(default=None, min_length=5, max_length=5)
    description: Optional[str] = Field(default=None, max_length=500)

    @field_validator("title")
    @classmethod
    def check_title(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        return _validate_title(v)

    @field_validator("event_time")
    @classmethod
    def check_time(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        return _validate_time(v)

    @field_validator("description")
    @classmethod
    def check_description(cls, v: Optional[str]) -> Optional[str]:
        return _validate_description(v)


class CalendarEventOut(BaseModel):
    """Serialized student calendar event."""

    id: int
    student_id: int
    title: str
    event_date: date
    event_time: str
    description: Optional[str] = None
    reminded_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)
