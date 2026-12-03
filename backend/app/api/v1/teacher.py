from typing import List, Dict, Any, Optional
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.core.rbac import allow_teacher
from app.models.course import Course
from app.models.user import User
from app.schemas.analytics import TeacherCourseAnalytics
from app.services.analytics_service import AnalyticsService

router = APIRouter(prefix="/teacher", tags=["Teacher Analytics & Reports"], dependencies=[Depends(allow_teacher)])


def _authorize_course_access(db: Session, current_user: User, course_id: int) -> Course:
    course = db.query(Course).filter(Course.id == course_id).first()
    if not course:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Course not found.")
    is_admin = (current_user.role or "").strip().lower() == "admin"
    if not is_admin and course.teacher_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to access this course."
        )
    return course


@router.get("/courses/{course_id}/analytics", response_model=TeacherCourseAnalytics)
def get_teacher_course_analytics(
    course_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(allow_teacher)
):
    _authorize_course_access(db, current_user, course_id)
    return AnalyticsService.get_course_affective_analytics(db, course_id)


@router.get("/courses/{course_id}/students", response_model=List[Dict[str, Any]])
def get_course_student_roster(
    course_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(allow_teacher)
):
    _authorize_course_access(db, current_user, course_id)
    return AnalyticsService.get_course_student_roster(db, course_id)


@router.get("/students", response_model=List[Dict[str, Any]])
def get_all_teacher_students(
    course_id: Optional[int] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(allow_teacher)
):
    if course_id is not None:
        _authorize_course_access(db, current_user, course_id)
        course_ids = [course_id]
    elif (current_user.role or "").strip().lower() == "admin":
        course_ids = [cid for (cid,) in db.query(Course.id).all()]
    else:
        course_ids = [cid for (cid,) in db.query(Course.id).filter(Course.teacher_id == current_user.id).all()]

    return AnalyticsService.get_students_for_courses(db, course_ids)
