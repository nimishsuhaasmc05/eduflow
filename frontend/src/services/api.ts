import axios from 'axios';
import { User, Course, AffectiveMetrics, ClosedLoopIntervention, AITutorMessage, SystemMetrics, ModuleKnowledgeStatus, AdaptiveSupportContent, AdaptiveActionOutcomeResponse } from '../types';
import { createSingleFlightRefreshHandler, RefreshResponsePayload } from './authRefresh';
export { resolveMediaUrl, getBackendOrigin, buildApiUrl, buildApiWsUrl } from '../utils/media';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:8000/api/v1';

export const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000, // 30 second timeout to accommodate Render cold-starts and heavy adaptive queries
  headers: {
    'Content-Type': 'application/json',
  },
});

const sanitizeStoredValue = (value: string | null): string | null => {
  if (!value || value === 'null' || value === 'undefined' || value.trim() === '') {
    return null;
  }
  return value;
};

export const getStoredToken = (): string | null => {
  return (
    sanitizeStoredValue(localStorage.getItem('eduflow_token')) ||
    sanitizeStoredValue(localStorage.getItem('eduflow_access_token')) ||
    sanitizeStoredValue(localStorage.getItem('token'))
  );
};

export const getStoredRefreshToken = (): string | null => {
  return sanitizeStoredValue(localStorage.getItem('eduflow_refresh_token'));
};

export const setStoredToken = (accessToken: string, refreshToken?: string) => {
  if (accessToken && accessToken !== 'null' && accessToken !== 'undefined') {
    localStorage.setItem('eduflow_token', accessToken);
    localStorage.setItem('eduflow_access_token', accessToken);
    localStorage.setItem('token', accessToken);
  }
  if (refreshToken && refreshToken !== 'null' && refreshToken !== 'undefined') {
    localStorage.setItem('eduflow_refresh_token', refreshToken);
  }
};

export const clearStoredToken = () => {
  localStorage.removeItem('eduflow_token');
  localStorage.removeItem('eduflow_access_token');
  localStorage.removeItem('eduflow_refresh_token');
  localStorage.removeItem('token');
};

api.interceptors.request.use((config) => {
  const token = getStoredToken();
  if (token && config.headers) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

const refreshHandler = createSingleFlightRefreshHandler({
  storage: {
    getAccessToken: getStoredToken,
    getRefreshToken: getStoredRefreshToken,
    setTokens: setStoredToken,
    clearTokens: clearStoredToken,
  },
  requestRefresh: async (refreshToken: string): Promise<RefreshResponsePayload> => {
    const res = await axios.post<RefreshResponsePayload>(
      `${API_BASE_URL}/auth/refresh`,
      { refresh_token: refreshToken },
      {
        timeout: 10000,
        headers: { 'Content-Type': 'application/json' },
      }
    );
    return res.data;
  },
  retryRequest: (config) => api.request(config),
  onAuthFailure: () => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('eduflow:auth-expired'));
    }
  },
});

api.interceptors.response.use(
  (response) => response,
  (error) => refreshHandler.handleUnauthorizedError(error)
);

/**
 * Parses any API error into a friendly, human-readable string.
 * Strips raw stack traces, database tracebacks, or Python internals.
 */
export const formatApiError = (err: any, defaultFallback: string): string => {
  if (!err) return defaultFallback;

  // Timeout error
  if (err.code === 'ECONNABORTED' || (err.message && err.message.toLowerCase().includes('timeout'))) {
    return defaultFallback.includes('create')
      ? 'Unable to create your account. Please check that the server is running and try again.'
      : 'Unable to sign in. Please check your connection and try again.';
  }

  // Network / server offline
  if (!err.response || err.code === 'ERR_NETWORK') {
    return 'EduFlow server is currently unavailable. Please check that the server is running and try again.';
  }

  const status = err.response.status;
  const data = err.response.data;

  if (status === 401) {
    return 'Incorrect email or password.';
  }

  if (status === 403) {
    return data?.detail && typeof data.detail === 'string'
      ? data.detail
      : 'Access denied. Your account may be deactivated or unauthorized.';
  }

  if (status === 409) {
    return data?.detail && typeof data.detail === 'string'
      ? data.detail
      : 'An account with this email or username already exists.';
  }

  if (status === 422) {
    if (Array.isArray(data?.detail) && data.detail.length > 0) {
      const firstErr = data.detail[0];
      const field = Array.isArray(firstErr.loc) ? firstErr.loc[firstErr.loc.length - 1] : '';
      if (field === 'email') return 'Please enter a valid email address.';
      if (field === 'password') return 'Please enter a valid password (minimum 6 characters).';
      return firstErr.msg ? `${field ? field + ': ' : ''}${firstErr.msg}` : 'Invalid input provided.';
    }
    return 'Please check your input values and try again.';
  }

  if (status >= 500) {
    return 'Unable to complete the request right now. Please try again.';
  }

  if (data?.detail && typeof data.detail === 'string' && !data.detail.includes('Traceback') && !data.detail.includes('SQLAlchemy')) {
    return data.detail;
  }

  return defaultFallback;
};

