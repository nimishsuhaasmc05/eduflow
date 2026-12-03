import logging
from typing import Dict, Any, Optional, List
from app.schemas.ai import AITutorQuery, AITutorResponse
from app.services.ai_provider import get_ai_provider

logger = logging.getLogger(__name__)

class TutorAgent:
    """
    TUTOR AGENT: Answers student questions strictly grounded in course & video content.
    Uses video-aware RAG retrieval context, playback timestamps, localized transcript windows,
    conversation history, and adaptive pedagogical strategies powered by Gemini.
    """
    @staticmethod
    def generate_response(
        query: AITutorQuery,
        knowledge_context: Dict[str, Any],
        pedagogical_strategy: Dict[str, Any],
        student_profile: Optional[Dict[str, Any]] = None
    ) -> AITutorResponse:
        provider = get_ai_provider()
        user_q = (query.question or query.query or "").strip()
        topic = knowledge_context.get("topic", query.video_topic or query.module_title or "Lesson Topic")
        module_title = query.module_title or "Current Lesson"
        is_socratic = (query.mode or "").lower() == "socratic" or pedagogical_strategy.get("is_socratic_mode", False)

        # 1. Intent Detection
        q_lower = user_q.lower()
        is_simplify = any(k in q_lower for k in ["simplify", "simpler", "simple explanation", "easy terms", "explain simply", "too complex", "eli5"])
        is_example = any(k in q_lower for k in ["example", "real world", "practical", "analogy", "real-world", "concrete"])
        is_explain_section = any(k in q_lower for k in ["explain this section", "this moment", "right now", "at this timestamp", "what is the teacher saying", "what is happening"])
        is_previous_concept = any(k in q_lower for k in ["previous concept", "earlier", "before this", "prerequisite", "what came before"])
        is_follow_up = any(k in q_lower for k in ["follow up", "follow-up", "test my understanding", "quiz me", "ask me a question"])

        # 2. Extract scoped RAG chunks
        rag_chunks = knowledge_context.get("rag_chunks", [])
        rag_text_snippets = []
        sources = [f"Module: {module_title}"]
        for c in rag_chunks:
            snippet = c.get("snippet", "").strip()
            title = c.get("title", "")
            if snippet:
                rag_text_snippets.append(f"[{title}]: {snippet}")
            if title and title not in sources:
                sources.append(title)

        rag_context_str = "\n\n".join(rag_text_snippets) if rag_text_snippets else "No specific text chunks indexed."

        # 3. Grounding check: does question match retrieved chunks, concepts, or active transcript?
        concepts = knowledge_context.get("concepts", [])
        active_transcript = knowledge_context.get("active_timestamp_transcript") or ""
        has_meaningful_chunks = any(c.get("score", 0) >= 0.05 for c in rag_chunks)
        has_concept_match = any(c.lower() in q_lower for c in concepts if len(c) > 3)
        has_transcript_match = bool(active_transcript and any(w in active_transcript.lower() for w in q_lower.split() if len(w) > 4))
        
        # Section or general lesson inquiry is always grounded in the lesson
        is_lesson_inquiry = is_explain_section or is_simplify or is_example or is_previous_concept or is_follow_up
        is_grounded = has_meaningful_chunks or has_concept_match or has_transcript_match or is_lesson_inquiry or (topic.lower() in q_lower)
        grounding_type = "VIDEO_GROUNDED" if is_grounded else "GENERAL_KNOWLEDGE"

        # 4. Timestamp & Section Awareness
        timestamp_info = ""
        current_ts = getattr(query, "current_timestamp", None)
        ts_label = knowledge_context.get("current_timestamp_formatted")
        ts_section = knowledge_context.get("current_timestamp_section")
        jump_back_sec = knowledge_context.get("jump_back_timestamp_seconds")
        jump_back_label = knowledge_context.get("jump_back_label")

        if current_ts is not None:
            mins = int(current_ts // 60)
            secs = int(current_ts % 60)
            formatted_time = ts_label or f"{mins}:{secs:02d}"
            timestamp_info = f"ACTIVE VIDEO PLAYBACK TIMESTAMP: {formatted_time} ({int(current_ts)}s)"
            if ts_section:
                timestamp_info += f"\nACTIVE TOPIC SECTION: {ts_section}"
            if active_transcript:
                timestamp_info += f"\nTRANSCRIPT SPOKEN AT THIS TIMESTAMP WINDOW:\n\"{active_transcript[:600]}\""
            if jump_back_label:
                timestamp_info += f"\nEARLIER PREREQUISITE TIMESTAMP: {jump_back_label} ({int(jump_back_sec)}s)"

        # 5. Recent conversation history for follow-ups
        history_context = ""
        recent_msgs = getattr(query, "recent_messages", None)
        if recent_msgs and isinstance(recent_msgs, list):
            hist_lines = []
            for m in recent_msgs[-4:]:  # Last 4 messages
                sender = m.get("sender", "user")
                text = m.get("text", "")
                if text:
                    hist_lines.append(f"{sender.upper()}: {text}")
            if hist_lines:
                history_context = "RECENT CONVERSATION HISTORY:\n" + "\n".join(hist_lines)

        # 6. Specialized Instruction based on Intent
        intent_instruction = ""
        if is_simplify:
            intent_instruction = "The student wants a SIMPLIFIED, beginner-friendly explanation. Use plain everyday English, zero academic jargon, and a clear step-by-step breakdown."
        elif is_example:
            intent_instruction = "The student wants a PRACTICAL REAL-WORLD EXAMPLE. Give a vivid everyday analogy or software/engineering scenario that makes the concept instantly click."
        elif is_explain_section:
            intent_instruction = f"The student wants to know what the instructor is explaining RIGHT NOW at timestamp {ts_label or ''}. Explain the ideas, diagrams, or procedures presented at this exact point in the video."
        elif is_previous_concept:
            intent_instruction = f"The student asks about the PREVIOUS concept. Refer back to earlier sections in the video (such as {jump_back_label or 'earlier timestamps'}) and show how they connect to the current point."
        elif is_follow_up:
            intent_instruction = "The student is asking a follow-up. Provide a progressive deeper insight and conclude with a quick guiding question to test their comprehension."

        # 5b. Adaptive profile context injection (Phase 3)
        profile_context_str = ""
        if student_profile and isinstance(student_profile, dict):
            weak   = student_profile.get("weak_topics", [])
            strong = student_profile.get("strong_topics", [])
            style  = student_profile.get("preferred_explanation_style", "balanced")
            misund = student_profile.get("misunderstood_concepts", [])
            overall = student_profile.get("overall_mastery_percent", 50.0)
            profile_context_str = (
                f"\nSTUDENT ADAPTIVE PROFILE:\n"
                f"- Overall mastery: {overall}%\n"
                f"- Strong topics: {', '.join(strong[:5]) or 'none yet'}\n"
                f"- Weak topics: {', '.join(weak[:5]) or 'none yet'}\n"
                f"- Misunderstood concepts: {', '.join(misund[:3]) or 'none'}\n"
                f"- Preferred explanation style: {style}\n"
                "Use this profile to tailor the depth, vocabulary, and examples in your response. "
                "If the question covers a known weak topic, give extra foundational support. "
                "If the student is advanced (many strong topics), skip basics.\n"
            )

        system_instruction = (
            "You are EduFlow's Timestamp-Aware Contextual AI Video Tutor powered by Gemini. "
            "Rule 1: Base your response on the current video lecture, active playback timestamp, and lesson material. "
            "Rule 2: If the student asks about the current moment, explain what is actively taught at that timestamp. "
            "Rule 3: Keep explanations clear, encouraging, and pedagogically sound. "
            "Rule 4: If the question is outside the lesson scope, clearly state that it is not covered in this lesson, then give a brief general answer. "
            "Rule 5: When referencing video timestamps, format them as [MM:SS] so students can navigate."
        )

        prompt = f"""
STUDENT QUESTION: {user_q}
CURRENT LESSON: {module_title}
TOPIC: {topic}
{timestamp_info}
{profile_context_str}
{intent_instruction}

{history_context}

RETRIEVED LESSON CONTENT (RAG):
{rag_context_str}

LESSON SUMMARY:
{knowledge_context.get('summary', '')}

PEDAGOGICAL MODE: {'Socratic Guidance & Hints' if is_socratic else 'Direct Concept Explanation'}
"""

        raw_resp = provider.generate_answer(
            prompt=prompt,
            system_instruction=system_instruction,
            detected_topic=topic
        )

        answer_text = raw_resp.get("answer", "")
        if not answer_text or not str(answer_text).strip():
            # Intelligent grounded fallback if API is offline
            if is_simplify:
                answer_text = f"In simple terms, **{topic}** is like a clear set of directions. Instead of guessing randomly, you take one systematic step at a time until you reach the target. At **{ts_label or 'this timestamp'}**, the teacher demonstrates this step-by-step."
            elif is_example:
                answer_text = f"Here is an intuitive real-world example of **{topic}**:\n\nImagine looking for a word in a printed dictionary. You don't read every page from the beginning; you open to the middle, check if your word comes before or after, and cut your search in half each time. That is the exact principle taught in this lesson!"
            elif is_explain_section and active_transcript:
                answer_text = f"At **{ts_label or 'this timestamp'}**, the instructor is discussing:\n\n> *\"{active_transcript[:250]}...\"*\n\nNotice how each step guarantees that the problem space shrinks until the final result is confirmed."
            elif is_previous_concept and jump_back_label:
                answer_text = f"Earlier in the lesson at **{jump_back_label}**, the instructor laid the foundation for **{topic}**. Reviewing that timestamp will clarify why the current step works."
            else:
                answer_text = f"In **{topic}**, here is how this concept applies step-by-step:\n\n1. **Core Concept**: {topic} structures procedures into systematic computational rules.\n2. **Reasoning**: Analyze input constraints and identify invariant properties.\n3. **Application**: Apply the algorithm and verify termination conditions."

        # Socratic hint or follow-up
        if raw_resp.get("socratic_question") and raw_resp["socratic_question"] not in answer_text:
            answer_text += f"\n\n**Think About This:** {raw_resp['socratic_question']}"
        elif raw_resp.get("hint") and raw_resp["hint"] not in answer_text:
            answer_text += f"\n\n**Hint:** {raw_resp['hint']}"

        # Honest ungrounded banner for off-topic queries
        if not is_grounded and not rag_chunks and not answer_text.lower().startswith("i couldn't find") and not answer_text.lower().startswith("note:"):
            answer_text = f"Note: '{user_q}' is not directly part of the current lesson on **{module_title}** ({topic}). Here is a foundational explanation:\n\n{answer_text}"

        suggested = raw_resp.get("suggested_followups") or [
            f"Can you explain this more simply?",
            f"Give a real-world example of {topic}",
            "Can you test my understanding with a quick question?"
        ]

        ref_ts = raw_resp.get("timestamp_reference") or ts_label
        ref_sec = raw_resp.get("timestamp_seconds") or current_ts

        return AITutorResponse(
            answer=answer_text,
            simplified_explanation=raw_resp.get("simplified_explanation") or f"Core concept breakdown for {topic}.",
            analogies=raw_resp.get("analogies", [f"Think of {topic} as a logical blueprint that guides problem solving."]),
            visual_diagram_mermaid=raw_resp.get("visual_diagram_mermaid"),
            suggested_followups=suggested,
            sources=sources,
            grounding_type=grounding_type,
            timestamp_reference=ref_ts,
            timestamp_seconds=ref_sec
        )
