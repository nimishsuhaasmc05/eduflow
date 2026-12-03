from typing import Optional
from pydantic import BaseModel, ConfigDict


class LeaderboardEntryResponse(BaseModel):
    """Safe leaderboard display fields for authenticated learners and staff."""

    id: int
    username: str
    full_name: str
    avatar_url: Optional[str] = None
    total_xp: int = 0
    streak_days: int = 0
    avg_attention_score: float = 0.85

    model_config = ConfigDict(from_attributes=True)