export const authApi = {
  login: async (email: string, password: string) => {
    const res = await api.post('/auth/login', { email, password });
    setStoredToken(res.data.access_token, res.data.refresh_token);
    return res.data;
  },
  register: async (data: { email: string; username: string; full_name: string; password: string; role: string }) => {
    const res = await api.post('/auth/register', data);
    return res.data;
  },
  getMe: async (): Promise<User> => {
    const res = await api.get('/auth/me');
    return res.data;
  },
  verifyEmail: async (token: string): Promise<{ message: string; email: string }> => {
    const res = await api.post('/auth/verify-email', { token });
    return res.data;
  },
  verifyFirebaseEmail: async (email: string, idToken: string) => {
    const res = await api.post('/auth/verify-firebase', { email, id_token: idToken });
    if (res.data?.access_token) {
      setStoredToken(res.data.access_token, res.data.refresh_token);
    }
    return res.data;
  },
  resendVerification: async (email: string): Promise<{ message: string; cooldown_seconds: number }> => {
    const res = await api.post('/auth/resend-verification', { email });
    return res.data;
  },
  forgotPassword: async (email: string): Promise<{
    message: string;
    reset_token?: string;
    dev_reset_token?: string;
    dev_instructions?: string;
    expires_in_minutes?: number;
  }> => {
    const res = await api.post('/auth/forgot-password', { email });
    return res.data;
  },
  resetPassword: async (token: string, newPassword: string): Promise<{ message: string }> => {
    const res = await api.post('/auth/reset-password', { token, new_password: newPassword });
    return res.data;
  },
  logout: async () => {
    const refreshToken = getStoredRefreshToken();
    const accessToken = getStoredToken();
    // Clear local session tokens synchronously before awaiting backend revocation
    clearStoredToken();
    if (accessToken || refreshToken) {
      try {
        await api.post(
          '/auth/logout',
          refreshToken ? { refresh_token: refreshToken } : {},
          accessToken ? { headers: { Authorization: `Bearer ${accessToken}` } } : undefined
        );
      } catch {
        // Best-effort revocation; local session already cleared
      }
    }
  }
};

export const userApi = {
  getLeaderboard: async (): Promise<User[]> => {
    const res = await api.get('/users/leaderboard');
    return res.data;
  },
  getUsers: async (): Promise<User[]> => {
    const res = await api.get('/users');
    return res.data;
  },
  getActivities: async (limit: number = 30): Promise<any[]> => {
    const res = await api.get(`/users/me/activities?limit=${limit}`);
    return res.data;
  },
  updateRole: async (userId: number, role: string): Promise<User> => {
    const res = await api.put(`/users/${userId}/role?role=${role}`);
    return res.data;
  },
  uploadAvatar: async (file: File): Promise<User> => {
    const formData = new FormData();
    formData.append('file', file);
    const res = await api.post('/users/me/avatar', formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
    });
    return res.data;
  },
  removeAvatar: async (): Promise<User> => {
    const res = await api.delete('/users/me/avatar');
    return res.data;
  },
  getPrivacyStatus: async (): Promise<{
    affective_telemetry_consent: boolean;
    consent_updated_at: string | null;
    retention_note: string;
    telemetry_summary: {
      total_records: number;
      oldest_record_at: string | null;
      latest_record_at: string | null;
    };
  }> => {
    const res = await api.get('/users/me/privacy');
    return res.data;
  },
  updatePrivacyConsent: async (affectiveTelemetryConsent: boolean) => {
    const res = await api.put('/users/me/privacy/consent', {
      affective_telemetry_consent: affectiveTelemetryConsent,
    });
    return res.data;
  },
  exportPrivacyData: async () => {
    const res = await api.get('/users/me/privacy/export');
    return res.data;
  },
  deleteMyTelemetry: async (): Promise<{ deleted_count: number; message: string }> => {
    const res = await api.delete('/users/me/telemetry');
    return res.data;
  }
};

