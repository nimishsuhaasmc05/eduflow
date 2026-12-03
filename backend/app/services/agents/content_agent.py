import logging
from typing import Dict, Any, Optional, List
from sqlalchemy.orm import Session
from app.models.course import VideoKnowledge, Course, Module, LessonKnowledgeSegment
from app.services.video_knowledge_service import VideoKnowledgeService
from app.services.rag_service import RAGService
from app.services.video_service import fetch_timestamped_youtube_transcript, format_seconds_to_timestamp

logger = logging.getLogger(__name__)

class ContentAgent:
    """
    CONTENT AGENT: Understands video/course content and retrieves grounded knowledge.
    Dynamically resolves module from DB, looks up module-specific VideoKnowledge first,
    matches active playback timestamps to sections, extracts localized transcript segments,
    and retrieves scoped RAG chunks.
    """
    @staticmethod
    def get_grounded_content(
        db: Optional[Session],
        course_id: int,
        module_id: Optional[int],
        video_url: Optional[str],
        title: Optional[str] = None,
        description: Optional[str] = None,
        query_text: Optional[str] = None,
        current_timestamp: Optional[float] = None
    ) -> Dict[str, Any]:
        # Resolve module title and video URL from DB if module_id is provided
        resolved_title = title
        resolved_url = video_url
        mod_obj = None
        if db and module_id:
            try:
                mod_obj = db.query(Module).filter(Module.id == module_id).first()
                if mod_obj:
                    resolved_title = resolved_title or mod_obj.title
                    resolved_url = resolved_url or mod_obj.video_url
            except Exception as e:
                logger.warning(f"ContentAgent module resolution error: {e}")

        result: Dict[str, Any] = {
            "topic": resolved_title or "Lesson Topic",
            "subject": "Computer Science",
            "summary": "Core educational lesson content.",
            "concepts": [resolved_title or "Lesson Concept"],
            "definitions": {},
            "important_points": [],
            "procedures": [],
            "formulas": [],
            "timestamps": {},
            "confidence": 0.90,
            "rag_chunks": [],
            "current_timestamp_section": None,
            "current_timestamp_formatted": format_seconds_to_timestamp(current_timestamp) if current_timestamp is not None else None,
            "active_timestamp_transcript": None,
            "jump_back_label": None,
            "jump_back_timestamp_seconds": None
        }

        # 1. Look up VideoKnowledge by module_id first, then video_url / course_id
        if db:
            vk = None
            try:
                if module_id:
                    vk = db.query(VideoKnowledge).filter(VideoKnowledge.module_id == module_id).first()
                if not vk and resolved_url:
                    vk = VideoKnowledgeService.get_or_create_knowledge(
                        db=db,
                        course_id=course_id,
                        module_id=module_id,
                        video_url=resolved_url,
                        title=resolved_title or "Video Lesson",
                        description=description or "",
                        transcript=(mod_obj.transcript if mod_obj and mod_obj.transcript else None),
                    )
                if not vk and not module_id and course_id:
                    vk = db.query(VideoKnowledge).filter(VideoKnowledge.course_id == course_id).first()

                # Query LessonKnowledgeSegment strictly for this module_id
                segments: List[LessonKnowledgeSegment] = []
                if module_id:
                    segments = (
                        db.query(LessonKnowledgeSegment)
                        .filter(LessonKnowledgeSegment.module_id == module_id)
                        .order_by(LessonKnowledgeSegment.segment_index.asc())
                        .all()
                    )

                timestamped_segments = [
                    s for s in segments
                    if bool(getattr(s, "is_timestamped", False)) and s.start_seconds is not None
                ]
                has_ts_filter = bool(
                    timestamped_segments and current_timestamp is not None and current_timestamp > 0
                )

                if vk:
                    result.update({
                        "topic": vk.detected_topic or vk.topic or resolved_title or "Video Lesson Topic",
                        "subject": vk.subject or "Computer Science",
                        "summary": vk.summary or "",
                        "concepts": vk.concepts or [],
                        "definitions": vk.definitions or {},
                        "important_points": vk.important_points or [],
                        "procedures": vk.procedures or [],
                        "formulas": vk.formulas or [],
                        "timestamps": vk.timestamps or {},
                        "confidence": vk.confidence or 0.95
                    })

                if has_ts_filter:
                    reached_segments = [
                        s for s in timestamped_segments
                        if float(s.start_seconds) <= float(current_timestamp)
                    ]
                    seg_concepts: List[str] = []
                    seg_points: List[str] = []
                    seg_defs: Dict[str, str] = {}
                    seg_timestamps: Dict[str, float] = {}
                    seg_evidence_parts: List[str] = []

                    for seg in reached_segments:
                        if getattr(seg, "title", None) and seg.start_seconds is not None:
                            seg_timestamps[str(seg.title)] = float(seg.start_seconds)
                        for c in (getattr(seg, "concepts", None) or []):
                            c_s = str(c).strip()
                            if c_s and c_s not in seg_concepts:
                                seg_concepts.append(c_s)
                        for p in (getattr(seg, "important_points", None) or []):
                            p_s = str(p).strip()
                            if p_s and p_s not in seg_points:
                                seg_points.append(p_s)
                        seg_terms = getattr(seg, "terminology", None)
                        if isinstance(seg_terms, dict):
                            for k, v in seg_terms.items():
                                k_s, v_s = str(k).strip(), str(v).strip()
                                if k_s and v_s:
                                    seg_defs[k_s] = v_s
                        elif isinstance(seg_terms, list):
                            for item in seg_terms:
                                if isinstance(item, dict):
                                    t_k = str(item.get("term") or item.get("name") or "").strip()
                                    t_v = str(item.get("definition") or item.get("meaning") or "").strip()
                                    if t_k and t_v:
                                        seg_defs[t_k] = t_v
                        ev = str(getattr(seg, "source_evidence", None) or "").strip()
                        if ev:
                            seg_evidence_parts.append(ev)

                    result["concepts"] = seg_concepts
                    result["important_points"] = seg_points
                    result["definitions"] = seg_defs
                    result["timestamps"] = seg_timestamps
                    result["active_timestamp_transcript"] = " ".join(seg_evidence_parts).strip() or None

                # If student is at a specific playback timestamp, find nearest section and earlier prerequisite section
                ts_map = result.get("timestamps") or {}
                if current_timestamp is not None and isinstance(ts_map, dict) and ts_map:
                    best_label = None
                    best_diff = 999999.0
                    nearest_earlier_sec = None
                    nearest_earlier_label = None

                    for label, ts in ts_map.items():
                        sec_val = None
                        if isinstance(ts, (int, float)):
                            sec_val = float(ts)
                        elif isinstance(ts, str):
                            parts = ts.split(":")
                            try:
                                if len(parts) == 2:
                                    sec_val = float(parts[0]) * 60 + float(parts[1])
                                elif len(parts) == 3:
                                    sec_val = float(parts[0]) * 3600 + float(parts[1]) * 60 + float(parts[2])
                                else:
                                    sec_val = float(ts)
                            except Exception:
                                pass

                        if sec_val is not None:
                            diff = abs(current_timestamp - sec_val)
                            if sec_val <= current_timestamp + 15 and diff < best_diff:
                                best_diff = diff
                                best_label = f"{label} ({format_seconds_to_timestamp(sec_val)})"

                            if 0 < sec_val < current_timestamp - 30:
                                nearest_earlier_sec = sec_val
                                nearest_earlier_label = format_seconds_to_timestamp(sec_val)

                    if best_label:
                        result["current_timestamp_section"] = best_label
                    if nearest_earlier_sec:
                        result["jump_back_timestamp_seconds"] = nearest_earlier_sec
                        result["jump_back_label"] = nearest_earlier_label

                # 2. Extract localized transcript segment around current_timestamp (currentTime +- 45 seconds)
                # When timestamped segments are active, active_timestamp_transcript is already strictly scoped to reached segments.
                if not has_ts_filter and current_timestamp is not None and resolved_url:
                    window_start = max(0.0, current_timestamp - 45.0)
                    window_end = current_timestamp + 45.0
                    local_snippets = []

                    if "youtube.com" in resolved_url or "youtu.be" in resolved_url:
                        ts_items = fetch_timestamped_youtube_transcript(resolved_url)
                        for it in ts_items:
                            if window_start <= it["start"] <= window_end:
                                local_snippets.append(f"[{it['formatted_start']}] {it['text']}")

                    if local_snippets:
                        result["active_timestamp_transcript"] = " ".join(local_snippets)
                    elif vk and vk.transcript:
                        result["active_timestamp_transcript"] = vk.transcript[:1000]
                    elif mod_obj and mod_obj.transcript:
                        result["active_timestamp_transcript"] = mod_obj.transcript[:1000]

            except Exception as e:
                logger.warning(f"ContentAgent video knowledge lookup error: {e}")

        # 3. Retrieve relevant course chunks using RAGService scoped to module_id
        if query_text and db and course_id:
            try:
                rag_query = query_text
                # If asking to explain section or current moment, enrich RAG query with active section
                if result.get("current_timestamp_section") and ("section" in query_text.lower() or "moment" in query_text.lower() or "right now" in query_text.lower()):
                    rag_query = f"{result['current_timestamp_section']} {query_text}"

                retrieved_chunks = RAGService.search_course_materials(
                    course_id=course_id,
                    query=rag_query,
                    db=db,
                    module_id=module_id,
                    top_k=3
                )
                result["rag_chunks"] = retrieved_chunks
                if retrieved_chunks:
                    chunk_snippets = [c.get("snippet", "") for c in retrieved_chunks if c.get("snippet")]
                    if chunk_snippets and not result.get("summary"):
                        result["summary"] = "\n".join(chunk_snippets[:2])
            except Exception as e:
                logger.warning(f"ContentAgent RAG retrieval error: {e}")

        return result
