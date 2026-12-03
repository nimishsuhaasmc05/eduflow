from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from typing import Optional
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.api.deps import get_current_user
from app.models.user import User
from app.schemas.affective import AffectiveFramePayload, ClosedLoopInterventionResponse
from app.services.affective_engine import AffectiveClosedLoopEngine
from app.api.v1.users import has_active_affective_consent

router = APIRouter(prefix="/affective", tags=["Affective Telemetry & Closed Loop"])

@router.post("/telemetry", response_model=ClosedLoopInterventionResponse)
def process_affective_frame(
    payload: AffectiveFramePayload,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    if not has_active_affective_consent(db, current_user.id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Affective telemetry consent has not been granted or was withdrawn.",
        )
    return AffectiveClosedLoopEngine.process_telemetry(db, current_user.id, payload)


class InterventionOutcomePayload(BaseModel):
    """Payload sent by frontend after student interacts with an intervention."""
    intervention_id: str
    post_attention: float = Field(..., ge=0.0, le=1.0)
    post_confusion: float = Field(..., ge=0.0, le=1.0)
    post_state: str = "FOCUSED"  # FOCUSED | NEEDS_SUPPORT | DISTRACTED | INACTIVE
    post_engagement: float = Field(default=0.0, ge=0.0, le=1.0)
    quiz_score: Optional[float] = None  # If a quiz was completed as part of the intervention


@router.post("/intervention-outcome")
def report_intervention_outcome(
    payload: InterventionOutcomePayload,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    MEASURE endpoint: Frontend reports what happened after an intervention.
    Records post-intervention metrics and computes success/failure.
    """
    try:
        result = AffectiveClosedLoopEngine.process_intervention_outcome(
            db=db,
            intervention_id=payload.intervention_id,
            post_attention=payload.post_attention,
            post_confusion=payload.post_confusion,
            post_state=payload.post_state,
            post_engagement=payload.post_engagement,
            quiz_score=payload.quiz_score,
            student_id=current_user.id,
        )
    except PermissionError:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to resolve this intervention.",
        )
    return result
