"""
Reversible Course Catalog Curation & Content Quality Enrichment Script (EduFlow 2.0).

Actions:
1. Saves a reversible pre-curation snapshot of course IDs and statuses to backend/data/pre_curation_snapshot.json.
2. Sets 0-module test/shell courses and test-fixture courses (id 28, 34, 35) to status='archived'.
3. Sets duplicate demo courses (id 31, 32) to status='draft'.
4. Preserves all users, enrollments, quiz attempts, certificates, and activity history.
5. Populates missing learning_objectives on curated courses 5 and 7.
6. Extracts/persists VideoKnowledge and timestamped LessonKnowledgeSegment rows for all 30 modules
   of the 9 curated student-facing courses (1, 2, 3, 4, 5, 6, 7, 29, 30) without fabricating YouTube captions.
7. Configures a 5-question topic-grounded Final Assessment (is_final_assessment=True) for each of the
   9 curated courses that lacks one.
"""
import json
import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[1]
BACKEND_DIR = ROOT_DIR / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.database import SessionLocal
from app.models.course import Course, LessonKnowledgeSegment, Module, VideoKnowledge
from app.models.quiz import Quiz, QuizQuestion
from app.services.video_knowledge_service import VideoKnowledgeService

CURATED_IDS = {1, 2, 3, 4, 5, 6, 7, 29, 30}
DUPLICATE_DRAFT_IDS = {31, 32}
TEST_FIXTURE_ARCHIVE_IDS = {28, 34, 35}

MISSING_OBJECTIVES = {
    5: (
        "✓ Distinguish supervised and unsupervised learning tasks using real-world problem framing.\n"
        "✓ Prepare train/test splits and evaluate regression and classification models with scikit-learn.\n"
        "✓ Diagnose overfitting and underfitting using cross-validation metrics."
    ),
    7: (
        "✓ Explain how working memory and cognitive load shape learner attention.\n"
        "✓ Apply spaced repetition and retrieval practice to improve long-term retention.\n"
        "✓ Design adaptive feedback loops that balance challenge, engagement, and flow."
    ),
}