export const courseApi = {
  getMyCertificates: async (): Promise<any[]> => {
    const res = await api.get('/courses/certificates/my');
    return res.data;
  },
  getCourses: async (params?: { teacher_id?: number; status?: string; mine?: boolean }): Promise<Course[]> => {
    const res = await api.get('/courses', { params });
    return res.data;
  },
  getCourseById: async (id: number): Promise<Course> => {
    const res = await api.get(`/courses/${id}`);
    return res.data;
  },
  createCourse: async (data: Partial<Course>): Promise<Course> => {
    const res = await api.post('/courses', data);
    return res.data;
  },
  updateCourse: async (id: number, data: Partial<Course>): Promise<Course> => {
    const res = await api.put(`/courses/${id}`, data);
    return res.data;
  },
  deleteCourse: async (id: number) => {
    const res = await api.delete(`/courses/${id}`);
    return res.data;
  },
  addModule: async (courseId: number, moduleData: Partial<import('../types').Module>) => {
    const res = await api.post(`/courses/${courseId}/modules`, moduleData);
    return res.data;
  },
  updateModule: async (courseId: number, moduleId: number, moduleData: Partial<import('../types').Module>) => {
    const res = await api.put(`/courses/${courseId}/modules/${moduleId}`, moduleData);
    return res.data;
  },
  deleteModule: async (courseId: number, moduleId: number) => {
    const res = await api.delete(`/courses/${courseId}/modules/${moduleId}`);
    return res.data;
  },
  reorderModules: async (courseId: number, modules: { id: number; order: number }[]) => {
    const res = await api.post(`/courses/${courseId}/modules/reorder`, { modules });
    return res.data;
  },
  enroll: async (courseId: number) => {
    const res = await api.post(`/courses/${courseId}/enroll`);
    return res.data;
  },
  getMyEnrollments: async () => {
    const res = await api.get('/courses/enrollments/my');
    return res.data;
  },
  updateProgress: async (courseId: number, progressPercentage: number) => {
    const res = await api.post(`/courses/${courseId}/progress`, { progress_percentage: progressPercentage });
    return res.data;
  },
  getFinalAssessment: async (courseId: number): Promise<import('../types').FinalAssessmentStudentView | import('../types').FinalAssessmentTeacherView> => {
    const res = await api.get(`/courses/${courseId}/final-assessment`);
    return res.data;
  },
  configureFinalAssessment: async (
    courseId: number,
    payload: {
      title?: string;
      passing_score_percentage: number;
      max_retakes: number | null;
      time_limit_minutes?: number | null;
      proctoring_required?: boolean;
      questions: import('../types').FinalAssessmentQuestionIn[];
    }
  ) => {
    const res = await api.post(`/courses/${courseId}/final-assessment`, payload);
    return res.data;
  },
  deleteFinalAssessment: async (courseId: number) => {
    const res = await api.delete(`/courses/${courseId}/final-assessment`);
    return res.data;
  },
  submitFinalAssessment: async (
    courseId: number,
    answers: number[],
    attemptId?: number | null
  ): Promise<import('../types').FinalAssessmentSubmissionResponse> => {
    const payload: { answers: number[]; attempt_id?: number } = { answers };
    if (attemptId !== undefined && attemptId !== null) {
      payload.attempt_id = attemptId;
    }
    const res = await api.post(`/courses/${courseId}/final-assessment/submit`, payload);
    return res.data;
  },
  startFinalAssessment: async (
    courseId: number,
    consentGiven: boolean,
    technicalStatus: string = 'CAMERA_VERIFIED'
  ): Promise<import('../types').FinalAssessmentStartResponse> => {
    const res = await api.post(`/courses/${courseId}/final-assessment/start`, {
      consent_given: consentGiven,
      technical_status: technicalStatus,
    });
    return res.data;
  },
  abandonFinalAssessment: async (courseId: number, attemptId?: number | null): Promise<any> => {
    const res = await api.post(`/courses/${courseId}/final-assessment/abandon`, null, {
      params: attemptId ? { attempt_id: attemptId } : undefined,
    });
    return res.data;
  },
  recordProctoringEvent: async (
    courseId: number,
    event: {
      attempt_id: number;
      event_type: import('../types').ProctoringEventType;
      event_timestamp: string;
      duration_seconds?: number | null;
      event_count?: number;
      technical_status?: string;
    }
  ): Promise<import('../types').ProctoringEventOut> => {
    const res = await api.post(`/courses/${courseId}/final-assessment/proctoring/events`, event);
    return res.data;
  },
  getMyProctoringSummary: async (
    courseId: number
  ): Promise<import('../types').StudentProctoringSummaryResponse> => {
    const res = await api.get(`/courses/${courseId}/final-assessment/proctoring/my-summary`);
    return res.data;
  },
  getTeacherProctoringReport: async (
    courseId: number
  ): Promise<import('../types').TeacherProctoringReportResponse> => {
    const res = await api.get(`/courses/${courseId}/final-assessment/proctoring/report`);
    return res.data;
  },
  approveProctoringRetry: async (
    courseId: number,
    studentId: number,
    reason?: string
  ): Promise<any> => {
    const payload = reason && reason.trim() ? { reason: reason.trim() } : undefined;
    const res = await api.post(
      `/courses/${courseId}/final-assessment/proctoring/approve-retry/${studentId}`,
      payload
    );
    return res.data;
  },
  claimCertificate: async (courseId: number) => {
    const res = await api.post(`/courses/${courseId}/claim-certificate`);
    return res.data;
  }
};

