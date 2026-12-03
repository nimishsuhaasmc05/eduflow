import re
import abc
import json
import logging
from typing import Dict, Any, List, Optional
from app.core.config import settings

logger = logging.getLogger(__name__)

def safe_json_loads(text: str) -> Any:
    if not text:
        return {}
    clean = text.strip()
    if clean.startswith("```json"):
        clean = clean[7:]
    elif clean.startswith("```"):
        clean = clean[3:]
    if clean.endswith("```"):
        clean = clean[:-3]
    clean = clean.strip()

    try:
        return json.loads(clean, strict=False)
    except Exception:
        # Fix unescaped backslashes often emitted by LLMs in LaTeX / code
        sanitized = re.sub(r'\\(?![/"\\bfnrtu]|u[0-9a-fA-F]{4})', r'\\\\', clean)
        return json.loads(sanitized, strict=False)

class AIProvider(abc.ABC):
    """
    Abstract AI Provider Interface for Edu-Flow.
    Supports vendor switching between Gemini, OpenAI, and other LLM providers.
    """

    @abc.abstractmethod
    def generate_answer(
        self,
        prompt: str,
        system_instruction: str,
        detected_topic: str = "Lesson Topic"
    ) -> Dict[str, Any]:
        """Generate structured tutor answer JSON."""
        pass

    @abc.abstractmethod
    def analyze_video(
        self,
        title: str,
        description: str,
        transcript: str
    ) -> Dict[str, Any]:
        """Extract structured video knowledge JSON."""
        pass

    @abc.abstractmethod
    def generate_quiz(
        self,
        topic: str,
        target_affect: str,
        num_questions: int = 1,
        context: Optional[str] = None,
        video_knowledge: Optional[Dict[str, Any]] = None
    ) -> Dict[str, Any]:
        """Generate state-adapted quiz JSON grounded in lesson content."""
        pass

    @abc.abstractmethod
    def generate_socratic_question(
        self,
        query: str,
        topic: str,
        affect_state: str
    ) -> str:
        """Generate a Socratic guiding question."""
        pass


