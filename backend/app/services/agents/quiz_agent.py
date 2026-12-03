import hashlib
import logging
from typing import Dict, Any, Optional, List
from app.services.ai_provider import get_ai_provider

logger = logging.getLogger(__name__)

# Scoped in-memory question bank: {cache_key: List[Dict[str, Any]]}
_QUESTION_BANK: Dict[str, List[Dict[str, Any]]] = {}

def compute_question_hash(topic: str, q_text: str, options: List[Any]) -> str:
    """Generate a deterministic 12-char ID hash for a question."""
    normalized_text = (q_text or "").strip().lower()
    normalized_opts = "".join(str(o).strip().lower() for o in options)
    raw = f"{topic.lower()}_{normalized_text}_{normalized_opts}"
    return hashlib.md5(raw.encode("utf-8")).hexdigest()[:12]

class QuizAgent:
    """
    QUIZ AGENT: Generates state-adapted micro-quizzes strictly grounded in educational content,
    with scoped de-duplication question banking to prevent repeated questions across multiple quiz attempts.
    """

    @staticmethod
    def _build_cache_key(course_id: Optional[int], module_id: Optional[int], topic: str) -> str:
        c = course_id if course_id is not None else 0
        m = module_id if module_id is not None else 0
        t = (topic or "").strip().lower()
        return f"c{c}_m{m}_{t}"

    @classmethod
    def has_cached_quiz(
        cls,
        course_id: Optional[int],
        module_id: Optional[int],
        topic: str,
        exclude_question_ids: Optional[List[str]] = None,
        min_count: int = 3
    ) -> bool:
        cache_key = cls._build_cache_key(course_id, module_id, topic)
        if cache_key not in _QUESTION_BANK:
            return False
        bank = _QUESTION_BANK[cache_key]
        excluded = set(str(x) for x in (exclude_question_ids or []))
        available = [
            q for q in bank
            if str(q.get("question_hash", "")) not in excluded
            and str(q.get("id", "")) not in excluded
            and str(q.get("question_id", "")) not in excluded
        ]
        return len(available) >= min_count

    @classmethod
    def invalidate_cache(cls, course_id: Optional[int] = None, module_id: Optional[int] = None) -> None:
        """Clear question bank when course or module content changes."""
        global _QUESTION_BANK
        if course_id is None and module_id is None:
            _QUESTION_BANK.clear()
            return

        keys_to_delete = []
        for key in _QUESTION_BANK:
            if course_id is not None and key.startswith(f"c{course_id}_"):
                keys_to_delete.append(key)
            elif module_id is not None and f"_m{module_id}_" in key:
                keys_to_delete.append(key)

        for k in keys_to_delete:
            _QUESTION_BANK.pop(k, None)

    @classmethod
    def generate_adaptive_quiz(
        cls,
        topic: str,
        target_affect: str = "CONFUSION",
        num_questions: int = 3,
        course_id: Optional[int] = None,
        module_id: Optional[int] = None,
        context: Optional[str] = None,
        video_knowledge: Optional[Dict[str, Any]] = None,
        exclude_question_ids: Optional[List[str]] = None,
        session_index: int = 0,
        bypass_cache: bool = False
    ) -> Dict[str, Any]:
        cache_key = cls._build_cache_key(course_id, module_id, topic)
        excluded = set(str(x) for x in (exclude_question_ids or []))

        # Initialize bank if not exists
        if cache_key not in _QUESTION_BANK:
            _QUESTION_BANK[cache_key] = []

        bank = _QUESTION_BANK[cache_key]

        # Check available unseen questions in bank
        unseen_questions = [
            q for q in bank
            if str(q.get("question_hash", "")) not in excluded
            and str(q.get("id", "")) not in excluded
            and str(q.get("question_id", "")) not in excluded
        ]

    @classmethod
    def _synthesize_grounded_questions(
        cls,
        topic: str,
        video_knowledge: Optional[Dict[str, Any]],
        context: Optional[str],
        count: int = 3
    ) -> List[Dict[str, Any]]:
        """Synthesize accurate, grounded questions from video knowledge and context."""
        synthesized: List[Dict[str, Any]] = []
        if not video_knowledge:
            return synthesized

        definitions = video_knowledge.get("definitions") or {}
        concepts = video_knowledge.get("concepts") or []
        important_points = video_knowledge.get("important_points") or []

        # 1. Generate definition-based questions
        for concept, defn in definitions.items():
            if len(defn) > 15:
                # Distractor definitions from other concepts
                other_defns = [d for c, d in definitions.items() if c != concept]
                distractors = other_defns[:3]
                while len(distractors) < 3:
                    distractors.append(f"A non-standard approach to {topic} that lacks formal verification.")
                options = [defn] + distractors[:3]
                q_text = f"In the study of {topic}, which of the following accurately describes '{concept}'?"
                q_hash = compute_question_hash(topic, q_text, options)
                synthesized.append({
                    "id": q_hash,
                    "question_id": q_hash,
                    "question_hash": q_hash,
                    "question": q_text,
                    "options": options,
                    "correct_index": 0,
                    "correct_answer": 0,
                    "correct_option_index": 0,
                    "correct": 0,
                    "explanation": f"According to lesson definitions, {concept} is defined as: {defn}",
                    "topic": topic
                })

        # 2. Generate important takeaway questions
        for pt in important_points:
            if len(pt) > 20:
                options = [
                    pt,
                    f"Always prioritize speed over correctness in {topic}.",
                    f"Avoid testing edge cases until the production release.",
                    f"Memory consumption does not matter when working with {topic}."
                ]
                q_text = f"Which of the following is a key takeaway emphasized in the lesson for {topic}?"
                q_hash = compute_question_hash(topic, q_text, options)
                synthesized.append({
                    "id": q_hash,
                    "question_id": q_hash,
                    "question_hash": q_hash,
                    "question": q_text,
                    "options": options,
                    "correct_index": 0,
                    "correct_answer": 0,
                    "correct_option_index": 0,
                    "correct": 0,
                    "explanation": f"A core takeaway from this lesson: {pt}",
                    "topic": topic
                })

        return synthesized

    @classmethod
    def generate_adaptive_quiz(
        cls,
        topic: str,
        target_affect: str = "CONFUSION",
        num_questions: int = 3,
        course_id: Optional[int] = None,
        module_id: Optional[int] = None,
        context: Optional[str] = None,
        video_knowledge: Optional[Dict[str, Any]] = None,
        exclude_question_ids: Optional[List[str]] = None,
        session_index: int = 0,
        bypass_cache: bool = False
    ) -> Dict[str, Any]:
        cache_key = cls._build_cache_key(course_id, module_id, topic)
        excluded = set(str(x) for x in (exclude_question_ids or []))

        # Initialize bank if not exists
        if cache_key not in _QUESTION_BANK:
            _QUESTION_BANK[cache_key] = []

        bank = _QUESTION_BANK[cache_key]

        # Check available unseen questions in bank
        unseen_questions = [
            q for q in bank
            if str(q.get("question_hash", "")) not in excluded
            and str(q.get("id", "")) not in excluded
            and str(q.get("question_id", "")) not in excluded
        ]

        generation_source = "cached_bank"
        # If we need more questions, generate fresh diverse questions from AI Provider
        if len(unseen_questions) < num_questions or bypass_cache:
            provider = get_ai_provider()
            generated = provider.generate_quiz(
                topic=topic,
                target_affect=target_affect,
                num_questions=num_questions + 3,  # Generate slightly larger pool for future variety
                context=context,
                video_knowledge=video_knowledge
            )
            if isinstance(generated, dict) and generated.get("generation_source"):
                generation_source = str(generated["generation_source"])

            if generated and isinstance(generated, dict) and "questions" in generated:
                for q in generated["questions"]:
                    if isinstance(q, dict):
                        q_text = str(q.get("question") or q.get("text") or "")
                        opts = q.get("options") or []
                        c_idx = int(q.get("correct_index", q.get("correct_answer", q.get("correct", 0))))
                        q_hash = compute_question_hash(topic, q_text, opts)
                        q["question_hash"] = q_hash
                        q["question_id"] = q_hash
                        q["id"] = q_hash
                        q["correct_index"] = c_idx
                        q["correct_answer"] = c_idx
                        q["correct_option_index"] = c_idx
                        q["correct"] = c_idx

                        # Add to bank if not already present
                        if not any(existing.get("question_hash") == q_hash for existing in bank):
                            bank.append(q)

            # If still short of unseen questions, synthesize from video knowledge
            unseen_questions = [
                q for q in bank
                if str(q.get("question_hash", "")) not in excluded
                and str(q.get("id", "")) not in excluded
                and str(q.get("question_id", "")) not in excluded
            ]
            if len(unseen_questions) < num_questions and video_knowledge:
                synth = cls._synthesize_grounded_questions(topic, video_knowledge, context, count=num_questions)
                for sq in synth:
                    if not any(existing.get("question_hash") == sq["question_hash"] for existing in bank):
                        bank.append(sq)

        # Re-query unseen questions from bank
        unseen_questions = [
            q for q in bank
            if str(q.get("question_hash", "")) not in excluded
            and str(q.get("id", "")) not in excluded
            and str(q.get("question_id", "")) not in excluded
        ]

        # If pool is strictly exhausted, fall back to bank without crashing, but prioritize unseen
        selected_questions: List[Dict[str, Any]]
        if len(unseen_questions) >= num_questions:
            selected_questions = unseen_questions[:num_questions]
        elif len(unseen_questions) > 0:
            selected_questions = unseen_questions + [q for q in bank if q not in unseen_questions]
            selected_questions = selected_questions[:num_questions]
        else:
            selected_questions = bank[:num_questions]

        # Assign stable question IDs, synchronize answer indexes and preserve question_hash
        formatted_questions = []
        for i, q in enumerate(selected_questions):
            q_copy = dict(q)
            q_text = str(q_copy.get("question") or q_copy.get("text") or "")
            opts = q_copy.get("options") or []
            c_idx = int(q_copy.get("correct_index", q_copy.get("correct_answer", q_copy.get("correct_option_index", q_copy.get("correct", 0)))))
            q_hash = q_copy.get("question_hash") or compute_question_hash(topic, q_text, opts)
            q_copy["question_hash"] = q_hash
            q_copy["question_id"] = q_hash
            q_copy["id"] = q_hash
            q_copy["raw_id"] = i + 1
            q_copy["correct_index"] = c_idx
            q_copy["correct_answer"] = c_idx
            q_copy["correct_option_index"] = c_idx
            q_copy["correct"] = c_idx
            formatted_questions.append(q_copy)

        return {
            "quiz_id": (session_index * 100) + 1,
            "title": f"Adaptive Knowledge Check: {topic}",
            "target_affect": target_affect,
            "generation_source": generation_source,
            "questions": formatted_questions
        }