export const affectiveApi = {
  sendTelemetry: async (payload: {
    course_id?: number;
    module_id?: number;
    timestamp_seconds: number;
    attention: number;
    confusion: number;
    boredom: number;
    engagement: number;
    distraction: number;
    cognitive_load: number;
    learner_state?: string;
    eye_state?: string;
    blink_count?: number;
    recent_quiz_score?: number;
  }): Promise<ClosedLoopIntervention> => {
    const res = await api.post('/affective/telemetry', payload);
    return res.data;
  }
};

export const videoApi = {
  uploadVideo: async (
    file: File,
    courseId?: number,
    moduleId?: number,
    onProgress?: (percent: number) => void
  ) => {
    const formData = new FormData();
    formData.append('file', file);
    if (courseId !== undefined && courseId !== null) {
      formData.append('course_id', String(courseId));
    }
    if (moduleId !== undefined && moduleId !== null) {
      formData.append('module_id', String(moduleId));
    }
    const res = await api.post('/videos/upload', formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
      onUploadProgress: (progressEvent) => {
        if (progressEvent.total && onProgress) {
          const percentCompleted = Math.round((progressEvent.loaded * 100) / progressEvent.total);
          onProgress(percentCompleted);
        }
      },
    });
    return res.data;
  },
  analyzeVideo: async (payload: {
    video_url: string;
    course_id?: number;
    module_id?: number;
    title?: string;
    description?: string;
    transcript?: string;
    force_reanalyze?: boolean;
  }) => {
    const res = await api.post('/videos/analyze', payload);
    return res.data;
  },
  getModuleKnowledge: async (moduleId: number) => {
    const res = await api.get(`/videos/module/${moduleId}/knowledge`);
    return res.data;
  },
  getModuleKnowledgeStatus: async (moduleId: number): Promise<ModuleKnowledgeStatus> => {
    const res = await api.get(`/videos/module/${moduleId}/knowledge-status`);
    return res.data;
  },
  reextractModuleKnowledge: async (moduleId: number): Promise<ModuleKnowledgeStatus> => {
    const res = await api.post(`/videos/module/${moduleId}/reextract`);
    return res.data;
  },
  getVideoKnowledge: async (videoId: string) => {
    const res = await api.get(`/videos/${videoId}/knowledge`);
    return res.data;
  }
};