class GeminiProvider(AIProvider):
    def __init__(self):
        try:
            from app.core.gemini_key_manager import GeminiKeyManager
            self.client = GeminiKeyManager.get_client()
        except Exception as e:
            logger.debug(f"GeminiKeyManager error in GeminiProvider: {e}")
            self.client = None

        if not self.client:
            from app.core.gemini_key_manager import GeminiKeyManager, build_genai_client
            if not (GeminiKeyManager._initialized and GeminiKeyManager._keys):
                api_key = settings.GEMINI_API_KEY
                if api_key and len(api_key.strip()) >= 10 and not api_key.startswith("dummy"):
                    try:
                        self.client = build_genai_client(api_key.strip())
                    except Exception:
                        self.client = None
                else:
                    self.client = None

    @staticmethod
    def _get_models_to_try() -> List[str]:
        candidates = [settings.GEMINI_MODEL, "gemini-2.0-flash", "gemini-2.5-flash"]
        return list(dict.fromkeys(c.strip() for c in candidates if c and str(c).strip()))

    def generate_answer(
        self,
        prompt: str,
        system_instruction: str,
        detected_topic: str = "Lesson Topic"
    ) -> Dict[str, Any]:
        if not self.client:
            return self._fallback_answer(prompt, detected_topic)

        try:
            from google.genai import types
            models_to_try = self._get_models_to_try()
            
            schema_prompt = (
                f"{prompt}\n\n"
                "IMPORTANT: Respond with a valid JSON object matching this schema:\n"
                "{\n"
                '  "answer": "Detailed, step-by-step educational explanation and Socratic response answering the question based on the retrieved course materials.",\n'
                '  "hint": "A guiding pedagogical hint or question prompting deeper reasoning.",\n'
                '  "socratic_question": "A thought-provoking question to check understanding.",\n'
                '  "simplified_explanation": "1-2 sentence simplified breakdown of the core concept.",\n'
                '  "analogies": ["An intuitive real-world analogy illustrating the concept."],\n'
                '  "suggested_followups": ["Followup Question 1", "Followup Question 2", "Followup Question 3"]\n'
                "}"
            )

            for model_name in models_to_try:
                try:
                    chat = self.client.chats.create(
                        model=model_name,
                        config=types.GenerateContentConfig(
                            system_instruction=system_instruction,
                            response_mime_type="application/json",
                            temperature=0.2
                        )
                    )
                    res = chat.send_message(schema_prompt)
                    if res and res.text:
                        parsed = safe_json_loads(res.text)
                        if isinstance(parsed, dict):
                            return parsed
                except Exception as e:
                    logger.warning(f"Gemini model {model_name} failed: {e}")
        except Exception as err:
            logger.error(f"GeminiProvider generate_answer error: {err}")

        # Failover to OpenAI GPT-4 if configured
        if settings.OPENAI_API_KEY and len(settings.OPENAI_API_KEY.strip()) >= 10:
            try:
                oa_prov = OpenAIProvider()
                if oa_prov.client:
                    return oa_prov.generate_answer(prompt, system_instruction, detected_topic)
            except Exception as oa_err:
                logger.warning(f"OpenAI failover generate_answer error: {oa_err}")

        return self._fallback_answer(prompt, detected_topic)

    def analyze_video(
        self,
        title: str,
        description: str,
        transcript: str
    ) -> Dict[str, Any]:
        if not self.client:
            return self._fallback_video_analysis(title)

        try:
            from google.genai import types
            models_to_try = self._get_models_to_try()
            analysis_prompt = f"""
            Perform structured educational analysis of this video lesson.
            TITLE: {title}
            DESCRIPTION: {description}
            TRANSCRIPT: {transcript[:4000]}

            Return JSON object with keys:
            - "detected_topic": main topic
            - "subject": subject area
            - "summary": 2-3 sentence overview
            - "learning_objectives": list of string goals
            - "concepts": list of core concept names
            - "definitions": dict of concept: definition
            - "important_points": list of key takeaways
            - "examples": list of real-world examples
            - "procedures": list of step-by-step procedures
            - "formulas": list of formulas or equations
            - "timestamps": dict of timestamp: concept
            """

            for model_name in models_to_try:
                try:
                    chat = self.client.chats.create(
                        model=model_name,
                        config=types.GenerateContentConfig(
                            response_mime_type="application/json",
                            temperature=0.1
                        )
                    )
                    res = chat.send_message(analysis_prompt)
                    if res and res.text:
                        return safe_json_loads(res.text)
                except Exception as model_err:
                    logger.warning("Gemini analyze_video model %s failed: %s", model_name, type(model_err).__name__)
        except Exception as e:
            logger.warning("Gemini analyze_video exception: %s", type(e).__name__)

        return self._fallback_video_analysis(title)

    @staticmethod
    def _validate_live_quiz(
        parsed: Any,
        topic: str,
        num_questions: int,
        context: Optional[str] = None,
        video_knowledge: Optional[Dict[str, Any]] = None,
    ) -> Optional[Dict[str, Any]]:
        """Validate schema completeness and lesson-topic grounding for live LLM quiz JSON."""
        if not isinstance(parsed, dict) or not isinstance(parsed.get("questions"), list):
            return None

        valid_qs: List[Dict[str, Any]] = []
        for raw in parsed["questions"]:
            if not isinstance(raw, dict):
                continue
            q_text = str(raw.get("question") or raw.get("text") or "").strip()
            opts = raw.get("options")
            if not q_text or not isinstance(opts, list):
                continue
            clean_opts = [str(o).strip() for o in opts if str(o).strip()]
            if len(clean_opts) < 2 or len(set(clean_opts)) < 2:
                continue
            raw_c = raw.get("correct_index", raw.get("correct_answer", raw.get("correct", 0)))
            if isinstance(raw_c, bool):
                continue
            try:
                c_idx = int(raw_c)
            except (TypeError, ValueError):
                continue
            if c_idx < 0 or c_idx >= len(clean_opts):
                continue
            expl = str(raw.get("explanation") or "").strip()
            if not expl:
                continue
            normalized = dict(raw)
            normalized["question"] = q_text
            normalized["options"] = clean_opts
            normalized["correct_index"] = c_idx
            normalized["explanation"] = expl
            valid_qs.append(normalized)

        if len(valid_qs) < max(1, min(num_questions, 3)):
            logger.warning(
                "GeminiProvider: rejected quiz with %d valid questions (expected at least %d; raw=%d).",
                len(valid_qs), max(1, min(num_questions, 3)), len(parsed["questions"])
            )
            return None

        # Grounding verification: combined quiz text must overlap meaningful keywords from topic/context/knowledge
        stop = {"with", "from", "that", "this", "what", "which", "when", "where", "how", "about", "into", "over", "under", "lesson", "module", "course", "study"}
        ref_parts = [topic or "", context or ""]
        if isinstance(video_knowledge, dict):
            ref_parts.append(str(video_knowledge.get("summary") or ""))
            ref_parts.extend(str(c) for c in (video_knowledge.get("concepts") or []))
            ref_parts.extend(str(p) for p in (video_knowledge.get("important_points") or []))
        ref_tokens = {
            w.lower()
            for w in re.findall(r"[A-Za-z0-9]{4,}", " ".join(ref_parts))
            if w.lower() not in stop
        }
        if ref_tokens:
            quiz_text = " ".join(
                f"{q['question']} {' '.join(q['options'])} {q['explanation']}"
                for q in valid_qs
            ).lower()
            if not any(tok in quiz_text for tok in ref_tokens):
                logger.warning("GeminiProvider: rejected ungrounded live quiz for topic '%s'.", topic)
                return None

        return {
            "title": str(parsed.get("title") or f"Adaptive Knowledge Check: {topic}"),
            "questions": valid_qs,
            "generation_source": "gemini_live",
        }

    def generate_quiz(
        self,
        topic: str,
        target_affect: str,
        num_questions: int = 1,
        context: Optional[str] = None,
        video_knowledge: Optional[Dict[str, Any]] = None
    ) -> Dict[str, Any]:
        from app.core.gemini_key_manager import GeminiKeyManager, MAX_RETRIES

        grounding_text = f"\nLesson Context / Transcript:\n{context}\n" if context else ""
        vk_text = ""
        if video_knowledge:
            summary = video_knowledge.get("summary", "")
            concepts = ", ".join(video_knowledge.get("concepts", []))
            vk_text = f"\nVideo Summary: {summary}\nKey Concepts: {concepts}\n"

        prompt = f"""
        Generate an adaptive multiple-choice micro-quiz with EXACTLY {num_questions} targeted questions for a student studying: '{topic}'.
        Target affective state: {target_affect}.
        {grounding_text}{vk_text}

        Strictly ground all {num_questions} questions in the provided lesson/video content. Do not invent unrelated topics.
        The "questions" JSON array MUST contain EXACTLY {num_questions} question objects.
        Every question MUST have 4 distinct options, a valid 0-based integer correct_index (0, 1, 2, or 3), and a concise explanation.
        Use image_required: true ONLY when a visual diagram (such as tree structure, linked list, or algorithmic flow) is genuinely essential to answer the question. Otherwise set image_required: false.

        Return JSON matching this exact structure:
        {{
            "title": "Adaptive Knowledge Check: {topic}",
            "questions": [
                {{
                    "id": 1,
                    "topic": "{topic}",
                    "question": "Question text here?",
                    "options": ["Option A", "Option B", "Option C", "Option D"],
                    "correct_index": 0,
                    "explanation": "Why this is correct grounded in lesson facts.",
                    "engaging_element": {{
                        "type": "fun_fact",
                        "title": "Did You Know?",
                        "content": "A crisp, engaging real-world application grounded in this lesson."
                    }},
                    "image_required": false,
                    "image_optional": false,
                    "image_reference": null,
                    "timestamp_reference": "02:30",
                    "timestamp_seconds": 150
                }}
            ]
        }}
        """

        try:
            from google.genai import types
            models_to_try = self._get_models_to_try()
            for _attempt in range(MAX_RETRIES):
                client, key_id = GeminiKeyManager.get_client_with_retry(max_retries=1)
                if not client:
                    if _attempt == 0 and self.client is not None and not (GeminiKeyManager._initialized and GeminiKeyManager._keys):
                        client = self.client
                        key_id = None
                    else:
                        break
                last_model_err = None
                key_reported = False
                for model_name in models_to_try:
                    try:
                        chat = client.chats.create(
                            model=model_name,
                            config=types.GenerateContentConfig(
                                response_mime_type="application/json",
                                temperature=0.2
                            )
                        )
                        res = chat.send_message(prompt)
                        if res and res.text:
                            parsed = safe_json_loads(res.text)
                            validated = self._validate_live_quiz(
                                parsed, topic=topic, num_questions=num_questions,
                                context=context, video_knowledge=video_knowledge
                            )
                            if validated:
                                logger.info(
                                    "GeminiProvider: live Gemini quiz validated (model=%s, count=%d).",
                                    model_name, len(validated["questions"])
                                )
                                return validated
                            logger.warning(
                                "GeminiProvider: malformed or ungrounded quiz from model=%s; falling back safely.",
                                model_name
                            )
                    except Exception as model_err:
                        last_model_err = model_err
                        err_lower = str(model_err).lower()
                        logger.warning("Gemini quiz generation with model %s failed: %s", model_name, type(model_err).__name__)
                        if any(tok in err_lower for tok in ("429", "quota", "rate", "resource_exhausted", "401", "api_key_invalid", "api key not valid")):
                            if key_id:
                                GeminiKeyManager.report_error(key_id, model_err)
                                key_reported = True
                            break
                        continue
                if key_id and not key_reported and last_model_err is not None:
                    GeminiKeyManager.report_error(key_id, last_model_err)
                if key_id is None:
                    break
        except Exception as e:
            logger.warning(f"Gemini generate_quiz exception: {e}")

        logger.warning("GeminiProvider: using deterministic grounded fallback quiz for topic '%s'.", topic)
        fallback = self._fallback_quiz(topic, target_affect, num_questions, video_knowledge)
        fallback["generation_source"] = "grounded_fallback"
        return fallback

    def generate_socratic_question(
        self,
        query: str,
        topic: str,
        affect_state: str
    ) -> str:
        return f"To help you understand '{query}' in {topic}: What step would you take first to break this down?"

    def _fallback_answer(self, prompt: str, topic: str) -> Dict[str, Any]:
        question_clean = ""
        module_title = topic
        rag_snippets = []
        current_section = None

        for line in str(prompt).split("\n"):
            line_str = line.strip()
            if "STUDENT QUESTION:" in line_str:
                question_clean = line_str.split(":", 1)[-1].strip()
            elif "CURRENT COURSE / MODULE:" in line_str or "CURRENT LESSON:" in line_str:
                module_title = line_str.split(":", 1)[-1].strip()
            elif "RETRIEVED COURSE CONTENT" in line_str or "RETRIEVED LESSON CONTENT" in line_str:
                current_section = "RAG"
            elif "COURSE KNOWLEDGE SUMMARY:" in line_str or "LESSON SUMMARY:" in line_str:
                current_section = "SUMMARY"
            elif "PEDAGOGICAL MODE:" in line_str or "RECENT CONVERSATION" in line_str or "CURRENT PLAYBACK" in line_str or "INSTRUCTION:" in line_str:
                current_section = None
            elif current_section == "RAG" and line_str and not ("No relevant" in line_str or "No specific" in line_str):
                rag_snippets.append(line_str)

        if not question_clean:
            question_clean = f"Key concepts of {topic}"

        # Build grounded explanation using actual retrieved snippets if available
        if rag_snippets:
            clean_snip = " ".join(rag_snippets[:2])
            if len(clean_snip) > 300:
                clean_snip = clean_snip[:300] + "..."
            ans_body = (
                f"In **{module_title}**, regarding '{question_clean}':\n\n"
                f"**Lesson Material Reference:**\n"
                f"> {clean_snip}\n\n"
                f"**Core Explanation:**\n"
                f"When working with **{topic}**, this concept directly addresses how procedures handle input constraints and transformation steps. "
                f"Understanding this behavior ensures algorithmic correctness and optimal execution.\n\n"
                f"**Application:**\n"
                f"Ensure you verify edge cases (such as empty inputs, single elements, or boundary values) when applying this in your code."
            )
        else:
            ans_body = (
                f"I could not find specific coverage for '{question_clean}' in the materials or video transcript for **{module_title}**. "
                f"This lesson is focused on **{topic}**.\n\n"
                f"**General Insight:**\n"
                f"If this concept relates to another part of the curriculum, feel free to switch to that lesson or ask how it connects to **{topic}**."
            )

        return {
            "answer": ans_body,
            "hint": f"Consider the invariants and constraints specific to {topic}.",
            "socratic_question": f"In {topic}, what step would you verify first when encountering '{question_clean}'?",
            "simplified_explanation": f"Understanding '{question_clean}' allows you to reason about {topic} with predictable behavior.",
            "analogies": [f"Think of {topic} as a structured workflow where each operation depends on the integrity of the previous step."],
            "suggested_followups": [
                f"How does {topic} perform under edge cases?",
                f"Can you provide a concrete code snippet demonstrating this?",
                f"How does this relate to other modules in this course?"
            ],
            "sources": [f"Module: {module_title}", f"Topic: {topic}"]
        }

    def _fallback_video_analysis(self, title: str) -> Dict[str, Any]:
        return {
            "detected_topic": title,
            "subject": "Computer Science & Education",
            "summary": f"Structured video lesson covering {title}.",
            "learning_objectives": [f"Master core principles of {title}"],
            "concepts": [title, "Core Principles", "Key Techniques"],
            "definitions": {title: f"Foundational subject covering {title}."},
            "important_points": [f"Key takeaways from {title}."],
            "examples": [f"Practical applications of {title}."],
            "procedures": ["Standard step-by-step execution."],
            "formulas": [],
            "timestamps": {"00:00": f"Introduction to {title}"}
        }

    def _fallback_quiz(
        self,
        topic: str,
        target_affect: str,
        num_questions: int = 1,
        video_knowledge: Optional[Dict[str, Any]] = None
    ) -> Dict[str, Any]:
        topic_lower = topic.lower()
        if "algorithm" in topic_lower and "search" not in topic_lower and "sort" not in topic_lower:
            questions = [
                {
                    "id": "q_algo_1",
                    "question": "What is the primary definition of an algorithm in computer science?",
                    "options": [
                        "A well-defined computational procedure that takes inputs and produces an output",
                        "A physical hardware component inside the central processing unit",
                        "A programming language designed exclusively for database management",
                        "An unorganized collection of random instructions"
                    ],
                    "correct_index": 0,
                    "explanation": "An algorithm is a formal step-by-step recipe that transforms valid input values into desired output values."
                },
                {
                    "id": "q_algo_2",
                    "question": "What does Big-O asymptotic notation primarily measure?",
                    "options": [
                        "The exact number of CPU clock cycles required on a specific computer",
                        "The upper bound on how runtime or memory grows as the input size n approaches infinity",
                        "The total size of the source code file in kilobytes",
                        "The network transmission bandwidth between client and server"
                    ],
                    "correct_index": 1,
                    "explanation": "Big-O notation characterizes the asymptotic growth rate of an algorithm's resource consumption as input size scales."
                },
                {
                    "id": "q_algo_3",
                    "question": "Why is algorithmic correctness essential before optimizing for speed?",
                    "options": [
                        "Incorrect algorithms cannot be compiled by modern programming languages",
                        "An efficient algorithm that produces incorrect output has zero computational value",
                        "Computer processors automatically slow down when executing buggy code",
                        "All algorithms are required by law to execute in constant time"
                    ],
                    "correct_index": 1,
                    "explanation": "An algorithm must first be provably correct; producing incorrect answers fast is useless."
                },
                {
                    "id": "q_algo_4",
                    "question": "Which asymptotic growth rate represents the fastest growing runtime for large inputs?",
                    "options": [
                        "O(2^n) exponential time",
                        "O(n log n) linearithmic time",
                        "O(n^2) quadratic time",
                        "O(log n) logarithmic time"
                    ],
                    "correct_index": 0,
                    "explanation": "Exponential growth O(2^n) scales much faster than polynomial or linearithmic curves as n grows."
                },
                {
                    "id": "q_algo_5",
                    "question": "In algorithm design, what does the term 'in-place' mean regarding memory consumption?",
                    "options": [
                        "The algorithm uses O(1) auxiliary space beyond the input data structure itself",
                        "The algorithm only runs on a local machine rather than the cloud",
                        "The algorithm saves output directly to disk rather than RAM",
                        "The algorithm requires allocating a secondary array equal to size n"
                    ],
                    "correct_index": 0,
                    "explanation": "An in-place algorithm transforms the input using a small, constant amount O(1) of extra memory."
                },
                {
                    "id": "q_algo_6",
                    "question": "What distinguishes best-case complexity (Big-Omega) from worst-case complexity (Big-O)?",
                    "options": [
                        "Big-Omega provides the asymptotic lower bound on runtime for favorable inputs, while Big-O provides the upper bound",
                        "Big-Omega only applies to hardware memory while Big-O applies to CPU clock speed",
                        "Big-Omega measures compilation time while Big-O measures runtime",
                        "They are mathematically identical terms with different names"
                    ],
                    "correct_index": 0,
                    "explanation": "Big-Omega describes the minimum runtime required on any input of size n, whereas Big-O guarantees an upper bound."
                }
            ]
        elif "data structure" in topic_lower and "array" not in topic_lower:
            questions = [
                {
                    "id": "q_ds_1",
                    "question": "What is the primary characteristic of Random Access Memory (RAM) in modern computing?",
                    "options": [
                        "Any memory address can be read or written in O(1) constant time regardless of physical location",
                        "Memory can only be accessed sequentially from the lowest address to the highest",
                        "Data is permanently retained even after the system is completely powered down",
                        "Accessing memory requires traversing pointers through all intermediate cells"
                    ],
                    "correct_index": 0,
                    "explanation": "RAM allows constant time O(1) direct addressing to any memory byte via numerical hardware addresses."
                },
                {
                    "id": "q_ds_2",
                    "question": "How does contiguous memory allocation in an array differ from pointer-based nodes?",
                    "options": [
                        "Contiguous memory stores sequential elements in adjacent RAM cells, enabling direct index arithmetic",
                        "Contiguous memory scatters elements randomly across the heap without order",
                        "Pointer-based nodes always require less memory than contiguous arrays",
                        "Contiguous memory requires traversing pointers from the head node"
                    ],
                    "correct_index": 0,
                    "explanation": "Contiguous arrays place elements back-to-back, allowing address calculation via Address = Base + i * Size in O(1) time."
                },
                {
                    "id": "q_ds_3",
                    "question": "Why does a dynamic array double its capacity when full instead of growing by 1 element?",
                    "options": [
                        "To achieve O(1) amortized insertion time by reducing the frequency of expensive memory reallocations",
                        "Because computer hardware only supports memory allocations in powers of two",
                        "To prevent other programs from utilizing system RAM",
                        "It is required by programming language syntax rules"
                    ],
                    "correct_index": 0,
                    "explanation": "Geometric resizing (doubling capacity) ensures that appending n elements takes O(n) total time, giving O(1) amortized cost per append."
                },
                {
                    "id": "q_ds_4",
                    "question": "What trade-off is made when choosing an array over a linked list for frequent search operations?",
                    "options": [
                        "Arrays provide faster O(1) indexed reads and cache locality but cost O(n) to insert into the middle",
                        "Arrays require more pointer overhead per item than linked lists",
                        "Linked lists allow O(1) random binary search while arrays do not",
                        "Arrays cannot store numerical values"
                    ],
                    "correct_index": 0,
                    "explanation": "Arrays excel at fast random access and cache performance, but shifting elements on middle insertion costs O(n)."
                },
                {
                    "id": "q_ds_5",
                    "question": "What is spatial locality in CPU cache architecture and why does it benefit contiguous arrays?",
                    "options": [
                        "When memory near recently accessed data is loaded into CPU cache lines ahead of time",
                        "The physical geographical location of the server data center",
                        "The process of translating domain names into IP addresses",
                        "The encryption of data at rest in storage drives"
                    ],
                    "correct_index": 0,
                    "explanation": "CPUs fetch contiguous chunks of memory into fast cache lines; arrays leverage spatial locality directly."
                },
                {
                    "id": "q_ds_6",
                    "question": "What is the primary memory overhead in a Doubly Linked List compared to an Array?",
                    "options": [
                        "Each node requires two additional pointers (next and prev) in heap memory",
                        "Doubly linked lists require reserving double the entire RAM capacity upfront",
                        "Arrays consume pointer overhead while linked lists do not",
                        "Doubly linked lists cannot store objects or records"
                    ],
                    "correct_index": 0,
                    "explanation": "Each node in a doubly linked list stores two pointer references along with its payload."
                }
            ]
        elif "array" in topic_lower or "linked list" in topic_lower:
            questions = [
                {
                    "id": "q_arr_1",
                    "question": "What is the time complexity of accessing an element by index in a standard array?",
                    "options": [
                        "O(1) constant time",
                        "O(n) linear time",
                        "O(log n) logarithmic time",
                        "O(n^2) quadratic time"
                    ],
                    "correct_index": 0,
                    "explanation": "Array indexing calculates the exact memory offset in O(1) constant time."
                },
                {
                    "id": "q_arr_2",
                    "question": "In a singly linked list, what does each node object contain?",
                    "options": [
                        "The stored data value and a memory reference/pointer to the next node",
                        "Only the numerical index of the element in the array",
                        "A contiguous block of memory for all future elements",
                        "A pointer to the operating system kernel"
                    ],
                    "correct_index": 0,
                    "explanation": "Each node in a singly linked list contains its payload data and a pointer referencing the next node in the sequence."
                },
                {
                    "id": "q_arr_3",
                    "question": "What is the time complexity of inserting a new head node into a singly linked list when given the pointer to the current head?",
                    "options": [
                        "O(1) constant time",
                        "O(n) linear time",
                        "O(log n) logarithmic time",
                        "O(n^2) quadratic time"
                    ],
                    "correct_index": 0,
                    "explanation": "Inserting at the head simply creates a node, points its next reference to the old head, and updates the head pointer in O(1) steps."
                },
                {
                    "id": "q_arr_4",
                    "question": "What happens to the remaining nodes when an element is removed from the middle of a standard array of size n?",
                    "options": [
                        "All subsequent elements must be shifted one position left in O(n) time to maintain contiguous layout",
                        "The array automatically becomes a linked list without shifting elements",
                        "The middle element is permanently replaced with a pointer to NULL",
                        "All elements are immediately sorted in ascending order"
                    ],
                    "correct_index": 0,
                    "explanation": "Contiguous arrays cannot have holes; deleting at index k requires shifting n - k - 1 elements left."
                },
                {
                    "id": "q_arr_5",
                    "question": "How do you detect a cycle in a singly linked list with O(1) auxiliary space?",
                    "options": [
                        "Using Floyd's Tortoise and Hare algorithm with slow and fast pointers",
                        "Storing every visited pointer address in a secondary hash table",
                        "Counting total elements and comparing with list capacity",
                        "Reversing the list from tail to head"
                    ],
                    "correct_index": 0,
                    "explanation": "Floyd's cycle-finding algorithm moves two pointers at different speeds (1x and 2x) in O(1) space."
                },
                {
                    "id": "q_arr_6",
                    "question": "What is the time complexity to find the k-th element from the end of a singly linked list of length n in one pass?",
                    "options": [
                        "O(n) time using two pointers separated by distance k",
                        "O(1) constant time direct access",
                        "O(n^2) quadratic nested iteration",
                        "O(log n) binary traversal"
                    ],
                    "correct_index": 0,
                    "explanation": "Using two pointers spaced k nodes apart allows finding the target in a single O(n) pass."
                }
            ]
        elif "sort" in topic_lower:
            questions = [
                {
                    "id": "q_sort_1",
                    "question": "What is the worst-case time complexity of Merge Sort on an array of size n?",
                    "options": [
                        "O(n log n) linearithmic time",
                        "O(n^2) quadratic time",
                        "O(n) linear time",
                        "O(1) constant time"
                    ],
                    "correct_index": 0,
                    "explanation": "Merge Sort guarantees O(n log n) runtime in all cases (best, average, and worst) using divide-and-conquer."
                },
                {
                    "id": "q_sort_2",
                    "question": "How does the divide-and-conquer strategy operate in Merge Sort?",
                    "options": [
                        "It recursively splits the array into two halves until singletons remain, then merges sorted halves",
                        "It repeatedly swaps adjacent out-of-order elements until the entire list is sorted",
                        "It randomly shuffles elements until they happen to be in sorted order",
                        "It selects the smallest element and shifts it to index 0 repeatedly"
                    ],
                    "correct_index": 0,
                    "explanation": "Merge Sort bisects the array, recursively sorts the subarrays, and combines them in linear O(n) merge steps."
                },
                {
                    "id": "q_sort_3",
                    "question": "What is the auxiliary space complexity of standard Merge Sort on an array of size n?",
                    "options": [
                        "O(n) auxiliary space to hold temporary merged subarrays",
                        "O(1) in-place auxiliary space",
                        "O(n^2) auxiliary space",
                        "O(log n) auxiliary space without extra arrays"
                    ],
                    "correct_index": 0,
                    "explanation": "Standard Merge Sort requires O(n) auxiliary buffer space to merge the two sorted halves."
                },
                {
                    "id": "q_sort_4",
                    "question": "What does it mean for a sorting algorithm to be 'stable'?",
                    "options": [
                        "Elements with equal keys preserve their relative input order in the sorted output",
                        "The algorithm never crashes even when system memory is low",
                        "The runtime is exactly identical across all input permutations",
                        "The algorithm does not use recursion"
                    ],
                    "correct_index": 0,
                    "explanation": "Stability ensures equal-value elements remain in the exact relative sequence as they appeared initially."
                },
                {
                    "id": "q_sort_5",
                    "question": "What is the worst-case time complexity of Quicksort when an unbalanced pivot is chosen repeatedly?",
                    "options": [
                        "O(n^2) quadratic time",
                        "O(n log n) linearithmic time",
                        "O(n) linear time",
                        "O(log n) logarithmic time"
                    ],
                    "correct_index": 0,
                    "explanation": "When partitions split into sizes 0 and n-1 each time (e.g. already sorted array with naive pivot), Quicksort degrades to O(n^2)."
                },
                {
                    "id": "q_sort_6",
                    "question": "What is the theoretical lower bound for comparison-based sorting algorithms on n items?",
                    "options": [
                        "Omega(n log n)",
                        "Omega(n)",
                        "Omega(1)",
                        "Omega(n^2)"
                    ],
                    "correct_index": 0,
                    "explanation": "Decision-tree lower bound proofs establish that any comparison sort requires at least log2(n!) = Omega(n log n) comparisons."
                }
            ]
        elif "hash" in topic_lower:
            questions = [
                {
                    "id": "q_hash_1",
                    "question": "Why do hash table collisions occur when mapping keys to bucket indices?",
                    "options": [
                        "Two distinct keys can map to the same array bucket index under a finite hash table size",
                        "Hash functions always output identical indices for all string keys",
                        "Hash tables store every key in strictly sorted order",
                        "Bucket arrays automatically shrink after each lookup"
                    ],
                    "correct_index": 0,
                    "explanation": "By the pigeonhole principle, mapping a large key universe into fixed buckets creates collisions when distinct keys share an index."
                },
                {
                    "id": "q_hash_2",
                    "question": "How does separate chaining resolve hash collisions?",
                    "options": [
                        "Each bucket maintains a collection (e.g., linked list) of entries that hash to that bucket index",
                        "It probes linearly until finding the next empty bucket in the main array",
                        "It sorts the entire hash table after every insertion",
                        "It deletes the older key whenever a collision occurs"
                    ],
                    "correct_index": 0,
                    "explanation": "Separate chaining stores colliding key-value pairs in a per-bucket chain."
                },
                {
                    "id": "q_hash_3",
                    "question": "What happens in open addressing if a hash table approaches load factor 1.0 without resizing?",
                    "options": [
                        "Probe sequences become long, degrading lookup and insertion performance toward O(n)",
                        "Hash lookups become strictly O(1) worst-case without probes",
                        "Separate chains automatically replace the array",
                        "Hash functions stop computing modulo arithmetic"
                    ],
                    "correct_index": 0,
                    "explanation": "High load factors cause clustering and long probe sequences in open addressing."
                }
            ]
        elif "dynamic programming" in topic_lower or "memoization" in topic_lower:
            questions = [
                {
                    "id": "q_dp_1",
                    "question": "Which two properties characterize problems solvable via Dynamic Programming?",
                    "options": [
                        "Optimal substructure and overlapping subproblems",
                        "Divide-and-conquer independence and greedy choice uniqueness",
                        "Randomization and constant space complexity",
                        "Directed cycles and NP-completeness"
                    ],
                    "correct_index": 0,
                    "explanation": "Dynamic Programming optimizes recursive solutions that exhibit optimal substructure and overlapping subproblems."
                },
                {
                    "id": "q_dp_2",
                    "question": "What does top-down memoization store to avoid redundant recursive computation?",
                    "options": [
                        "Previously computed subproblem results indexed by subproblem state",
                        "All unsorted input permutations in a priority queue",
                        "Only the final global answer without intermediate states",
                        "Duplicate copies of the recursion stack frames"
                    ],
                    "correct_index": 0,
                    "explanation": "Memoization caches subproblem answers on first evaluation so repeated subproblems return in O(1)."
                },
                {
                    "id": "q_dp_3",
                    "question": "How does bottom-up tabulation differ from top-down memoization?",
                    "options": [
                        "Tabulation fills an iterative table from base cases upward without recursive call stack overhead",
                        "Tabulation recalculates overlapping subproblems on every step",
                        "Tabulation only solves tree traversal problems",
                        "Tabulation cannot achieve polynomial runtime"
                    ],
                    "correct_index": 0,
                    "explanation": "Bottom-up tabulation iteratively solves smaller subproblems first in dependency order."
                }
            ]
        elif "search" in topic_lower or "tree" in topic_lower or "bst" in topic_lower: # Searching / Binary Search / Trees
            questions = [
                {
                    "id": "q_search_1",
                    "question": "What is the mandatory prerequisite before applying Binary Search on a collection?",
                    "options": [
                        "The elements in the collection must be sorted in monotonic order",
                        "The collection must contain an even number of elements",
                        "All elements in the collection must be positive integers",
                        "The collection must be stored in a linked list rather than an array"
                    ],
                    "correct_index": 0,
                    "explanation": "Binary Search relies on sorted order so that comparing against the middle element can safely discard half the remaining search space."
                },
                {
                    "id": "q_search_2",
                    "question": "What is the worst-case time complexity of Binary Search on a sorted array of size n?",
                    "options": [
                        "O(log n) logarithmic time",
                        "O(n) linear time",
                        "O(n log n) linearithmic time",
                        "O(1) constant time"
                    ],
                    "correct_index": 0,
                    "explanation": "Because Binary Search halves the candidate elements at each step, it completes in at most log2(n) comparisons, which is O(log n)."
                },
                {
                    "id": "q_search_3",
                    "question": "How does Binary Search calculate the middle index safely to prevent arithmetic overflow in languages with fixed-width integers?",
                    "options": [
                        "mid = low + (high - low) // 2",
                        "mid = (low * high) // 2",
                        "mid = low + high + 1",
                        "mid = (low - high) // 2"
                    ],
                    "correct_index": 0,
                    "explanation": "Using low + (high - low) // 2 avoids potential integer overflow that can occur when adding (low + high)."
                },
                {
                    "id": "q_search_4",
                    "question": "In a Binary Search Tree (BST), where is a key k inserted if k is smaller than the root value?",
                    "options": [
                        "In the left subtree of the root node",
                        "In the right subtree of the root node",
                        "Replacing the root node directly",
                        "At a random leaf position"
                    ],
                    "correct_index": 0,
                    "explanation": "The BST invariant dictates that all keys in the left subtree must be strictly less than the parent node."
                },
                {
                    "id": "q_search_5",
                    "question": "What is the worst-case search time complexity in an unbalanced Binary Search Tree of n nodes?",
                    "options": [
                        "O(n) linear time (degraded into a linked list chain)",
                        "O(log n) logarithmic time",
                        "O(1) constant time",
                        "O(n log n) linearithmic time"
                    ],
                    "correct_index": 0,
                    "explanation": "If inserted in sequential sorted order without rebalancing, a BST degenerates into a linear chain of depth n."
                },
                {
                    "id": "q_search_6",
                    "question": "Which tree traversal order visits nodes of a Binary Search Tree in sorted ascending order?",
                    "options": [
                        "In-order traversal (Left, Root, Right)",
                        "Pre-order traversal (Root, Left, Right)",
                        "Post-order traversal (Left, Right, Root)",
                        "Level-order traversal (Breadth-first)"
                    ],
                    "correct_index": 0,
                    "explanation": "In-order traversal visits left subtree first, then root, then right subtree, producing monotonic sorted keys."
                }
            ]
        else:
            pts = [str(p).strip() for p in ((video_knowledge or {}).get("important_points") or []) if str(p).strip()]
            questions = []
            for idx, pt in enumerate(pts[:max(3, num_questions)]):
                questions.append({
                    "id": f"q_topic_{idx + 1}",
                    "question": f"Which key principle accurately reflects {topic}?",
                    "options": [
                        pt,
                        f"Skipping validation of inputs and edge cases in {topic}",
                        f"Using an unrelated heuristic that ignores {topic} constraints",
                        f"Avoiding modular structure when applying {topic}"
                    ],
                    "correct_index": 0,
                    "explanation": f"Grounded in the lesson material for {topic}: {pt}"
                })
            while len(questions) < max(3, num_questions):
                n = len(questions) + 1
                questions.append({
                    "id": f"q_topic_gen_{n}",
                    "question": f"When studying {topic} (check {n}), what is the most reliable engineering approach?",
                    "options": [
                        f"Verify core invariants, boundary conditions, and step-by-step behavior in {topic}",
                        f"Assume all inputs behave identically regardless of {topic} rules",
                        f"Bypass correctness checks in favor of unverified shortcuts",
                        f"Ignore complexity and state constraints during execution"
                    ],
                    "correct_index": 0,
                    "explanation": f"Understanding invariants and edge cases is essential for mastering {topic}."
                })

        # Ensure every question in fallback has an engaging element attached
        for q in questions:
            if not q.get("engaging_element"):
                q_text = (q.get("question") or "").lower()
                if "search" in topic_lower or "search" in q_text:
                    q["engaging_element"] = {
                        "type": "fun_fact",
                        "title": "💡 Lightning Search Fact",
                        "content": "To find one item among 4 billion sorted records, linear search takes 4 billion steps. Binary search takes at most 32 steps!"
                    }
                elif "sort" in topic_lower or "sort" in q_text:
                    q["engaging_element"] = {
                        "type": "surprising_application",
                        "title": "🚀 Real-World Sorting",
                        "content": "Python and Java use Timsort — an adaptive hybrid of Merge Sort and Insertion Sort that detects pre-ordered chunks to sort at lightning speed."
                    }
                elif "stack" in topic_lower or "queue" in topic_lower or "structure" in topic_lower:
                    q["engaging_element"] = {
                        "type": "surprising_application",
                        "title": "🚀 Everyday LIFO",
                        "content": "Every time you press Ctrl+Z (Undo) in your code editor or browser, a Stack data structure is popping your most recent edit off the top!"
                    }
                else:
                    q["engaging_element"] = {
                        "type": "fun_fact",
                        "title": "💡 Algorithmic Origin",
                        "content": "The word 'algorithm' comes from 9th-century mathematician Al-Khwarizmi, whose pioneering texts introduced algebra to the world!"
                    }

        return {
            "quiz_id": 101,
            "title": f"Adaptive Micro-Quiz: {topic}",
            "target_affect": target_affect,
            "questions": questions[:num_questions] if num_questions else questions
        }


