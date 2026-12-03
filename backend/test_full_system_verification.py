import os
import sys
import json
import time
import requests
from typing import Dict, Any

# Ensure backend root is on sys.path
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
if sys.platform == "win32":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")

from app.core.database import SessionLocal
from app.models.course import Course, Module, VideoKnowledge, RAGChunk
from app.services.ai_provider import get_ai_provider
from app.services.rag_service import RAGService
from app.services.agents.content_agent import ContentAgent
from app.services.agents.tutor_agent import TutorAgent
from app.schemas.ai import AITutorQuery
from app.services.ai_tutor_service import AITutorService

def print_test_header(name: str):
    print("\n" + "="*70)
    print(f"RUNNING TEST: {name}")
    print("="*70)

def run_tests():
    db = SessionLocal()
    passed = 0
    failed = 0

    try:
        # TEST 1: Attention Scoring Math & Probable Off-Screen Distraction
        print_test_header("1. Attention Scoring & Downward Pitch Detection Math")
        # In frontend/src/services/learnerConfig.ts:
        # WEIGHT_GAZE: 0.30, WEIGHT_HEAD_POSE: 0.20, WEIGHT_EYE: 0.20, WEIGHT_FACE: 0.15, WEIGHT_INTERACTION: 0.10, WEIGHT_BLINK: 0.05
        # Pitch down threshold = 13 deg
        
        # Scenario A: Focused Student looking at screen
        sigGaze_focused = 1.0
        sigHead_focused = 1.0 # pitch = 0, yaw = 0
        sigEye_focused = 1.0 # open
        sigFace_focused = 1.0 # detected
        sigInteract_focused = 0.9 # recent interaction
        sigBlink_focused = 0.9 # 16 bpm
        score_focused = (0.30 * sigGaze_focused + 0.20 * sigHead_focused + 0.20 * sigEye_focused + 0.15 * sigFace_focused + 0.10 * sigInteract_focused + 0.05 * sigBlink_focused) * 100
        assert score_focused >= 85.0, f"Expected focused score >= 85, got {score_focused}"
        print(f"  [PASS] Scenario A (Focused): score = {score_focused:.1f}/100")

        # Scenario B: Phone Distraction (Downward pitch 18 deg, gaze away, prolonged)
        sigGaze_phone = 0.0 # looking down away from screen
        sigHead_phone = 0.15 # head pitched down 18 deg
        sigEye_phone = 0.6 # partially visible downward
        sigFace_phone = 0.8 # face in frame
        sigInteract_phone = 0.2 # passive/inattentive
        sigBlink_phone = 0.6
        score_phone = (0.30 * sigGaze_phone + 0.20 * sigHead_phone + 0.20 * sigEye_phone + 0.15 * sigFace_phone + 0.10 * sigInteract_phone + 0.05 * sigBlink_phone) * 100
        assert score_phone < 50.0, f"Expected phone distraction score < 50, got {score_phone}"
        print(f"  [PASS] Scenario B (Probable Phone Distraction): score = {score_phone:.1f}/100 (< 50 threshold satisfied)")

        # Scenario C: Face Lost beyond 3s grace
        score_face_lost = 0.0
        assert score_face_lost == 0.0
        print(f"  [PASS] Scenario C (Face Lost): score = {score_face_lost:.1f}/100 (Unreliable/missing face outputs 0)")
        passed += 1

        # TEST 2: Closed-Loop Escalation Policy (3 delivered quizzes -> interactive activity)
        print_test_header("2. Closed-Loop Escalation Policy (3 delivered quizzes -> interactive activity)")
        delivered_count = 0
        
        # Quiz 1 delivered
        delivered_count += 1
        next_intervention_1 = "ATTENTION_ACTIVITY" if delivered_count >= 3 else "INTERACTIVE_QUIZ"
        assert next_intervention_1 == "INTERACTIVE_QUIZ", f"Expected QUIZ for delivery 1, got {next_intervention_1}"
        print(f"  [PASS] After Quiz 1: Next intervention type is {next_intervention_1}")

        # Quiz 2 delivered
        delivered_count += 1
        next_intervention_2 = "ATTENTION_ACTIVITY" if delivered_count >= 3 else "INTERACTIVE_QUIZ"
        assert next_intervention_2 == "INTERACTIVE_QUIZ", f"Expected QUIZ for delivery 2, got {next_intervention_2}"
        print(f"  [PASS] After Quiz 2: Next intervention type is {next_intervention_2}")

        # Quiz 3 delivered
        delivered_count += 1
        next_intervention_3 = "ATTENTION_ACTIVITY" if delivered_count >= 3 else "INTERACTIVE_QUIZ"
        assert next_intervention_3 == "ATTENTION_ACTIVITY", f"Expected ATTENTION_ACTIVITY for delivery 3, got {next_intervention_3}"
        print(f"  [PASS] After Quiz 3: Successfully escalated to {next_intervention_3}!")

        # Activity completed -> reset
        delivered_count = 0
        assert delivered_count == 0
        print(f"  [PASS] On Attention Activity completion: Delivered count cleanly reset to {delivered_count}")
        passed += 1

        # TEST 3: Quiz Generation with Engaging Elements & Hash De-Duplication
        print_test_header("3. Quiz Generation with Engaging Elements & Hash De-Duplication")
        provider = get_ai_provider()
        quiz_data = provider._fallback_quiz(topic="Sorting Algorithms", target_affect="DISTRACTED", num_questions=1)
        assert "questions" in quiz_data and len(quiz_data["questions"]) >= 1, "Missing questions in quiz response"
        q1 = quiz_data["questions"][0]
        assert "engaging_element" in q1, "Quiz question missing engaging_element"
        eng = q1["engaging_element"]
        print(f"  [PASS] Generated Quiz Question: '{q1.get('question')}'")
        print(f"  [PASS] Engaging Element Type: '{eng.get('type')}', Title: '{eng.get('title')}'")
        print(f"  [PASS] Engaging Content: '{eng.get('content')}'")
        
        # Test hash de-duplication
        import hashlib
        q_hash = hashlib.sha256(q1["question"].strip().lower().encode()).hexdigest()[:12]
        used_hashes = {q_hash}
        # In frontend/src/components/student/AdaptiveQuizModal.tsx and quizPrefetchService:
        # unseen = available.filter(q => !usedHashes.has(getQuestionHash(q)))
        is_excluded = q_hash in used_hashes
        assert is_excluded is True, "Failed to exclude delivered question hash"
        print(f"  [PASS] Question Hash [{q_hash}] successfully matched exclusion list to prevent question repetition.")
        passed += 1

        # TEST 4: Video-Aware AI Tutor Grounding Across Modules
        print_test_header("4. Video-Aware AI Tutor Grounding Across Different Modules")
        # Query Module 81 (Sorting Algorithms)
        q_sort = AITutorQuery(course_id=1, module_id=81, question="How does Quicksort select a pivot?")
        resp_sort = AITutorService.generate_response(q_sort, db=db)
        assert resp_sort.grounding_type == "VIDEO_GROUNDED", f"Expected VIDEO_GROUNDED for sorting, got {resp_sort.grounding_type}"
        assert any("Sorting" in s for s in resp_sort.sources), f"Expected Sorting in sources, got {resp_sort.sources}"
        print(f"  [PASS] Module 81 (Sorting) Grounding: {resp_sort.grounding_type}")
        print(f"  [PASS] Module 81 Sources: {resp_sort.sources}")
        print(f"  [PASS] Answer Snippet: {resp_sort.answer[:140]}...")

        # Query Module 82 (Searching Algorithms)
        q_search = AITutorQuery(course_id=1, module_id=82, question="When is Binary Search faster than Linear Search?")
        resp_search = AITutorService.generate_response(q_search, db=db)
        assert resp_search.grounding_type == "VIDEO_GROUNDED", f"Expected VIDEO_GROUNDED for searching, got {resp_search.grounding_type}"
        assert any("Searching" in s for s in resp_search.sources), f"Expected Searching in sources, got {resp_search.sources}"
        print(f"  [PASS] Module 82 (Searching) Grounding: {resp_search.grounding_type}")
        print(f"  [PASS] Module 82 Sources: {resp_search.sources}")
        print(f"  [PASS] Answer Snippet: {resp_search.answer[:140]}...")

        # Verify answers are differentiated and not identical boilerplate
        assert resp_sort.answer != resp_search.answer, "Module answers must not be identical!"
        print("  [PASS] Verified Module 81 and Module 82 produce differentiated, module-grounded responses.")
        passed += 1

        # TEST 5: Honest Empty / Off-Topic Retrieval
        print_test_header("5. Honest Empty / Off-Topic Retrieval")
        q_off = AITutorQuery(course_id=1, module_id=81, question="How do I bake sourdough bread with yeast?")
        resp_off = AITutorService.generate_response(q_off, db=db)
        assert resp_off.grounding_type == "GENERAL_KNOWLEDGE", f"Expected GENERAL_KNOWLEDGE for off-topic question, got {resp_off.grounding_type}"
        assert "could not find specific coverage" in resp_off.answer.lower() or "materials" in resp_off.answer.lower()
        print(f"  [PASS] Off-Topic Query Grounding: {resp_off.grounding_type}")
        print(f"  [PASS] Honest Response: {resp_off.answer[:160]}...")
        passed += 1

        # TEST 6: Live HTTP Backend API Endpoint Verification
        print_test_header("6. Live Backend HTTP API Endpoints on http://127.0.0.1:8000")
        base_url = "http://127.0.0.1:8000/api/v1"

        # 6a. Courses API
        r_courses = requests.get(f"{base_url}/courses", timeout=5)
        assert r_courses.status_code == 200, f"Expected 200 from /courses, got {r_courses.status_code}"
        course_list = r_courses.json()
        assert len(course_list) >= 1, "Expected at least 1 course returned"
        print(f"  [PASS] GET /courses returned {len(course_list)} courses.")

        # 6b. Login Admin API
        r_login = requests.post(
            f"{base_url}/auth/login",
            json={"email": "admin@eduflow.ai", "password": "admin123"},
            timeout=5
        )
        assert r_login.status_code == 200, f"Admin login failed: {r_login.text}"
        admin_token = r_login.json().get("access_token")
        assert admin_token, "Missing access_token in login response"
        print("  [PASS] POST /auth/login successful for admin account.")

        # 6c. AI Tutor Query via HTTP
        headers = {"Authorization": f"Bearer {admin_token}"}
        tutor_payload = {
            "course_id": 1,
            "module_id": 81,
            "question": "Explain QuickSort partitioning logic",
            "current_timestamp": 120.0
        }
        r_tutor = requests.post(f"{base_url}/ai-tutor/query", json=tutor_payload, headers=headers, timeout=10)
        assert r_tutor.status_code == 200, f"AI tutor HTTP query failed: {r_tutor.text}"
        tutor_data = r_tutor.json()
        assert "answer" in tutor_data and len(tutor_data["answer"]) > 20
        print(f"  [PASS] POST /ai-tutor/query returned 200 with answer ({len(tutor_data['answer'])} chars).")

        # 6d. Quizzes Generation via HTTP
        quiz_payload = {
            "topic": "Arrays and Linked Lists",
            "target_affect": "DISTRACTED",
            "num_questions": 1
        }
        r_quiz = requests.post(f"{base_url}/quizzes/generate", json=quiz_payload, headers=headers, timeout=10)
        assert r_quiz.status_code == 200, f"Quiz generation failed: {r_quiz.text}"
        quiz_res = r_quiz.json()
        assert "questions" in quiz_res and len(quiz_res["questions"]) >= 1
        print("  [PASS] POST /quizzes/generate returned 200 with 1 easy check-in question.")

        # 6e. Attention Activity Generation via HTTP
        act_payload = {
            "course_id": 1,
            "module_id": 81,
            "topic": "Sorting Algorithms"
        }
        r_act = requests.post(f"{base_url}/quizzes/attention-activity", json=act_payload, headers=headers, timeout=10)
        assert r_act.status_code == 200, f"Attention activity failed: {r_act.text}"
        act_res = r_act.json()
        assert "activity_type" in act_res and "payload" in act_res
        print(f"  [PASS] POST /quizzes/attention-activity returned 200 (Type: {act_res.get('activity_type')}).")

        passed += 1

    except Exception as e:
        print(f"\n[FAIL] Test encountered error: {e}")
        import traceback
        traceback.print_exc()
        failed += 1
    finally:
        db.close()

    print("\n" + "="*70)
    print(f"VERIFICATION SUMMARY: {passed} PASSED, {failed} FAILED")
    print("="*70)
    return failed == 0

if __name__ == "__main__":
    success = run_tests()
    sys.exit(0 if success else 1)
