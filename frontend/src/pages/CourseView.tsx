import React, { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { LearningPlayer } from '../components/student/LearningPlayer';
import { courseApi } from '../services/api';
import { Course, Module } from '../types';
import { getEducationImageUrl } from '../utils/images';
import { 
  BookOpen, Layers, FileText, Sparkles, Play, Star, Clock, 
  CheckCircle, ChevronRight, Award, RotateCcw
} from 'lucide-react';
import { FinalAssessmentPanel } from '../components/student/FinalAssessmentPanel';
import { CourseThumbnail } from '../components/common/CourseThumbnail';
import { StatePanel } from '../components/common/StatePanel';
import { BlurText, MagnetButton, SpotlightCard } from '../components/common/ReactBitsPrimitives';

import { useAuth } from '../context/AuthContext';

export const CourseView: React.FC = () => {
  const { user } = useAuth();
  const prefersReduced = useReducedMotion();
  const { id } = useParams<{ id: string }>();
  const courseId = Number(id) || 1;
  const [course, setCourse] = useState<Course | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // CRITICAL REQUIREMENT: Course Overview MUST be the FIRST active section/tab by default!
  const [activeTab, setActiveTab] = useState<'overview' | 'video' | 'flashcards' | 'notes' | 'assessment'>('overview');
  const [selectedModuleIndex, setSelectedModuleIndex] = useState<number>(0);
  const [flippedCard, setFlippedCard] = useState<{ [key: number]: boolean }>({});

  useEffect(() => {
    let isMounted = true;
    setLoading(true);
    setError(null);

    const loadCourse = async () => {
      try {
        const fetchedCourse = await courseApi.getCourseById(courseId);
        if (isMounted) {
          setCourse(fetchedCourse);
          document.title = fetchedCourse?.title ? `EduFlow | ${fetchedCourse.title}` : 'EduFlow | Course';
        }
      } catch (err: any) {
        if (isMounted) {
          setError(err.response?.data?.detail || 'Failed to load course details.');
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    loadCourse();

    return () => {
      isMounted = false;
    };
  }, [courseId]);

  const handleEnrollClick = async () => {
    try {
      setLoading(true);
      await courseApi.enroll(courseId);
      const updated = await courseApi.getCourseById(courseId);
      setCourse(updated);
    } catch (err: any) {
      alert(err.response?.data?.detail || "Failed to enroll in course.");
    } finally {
      setLoading(false);
    }
  };

  const modules = course?.modules || [];
  const currentModule = modules[selectedModuleIndex] || modules[0];

  // MODULE-AWARE FLASHCARDS
  const getModuleFlashcards = (moduleTitle: string = '', moduleDesc: string = '') => {
    const titleLower = (moduleTitle || '').toLowerCase();
    
    if (titleLower.includes('sort') || titleLower.includes('merge') || titleLower.includes('quick') || titleLower.includes('selection')) {
      return [
        { front: 'What is Merge Sort and what is its time complexity?', back: 'A divide-and-conquer algorithm that recursively bisects the array into halves, sorts them, and merges them in O(n log n) time in all cases.' },
        { front: 'How does Selection Sort work?', back: 'It repeatedly scans the unsorted subarray to find the minimum element and swaps it to the front, running in O(n²) time.' },
        { front: 'What is Quick Sort\'s average and worst-case complexity?', back: 'Quick Sort averages O(n log n) using pivot partitioning, but can degrade to O(n²) if poor pivot selection causes unbalanced partitions.' },
        { front: 'When is a sorting algorithm considered stable?', back: 'When it preserves the relative order of duplicate elements with equal keys in the sorted output.' },
        { front: 'When is sorting useful in computational problem solving?', back: 'Sorting enables efficient O(log n) binary searching, deduplication, order statistics, and interval scheduling.' }
      ];
    } else if (titleLower.includes('search') || titleLower.includes('binary')) {
      return [
        { front: 'What is the essential precondition for Binary Search?', back: 'The input collection or array must be sorted in monotonic order prior to searching.' },
        { front: 'What is the time complexity of Binary Search?', back: 'O(log n) logarithmic time, because each step eliminates half of the remaining search space.' },
        { front: 'What is Linear Search and when should it be used?', back: 'Sequentially scanning elements from start to finish in O(n) time; suitable for unsorted or unordered collections.' },
        { front: 'Why compute middle as low + (high - low) / 2?', back: 'To prevent integer arithmetic overflow that can occur when adding (low + high) in fixed-width numerical types.' },
        { front: 'How many comparisons does Binary Search need for 1,000,000 elements?', back: 'At most 20 comparisons, since 2^20 is approximately 1,048,576.' }
      ];
    } else if (titleLower.includes('array') || titleLower.includes('linked list') || titleLower.includes('list')) {
      return [
        { front: 'What is a linked list?', back: 'A linear data structure in which elements (nodes) are stored non-contiguously and connected through memory links/pointers.' },
        { front: 'What is the difference between singly and doubly linked lists?', back: 'Singly linked lists have next pointers only; doubly linked lists maintain both next and prev pointers enabling bidirectional traversal.' },
        { front: 'What is the time complexity of prepending to a linked list vs an array?', back: 'Prepending to a linked list is O(1) (pointer update); prepending to an array is O(n) because all existing elements must be shifted in memory.' },
        { front: 'What is amortized O(1) time in dynamic arrays?', back: 'Although doubling capacity takes O(n) during a resize, the average cost per append across n operations remains O(1).' }
      ];
    } else if (titleLower.includes('data structure') || titleLower.includes('structure') || titleLower.includes('ram')) {
      return [
        { front: 'What is the purpose of a data structure?', back: 'To organize and store data in computer memory so it can be accessed, searched, and manipulated effectively.' },
        { front: 'How does Random Access Memory (RAM) work for contiguous arrays?', back: 'RAM provides addressable cells allowing any memory address to be accessed in O(1) constant time using arithmetic offset calculations.' },
        { front: 'What is the primary tradeoff between contiguous arrays and pointer nodes?', back: 'Arrays provide instant O(1) index access with contiguous memory; linked nodes allow dynamic growth without reallocations but require O(n) traversal.' }
      ];
    } else if (titleLower.includes('final') || titleLower.includes('review') || titleLower.includes('assessment')) {
      return [
        { front: 'Compare Linear Search vs Binary Search on 1,000,000 elements.', back: 'Linear Search may require up to 1,000,000 comparisons (O(n)), whereas Binary Search requires at most ~20 comparisons (O(log n)).' },
        { front: 'What is the theoretical lower bound for comparison-based sorting?', back: 'Ω(n log n) is the mathematical minimum comparison bound for any general sorting algorithm (e.g. Merge Sort).' },
        { front: 'Which data structure allows O(1) insertions at the head without memory reallocations?', back: 'A Linked List, which inserts nodes in O(1) time by updating head pointer references.' }
      ];
    } else {
      const topic = moduleTitle || course?.title || 'This Lesson';
      const summary = moduleDesc || course?.description || 'Review the lesson video and ask the AI Tutor for concept clarification.';
      return [
        { front: `What is the core focus of "${topic}"?`, back: summary },
        { front: `How should you apply the concepts in "${topic}"?`, back: 'Connect the key definitions from the video lesson to the practice questions and check-in prompts.' },
        { front: `Need deeper examples for "${topic}"?`, back: 'Open the AI Tutor tab during playback to ask timestamp-grounded questions about this module.' }
      ];
    }
  };

  // MODULE-AWARE SMART NOTES
  const getModuleSmartNotes = (moduleTitle: string = '', moduleDesc: string = '') => {
    const titleLower = (moduleTitle || '').toLowerCase();

    if (titleLower.includes('sort') || titleLower.includes('merge') || titleLower.includes('quick') || titleLower.includes('selection')) {
      return {
        unit: 'MODULE 4: SORTING ALGORITHMS',
        takeaways: [
          'Sorting arranges unordered elements into monotonic non-decreasing or non-increasing sequences.',
          'Merge Sort applies divide-and-conquer: recursively bisects arrays, sorts halves, and merges them in guaranteed O(n log n) time with O(n) auxiliary space.',
          'Quick Sort partitions elements around a selected pivot with O(n log n) average runtime and superior in-place cache locality.',
          'Selection Sort repeatedly finds the minimum element from the unsorted partition and places it at the front in O(n²) time.',
          'Stability in sorting preserves the original relative order of elements that have identical keys.'
        ]
      };
    } else if (titleLower.includes('search') || titleLower.includes('binary')) {
      return {
        unit: 'MODULE 5: SEARCHING ALGORITHMS',
        takeaways: [
          'Searching is the computational process of locating target elements within a collection or verifying their absence.',
          'Linear search scans elements sequentially from index 0 to n-1 in O(n) time and requires no preconditions or sorting.',
          'Binary search operates strictly on sorted arrays, halving the remaining search space at each step in O(log n) time.',
          'Calculating middle index as `low + (high - low) // 2` prevents integer arithmetic overflow in fixed-width systems.',
          'For a collection of 1,000,000 elements, binary search requires at most 20 comparisons to locate any key.'
        ]
      };
    } else if (titleLower.includes('array') || titleLower.includes('linked list') || titleLower.includes('list')) {
      return {
        unit: 'MODULE 3: ARRAYS AND LINKED LISTS',
        takeaways: [
          'Static arrays allocate fixed contiguous memory blocks in RAM, enabling instantaneous O(1) random access by index.',
          'Dynamic arrays double their capacity when full, achieving O(1) amortized append time despite occasional O(n) resize operations.',
          'Linked lists store elements as independent node objects connected by pointers/references across non-contiguous heap memory.',
          'Singly linked lists support O(1) head prepends but require O(n) traversal for index lookups; doubly linked lists enable bidirectional traversal.'
        ]
      };
    } else if (titleLower.includes('data structure') || titleLower.includes('structure') || titleLower.includes('ram')) {
      return {
        unit: 'MODULE 2: INTRODUCTION TO DATA STRUCTURES',
        takeaways: [
          'Data structures organize and structure information in computer memory for efficient retrieval, storage, and mutation.',
          'Random Access Memory (RAM) provides addressable byte cells accessible in O(1) constant time using base + offset arithmetic.',
          'Contiguous memory structures (arrays) optimize CPU cache locality and direct mathematical indexing.',
          'Pointer-based node structures allocate memory dynamically on the heap, eliminating the need for large contiguous memory blocks.'
        ]
      };
    } else if (titleLower.includes('final') || titleLower.includes('review') || titleLower.includes('assessment')) {
      return {
        unit: 'MODULE 6: FINAL REVIEW AND ASSESSMENT',
        takeaways: [
          'Algorithmic problem solving requires evaluating problem constraints, time complexity, and memory space trade-offs.',
          'Comparison-based sorting has a mathematical lower bound of Ω(n log n).',
          'Binary search and divide-and-conquer paradigms provide exponential reductions in search space from O(n) to O(log n).',
          'Mastery of arrays, linked lists, sorting, and searching forms the foundation for advanced graph and tree algorithms.'
        ]
      };
    } else {
      const topic = (moduleTitle || course?.title || 'Lesson Overview').toUpperCase();
      const transcriptSnippet = (currentModule?.transcript || '').trim();
      const takeaways = [
        moduleDesc || course?.description || `Review "${moduleTitle || course?.title || 'this lesson'}" in the video player.`,
        ...(transcriptSnippet && transcriptSnippet !== 'Automated generated transcript for module lesson.'
          ? [transcriptSnippet.slice(0, 220) + (transcriptSnippet.length > 220 ? '...' : '')]
          : []),
        'Use the Timestamp Explainer or AI Tutor while watching to clarify specific sections.'
      ];
      return {
        unit: topic,
        takeaways,
      };
    }
  };

  if (loading) {
    return (
      <StatePanel
        variant="loading"
        title="Loading course environment"
        message="Preparing modules, adaptive flashcards, and AI study notes..."
        className="min-h-[360px] flex flex-col items-center justify-center"
      />
    );
  }

  if (error || !course) {
    return (
      <StatePanel
        variant="error"
        title="Course Not Found"
        message={error || 'Unable to retrieve course details.'}
        className="max-w-md mx-auto"
      />
    );
  }

  const imageUrl = getEducationImageUrl(course.thumbnail_url, course.category);
  const objectives = (course.learning_objectives || 
    "✓ Explain what algorithms are and how they are used to solve problems.\n✓ Understand fundamental data-structure concepts.\n✓ Work with arrays and linked lists.\n✓ Explain and compare common sorting algorithms covered in the course.\n✓ Understand linear and binary searching.\n✓ Evaluate algorithm approaches at an introductory level.\n✓ Apply the concepts through quizzes and practice questions."
  ).split('\n').filter(line => line.trim().length > 0);

  const activeFlashcards = getModuleFlashcards(currentModule?.title, currentModule?.description);
  const activeSmartNotes = getModuleSmartNotes(currentModule?.title, currentModule?.description);

  const instructorName = course.instructor_name || 'EduFlow Instructor';
  const tabTransition = prefersReduced
    ? { duration: 0 }
    : { duration: 0.22, ease: [0.22, 1, 0.36, 1] as const };

  return (
    <div className="space-y-6 font-sans">
      
      {/* Course Navigation Header Bar */}
      <div
        role="group"
        aria-label="Course sections"
        className="rounded-2xl bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] p-2 flex items-center justify-between overflow-x-auto shadow-[0_6px_22px_-12px_rgba(37,59,53,0.12)] dark:shadow-none"
      >
        <div className="flex items-center space-x-1.5 min-w-max">
          
          {/* TAB 1: COURSE OVERVIEW (DEFAULT ORDER FIRST) */}
          <button
            type="button"
            aria-pressed={activeTab === 'overview'}
            onClick={() => setActiveTab('overview')}
            className={`px-4 py-2.5 text-xs font-mono font-bold rounded-xl transition-all flex items-center space-x-2 interactive-btn whitespace-nowrap ${
              activeTab === 'overview'
                ? 'bg-[#253B35] dark:bg-[#E76F45] text-[#FAF6EE] shadow-sm'
                : 'text-[#5C6660] dark:text-[#F4EBDD]/85 hover:text-[#1D2421] dark:hover:text-white hover:bg-[#EFE3D0] dark:hover:bg-[#242825] border border-transparent'
            }`}
          >
            <BookOpen className="w-4 h-4" aria-hidden="true" />
            <span>COURSE OVERVIEW</span>
          </button>

          {/* TAB 2: INTERACTIVE VIDEO PLAYER */}
          <button
            type="button"
            aria-pressed={activeTab === 'video'}
            onClick={() => setActiveTab('video')}
            className={`px-4 py-2.5 text-xs font-mono font-bold rounded-xl transition-all flex items-center space-x-2 interactive-btn whitespace-nowrap ${
              activeTab === 'video'
                ? 'bg-[#253B35] dark:bg-[#E76F45] text-[#FAF6EE] shadow-sm'
                : 'text-[#5C6660] dark:text-[#F4EBDD]/85 hover:text-[#1D2421] dark:hover:text-white hover:bg-[#EFE3D0] dark:hover:bg-[#242825] border border-transparent'
            }`}
          >
            <Play className="w-4 h-4" aria-hidden="true" />
            <span>INTERACTIVE VIDEO PLAYER</span>
          </button>

          {/* TAB 3: ADAPTIVE FLASHCARDS */}
          <button
            type="button"
            aria-pressed={activeTab === 'flashcards'}
            onClick={() => setActiveTab('flashcards')}
            className={`px-4 py-2.5 text-xs font-mono font-bold rounded-xl transition-all flex items-center space-x-2 interactive-btn whitespace-nowrap ${
              activeTab === 'flashcards'
                ? 'bg-[#253B35] dark:bg-[#E76F45] text-[#FAF6EE] shadow-sm'
                : 'text-[#5C6660] dark:text-[#F4EBDD]/85 hover:text-[#1D2421] dark:hover:text-white hover:bg-[#EFE3D0] dark:hover:bg-[#242825] border border-transparent'
            }`}
          >
            <Layers className="w-4 h-4" aria-hidden="true" />
            <span>ADAPTIVE FLASHCARDS</span>
          </button>

          {/* TAB 4: AI NOTES & SUMMARIES */}
          <button
            type="button"
            aria-pressed={activeTab === 'notes'}
            onClick={() => setActiveTab('notes')}
            className={`px-4 py-2.5 text-xs font-mono font-bold rounded-xl transition-all flex items-center space-x-2 interactive-btn whitespace-nowrap ${
              activeTab === 'notes'
                ? 'bg-[#253B35] dark:bg-[#E76F45] text-[#FAF6EE] shadow-sm'
                : 'text-[#5C6660] dark:text-[#F4EBDD]/85 hover:text-[#1D2421] dark:hover:text-white hover:bg-[#EFE3D0] dark:hover:bg-[#242825] border border-transparent'
            }`}
          >
            <FileText className="w-4 h-4" aria-hidden="true" />
            <span>AI NOTES & SUMMARIES</span>
          </button>

          {/* TAB 5: FINAL ASSESSMENT & CERTIFICATE */}
          <button
            type="button"
            aria-pressed={activeTab === 'assessment'}
            onClick={() => setActiveTab('assessment')}
            className={`px-4 py-2.5 text-xs font-mono font-bold rounded-xl transition-all flex items-center space-x-2 interactive-btn whitespace-nowrap ${
              activeTab === 'assessment'
                ? 'bg-[#253B35] dark:bg-[#E76F45] text-[#FAF6EE] shadow-sm'
                : 'text-[#5C6660] dark:text-[#F4EBDD]/85 hover:text-[#1D2421] dark:hover:text-white hover:bg-[#EFE3D0] dark:hover:bg-[#242825] border border-transparent'
            }`}
          >
            <Award className="w-4 h-4" aria-hidden="true" />
            <span>FINAL ASSESSMENT & CERTIFICATE</span>
          </button>

        </div>
      </div>

      <AnimatePresence mode="wait">
        {/* SECTION 1: COURSE OVERVIEW (DEFAULT FIRST VISIBLE VIEW) */}
        {activeTab === 'overview' && (
          <motion.div
            key="tab-overview"
            initial={prefersReduced ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReduced ? undefined : { opacity: 0, y: -6 }}
            transition={tabTransition}
            className="space-y-6"
          >
            {/* Main Visual & Overview Header */}
            <div className="bg-[#FAF6EE] dark:bg-[#1C1F1D] text-[#1D2421] dark:text-[#F4EBDD] rounded-3xl border border-[#D5C5AE] dark:border-[#2C312E] overflow-hidden grid grid-cols-1 lg:grid-cols-12 gap-0 shadow-[0_10px_32px_-14px_rgba(37,59,53,0.14)] dark:shadow-none">
              
              {/* Left Content Area */}
              <div className="lg:col-span-7 p-6 md:p-8 flex flex-col justify-between space-y-6">
                <div className="space-y-4">
                  <div className="flex items-center space-x-2 flex-wrap gap-y-2">
                    <span className="px-3 py-1 rounded-full border border-[#E2D5C1] dark:border-[#2C312E] text-[10px] font-mono font-bold text-[#E76F45] dark:text-[#E6A65D] bg-[#EFE3D0] dark:bg-[#242825]">
                      {course.category}
                    </span>
                    <span className="px-3 py-1 rounded-full border border-[#E2D5C1] dark:border-[#2C312E] text-[10px] font-mono font-bold text-[#1D2421] dark:text-[#F4EBDD] bg-[#EFE3D0] dark:bg-[#242825]">
                      {course.difficulty}
                    </span>
                    {course.is_premium && (
                      <span className="px-3 py-1 rounded-full bg-[#D9A441]/15 dark:bg-[#D9A441]/20 text-[#9A6B16] dark:text-[#E6A65D] border border-[#D9A441]/40 text-[10px] font-mono font-bold">
                        👑 PREMIUM COURSE
                      </span>
                    )}
                  </div>

                  {/* Course Title */}
                  <BlurText
                    as="h1"
                    text={course.title}
                    className="font-display text-2xl sm:text-3xl font-extrabold text-[#1D2421] dark:text-[#F4EBDD] leading-tight tracking-tight"
                  />

                  {/* Un-enrolled Premium Locked Banner / Admin Banner */}
                  {user?.role === 'admin' ? (
                    <div className="p-4 rounded-2xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] space-y-2 font-mono text-xs text-[#E76F45] dark:text-[#E6A65D]">
                      <div className="font-bold flex items-center space-x-2">
                        <span>🛠️ ADMIN MANAGEMENT MODE</span>
                      </div>
                      <p className="text-[11px] font-sans text-[#5C6660] dark:text-[#A39B8E]">You are inspecting this course as a System Administrator. Admins manage courses and live classrooms via the Admin Dashboard and do not enroll as student participants.</p>
                    </div>
                  ) : course.is_premium && !course.is_enrolled && (
                    <div className="p-4 rounded-2xl bg-[#D9A441]/10 border border-[#D9A441]/35 space-y-2 font-mono text-xs text-[#9A6B16] dark:text-[#E6A65D]">
                      <div className="font-bold flex items-center space-x-2">
                        <span>🔒 PREMIUM CONTENT LOCKED</span>
                      </div>
                      <p className="text-[11px] font-sans">Enroll or purchase access to unlock lesson videos, interactive flashcards, AI transcripts, and live classroom sessions.</p>
                      <button
                        type="button"
                        onClick={handleEnrollClick}
                        className="px-4 py-2 rounded-xl bg-[#D9A441] hover:bg-[#E6A65D] text-[#1D2421] font-bold font-sans text-xs transition-all shadow-sm mt-1 interactive-btn hover-lift"
                      >
                        Enroll to Access Course →
                      </button>
                    </div>
                  )}
                  
                  {/* Course Description */}
                  <p className="text-xs sm:text-sm text-[#5C6660] dark:text-[#F4EBDD]/85 leading-relaxed font-sans">
                    {course.description}
                  </p>
                </div>

                {/* Course Telemetry & Metrics Data */}
                <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 pt-4 border-t border-[#E2D5C1] dark:border-[#2C312E]">
                  <div className="space-y-0.5 min-w-0">
                    <span className="text-[10px] font-mono uppercase text-[#E76F45] dark:text-[#E6A65D] font-bold">PROVIDER</span>
                    <div className="text-xs font-bold text-[#1D2421] dark:text-[#F4EBDD] font-sans truncate">{instructorName}</div>
                  </div>

                  <div className="space-y-0.5">
                    <span className="text-[10px] font-mono uppercase text-[#E76F45] dark:text-[#E6A65D] font-bold">RATING</span>
                    <div className="text-xs font-mono font-bold text-[#B45309] dark:text-[#E6A65D] flex items-center space-x-1">
                      <Star className="w-3.5 h-3.5 fill-[#D9A441] text-[#D9A441]" aria-hidden="true" />
                      <span>{course.rating ? `${course.rating} / 5.0` : 'Unrated'}</span>
                    </div>
                  </div>

                  <div className="space-y-0.5">
                    <span className="text-[10px] font-mono uppercase text-[#E76F45] dark:text-[#E6A65D] font-bold">MODULES</span>
                    <div className="text-xs font-mono font-bold text-[#E76F45] dark:text-[#E6A65D]">
                      {course.module_count ?? course.modules?.length ?? 0} UNITS
                    </div>
                  </div>

                  <div className="space-y-0.5">
                    <span className="text-[10px] font-mono uppercase text-[#E76F45] dark:text-[#E6A65D] font-bold">DURATION</span>
                    <div className="text-xs font-mono font-bold text-[#1D2421] dark:text-[#F4EBDD]">
                      {course.duration_hours ? `${course.duration_hours} HOURS` : 'SELF-PACED'}
                    </div>
                  </div>
                </div>

                {/* Start / Continue Button */}
                <div className="pt-2">
                  <MagnetButton strength={0.14}>
                    <button
                      type="button"
                      onClick={() => setActiveTab('video')}
                      className="px-6 py-3 rounded-full bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-[#FAF6EE] font-extrabold font-mono text-xs transition-all flex items-center space-x-2 shadow-sm interactive-btn hover-lift"
                    >
                      <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                      <span>START COURSE EXPERIENCE →</span>
                    </button>
                  </MagnetButton>
                </div>
              </div>

              {/* Right Hero Image Card */}
              <CourseThumbnail
                src={imageUrl}
                alt={course.title}
                category={course.category}
                className="lg:col-span-5 min-h-[240px] lg:min-h-full border-t lg:border-t-0 lg:border-l border-[#E2D5C1] dark:border-[#2C312E]"
                imgClassName="w-full h-full object-cover opacity-90"
              >
                <div className="absolute inset-0 bg-gradient-to-t from-[#121413]/90 via-transparent to-transparent flex items-end p-6">
                  <div className="text-white space-y-1">
                    <div className="text-[11px] font-mono text-[#E6A65D] font-bold">ADAPTIVE FOCUS STAGE</div>
                    <div className="text-xs font-semibold text-white/90">EduFlow Official Course Curriculum</div>
                  </div>
                </div>
              </CourseThumbnail>
            </div>

            {/* Learning Objectives */}
            <SpotlightCard
              spotlightColor="rgba(231, 111, 69, 0.08)"
              className="bg-[#FAF6EE] dark:bg-[#1C1F1D] rounded-3xl p-6 md:p-8 border border-[#E2D5C1] dark:border-[#2C312E] space-y-4 shadow-sm"
            >
              <h3 className="text-xs font-mono font-bold text-[#1D2421] dark:text-[#F4EBDD] uppercase flex items-center space-x-2">
                <CheckCircle className="w-4 h-4 text-[#E76F45] dark:text-[#E6A65D]" aria-hidden="true" />
                <span>WHAT YOU WILL LEARN</span>
              </h3>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {objectives.map((obj, idx) => (
                  <div key={idx} className="flex items-start space-x-2.5 text-xs text-[#5C6660] dark:text-[#F4EBDD]/85 leading-relaxed">
                    <span className="text-[#E76F45] dark:text-[#E6A65D] font-bold shrink-0">✓</span>
                    <span>{obj.replace(/^✓\s*/, '')}</span>
                  </div>
                ))}
              </div>
            </SpotlightCard>

            {/* Module Syllabus Outline */}
            <div className="bg-[#FAF6EE] dark:bg-[#1C1F1D] rounded-3xl p-6 md:p-8 border border-[#E2D5C1] dark:border-[#2C312E] space-y-4 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-mono font-bold text-[#1D2421] dark:text-[#F4EBDD] uppercase">
                  COURSE MODULES & SYLLABUS ({course.modules?.length || 0} UNITS)
                </h3>
                <span className="text-[10px] font-mono text-[#5C6660] dark:text-[#A39B8E]">CLICK MODULE TO LAUNCH LESSON</span>
              </div>

              <div className="space-y-2.5">
                {course.modules?.map((mod: Module, index: number) => (
                  <div
                    key={mod.id || index}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      setSelectedModuleIndex(index);
                      setActiveTab('video');
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedModuleIndex(index);
                        setActiveTab('video');
                      }
                    }}
                    className="p-4 rounded-2xl bg-[#EFE3D0]/85 dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] hover:border-[#E76F45] dark:hover:border-[#E6A65D] transition-all flex items-center justify-between gap-4 cursor-pointer group hover-lift focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E76F45]/50"
                  >
                    <div className="flex items-center space-x-3.5 min-w-0">
                      <span className="w-8 h-8 rounded-xl bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#D5C5AE] dark:border-[#2C312E] text-[#1D2421] dark:text-[#F4EBDD] font-mono text-xs font-bold flex items-center justify-center shrink-0">
                        {mod.order || index + 1}
                      </span>
                      <div className="min-w-0">
                        <h4 className="text-xs sm:text-sm font-bold text-[#1D2421] dark:text-[#F4EBDD] group-hover:text-[#E76F45] dark:group-hover:text-[#E6A65D] transition-colors font-sans truncate">
                          {mod.title}
                        </h4>
                        <p className="text-[11px] text-[#5C6660] dark:text-[#A39B8E] font-sans line-clamp-1">{mod.description}</p>
                      </div>
                    </div>

                    <div className="flex items-center space-x-3 shrink-0">
                      <span className="text-xs text-[#5C6660] dark:text-[#A39B8E] font-mono hidden sm:inline">{mod.duration_minutes || 25} MIN</span>
                      <span className="p-2 rounded-xl bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] text-[#5C6660] dark:text-[#F4EBDD]/85 group-hover:text-[#E76F45] dark:group-hover:text-[#E6A65D] transition-colors">
                        <ChevronRight className="w-4 h-4" aria-hidden="true" />
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </motion.div>
        )}

        {/* SECTION 2: INTERACTIVE VIDEO PLAYER */}
        {activeTab === 'video' && (
          <motion.div
            key="tab-video"
            initial={prefersReduced ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReduced ? undefined : { opacity: 0, y: -6 }}
            transition={tabTransition}
          >
            <LearningPlayer course={course} />
          </motion.div>
        )}

        {/* SECTION 3: ADAPTIVE FLASHCARDS */}
        {activeTab === 'flashcards' && (
          <motion.div
            key="tab-flashcards"
            initial={prefersReduced ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReduced ? undefined : { opacity: 0, y: -6 }}
            transition={tabTransition}
            className="space-y-5 max-w-3xl mx-auto"
          >
            {/* Module Selector Pill Bar */}
            {modules.length > 0 && (
              <div className="space-y-2">
                <span className="text-[10px] font-mono font-bold uppercase text-[#5C6660] dark:text-[#A39B8E]">SELECT MODULE FOR ADAPTIVE FLASHCARDS:</span>
                <div className="flex flex-wrap gap-2">
                  {modules.map((m, idx) => (
                    <button
                      type="button"
                      key={m.id || idx}
                      onClick={() => {
                        setSelectedModuleIndex(idx);
                        setFlippedCard({});
                      }}
                      className={`px-3 py-1.5 rounded-xl text-xs font-mono transition-all interactive-btn ${
                        selectedModuleIndex === idx
                          ? 'bg-[#253B35] dark:bg-[#E76F45] text-[#FAF6EE] font-bold shadow-sm'
                          : 'bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] text-[#1D2421] dark:text-[#F4EBDD]/85 hover:border-[#E76F45]/60'
                      }`}
                    >
                      {idx + 1}. {m.title.replace(/^Module \d+:\s*/i, '')}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-mono font-bold text-[#1D2421] dark:text-[#F4EBDD] uppercase flex items-center space-x-2">
                <Sparkles className="w-4 h-4 text-[#E76F45] dark:text-[#E6A65D]" aria-hidden="true" />
                <span>MODULE {selectedModuleIndex + 1} FLASHCARDS: {currentModule?.title}</span>
              </h3>
              <span className="text-[10px] font-mono text-[#5C6660] dark:text-[#A39B8E]">GROUNDED IN OFFICIAL COURSE CONCEPTS</span>
            </div>

            <div className="grid grid-cols-1 gap-3.5">
              {activeFlashcards.map((card, idx) => {
                const isFlipped = Boolean(flippedCard[idx]);
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setFlippedCard({ ...flippedCard, [idx]: !isFlipped })}
                    aria-pressed={isFlipped}
                    className={`w-full rounded-2xl p-6 border cursor-pointer min-h-[136px] flex flex-col items-center justify-center text-center select-none transition-all shadow-sm hover-lift focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E76F45]/50 ${
                      isFlipped
                        ? 'bg-[#EFE3D0] dark:bg-[#242825] border-[#E76F45]/60 dark:border-[#E6A65D]/50'
                        : 'bg-[#FAF6EE] dark:bg-[#1C1F1D] border-[#E2D5C1] dark:border-[#2C312E] hover:border-[#E76F45]'
                    }`}
                  >
                    <div className="w-full flex items-center justify-between text-[10px] font-mono text-[#5C6660] dark:text-[#A39B8E] mb-2">
                      <span>CARD {idx + 1} OF {activeFlashcards.length}</span>
                      <span className="inline-flex items-center space-x-1 text-[#E76F45] dark:text-[#E6A65D] font-bold">
                        <RotateCcw className="w-3 h-3" aria-hidden="true" />
                        <span>{isFlipped ? 'SHOW QUESTION' : 'FLIP TO REVEAL'}</span>
                      </span>
                    </div>
                    {isFlipped ? (
                      <div className="space-y-1.5 py-1">
                        <span className="text-[10px] font-mono uppercase font-bold text-[#E76F45] dark:text-[#E6A65D]">CORRECT ANSWER / DEFINITION</span>
                        <p className="text-xs sm:text-sm font-semibold text-[#1D2421] dark:text-[#F4EBDD] leading-relaxed">{card.back}</p>
                      </div>
                    ) : (
                      <div className="space-y-1.5 py-1">
                        <span className="text-[10px] font-mono uppercase font-bold text-[#5C6660] dark:text-[#A39B8E]">CONCEPT PROMPT</span>
                        <p className="text-sm sm:text-base font-bold text-[#1D2421] dark:text-[#F4EBDD] font-sans">{card.front}</p>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </motion.div>
        )}

        {/* SECTION 4: AI NOTES & SUMMARIES */}
        {activeTab === 'notes' && (
          <motion.div
            key="tab-notes"
            initial={prefersReduced ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReduced ? undefined : { opacity: 0, y: -6 }}
            transition={tabTransition}
            className="space-y-5 max-w-3xl mx-auto"
          >
            {/* Module Selector Pill Bar */}
            {modules.length > 0 && (
              <div className="space-y-2">
                <span className="text-[10px] font-mono font-bold uppercase text-[#5C6660] dark:text-[#A39B8E]">SELECT MODULE FOR SMART AI NOTES:</span>
                <div className="flex flex-wrap gap-2">
                  {modules.map((m, idx) => (
                    <button
                      type="button"
                      key={m.id || idx}
                      onClick={() => setSelectedModuleIndex(idx)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-mono transition-all interactive-btn ${
                        selectedModuleIndex === idx
                          ? 'bg-[#253B35] dark:bg-[#E76F45] text-[#FAF6EE] font-bold shadow-sm'
                          : 'bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] text-[#1D2421] dark:text-[#F4EBDD]/85 hover:border-[#E76F45]/60'
                      }`}
                    >
                      {idx + 1}. {m.title.replace(/^Module \d+:\s*/i, '')}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <SpotlightCard
              spotlightColor="rgba(231, 111, 69, 0.08)"
              className="bg-[#FAF6EE] dark:bg-[#1C1F1D] rounded-3xl p-6 md:p-8 border border-[#E2D5C1] dark:border-[#2C312E] space-y-4 shadow-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2D5C1] dark:border-[#2C312E] pb-3">
                <h3 className="text-xs font-mono font-bold text-[#1D2421] dark:text-[#F4EBDD] uppercase flex items-center space-x-2">
                  <FileText className="w-4 h-4 text-[#E76F45] dark:text-[#E6A65D]" aria-hidden="true" />
                  <span>SMART COURSE NOTES: {currentModule?.title || 'Algorithms and Data Structures'}</span>
                </h3>
                <span className="text-[10px] font-mono text-[#E76F45] dark:text-[#E6A65D] font-bold">MODULE {selectedModuleIndex + 1} OF {modules.length || 6}</span>
              </div>

              <div className="p-5 rounded-2xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] space-y-3 text-xs text-[#1D2421] dark:text-[#F4EBDD]/85">
                <h4 className="font-bold font-mono text-xs uppercase text-[#E76F45] dark:text-[#E6A65D]">
                  {activeSmartNotes.unit}
                </h4>
                <div className="font-mono text-[10px] uppercase font-bold text-[#5C6660] dark:text-[#A39B8E] pt-1">Key Takeaways & Computational Invariants:</div>
                <ul className="space-y-2.5 leading-relaxed text-[#1D2421] dark:text-[#F4EBDD]/90 font-sans">
                  {activeSmartNotes.takeaways.map((point, pIdx) => (
                    <li key={pIdx} className="flex items-start space-x-2.5 leading-normal">
                      <span className="w-5 h-5 rounded-full bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#D5C5AE] dark:border-[#2C312E] text-[#E76F45] dark:text-[#E6A65D] font-mono text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                        {pIdx + 1}
                      </span>
                      <span>{point}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </SpotlightCard>
          </motion.div>
        )}

        {/* SECTION 5: MANDATORY FINAL ASSESSMENT & CERTIFICATE */}
        {activeTab === 'assessment' && (
          <motion.div
            key="tab-assessment"
            initial={prefersReduced ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReduced ? undefined : { opacity: 0, y: -6 }}
            transition={tabTransition}
          >
            <FinalAssessmentPanel courseId={course.id} courseTitle={course.title} />
          </motion.div>
        )}
      </AnimatePresence>

    </div>
  );
};
