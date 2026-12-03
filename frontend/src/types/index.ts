export type Role = 'student' | 'teacher' | 'admin';

export type WebcamStatus = 'OFFLINE' | 'INITIALIZING' | 'CONNECTED' | 'PERMISSION_DENIED' | 'INSECURE_CONTEXT' | 'ERROR';

export type GazeDirection = 'CENTER' | 'LEFT' | 'RIGHT' | 'UP' | 'DOWN';
export type AttentionStatus = 'Focused' | 'Looking Away' | 'Probable Off-Screen Distraction' | 'No Face Detected';

export interface HeadPose {
  yaw: number;   // Degrees
  pitch: number; // Degrees
  roll: number;  // Degrees
}

export interface AttentionMetrics {
  isFaceDetected: boolean;
  gazeDirection: GazeDirection;
  blinkRateBPM: number | string;
  ear: number;
  headPose: HeadPose;
  attentionScore: number; // 0 to 100
  status: AttentionStatus;
  fps: number;
  calibrationState?: 'CALIBRATING' | 'READY' | 'NO_FACE';
}

export interface FacialPoint {
  x: number;
  y: number;
  z?: number;
}

export interface User {
  id: number;
  email: string;
  username: string;
  full_name: string;
  role: Role;
  is_active: boolean;
  is_verified?: boolean;
  learning_style: string;
  cognitive_pace: string;
  total_xp: number;
  streak_days: number;
  avg_attention_score: number;
  avatar_url?: string;
  created_at?: string;
}

export interface Module {
  id?: number;
  course_id?: number;
  title: string;
  description?: string;
  order: number;
  duration_minutes: number;
  duration_seconds?: number;
  timestamp_seconds?: number;
  start_time?: number;
  start_time_seconds?: number;
  video_url: string;
  source_type?: 'url' | 'uploaded_file' | string;
  transcript: string;
}

export interface Course {
  id: number;
  title: string;
  description: string;
  category: string;
  difficulty: string;
  thumbnail_url: string;
  status?: string;
  learning_objectives?: string;
  duration_hours?: number;
  rating?: number;
  teacher_id: number;
  is_premium?: boolean;
  is_enrolled?: boolean;
  has_final_assessment?: boolean;
  module_count?: number;
  instructor_name?: string;
  modules: Module[];
}

export interface AffectiveMetrics {
  attention: number | null;     // 0.0 to 1.0, or null when unavailable
  confusion: number | null;     // 0.0 to 1.0, or null when unavailable
  boredom: number | null;       // 0.0 to 1.0, or null when unavailable
  engagement: number | null;    // 0.0 to 1.0, or null when unavailable
  distraction: number | null;   // 0.0 to 1.0, or null when unavailable
  cognitive_load: number | null;// 0.0 to 1.0, or null when unavailable
  primary_state: 'ENGAGED' | 'CONFUSION' | 'DISTRACTION' | 'BOREDOM' | 'HIGH_COGNITIVE_LOAD' | 'INSUFFICIENT_DATA';
  fps: number;
}

export interface ClosedLoopIntervention {
  action_required: boolean;
  intervention_type: 'NONE' | 'SIMPLIFY_EXPLANATION' | 'INTERACTIVE_QUIZ' | 'MICRO_QUIZ' | 'TARGETED_QUIZ' | 'FOCUS_NUDGE' | 'TAKE_BREAK' | 'PACING_FASTER_OR_STORY' | 'POSITIVE_REINFORCEMENT' | 'GENTLE_PROMPT' | string;
  message: string;
  suggested_content?: string;
  adaptive_quiz_id?: number;
}

export interface AITutorMessage {
  id: string;
  sender: 'user' | 'ai';
  text: string;
  simplified_explanation?: string;
  analogies?: string[];
  mermaid_diagram?: string;
  timestamp: string;
  grounding_type?: 'VIDEO_GROUNDED' | 'GENERAL_KNOWLEDGE' | 'UNGROUNDED';
  timestamp_reference?: string;
  timestamp_seconds?: number;
}

export interface SystemMetrics {
  total_users: number;
  active_students: number;
  active_teachers: number;
  total_courses: number;
  telemetry_events_processed: number;
  ai_tokens_consumed: number;
  system_health: string;
}

export type AttentionActivityType = 'spot_the_concept' | 'sequence_reorder' | 'match_pairs' | 'identify_mistake';

export interface Enrollment {
  id: number;
  student_id: number;
  course_id: number;
  progress_percentage: number;
  is_completed: boolean;
  final_assessment_passed: boolean;
  final_assessment_score?: number | null;
  final_assessment_attempt_count?: number;
}

