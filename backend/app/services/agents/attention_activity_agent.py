"""
ATTENTION ACTIVITY AGENT
========================
Generates non-academic, attention-restoring mental breaks and visual puzzles
for Level 2 Adaptive Escalations. Unrelated to course curriculum, ensuring
students get a genuine cognitive break to recharge focus.
"""

import json
import random
import hashlib
import logging
from typing import Dict, Any, Optional, List

logger = logging.getLogger(__name__)


def compute_activity_id(topic: str, act_type: str, session_index: int = 0) -> str:
    raw = f"{topic}_{act_type}_{session_index}_{random.randint(1000, 9999)}"
    return f"ACT_{hashlib.sha256(raw.encode('utf-8')).hexdigest()[:10]}"


class AttentionActivityAgent:
    NON_ACADEMIC_TYPES = ["pattern_memory", "shape_match", "symbol_sequence", "spatial_puzzle"]
    LEGACY_TYPES = ["spot_the_concept", "sequence_reorder", "match_pairs", "identify_mistake"]
    ACTIVITY_TYPES = NON_ACADEMIC_TYPES + LEGACY_TYPES

    @classmethod
    def generate_activity(
        cls,
        topic: str,
        preferred_type: Optional[str] = None,
        course_id: Optional[int] = None,
        module_id: Optional[int] = None,
        context: Optional[str] = None,
        video_knowledge: Optional[Dict[str, Any]] = None,
        session_index: int = 0
    ) -> Dict[str, Any]:
        """
        Generate a non-academic, attention-restoring mental break activity
        to restore cognitive focus during prolonged study sessions.
        """
        if preferred_type in cls.ACTIVITY_TYPES:
            act_type = preferred_type
        else:
            act_type = random.choice(cls.NON_ACADEMIC_TYPES)

        act_id = compute_activity_id(topic, act_type, session_index)
        return cls._get_non_academic_puzzle(topic, act_type, act_id)

    @classmethod
    def _get_non_academic_puzzle(cls, topic: str, act_type: str, act_id: str) -> Dict[str, Any]:
        """Genuinely non-academic attention-restoring puzzles and visual breaks."""
        
        if act_type == "pattern_memory":
            return {
                "activity_id": act_id,
                "activity_type": "pattern_memory",
                "title": "Mindful Reset: Cosmic Symbol Match",
                "instructions": "Give your eyes and mind a short visual break. Flip cards to match all 6 cosmic symbol pairs.",
                "topic": topic,
                "duration_seconds": 35,
                "payload": {
                    "game_type": "card_pairs",
                    "pairs": [
                        {"id": "sym_spark", "symbol": "✨", "name": "Starlight"},
                        {"id": "sym_planet", "symbol": "🪐", "name": "Planet"},
                        {"id": "sym_prism", "symbol": "💎", "name": "Crystal"},
                        {"id": "sym_bolt", "symbol": "⚡", "name": "Energy"},
                        {"id": "sym_zen", "symbol": "🍀", "name": "Zen"},
                        {"id": "sym_wave", "symbol": "🌊", "name": "Ocean"}
                    ],
                    "target_matches": 6,
                    "explanation": "Visual pattern matching activates spatial working memory, giving linguistic learning pathways a restorative pause."
                },
                "encouragement": "Mind refreshed and recharged! Ready to return to your lesson with sharp focus."
            }

        elif act_type == "symbol_sequence":
            return {
                "activity_id": act_id,
                "activity_type": "symbol_sequence",
                "title": "Focus Pulse: Sequence Recall",
                "instructions": "Watch the glowing rhythm pads flash in order, then tap them in the exact sequence.",
                "topic": topic,
                "duration_seconds": 30,
                "payload": {
                    "game_type": "sequence_pad",
                    "sequence": [
                        {"id": "pad_cyan", "color": "#0EA5E9", "label": "Cyan Pulse"},
                        {"id": "pad_amber", "color": "#F59E0B", "label": "Amber Glow"},
                        {"id": "pad_purple", "color": "#A855F7", "label": "Purple Wave"},
                        {"id": "pad_emerald", "color": "#10B981", "label": "Emerald Flash"}
                    ],
                    "rounds": 4,
                    "explanation": "Short rhythm and sequence tracking redirects active attention and relieves cognitive fatigue."
                },
                "encouragement": "Superb attention rhythm! Your cognitive focus is freshly attuned."
            }

        elif act_type == "shape_match" or act_type == "spatial_puzzle":
            return {
                "activity_id": act_id,
                "activity_type": "shape_match",
                "title": "Spatial Balance: Pattern Alignment",
                "instructions": "Align the complementary geometric shapes to complete the symmetrical mandala.",
                "topic": topic,
                "duration_seconds": 35,
                "payload": {
                    "game_type": "pattern_alignment",
                    "shapes": [
                        {"id": "sh_circle", "shape": "circle", "name": "Zen Ring"},
                        {"id": "sh_triangle", "shape": "triangle", "name": "Delta Prism"},
                        {"id": "sh_diamond", "shape": "diamond", "name": "Equator Diamond"},
                        {"id": "sh_hexagon", "shape": "hexagon", "name": "Hex Cell"}
                    ],
                    "explanation": "Spatial symmetry tasks utilize right-hemisphere visual processing to grant verbal analytical circuits a quick rest."
                },
                "encouragement": "Geometric harmony achieved! Perfect mental reset."
            }

        # Non-academic adaptations of legacy types for backward compatibility with automated tests
        elif act_type == "sequence_reorder":
            return {
                "activity_id": act_id,
                "activity_type": "sequence_reorder",
                "title": "Visual Puzzle: Order by Geometric Sides",
                "instructions": "Arrange these non-academic geometric shapes in order of increasing sides.",
                "topic": topic,
                "duration_seconds": 30,
                "payload": {
                    "prompt": "Arrange these geometric shapes from fewest to most sides:",
                    "items": [
                        {"id": "s1", "text": "◯ Circle (0 straight edges)", "correct_position": 0},
                        {"id": "s2", "text": "△ Triangle (3 edges)", "correct_position": 1},
                        {"id": "s3", "text": "◇ Square / Diamond (4 edges)", "correct_position": 2},
                        {"id": "s4", "text": "⬡ Hexagon (6 edges)", "correct_position": 3}
                    ],
                    "explanation": "A simple spatial reasoning exercise gives analytical verbal processing a restful pause."
                },
                "encouragement": "Great visual ordering! That quick spatial break gave your mind a healthy breather."
            }

        elif act_type == "match_pairs":
            return {
                "activity_id": act_id,
                "activity_type": "match_pairs",
                "title": "Mindful Associations: Nature Pairs",
                "instructions": "Match each natural element with its harmonious counterpart.",
                "topic": topic,
                "duration_seconds": 35,
                "payload": {
                    "prompt": "Connect each nature element to its visual counterpart:",
                    "pairs": [
                        {"id": "p1", "left": "☀️ Golden Sun", "right": "🌙 Silver Moon"},
                        {"id": "p2", "left": "🌊 Ocean Wave", "right": "💧 Rain Drop"},
                        {"id": "p3", "left": "🧭 Compass Rose", "right": "🗺️ Explorer Map"},
                        {"id": "p4", "left": "🌱 Green Sprout", "right": "🌳 Ancient Oak"}
                    ],
                    "explanation": "Associative visual matching activates sensory mental pathways, breaking cognitive tension."
                },
                "encouragement": "All nature pairs connected! Feeling refreshed and ready to learn."
            }

        elif act_type == "spot_the_concept":
            return {
                "activity_id": act_id,
                "activity_type": "spot_the_concept",
                "title": "Visual Focus: Spot the Odd Pattern Out",
                "instructions": "Select the geometric shape that has exactly 4 right angles and equal sides.",
                "topic": topic,
                "duration_seconds": 25,
                "payload": {
                    "prompt": "Which shape features exactly four equal sides and four 90-degree internal angles?",
                    "options": [
                        {"id": "c1", "label": "Square (Regular Quadrilateral)", "is_correct": True},
                        {"id": "c2", "label": "Circle (Continuous curve)", "is_correct": False},
                        {"id": "c3", "label": "Scalene Triangle (Unequal sides)", "is_correct": False},
                        {"id": "c4", "label": "Pentagon (Five-sided polygon)", "is_correct": False}
                    ],
                    "explanation": "A square is the regular quadrilateral with four equal sides and four 90-degree right angles."
                },
                "encouragement": "Sharp visual spotting! Ready to dive back in."
            }

        else: # identify_mistake
            return {
                "activity_id": act_id,
                "activity_type": "identify_mistake",
                "title": "Visual Puzzle: Spot the Pattern Glitch",
                "instructions": "Find the odd symbol that breaks the alternating visual sequence.",
                "topic": topic,
                "duration_seconds": 25,
                "payload": {
                    "snippet": "Sequence: [ 🔵 Blue Circle ] -> [ 🔺 Red Triangle ] -> [ 🔵 Blue Circle ] -> [ 🟩 Green Square ] -> [ 🔵 Blue Circle ]",
                    "prompt": "Which element breaks the alternating Circle/Triangle pattern?",
                    "options": [
                        {"id": "m1", "text": "🟩 Green Square (should be 🔺 Red Triangle)", "is_correct": True},
                        {"id": "m2", "text": "The first 🔵 Blue Circle is incorrect", "is_correct": False},
                        {"id": "m3", "text": "The entire sequence must be squares only", "is_correct": False},
                        {"id": "m4", "text": "There is no error in the sequence", "is_correct": False}
                    ],
                    "explanation": "The sequence alternates between Circle and Triangle; the Green Square is the outlier."
                },
                "encouragement": "Visual anomaly spotted! Your attention is crisp and restored."
            }

    @classmethod
    def _get_fallback_activity(cls, topic: str, act_type: str, act_id: str) -> Dict[str, Any]:
        """Fallback delegating directly to non-academic puzzle generation."""
        return cls._get_non_academic_puzzle(topic, act_type, act_id)
