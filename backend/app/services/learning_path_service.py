"""
LEARNING PATH SERVICE (Phase 5 - Stage 1)
=========================================
Implements the prerequisite-aware personalized learning path engine:
1. Validates and manages concept and module prerequisites (DAG validation, cycle detection).
2. Reads course module structure and student's concept mastery from LearnerProfile.
3. Evaluates prerequisite fulfillment using standard thresholds (Mastered >= 0.75, Weak <= 0.40).
4. Recommends the optimal next lesson with clear evidence-backed explanations.
5. Gracefully falls back to linear course sequence when prerequisite data is absent.
"""

import logging
from typing import Dict, Any, List, Optional, Set
from sqlalchemy.orm import Session
from sqlalchemy import and_, or_

from app.models.course import Course, Module, Enrollment, VideoKnowledge
from app.models.prerequisite import CourseConceptPrerequisite
from app.services.learning_profile_service import (
    LearningProfileService,
    MASTERY_STRONG_THRESHOLD,
    MASTERY_WEAK_THRESHOLD,
    _safe_json
)

logger = logging.getLogger(__name__)


class PrerequisiteValidationError(Exception):
    """Raised when a prerequisite relationship violates DAG constraints."""
    pass


class LearningPathService:
    """
    Manages course concept prerequisites and produces personalized learning paths.
    """

    # -------------------------------------------------------------------------
    # 1. Prerequisite Validation and Graph Management
    # -------------------------------------------------------------------------
    @classmethod
    def validate_and_add_prerequisite(
        cls,
        db: Session,
        course_id: int,
        concept: str,
        prerequisite_concept: str,
        module_id: Optional[int] = None,
        prerequisite_module_id: Optional[int] = None
    ) -> CourseConceptPrerequisite:
        """
        Validates constraints and persists a new prerequisite relationship:
        - Rejects self-dependencies (concept == prerequisite_concept).
        - Validates module ownership (modules must belong to the specified course).
        - Rejects duplicates.
        - Detects and rejects circular dependencies (cycle detection).
        """
        c_clean = (concept or "").strip().lower()
        p_clean = (prerequisite_concept or "").strip().lower()

        if not c_clean or not p_clean:
            raise PrerequisiteValidationError("Concept and prerequisite concept names cannot be blank.")

        if c_clean == p_clean:
            raise PrerequisiteValidationError(
                f"Self-dependency prohibited: Concept '{concept}' cannot depend on itself."
            )

        # Validate modules belong to course if provided
        if module_id is not None:
            m = db.query(Module).filter(Module.id == module_id, Module.course_id == course_id).first()
            if not m:
                raise PrerequisiteValidationError(f"Target module {module_id} does not belong to course {course_id}.")

        if prerequisite_module_id is not None:
            pm = db.query(Module).filter(Module.id == prerequisite_module_id, Module.course_id == course_id).first()
            if not pm:
                raise PrerequisiteValidationError(
                    f"Prerequisite module {prerequisite_module_id} does not belong to course {course_id}."
                )

        # Check existing duplicate
        existing = db.query(CourseConceptPrerequisite).filter(
            CourseConceptPrerequisite.course_id == course_id,
            CourseConceptPrerequisite.concept == c_clean,
            CourseConceptPrerequisite.prerequisite_concept == p_clean
        ).first()

        if existing:
            raise PrerequisiteValidationError(
                f"Duplicate relationship: '{concept}' already depends on '{prerequisite_concept}' in this course."
            )

        # Cycle Detection: Adding edge c_clean -> p_clean (c_clean depends on p_clean).
        # A cycle will be formed if there is already an existing path from p_clean to c_clean.
        existing_rules = db.query(CourseConceptPrerequisite).filter(
            CourseConceptPrerequisite.course_id == course_id
        ).all()

        adj: Dict[str, Set[str]] = {}
        for r in existing_rules:
            adj.setdefault(r.concept, set()).add(r.prerequisite_concept)

        # Check if c_clean is reachable from p_clean
        visited = set()
        queue = [p_clean]
        while queue:
            curr = queue.pop(0)
            if curr == c_clean:
                raise PrerequisiteValidationError(
                    f"Circular prerequisite detected: '{concept}' cannot depend on '{prerequisite_concept}' "
                    f"because '{prerequisite_concept}' already depends directly or indirectly on '{concept}'."
                )
            if curr not in visited:
                visited.add(curr)
                queue.extend(adj.get(curr, set()) - visited)

        # Create and save
        prereq = CourseConceptPrerequisite(
            course_id=course_id,
            concept=c_clean,
            prerequisite_concept=p_clean,
            module_id=module_id,
            prerequisite_module_id=prerequisite_module_id
        )
        db.add(prereq)
        db.commit()
        db.refresh(prereq)
        return prereq

    @classmethod
    def get_course_prerequisites(cls, db: Session, course_id: int) -> List[Dict[str, Any]]:
        """Returns all registered concept prerequisite relationships for a course."""
        rules = db.query(CourseConceptPrerequisite).filter(
            CourseConceptPrerequisite.course_id == course_id
        ).all()

        return [
            {
                "id": r.id,
                "course_id": r.course_id,
                "concept": r.concept,
                "prerequisite_concept": r.prerequisite_concept,
                "module_id": r.module_id,
                "prerequisite_module_id": r.prerequisite_module_id,
                "created_at": r.created_at.isoformat() if r.created_at else None
            }
            for r in rules
        ]

    @classmethod
    def delete_prerequisite(cls, db: Session, course_id: int, prerequisite_id: int) -> bool:
        """Deletes a prerequisite rule if it belongs to the given course."""
        rule = db.query(CourseConceptPrerequisite).filter(
            CourseConceptPrerequisite.id == prerequisite_id,
            CourseConceptPrerequisite.course_id == course_id
        ).first()
        if not rule:
            return False

        db.delete(rule)
        db.commit()
        return True

    # -------------------------------------------------------------------------
    # 2. Personalized Learning Path Generation
    # -------------------------------------------------------------------------
    @classmethod
    def generate_learning_path(
        cls,
        db: Session,
        student_id: int,
        course_id: int
    ) -> Dict[str, Any]:
        """
        Generates a personalized, prerequisite-aware learning path for a student in a course.
        - Reads module sequence and extracted concepts.
        - Evaluates student's concept mastery from LearnerProfile.
        - Identifies prerequisite blockers.
        - Recommends the optimal next module with clear evidence-backed reasoning.
        """
        course = db.query(Course).filter(Course.id == course_id).first()
        if not course:
            return {}

        modules = db.query(Module).filter(
            Module.course_id == course_id
        ).order_by(Module.order.asc(), Module.id.asc()).all()

        # Check enrollment
        enrollment = db.query(Enrollment).filter(
            Enrollment.student_id == student_id,
            Enrollment.course_id == course_id
        ).first()

        course_progress = float(enrollment.progress_percentage or 0.0) if enrollment else 0.0
        is_course_completed = bool(enrollment.is_completed) if enrollment else False

        # Load student profile & concept masteries
        profile = LearningProfileService.get_or_create_profile(db, student_id)
        mastery_map: Dict[str, Any] = _safe_json(profile.concept_mastery, {})

        # Load course prerequisites
        prereq_rules = db.query(CourseConceptPrerequisite).filter(
            CourseConceptPrerequisite.course_id == course_id
        ).all()

        # Build concept -> prerequisites dictionary (case-insensitive keys)
        concept_prereqs: Dict[str, List[CourseConceptPrerequisite]] = {}
        for r in prereq_rules:
            key = (r.concept or "").strip().lower()
            concept_prereqs.setdefault(key, []).append(r)

        # Build module concept map using VideoKnowledge or fallback
        module_knowledge = db.query(VideoKnowledge).filter(
            VideoKnowledge.course_id == course_id
        ).all()
        vk_map = {vk.module_id: vk for vk in module_knowledge if vk.module_id}

        # Analyze each module
        path_items = []
        blocked_items = []
        ready_items = []
        completed_items = []

        # If student has progress, approximate module completion based on percentage
        # or module index
        total_mods = len(modules)
        completed_mod_count = round((course_progress / 100.0) * total_mods) if total_mods > 0 else 0

        for idx, mod in enumerate(modules):
            # Discover concepts taught in this module
            vk = vk_map.get(mod.id)
            concepts_taught: List[str] = []
            if vk and vk.concepts and isinstance(vk.concepts, list):
                concepts_taught = [str(c).strip().lower() for c in vk.concepts]
            elif mod.title:
                concepts_taught = [mod.title.strip().lower()]

            # Also check if any prerequisite targets this module explicitly
            for r in prereq_rules:
                r_c = (r.concept or "").strip().lower()
                if r.module_id == mod.id and r_c not in concepts_taught:
                    concepts_taught.append(r_c)

            # Evaluate concepts and prerequisites
            mod_prereq_status = "satisfied"
            missing_prereqs = []
            concept_statuses = []

            for c in concepts_taught:
                c_data = mastery_map.get(c, {})
                c_score = float(c_data.get("score", 0.5)) if isinstance(c_data, dict) else float(c_data)
                c_attempts = int(c_data.get("attempts", 0)) if isinstance(c_data, dict) else 0

                c_status = (
                    "mastered" if c_score >= MASTERY_STRONG_THRESHOLD else
                    ("weak" if (c_score <= MASTERY_WEAK_THRESHOLD and c_attempts > 0) else "in_progress")
                )

                concept_statuses.append({
                    "concept": c,
                    "score": round(c_score, 2),
                    "score_percentage": round(c_score * 100, 1),
                    "status": c_status,
                    "attempts": c_attempts
                })

                # Check prerequisites for this concept
                for rule in concept_prereqs.get(c, []):
                    p_name = (rule.prerequisite_concept or "").strip().lower()
                    p_data = mastery_map.get(p_name, {})
                    p_score = float(p_data.get("score", 0.5)) if isinstance(p_data, dict) else float(p_data)
                    p_attempts = int(p_data.get("attempts", 0)) if isinstance(p_data, dict) else 0

                    # A prerequisite is blocking if student has attempted it and scored weak (<= 0.40)
                    is_weak = p_score <= MASTERY_WEAK_THRESHOLD and p_attempts > 0
                    if is_weak:
                        mod_prereq_status = "blocked"
                        missing_prereqs.append({
                            "prerequisite_concept": p_name,
                            "for_concept": c,
                            "current_score_percentage": round(p_score * 100, 1),
                            "prerequisite_module_id": rule.prerequisite_module_id,
                            "reason": f"Prerequisite '{p_name}' is weak ({round(p_score*100)}% mastery). Practice recommended before continuing."
                        })

            # A module is considered completed if marked in progress/completion,
            # or if the student has already demonstrated mastery of its core concepts
            is_concepts_mastered = len(concept_statuses) > 0 and all(cs["status"] == "mastered" for cs in concept_statuses)
            is_mod_completed = (idx < completed_mod_count) or (is_course_completed) or is_concepts_mastered

            # Determine item status
            if is_mod_completed and mod_prereq_status != "blocked":
                item_status = "completed"
            elif mod_prereq_status == "blocked":
                item_status = "blocked"
            else:
                item_status = "ready"

            path_item = {
                "module_id": mod.id,
                "order": mod.order,
                "title": mod.title,
                "duration_minutes": mod.duration_minutes,
                "video_url": mod.video_url,
                "status": item_status,
                "concepts": concept_statuses,
                "missing_prerequisites": missing_prereqs,
                "unmet_prerequisites": missing_prereqs
            }
            path_items.append(path_item)

            if item_status == "completed":
                completed_items.append(path_item)
            elif item_status == "blocked":
                blocked_items.append(path_item)
            else:
                ready_items.append(path_item)

        # ---------------------------------------------------------------------
        # 3. Formulate Recommended Next Lesson & Educational Rationale
        # ---------------------------------------------------------------------
        recommended_module = None
        recommendation_type = "next_lesson"
        rationale = ""
        is_blocked = len(blocked_items) > 0

        if total_mods == 0:
            rationale = "No modules published for this course yet."
        elif is_course_completed or (completed_mod_count >= total_mods and not blocked_items):
            # All modules completed
            lowest_concept_item = None
            if path_items:
                for pi in path_items:
                    for cs in pi["concepts"]:
                        if cs["status"] in ("weak", "in_progress"):
                            lowest_concept_item = pi
                            break
                    if lowest_concept_item:
                        break

            if lowest_concept_item:
                recommended_module = lowest_concept_item
                recommendation_type = "reinforcement"
                rationale = (
                    f"Course completed! Recommended refresher: Review '{lowest_concept_item['title']}' "
                    f"to solidify conceptual mastery."
                )
            else:
                recommended_module = path_items[0] if path_items else None
                recommendation_type = "completed"
                rationale = "Outstanding! You have mastered and completed all modules in this course curriculum."

        elif blocked_items and (not ready_items or blocked_items[0]["order"] <= (ready_items[0]["order"] if ready_items else 999999)):
            # The next module in progression is blocked by a prerequisite!
            first_blocked = blocked_items[0]
            recommendation_type = "prerequisite_remediation"

            first_missing = first_blocked["missing_prerequisites"][0]
            p_mod_id = first_missing.get("prerequisite_module_id")

            # Try to find the module that teaches this prerequisite
            prereq_module_match = next((pi for pi in path_items if pi["module_id"] == p_mod_id), None)
            if not prereq_module_match:
                prereq_module_match = next(
                    (pi for pi in path_items if any(c["concept"] == first_missing["prerequisite_concept"] for c in pi["concepts"])),
                    None
                )

            if prereq_module_match:
                recommended_module = prereq_module_match
                rationale = (
                    f"Progress on '{first_blocked['title']}' is paused. We recommend reviewing "
                    f"'{prereq_module_match['title']}' because '{first_missing['prerequisite_concept']}' is a required prerequisite."
                )
            else:
                recommended_module = first_blocked
                rationale = (
                    f"Progression paused on '{first_blocked['title']}': {first_missing['reason']}"
                )

        elif ready_items:
            # Pick the next ready module in sequence
            recommended_module = ready_items[0]
            recommendation_type = "next_lesson"

            # Check if student has no learning history
            has_learning_history = len(mastery_map) > 0 or course_progress > 0
            if not has_learning_history:
                rationale = (
                    f"Welcome to {course.title}! Start with '{recommended_module['title']}' "
                    f"to establish core foundations."
                )
            elif completed_mod_count > 0:
                prev_title = path_items[completed_mod_count - 1]["title"] if completed_mod_count <= len(path_items) else "the previous unit"
                rationale = (
                    f"Following completion of '{prev_title}', proceed to '{recommended_module['title']}' "
                    f"to advance your learning path."
                )
            else:
                rationale = (
                    f"Recommended next lesson: '{recommended_module['title']}'. All prerequisite concepts are fulfilled."
                )
        else:
            # Fallback to first module in curriculum
            recommended_module = path_items[0] if path_items else None
            recommendation_type = "linear_fallback"
            rationale = "Continue with the standard course curriculum order."

        return {
            "course_id": course.id,
            "course_title": course.title,
            "total_modules": total_mods,
            "completed_modules": len(completed_items),
            "course_progress_percentage": course_progress,
            "is_course_completed": is_course_completed,
            "has_prerequisites": len(prereq_rules) > 0,
            "is_blocked_by_prerequisite": is_blocked,
            "recommended_next_module": {
                "module_id": recommended_module["module_id"] if recommended_module else None,
                "order": recommended_module["order"] if recommended_module else None,
                "title": recommended_module["title"] if recommended_module else None,
                "recommendation_type": recommendation_type,
                "rationale": rationale
            } if recommended_module else None,
            "learning_path": path_items
        }
