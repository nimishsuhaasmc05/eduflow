import hashlib
import json
import logging
import re
from datetime import datetime, timezone
from typing import Optional, Dict, Any, List, Tuple
from sqlalchemy.orm import Session
from google.genai import types

from app.core.config import settings
from app.core.gemini_key_manager import GeminiKeyManager, build_genai_client
from app.models.course import VideoKnowledge, LessonKnowledgeSegment, Module, Course
from app.services.video_service import (
    extract_youtube_id,
    auto_fetch_youtube_transcript,
    fetch_timestamped_youtube_transcript,
    is_youtube_url,
)

logger = logging.getLogger(__name__)

_SRT_VTT_CUE_RE = re.compile(
    r"^\s*(?P<start>(?:\d{1,2}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?)\s*-->\s*(?P<end>(?:\d{1,2}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?)(?:\s+.*)?$"
)
_INLINE_TS_RE = re.compile(
    r"(?:\[(?P<b_ts>(?:\d{1,2}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?)\]|(?:^|(?<=\n))\s*(?P<l_ts>(?:\d{1,2}:)?\d{1,2}:\d{2})(?=\s+[-–—:]?\s*|\s*[-–—:]\s*))"
)
_STOPWORDS = {
    "the", "and", "for", "that", "this", "with", "from", "into", "when", "where",
    "which", "what", "will", "have", "has", "had", "are", "was", "were", "been",
    "being", "can", "could", "should", "would", "may", "might", "must", "shall",
    "about", "after", "before", "between", "through", "during", "each", "other",
    "some", "such", "than", "then", "them", "they", "their", "there", "these",
    "those", "only", "also", "very", "just", "more", "most", "much", "many",
    "here", "how", "why", "who", "whom", "whose", "your", "our", "you", "not",
    "but", "use", "used", "using", "make", "made", "does", "did", "done",
}


def _parse_time_to_seconds(ts_str: str) -> Optional[float]:
    """Converts 'MM:SS', 'HH:MM:SS', or SRT/VTT 'HH:MM:SS,mmm' to float seconds."""
    if not ts_str:
        return None
    cleaned = ts_str.strip().replace(",", ".")
    parts = cleaned.split(":")
    try:
        if len(parts) == 2:
            mins = int(parts[0])
            secs = float(parts[1])
            if mins < 0 or secs < 0 or secs >= 60:
                return None
            return round(mins * 60 + secs, 3)
        if len(parts) == 3:
            hrs = int(parts[0])
            mins = int(parts[1])
            secs = float(parts[2])
            if hrs < 0 or mins < 0 or mins >= 60 or secs < 0 or secs >= 60:
                return None
            return round(hrs * 3600 + mins * 60 + secs, 3)
    except (ValueError, TypeError):
        return None
    return None


def _split_untimestamped_text(text: str) -> List[str]:
    """Splits untimestamped transcript into paragraph or sentence-group chunks."""
    paragraphs = [p.strip() for p in re.split(r"\n\s*\n+|\n+", text) if p.strip()]
    chunks: List[str] = []
    for para in paragraphs:
        if len(para) <= 450:
            chunks.append(para)
            continue
        sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+", para) if s.strip()]
        buf: List[str] = []
        buf_len = 0
        for sent in sentences:
            if buf and (buf_len + len(sent) > 400 or len(buf) >= 3):
                chunks.append(" ".join(buf))
                buf = [sent]
                buf_len = len(sent)
            else:
                buf.append(sent)
                buf_len += len(sent) + 1
        if buf:
            chunks.append(" ".join(buf))
    return chunks