export const aiTutorApi = {
  query: async (payload: {
    course_id: number;
    module_id?: number;
    query?: string;
    question?: string;
    student_affective_state?: string;
    affective_state?: string;
    course_title?: string;
    module_title?: string;
    module_description?: string;
    video_url?: string;
    video_type?: string;
    video_id?: string;
    video_title?: string;
    video_topic?: string;
    module_topic?: string;
    course_topic?: string;
    transcript?: string;
    current_timestamp?: number;
    recent_messages?: Array<{ sender: string; text: string }>;
    mode?: string;
  }) => {
    const res = await api.post('/ai-tutor/query', payload);
    return res.data;
  }
};

export const quizApi = {
  generate: async (payload: {
    course_id?: number;
    module_id?: number;
    topic: string;
    target_affect?: string;
    num_questions?: number;
    video_url?: string;
    video_id?: string;
    transcript?: string;
    current_timestamp?: number;
    exclude_question_ids?: string[];
    session_index?: number;
  }) => {
    const res = await api.post('/quizzes/generate', payload);
    return res.data;
  },
  submit: async (quizId: number, answers: number[]) => {
    const res = await api.post('/quizzes/submit', { quiz_id: quizId, answers });
    return res.data;
  }
};

export const playZoneApi = {
  generate: async (payload: {
    category: string;
    interest?: string;
    exclude_questions?: string[];
    num_questions?: number;
  }) => {
    const res = await api.post('/quizzes/playzone/generate', payload);
    return res.data;
  }
};

export const libraryApi = {
  performAction: async (payload: {
    resource_id: string;
    resource_title: string;
    action: string;
    page_number?: number;
    query?: string;
    document_content?: string;
  }) => {
    const res = await api.post('/ai-tutor/library/action', payload);
    return res.data;
  },
  askQuestion: async (payload: {
    resource_id: string;
    resource_title: string;
    query: string;
    page_number?: number;
  }) => {
    const res = await api.post('/ai-tutor/library/ask', {
      ...payload,
      action: 'ask_question'
    });
    return res.data;
  },
  askGeminiTopic: async (query: string) => {
    const res = await api.post('/ai-tutor/library/ask-gemini', { query });
    return res.data;
  }
};

export const analyticsApi = {
  getCourseAnalytics: async (courseId: number) => {
    const res = await api.get(`/teacher/courses/${courseId}/analytics`);
    return res.data;
  },
  getCourseStudents: async (courseId: number = 1) => {
    const res = await api.get(`/teacher/courses/${courseId}/students`);
    return res.data;
  },
  getSystemMetrics: async (): Promise<SystemMetrics> => {
    const res = await api.get('/admin/system-metrics');
    return res.data;
  }
};

export const activityApi = {
  generateAttentionActivity: async (payload: {
    course_id?: number;
    module_id?: number;
    topic: string;
    preferred_type?: string;
    video_url?: string;
    video_id?: string;
    transcript?: string;
    current_timestamp?: number;
    session_index?: number;
  }): Promise<import('../types').AttentionActivity> => {
    const res = await api.post('/quizzes/attention-activity/generate', payload);
    return res.data;
  },
  submitAttentionActivity: async (payload: {
    activity_id: string;
    activity_type: string;
    completed: boolean;
    score_percentage?: number;
    time_spent_seconds: number;
    course_id?: number;
    module_id?: number;
  }) => {
    const res = await api.post('/quizzes/attention-activity/submit', payload);
    return res.data;
  }
};

export const explainerApi = {
  ask: async (payload: {
    course_id?: number;
    module_id?: number;
    video_url?: string;
    timestamp_seconds: number;
    question: string;
    recent_history?: Array<{ role: string; text: string }>;
  }): Promise<import('../types').VideoExplainerItem> => {
    const res = await api.post('/explainer/ask', payload);
    return res.data;
  },
  getHistory: async (moduleId: number): Promise<import('../types').VideoExplainerItem[]> => {
    const res = await api.get(`/explainer/history/${moduleId}`);
    return res.data;
  }
};

