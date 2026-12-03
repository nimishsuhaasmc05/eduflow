import json
import logging
from typing import Optional, Dict, Any, List
from sqlalchemy.orm import Session
from google.genai import types

from app.core.config import settings
from app.core.gemini_key_manager import GeminiKeyManager, build_genai_client
from app.models.course import Course, Module, VideoKnowledge
from app.models.explainer import VideoExplainerInteraction
from app.schemas.ai import VideoExplainerQuery, VideoExplainerResponse
from app.services.video_service import (
    extract_youtube_id,
    format_seconds_to_timestamp,
    fetch_timestamped_youtube_transcript,
    auto_fetch_youtube_transcript
)
from app.services.video_knowledge_service import VideoKnowledgeService
from app.services.activity_service import ActivityService
from app.services.gemini_service import UNTRUSTED_DATA_SYSTEM_RULE, wrap_untrusted_input

logger = logging.getLogger(__name__)

class VideoExplainerService:
    @staticmethod
    def explain_at_timestamp(
        db: Session,
        user_id: int,
        query: VideoExplainerQuery
    ) -> VideoExplainerResponse:
        """
        Analyzes a student's question at a specific video timestamp,
        finds the exact lecture context (window of currentTime +- 45 seconds),
        and prompts Gemini to answer strictly grounded in the video's content.
        """
        ts = max(0.0, float(query.timestamp_seconds))
        ts_label = format_seconds_to_timestamp(ts)

        # 1. Resolve Module and Course context
        mod = None
        course = None
        if query.module_id:
            mod = db.query(Module).filter(Module.id == query.module_id).first()
        if mod and not query.course_id:
            query.course_id = mod.course_id
        if query.course_id:
            course = db.query(Course).filter(Course.id == query.course_id).first()

        video_url = (mod.video_url if mod and mod.video_url else None) or query.video_url or ""
        module_title = (mod.title if mod else None) or (course.title if course else "Video Lesson")

        # 2. Retrieve VideoKnowledge cache strictly scoped to module_id (or video_url if module_id absent)
        vk = None
        try:
            if mod:
                vk = db.query(VideoKnowledge).filter(VideoKnowledge.module_id == mod.id).first()
            elif video_url:
                vk = db.query(VideoKnowledge).filter(VideoKnowledge.video_url == video_url).first()
            if not vk and video_url:
                vk = VideoKnowledgeService.get_or_create_knowledge(
                    db=db,
                    course_id=query.course_id,
                    module_id=query.module_id,
                    video_url=video_url,
                    title=module_title,
                    description=(mod.description if mod and mod.description else ""),
                    transcript=(mod.transcript if mod and mod.transcript else None),
                )
        except Exception as vk_err:
            logger.warning("VideoKnowledge lookup error in Explainer: %s", vk_err)

        video_topic = vk.detected_topic if vk else module_title
        timestamps_map = vk.timestamps if (vk and isinstance(vk.timestamps, dict)) else {}

        # 3. Find closest lesson section marker
        current_section = None
        nearest_jump_ts = None
        nearest_jump_label = None

        if timestamps_map:
            best_diff = 999999.0
            for label, marker in timestamps_map.items():
                marker_sec = None
                if isinstance(marker, (int, float)):
                    marker_sec = float(marker)
                elif isinstance(marker, str):
                    parts = marker.split(":")
                    try:
                        if len(parts) == 2:
                            marker_sec = float(parts[0]) * 60 + float(parts[1])
                        elif len(parts) == 3:
                            marker_sec = float(parts[0]) * 3600 + float(parts[1]) * 60 + float(parts[2])
                    except Exception:
                        pass
                
                if marker_sec is not None:
                    # Section active right now (last marker before or near ts)
                    diff = abs(ts - marker_sec)
                    if marker_sec <= ts + 15 and diff < best_diff:
                        best_diff = diff
                        current_section = f"{label} ({format_seconds_to_timestamp(marker_sec)})"
                    
                    # Also look for an earlier prerequisite section to jump back to if needed
                    if 0 < marker_sec < ts - 45:
                        nearest_jump_ts = marker_sec
                        nearest_jump_label = format_seconds_to_timestamp(marker_sec)

        # 4. Extract localized transcript segment (within currentTime - 45s to currentTime + 45s)
        window_start = max(0.0, ts - 45.0)
        window_end = ts + 45.0
        transcript_snippets = []
        grounded_quote = ""

        # First check persisted LessonKnowledgeSegment rows for this module
        if mod:
            try:
                from app.models.course import LessonKnowledgeSegment
                segs = (
                    db.query(LessonKnowledgeSegment)
                    .filter(LessonKnowledgeSegment.module_id == mod.id)
                    .order_by(LessonKnowledgeSegment.segment_index.asc())
                    .all()
                )
                for seg in segs:
                    s_sec = seg.start_seconds
                    e_sec = seg.end_seconds
                    if s_sec is None or e_sec is None:
                        continue
                    if (window_start <= s_sec <= window_end) or (window_start <= e_sec <= window_end) or (s_sec <= ts <= e_sec):
                        snippet = f"{seg.title}: {seg.source_evidence}".strip()
                        transcript_snippets.append(f"[{format_seconds_to_timestamp(s_sec)}] {snippet}")
            except Exception as seg_err:
                logger.debug("LessonKnowledgeSegment lookup note: %s", seg_err)

        # Check timestamped transcript from YouTube if no persisted segment matched
        if not transcript_snippets and video_url and ("youtube.com" in video_url or "youtu.be" in video_url):
            timestamped_items = fetch_timestamped_youtube_transcript(video_url)
            for item in timestamped_items:
                i_start = item["start"]
                i_end = i_start + item["duration"]
                if (window_start <= i_start <= window_end) or (window_start <= i_end <= window_end):
                    transcript_snippets.append(f"[{item['formatted_start']}] {item['text']}")

        if transcript_snippets:
            grounded_quote = " ".join([s.split("] ", 1)[-1] for s in transcript_snippets])
        else:
            full_t = (vk.transcript if vk and vk.transcript else None) or (mod.transcript if mod and mod.transcript else None)
            if full_t:
                if len(full_t) > 1200 and mod and (mod.duration_minutes or 0) > 0 and ts > 0:
                    total_sec = float(mod.duration_minutes) * 60.0
                    ratio = min(1.0, max(0.0, ts / max(1.0, total_sec)))
                    center = int(ratio * len(full_t))
                    start_idx = max(0, center - 600)
                    grounded_quote = full_t[start_idx : start_idx + 1200]
                else:
                    grounded_quote = full_t[:1200]

        # 5. Formulate prompt for Gemini
        system_instruction = (
            "You are EduFlow's Real-Time In-Video AI Explainer. "
            "A student paused the video at an exact timestamp to ask for clarification. "
            "Your objective is to explain what the instructor is discussing right at this moment in the video. "
            "Rule 1: Anchor your explanation directly in what is being taught at this timestamp. "
            "Rule 2: Speak directly, clearly, and supportively. "
            "Rule 3: If this moment relies on an earlier concept introduced in the video, cite that earlier timestamp. "
            "Rule 4: Do not hallucinate or mention camera telemetry. "
            f"Rule 5: {UNTRUSTED_DATA_SYSTEM_RULE} "
            "Output strictly valid JSON with keys: "
            "'answer' (concise markdown explanation), "
            "'simplified_explanation' (1-sentence TL;DR summary), "
            "'analogies' (list of 1-2 intuitive analogies), "
            "'relevant_section_title' (active subtopic), "
            "'jump_back_label' (e.g. '01:30' or null), "
            "'jump_back_timestamp_seconds' (float or null), "
            "'suggested_followups' (list of 2 short questions)."
        )

        transcript_text = grounded_quote if grounded_quote else "Video lesson lecture around " + ts_label
        delimited_transcript = wrap_untrusted_input("transcript_context", transcript_text)
        delimited_question = wrap_untrusted_input("student_question", query.question)

        prompt = f"""
VIDEO TITLE: {module_title}
DETECTED TOPIC: {video_topic}
ACTIVE PLAYBACK TIMESTAMP: {ts_label} ({int(ts)} seconds)
ACTIVE SECTION: {current_section or "Main Topic Discussion"}

TRANSCRIPT SEGMENT SPOKEN AROUND THIS MOMENT ({format_seconds_to_timestamp(window_start)} - {format_seconds_to_timestamp(window_end)}):
{delimited_transcript}

STUDENT QUESTION AT TIMESTAMP {ts_label}:
{delimited_question}

Return valid JSON ONLY matching the required keys:
"""

        parsed_data = {}
        api_key = settings.GEMINI_API_KEY
        active_key_id = None
        client = None
        try:
            client, active_key_id = GeminiKeyManager.get_client_and_id()
            if client is None and api_key and len(api_key.strip()) >= 10 and not api_key.startswith("dummy"):
                if not (GeminiKeyManager._initialized and GeminiKeyManager._keys):
                    client = build_genai_client(api_key.strip())
                    active_key_id = None
        except Exception:
            if api_key and len(api_key.strip()) >= 10 and not api_key.startswith("dummy"):
                try:
                    client = build_genai_client(api_key.strip())
                except Exception:
                    client = None
            active_key_id = None

        if client:
            models_to_try = list(dict.fromkeys(m for m in [settings.GEMINI_MODEL, "gemini-2.0-flash", "gemini-2.5-flash"] if m))
            for model_name in models_to_try:
                try:
                    response = client.models.generate_content(
                        model=model_name,
                        contents=prompt,
                        config=types.GenerateContentConfig(
                            system_instruction=system_instruction,
                            response_mime_type="application/json",
                            temperature=0.25
                        )
                    )
                    if response and response.text:
                        from app.services.ai_provider import safe_json_loads
                        parsed_data = safe_json_loads(response.text)
                        break
                except Exception as e:
                    if active_key_id:
                        try:
                            GeminiKeyManager.report_error(active_key_id, e)
                        except Exception:
                            pass
                    logger.warning("Gemini explainer call error on %s: %s", model_name, type(e).__name__)

        fallback_answer = (
            f"At **{ts_label}**, the lesson focuses on **{video_topic}**.\n\n"
            f"Regarding your question *\"{query.question}\"*:\n"
            f"Notice how the instructor structures the problem step-by-step. "
            f"Pay special attention to the input constraints and the transformation rules shown on screen."
        )

        final_answer = parsed_data.get("answer") or fallback_answer
        final_simplified = parsed_data.get("simplified_explanation") or f"Core concept breakdown at {ts_label}."
        final_analogies = parsed_data.get("analogies", [f"Think of {video_topic} as a systematic blueprint."])
        final_section = parsed_data.get("relevant_section_title") or current_section or video_topic
        final_jump_sec = parsed_data.get("jump_back_timestamp_seconds") or nearest_jump_ts
        final_jump_label = parsed_data.get("jump_back_label") or (nearest_jump_label if final_jump_sec else None)
        final_followups = parsed_data.get("suggested_followups", [
            f"Why does this step matter in {video_topic}?",
            "Can you give a practical example?",
            f"What should I watch for in the next minute?"
        ])

        # 6. Persist to video_explainer_interactions
        interaction = VideoExplainerInteraction(
            student_id=user_id,
            course_id=query.course_id,
            module_id=query.module_id,
            video_timestamp_seconds=ts,
            video_timestamp_label=ts_label,
            question=query.question.strip(),
            answer=final_answer,
            simplified_explanation=final_simplified,
            analogies=final_analogies,
            grounded_transcript_segment=grounded_quote[:500] if grounded_quote else None,
            relevant_section_title=final_section,
            jump_back_timestamp_seconds=final_jump_sec,
            resolved_confusion=True
        )
        try:
            db.add(interaction)
            db.commit()
            db.refresh(interaction)
        except Exception as db_e:
            db.rollback()
            logger.warning("Failed to persist explainer interaction: %s", db_e)

        # 7. Log real learning activity event (+10 XP)
        try:
            ActivityService.log_event(
                db=db,
                student_id=user_id,
                event_type="AI_EXPLAINER_USED",
                title=f"Asked AI Explainer at {ts_label}",
                description=f"Inquired about {video_topic}: '{query.question[:60]}...'",
                course_id=query.course_id,
                module_id=query.module_id,
                xp_earned=10
            )
        except Exception as log_err:
            logger.warning("Failed to log explainer activity event: %s", log_err)

        return VideoExplainerResponse(
            id=interaction.id if interaction.id else None,
            timestamp_seconds=ts,
            timestamp_label=ts_label,
            question=query.question,
            answer=final_answer,
            simplified_explanation=final_simplified,
            analogies=final_analogies,
            relevant_section_title=final_section,
            jump_back_timestamp_seconds=final_jump_sec,
            jump_back_label=final_jump_label,
            grounded_transcript_segment=grounded_quote[:300] if grounded_quote else None,
            suggested_followups=final_followups,
            video_topic=video_topic
        )

    @staticmethod
    def get_history(db: Session, user_id: int, module_id: int) -> List[Dict[str, Any]]:
        """Retrieves past in-video question history for the current module."""
        records = db.query(VideoExplainerInteraction).filter(
            VideoExplainerInteraction.student_id == user_id,
            VideoExplainerInteraction.module_id == module_id
        ).order_by(VideoExplainerInteraction.video_timestamp_seconds.asc()).all()

        results = []
        for r in records:
            results.append({
                "id": r.id,
                "timestamp_seconds": r.video_timestamp_seconds,
                "timestamp_label": r.video_timestamp_label or format_seconds_to_timestamp(r.video_timestamp_seconds),
                "question": r.question,
                "answer": r.answer,
                "simplified_explanation": r.simplified_explanation,
                "relevant_section_title": r.relevant_section_title,
                "jump_back_timestamp_seconds": r.jump_back_timestamp_seconds,
                "created_at": r.created_at.isoformat() if r.created_at else None
            })
        return results
