"""Stage B & D1/D2 tests: evidence accumulation, confidence gate, cooldowns, concurrency & isolation."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from main import app
from app.core.database import Base, get_db
from app.core.security import get_password_hash
from app.api.deps import get_current_user
from app.models.user import User
from app.models.course import Course, Enrollment, Module
from app.models.quiz import QuizAttempt, ProctoringEvent
from app.models.learner_profile import LearnerProfile
from app.models.learning_signals import ComprehensionFeedback, LearningSignalEvent
from app.services.adaptive_checkin_service import AdaptiveCheckinService, COOLDOWN_SECONDS


@pytest.fixture()
def env(tmp_path):
    db_file = tmp_path / "stage_b_test.db"
    engine = create_engine(
        f"sqlite:///{db_file.as_posix()}",
        connect_args={"check_same_thread": False},
    )
    Base.metadata.create_all(bind=engine)
    Session = sessionmaker(bind=engine)
    db = Session()

    s1 = User(email="s1@eduflow.ai", username="s1", full_name="Student 1", hashed_password=get_password_hash("pw"), role="student", is_active=True, is_verified=True)
    s2 = User(email="s2@eduflow.ai", username="s2", full_name="Student 2", hashed_password=get_password_hash("pw"), role="student", is_active=True, is_verified=True)
    t1 = User(email="t1@eduflow.ai", username="t1", full_name="Teacher 1", hashed_password=get_password_hash("pw"), role="teacher", is_active=True, is_verified=True)
    db.add_all([s1, s2, t1])
    db.commit()

    c1 = Course(id=1, title="Algorithms", description="DSA", teacher_id=t1.id)
    db.add(c1)
    db.commit()

    m1 = Module(id=10, course_id=1, title="Asymptotic Complexity", description="Big-O", order=1, transcript="Big-O upper bound.")
    m2 = Module(id=11, course_id=1, title="Sorting", description="MergeSort", order=2, transcript="Divide and conquer.")
    db.add_all([m1, m2])
    db.commit()

    db.add(Enrollment(student_id=s1.id, course_id=1, progress_percentage=50.0, is_completed=False))
    db.add(LearnerProfile(user_id=s1.id, avg_quiz_score=80.0, total_quizzes_completed=2, concept_mastery={"big-o": {"score": 0.8, "attempts": 2}}))
    db.commit()

    AdaptiveCheckinService.reset_accumulators()

    def override_db():
        s = Session()
        try:
            yield s
        finally:
            s.close()

    current = {"user": s1}
    app.dependency_overrides[get_db] = override_db
    app.dependency_overrides[get_current_user] = lambda: current["user"]
    client = TestClient(app)

    yield {"db": db, "Session": Session, "client": client, "s1": s1, "s2": s2, "t1": t1, "current": current}

    app.dependency_overrides.clear()
    AdaptiveCheckinService.reset_accumulators()
    db.close()


def _seed_signals(db, student_id, course_id, module_id, base_ts, replays=2, confused=1, questions=0):
    for idx in range(replays):
        db.add(
            LearningSignalEvent(
                student_id=student_id,
                course_id=course_id,
                module_id=module_id,
                signal_type="video_replay",
                created_at=base_ts - timedelta(seconds=30 - idx * 5),
            )
        )
    for idx in range(confused):
        db.add(
            ComprehensionFeedback(
                student_id=student_id,
                course_id=course_id,
                module_id=module_id,
                feedback_type="confused",
                created_at=base_ts - timedelta(seconds=20 - idx * 5),
            )
        )
    for idx in range(questions):
        db.add(
            LearningSignalEvent(
                student_id=student_id,
                course_id=course_id,
                module_id=module_id,
                signal_type="question_asked",
                created_at=base_ts - timedelta(seconds=15 - idx * 5),
            )
        )
    db.commit()


def _step_60s(db, student_id, course_id, module_id, payload, start_ts):
    res = None
    for i in range(6):  # 4 * 15s = 60s
        res = AdaptiveCheckinService.evaluate(
            db, student_id, payload, now=start_ts + timedelta(seconds=i * 15)
        )
        if res.get("eligible"):
            return res
    return res


def test_false_positive_protections(env):
    db, s1 = env["db"], env["s1"]
    t0 = datetime(2026, 11, 27, 12, 0, 0)

    # 1. Missing webcam alone must NOT count as low attention
    res = _step_60s(db, s1.id, 1, 10, {"course_id": 1, "module_id": 10, "webcam_available": False, "attention": 0.0}, t0)
    assert not res["eligible"] and res["reason"] == "insufficient_evidence"

    # 2. Inactivity alone must NOT trigger
    res = _step_60s(db, s1.id, 1, 10, {"course_id": 1, "module_id": 10, "webcam_available": True, "attention": 0.2, "is_inactive": True, "comprehension_confused_count": 1}, t0 + timedelta(minutes=2))
    assert not res["eligible"] and res["sustained_seconds"] == 0.0

    # 3. Single replay alone must NOT trigger
    res = _step_60s(db, s1.id, 1, 10, {"course_id": 1, "module_id": 10, "video_replay_count": 1}, t0 + timedelta(minutes=4))
    assert not res["eligible"] and res["reason"] == "insufficient_evidence"

    # 4. Single wrong answer alone must NOT trigger
    res = _step_60s(db, s1.id, 1, 10, {"course_id": 1, "module_id": 10, "incorrect_answer_count": 1}, t0 + timedelta(minutes=6))
    assert not res["eligible"] and res["reason"] == "insufficient_evidence"

    # 5. Two signals BEFORE 30s must NOT trigger
    AdaptiveCheckinService.reset_accumulators()
    _seed_signals(db, s1.id, 1, 10, t0 + timedelta(minutes=8), replays=2, confused=1)
    for i in range(2):  # 1 * 15s = 15s < 30s
        res = AdaptiveCheckinService.evaluate(
            db, s1.id,
            {"course_id": 1, "module_id": 10},
            now=t0 + timedelta(minutes=8, seconds=i * 15),
        )
    assert not res["eligible"] and res["reason"] == "insufficient_sustained_duration"

    # 6. Rapid / duplicate / out-of-order heartbeats with forged elapsed_seconds CANNOT reach 60s
    AdaptiveCheckinService.reset_accumulators()
    rapid_t = t0 + timedelta(minutes=9)
    for i in range(10):
        res = AdaptiveCheckinService.evaluate(
            db, s1.id,
            {"course_id": 1, "module_id": 10, "elapsed_seconds": 15.0},
            now=rapid_t + timedelta(milliseconds=i * 100),  # 100ms apart (< 1s)
        )
    assert not res["eligible"] and res["sustained_seconds"] == 0.0

    # Out-of-order earlier timestamp cannot inflate
    AdaptiveCheckinService.evaluate(
        db, s1.id,
        {"course_id": 1, "module_id": 10, "elapsed_seconds": 999.0},
        now=rapid_t - timedelta(seconds=30),
    )
    res_ooo = AdaptiveCheckinService.evaluate(
        db, s1.id,
        {"course_id": 1, "module_id": 10, "elapsed_seconds": 999.0},
        now=rapid_t,
    )
    assert not res_ooo["eligible"] and res_ooo["sustained_seconds"] == 0.0

    # 7. Low confidence (e.g. single signal + insufficient score < 0.75) must NOT trigger even >= 60s
    AdaptiveCheckinService.reset_accumulators()
    db.query(ComprehensionFeedback).delete()
    db.query(LearningSignalEvent).delete()
    db.commit()
    # 2 questions alone = 1 signal (not 2) -> fails insufficient_evidence
    _seed_signals(db, s1.id, 1, 10, t0 + timedelta(minutes=10), replays=0, confused=0, questions=2)
    res = _step_60s(
        db, s1.id, 1, 10,
        {"course_id": 1, "module_id": 10},
        t0 + timedelta(minutes=10),
    )
    assert not res["eligible"] and res["reason"] == "insufficient_evidence"

    # 8. Forged client signal counts without DB records must be ignored (fail closed)
    AdaptiveCheckinService.reset_accumulators()
    db.query(ComprehensionFeedback).delete()
    db.query(LearningSignalEvent).delete()
    db.commit()
    res_forged = _step_60s(
        db, s1.id, 1, 10,
        {
            "course_id": 1,
            "module_id": 10,
            "video_replay_count": 99,
            "comprehension_confused_count": 99,
            "incorrect_answer_count": 99,
            "questions_asked_count": 99,
        },
        t0 + timedelta(minutes=13),
    )
    assert not res_forged["eligible"] and res_forged["reason"] == "insufficient_evidence"

    # 9. Client-supplied attention values cannot be forged to satisfy independent signal requirement
    # Even if client sends attention=0.10 with webcam_available=True and 1 legitimate replay signal,
    # client attention does NOT count as a trusted independent qualifying signal.
    AdaptiveCheckinService.reset_accumulators()
    db.query(ComprehensionFeedback).delete()
    db.query(LearningSignalEvent).delete()
    db.commit()
    _seed_signals(db, s1.id, 1, 10, t0 + timedelta(minutes=15), replays=2, confused=0) # Only 1 verified signal
    res_forged_attn = _step_60s(
        db, s1.id, 1, 10,
        {"course_id": 1, "module_id": 10, "webcam_available": True, "attention": 0.10},
        t0 + timedelta(minutes=15),
    )
    assert not res_forged_attn["eligible"] and res_forged_attn["reason"] == "insufficient_evidence"


def test_full_lifecycle_isolation_and_module_cooldowns(env):
    db, client, s1 = env["db"], env["client"], env["s1"]
    t0 = datetime.now(timezone.utc)

    # Snapshot formal assessment & mastery tables BEFORE
    attempts_before = db.query(QuizAttempt).count()
    proctor_before = db.query(ProctoringEvent).count()
    prof_before = db.query(LearnerProfile).filter(LearnerProfile.user_id == s1.id).first()
    avg_before, mastery_before = prof_before.avg_quiz_score, dict(prof_before.concept_mastery)
    enroll_before = db.query(Enrollment).filter(Enrollment.student_id == s1.id, Enrollment.course_id == 1).first().is_completed

    # Reach 60s with 2 DB-persisted signals (webcam optional/off + replay>=2 + confused>=1 -> confidence 0.75)
    _seed_signals(db, s1.id, 1, 10, t0, replays=2, confused=1)
    offer = _step_60s(
        db, s1.id, 1, 10,
        {"course_id": 1, "module_id": 10, "webcam_available": False},
        t0,
    )
    assert offer["eligible"] is True
    assert offer["question_count"] == 3
    sid = offer["session_id"]

    # Duplicate offer prevented while OFFERED
    dup = AdaptiveCheckinService.evaluate(
        db, s1.id, {"course_id": 1, "module_id": 10, "video_replay_count": 2, "comprehension_confused_count": 1},
        now=t0 + timedelta(seconds=120),
    )
    assert not dup["eligible"] and dup["reason"] == "active_offer_exists"

    # Accept via API -> returns 3 sanitized questions (no correct_option_index)
    r_acc = client.post(f"/api/v1/adaptive/interventions/{sid}/respond", json={"action": "accept"})
    assert r_acc.status_code == 200
    qs = r_acc.json()["questions"]
    assert len(qs) == 3
    assert all("correct_option_index" not in q for q in qs)

    # Complete via API
    r_comp = client.post(f"/api/v1/adaptive/interventions/{sid}/complete", json={"answers": [0, 0, 0]})
    assert r_comp.status_code == 200
    comp_data = r_comp.json()
    assert comp_data["total_questions"] == 3
    assert comp_data["formal_assessment_impact"] is False
    assert comp_data["mastery_impact"] is False

    # Invalid transition after completion rejected
    r_inv = client.post(f"/api/v1/adaptive/interventions/{sid}/respond", json={"action": "dismiss"})
    assert r_inv.status_code == 409

    # Expire test-fixture session so it reads the cooldown_until committed by TestClient's separate Session
    db.expire_all()

    # Cooldown active on module 10 immediately after completion, but module 11 is independent!
    cd_m10 = AdaptiveCheckinService.evaluate(
        db, s1.id, {"course_id": 1, "module_id": 10, "video_replay_count": 2, "comprehension_confused_count": 1},
        now=datetime.now(timezone.utc) + timedelta(seconds=10),
    )
    assert not cd_m10["eligible"] and cd_m10["reason"] == "cooldown_active"
    assert cd_m10["cooldown_remaining_seconds"] <= COOLDOWN_SECONDS

    _seed_signals(db, s1.id, 1, 11, datetime.now(timezone.utc) + timedelta(seconds=15), replays=2, confused=1)
    m11_offer = _step_60s(
        db, s1.id, 1, 11,
        {"course_id": 1, "module_id": 11},
        datetime.now(timezone.utc) + timedelta(seconds=15),
    )
    assert m11_offer["eligible"] is True

    # Verify ZERO formal assessment or mastery mutation
    db.expire_all()
    assert db.query(QuizAttempt).count() == attempts_before
    assert db.query(ProctoringEvent).count() == proctor_before
    prof_after = db.query(LearnerProfile).filter(LearnerProfile.user_id == s1.id).first()
    assert prof_after.avg_quiz_score == avg_before
    assert prof_after.concept_mastery == mastery_before
    assert db.query(Enrollment).filter(Enrollment.student_id == s1.id, Enrollment.course_id == 1).first().is_completed == enroll_before


def test_authorization_and_concurrent_offer_protection(env):
    Session, client, s1, s2, t1, current = env["Session"], env["client"], env["s1"], env["s2"], env["t1"], env["current"]
    t0 = datetime.now(timezone.utc) - timedelta(seconds=60)

    # Pre-accumulate 45s on module 10, then fire 4 concurrent evaluations at +60s
    db0 = Session()
    _seed_signals(db0, s1.id, 1, 10, t0, replays=2, confused=1)
    for i in range(2):
        AdaptiveCheckinService.evaluate(
            db0, s1.id, {"course_id": 1, "module_id": 10},
            now=t0 + timedelta(seconds=i * 15),
        )
    db0.close()

    def worker():
        s = Session()
        try:
            return AdaptiveCheckinService.evaluate(
                s, s1.id, {"course_id": 1, "module_id": 10},
                now=t0 + timedelta(seconds=32),
            )
        finally:
            s.close()

    with ThreadPoolExecutor(max_workers=4) as ex:
        outs = list(ex.map(lambda _: worker(), range(4)))

    eligible_outs = [o for o in outs if o.get("eligible")]
    assert len(eligible_outs) == 1
    sid = eligible_outs[0]["session_id"]

    # Another student (s2, not enrolled) gets 403 on respond, complete, and /active
    current["user"] = s2
    assert client.post(f"/api/v1/adaptive/interventions/{sid}/respond", json={"action": "accept"}).status_code == 403
    assert client.post(f"/api/v1/adaptive/interventions/{sid}/complete", json={"answers": [0, 0, 0]}).status_code == 403
    assert client.get("/api/v1/adaptive/interventions/active?course_id=1").status_code == 403

    # Teacher gets 403 on student check-in endpoints
    current["user"] = t1
    assert client.post("/api/v1/adaptive/interventions/evaluate", json={"course_id": 1, "module_id": 10}).status_code == 403

    # Concurrent respond on OFFERED: only 1 succeeds (200), others get 409
    current["user"] = s1
    from fastapi import HTTPException

    def respond_worker():
        s = Session()
        try:
            return client.post(f"/api/v1/adaptive/interventions/{sid}/respond", json={"action": "accept"}).status_code
        finally:
            s.close()

    with ThreadPoolExecutor(max_workers=4) as ex:
        resp_codes = list(ex.map(lambda _: respond_worker(), range(4)))
    assert resp_codes.count(200) == 1
    assert resp_codes.count(409) == 3

    # Negative and out-of-range answer indices return 422
    assert client.post(f"/api/v1/adaptive/interventions/{sid}/complete", json={"answers": [-1, 0, 0]}).status_code == 422
    assert client.post(f"/api/v1/adaptive/interventions/{sid}/complete", json={"answers": [0, 99, 0]}).status_code == 422

    # Concurrent duplicate completion on ACCEPTED: only 1 succeeds (200), others get 409
    def complete_worker():
        s = Session()
        try:
            return client.post(f"/api/v1/adaptive/interventions/{sid}/complete", json={"answers": [0, 0, 0]}).status_code
        finally:
            s.close()

    with ThreadPoolExecutor(max_workers=4) as ex:
        comp_codes = list(ex.map(lambda _: complete_worker(), range(4)))
    assert comp_codes.count(200) == 1
    assert comp_codes.count(409) == 3


def test_session_recovery_and_expiration_during_accepted(env):
    db, client, s1 = env["db"], env["client"], env["s1"]
    t0 = datetime.now(timezone.utc)

    # Accumulate genuine 60s -> OFFERED
    _seed_signals(db, s1.id, 1, 10, t0, replays=2, confused=1)
    offer = _step_60s(
        db, s1.id, 1, 10,
        {"course_id": 1, "module_id": 10},
        t0,
    )
    assert offer["eligible"] is True
    sid = offer["session_id"]

    # Cross-module recovery check: module 11 must not display module 10's offer, nor discard it
    r_other_mod = client.get("/api/v1/adaptive/interventions/active?course_id=1&module_id=11")
    assert r_other_mod.status_code == 200
    assert r_other_mod.json()["active"] is False
    assert r_other_mod.json()["other_module_active"] is True
    assert r_other_mod.json()["active_module_id"] == 10

    # Recover OFFERED via /active on matching module 10
    r_off = client.get("/api/v1/adaptive/interventions/active?course_id=1&module_id=10")
    assert r_off.status_code == 200
    assert r_off.json()["active"] is True and r_off.json()["status"] == "OFFERED"

    # Accept -> recover ACCEPTED via /active (returns 3 sanitized questions)
    assert client.post(f"/api/v1/adaptive/interventions/{sid}/respond", json={"action": "accept"}).status_code == 200
    r_acc = client.get("/api/v1/adaptive/interventions/active?course_id=1")
    assert r_acc.status_code == 200
    assert r_acc.json()["status"] == "ACCEPTED"
    assert len(r_acc.json()["questions"]) == 3
    assert all("correct_option_index" not in q for q in r_acc.json()["questions"])

    # Simulate expiration while ACCEPTED -> /complete returns 409 and starts 300s cooldown
    from app.models.adaptive_checkin import AdaptiveCheckinSession
    sess = db.query(AdaptiveCheckinSession).filter(AdaptiveCheckinSession.session_uuid == sid).first()
    sess.expires_at = datetime.now(timezone.utc) - timedelta(seconds=5)
    db.commit()

    r_exp = client.post(f"/api/v1/adaptive/interventions/{sid}/complete", json={"answers": [0, 0, 0]})
    assert r_exp.status_code == 409

    # /active now returns active=False, and /evaluate reports cooldown_active
    assert client.get("/api/v1/adaptive/interventions/active?course_id=1").json()["active"] is False
    r_cd = client.post("/api/v1/adaptive/interventions/evaluate", json={"course_id": 1, "module_id": 10})
    assert r_cd.status_code == 200 and r_cd.json()["reason"] == "cooldown_active"


def test_60s_boundaries_gaps_staleness_and_signal_independence(env):
    db, client, s1 = env["db"], env["client"], env["s1"]
    t0 = datetime.now(timezone.utc) - timedelta(minutes=20)

    # 1. Evidence just below 30s (29s) -> insufficient_sustained_duration; at 30.0s -> eligible
    AdaptiveCheckinService.reset_accumulators()
    _seed_signals(db, s1.id, 1, 10, t0, replays=2, confused=1)
    for offset in [0, 15]:
        res = AdaptiveCheckinService.evaluate(
            db, s1.id, {"course_id": 1, "module_id": 10}, now=t0 + timedelta(seconds=offset)
        )
    # Step 14s from 15s -> 29s (< 30s)
    res_29 = AdaptiveCheckinService.evaluate(
        db, s1.id, {"course_id": 1, "module_id": 10}, now=t0 + timedelta(seconds=29)
    )
    assert res_29["eligible"] is False
    assert res_29["reason"] == "insufficient_sustained_duration"
    assert res_29["sustained_seconds"] == 29.0

    # Step 1s -> 30.0s -> eligible!
    res_30 = AdaptiveCheckinService.evaluate(
        db, s1.id, {"course_id": 1, "module_id": 10}, now=t0 + timedelta(seconds=30)
    )
    assert res_30["eligible"] is True
    assert res_30["question_count"] == 3

    # Dismiss without penalty and verify 300s cooldown boundary (299s blocked, 300s allowed)
    sid = res_30["session_id"]
    prof_before = db.query(LearnerProfile).filter(LearnerProfile.user_id == s1.id).first()
    mastery_before = dict(prof_before.concept_mastery)
    r_dis = AdaptiveCheckinService.respond(db, s1.id, sid, "dismiss", now=t0 + timedelta(seconds=65))
    assert r_dis["status"] == "DISMISSED"
    db.expire_all()
    assert db.query(LearnerProfile).filter(LearnerProfile.user_id == s1.id).first().concept_mastery == mastery_before

    # Cooldown is 300s from t0+65 -> expires at t0+365s
    cd_299 = AdaptiveCheckinService.evaluate(
        db, s1.id, {"course_id": 1, "module_id": 10}, now=t0 + timedelta(seconds=364)
    )
    assert cd_299["eligible"] is False and cd_299["reason"] == "cooldown_active"

    # At exactly 300s (t0 + 365s), cooldown has expired
    cd_300 = AdaptiveCheckinService.evaluate(
        db, s1.id, {"course_id": 1, "module_id": 10}, now=t0 + timedelta(seconds=365)
    )
    assert cd_300["reason"] != "cooldown_active"

    # 2. Stale timestamps (> 300s old) expire and do not qualify
    AdaptiveCheckinService.reset_accumulators()
    stale_t = t0 + timedelta(minutes=10)
    res_stale = _step_60s(db, s1.id, 1, 10, {"course_id": 1, "module_id": 10}, stale_t)
    assert res_stale["eligible"] is False and res_stale["reason"] == "insufficient_evidence"

    # 3. Repeated events from ONE signal source (10 replays alone, or 10 confused alone, or 10 questions alone) fail
    for single_kind in [
        dict(replays=10, confused=0, questions=0),
        dict(replays=0, confused=10, questions=0),
        dict(replays=0, confused=0, questions=10),
    ]:
        AdaptiveCheckinService.reset_accumulators()
        db.query(ComprehensionFeedback).delete()
        db.query(LearningSignalEvent).delete()
        db.commit()
        t_single = stale_t + timedelta(minutes=2)
        _seed_signals(db, s1.id, 1, 10, t_single, **single_kind)
        res_single = _step_60s(db, s1.id, 1, 10, {"course_id": 1, "module_id": 10}, t_single)
        assert res_single["eligible"] is False and res_single["reason"] == "insufficient_evidence"

    # 4. Duplicate rapid events (< 2s apart) are deduplicated
    AdaptiveCheckinService.reset_accumulators()
    db.query(ComprehensionFeedback).delete()
    db.query(LearningSignalEvent).delete()
    db.commit()
    t_dup = stale_t + timedelta(minutes=4)
    for i in range(5):
        db.add(LearningSignalEvent(
            student_id=s1.id, course_id=1, module_id=10, signal_type="video_replay",
            created_at=t_dup + timedelta(milliseconds=i * 200),
        ))
    db.add(ComprehensionFeedback(
        student_id=s1.id, course_id=1, module_id=10, feedback_type="confused",
        created_at=t_dup + timedelta(seconds=1),
    ))
    db.commit()
    # 5 rapid replays within 0.8s collapse to 1 replay -> replay_count < 2 -> insufficient_evidence!
    res_dup = _step_60s(db, s1.id, 1, 10, {"course_id": 1, "module_id": 10}, t_dup)
    assert res_dup["eligible"] is False and res_dup["reason"] == "insufficient_evidence"

    # 5. Evidence gap (> 45s) resets sustained accumulation
    AdaptiveCheckinService.reset_accumulators()
    db.query(ComprehensionFeedback).delete()
    db.query(LearningSignalEvent).delete()
    db.commit()
    t_gap = stale_t + timedelta(minutes=6)
    _seed_signals(db, s1.id, 1, 10, t_gap, replays=2, confused=0, questions=2)
    for offset in [0, 15]:
        AdaptiveCheckinService.evaluate(
            db, s1.id, {"course_id": 1, "module_id": 10}, now=t_gap + timedelta(seconds=offset)
        )
    # 60s gap (> 45s MAX_EVIDENCE_GAP_SECONDS) -> resets to 0.0 instead of reaching 30s!
    res_gap = AdaptiveCheckinService.evaluate(
        db, s1.id, {"course_id": 1, "module_id": 10}, now=t_gap + timedelta(seconds=75)
    )
    assert res_gap["eligible"] is False
    assert res_gap["reason"] == "insufficient_sustained_duration"
    assert res_gap["sustained_seconds"] == 0.0

    # 6. Independent evidence from 2 other sources (2 replays + 2 tutor questions) succeeds at 30s
    for offset in [15, 30]:
        res_indep = AdaptiveCheckinService.evaluate(
            db, s1.id, {"course_id": 1, "module_id": 10}, now=t_gap + timedelta(seconds=75 + offset)
        )
    assert res_indep["eligible"] is True
    assert res_indep["question_count"] == 3
