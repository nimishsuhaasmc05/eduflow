import os
import shutil
import subprocess
import logging
from typing import List, Dict, Any, Optional
import numpy as np
from PIL import Image, ImageDraw, ImageFont
import cv2

from app.services.video_service import format_seconds_to_timestamp

logger = logging.getLogger(__name__)

class VideoAssemblyService:
    """
    Modular educational video assembly service.
    Renders high-definition educational scene visuals with Pillow/OpenCV,
    generates WebVTT subtitles, computes crossfade scene transitions,
    and produces playable MP4 video files.
    """

    @staticmethod
    def generate_subtitles_vtt(scenes: List[Dict[str, Any]]) -> str:
        """
        Builds compliant WebVTT subtitles from scene narrations and durations.
        """
        vtt_lines = ["WEBVTT", ""]
        curr_time = 0.0

        for idx, sc in enumerate(scenes, 1):
            dur = float(sc.get("duration_seconds", 15.0))
            start_sec = curr_time
            end_sec = curr_time + dur
            curr_time = end_sec

            # Format 00:00:00.000
            start_str = VideoAssemblyService._format_vtt_timestamp(start_sec)
            end_str = VideoAssemblyService._format_vtt_timestamp(end_sec)
            
            sub_text = sc.get("subtitle_text") or sc.get("narration") or sc.get("title", "")
            # Clean up line breaks for subtitles
            sub_text = " ".join(sub_text.split())

            vtt_lines.append(str(idx))
            vtt_lines.append(f"{start_str} --> {end_str}")
            vtt_lines.append(sub_text)
            vtt_lines.append("")

        return "\n".join(vtt_lines)

    @staticmethod
    def _format_vtt_timestamp(seconds: float) -> str:
        hrs = int(seconds // 3600)
        rem = seconds % 3600
        mins = int(rem // 60)
        secs = int(rem % 60)
        millis = int((seconds - int(seconds)) * 1000)
        return f"{hrs:02d}:{mins:02d}:{secs:02d}.{millis:03d}"

    @staticmethod
    def render_scene_frame(
        scene: Dict[str, Any],
        topic: str,
        difficulty: str = "Intermediate",
        width: int = 1280,
        height: int = 720
    ) -> np.ndarray:
        """
        Synthesizes a visual educational slide frame using Pillow.
        Returns a BGR numpy array ready for video encoding.
        """
        # Create base canvas with deep blue-slate gradient
        img = Image.new("RGB", (width, height), color=(10, 16, 28))
        draw = ImageDraw.Draw(img)

        # Draw subtle vertical gradient simulation
        for y in range(0, height, 4):
            ratio = y / height
            r = int(10 + ratio * 8)
            g = int(16 + ratio * 14)
            b = int(28 + ratio * 24)
            draw.line([(0, y), (width, y)], fill=(r, g, b), width=4)

        # Load standard fonts or default fallback
        try:
            font_title = ImageFont.truetype("arial.ttf", 36)
            font_heading = ImageFont.truetype("arialbd.ttf", 26)
            font_body = ImageFont.truetype("arial.ttf", 20)
            font_mono = ImageFont.truetype("consola.ttf", 18)
            font_small = ImageFont.truetype("arial.ttf", 14)
        except Exception:
            font_title = ImageFont.load_default()
            font_heading = ImageFont.load_default()
            font_body = ImageFont.load_default()
            font_mono = ImageFont.load_default()
            font_small = ImageFont.load_default()

        # 1. Top Header Banner
        header_bg_y = 65
        draw.rectangle([(40, 25), (width - 40, header_bg_y)], fill=(18, 28, 48), outline=(34, 52, 84), width=1)
        
        badge_text = f"EDUFLOW 2.0 • AI VIDEO STUDIO  |  TOPIC: {topic.upper()}  |  LEVEL: {difficulty.upper()}"
        draw.text((60, 36), badge_text, fill=(56, 189, 248), font=font_small)

        scene_num = scene.get("scene_number", 1)
        scene_title = scene.get("title", f"Scene {scene_num}")
        draw.text((width - 320, 36), f"SCENE {scene_num} : {scene.get('timestamp_marker', '00:00')}", fill=(148, 163, 184), font=font_small)

        # 2. Scene Title
        draw.text((60, 95), scene_title, fill=(255, 255, 255), font=font_title)

        # 3. Main Content Visual Card
        visual_content = scene.get("visual_content", {})
        visual_type = scene.get("visual_type", "concept_card")
        
        card_x1, card_y1 = 60, 160
        card_x2, card_y2 = width - 60, height - 130
        draw.rectangle([(card_x1, card_y1), (card_x2, card_y2)], fill=(15, 23, 42), outline=(30, 45, 74), width=2)

        # Card Heading
        heading = visual_content.get("heading") or scene_title
        subheading = visual_content.get("subheading") or visual_type.replace("_", " ").title()
        draw.text((card_x1 + 30, card_y1 + 25), heading, fill=(226, 232, 240), font=font_heading)
        draw.text((card_x1 + 30, card_y1 + 65), subheading, fill=(100, 116, 139), font=font_small)

        # Render content based on visual type
        content_y = card_y1 + 105

        if visual_type == "code_walkthrough" and visual_content.get("code_snippet"):
            code_snippet = visual_content["code_snippet"]
            # Code Box
            draw.rectangle([(card_x1 + 30, content_y), (card_x2 - 30, content_y + 190)], fill=(8, 12, 20), outline=(30, 58, 92), width=1)
            code_lines = code_snippet.split("\n")[:7]
            for c_idx, line in enumerate(code_lines):
                line_y = content_y + 15 + (c_idx * 24)
                draw.text((card_x1 + 45, line_y), f"{c_idx + 1:2d} |", fill=(71, 85, 105), font=font_mono)
                draw.text((card_x1 + 90, line_y), line, fill=(56, 189, 248), font=font_mono)
            content_y += 210

        # Bullet Points
        bullets = visual_content.get("bullet_points") or [
            f"Key aspect of {topic}",
            "Fundamental algorithm structure",
            "Optimal performance characteristics"
        ]
        for b_idx, bullet in enumerate(bullets[:4]):
            b_y = content_y + (b_idx * 34)
            if b_y < card_y2 - 70:
                draw.text((card_x1 + 35, b_y), "✓", fill=(56, 189, 248), font=font_body)
                draw.text((card_x1 + 65, b_y), bullet, fill=(203, 213, 225), font=font_body)

        # Highlight Takeaway Box
        highlight = visual_content.get("highlight_box")
        if highlight:
            hl_y1 = card_y2 - 60
            draw.rectangle([(card_x1 + 20, hl_y1), (card_x2 - 20, card_y2 - 15)], fill=(12, 38, 64), outline=(14, 165, 233), width=1)
            draw.text((card_x1 + 35, hl_y1 + 12), f"💡 KEY TAKEAWAY: {highlight}", fill=(240, 249, 255), font=font_small)

        # 4. Bottom Subtitle Banner
        sub_text = scene.get("subtitle_text") or scene.get("narration") or ""
        if sub_text:
            sub_y1 = height - 100
            sub_y2 = height - 30
            draw.rectangle([(80, sub_y1), (width - 80, sub_y2)], fill=(4, 8, 16), outline=(56, 189, 248), width=1)
            # Center or wrap subtitle text
            if len(sub_text) > 110:
                sub_display = sub_text[:107] + "..."
            else:
                sub_display = sub_text
            draw.text((110, sub_y1 + 18), f"🗣️  {sub_display}", fill=(255, 255, 255), font=font_body)

        # Convert RGB PIL Image to BGR for OpenCV
        frame_rgb = np.array(img)
        frame_bgr = cv2.cvtColor(frame_rgb, cv2.COLOR_RGB2BGR)
        return frame_bgr

    @classmethod
    def assemble_video(
        cls,
        scenes: List[Dict[str, Any]],
        topic: str,
        output_filepath: str,
        difficulty: str = "Intermediate",
        fps: int = 24,
        seconds_per_scene: Optional[int] = None
    ) -> bool:
        """
        Assembles all scene frames into a valid playable MP4 video file
        complete with crossfade scene transitions.
        """
        os.makedirs(os.path.dirname(os.path.abspath(output_filepath)), exist_ok=True)
        width, height = 1280, 720
        transition_frames = 18  # 0.75 seconds crossfade at 24fps

        # Render all static scene frames
        scene_frames = []
        for sc in scenes:
            frame = cls.render_scene_frame(
                scene=sc,
                topic=topic,
                difficulty=difficulty,
                width=width,
                height=height
            )
            scene_frames.append(frame)

        if not scene_frames:
            logger.error("No scene frames rendered for video assembly.")
            return False

        # OpenCV VideoWriter with fallback codecs
        codecs_to_try = [
            ("mp4v", ".mp4"),
            ("avc1", ".mp4"),
            ("XVID", ".avi")
        ]

        writer = None
        for codec_str, _ in codecs_to_try:
            try:
                fourcc = cv2.VideoWriter_fourcc(*codec_str)
                temp_writer = cv2.VideoWriter(output_filepath, fourcc, fps, (width, height))
                if temp_writer.isOpened():
                    writer = temp_writer
                    logger.info(f"OpenCV VideoWriter initialized successfully using codec: {codec_str}")
                    break
            except Exception as e:
                logger.warning(f"Codec {codec_str} failed: {e}")

        if not writer or not writer.isOpened():
            logger.error("Failed to initialize any OpenCV VideoWriter codec.")
            return False

        try:
            total_scenes = len(scenes)
            for idx, sc in enumerate(scenes):
                duration_sec = seconds_per_scene or sc.get("duration_seconds", 10)
                # Keep short for demo demonstration (e.g. 5-10s per scene)
                num_frames = int(max(3, duration_sec) * fps)
                current_frame = scene_frames[idx]

                # If there is a next scene, reserve transition_frames for crossfade
                if idx < total_scenes - 1:
                    static_frames_count = max(1, num_frames - transition_frames)
                    next_frame = scene_frames[idx + 1]

                    # 1. Static portion of current scene
                    for _ in range(static_frames_count):
                        writer.write(current_frame)

                    # 2. Crossfade transition into next scene
                    for t in range(transition_frames):
                        alpha = t / float(transition_frames)
                        blended = cv2.addWeighted(current_frame, 1.0 - alpha, next_frame, alpha, 0)
                        writer.write(blended)
                else:
                    # Final scene: write all frames
                    for _ in range(num_frames):
                        writer.write(current_frame)

            writer.release()
            logger.info(f"Video assembly complete: {output_filepath}")
            return True

        except Exception as err:
            logger.error(f"Error during video assembly: {err}")
            if writer:
                writer.release()
            return False

    @staticmethod
    def check_ffmpeg_available() -> bool:
        """Checks if ffmpeg is executable on the system PATH."""
        return shutil.which("ffmpeg") is not None
