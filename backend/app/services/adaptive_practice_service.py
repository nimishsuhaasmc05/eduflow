"""
ADAPTIVE PRACTICE SERVICE (Phase 5, Stage 3)
==============================================
Generates personalized, grounded educational practice questions targeting
each student's verified knowledge gaps.
Reuses QuizAgent, DynamicQuizGenerator, RAGService, and VideoKnowledge.
Enforces persistent question deduplication and pedagogical difficulty adaptation.
"""

import logging
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy.orm import Session
from sqlalchemy import desc

from app.models.practice import AdaptivePracticeSession, StudentQuestionHistory
from app.models.course import Course, Module, VideoKnowledge
from app.models.revision_task import AdaptiveRevisionTask
from app.models.prerequisite import CourseConceptPrerequisite
from app.models.learner_profile import LearnerProfile
from app.services.agents.quiz_agent import QuizAgent, compute_question_hash
from app.services.quiz_generator import DynamicQuizGenerator
from app.services.rag_service import RAGService
from app.services.learning_profile_service import (
    LearningProfileService,
    MASTERY_STRONG_THRESHOLD,
    MASTERY_WEAK_THRESHOLD
)

logger = logging.getLogger(__name__)


class InsufficientContentError(Exception):
    """Raised when course materials are insufficient to ground reliable practice questions."""
    pass