export const aiVideoApi = {
  generateScript: async (payload: {
    topic: string;
    description?: string;
    learning_objectives?: string[];
    difficulty?: string;
    target_duration_seconds?: number;
    num_scenes?: number;
  }) => {
    const res = await api.post('/ai-video/generate-script', payload, { timeout: 60000 });
    return res.data;
  },
  createVideoJob: async (payload: {
    topic: string;
    description?: string;
    learning_objectives?: string[];
    difficulty?: string;
    target_duration_seconds?: number;
    course_id?: number;
  }) => {
    const res = await api.post('/ai-video/create', payload, { timeout: 60000 });
    return res.data;
  },
  editVideo: async (videoId: number, payload: {
    title?: string;
    script_text?: string;
    scenes?: any[];
    knowledge_checks?: any[];
  }) => {
    const res = await api.put(`/ai-video/${videoId}/edit`, payload);
    return res.data;
  },
  regenerateScene: async (videoId: number, payload: {
    scene_number: number;
    specific_instruction?: string;
  }) => {
    const res = await api.post(`/ai-video/${videoId}/regenerate-scene`, payload);
    return res.data;
  },
  reviewVideo: async (videoId: number, payload: {
    approved: boolean;
    rejection_reason?: string;
  }) => {
    const res = await api.post(`/ai-video/${videoId}/review`, payload);
    return res.data;
  },
  publishVideo: async (videoId: number, payload: {
    course_id: number;
  }) => {
    const res = await api.post(`/ai-video/${videoId}/publish`, payload);
    return res.data;
  },
  saveModule: async (payload: {
    course_id: number;
    video_payload: any;
  }) => {
    const res = await api.post('/ai-video/save-module', payload);
    return res.data;
  },
  getMyVideos: async () => {
    const res = await api.get('/ai-video/my-videos');
    return res.data;
  },
  getVideoById: async (videoId: number) => {
    const res = await api.get(`/ai-video/${videoId}`);
    return res.data;
  }
};

