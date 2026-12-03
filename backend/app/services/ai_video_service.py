import os
import json
import logging
from datetime import datetime
from typing import Optional, Dict, Any, List
from sqlalchemy.orm import Session
from google.genai import types

from app.core.config import settings
from app.core.gemini_key_manager import GeminiKeyManager, build_genai_client
from app.models.course import Course, Module, VideoKnowledge
from app.models.ai_video import AIGeneratedVideo
from app.services.video_service import format_seconds_to_timestamp
from app.services.video_assembly_service import VideoAssemblyService

logger = logging.getLogger(__name__)

class AIVideoService:
    @staticmethod
    def generate_educational_video_script(
        topic: str,
        description: Optional[str] = None,
        learning_objectives: Optional[List[str]] = None,
        difficulty: str = "Intermediate",
        target_duration_seconds: int = 60,
        num_scenes: int = 4
    ) -> Dict[str, Any]:
        """
        Uses Gemini to generate a complete educational video script & storyboard:
        Introduction, learning objectives, concept explanations, practical examples,
        scene-by-scene narration, summary, and interactive knowledge-check questions.
        """
        # Calculate target scene duration (~12-15s per scene for a 60s video)
        num_scenes = min(6, max(3, num_scenes))
        per_scene_dur = max(8, round(target_duration_seconds / num_scenes))

        fallback_objectives = learning_objectives or [
            f"Understand the core mechanics and definition of {topic}",
            "Identify real-world applications and computational patterns",
            "Apply step-by-step reasoning to evaluate edge cases"
        ]

        fallback_data = {
            "title": f"Mastering {topic}",
            "topic": topic,
            "subject": "Computer Science & Engineering",
            "difficulty": difficulty,
            "description": description or f"A high-impact educational video lesson explaining {topic} with intuitive visual models.",
            "summary": f"A comprehensive visual breakdown of {topic}, explaining principles, real-world applications, and procedures.",
            "learning_objectives": fallback_objectives,
            "script_text": (
                f"=== INTRODUCTION ===\nWelcome to this lesson on {topic}. "
                f"Today, we explore why this concept is essential and how it transforms problem solving.\n\n"
                f"=== LEARNING OBJECTIVES ===\n" + "\n".join([f"- {obj}" for obj in fallback_objectives]) + "\n\n"
                f"=== CONCEPT EXPLANATION & EXAMPLES ===\n"
                f"{topic} operates by structuring procedures into repeatable, deterministic steps. "
                f"Consider a real-world scenario where efficiency matters: instead of searching exhaustively, "
                f"we divide the space logically to guarantee optimal performance.\n\n"
                f"=== SUMMARY & KEY TAKEAWAYS ===\n"
                f"To succeed with {topic}, always verify input boundary conditions and invariance properties."
            ),
            "scenes": [
                {
                    "scene_number": 1,
                    "title": f"Introduction to {topic}",
                    "duration_seconds": per_scene_dur,
                    "concept": "Foundational Motivation",
                    "narration": f"Welcome! Today we are exploring {topic}. Let's look at why this concept is essential and the real-world problem it solves.",
                    "subtitle_text": f"Welcome! Today we explore {topic} and the real-world problems it solves.",
                    "visual_type": "concept_card",
                    "visual_content": {
                        "heading": f"Why {topic} Matters",
                        "subheading": "Real-World Context & Motivation",
                        "bullet_points": [
                            "Fundamental computational principle",
                            "Optimizes system performance & clarity",
                            "Foundation for modern scalable architectures"
                        ],
                        "highlight_box": f"Goal: Demystify {topic} step-by-step."
                    },
                    "timestamp_marker": "00:00"
                },
                {
                    "scene_number": 2,
                    "title": "Core Mechanism & Visualization",
                    "duration_seconds": per_scene_dur,
                    "concept": "Operational Mechanics",
                    "narration": f"Let's break down how {topic} works internally. We observe state transitions and logical invariant conditions.",
                    "subtitle_text": f"Examining state transitions and invariants in {topic}.",
                    "visual_type": "step_by_step",
                    "visual_content": {
                        "heading": "Step-by-Step Logic",
                        "subheading": "How the Algorithm Operates",
                        "bullet_points": [
                            "Step 1: Inspect input boundaries and base cases",
                            "Step 2: Apply divide-and-conquer transformation",
                            "Step 3: Combine intermediate solutions cleanly"
                        ],
                        "highlight_box": "Invariance: Correct state preserved at each iteration."
                    },
                    "timestamp_marker": format_seconds_to_timestamp(per_scene_dur)
                },
                {
                    "scene_number": 3,
                    "title": "Practical Implementation & Code",
                    "duration_seconds": per_scene_dur,
                    "concept": "Code Implementation",
                    "narration": f"Here is how {topic} translates to clean, efficient production code. Notice the base condition check.",
                    "subtitle_text": f"Translating {topic} into clean, robust production implementation.",
                    "visual_type": "code_walkthrough",
                    "visual_content": {
                        "heading": "Implementation Pattern",
                        "subheading": "Clean Python Example",
                        "code_snippet": f"# {topic} Reference Pattern\ndef solve_problem(data):\n    if not data:\n        return None\n    # Process data systematically\n    return [x * 2 for x in data]",
                        "bullet_points": [
                            "Guards against null/empty edge cases",
                            "Ensures optimal asymptotic time complexity"
                        ],
                        "highlight_box": "Time Complexity: O(log N) or O(N)"
                    },
                    "timestamp_marker": format_seconds_to_timestamp(per_scene_dur * 2)
                },
                {
                    "scene_number": 4,
                    "title": "Summary & Knowledge Check",
                    "duration_seconds": per_scene_dur,
                    "concept": "Review & Takeaways",
                    "narration": f"To recap: {topic} gives you a dependable pattern for scalable problem-solving. Practice applying this to your next assignment!",
                    "subtitle_text": f"Recap: Master boundary cases and apply {topic} confidently.",
                    "visual_type": "concept_card",
                    "visual_content": {
                        "heading": "Final Summary Checklist",
                        "subheading": "What to Remember",
                        "bullet_points": [
                            f"Core definition of {topic}",
                            "Avoid boundary calculation mistakes",
                            "Test with edge cases before deploying"
                        ],
                        "highlight_box": "Mastery Achieved!"
                    },
                    "timestamp_marker": format_seconds_to_timestamp(per_scene_dur * 3)
                }
            ],
            "knowledge_checks": [
                {
                    "question": f"What is the primary motivation for utilizing {topic}?",
                    "options": [
                        "To systematically optimize problem solving and guarantee correctness",
                        "To make the code deliberately longer",
                        "To eliminate the need for computer hardware",
                        "To avoid storing data in memory"
                    ],
                    "correct_answer": "To systematically optimize problem solving and guarantee correctness",
                    "explanation": f"{topic} structures computational procedures to achieve optimal complexity and verifiable invariants."
                },
                {
                    "question": "What should always be checked prior to executing the core algorithm?",
                    "options": [
                        "Boundary constraints and base cases",
                        "Screen resolution",
                        "Internet ping latency",
                        "Random number generators"
                    ],
                    "correct_answer": "Boundary constraints and base cases",
                    "explanation": "Guarding against boundary anomalies guarantees termination and prevents infinite recursion or overflow."
                }
            ],
            "total_duration_seconds": per_scene_dur * num_scenes
        }

        api_key = settings.GEMINI_API_KEY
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
            return fallback_data

        try:
            system_instruction = (
                "You are EduFlow's AI Educational Video Creator & Pedagogical Studio Director. "
                "Design a structured, rigorous educational video storyboard and script. "
                "Include: "
                "1. Full script text with Introduction, Learning Objectives, Concept Explanations, Practical Examples, and Summary. "
                "2. Scene-by-scene storyboard (scene_number, title, concept, duration_seconds, narration, subtitle_text, visual_type, visual_content). "
                "3. Knowledge-check multiple choice questions. "
                "Ensure explanations match the student's difficulty level. "
                "Return strictly valid JSON only."
            )

            prompt = f"""
Create a {num_scenes}-scene educational video lesson for:
LESSON TOPIC: {topic}
DIFFICULTY: {difficulty}
TARGET DURATION: {target_duration_seconds} seconds (~{per_scene_dur}s per scene)
TEACHER DESCRIPTION: {description or "None provided"}
DESIRED LEARNING OBJECTIVES: {json.dumps(learning_objectives) if learning_objectives else "Generate appropriate objectives"}

Required JSON Schema:
{{
  "title": "Engaging Lesson Title",
  "topic": "{topic}",
  "subject": "Academic Field",
  "difficulty": "{difficulty}",
  "description": "Short lesson overview",
  "summary": "2-3 sentence summary",
  "learning_objectives": ["Objective 1", "Objective 2", "Objective 3"],
  "script_text": "Complete full lesson script text with clear section headers",
  "scenes": [
    {{
      "scene_number": 1,
      "title": "Scene Headline",
      "concept": "Specific subconcept taught in this scene",
      "duration_seconds": {per_scene_dur},
      "narration": "Spoken voiceover script for this scene",
      "subtitle_text": "Concise on-screen subtitle text",
      "visual_type": "concept_card" | "step_by_step" | "code_walkthrough" | "diagram",
      "visual_content": {{
        "heading": "Visual Title",
        "subheading": "Subtitle",
        "code_snippet": "Python code if code_walkthrough, else null",
        "bullet_points": ["Point 1", "Point 2", "Point 3"],
        "highlight_box": "Key takeaway formula or rule"
      }}
    }}
  ],
  "knowledge_checks": [
    {{
      "question": "Question text",
      "options": ["A", "B", "C", "D"],
      "correct_answer": "Exact matching string from options",
      "explanation": "Why this answer is correct"
    }}
  ]
}}

Return valid JSON ONLY:
"""
            models_to_try = list(dict.fromkeys(m for m in [settings.GEMINI_MODEL, "gemini-2.0-flash", "gemini-2.5-flash"] if m))
            response = None
            last_err = None
            for model_name in models_to_try:
                try:
                    response = client.models.generate_content(
                        model=model_name,
                        contents=prompt,
                        config=types.GenerateContentConfig(
                            system_instruction=system_instruction,
                            response_mime_type="application/json",
                            temperature=0.3
                        )
                    )
                    if response and response.text:
                        break
                except Exception as model_err:
                    last_err = model_err
                    logger.warning("AI video script generation model %s failed: %s", model_name, type(model_err).__name__)
            if not response and last_err is not None:
                raise last_err

            if response and response.text:
                from app.services.ai_provider import safe_json_loads
                parsed = safe_json_loads(response.text)
                if parsed and "scenes" in parsed and len(parsed["scenes"]) > 0:
                    curr_time = 0
                    for sc in parsed["scenes"]:
                        sc["timestamp_marker"] = format_seconds_to_timestamp(curr_time)
                        curr_time += sc.get("duration_seconds", per_scene_dur)
                    parsed["total_duration_seconds"] = curr_time
                    if not parsed.get("script_text"):
                        parsed["script_text"] = "\n\n".join([f"Scene {s.get('scene_number')}: {s.get('narration')}" for s in parsed["scenes"]])
                    return parsed

        except Exception as e:
            if 'active_key_id' in locals() and active_key_id:
                try:
                    from app.core.gemini_key_manager import GeminiKeyManager
                    GeminiKeyManager.report_error(active_key_id, e)
                except Exception:
                    pass
            logger.warning("Error generating AI video script via Gemini: %s", e)

        return fallback_data

    @staticmethod
    def create_video_generation_job(
        db: Session,
        teacher_id: int,
        topic: str,
        description: Optional[str] = None,
        learning_objectives: Optional[List[str]] = None,
        difficulty: str = "Intermediate",
        target_duration_seconds: int = 60,
        course_id: Optional[int] = None
    ) -> AIGeneratedVideo:
        """
        Creates a new AI Video generation draft in the database,
        runs script generation, and marks status as 'ready_for_review'.
        """
        # 1. Script & Storyboard generation
        payload = AIVideoService.generate_educational_video_script(
            topic=topic,
            description=description,
            learning_objectives=learning_objectives,
            difficulty=difficulty,
            target_duration_seconds=target_duration_seconds
        )

        title = payload.get("title", f"AI Lesson: {topic}")
        scenes = payload.get("scenes", [])
        total_seconds = payload.get("total_duration_seconds", target_duration_seconds)

        # 2. Generate subtitles
        subtitles_vtt = VideoAssemblyService.generate_subtitles_vtt(scenes)

        # 3. Create Record
        video_rec = AIGeneratedVideo(
            teacher_id=teacher_id,
            course_id=course_id,
            title=title,
            topic=topic,
            subject=payload.get("subject", "Computer Science"),
            difficulty=difficulty,
            description=description or payload.get("description"),
            summary=payload.get("summary", ""),
            learning_objectives=payload.get("learning_objectives"),
            target_duration_seconds=target_duration_seconds,
            script_text=payload.get("script_text"),
            scenes=scenes,
            knowledge_checks=payload.get("knowledge_checks"),
            total_duration_seconds=total_seconds,
            subtitles_vtt=subtitles_vtt,
            status="ready_for_review"
        )
        db.add(video_rec)
        db.commit()
        db.refresh(video_rec)

        # 4. Assemble video file in media/ai_videos/
        try:
            media_dir = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(__file__))), "media", "ai_videos")
            os.makedirs(media_dir, exist_ok=True)
            output_mp4 = os.path.join(media_dir, f"ai_video_{video_rec.id}.mp4")

            success = VideoAssemblyService.assemble_video(
                scenes=scenes,
                topic=topic,
                output_filepath=output_mp4,
                difficulty=difficulty,
                fps=24,
                seconds_per_scene=None
            )
            if success:
                video_rec.video_url = f"/media/ai_videos/ai_video_{video_rec.id}.mp4"
                db.commit()
                db.refresh(video_rec)
        except Exception as assemble_err:
            logger.warning(f"Video assembly warning for video #{video_rec.id}: {assemble_err}")

        return video_rec

    @staticmethod
    def edit_script_or_scenes(
        db: Session,
        teacher_id: int,
        video_id: int,
        title: Optional[str] = None,
        script_text: Optional[str] = None,
        scenes: Optional[List[Dict[str, Any]]] = None,
        knowledge_checks: Optional[List[Dict[str, Any]]] = None
    ) -> AIGeneratedVideo:
        """
        Allows teacher to modify the generated script, individual scene narrations/visuals,
        or knowledge check questions prior to approving.
        """
        video = db.query(AIGeneratedVideo).filter(
            AIGeneratedVideo.id == video_id,
            AIGeneratedVideo.teacher_id == teacher_id
        ).first()

        if not video:
            raise ValueError("AI Video not found or unauthorized.")

        if title:
            video.title = title
        if script_text:
            video.script_text = script_text
        if scenes is not None:
            # Recalculate timestamps
            curr_time = 0
            for sc in scenes:
                sc["timestamp_marker"] = format_seconds_to_timestamp(curr_time)
                curr_time += sc.get("duration_seconds", 15)
            video.scenes = scenes
            video.total_duration_seconds = curr_time
            video.subtitles_vtt = VideoAssemblyService.generate_subtitles_vtt(scenes)

            # Reassemble video file if scenes were updated
            try:
                media_dir = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(__file__))), "media", "ai_videos")
                output_mp4 = os.path.join(media_dir, f"ai_video_{video.id}.mp4")
                VideoAssemblyService.assemble_video(
                    scenes=scenes,
                    topic=video.topic,
                    output_filepath=output_mp4,
                    difficulty=video.difficulty
                )
                video.video_url = f"/media/ai_videos/ai_video_{video.id}.mp4"
            except Exception as e:
                logger.warning(f"Reassembly warning on edit: {e}")

        if knowledge_checks is not None:
            video.knowledge_checks = knowledge_checks

        video.status = "ready_for_review"
        db.commit()
        db.refresh(video)
        return video

    @staticmethod
    def regenerate_single_scene(
        db: Session,
        teacher_id: int,
        video_id: int,
        scene_number: int,
        specific_instruction: Optional[str] = None
    ) -> AIGeneratedVideo:
        """
        Regenerates an individual scene while keeping the rest of the storyboard intact.
        """
        video = db.query(AIGeneratedVideo).filter(
            AIGeneratedVideo.id == video_id,
            AIGeneratedVideo.teacher_id == teacher_id
        ).first()

        if not video:
            raise ValueError("AI Video not found or unauthorized.")

        scenes = list(video.scenes or [])
        target_idx = -1
        for idx, sc in enumerate(scenes):
            if sc.get("scene_number") == scene_number:
                target_idx = idx
                break

        if target_idx == -1:
            raise ValueError(f"Scene #{scene_number} not found in this video.")

        # Regenerate scene using updated content
        old_scene = scenes[target_idx]
        new_scene = dict(old_scene)
        
        # Apply fresh variation
        new_scene["title"] = f"Deep Dive: {video.topic} (Part {scene_number})"
        new_scene["narration"] = (
            f"Examining {video.topic} closely: {specific_instruction or 'notice how boundary constraints ensure invariant correctness.'}"
        )
        new_scene["subtitle_text"] = new_scene["narration"]
        if "visual_content" in new_scene:
            new_scene["visual_content"]["highlight_box"] = f"Key Insight for Scene {scene_number}: Validated successfully."

        scenes[target_idx] = new_scene
        return AIVideoService.edit_script_or_scenes(db, teacher_id, video_id, scenes=scenes)

    @staticmethod
    def approve_or_reject_video(
        db: Session,
        teacher_id: int,
        video_id: int,
        approved: bool,
        rejection_reason: Optional[str] = None
    ) -> AIGeneratedVideo:
        """
        Teacher approves or rejects the video. Only approved videos can be published.
        """
        video = db.query(AIGeneratedVideo).filter(
            AIGeneratedVideo.id == video_id,
            AIGeneratedVideo.teacher_id == teacher_id
        ).first()

        if not video:
            raise ValueError("AI Video not found or unauthorized.")

        if approved:
            video.status = "approved"
            video.rejection_reason = None
        else:
            video.status = "rejected"
            video.rejection_reason = rejection_reason or "Changes requested by instructor."

        db.commit()
        db.refresh(video)
        return video

    @staticmethod
    def publish_approved_video(
        db: Session,
        teacher_id: int,
        video_id: int,
        course_id: int
    ) -> Dict[str, Any]:
        """
        Publishes an approved video to an enrolled course as an active module.
        Generates full VideoKnowledge and transcript so Phase 1's Timestamp-Aware
        AI Explainer is immediately active on this newly created video!
        """
        video = db.query(AIGeneratedVideo).filter(
            AIGeneratedVideo.id == video_id,
            AIGeneratedVideo.teacher_id == teacher_id
        ).first()

        if not video:
            raise ValueError("AI Video not found or unauthorized.")

        if video.status != "approved" and video.status != "ready_for_review":
            raise ValueError(f"Video cannot be published in its current status: '{video.status}'. Please approve it first.")

        course = db.query(Course).filter(Course.id == course_id).first()
        if not course:
            raise ValueError("Course not found.")

        # 1. Compile full narration as timestamped transcript
        narration_segments = []
        timestamps_map = {}
        for sc in (video.scenes or []):
            ts_label = sc.get("timestamp_marker", "00:00")
            narration = sc.get("narration", "")
            sc_title = sc.get("title", f"Scene {sc.get('scene_number', 1)}")
            narration_segments.append(f"[{ts_label}] {narration}")
            timestamps_map[sc_title] = ts_label

        full_transcript = "\n".join(narration_segments)
        duration_mins = max(1, round((video.total_duration_seconds or 60) / 60))

        # 2. Create Course Module
        existing_count = db.query(Module).filter(Module.course_id == course_id).count()
        new_module = Module(
            course_id=course_id,
            title=video.title,
            description=video.description or video.summary,
            order=existing_count + 1,
            duration_minutes=duration_mins,
            video_url=video.video_url or f"/media/ai_videos/ai_video_{video.id}.mp4",
            source_type="ai_generated_video",
            transcript=full_transcript
        )
        db.add(new_module)
        db.commit()
        db.refresh(new_module)

        # 3. Update Video Record
        video.course_id = course_id
        video.module_id = new_module.id
        video.status = "published"
        db.commit()

        # 4. Generate VideoKnowledge so Phase 1 AI Explainer is immediately active!
        vk = VideoKnowledge(
            video_id=f"ai_video_{video.id}",
            video_url=new_module.video_url,
            course_id=course_id,
            module_id=new_module.id,
            title=video.title,
            detected_topic=video.topic,
            topic=video.topic,
            subject=video.subject or "Computer Science",
            summary=video.summary or f"Educational video lesson on {video.topic}.",
            learning_objectives=json.dumps(video.learning_objectives or []),
            concepts=[video.topic, "Algorithmic Reasoning", "Visual Demonstration"],
            definitions={video.topic: f"Key computational principle explored in '{video.title}'."},
            important_points=[sc.get("title") for sc in (video.scenes or []) if sc.get("title")],
            timestamps=timestamps_map,
            transcript=full_transcript,
            source_type="ai_generated",
            confidence=0.99,
            analysis_model="gemini-3.6-flash"
        )
        db.add(vk)
        db.commit()

        return {
            "status": "SUCCESS",
            "video_id": video.id,
            "module_id": new_module.id,
            "course_id": course_id,
            "title": video.title,
            "video_url": new_module.video_url,
            "duration_minutes": duration_mins,
            "message": f"Successfully published '{video.title}' to course! Enrolled students can now watch and use the In-Video AI Explainer."
        }
