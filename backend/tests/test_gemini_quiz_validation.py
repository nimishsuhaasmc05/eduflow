from app.services.ai_provider import GeminiProvider


def test_gemini_quiz_validator_rejects_malformed_or_ungrounded():
    good = {
        "title": "BST Check",
        "questions": [
            {
                "question": "In a Binary Search Tree, where are keys smaller than root stored?",
                "options": ["Left subtree", "Right subtree", "Parent pointer", "Root leaf only"],
                "correct_index": 0,
                "explanation": "By the BST invariant, smaller keys reside in the left subtree."
            },
            {
                "question": "What order does an in-order traversal of a Binary Search Tree produce?",
                "options": ["Descending", "Sorted ascending", "Random", "Level order"],
                "correct_index": 1,
                "explanation": "In-order traversal visits left, root, right to yield ascending order."
            },
            {
                "question": "What is the average lookup time in a balanced Binary Search Tree?",
                "options": ["O(n^2)", "O(2^n)", "O(log n)", "O(n!)"],
                "correct_index": 2,
                "explanation": "Balanced BST height is O(log n)."
            },
        ],
    }
    res = GeminiProvider._validate_live_quiz(good, topic="Binary Search Tree", num_questions=3)
    assert res is not None and res["generation_source"] == "gemini_live" and len(res["questions"]) == 3

    # Out-of-bounds correct_index rejected
    bad_idx = {"questions": [{**good["questions"][0], "correct_index": 9}, good["questions"][1], good["questions"][2]]}
    assert GeminiProvider._validate_live_quiz(bad_idx, topic="Binary Search Tree", num_questions=3) is None

    # Ungrounded topic completely off-subject rejected
    off_topic = {
        "questions": [
            {"question": "What is the capital of France?", "options": ["Paris", "Rome", "Berlin", "Madrid"], "correct_index": 0, "explanation": "Geography fact."},
            {"question": "What is the chemical symbol for gold?", "options": ["Au", "Ag", "Fe", "Cu"], "correct_index": 0, "explanation": "Chemistry fact."},
            {"question": "Which planet is closest to the sun?", "options": ["Mercury", "Venus", "Mars", "Earth"], "correct_index": 0, "explanation": "Astronomy fact."},
        ]
    }
    assert GeminiProvider._validate_live_quiz(off_topic, topic="Binary Search Tree", num_questions=3) is None