class AdaptivePracticeService:
    """
    Core service orchestrating personalized practice generation, difficulty adaptation,
    persistent question deduplication, and evaluation synchronization.
    """

    @staticmethod
    def find_module_for_concept(
        db: Session,
        course_id: int,
        concept: str
    ) -> Tuple[Optional[int], Optional[VideoKnowledge]]:
        """
        Locates a module and VideoKnowledge record in the course matching the concept
        using structured in-memory examination of VideoKnowledge.concepts to avoid
        incompatible JSON operators in PostgreSQL.
        """
        target = concept.strip().lower()
        vks = db.query(VideoKnowledge).filter(VideoKnowledge.course_id == course_id).all()
        for vk in vks:
            if vk.concepts and isinstance(vk.concepts, list):
                for c in vk.concepts:
                    if isinstance(c, str):
                        c_clean = c.strip().lower()
                        if target == c_clean or target in c_clean or c_clean in target:
                            return vk.module_id, vk

        # Fallback: check course modules by title
        mods = db.query(Module).filter(Module.course_id == course_id).all()
        for m in mods:
            if m.title and (target in m.title.lower() or m.title.lower() in target):
                mod_vk = db.query(VideoKnowledge).filter(VideoKnowledge.module_id == m.id).first()
                return m.id, mod_vk

        return None, None

    @staticmethod
    def determine_target_concept(
        db: Session,
        student_id: int,
        course_id: int,
        requested_concept: Optional[str] = None,
        revision_task_id: Optional[int] = None
    ) -> Tuple[str, Optional[int]]:
        """
        Determines the target concept and module based on:
        1. Explicit request
        2. Linked revision task
        3. Weak prerequisite dependencies
        4. Lowest mastery concept from LearnerProfile
        """
        if requested_concept and requested_concept.strip():
            concept = requested_concept.strip()
            # Attempt to locate module for this concept safely without PostgreSQL JSON LIKE operators
            mod_id, _ = AdaptivePracticeService.find_module_for_concept(db, course_id, concept)
            return concept, mod_id

        if revision_task_id:
            task = db.query(AdaptiveRevisionTask).filter(AdaptiveRevisionTask.id == revision_task_id).first()
            if task and task.course_id == course_id:
                return task.concept, task.module_id

        # Check pending revision tasks
        pending_task = db.query(AdaptiveRevisionTask).filter(
            AdaptiveRevisionTask.student_id == student_id,
            AdaptiveRevisionTask.course_id == course_id,
            AdaptiveRevisionTask.status.in_(["pending", "in_progress", "overdue"])
        ).order_by(desc(AdaptiveRevisionTask.priority)).first()
        if pending_task:
            return pending_task.concept, pending_task.module_id

        # Check LearnerProfile concept mastery
        profile = LearningProfileService.get_or_create_profile(db, student_id)
        mastery_map = profile.concept_mastery or {}

        # First check weak topics
        weak_candidates = [
            (c, float(data.get("score", 0.5)))
            for c, data in mastery_map.items()
            if float(data.get("score", 0.5)) <= MASTERY_WEAK_THRESHOLD
        ]
        if weak_candidates:
            weak_candidates.sort(key=lambda x: x[1])
            for cand_concept, _ in weak_candidates:
                mod_id, _ = AdaptivePracticeService.find_module_for_concept(db, course_id, cand_concept)
                if mod_id:
                    return cand_concept, mod_id
            return weak_candidates[0][0], None

        # Fallback to course title / first module concept
        first_mod = db.query(Module).filter(Module.course_id == course_id).order_by(Module.order).first()
        if first_mod:
            vk = db.query(VideoKnowledge).filter(VideoKnowledge.module_id == first_mod.id).first()
            if vk and vk.concepts:
                return vk.concepts[0], first_mod.id
            return first_mod.title, first_mod.id

        course = db.query(Course).filter(Course.id == course_id).first()
        course_name = course.title if course else "Course Fundamentals"
        return course_name, None

    @staticmethod
    def resolve_difficulty(
        db: Session,
        student_id: int,
        course_id: int,
        concept: str,
        explicit_difficulty: Optional[str] = None
    ) -> str:
        """
        Determines appropriate difficulty tier:
        - Weak concept (<= 0.40): Easy
        - In-progress concept (> 0.40 and < 0.75): Medium
        - Mastered concept (>= 0.75): Hard
        Considers recent practice sessions. Never increases difficulty after a single correct answer.
        Requires >= 2 successful sessions (>= 80% score) on the current tier before promotion.
        """
        if explicit_difficulty and explicit_difficulty.capitalize() in ["Easy", "Medium", "Hard"]:
            return explicit_difficulty.capitalize()

        profile = LearningProfileService.get_or_create_profile(db, student_id)
        mastery_map = profile.concept_mastery or {}
        entry = mastery_map.get(concept.strip().lower(), {})
        mastery = float(entry.get("score", 0.5))

        base_difficulty = "Medium"
        if mastery <= MASTERY_WEAK_THRESHOLD:
            base_difficulty = "Easy"
        elif mastery >= MASTERY_STRONG_THRESHOLD:
            base_difficulty = "Hard"

        # Check recent practice sessions for this concept to evaluate stability
        recent_sessions = db.query(AdaptivePracticeSession).filter(
            AdaptivePracticeSession.student_id == student_id,
            AdaptivePracticeSession.concept.ilike(concept.strip()),
            AdaptivePracticeSession.status == "completed"
        ).order_by(desc(AdaptivePracticeSession.completed_at)).limit(5).all()

        if base_difficulty == "Easy":
            # Only promote to Medium if at least 2 sessions had >= 80%
            high_scores = sum(1 for s in recent_sessions if s.difficulty == "Easy" and (s.score_percentage or 0) >= 80.0)
            if high_scores >= 2:
                return "Medium"
            return "Easy"

        if base_difficulty == "Medium":
            # Only promote to Hard if at least 2 sessions had >= 80% on Medium
            high_scores = sum(1 for s in recent_sessions if s.difficulty == "Medium" and (s.score_percentage or 0) >= 80.0)
            if high_scores >= 2 and mastery >= 0.65:
                return "Hard"
            # Demote to Easy if student struggled (< 50% on recent session)
            if recent_sessions and (recent_sessions[0].score_percentage or 0) < 50.0:
                return "Easy"
            return "Medium"

        return "Hard"

    @staticmethod
    def get_seen_question_hashes(
        db: Session,
        student_id: int,
        course_id: int,
        concept: Optional[str] = None
    ) -> List[str]:
        """
        Retrieves persistent question fingerprints previously attempted by the student.
        """
        query = db.query(StudentQuestionHistory.question_hash).filter(
            StudentQuestionHistory.student_id == student_id,
            StudentQuestionHistory.course_id == course_id
        )
        if concept:
            query = query.filter(StudentQuestionHistory.concept.ilike(concept.strip()))
        return [row[0] for row in query.all()]

    @staticmethod
    def generate_practice_session(
        db: Session,
        student_id: int,
        course_id: int,
        concept: Optional[str] = None,
        difficulty: Optional[str] = None,
        num_questions: int = 3,
        module_id: Optional[int] = None,
        revision_task_id: Optional[int] = None
    ) -> AdaptivePracticeSession:
        """
        Generates a course-grounded practice session with persistent deduplication.
        """
        # Validate course existence
        course = db.query(Course).filter(Course.id == course_id).first()
        if not course:
            raise ValueError(f"Course with ID {course_id} not found.")

        # 1. Resolve target concept and module
        resolved_concept, resolved_mod_id = AdaptivePracticeService.determine_target_concept(
            db=db,
            student_id=student_id,
            course_id=course_id,
            requested_concept=concept,
            revision_task_id=revision_task_id
        )
        final_module_id = module_id or resolved_mod_id

        # 2. Check course/module source material for grounding
        context_str = ""
        video_knowledge_dict = None

        if final_module_id:
            mod = db.query(Module).filter(Module.id == final_module_id).first()
            if mod:
                if mod.description:
                    context_str += f"Module Title: {mod.title}\nDescription: {mod.description}\n"
                if mod.transcript:
                    context_str += f"Transcript: {mod.transcript}\n"
            vk = db.query(VideoKnowledge).filter(VideoKnowledge.module_id == final_module_id).first()
            if vk:
                video_knowledge_dict = {
                    "summary": vk.summary,
                    "concepts": vk.concepts or [],
                    "definitions": vk.definitions or {},
                    "important_points": vk.important_points or [],
                    "timestamps": vk.timestamps or {}
                }

        # Check course description if module context empty
        if not context_str.strip() and not video_knowledge_dict:
            if course.description and course.description.strip():
                context_str = f"Course Title: {course.title}\nOverview: {course.description}\n"

        # RAG search for additional grounding
        rag_hits = RAGService.search_course_materials(
            course_id=course_id,
            query=resolved_concept,
            db=db,
            module_id=final_module_id,
            top_k=2
        )
        if rag_hits:
            rag_snippet = "\n".join(h.get("snippet", "") for h in rag_hits if h.get("snippet"))
            if rag_snippet.strip():
                context_str += f"\nCourse Material:\n{rag_snippet}"

        # Strict Course Grounding Validation: if an explicit concept was requested,
        # verify that it is actually covered in the requested course's curriculum
        if concept and concept.strip():
            concept_found = False
            if final_module_id:
                concept_found = True
            else:
                prereq_match = db.query(CourseConceptPrerequisite).filter(
                    CourseConceptPrerequisite.course_id == course_id,
                    (CourseConceptPrerequisite.concept.ilike(f"%{resolved_concept}%") |
                     CourseConceptPrerequisite.prerequisite_concept.ilike(f"%{resolved_concept}%"))
                ).first()
                if prereq_match or rag_hits:
                    concept_found = True
            if not concept_found:
                raise InsufficientContentError(
                    f"Concept '{resolved_concept}' is not covered in course '{course.title}'. "
                    "Practice questions require course-grounded content."
                )

        # Strict Grounding Check: if no course or module content exists
        if not context_str.strip() and not video_knowledge_dict:
            raise InsufficientContentError(
                f"Insufficient course content available for '{resolved_concept}'. "
                "Practice questions require valid lesson descriptions, transcripts, or video knowledge."
            )

        # 3. Resolve difficulty
        resolved_diff = AdaptivePracticeService.resolve_difficulty(
            db=db,
            student_id=student_id,
            course_id=course_id,
            concept=resolved_concept,
            explicit_difficulty=difficulty
        )

        # 4. Fetch persistent deduplication fingerprints
        excluded_hashes = AdaptivePracticeService.get_seen_question_hashes(
            db=db,
            student_id=student_id,
            course_id=course_id,
            concept=resolved_concept
        )

        # 5. Generate questions via QuizAgent / DynamicQuizGenerator
        quiz_data = QuizAgent.generate_adaptive_quiz(
            topic=resolved_concept,
            target_affect="CONFUSION" if resolved_diff == "Easy" else "ENGAGEMENT",
            num_questions=num_questions,
            course_id=course_id,
            module_id=final_module_id,
            context=context_str if context_str.strip() else None,
            video_knowledge=video_knowledge_dict,
            exclude_question_ids=excluded_hashes
        )

        raw_questions = quiz_data.get("questions", [])
        if not raw_questions:
            # Fallback generation if all were excluded
            quiz_data = QuizAgent.generate_adaptive_quiz(
                topic=resolved_concept,
                target_affect="ENGAGEMENT",
                num_questions=num_questions,
                course_id=course_id,
                module_id=final_module_id,
                context=context_str,
                video_knowledge=video_knowledge_dict,
                bypass_cache=True
            )
            raw_questions = quiz_data.get("questions", [])

        # Format questions data
        normalized_questions = []
        for i, q in enumerate(raw_questions):
            q_text = str(q.get("question") or q.get("text") or f"Question {i+1}")
            opts = q.get("options") or ["A", "B", "C", "D"]
            c_idx = int(q.get("correct_index", q.get("correct_option_index", q.get("correct", 0))))
            expl = str(q.get("explanation", "Correct based on course material."))
            q_hash = str(q.get("question_hash") or compute_question_hash(resolved_concept, q_text, opts))

            normalized_questions.append({
                "id": q_hash,
                "question": q_text,
                "options": opts,
                "correct_option_index": c_idx,
                "explanation": expl,
                "concept": resolved_concept,
                "difficulty": resolved_diff,
                "source_reference": f"Course #{course_id} Module #{final_module_id or 'General'}"
            })

        session = AdaptivePracticeSession(
            student_id=student_id,
            course_id=course_id,
            module_id=final_module_id,
            concept=resolved_concept,
            difficulty=resolved_diff,
            num_questions=len(normalized_questions),
            revision_task_id=revision_task_id,
            status="generated",
            questions_data=normalized_questions,
            created_at=datetime.now(timezone.utc)
        )
        db.add(session)
        db.commit()
        db.refresh(session)

        return session

    @staticmethod
    def submit_practice_session(
        db: Session,
        session_id: int,
        student_id: int,
        submitted_answers: List[int]
    ) -> Dict[str, Any]:
        """
        Evaluates submitted practice session answers, updates persistent question fingerprints,
        synchronizes concept mastery through LearningProfileService, and returns full question explanations.
        """
        session = db.query(AdaptivePracticeSession).filter(AdaptivePracticeSession.id == session_id).first()
        if not session:
            raise ValueError("Practice session not found.")
        if session.student_id != student_id:
            raise PermissionError("Access denied: You do not own this practice session.")
        if session.status == "completed":
            raise ValueError("This practice session has already been submitted and scored.")

        questions = session.questions_data or []
        total = len(questions)
        correct_count = 0
        detailed_results = []
        history_records = []

        for i, q in enumerate(questions):
            ans = submitted_answers[i] if i < len(submitted_answers) else -1
            c_idx = int(q.get("correct_option_index", 0))
            is_corr = (ans == c_idx)
            if is_corr:
                correct_count += 1

            detailed_results.append({
                "question_id": q.get("id"),
                "question": q.get("question"),
                "options": q.get("options", []),
                "selected_option_index": ans,
                "correct_option_index": c_idx,
                "is_correct": is_corr,
                "explanation": q.get("explanation", ""),
                "concept": q.get("concept", session.concept)
            })

            # Record in persistent question history
            history_records.append(
                StudentQuestionHistory(
                    student_id=student_id,
                    course_id=session.course_id,
                    concept=session.concept or "General",
                    question_hash=q.get("id", f"hash_{i}"),
                    practice_session_id=session.id,
                    is_correct=is_corr,
                    difficulty=session.difficulty,
                    attempted_at=datetime.now(timezone.utc)
                )
            )

        score_pct = round((correct_count / max(1, total)) * 100.0, 1)

        # Update session
        session.submitted_answers = submitted_answers
        session.correct_answers = correct_count
        session.total_questions = total
        session.score_percentage = score_pct
        session.status = "completed"
        session.completed_at = datetime.now(timezone.utc)

        db.add_all(history_records)

        # Synchronize with LearningProfileService
        if score_pct >= 70.0:
            evidence_type = "quiz_correct"
        elif score_pct >= 50.0:
            evidence_type = "quiz_partial"
        else:
            evidence_type = "quiz_wrong"

        updated_mastery = LearningProfileService.update_concept_mastery(
            db=db,
            student_id=student_id,
            concept=session.concept or "General",
            evidence_type=evidence_type
        )

        # If linked to a revision task, update reassessment reference
        if session.revision_task_id:
            from app.services.spaced_revision_service import SpacedRevisionService
            try:
                SpacedRevisionService.record_reassessment_result(
                    db=db,
                    task_id=session.revision_task_id,
                    student_id=student_id,
                    score_percentage=score_pct
                )
            except Exception as e:
                logger.warning("Failed linking practice completion to revision task: %s", e)

        db.commit()
        db.refresh(session)

        # Generate educational feedback
        if score_pct >= 80.0:
            feedback = f"Great performance! You demonstrated solid understanding of {session.concept} ({score_pct}%)."
        elif score_pct >= 50.0:
            feedback = f"Good attempt ({score_pct}%). Review the question explanations below to clarify key points on {session.concept}."
        else:
            feedback = f"Knowledge gap observed on {session.concept} ({score_pct}%). Recommended: review related lesson video before re-attempting."

        return {
            "practice_id": session.id,
            "student_id": session.student_id,
            "course_id": session.course_id,
            "concept": session.concept,
            "difficulty": session.difficulty,
            "total_questions": total,
            "correct_answers": correct_count,
            "score_percentage": score_pct,
            "results": detailed_results,
            "updated_mastery": updated_mastery,
            "associated_revision_task_id": session.revision_task_id,
            "learning_feedback": feedback
        }

    @staticmethod
    def get_practice_history(
        db: Session,
        student_id: int,
        course_id: Optional[int] = None
    ) -> List[Dict[str, Any]]:
        """
        Retrieves practice attempt history for a student.
        """
        query = db.query(AdaptivePracticeSession).filter(
            AdaptivePracticeSession.student_id == student_id
        )
        if course_id:
            query = query.filter(AdaptivePracticeSession.course_id == course_id)

        sessions = query.order_by(desc(AdaptivePracticeSession.created_at)).all()
        course_cache: Dict[int, str] = {}

        history = []
        for s in sessions:
            if s.course_id not in course_cache:
                c = db.query(Course).filter(Course.id == s.course_id).first()
                course_cache[s.course_id] = c.title if c else f"Course #{s.course_id}"

            history.append({
                "practice_id": s.id,
                "course_id": s.course_id,
                "course_title": course_cache[s.course_id],
                "concept": s.concept,
                "difficulty": s.difficulty,
                "status": s.status,
                "total_questions": s.num_questions,
                "correct_answers": s.correct_answers,
                "score_percentage": s.score_percentage,
                "created_at": s.created_at,
                "completed_at": s.completed_at
            })

        return history