FINAL_ASSESSMENTS = {
    1: {
        "title": "Final Assessment: Algorithms and Data Structures",
        "questions": [
            ("What does Big-O notation describe?", ["Exact wall-clock runtime in milliseconds", "Asymptotic growth rate as input size n grows", "CPU clock frequency", "Disk sector size"], 1, "Big-O characterizes how runtime or space scales as input size n approaches infinity."),
            ("Which property enables O(1) index access in a contiguous array?", ["Pointer chasing across heap nodes", "Base address + index * element size arithmetic", "Binary tree balancing", "Hash collision chaining"], 1, "Contiguous RAM layout lets the CPU compute the exact element address in constant time."),
            ("What is the worst-case time complexity of Merge Sort?", ["O(n)", "O(n log n)", "O(n^2)", "O(log n)"], 1, "Merge Sort always splits in half and merges linearly, guaranteeing O(n log n) worst-case time."),
            ("What precondition is required for Binary Search?", ["Elements must be unique", "Input array must be sorted", "Input size must be a power of 2", "Elements must be stored in a linked list"], 1, "Binary search halves the search space by comparing against the midpoint of a sorted array."),
            ("Why is prepending to a singly linked list O(1)?", ["It copies all elements once", "It updates only the head pointer without shifting elements", "It uses binary indexing", "It compresses nodes in RAM"], 1, "Prepending creates a node pointing to the previous head and updates the head reference."),
        ],
    },
    2: {
        "title": "Final Assessment: Deep Learning Architecture & Affective Feedback Loops",
        "questions": [
            ("How many 3D facial landmarks does MediaPipe Face Mesh track in the browser pipeline?", ["68", "128", "468", "1024"], 2, "MediaPipe Face Mesh tracks 468 3D facial landmarks for gaze and eye-aspect-ratio estimation."),
            ("Why does EduFlow compute webcam affective features client-side?", ["To reduce browser memory", "To protect learner privacy by avoiding raw video uploads", "Because servers cannot run Python", "To bypass authentication"], 1, "Client-side processing ensures raw webcam frames and biometric video never leave the learner's device."),
            ("What triggers an adaptive check-in in a closed-loop pedagogical controller?", ["A single noisy frame", "Sustained qualifying signals exceeding confidence and time thresholds", "Every 5 seconds regardless of state", "Manual page refresh"], 1, "Closed-loop controllers require sustained evidence and cooldowns to avoid false-positive interruptions."),
            ("Which metric evaluates whether predicted confidence probabilities match observed accuracy?", ["Calibration / ECE", "Pixel resolution", "FPS", "Batch size"], 0, "Expected Calibration Error (ECE) measures how closely predicted confidence aligns with empirical accuracy."),
            ("Why should shadow models be evaluated on subject-disjoint splits?", ["To inflate training accuracy", "To measure generalization to unseen learners without identity leakage", "To speed up training", "To avoid using labels"], 1, "Subject-disjoint splits prevent the model from memorizing individual faces across train and test sets."),
        ],
    },
    3: {
        "title": "Final Assessment: Python for Data Science: From Zero to Analysis",
        "questions": [
            ("Why are NumPy vectorized operations faster than pure Python loops?", ["They skip type checks per element using contiguous C arrays", "They run only on GPUs", "They disable floating-point math", "They store data as strings"], 0, "NumPy ndarrays store homogeneous typed values contiguously and execute loops in compiled C."),
            ("Which Pandas structure represents a 2D labeled tabular dataset?", ["Series", "DataFrame", "Tuple", "Set"], 1, "A Pandas DataFrame is a 2-dimensional labeled table with rows and columns."),
            ("Which method is commonly used in Pandas to aggregate metrics by category?", ["groupby()", "splitlines()", "enumerate()", "append()"], 0, "DataFrame.groupby() partitions rows by key(s) and computes group aggregations."),
            ("How should missing values in a numerical column be inspected first?", ["Blindly delete the whole table", "Check counts with isna().sum() and understand why data is missing", "Replace every value with 999999", "Convert numbers to booleans"], 1, "Inspecting missingness patterns prevents silent bias before choosing imputation or filtering."),
            ("What is the purpose of exploratory data analysis (EDA)?", ["Deploy a production API", "Understand distributions, outliers, and relationships before modeling", "Encrypt the database", "Compile Python bytecode"], 1, "EDA surfaces data quality issues, distributions, and feature relationships prior to modeling."),
        ],
    },
    4: {
        "title": "Final Assessment: Full-Stack Web Development with React & FastAPI",
        "questions": [
            ("Why use semantic HTML5 elements like <nav>, <main>, and <article>?", ["They automatically add Tailwind colors", "They improve accessibility and document structure for screen readers and browsers", "They replace CSS completely", "They execute SQL queries"], 1, "Semantic tags convey structural meaning to assistive technologies and search engines."),
            ("How does React manage UI updates efficiently?", ["By reloading the full HTML page on every click", "Using a declarative component tree and Virtual DOM reconciliation", "By mutating SQL tables directly", "Using inline assembly"], 1, "React diffs virtual representations of declarative component state to update only changed DOM nodes."),
            ("What does FastAPI use for automatic request validation and OpenAPI schema generation?", ["Pydantic models and Python type hints", "jQuery plugins", "XML DTDs", "CSS modules"], 0, "FastAPI leverages Pydantic and Python type annotations for validation and interactive API docs."),
            ("Why should secrets and database URLs live in environment variables rather than source code?", ["To make files shorter", "To keep credentials out of version control and vary config per environment", "Because JSON forbids strings", "To speed up CSS rendering"], 1, "Environment variables separate configuration/secrets from code across dev, test, and production."),
            ("What HTTP status code indicates an unauthenticated request to a protected API endpoint?", ["200 OK", "201 Created", "401 Unauthorized", "404 Not Found"], 2, "401 Unauthorized signals missing or invalid authentication credentials."),
        ],
    },
    5: {
        "title": "Final Assessment: Introduction to Machine Learning",
        "questions": [
            ("Why do we split data into training and test sets?", ["To double dataset size", "To evaluate how well a model generalizes to unseen data", "To avoid writing loss functions", "To remove all features"], 1, "Evaluating on held-out test data measures generalization rather than memorization."),
            ("Which task predicts a continuous numerical value?", ["Binary classification", "Regression", "K-means clustering", "Tokenization"], 1, "Regression models predict continuous quantities, while classification predicts discrete categories."),
            ("What is overfitting?", ["Model is too simple to capture patterns", "Model memorizes training noise and performs poorly on unseen data", "Data has no labels", "Training finished too quickly"], 1, "Overfitting occurs when a model fits training-set noise at the expense of test-set generalization."),
            ("Why use k-fold cross-validation?", ["To evaluate stability across multiple train/validation splits", "To skip feature scaling", "To eliminate labels", "To deploy to production"], 0, "Cross-validation averages performance across k folds to reduce single-split variance."),
            ("Which metric is most informative on a heavily imbalanced binary classification dataset?", ["Raw accuracy alone", "Precision, Recall, and F1 / Balanced Accuracy", "Training epoch count", "File size"], 1, "Raw accuracy can look high by predicting only the majority class; P/R/F1 expose minority performance."),
        ],
    },
    6: {
        "title": "Final Assessment: Computer Vision Fundamentals with OpenCV",
        "questions": [
            ("How is a color image represented in OpenCV / NumPy?", ["A 1D linked list", "A 3D numerical array of shape (height, width, channels)", "A SQL table", "A single float"], 1, "Images are stored as 2D spatial grids with color channels (BGR/RGB) per pixel."),
            ("What color channel order does OpenCV cv2.imread use by default?", ["RGB", "BGR", "HSV", "CMYK"], 1, "OpenCV loads images in BGR order by default, requiring conversion to RGB for many ML models."),
            ("What is the purpose of Gaussian blurring before Canny edge detection?", ["Increase saturation", "Reduce high-frequency pixel noise that causes false edges", "Rotate the image 90 degrees", "Compress to MP4"], 1, "Smoothing suppresses sensor noise so gradient-based edge detectors find true boundaries."),
            ("What does a contour represent in OpenCV?", ["Audio waveform", "A curve joining continuous boundary points of equal intensity/mask", "HTTP header", "Database index"], 1, "Contours trace object boundaries in binary or edge-detected images."),
            ("Why must real-time webcam loops release VideoCapture resources cleanly?", ["To prevent camera hardware locks and memory leaks", "To increase font size", "To disable HTTPS", "To clear cookies"], 0, "Releasing capture handles frees the OS camera device for other processes."),
        ],
    },
    7: {
        "title": "Final Assessment: Cognitive Psychology for Learning Design",
        "questions": [
            ("Why does high extraneous cognitive load hurt learning?", ["It overfills limited working memory capacity", "It increases monitor brightness", "It speeds up typing", "It disables long-term memory permanently"], 0, "Working memory has limited capacity; extraneous clutter crowds out germane schema construction."),
            ("Which study technique strengthens recall more effectively than passive re-reading?", ["Highlighting every sentence", "Active retrieval practice (self-testing)", "Watching at 3x speed without notes", "Skipping breaks"], 1, "Retrieval practice forces active memory reconstruction, producing stronger retention."),
            ("What is spaced repetition?", ["Cramming all material in one night", "Reviewing concepts at expanding time intervals before forgetting", "Reading only summaries", "Ignoring difficult topics"], 1, "Spaced intervals leverage the spacing effect to consolidate long-term memory."),
            ("When does a learner experience cognitive 'flow'?", ["When task difficulty matches current skill with clear feedback", "When content is completely trivial", "When content is impossibly hard with zero guidance", "During system crashes"], 0, "Flow occurs in the optimal challenge-skill zone supported by timely feedback."),
            ("Why should adaptive interventions use cooldowns and non-blocking prompts?", ["To avoid disrupting learner focus unnecessarily", "To hide all quizzes", "To disable analytics", "To increase page load time"], 0, "Non-blocking, cooldown-gated check-ins support struggling learners without breaking flow."),
        ],
    },
    29: {
        "title": "Final Assessment: Introduction to Python",
        "questions": [
            ("Which keyword defines a function in Python?", ["func", "def", "function", "lambda_def"], 1, "Python functions are declared using the `def` keyword."),
            ("Which built-in collection stores key-value pairs?", ["list", "tuple", "dict", "set"], 2, "Python dictionaries (`dict`) map unique hashable keys to values."),
            ("What distinguishes a tuple from a list in Python?", ["Tuples are immutable after creation", "Tuples cannot hold numbers", "Lists cannot be indexed", "Tuples require SQL"], 0, "Tuples are immutable sequences, whereas lists can be modified in place."),
            ("Why use `with open(...) as f:` when reading files?", ["It automatically closes the file handle even if an exception occurs", "It converts text to images", "It skips encoding", "It makes the file executable"], 0, "The context manager guarantees deterministic file closure."),
            ("What does `self` represent inside a Python class method?", ["The global module", "The current object instance", "A static integer", "The parent directory"], 1, "`self` refers to the instance on which the method is called."),
        ],
    },
    30: {
        "title": "Final Assessment: Web Development Basics",
        "questions": [
            ("What is the role of CSS Flexbox and Grid?", ["Managing database migrations", "Building responsive 1D and 2D page layouts", "Hashing passwords", "Compiling Python"], 1, "Flexbox handles 1D axis alignment while Grid handles 2D row/column layouts."),
            ("What is the DOM in browser JavaScript?", ["Database Object Model", "Document Object Model — the live tree representation of HTML", "Disk Output Mode", "Domain Ownership Map"], 1, "The DOM represents the page's HTML structure so JavaScript can read and update elements."),
            ("How do React components receive read-only data from a parent?", ["Via props", "Via SQL joins", "Via localStorage only", "Via CSS variables"], 0, "Props pass data downward from parent components to child components."),
            ("Why use `async`/`await` with `fetch` or `axios`?", ["To handle asynchronous HTTP responses cleanly without blocking the UI thread", "To disable CORS", "To compile TypeScript at runtime", "To avoid JSON parsing"], 0, "Async/await lets network requests resolve asynchronously while keeping the UI responsive."),
            ("What does responsive web design ensure?", ["Pages adapt cleanly across mobile, tablet, and desktop viewports", "Only desktop monitors are supported", "Images are never loaded", "JavaScript is disabled"], 0, "Responsive design uses fluid grids, flexible media, and breakpoints for all screen sizes."),
        ],
    },
}