export const adaptiveApi = {
  sendSnapshot: async (payload: {
    course_id?: number;
    module_id?: number;
    video_pauses?: number;
    video_rewinds?: number;
    video_progress_percentage?: number;
  }) => {
    const res = await api.post('/adaptive/snapshot', payload);
    return res.data;
  },
  getMyProfile: async () => {
    const res = await api.get('/adaptive/profile/me');
    return res.data;
  },
  getStudentProfile: async (studentId: number) => {
    const res = await api.get(`/adaptive/profile/${studentId}`);
    return res.data;
  },
  generateReport: async (payload?: { student_id?: number; course_id?: number }) => {
    const res = await api.post('/adaptive/report/generate', payload || {});
    return res.data;
  },
  getMyReports: async () => {
    const res = await api.get('/adaptive/reports/my');
    return res.data;
  },
  sendSignal: async (payload: {
    course_id?: number;
    module_id?: number;
    signal_type: string;
    concept?: string;
    payload?: any;
    timestamp_seconds?: number;
  }) => {
    const res = await api.post('/adaptive/signal', payload);
    return res.data;
  },
  sendComprehensionFeedback: async (payload: {
    course_id?: number;
    module_id?: number;
    timestamp_seconds?: number;
    feedback_type: string;
    concept?: string;
  }) => {
    const res = await api.post('/adaptive/comprehension-feedback', payload);
    return res.data;
  },
  evaluateAdaptive: async (payload: {
    course_id?: number;
    module_id?: number;
    recent_quiz_score?: number;
    quiz_concept?: string;
    video_replay_count?: number;
    video_section_concept?: string;
    comprehension_confused_count?: number;
    comprehension_concept?: string;
    questions_asked_count?: number;
    question_concept?: string;
    attention_score?: number;
  }) => {
    const res = await api.post('/adaptive/evaluate', payload);
    return res.data;
  },
  getClassAnalytics: async (courseId: number) => {
    const res = await api.get(`/adaptive/class-analytics/${courseId}`);
    return res.data;
  },
  getStudentAnalytics: async (studentId?: number) => {
    const endpoint = studentId ? `/adaptive/student-analytics/${studentId}` : '/adaptive/student-analytics';
    const res = await api.get(endpoint);
    return res.data;
  },
  getClassIntelligence: async (courseId: number) => {
    const res = await api.get(`/adaptive/class-intelligence/${courseId}`);
    return res.data;
  },
  getPlatformAnalytics: async () => {
    const res = await api.get('/admin/platform-analytics');
    return res.data;
  },
  getLearningPath: async (courseId: number, studentId?: number) => {
    const endpoint = studentId ? `/adaptive/learning-path/${courseId}?student_id=${studentId}` : `/adaptive/learning-path/${courseId}`;
    const res = await api.get(endpoint);
    return res.data;
  },
  getCoursePrerequisites: async (courseId: number) => {
    const res = await api.get(`/adaptive/courses/${courseId}/prerequisites`);
    return res.data;
  },
  createCoursePrerequisite: async (courseId: number, payload: {
    concept: string;
    prerequisite_concept: string;
    module_id?: number;
    prerequisite_module_id?: number;
  }) => {
    const res = await api.post(`/adaptive/courses/${courseId}/prerequisites`, payload);
    return res.data;
  },
  deleteCoursePrerequisite: async (courseId: number, prerequisiteId: number) => {
    const res = await api.delete(`/adaptive/courses/${courseId}/prerequisites/${prerequisiteId}`);
    return res.data;
  },
  getRevisionPlan: async (courseId?: number, status?: string) => {
    let url = '/adaptive/revision-plan';
    const params = new URLSearchParams();
    if (courseId) params.append('course_id', courseId.toString());
    if (status) params.append('status_filter', status);
    if (params.toString()) url += `?${params.toString()}`;
    const res = await api.get(url);
    return res.data;
  },
  startRevisionTask: async (taskId: number) => {
    const res = await api.post(`/adaptive/revision-tasks/${taskId}/start`);
    return res.data;
  },
  completeRevisionTask: async (taskId: number) => {
    const res = await api.post(`/adaptive/revision-tasks/${taskId}/complete`);
    return res.data;
  },
  cancelRevisionTask: async (taskId: number) => {
    const res = await api.post(`/adaptive/revision-tasks/${taskId}/cancel`);
    return res.data;
  },
  reassessRevisionTask: async (taskId: number, payload: { score_percentage: number; quiz_id?: number }) => {
    const res = await api.post(`/adaptive/revision-tasks/${taskId}/reassess`, payload);
    return res.data;
  },
  generatePracticeSession: async (payload: {
    course_id: number;
    concept?: string;
    difficulty?: string;
    num_questions?: number;
    module_id?: number;
    revision_task_id?: number;
  }) => {
    const res = await api.post('/adaptive/practice/generate', payload);
    return res.data;
  },
  submitPracticeSession: async (practiceId: number, answers: number[]) => {
    const res = await api.post(`/adaptive/practice/${practiceId}/submit`, { answers });
    return res.data;
  },
  getPracticeHistory: async (courseId?: number, studentId?: number) => {
    let url = '/adaptive/practice/history';
    const params = new URLSearchParams();
    if (courseId) params.append('course_id', courseId.toString());
    if (studentId) params.append('student_id', studentId.toString());
    if (params.toString()) url += `?${params.toString()}`;
    const res = await api.get(url);
    return res.data;
  },
  getInterventionOutcomes: async (courseId: number, concept: string, studentId?: number) => {
    let url = `/adaptive/interventions/outcomes?course_id=${courseId}&concept=${encodeURIComponent(concept)}`;
    if (studentId) url += `&student_id=${studentId}`;
    const res = await api.get(url);
    return res.data;
  },
  getPersonalizationHub: async (courseId?: number, studentId?: number) => {
    let url = '/adaptive/personalization-hub';
    const params = new URLSearchParams();
    if (courseId) params.append('course_id', courseId.toString());
    if (studentId) params.append('student_id', studentId.toString());
    if (params.toString()) url += `?${params.toString()}`;
    const res = await api.get(url);
    return res.data;
  },
  getActiveCheckin: async (courseId: number, moduleId?: number) => {
    const url = moduleId
      ? `/adaptive/interventions/active?course_id=${courseId}&module_id=${moduleId}`
      : `/adaptive/interventions/active?course_id=${courseId}`;
    const res = await api.get(url);
    return res.data;
  },
  evaluateCheckin: async (payload: {
    course_id: number;
    module_id: number;
    webcam_available: boolean;
    attention: number | null;
    is_inactive?: boolean;
    video_replay_count?: number;
    comprehension_confused_count?: number;
    incorrect_answer_count?: number;
    questions_asked_count?: number;
    elapsed_seconds?: number;
    playback_position_seconds?: number;
    video_duration_seconds?: number;
  }) => {
    const res = await api.post('/adaptive/interventions/evaluate', payload);
    return res.data;
  },
  respondCheckin: async (sessionId: string, action: 'accept' | 'dismiss') => {
    const res = await api.post(`/adaptive/interventions/${encodeURIComponent(sessionId)}/respond`, { action });
    return res.data;
  },
  completeCheckin: async (sessionId: string, answers: Array<number | null>) => {
    const res = await api.post(`/adaptive/interventions/${encodeURIComponent(sessionId)}/complete`, { answers });
    return res.data;
  },
  getSupportContent: async (
    sessionId: string,
    actionId?: string,
    playbackPositionSeconds?: number
  ): Promise<AdaptiveSupportContent> => {
    const res = await api.post(`/adaptive/interventions/${encodeURIComponent(sessionId)}/support`, {
      ...(actionId ? { action_id: actionId } : {}),
      ...(playbackPositionSeconds !== undefined ? { playback_position_seconds: playbackPositionSeconds } : {}),
    });
    return res.data;
  },
  recordActionOutcome: async (
    sessionId: string,
    actionId: string,
    outcome: 'completed' | 'dismissed'
  ): Promise<AdaptiveActionOutcomeResponse> => {
    const res = await api.post(`/adaptive/interventions/${encodeURIComponent(sessionId)}/action-outcome`, {
      action_id: actionId,
      outcome,
    });
    return res.data;
  }
};