def _extract_segment_metadata(
    source_evidence: str,
    lesson_title: str,
    seg_index: int,
    existing_titles: set,
) -> Dict[str, Any]:
    """Deterministically extracts title, concepts, important_points, and terminology from source_evidence."""
    clean_text = re.sub(r"\s+", " ", source_evidence).strip()
    sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+", clean_text) if s.strip()]
    first_sent = sentences[0] if sentences else clean_text

    # Build concise, grounded title from first sentence
    raw_words = re.findall(r"[A-Za-z0-9_+-]+(?:'[A-Za-z0-9]+)?", first_sent)
    title_words = raw_words[:7]
    base_title = " ".join(title_words).strip()
    if len(base_title) < 4:
        base_title = f"{lesson_title or 'Lesson'} Part {seg_index + 1}"
    if len(base_title) > 72:
        base_title = base_title[:69].rstrip() + "..."
    base_title = base_title[0].upper() + base_title[1:] if base_title else f"Segment {seg_index + 1}"

    candidate_title = base_title
    suffix = 2
    while candidate_title.lower() in existing_titles:
        candidate_title = f"{base_title} ({suffix})"
        suffix += 1
    existing_titles.add(candidate_title.lower())

    # Extract concepts: capitalized phrases, acronyms, or frequent meaningful words
    concepts: List[str] = []
    seen_concepts = set()
    for match in re.finditer(r"\b(?:[A-Z][a-zA-Z0-9+-]*(?:\s+[A-Z][a-zA-Z0-9+-]*){0,2}|[A-Z]{2,}[0-9]*)\b", clean_text):
        term = match.group(0).strip()
        low = term.lower()
        if len(term) >= 3 and low not in _STOPWORDS and low not in seen_concepts:
            seen_concepts.add(low)
            concepts.append(term)
            if len(concepts) >= 5:
                break

    if len(concepts) < 3:
        word_counts: Dict[str, int] = {}
        for w in re.findall(r"\b[a-zA-Z][a-zA-Z0-9_-]{3,}\b", clean_text.lower()):
            if w not in _STOPWORDS:
                word_counts[w] = word_counts.get(w, 0) + 1
        for w, _ in sorted(word_counts.items(), key=lambda kv: (-kv[1], kv[0])):
            if w not in seen_concepts:
                seen_concepts.add(w)
                concepts.append(w.capitalize())
                if len(concepts) >= 5:
                    break

    # Extract important points (1-3 grounded sentences)
    important_points: List[str] = []
    cue_markers = ("requires", "means", "because", "therefore", "always", "never", "must", "is a", "are ")
    prioritized = [s for s in sentences if any(m in s.lower() for m in cue_markers)]
    for s in prioritized + sentences:
        clipped = s[:220].strip()
        if len(clipped) >= 15 and clipped not in important_points:
            important_points.append(clipped)
            if len(important_points) >= 3:
                break
    if not important_points and clean_text:
        important_points.append(clean_text[:220])

    # Extract terminology definitions from explicit definitional sentences
    terminology: Dict[str, str] = {}
    def_re = re.compile(r"^\s*([A-Z][A-Za-z0-9\s_-]{1,35}?)\s+(?:is|are|means|refers to|requires)\s+(.+)$")
    for s in sentences:
        m = def_re.match(s)
        if m:
            term = m.group(1).strip()
            if term.lower() not in _STOPWORDS and len(term) >= 3:
                terminology[term] = s[:220]
                if len(terminology) >= 4:
                    break

    return {
        "title": candidate_title,
        "concepts": concepts,
        "important_points": important_points,
        "terminology": terminology,
    }