def main():
    db = SessionLocal()
    try:
        all_courses = db.query(Course).order_by(Course.id).all()
        snapshot = {
            "total_courses": len(all_courses),
            "courses": [{"id": c.id, "title": c.title, "status": c.status} for c in all_courses],
        }
        snapshot_path = BACKEND_DIR / "data" / "pre_curation_snapshot.json"
        snapshot_path.parent.mkdir(parents=True, exist_ok=True)
        if not snapshot_path.exists():
            snapshot_path.write_text(json.dumps(snapshot, indent=2), encoding="utf-8")

        archived_count = 0
        draft_count = 0
        published_count = 0

        for c in all_courses:
            mod_count = db.query(Module).filter(Module.course_id == c.id).count()
            if c.id in CURATED_IDS and mod_count > 0:
                c.status = "published"
                if c.id in MISSING_OBJECTIVES and not (c.learning_objectives or "").strip():
                    c.learning_objectives = MISSING_OBJECTIVES[c.id]
                published_count += 1
            elif c.id in DUPLICATE_DRAFT_IDS:
                c.status = "draft"
                draft_count += 1
            elif c.id in TEST_FIXTURE_ARCHIVE_IDS or mod_count == 0:
                c.status = "archived"
                archived_count += 1

        db.commit()

        # Extract/persist VideoKnowledge and timestamped LessonKnowledgeSegment for curated courses
        segments_created = 0
        vk_ready = 0
        for cid in sorted(CURATED_IDS):
            mods = db.query(Module).filter(Module.course_id == cid).order_by(Module.order).all()
            for m in mods:
                existing_segs = db.query(LessonKnowledgeSegment).filter(LessonKnowledgeSegment.module_id == m.id).count()
                if existing_segs == 0:
                    vk = VideoKnowledgeService.extract_and_persist_for_module(
                        db=db,
                        course_id=cid,
                        module_id=m.id,
                        video_url=m.video_url or "",
                        title=m.title or "",
                        description=m.description or "",
                        transcript=m.transcript or "",
                        duration_minutes=m.duration_minutes or 20,
                    )
                    if vk:
                        vk_ready += 1
                    segments_created += db.query(LessonKnowledgeSegment).filter(LessonKnowledgeSegment.module_id == m.id).count()

        # Configure Final Assessments for curated courses lacking one
        exams_created = 0
        for cid, spec in FINAL_ASSESSMENTS.items():
            existing_quiz = db.query(Quiz).filter(Quiz.course_id == cid, Quiz.is_final_assessment == True).first()
            if not existing_quiz:
                quiz = Quiz(
                    course_id=cid,
                    title=spec["title"],
                    is_final_assessment=True,
                    passing_score_percentage=70.0,
                    max_retakes=3,
                    proctoring_required=False,
                )
                db.add(quiz)
                db.commit()
                db.refresh(quiz)
                for q_text, opts, corr_idx, expl in spec["questions"]:
                    db.add(QuizQuestion(
                        quiz_id=quiz.id,
                        question_text=q_text,
                        options=opts,
                        correct_option_index=corr_idx,
                        explanation=expl,
                        difficulty_level="Medium",
                    ))
                db.commit()
                exams_created += 1

        print(json.dumps({
            "published_curated": published_count,
            "draft_duplicates": draft_count,
            "archived_test_or_empty": archived_count,
            "vk_processed": vk_ready,
            "segments_created": segments_created,
            "final_assessments_created": exams_created,
        }, indent=2))
    finally:
        db.close()


if __name__ == "__main__":
    main()