class OpenAIProvider(AIProvider):
    def __init__(self):
        api_key = settings.OPENAI_API_KEY
        if api_key and len(api_key.strip()) >= 10:
            try:
                import openai
                self.client = openai.OpenAI(api_key=api_key.strip())
            except Exception as err:
                logger.warning(f"Failed to initialize OpenAI client: {err}")
                self.client = None
        else:
            self.client = None

    def generate_answer(
        self,
        prompt: str,
        system_instruction: str,
        detected_topic: str = "Lesson Topic"
    ) -> Dict[str, Any]:
        if not self.client:
            return GeminiProvider()._fallback_answer(prompt, detected_topic)

        try:
            res = self.client.chat.completions.create(
                model=settings.OPENAI_MODEL,
                messages=[
                    {"role": "system", "content": system_instruction},
                    {"role": "user", "content": prompt}
                ],
                response_format={"type": "json_object"},
                temperature=0.2
            )
            if res.choices and res.choices[0].message.content:
                return json.loads(res.choices[0].message.content.strip())
        except Exception as e:
            logger.warning(f"OpenAI generate_answer failed: {e}")

        return GeminiProvider()._fallback_answer(prompt, detected_topic)

    def analyze_video(
        self,
        title: str,
        description: str,
        transcript: str
    ) -> Dict[str, Any]:
        if not self.client:
            return GeminiProvider()._fallback_video_analysis(title)

        try:
            analysis_prompt = f"Extract structured educational JSON for video '{title}'. Transcript: {transcript[:4000]}"
            res = self.client.chat.completions.create(
                model=settings.OPENAI_MODEL,
                messages=[{"role": "user", "content": analysis_prompt}],
                response_format={"type": "json_object"},
                temperature=0.1
            )
            if res.choices and res.choices[0].message.content:
                return json.loads(res.choices[0].message.content.strip())
        except Exception as e:
            logger.warning(f"OpenAI analyze_video failed: {e}")

        return GeminiProvider()._fallback_video_analysis(title)

    def generate_quiz(
        self,
        topic: str,
        target_affect: str,
        num_questions: int = 3
    ) -> Dict[str, Any]:
        if not self.client:
            return GeminiProvider()._fallback_quiz(topic, target_affect, num_questions)

        try:
            prompt = f"Generate JSON quiz for '{topic}' targeting student state '{target_affect}'."
            res = self.client.chat.completions.create(
                model=settings.OPENAI_MODEL,
                messages=[{"role": "user", "content": prompt}],
                response_format={"type": "json_object"},
                temperature=0.3
            )
            if res.choices and res.choices[0].message.content:
                return json.loads(res.choices[0].message.content.strip())
        except Exception as e:
            logger.warning(f"OpenAI generate_quiz failed: {e}")

        return GeminiProvider()._fallback_quiz(topic, target_affect, num_questions)

    def generate_socratic_question(
        self,
        query: str,
        topic: str,
        affect_state: str
    ) -> str:
        return f"Regarding '{query}' in {topic}: What principle do you think connects the inputs to the expected result?"


def get_ai_provider() -> AIProvider:
    provider_name = (settings.AI_PROVIDER or "gemini").lower()
    if provider_name == "openai" and settings.OPENAI_API_KEY:
        return OpenAIProvider()
    return GeminiProvider()