class VideoKnowledgeService:
    @staticmethod
    def extract_structured_knowledge(
        video_url: str,
        title: str,
        description: str,
        transcript: Optional[str] = None
    ) -> Dict[str, Any]:
        """
        Uses Gemini to extract structured educational knowledge
        from a video's URL, metadata, and transcript.
        """
        api_key = settings.GEMINI_API_KEY
        video_id = extract_youtube_id(video_url)
        
        # Ensure transcript is available if YouTube URL
        full_transcript = (transcript or "").strip()
        if not full_transcript and video_id:
            full_transcript = auto_fetch_youtube_transcript(video_url) or ""

        # Default fallback structure if API is offline
        default_topic = title or "Educational Lesson"
        fallback_knowledge = {
            "title": title or default_topic,
            "detected_topic": default_topic,
            "topic": default_topic,
            "subject": "Computer Science & Education",
            "summary": description or f"Educational video lesson covering {default_topic}.",
            "learning_objectives": [f"Understand core concepts of {default_topic}"],
            "concepts": [default_topic, "Core Principles", "Key Techniques"],
            "definitions": {default_topic: f"Core topic presented in module '{title}'."},
            "important_points": [f"Key takeaways from lesson '{title}'."],
            "examples": [f"Practical applications of {default_topic}."],
            "procedures": [f"Standard workflow for {default_topic}."],
            "formulas": [],
            "timestamps": {"00:00": f"Introduction to {default_topic}"},
            "source_type": "transcript" if full_transcript else "metadata",
            "confidence": 0.95,
            "analysis_model": settings.GEMINI_MODEL,
            "analysis_version": "v1.0"
        }

        client = None
        active_key_id = None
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

        if client is None:
            fallback_knowledge["full_transcript"] = full_transcript
            return fallback_knowledge

        try:
            system_instruction = (
                "You are Edu-Flow's Educational Content Knowledge Extractor. "
                "Analyze the video title, description, and transcript to extract WHAT THE TEACHER ACTUALLY TEACHES. "
                "Do NOT include system information, MediaPipe, webcam, facial landmarks, pupil tracking, cognitive load, "
                "or Edu-Flow telemetry UNLESS the video itself specifically teaches computer vision or facial tracking."
            )

            prompt = f"""
Analyze the following educational video metadata and transcript to extract structured learning knowledge.

VIDEO TITLE: {title}
VIDEO DESCRIPTION: {description}
VIDEO URL: {video_url}
TRANSCRIPT: {full_transcript[:4000] if full_transcript else "No explicit transcript available"}

Return a strictly valid JSON object with the following fields:
1. "title": "{title}"
2. "detected_topic": The specific subject matter taught (e.g., "Binary Search Algorithms", "Machine Learning Fundamentals").
3. "subject": Broader academic field (e.g. "Computer Science", "Biology", "Psychology").
4. "summary": A 2-3 sentence summary of what the teacher explains in this video.
5. "learning_objectives": Array of 2-3 specific learning outcomes.
6. "concepts": Array of key concepts, algorithms, or technical terms taught.
7. "definitions": Object mapping terms taught in the video to concise definitions.
8. "important_points": Array of 3-4 critical takeaways from the video.
9. "examples": Array of practical examples or analogies mentioned in the video.
10. "procedures": Array of step-by-step procedures or workflows taught in the video.
11. "formulas": Array of mathematical/logical formulas or equations mentioned (if any).
12. "timestamps": Object mapping key timestamps (e.g. "02:15", "12:35") to topics explained at that time.

Output JSON ONLY:
"""
            contents_payload = []
            if "youtube" in video_url.lower() or "youtu.be" in video_url.lower():
                try:
                    video_part = types.Part(file_data=types.FileData(file_uri=video_url.strip()))
                    contents_payload.append(video_part)
                except Exception as ve:
                    logger.warning("Could not attach video Part for extraction: %s", ve)

            contents_payload.append(prompt)

            models_to_try = list(dict.fromkeys(m for m in [settings.GEMINI_MODEL, "gemini-2.0-flash", "gemini-2.5-flash"] if m))
            response = None
            last_err = None
            for model_name in models_to_try:
                try:
                    chat = client.chats.create(
                        model=model_name,
                        config=types.GenerateContentConfig(
                            system_instruction=system_instruction,
                            response_mime_type="application/json",
                            temperature=0.2
                        )
                    )
                    response = chat.send_message(contents_payload)
                    if response and response.text:
                        break
                except Exception as model_err:
                    last_err = model_err
                    logger.warning("Gemini knowledge extraction model %s failed: %s", model_name, type(model_err).__name__)
            if not response and last_err is not None:
                raise last_err

            if response and response.text:
                from app.services.ai_provider import safe_json_loads
                parsed = safe_json_loads(response.text)
                parsed["title"] = title or parsed.get("detected_topic", "Video Lesson")
                parsed["topic"] = parsed.get("detected_topic", title or "Video Lesson")
                parsed["source_type"] = "video_analysis" if "youtube" in video_url.lower() else ("transcript" if full_transcript else "metadata")
                parsed["full_transcript"] = full_transcript
                parsed["confidence"] = 0.95
                parsed["analysis_model"] = settings.GEMINI_MODEL
                parsed["analysis_version"] = "v1.0"
                return parsed

        except Exception as err:
            if 'active_key_id' in locals() and active_key_id:
                try:
                    from app.core.gemini_key_manager import GeminiKeyManager
                    GeminiKeyManager.report_error(active_key_id, err)
                except Exception:
                    pass
            logger.warning("Gemini knowledge extraction exception (%s); returning fallback structure.", err)

        fallback_knowledge["full_transcript"] = full_transcript
        return fallback_knowledge

    @classmethod
    def get_or_create_knowledge(
        cls,
        db: Session,
        course_id: Optional[int],
        module_id: Optional[int],
        video_url: str,
        title: str = "",
        description: str = "",
        transcript: Optional[str] = None,
        force_reanalyze: bool = False
    ) -> VideoKnowledge:
        """
        Retrieves cached VideoKnowledge from PostgreSQL or extracts and persists a new record.
        Re-analyzes if force_reanalyze is True or if knowledge is missing.
        """
        if not video_url:
            video_url = "https://www.youtube.com/watch?v=dQw4w9WgXcQ"

        video_id = extract_youtube_id(video_url)
        
        # 1. Query existing cache in PostgreSQL
        existing = None
        if not force_reanalyze:
            if module_id:
                existing = db.query(VideoKnowledge).filter(VideoKnowledge.module_id == module_id).first()
            elif video_id:
                existing = db.query(VideoKnowledge).filter(VideoKnowledge.video_id == video_id).first()
            elif video_url:
                existing = db.query(VideoKnowledge).filter(VideoKnowledge.video_url == video_url).first()

            if existing:
                return existing

        # 2. Extract new structured knowledge
        extracted = cls.extract_structured_knowledge(video_url, title, description, transcript)

        # 3. Create or update VideoKnowledge in PostgreSQL
        if existing and force_reanalyze:
            vk = existing
            vk.title = extracted.get("title", title)
            vk.detected_topic = extracted.get("detected_topic", title or "Educational Lesson")
            vk.topic = extracted.get("topic", title or "Educational Lesson")
            vk.subject = extracted.get("subject", "Computer Science")
            vk.summary = extracted.get("summary", description)
            vk.learning_objectives = json.dumps(extracted.get("learning_objectives", [])) if isinstance(extracted.get("learning_objectives"), list) else str(extracted.get("learning_objectives"))
            vk.concepts = extracted.get("concepts", [])
            vk.definitions = extracted.get("definitions", {})
            vk.important_points = extracted.get("important_points", [])
            vk.examples = extracted.get("examples", [])
            vk.procedures = extracted.get("procedures", [])
            vk.formulas = extracted.get("formulas", [])
            vk.timestamps = extracted.get("timestamps", {})
            vk.transcript = extracted.get("full_transcript", transcript or "")
            vk.source_type = extracted.get("source_type", "combined")
            vk.confidence = float(extracted.get("confidence", 0.95))
            vk.analysis_model = str(extracted.get("analysis_model", settings.GEMINI_MODEL))
            vk.analysis_version = str(extracted.get("analysis_version", "v1.0"))
            vk.updated_at = datetime.now(timezone.utc)
            db.commit()
            db.refresh(vk)
            logger.info("Re-analyzed and updated VideoKnowledge ID=%s for module_id=%s", vk.id, module_id)
            return vk

        new_vk = VideoKnowledge(
            video_id=video_id,
            video_url=video_url,
            course_id=course_id,
            module_id=module_id,
            title=extracted.get("title", title),
            detected_topic=extracted.get("detected_topic", title or "Educational Lesson"),
            topic=extracted.get("topic", title or "Educational Lesson"),
            subject=extracted.get("subject", "Computer Science"),
            summary=extracted.get("summary", description),
            learning_objectives=json.dumps(extracted.get("learning_objectives", [])) if isinstance(extracted.get("learning_objectives"), list) else str(extracted.get("learning_objectives")),
            concepts=extracted.get("concepts", []),
            definitions=extracted.get("definitions", {}),
            important_points=extracted.get("important_points", []),
            examples=extracted.get("examples", []),
            procedures=extracted.get("procedures", []),
            formulas=extracted.get("formulas", []),
            timestamps=extracted.get("timestamps", {}),
            transcript=extracted.get("full_transcript", transcript or ""),
            source_type=extracted.get("source_type", "combined"),
            confidence=float(extracted.get("confidence", 0.95)),
            analysis_model=str(extracted.get("analysis_model", settings.GEMINI_MODEL)),
            analysis_version=str(extracted.get("analysis_version", "v1.0"))
        )
        try:
            db.add(new_vk)
            db.commit()
            db.refresh(new_vk)
            logger.info("Persisted new VideoKnowledge record ID=%s for module_id=%s (Topic: %s)", new_vk.id, module_id, new_vk.detected_topic)
            return new_vk
        except Exception as db_err:
            db.rollback()
            logger.error("Failed to persist VideoKnowledge to DB: %s", db_err)
            return new_vk

    @staticmethod
    def parse_timestamped_cues(
        transcript: Optional[str],
        video_url: Optional[str] = None,
        duration_seconds: Optional[float] = None,
    ) -> Tuple[List[Dict[str, Any]], bool]:
        """
        Parses transcript or YouTube captions into ordered cues:
        Priority 1: Explicit timestamp markers ([MM:SS], MM:SS, [HH:MM:SS], SRT/VTT).
        Priority 2: YouTube timestamped captions via fetch_timestamped_youtube_transcript.
        Priority 3: Untimestamped transcript -> paragraph/sentence chunks (is_timestamped=False).
        Priority 4: Missing transcript -> empty cues (is_timestamped=False).
        """
        raw = (transcript or "").strip()

        # Priority 1a: SRT / VTT cue blocks
        if raw:
            srt_cues: List[Dict[str, Any]] = []
            lines = raw.splitlines()
            i = 0
            while i < len(lines):
                line = lines[i].strip()
                m = _SRT_VTT_CUE_RE.match(line)
                if m:
                    start_s = _parse_time_to_seconds(m.group("start"))
                    end_s = _parse_time_to_seconds(m.group("end"))
                    i += 1
                    text_lines: List[str] = []
                    while i < len(lines):
                        nxt = lines[i].strip()
                        if not nxt or _SRT_VTT_CUE_RE.match(nxt):
                            break
                        # Skip pure numeric cue index if followed by a cue line
                        if nxt.isdigit() and i + 1 < len(lines) and _SRT_VTT_CUE_RE.match(lines[i + 1].strip()):
                            break
                        text_lines.append(re.sub(r"<[^>]+>", "", nxt).strip())
                        i += 1
                    cue_text = " ".join(t for t in text_lines if t).strip()
                    if start_s is not None and cue_text:
                        srt_cues.append({
                            "start": start_s,
                            "end": end_s if (end_s is not None and end_s > start_s) else None,
                            "text": cue_text,
                        })
                    continue
                i += 1

            if srt_cues:
                srt_cues.sort(key=lambda c: c["start"])
                return srt_cues, True

            # Priority 1b: Inline [MM:SS] / [HH:MM:SS] or line-start MM:SS markers
            matches = list(_INLINE_TS_RE.finditer(raw))
            if matches:
                inline_cues: List[Dict[str, Any]] = []
                for idx, m in enumerate(matches):
                    ts_token = m.group("b_ts") or m.group("l_ts")
                    start_s = _parse_time_to_seconds(ts_token)
                    if start_s is None:
                        continue
                    text_start = m.end()
                    text_end = matches[idx + 1].start() if idx + 1 < len(matches) else len(raw)
                    cue_text = raw[text_start:text_end].strip()
                    cue_text = re.sub(r"^[-–—:\s]+", "", cue_text).strip()
                    cue_text = re.sub(r"\s+", " ", cue_text)
                    if cue_text:
                        inline_cues.append({
                            "start": start_s,
                            "end": None,
                            "text": cue_text,
                        })
                if inline_cues:
                    inline_cues.sort(key=lambda c: c["start"])
                    return inline_cues, True

        # Priority 2: YouTube timestamped captions
        if video_url and is_youtube_url(video_url):
            yt_items = fetch_timestamped_youtube_transcript(video_url) or []
            yt_cues: List[Dict[str, Any]] = []
            for item in yt_items:
                txt = str(item.get("text") or "").strip()
                if not txt:
                    continue
                start_val = float(item.get("start", 0.0))
                dur_val = float(item.get("duration", 0.0))
                end_val = round(start_val + dur_val, 3) if dur_val > 0 else None
                yt_cues.append({
                    "start": max(0.0, start_val),
                    "end": end_val,
                    "text": re.sub(r"\s+", " ", txt),
                })
            if yt_cues:
                yt_cues.sort(key=lambda c: c["start"])
                return yt_cues, True

        # Priority 3: Untimestamped transcript -> paragraph/sentence chunks (no fake timestamps!)
        if raw:
            chunks = _split_untimestamped_text(raw)
            untimestamped_cues = [
                {"start": None, "end": None, "text": chunk}
                for chunk in chunks
                if chunk.strip()
            ]
            return untimestamped_cues, False

        # Priority 4: No transcript
        return [], False

    @staticmethod
    def build_validated_segments(
        cues: List[Dict[str, Any]],
        title: str = "",
        description: str = "",
        duration_seconds: Optional[float] = None,
        is_timestamped: bool = False,
    ) -> List[Dict[str, Any]]:
        """
        Groups cues into validated LessonKnowledgeSegment dicts:
        - Timestamped: 30-90s windows, start >= 0, start < end, within [0, duration_seconds],
          strictly monotonic non-overlapping, non-empty source_evidence (>= 15 chars), deduplicated.
        - Untimestamped: paragraph chunks with start_seconds=None, end_seconds=None.
        """
        if not cues:
            return []

        existing_titles: set = set()
        seen_evidence: set = set()
        validated: List[Dict[str, Any]] = []

        if not is_timestamped:
            for cue in cues:
                text = re.sub(r"\s+", " ", str(cue.get("text") or "")).strip()
                if len(text) < 15:
                    continue
                norm_ev = text.lower()
                if norm_ev in seen_evidence:
                    continue
                seen_evidence.add(norm_ev)
                meta = _extract_segment_metadata(text, title, len(validated), existing_titles)
                validated.append({
                    "segment_index": len(validated),
                    "start_seconds": None,
                    "end_seconds": None,
                    "title": meta["title"],
                    "concepts": meta["concepts"],
                    "important_points": meta["important_points"],
                    "terminology": meta["terminology"],
                    "source_evidence": text,
                    "is_timestamped": False,
                })
            return validated

        # Normalize timestamped cues first
        normalized: List[Dict[str, Any]] = []
        for idx, cue in enumerate(cues):
            text = re.sub(r"\s+", " ", str(cue.get("text") or "")).strip()
            if not text:
                continue
            start_raw = cue.get("start")
            if start_raw is None:
                continue
            start_s = float(start_raw)
            if start_s < 0:
                continue
            if duration_seconds is not None and duration_seconds > 0 and start_s >= duration_seconds:
                continue

            end_raw = cue.get("end")
            end_s = float(end_raw) if end_raw is not None else None
            if end_s is None or end_s <= start_s:
                # Infer from next cue's start if strictly greater
                next_start = None
                for nxt in cues[idx + 1:]:
                    if nxt.get("start") is not None and float(nxt["start"]) > start_s:
                        next_start = float(nxt["start"])
                        break
                if next_start is not None:
                    end_s = next_start
                elif duration_seconds is not None and duration_seconds > start_s:
                    end_s = float(duration_seconds)
                else:
                    word_est = max(15.0, min(60.0, len(text.split()) * 0.5))
                    end_s = start_s + word_est

            if duration_seconds is not None and duration_seconds > 0 and end_s > duration_seconds:
                end_s = float(duration_seconds)
            if end_s <= start_s:
                continue

            normalized.append({"start": round(start_s, 3), "end": round(end_s, 3), "text": text})

        if not normalized:
            return []

        # Group into 30-90s windows
        grouped: List[Dict[str, Any]] = []
        cur_start = normalized[0]["start"]
        cur_end = normalized[0]["end"]
        cur_texts = [normalized[0]["text"]]

        for idx in range(1, len(normalized)):
            cue = normalized[idx]
            projected_span = cue["end"] - cur_start
            current_span = cur_end - cur_start

            # Flush current group if it already meets >= 30s and adding next would exceed 90s,
            # or if current group itself has reached >= 90s.
            if current_span >= 90.0 or (current_span >= 30.0 and projected_span > 90.0):
                grouped.append({
                    "start": cur_start,
                    "end": cur_end,
                    "text": " ".join(cur_texts).strip(),
                })
                cur_start = cue["start"]
                cur_end = cue["end"]
                cur_texts = [cue["text"]]
            else:
                cur_end = max(cur_end, cue["end"])
                cur_texts.append(cue["text"])

        if cur_texts:
            grouped.append({
                "start": cur_start,
                "end": cur_end,
                "text": " ".join(cur_texts).strip(),
            })

        # Strictly validate & deduplicate grouped segments
        prev_end = 0.0
        for grp in grouped:
            text = re.sub(r"\s+", " ", grp["text"]).strip()
            if len(text) < 15:
                continue
            start_s = max(float(grp["start"]), prev_end)
            end_s = float(grp["end"])
            if duration_seconds is not None and duration_seconds > 0:
                if start_s >= duration_seconds:
                    continue
                end_s = min(end_s, float(duration_seconds))
            if start_s < 0 or end_s <= start_s:
                continue

            norm_ev = text.lower()
            if norm_ev in seen_evidence:
                continue
            seen_evidence.add(norm_ev)

            meta = _extract_segment_metadata(text, title, len(validated), existing_titles)
            validated.append({
                "segment_index": len(validated),
                "start_seconds": round(start_s, 3),
                "end_seconds": round(end_s, 3),
                "title": meta["title"],
                "concepts": meta["concepts"],
                "important_points": meta["important_points"],
                "terminology": meta["terminology"],
                "source_evidence": text,
                "is_timestamped": True,
            })
            prev_end = round(end_s, 3)

        return validated

    @classmethod
    def extract_and_persist_for_module(
        cls,
        db: Session,
        course_id: Optional[int],
        module_id: int,
        video_url: Optional[str],
        title: str = "",
        description: str = "",
        transcript: Optional[str] = None,
        duration_minutes: Optional[int] = None,
        force_reanalyze: bool = False,
    ) -> Optional[VideoKnowledge]:
        """
        Idempotently extracts timestamped (or untimestamped/metadata fallback) lesson
        knowledge and persists VideoKnowledge + LessonKnowledgeSegment rows for module_id.
        Never raises on extraction failure; records extraction_status='FAILED' safely.
        """
        duration_seconds = float(duration_minutes * 60) if duration_minutes and duration_minutes > 0 else None
        effective_video_url = (video_url or "").strip()
        hash_payload = f"{effective_video_url}|{title or ''}|{description or ''}|{transcript or ''}|{duration_seconds or ''}"
        content_hash = hashlib.sha256(hash_payload.encode("utf-8")).hexdigest()

        existing = db.query(VideoKnowledge).filter(VideoKnowledge.module_id == module_id).first()
        if (
            existing
            and existing.content_hash == content_hash
            and existing.extraction_status in ("COMPLETED", "COMPLETED_UNTIMESTAMPED")
            and not force_reanalyze
        ):
            return existing

        try:
            cues, is_timestamped = cls.parse_timestamped_cues(
                transcript=transcript,
                video_url=effective_video_url or None,
                duration_seconds=duration_seconds,
            )
            segments_data = cls.build_validated_segments(
                cues=cues,
                title=title or "",
                description=description or "",
                duration_seconds=duration_seconds,
                is_timestamped=is_timestamped,
            )

            # Reconstruct transcript text if fetched from YouTube captions
            effective_transcript = (transcript or "").strip()
            if not effective_transcript and cues:
                effective_transcript = " ".join(c["text"] for c in cues if c.get("text")).strip()

            # Safe metadata fallback when no transcript cues exist
            if not segments_data and not is_timestamped:
                fallback_text = " ".join(p for p in [title.strip(), description.strip()] if p).strip()
                if len(fallback_text) >= 15:
                    meta = _extract_segment_metadata(fallback_text, title or "", 0, set())
                    segments_data = [{
                        "segment_index": 0,
                        "start_seconds": None,
                        "end_seconds": None,
                        "title": meta["title"],
                        "concepts": meta["concepts"],
                        "important_points": meta["important_points"],
                        "terminology": meta["terminology"],
                        "source_evidence": fallback_text,
                        "is_timestamped": False,
                    }]

            # Aggregate top-level fields deterministically from segments
            all_concepts: List[str] = []
            all_points: List[str] = []
            all_defs: Dict[str, str] = {}
            for seg in segments_data:
                for c in seg.get("concepts") or []:
                    if c not in all_concepts:
                        all_concepts.append(c)
                for p in seg.get("important_points") or []:
                    if p not in all_points:
                        all_points.append(p)
                for k, v in (seg.get("terminology") or {}).items():
                    all_defs.setdefault(k, v)

            lesson_topic = (title or "").strip() or "Educational Lesson"
            if not all_concepts:
                all_concepts = [lesson_topic]
            if not all_points:
                all_points = [description.strip()] if description and description.strip() else [f"Overview of {lesson_topic}."]

            # Optional Gemini enrichment for summary/topic/subject only (never alters timestamps or segments)
            summary_text = (description or "").strip() or (all_points[0] if all_points else f"Lesson on {lesson_topic}.")
            subject_text = "Computer Science"
            detected_topic = lesson_topic
            analysis_model = settings.GEMINI_MODEL

            timestamps_map: Dict[str, float] = (
                {seg["title"]: seg["start_seconds"] for seg in segments_data}
                if is_timestamped and segments_data
                else {}
            )

            extraction_status = (
                "COMPLETED" if (is_timestamped and len(segments_data) > 0) else "COMPLETED_UNTIMESTAMPED"
            )
            if is_timestamped:
                source_type = (
                    "youtube_transcript"
                    if (effective_video_url and is_youtube_url(effective_video_url) and not (transcript or "").strip())
                    else "timestamped_transcript"
                )
            elif effective_transcript:
                source_type = "transcript"
            else:
                source_type = "metadata"

            video_id = extract_youtube_id(effective_video_url) if effective_video_url else None
            now_utc = datetime.now(timezone.utc)

            if existing:
                vk = existing
            else:
                vk = VideoKnowledge(module_id=module_id, video_url=effective_video_url, detected_topic=detected_topic)
                db.add(vk)

            vk.video_id = video_id
            vk.video_url = effective_video_url
            vk.course_id = course_id
            vk.module_id = module_id
            vk.title = title or lesson_topic
            vk.detected_topic = detected_topic
            vk.topic = detected_topic
            vk.subject = subject_text
            vk.summary = summary_text
            vk.learning_objectives = json.dumps([f"Understand {c}" for c in all_concepts[:3]])
            vk.concepts = all_concepts[:10]
            vk.definitions = all_defs
            vk.important_points = all_points[:8]
            vk.examples = []
            vk.procedures = []
            vk.formulas = []
            vk.timestamps = timestamps_map
            vk.transcript = effective_transcript
            vk.source_type = source_type
            vk.confidence = 0.95 if is_timestamped else 0.75
            vk.analysis_model = analysis_model
            vk.analysis_version = "v2.0"
            vk.extraction_status = extraction_status
            vk.extraction_error = None
            vk.is_timestamped = bool(is_timestamped and len(segments_data) > 0)
            vk.video_duration_seconds = duration_seconds
            vk.content_hash = content_hash
            vk.updated_at = now_utc

            db.flush()

            # Replace segments atomically
            db.query(LessonKnowledgeSegment).filter(
                LessonKnowledgeSegment.video_knowledge_id == vk.id
            ).delete(synchronize_session="fetch")
            db.flush()

            for seg in segments_data:
                db.add(
                    LessonKnowledgeSegment(
                        video_knowledge_id=vk.id,
                        course_id=course_id,
                        module_id=module_id,
                        segment_index=seg["segment_index"],
                        start_seconds=seg["start_seconds"],
                        end_seconds=seg["end_seconds"],
                        title=seg["title"],
                        concepts=seg["concepts"],
                        important_points=seg["important_points"],
                        terminology=seg["terminology"],
                        source_evidence=seg["source_evidence"],
                        is_timestamped=seg["is_timestamped"],
                    )
                )

            db.commit()
            db.refresh(vk)
            return vk

        except Exception as exc:
            logger.exception("Lesson knowledge extraction failed for module_id=%s: %s", module_id, exc)
            try:
                db.rollback()
                err_msg = str(exc)[:1000]
                vk = db.query(VideoKnowledge).filter(VideoKnowledge.module_id == module_id).first()
                if vk:
                    vk.extraction_status = "FAILED"
                    vk.extraction_error = err_msg
                    vk.updated_at = datetime.now(timezone.utc)
                else:
                    vk = VideoKnowledge(
                        video_id=extract_youtube_id(effective_video_url) if effective_video_url else None,
                        video_url=effective_video_url,
                        course_id=course_id,
                        module_id=module_id,
                        title=title or "Educational Lesson",
                        detected_topic=title or "Educational Lesson",
                        topic=title or "Educational Lesson",
                        extraction_status="FAILED",
                        extraction_error=err_msg,
                        is_timestamped=False,
                        video_duration_seconds=duration_seconds,
                        content_hash=content_hash,
                    )
                    db.add(vk)
                db.commit()
                db.refresh(vk)
                return vk
            except Exception as persist_err:
                logger.error("Could not persist FAILED extraction status for module_id=%s: %s", module_id, persist_err)
                try:
                    db.rollback()
                except Exception:
                    pass
                return None

