"""Student personal calendar & reminder endpoints."""
import calendar as py_calendar
from datetime import date, datetime, timedelta, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import and_, or_
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.rbac import allow_student
from app.models.student_calendar import StudentCalendarEvent
from app.models.user import User
from app.schemas.calendar import CalendarEventCreate, CalendarEventOut, CalendarEventUpdate

router = APIRouter(prefix="/calendar", tags=["Student Calendar & Reminders"])


def _current_local_dt(tz_offset_minutes: int) -> datetime:
    """Return naive wall-clock datetime adjusted by client timezone offset."""
    return datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(minutes=tz_offset_minutes)


def _get_owned_event(db: Session, event_id: int, user_id: int) -> StudentCalendarEvent:
    """Fetch a calendar event by ID and enforce strict student ownership."""
    event = db.query(StudentCalendarEvent).filter(StudentCalendarEvent.id == event_id).first()
    if event is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Calendar event not found",
        )
    if event.student_id != user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Not authorized to access this calendar event",
        )
    return event


@router.get("/events", response_model=List[CalendarEventOut])
def list_calendar_events(
    month: Optional[str] = Query(default=None, pattern=r"^\d{4}-(0[1-9]|1[0-2])$"),
    db: Session = Depends(get_db),
    current_user: User = Depends(allow_student),
):
    """List authenticated student's calendar events, optionally filtered by YYYY-MM."""
    query = db.query(StudentCalendarEvent).filter(StudentCalendarEvent.student_id == current_user.id)

    if month:
        year_str, month_str = month.split("-")
        year_num, month_num = int(year_str), int(month_str)
        last_day = py_calendar.monthrange(year_num, month_num)[1]
        start_date = date(year_num, month_num, 1)
        end_date = date(year_num, month_num, last_day)
        query = query.filter(
            StudentCalendarEvent.event_date >= start_date,
            StudentCalendarEvent.event_date <= end_date,
        )

    return query.order_by(
        StudentCalendarEvent.event_date.asc(),
        StudentCalendarEvent.event_time.asc(),
        StudentCalendarEvent.id.asc(),
    ).all()


@router.get("/events/upcoming", response_model=List[CalendarEventOut])
def list_upcoming_events(
    limit: int = Query(default=20, ge=1, le=100),
    tz_offset_minutes: int = Query(default=0, ge=-720, le=840),
    db: Session = Depends(get_db),
    current_user: User = Depends(allow_student),
):
    """List upcoming calendar events for the authenticated student."""
    now_local = _current_local_dt(tz_offset_minutes)
    today = now_local.date()
    now_time = now_local.strftime("%H:%M")

    return (
        db.query(StudentCalendarEvent)
        .filter(
            StudentCalendarEvent.student_id == current_user.id,
            or_(
                StudentCalendarEvent.event_date > today,
                and_(
                    StudentCalendarEvent.event_date == today,
                    StudentCalendarEvent.event_time >= now_time,
                ),
            ),
        )
        .order_by(
            StudentCalendarEvent.event_date.asc(),
            StudentCalendarEvent.event_time.asc(),
            StudentCalendarEvent.id.asc(),
        )
        .limit(limit)
        .all()
    )


@router.post("/events", response_model=CalendarEventOut, status_code=status.HTTP_201_CREATED)
def create_calendar_event(
    payload: CalendarEventCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(allow_student),
):
    """Create a new personal calendar event bound to the authenticated student."""
    now_utc = datetime.now(timezone.utc)
    event = StudentCalendarEvent(
        student_id=current_user.id,
        title=payload.title,
        event_date=payload.event_date,
        event_time=payload.event_time,
        description=payload.description,
        reminded_at=None,
        created_at=now_utc,
        updated_at=now_utc,
    )
    db.add(event)
    db.commit()
    db.refresh(event)
    return event


@router.patch("/events/{event_id}", response_model=CalendarEventOut)
def update_calendar_event(
    event_id: int,
    payload: CalendarEventUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(allow_student),
):
    """Update an owned calendar event. Resets reminded_at if date or time is rescheduled."""
    event = _get_owned_event(db, event_id, current_user.id)
    update_data = payload.model_dump(exclude_unset=True)

    schedule_changed = (
        ("event_date" in update_data and update_data["event_date"] != event.event_date)
        or ("event_time" in update_data and update_data["event_time"] != event.event_time)
    )

    for field, value in update_data.items():
        setattr(event, field, value)

    if schedule_changed:
        event.reminded_at = None

    event.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(event)
    return event


@router.delete("/events/{event_id}")
def delete_calendar_event(
    event_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(allow_student),
):
    """Delete an owned calendar event."""
    event = _get_owned_event(db, event_id, current_user.id)
    db.delete(event)
    db.commit()
    return {"detail": "Event deleted"}


@router.get("/reminders/due", response_model=List[CalendarEventOut])
def get_due_reminders(
    tz_offset_minutes: int = Query(default=0, ge=-720, le=840),
    db: Session = Depends(get_db),
    current_user: User = Depends(allow_student),
):
    """Return un-acknowledged calendar events whose scheduled date/time has arrived or passed."""
    now_local = _current_local_dt(tz_offset_minutes)
    today = now_local.date()
    now_time = now_local.strftime("%H:%M")

    return (
        db.query(StudentCalendarEvent)
        .filter(
            StudentCalendarEvent.student_id == current_user.id,
            StudentCalendarEvent.reminded_at.is_(None),
            or_(
                StudentCalendarEvent.event_date < today,
                and_(
                    StudentCalendarEvent.event_date == today,
                    StudentCalendarEvent.event_time <= now_time,
                ),
            ),
        )
        .order_by(
            StudentCalendarEvent.event_date.asc(),
            StudentCalendarEvent.event_time.asc(),
            StudentCalendarEvent.id.asc(),
        )
        .all()
    )


@router.post("/reminders/{event_id}/acknowledge", response_model=CalendarEventOut)
def acknowledge_reminder(
    event_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(allow_student),
):
    """Mark a due reminder as acknowledged so it is not surfaced again."""
    event = _get_owned_event(db, event_id, current_user.id)
    if event.reminded_at is None:
        now_utc = datetime.now(timezone.utc)
        event.reminded_at = now_utc
        event.updated_at = now_utc
        db.commit()
        db.refresh(event)
    return event