export interface FinalAssessmentQuestionOut {
  id: number;
  question_text: string;
  options: string[];
  difficulty_level: string;
}

export interface FinalAssessmentQuestionIn {
  id?: number;
  question_text: string;
  options: string[];
  correct_option_index: number;
  explanation?: string;
  difficulty_level?: string;
}

export interface FinalAssessmentStudentView {
  quiz_id: number;
  course_id: number;
  title: string;
  passing_score_percentage: number;
  max_retakes: number | null;
  time_limit_minutes: number | null;
  question_count: number;
  proctoring_required: boolean;
  attempt_count: number;
  user_passed: boolean;
  user_best_score: number | null;
  can_attempt: boolean;
  unpenalized_abandon_count?: number;
  technical_failure_count?: number;
  teacher_review_required?: boolean;
  has_available_retry_approval?: boolean;
  has_active_attempt?: boolean;
}

export interface FinalAssessmentTeacherView {
  quiz_id: number;
  course_id: number;
  title: string;
  passing_score_percentage: number;
  max_retakes: number | null;
  time_limit_minutes: number | null;
  proctoring_required?: boolean;
  config_version?: number;
  questions: FinalAssessmentQuestionIn[];
}

export interface FinalAssessmentSubmissionResponse {
  quiz_id: number;
  course_id: number;
  attempt_id?: number | null;
  score_percentage: number;
  passing_score_percentage: number;
  passed: boolean;
  attempt_number: number;
  max_retakes: number | null;
  remaining_retakes: number | null;
  total_questions: number;
  correct_answers: number;
  is_course_completed: boolean;
  certificate_eligible: boolean;
  feedback: string;
}

export type ProctoringEventType =
  | 'FACE_NOT_VISIBLE'
  | 'MULTIPLE_FACES'
  | 'CAMERA_INTERRUPTED'
  | 'TAB_HIDDEN'
  | 'WINDOW_FOCUS_LOST'
  | 'FULLSCREEN_EXITED';

export interface FinalAssessmentStartResponse {
  attempt_id: number;
  quiz_id: number;
  course_id: number;
  status: string;
  started_at: string;
  proctoring_consent_at?: string | null;
  technical_status: string;
  proctoring_required: boolean;
  time_limit_minutes?: number | null;
  expires_at?: string | null;
  server_now?: string | null;
  remaining_seconds?: number | null;
  questions: FinalAssessmentQuestionOut[];
}

export interface ProctoringEventOut {
  id: number;
  attempt_id: number;
  event_type: ProctoringEventType | string;
  event_timestamp: string;
  duration_seconds?: number | null;
  event_count: number;
  technical_status: string;
  created_at: string;
}

export interface ProctoringAttemptSummary {
  attempt_id: number;
  student_id: number;
  student_name: string;
  student_email: string;
  status: string;
  started_at?: string | null;
  completed_at?: string | null;
  score_percentage?: number | null;
  technical_status: string;
  total_events: number;
  events_by_type: Record<string, number>;
  face_absence_duration_seconds: number;
  camera_interruptions: number;
  focus_changes: number;
  review_label: string;
  events: ProctoringEventOut[];
}

export interface StudentProctoringSummaryResponse {
  course_id: number;
  quiz_id: number;
  total_attempts: number;
  total_events: number;
  attempts: ProctoringAttemptSummary[];
}

export interface TeacherProctoringReportResponse {
  course_id: number;
  course_title: string;
  quiz_id: number;
  total_attempts: number;
  total_monitoring_events: number;
  event_type_counts: Record<string, number>;
  attempts: ProctoringAttemptSummary[];
}

export interface SpotConceptOption {
  id: string;
  label: string;
  is_correct: boolean;
}

export interface SpotConceptPayload {
  prompt: string;
  options: SpotConceptOption[];
  explanation: string;
}

export interface SequenceItem {
  id: string;
  text: string;
  correct_position: number;
}

export interface SequencePayload {
  prompt: string;
  items: SequenceItem[];
  explanation: string;
}

export interface MatchPair {
  id: string;
  left: string;
  right: string;
}

export interface MatchPairsPayload {
  prompt: string;
  pairs: MatchPair[];
  explanation: string;
}

export interface IdentifyMistakeOption {
  id: string;
  text: string;
  is_correct: boolean;
}

export interface AdaptiveCheckinOffer {
  eligible: boolean;
  reason: string;
  session_id?: string;
  status?: string;
  confidence?: number;
  confidence_is_provisional?: boolean;
  expires_at?: string;
  prompt_title?: string;
  prompt_message?: string;
  question_count?: number;
  cooldown_remaining_seconds?: number;
  message?: string;
}