export interface CalendarEvent {
  id: number;
  student_id: number;
  title: string;
  event_date: string;
  event_time: string;
  description?: string | null;
  reminded_at?: string | null;
  created_at: string;
  updated_at: string;
}

export const adminApi = {
  updateCourseStatus: async (courseId: number, status: 'published' | 'draft' | 'archived') => {
    const res = await api.post(`/admin/courses/${courseId}/status`, { status });
    return res.data;
  },
  getCourseEnrollments: async (courseId: number) => {
    const res = await api.get(`/admin/courses/${courseId}/enrollments`);
    return res.data;
  },
  getAuditLogs: async (params?: { search?: string; action?: string; limit?: number }) => {
    const res = await api.get('/admin/audit-logs', { params });
    return res.data;
  },
};

export const calendarApi = {
  getEvents: async (month?: string): Promise<CalendarEvent[]> => {
    const url = month ? `/calendar/events?month=${encodeURIComponent(month)}` : '/calendar/events';
    const res = await api.get(url);
    return res.data;
  },
  getUpcomingEvents: async (limit = 20): Promise<CalendarEvent[]> => {
    const tzOffsetMinutes = -new Date().getTimezoneOffset();
    const res = await api.get(`/calendar/events/upcoming?limit=${limit}&tz_offset_minutes=${tzOffsetMinutes}`);
    return res.data;
  },
  createEvent: async (payload: {
    title: string;
    event_date: string;
    event_time: string;
    description?: string | null;
  }): Promise<CalendarEvent> => {
    const res = await api.post('/calendar/events', payload);
    return res.data;
  },
  updateEvent: async (
    eventId: number,
    payload: {
      title?: string;
      event_date?: string;
      event_time?: string;
      description?: string | null;
    }
  ): Promise<CalendarEvent> => {
    const res = await api.patch(`/calendar/events/${eventId}`, payload);
    return res.data;
  },
  deleteEvent: async (eventId: number): Promise<{ detail: string }> => {
    const res = await api.delete(`/calendar/events/${eventId}`);
    return res.data;
  },
  getDueReminders: async (): Promise<CalendarEvent[]> => {
    const tzOffsetMinutes = -new Date().getTimezoneOffset();
    const res = await api.get(`/calendar/reminders/due?tz_offset_minutes=${tzOffsetMinutes}`);
    return res.data;
  },
  acknowledgeReminder: async (eventId: number): Promise<CalendarEvent> => {
    const res = await api.post(`/calendar/reminders/${eventId}/acknowledge`);
    return res.data;
  },
};