export interface AdaptiveCheckinQuestion {
  index: number;
  question_type?: string;
  allow_skip?: boolean;
  question: string;
  options: string[];
}

export interface AdaptiveCheckinFeedbackItem {
  index: number;
  question_type?: string;
  is_graded?: boolean;
  skipped?: boolean;
  question: string;
  chosen_index: number | null;
  correct_option_index: number | null;
  is_correct: boolean | null;
  explanation: string;
}

export interface AdaptiveCheckinNextAction {
  action_id: string;
  label: string;
  guidance: string;
  non_punitive: boolean;
  jump_back_timestamp_seconds?: number | null;
}

export interface AdaptiveSupportSegment {
  title: string;
  start_seconds?: number | null;
  end_seconds?: number | null;
  source_evidence: string;
}

export interface AdaptiveSupportPracticeQuestion {
  question: string;
  options: string[];
  correct_index: number;
  explanation: string;
}

export interface AdaptiveSupportContent {
  session_id: string;
  action_id: string;
  action_label: string;
  jump_back_timestamp_seconds?: number | null;
  transcript_grounded: {
    has_grounded_content: boolean;
    grounding_mode: string;
    segments_used: AdaptiveSupportSegment[];
    key_points: string[];
  };
  ai_elaboration: {
    used_ai: boolean;
    content: string;
    steps?: string[];
    practice_question?: AdaptiveSupportPracticeQuestion | null;
    limitation_note?: string | null;
  };
}

export interface AdaptiveActionOutcomeResponse {
  session_id: string;
  action_id: string;
  outcome: 'completed' | 'dismissed';
  recorded: boolean;
  duplicate_prevented: boolean;
  formal_assessment_impact: false;
  mastery_impact: false;
}

export interface AdaptiveCheckinCompleteResponse {
  session_id: string;
  status: string;
  correct_count: number;
  graded_count?: number;
  skipped_count?: number;
  total_questions: number;
  score_percentage: number | null;
  recommended_next_action?: string;
  next_action_details?: AdaptiveCheckinNextAction;
  feedback: AdaptiveCheckinFeedbackItem[];
  cooldown_seconds: number;
  formal_assessment_impact: boolean;
  mastery_impact: boolean;
}

export interface IdentifyMistakePayload {
  snippet: string;
  prompt: string;
  options: IdentifyMistakeOption[];
  explanation: string;
}

export interface AttentionActivity {
  activity_id: string;
  activity_type: AttentionActivityType;
  title: string;
  instructions: string;
  topic: string;
  duration_seconds: number;
  payload: SpotConceptPayload | SequencePayload | MatchPairsPayload | IdentifyMistakePayload | any;
  encouragement: string;
}

export interface VideoExplainerItem {
  id?: number;
  timestamp_seconds: number;
  timestamp_label: string;
  question: string;
  answer: string;
  simplified_explanation?: string;
  analogies?: string[];
  relevant_section_title?: string;
  jump_back_timestamp_seconds?: number;
  jump_back_label?: string;
  grounded_transcript_segment?: string;
  suggested_followups?: string[];
  video_topic?: string;
}

export type CandidateBModelStatus = 'RESEARCH_CANDIDATE';

export type CandidateBInferenceStatus =
  | 'SUCCESS'
  | 'INSUFFICIENT_DATA'
  | 'UNINITIALIZED'
  | 'NO_FACE'
  | 'ERROR';

export interface CandidateBPrediction {
  model_id: string;
  model_status: CandidateBModelStatus;
  task: string;
  status: CandidateBInferenceStatus;
  probability: number | null;
  is_positive: boolean;
  threshold: number;
  uncertainty: number | null;
  confidence: number;
  valid_frames: number;
  window_size: number;
  latencyMs: number;
  timestamp: number;
  logits?: [number, number];
  error?: string;
}

export interface LessonKnowledgeSegmentSummary {
  id?: number;
  segment_index?: number;
  start_seconds?: number;
  end_seconds?: number;
  start_label?: string;
  end_label?: string;
  topic?: string;
  title?: string;
  summary?: string;
  key_concepts?: string[];
  is_timestamped?: boolean;
}

export interface ModuleKnowledgeStatus {
  module_id: number;
  course_id: number;
  extraction_status: string;
  is_timestamped: boolean;
  segment_count: number;
  extraction_error?: string | null;
  source_type?: string;
  segments?: LessonKnowledgeSegmentSummary[];
}

