import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { adaptiveApi, calendarApi, CalendarEvent } from '../services/api';
import { 
  BrainCircuit, Compass, Calendar, Sparkles, TrendingUp, CheckCircle2, 
  Lock, AlertCircle, ArrowRight, Play, RefreshCw, Award, ChevronRight,
  BookOpen, HelpCircle, Layers, Check, X, ShieldAlert, Activity, Bell
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { PageHeader } from '../components/common/PageHeader';
import { StatePanel } from '../components/common/StatePanel';
import { KnowledgeSphere3D } from '../components/common/KnowledgeSphere3D';
import { StudentCalendarModal } from '../components/student/StudentCalendarModal';

interface UnifiedRecommendation {
  id: string;
  type: string;
  title: string;
  concept?: string;
  course_id?: number;
  module_id?: number;
  priority: 'urgent' | 'high' | 'medium' | 'low';
  reason: string;
  suggested_action: string;
  action_label: string;
  target_id?: any;
}

interface LearningPathModule {
  module_id: number;
  title: string;
  status: 'completed' | 'in_progress' | 'ready' | 'blocked';
  order: number;
  rationale?: string;
  concepts?: string[];
  unmet_prerequisites?: Array<{
    concept: string;
    prerequisite_concept: string;
    current_mastery: number;
    required_mastery: number;
    status: string;
  }>;
}

interface RevisionTask {
  id: number;
  concept: string;
  priority: 'urgent' | 'high' | 'medium' | 'low';
  scheduled_date: string;
  status: 'pending' | 'in_progress' | 'completed' | 'overdue' | 'cancelled';
  sequence_number: number;
  reason?: string;
  suggested_activity?: string;
  reassessment_score?: number;
}

interface PracticeQuestion {
  id: string;
  question: string;
  options: string[];
  concept: string;
  difficulty: string;
  source_reference?: string;
}

interface PracticeSession {
  practice_id: number;
  concept: string;
  difficulty: string;
  num_questions: number;
  questions: PracticeQuestion[];
}

export const PersonalizationHubPage: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();

  // Selected Course & Data
  const [selectedCourseId, setSelectedCourseId] = useState<number | undefined>(undefined);
  const [hubData, setHubData] = useState<any>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Active View Tab
  const [activeTab, setActiveTab] = useState<'overview' | 'path' | 'revision' | 'practice' | 'outcomes'>('overview');

  // Practice Engine Interactive State
  const [practiceLoading, setPracticeLoading] = useState<boolean>(false);
  const [activePractice, setActivePractice] = useState<PracticeSession | null>(null);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<number, number>>({});
  const [practiceResults, setPracticeResults] = useState<any>(null);
  const [practiceError, setPracticeError] = useState<string | null>(null);

  // Revision Task Action State
  const [taskActionLoading, setTaskActionLoading] = useState<number | null>(null);

  // Personal Calendar & Reminders State
  const [calendarOpen, setCalendarOpen] = useState<boolean>(false);
  const [dueReminders, setDueReminders] = useState<CalendarEvent[]>([]);
  const [acknowledgingId, setAcknowledgingId] = useState<number | null>(null);

  const loadDueReminders = async () => {
    try {
      const due = await calendarApi.getDueReminders();
      setDueReminders(due);
    } catch {
      // Non-blocking: reminder polling should not disrupt the hub
    }
  };

  useEffect(() => {
    loadDueReminders();
    const timer = window.setInterval(loadDueReminders, 60000);
    return () => window.clearInterval(timer);
  }, []);

  const handleAcknowledgeReminder = async (eventId: number) => {
    setAcknowledgingId(eventId);
    try {
      await calendarApi.acknowledgeReminder(eventId);
      setDueReminders((prev) => prev.filter((ev) => ev.id !== eventId));
    } catch {
      // Keep banner visible if acknowledge fails
    } finally {
      setAcknowledgingId(null);
    }
  };

  useEffect(() => {
    document.title = 'EduFlow | Personalization Hub';
    loadHubData(selectedCourseId);
  }, [selectedCourseId]);

  const loadHubData = async (courseId?: number) => {
    setLoading(true);
    setError(null);
    try {
      const data = await adaptiveApi.getPersonalizationHub(courseId);
      setHubData(data);
      if (!selectedCourseId && data.selected_course_id) {
        setSelectedCourseId(data.selected_course_id);
      }
    } catch (err: any) {
      console.error('Failed to load personalization hub:', err);
      setError(err?.response?.data?.detail || 'Unable to load your personalization hub. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  // Handlers for Revision Tasks
  const handleStartTask = async (taskId: number) => {
    setTaskActionLoading(taskId);
    try {
      await adaptiveApi.startRevisionTask(taskId);
      await loadHubData(selectedCourseId);
    } catch (e: any) {
      alert(e?.response?.data?.detail || 'Failed to start revision task');
    } finally {
      setTaskActionLoading(null);
    }
  };

  const handleCompleteTask = async (taskId: number) => {
    setTaskActionLoading(taskId);
    try {
      await adaptiveApi.completeRevisionTask(taskId);
      await loadHubData(selectedCourseId);
    } catch (e: any) {
      alert(e?.response?.data?.detail || 'Failed to complete revision task');
    } finally {
      setTaskActionLoading(null);
    }
  };

  // Handlers for AI Practice Generation & Submission
  const handleGeneratePractice = async (concept?: string, revisionTaskId?: number) => {
    if (!selectedCourseId) return;
    setPracticeLoading(true);
    setPracticeError(null);
    setPracticeResults(null);
    setSelectedAnswers({});
    try {
      const session = await adaptiveApi.generatePracticeSession({
        course_id: selectedCourseId,
        concept,
        revision_task_id: revisionTaskId,
        num_questions: 3
      });
      setActivePractice(session);
      setActiveTab('practice');
    } catch (err: any) {
      const msg = err?.response?.data?.detail || 'Failed to generate practice session. Insufficient grounded course content.';
      setPracticeError(msg);
      setActiveTab('practice');
    } finally {
      setPracticeLoading(false);
    }
  };

  const handleSubmitPractice = async () => {
    if (!activePractice) return;
    const answersArray = activePractice.questions.map((_, idx) => 
      selectedAnswers[idx] !== undefined ? selectedAnswers[idx] : -1
    );

    setPracticeLoading(true);
    try {
      const results = await adaptiveApi.submitPracticeSession(activePractice.practice_id, answersArray);
      setPracticeResults(results);
      // Reload hub data to refresh mastery & outcome updates
      loadHubData(selectedCourseId);
    } catch (err: any) {
      alert(err?.response?.data?.detail || 'Failed to submit practice session.');
    } finally {
      setPracticeLoading(false);
    }
  };

  const handleActionClick = (rec: UnifiedRecommendation) => {
    if (rec.suggested_action === 'start_revision' || rec.suggested_action === 'complete_revision') {
      setActiveTab('revision');
    } else if (rec.suggested_action === 'generate_practice') {
      handleGeneratePractice(rec.concept);
    } else if (rec.suggested_action === 'review_prerequisite' || rec.suggested_action === 'resume_module') {
      if (rec.module_id && rec.course_id) {
        navigate(`/course/${rec.course_id}?module=${rec.module_id}`);
      } else {
        setActiveTab('path');
      }
    }
  };

  const getPriorityBadgeClass = (priority: string) => {
    switch (priority) {
      case 'urgent': return 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/30';
      case 'high': return 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30';
      case 'medium': return 'bg-[#EFE3D0]0/10 text-[#E76F45] dark:text-[#E6A65D] border-[#E76F45]/30';
      default: return 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30';
    }
  };

  if (loading && !hubData) {
    return (
      <div className="space-y-6 font-sans">
        <div className="bg-white dark:bg-[#1C1F1D] rounded-3xl border border-[#E2D5C1]/80 dark:border-[#2C312E] p-8 animate-pulse space-y-4">
          <div className="h-6 bg-[#E2D5C1] dark:bg-[#242825] rounded w-1/3"></div>
          <div className="h-4 bg-[#E2D5C1] dark:bg-[#242825] rounded w-1/2"></div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 animate-pulse">
          <div className="h-48 bg-[#E2D5C1] dark:bg-[#242825] rounded-3xl"></div>
          <div className="h-48 bg-[#E2D5C1] dark:bg-[#242825] rounded-3xl"></div>
          <div className="h-48 bg-[#E2D5C1] dark:bg-[#242825] rounded-3xl"></div>
        </div>
      </div>
    );
  }

  if (error && !hubData) {
    return (
      <StatePanel
        variant="error"
        title="Unable to Load Personalization Hub"
        message={error}
        actionLabel="Retry Connection"
        onAction={() => loadHubData(selectedCourseId)}
        className="max-w-lg mx-auto my-8"
      />
    );
  }

  const recommendations: UnifiedRecommendation[] = hubData?.unified_recommendations || [];
  const learningPath = hubData?.learning_path;
  const revisionPlan = hubData?.revision_plan;
  const practiceHistory = hubData?.practice_history || [];
  const interventionOutcomes = hubData?.intervention_outcomes || [];
  const profile = hubData?.learner_profile || {};
  const courses = hubData?.enrolled_courses || [];

  return (
    <div className="space-y-6 font-sans">
      <PageHeader
        palette="electric"
        kicker="ADAPTIVE INTELLIGENCE • PERSONALIZATION"
        kickerIcon={<BrainCircuit className="w-3.5 h-3.5 text-[#E76F45] dark:text-[#E6A65D]" />}
        title="My Learning & Personalization Hub"
        subtitle="Prerequisite-aware paths, intelligent spaced revision, and grounded AI practice tailored to your demonstrated mastery evidence."
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            {courses.length > 0 && (
              <div className="flex flex-col sm:flex-row items-start sm:items-center gap-2">
                <span className="text-xs font-mono text-[#5C6660] dark:text-[#F4EBDD]/85 font-bold uppercase">Focus Course:</span>
                <select
                  value={selectedCourseId || ''}
                  onChange={(e) => setSelectedCourseId(Number(e.target.value))}
                  className="px-3 py-2 bg-white dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] rounded-xl text-xs font-bold text-[#1D2421] dark:text-[#F4EBDD] focus:outline-none focus:border-[#253B35] dark:focus:border-[#E6A65D]"
                >
                  {courses.map((c: any, idx: number) => (
                    <option key={`hub-course-${c.id}-${idx}`} value={c.id}>{c.title}</option>
                  ))}
                </select>
              </div>
            )}
            <button
              type="button"
              onClick={() => setCalendarOpen(true)}
              aria-label="Open Personal Calendar & Reminders"
              title="Personal Study Calendar & Reminders"
              className="relative inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-[#FAF6EE] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] text-[#253B35] dark:text-[#F4EBDD] hover:border-[#E76F45] hover:bg-[#EFE3D0] dark:hover:bg-[#2C312E] transition-colors shadow-sm"
            >
              <Calendar className="w-4 h-4 text-[#E76F45]" aria-hidden="true" />
              <span className="text-xs font-bold hidden sm:inline">Calendar</span>
              {dueReminders.length > 0 && (
                <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-[#E76F45] text-[#FAF6EE] font-mono text-[10px] font-bold">
                  {dueReminders.length}
                </span>
              )}
            </button>
          </div>
        }
      >
        {/* Embedded Dimensional Knowledge Graph Topology Strip */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center pt-2 border-t border-[#E2D5C1] dark:border-[#2C312E]">
          <div className="lg:col-span-4 h-48 rounded-2xl bg-[#10172A] border border-[#8B5CF6]/30 overflow-hidden">
            <KnowledgeSphere3D primaryRgb="139, 92, 246" secondaryRgb="167, 139, 250" />
          </div>
          <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-4 rounded-2xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E]">
              <div className="font-mono text-[10px] uppercase tracking-wider text-[#E76F45] dark:text-[#E6A65D] mb-1 font-bold">NEXT RECOMMENDATIONS</div>
              <div className="font-display text-2xl font-extrabold text-[#1D2421] dark:text-[#F4EBDD]">{recommendations.length}</div>
              <div className="text-[11px] text-[#5C6660] dark:text-[#A39B8E] mt-1">Adaptive actions queued</div>
            </div>
            <div className="p-4 rounded-2xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E]">
              <div className="font-mono text-[10px] uppercase tracking-wider text-[#E76F45] dark:text-[#E6A65D] mb-1 font-bold">REVISION TASKS</div>
              <div className="font-display text-2xl font-extrabold text-[#1D2421] dark:text-[#F4EBDD]">{revisionPlan?.tasks?.length || 0}</div>
              <div className="text-[11px] text-[#5C6660] dark:text-[#A39B8E] mt-1">Spaced recall checkpoints</div>
            </div>
            <div className="p-4 rounded-2xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E]">
              <div className="font-mono text-[10px] uppercase tracking-wider text-[#E76F45] dark:text-[#E6A65D] mb-1 font-bold">PRACTICE SESSIONS</div>
              <div className="font-display text-2xl font-extrabold text-[#1D2421] dark:text-[#F4EBDD]">{practiceHistory.length}</div>
              <div className="text-[11px] text-[#5C6660] dark:text-[#A39B8E] mt-1">Grounded AI quizzes completed</div>
            </div>
          </div>
        </div>
      </PageHeader>

      {/* ── In-App Calendar Reminder Banner ── */}
      {dueReminders.length > 0 && (
        <div
          role="region"
          aria-label="Due calendar reminders"
          className="rounded-2xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#D9A441] p-4 space-y-2.5 shadow-sm"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#E76F45] shrink-0" aria-hidden="true" />
              <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#253B35] dark:text-[#E6A65D]">
                Study Reminder{dueReminders.length > 1 ? `s (${dueReminders.length})` : ''}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setCalendarOpen(true)}
              className="text-xs font-bold text-[#E76F45] hover:underline"
            >
              Open Calendar
            </button>
          </div>
          <div className="space-y-2">
            {dueReminders.map((ev) => (
              <div
                key={`due-reminder-${ev.id}`}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E]"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-[11px] font-bold text-[#E76F45]">
                      {ev.event_date} • {ev.event_time}
                    </span>
                    <span className="text-xs font-bold text-[#1D2421] dark:text-[#F4EBDD]">
                      {ev.title}
                    </span>
                  </div>
                  {ev.description && (
                    <p className="text-[11px] text-[#5C6660] dark:text-[#A39B8E] mt-0.5">
                      {ev.description}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  disabled={acknowledgingId === ev.id}
                  onClick={() => handleAcknowledgeReminder(ev.id)}
                  className="px-3 py-1.5 rounded-lg bg-[#253B35] hover:bg-[#1D2F2A] text-[#FAF6EE] text-xs font-bold transition-colors shrink-0 disabled:opacity-50"
                >
                  {acknowledgingId === ev.id ? 'Dismissing...' : 'Dismiss'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Navigation Tabs ── */}
      <div className="flex flex-wrap border-b border-[#E2D5C1] dark:border-[#2C312E] gap-1.5 pb-1">
        <button
          onClick={() => setActiveTab('overview')}
          className={`flex items-center space-x-2 px-4 py-2.5 text-xs font-bold rounded-t-xl transition-all border-b-2 whitespace-nowrap ${
            activeTab === 'overview'
              ? 'border-[#253B35] dark:border-[#E6A65D] text-[#E76F45] dark:text-[#E6A65D] bg-[#EFE3D0] dark:bg-[#242825]'
              : 'border-transparent text-[#5C6660] dark:text-[#A39B8E] hover:text-[#1D2421] dark:hover:text-white'
          }`}
        >
          <Sparkles className="w-4 h-4" />
          <span>Unified Recommendations ({recommendations.length})</span>
        </button>
        <button
          onClick={() => setActiveTab('path')}
          className={`flex items-center space-x-2 px-4 py-2.5 text-xs font-bold rounded-t-xl transition-all border-b-2 whitespace-nowrap ${
            activeTab === 'path'
              ? 'border-[#253B35] dark:border-[#E6A65D] text-[#E76F45] dark:text-[#E6A65D] bg-[#EFE3D0] dark:bg-[#242825]'
              : 'border-transparent text-[#5C6660] dark:text-[#A39B8E] hover:text-[#1D2421] dark:hover:text-white'
          }`}
        >
          <Compass className="w-4 h-4" />
          <span>Learning Path</span>
        </button>
        <button
          onClick={() => setActiveTab('revision')}
          className={`flex items-center space-x-2 px-4 py-2.5 text-xs font-bold rounded-t-xl transition-all border-b-2 whitespace-nowrap ${
            activeTab === 'revision'
              ? 'border-[#253B35] dark:border-[#E6A65D] text-[#E76F45] dark:text-[#E6A65D] bg-[#EFE3D0] dark:bg-[#242825]'
              : 'border-transparent text-[#5C6660] dark:text-[#A39B8E] hover:text-[#1D2421] dark:hover:text-white'
          }`}
        >
          <Calendar className="w-4 h-4" />
          <span>Revision Planner ({revisionPlan?.total_tasks || 0})</span>
        </button>
        <button
          onClick={() => setActiveTab('practice')}
          className={`flex items-center space-x-2 px-4 py-2.5 text-xs font-bold rounded-t-xl transition-all border-b-2 whitespace-nowrap ${
            activeTab === 'practice'
              ? 'border-[#253B35] dark:border-[#E6A65D] text-[#E76F45] dark:text-[#E6A65D] bg-[#EFE3D0] dark:bg-[#242825]'
              : 'border-transparent text-[#5C6660] dark:text-[#A39B8E] hover:text-[#1D2421] dark:hover:text-white'
          }`}
        >
          <Layers className="w-4 h-4" />
          <span>AI Practice Studio</span>
        </button>
        <button
          onClick={() => setActiveTab('outcomes')}
          className={`flex items-center space-x-2 px-4 py-2.5 text-xs font-bold rounded-t-xl transition-all border-b-2 whitespace-nowrap ${
            activeTab === 'outcomes'
              ? 'border-[#253B35] dark:border-[#E6A65D] text-[#E76F45] dark:text-[#E6A65D] bg-[#EFE3D0] dark:bg-[#242825]'
              : 'border-transparent text-[#5C6660] dark:text-[#A39B8E] hover:text-[#1D2421] dark:hover:text-white'
          }`}
        >
          <TrendingUp className="w-4 h-4" />
          <span>Learning Outcomes</span>
        </button>
      </div>

      {/* ── TAB 1: OVERVIEW & UNIFIED RECOMMENDATIONS ── */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-extrabold text-[#1D2421] dark:text-[#F4EBDD] flex items-center space-x-2">
              <Sparkles className="w-5 h-5 text-[#E76F45] dark:text-[#E6A65D]" />
              <span>Prioritized Learning Recommendations</span>
            </h2>
            <span className="text-xs text-[#5C6660] dark:text-[#A39B8E] font-mono">Deduplicated & Evidence-Grounded</span>
          </div>

          {recommendations.length === 0 ? (
            <div className="bg-white dark:bg-[#1C1F1D] rounded-2xl border border-[#E2D5C1] dark:border-[#2C312E] p-8 text-center space-y-3">
              <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
              <h3 className="text-sm font-bold text-[#1D2421] dark:text-[#F4EBDD]">All Clear! No Pending Gaps</h3>
              <p className="text-xs text-[#5C6660] dark:text-[#A39B8E] max-w-md mx-auto">
                You are on track with your prerequisites and spaced revision schedule. Continue with your course modules or take an optional challenge.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {recommendations.map((rec) => (
                <div
                  key={rec.id}
                  className="bg-white dark:bg-[#1C1F1D] rounded-2xl border border-[#E2D5C1] dark:border-[#2C312E] p-5 flex flex-col justify-between space-y-4 hover:border-[#E76F45]/60 transition-all shadow-sm"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase border ${getPriorityBadgeClass(rec.priority)}`}>
                        {rec.priority} Priority
                      </span>
                      <span className="text-[11px] font-mono text-[#5C6660] dark:text-[#A39B8E] capitalize">{rec.type.replace('_', ' ')}</span>
                    </div>
                    <h3 className="text-sm font-extrabold text-[#1D2421] dark:text-[#F4EBDD]">{rec.title}</h3>
                    <p className="text-xs text-[#5C6660] dark:text-[#F4EBDD]/85 leading-relaxed">{rec.reason}</p>
                  </div>

                  <button
                    onClick={() => handleActionClick(rec)}
                    className="w-full py-2.5 px-4 bg-[#EFE3D0] hover:bg-[#253B35] dark:bg-[#E76F45] text-[#1D2421] hover:text-white dark:bg-[#242825] dark:hover:bg-[#253B35] dark:bg-[#E76F45] dark:text-[#F4EBDD] border border-[#E2D5C1] dark:border-[#2C312E] text-xs font-bold rounded-xl transition-all flex items-center justify-center space-x-2"
                  >
                    <span>{rec.action_label}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Quick Mastery Digital Twin Snapshot */}
          <div className="bg-white dark:bg-[#1C1F1D] rounded-2xl border border-[#E2D5C1] dark:border-[#2C312E] p-6 space-y-4">
            <h3 className="text-sm font-bold text-[#1D2421] dark:text-[#F4EBDD] flex items-center space-x-2">
              <Activity className="w-4 h-4 text-[#E76F45] dark:text-[#E6A65D]" />
              <span>Demonstrated Concept Mastery Snapshot</span>
            </h3>
            {Object.keys(profile.concept_mastery || {}).length === 0 ? (
              <p className="text-xs text-[#5C6660] dark:text-[#A39B8E] italic">Not enough learning data yet. Complete lessons and quizzes to build your concept profile.</p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                {Object.entries(profile.concept_mastery || {}).map(([c, score]: [string, any]) => {
                  const scoreNum = Number(score);
                  const isMastered = scoreNum >= 75;
                  const isWeak = scoreNum <= 40;
                  return (
                    <div key={c} className="p-3 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] space-y-1">
                      <div className="text-xs font-bold text-[#1D2421] dark:text-[#F4EBDD] capitalize truncate" title={c}>{c}</div>
                      <div className="flex items-center justify-between text-[11px] font-mono">
                        <span className="text-[#5C6660] dark:text-[#A39B8E]">Mastery:</span>
                        <span className={`font-bold ${isMastered ? 'text-emerald-500' : isWeak ? 'text-rose-500' : 'text-[#E76F45] dark:text-[#E6A65D]'}`}>
                          {scoreNum}%
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── TAB 2: PERSONALIZED LEARNING PATH ── */}
      {activeTab === 'path' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-extrabold text-[#1D2421] dark:text-[#F4EBDD]">Prerequisite-Aware Learning Path</h2>
              <p className="text-xs text-[#5C6660] dark:text-[#A39B8E]">Sequential module progression dynamically governed by your concept mastery.</p>
            </div>
            {learning_path_data_summary(learningPath?.summary)}
          </div>

          {!learningPath || !learningPath.learning_path || learningPath.learning_path.length === 0 ? (
            <div className="bg-white dark:bg-[#1C1F1D] rounded-2xl border border-[#E2D5C1] dark:border-[#2C312E] p-8 text-center text-xs text-[#5C6660] dark:text-[#A39B8E]">
              No modules available for this course yet.
            </div>
          ) : (
            <div className="space-y-3">
              {learningPath.learning_path.map((mod: LearningPathModule) => {
                const isBlocked = mod.status === 'blocked';
                const isCompleted = mod.status === 'completed';
                const isReady = mod.status === 'ready' || mod.status === 'in_progress';

                return (
                  <div
                    key={mod.module_id}
                    className={`rounded-2xl border p-5 transition-all flex flex-col md:flex-row md:items-center justify-between gap-4 ${
                      isCompleted 
                        ? 'bg-[#EFE3D0] dark:bg-[#1C1F1D]/70 border-emerald-500/30'
                        : isBlocked
                        ? 'bg-[#EFE3D0]/40 dark:bg-[#1C1F1D]/40 border-rose-500/30 opacity-80'
                        : 'bg-white dark:bg-[#1C1F1D] border-[#D5C5AE] dark:border-[#2C312E] shadow-sm'
                    }`}
                  >
                    <div className="space-y-2 flex-1">
                      <div className="flex items-center space-x-2">
                        <span className="w-6 h-6 rounded-lg bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] text-xs font-mono font-bold flex items-center justify-center">
                          {mod.order}
                        </span>
                        <h3 className="text-sm font-extrabold text-[#1D2421] dark:text-[#F4EBDD]">{mod.title}</h3>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase border ${
                          isCompleted ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30' :
                          isBlocked ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/30' :
                          'bg-[#EFE3D0]0/10 text-[#E76F45] dark:text-[#E6A65D] border-[#E76F45]/30'
                        }`}>
                          {mod.status}
                        </span>
                      </div>
                      
                      {mod.rationale && (
                        <p className="text-xs text-[#5C6660] dark:text-[#F4EBDD]/85">{mod.rationale}</p>
                      )}

                      {/* Display unmet prerequisite details */}
                      {isBlocked && mod.unmet_prerequisites && mod.unmet_prerequisites.length > 0 && (
                        <div className="p-3 rounded-xl bg-rose-500/5 border border-rose-500/20 space-y-1.5">
                          <div className="text-[11px] font-bold text-rose-600 dark:text-rose-400 flex items-center space-x-1">
                            <AlertCircle className="w-3.5 h-3.5" />
                            <span>Unmet Prerequisite Concepts:</span>
                          </div>
                          {mod.unmet_prerequisites.map((unmet, uIdx) => (
                            <div key={uIdx} className="text-xs text-[#5C6660] dark:text-[#A39B8E] flex items-center justify-between font-mono">
                              <span>{unmet.prerequisite_concept}</span>
                              <span className="text-rose-500 font-bold">
                                Current: {Math.round(unmet.current_mastery * 100)}% (Required: {Math.round(unmet.required_mastery * 100)}%)
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div>
                      {isBlocked ? (
                        <div className="flex items-center space-x-2 text-xs font-mono text-rose-500 font-bold">
                          <Lock className="w-4 h-4" />
                          <span>Locked</span>
                        </div>
                      ) : (
                        <button
                          onClick={() => navigate(`/course/${selectedCourseId}?module=${mod.module_id}`)}
                          className="px-4 py-2 bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white text-xs font-bold rounded-xl transition-all flex items-center space-x-2"
                        >
                          <Play className="w-3.5 h-3.5" />
                          <span>{isCompleted ? 'Review Lesson' : 'Open Lesson'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ── TAB 3: SPACED REVISION PLANNER ── */}
      {activeTab === 'revision' && (
        <div className="space-y-6">
          <div className="bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] rounded-2xl p-4 flex items-start space-x-3 text-xs text-[#1D2421] dark:text-[#F4EBDD]">
            <AlertCircle className="w-4 h-4 mt-0.5 text-[#E76F45] dark:text-[#E6A65D] flex-shrink-0" />
            <div>
              <span className="font-bold text-[#1D2421] dark:text-white">Lifecycle Policy:</span> Completing a revision review marks the lesson material completed. Concept mastery is strictly evaluated and updated upon valid reassessment quiz evidence.
            </div>
          </div>

          <div className="flex items-center justify-between flex-wrap gap-2">
            <h2 className="text-base font-extrabold text-[#1D2421] dark:text-[#F4EBDD]">Active Revision Tasks</h2>
            <div className="text-xs font-mono text-[#5C6660] dark:text-[#A39B8E] flex items-center space-x-3">
              <span>Overdue: <strong className="text-rose-500">{revisionPlan?.overdue_count || 0}</strong></span>
              <span>Pending: <strong className="text-[#E76F45] dark:text-[#E6A65D]">{revisionPlan?.pending_count || 0}</strong></span>
              <span>Completed: <strong className="text-emerald-500">{revisionPlan?.completed_count || 0}</strong></span>
            </div>
          </div>

          {!revisionPlan?.tasks || revisionPlan.tasks.length === 0 ? (
            <div className="bg-white dark:bg-[#1C1F1D] rounded-2xl border border-[#E2D5C1] dark:border-[#2C312E] p-8 text-center text-xs text-[#5C6660] dark:text-[#A39B8E]">
              No revision tasks currently scheduled. Keep studying to automatically trigger retention checks!
            </div>
          ) : (
            <div className="space-y-3">
              {revisionPlan.tasks.map((task: RevisionTask) => {
                const isOverdue = task.status === 'overdue';
                const isCompleted = task.status === 'completed';
                const isInProgress = task.status === 'in_progress';

                return (
                  <div
                    key={task.id}
                    className="bg-white dark:bg-[#1C1F1D] rounded-2xl border border-[#E2D5C1] dark:border-[#2C312E] p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
                  >
                    <div className="space-y-1.5 flex-1">
                      <div className="flex items-center space-x-2">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase border ${getPriorityBadgeClass(task.priority)}`}>
                          {task.priority}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase border ${
                          isOverdue ? 'bg-rose-500/10 text-rose-500 border-rose-500/30' :
                          isCompleted ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/30' :
                          'bg-[#EFE3D0]0/10 text-[#E76F45] dark:text-[#E6A65D] border-[#E76F45]/30'
                        }`}>
                          {task.status}
                        </span>
                        <span className="text-xs font-mono text-[#5C6660] dark:text-[#A39B8E]">Seq #{task.sequence_number}</span>
                      </div>
                      <h3 className="text-sm font-extrabold text-[#1D2421] dark:text-[#F4EBDD]">{task.concept}</h3>
                      {task.reason && <p className="text-xs text-[#5C6660] dark:text-[#F4EBDD]/85">{task.reason}</p>}
                      <div className="text-[11px] font-mono text-[#5C6660] dark:text-[#A39B8E]">
                        Scheduled: {new Date(task.scheduled_date).toLocaleDateString()}
                      </div>
                    </div>

                    <div className="flex items-center space-x-2 flex-wrap gap-y-2">
                      {task.status === 'pending' || isOverdue ? (
                        <button
                          disabled={taskActionLoading === task.id}
                          onClick={() => handleStartTask(task.id)}
                          className="px-3.5 py-2 bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white text-xs font-bold rounded-xl transition-all"
                        >
                          Start Review
                        </button>
                      ) : null}

                      {isInProgress ? (
                        <button
                          disabled={taskActionLoading === task.id}
                          onClick={() => handleCompleteTask(task.id)}
                          className="px-3.5 py-2 bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold rounded-xl transition-all"
                        >
                          Mark Reviewed
                        </button>
                      ) : null}

                      {/* Reassessment Action */}
                      <button
                        onClick={() => handleGeneratePractice(task.concept, task.id)}
                        className="px-3.5 py-2 bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white text-xs font-bold rounded-xl transition-all flex items-center space-x-1"
                      >
                        <BrainCircuit className="w-3.5 h-3.5" />
                        <span>Reassess (AI Practice)</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ── TAB 4: PERSONALIZED AI PRACTICE STUDIO ── */}
      {activeTab === 'practice' && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-extrabold text-[#1D2421] dark:text-[#F4EBDD]">AI Adaptive Practice Studio</h2>
              <p className="text-xs text-[#5C6660] dark:text-[#A39B8E]">Grounded in course transcripts and video knowledge with persistent deduplication.</p>
            </div>

            <button
              disabled={practiceLoading}
              onClick={() => handleGeneratePractice()}
              className="px-4 py-2 bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white text-xs font-bold rounded-xl transition-all flex items-center space-x-2 self-start"
            >
              <Sparkles className="w-4 h-4" />
              <span>Generate Gap Practice</span>
            </button>
          </div>

          {practiceError && (
            <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-400 text-xs flex items-center space-x-2">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              <span>{practiceError}</span>
            </div>
          )}

          {/* Active Practice Interactive Session */}
          {activePractice && !practiceResults && (
            <div className="bg-white dark:bg-[#1C1F1D] rounded-3xl border border-[#D5C5AE] dark:border-[#2C312E] p-6 md:p-8 space-y-6 shadow-sm">
              <div className="flex items-center justify-between border-b border-[#E2D5C1] dark:border-[#2C312E] pb-4">
                <div>
                  <div className="text-[11px] font-mono text-[#E76F45] dark:text-[#E6A65D] font-bold uppercase tracking-wider">Active Practice Session</div>
                  <h3 className="text-base font-extrabold text-[#1D2421] dark:text-[#F4EBDD]">Topic: {activePractice.concept}</h3>
                </div>
                <span className="px-3 py-1 rounded-full text-xs font-mono font-bold bg-[#EFE3D0] dark:bg-[#242825] text-[#E76F45] dark:text-[#E6A65D] border border-[#E2D5C1] dark:border-[#2C312E]">
                  {activePractice.difficulty} Tier
                </span>
              </div>

              <div className="space-y-6">
                {activePractice.questions.map((q, qIdx) => (
                  <div key={q.id} className="space-y-3 p-4 rounded-2xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E]">
                    <div className="text-xs font-bold text-[#1D2421] dark:text-[#F4EBDD]">
                      {qIdx + 1}. {q.question}
                    </div>
                    <div className="space-y-2">
                      {q.options.map((opt, optIdx) => (
                        <label
                          key={optIdx}
                          className={`flex items-center space-x-3 p-3 rounded-xl border cursor-pointer text-xs transition-all ${
                            selectedAnswers[qIdx] === optIdx
                              ? 'border-[#253B35] bg-white dark:bg-[#1C1F1D] text-[#1D2421] dark:text-[#F4EBDD] font-bold shadow-sm'
                              : 'border-[#E2D5C1] dark:border-[#2C312E] text-[#1D2421] dark:text-[#F4EBDD]/85 hover:bg-white dark:hover:bg-[#1C1F1D]/70'
                          }`}
                        >
                          <input
                            type="radio"
                            name={`q_${qIdx}`}
                            checked={selectedAnswers[qIdx] === optIdx}
                            onChange={() => setSelectedAnswers(prev => ({ ...prev, [qIdx]: optIdx }))}
                            className="text-[#E76F45] focus:ring-0"
                          />
                          <span>{opt}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              <button
                disabled={practiceLoading}
                onClick={handleSubmitPractice}
                className="w-full py-3 bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white text-xs font-bold rounded-xl transition-all shadow-sm"
              >
                {practiceLoading ? 'Evaluating Submission...' : 'Submit Answers & Update Mastery'}
              </button>
            </div>
          )}

          {/* Practice Submission Feedback & Explanations */}
          {practiceResults && (
            <div className="bg-white dark:bg-[#1C1F1D] rounded-3xl border border-emerald-500/40 p-6 md:p-8 space-y-6 shadow-sm">
              <div className="flex items-center justify-between border-b border-[#E2D5C1] dark:border-[#2C312E] pb-4">
                <div>
                  <div className="text-xs font-mono font-bold text-emerald-500 uppercase">Assessment Results</div>
                  <h3 className="text-lg font-extrabold text-[#1D2421] dark:text-[#F4EBDD]">
                    Score: {practiceResults.score_percentage}% ({practiceResults.correct_answers}/{practiceResults.total_questions} Correct)
                  </h3>
                </div>
                <button
                  onClick={() => { setActivePractice(null); setPracticeResults(null); }}
                  className="px-3 py-1.5 rounded-xl border border-[#E2D5C1] dark:border-[#2C312E] text-xs font-bold hover:bg-[#EFE3D0] dark:hover:bg-[#242825]"
                >
                  Close Session
                </button>
              </div>

              <div className="p-4 rounded-2xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] text-xs text-[#1D2421] dark:text-[#F4EBDD]/85">
                {practiceResults.learning_feedback}
              </div>

              <div className="space-y-4">
                <h4 className="text-xs font-mono uppercase font-bold text-[#5C6660] dark:text-[#A39B8E]">Detailed Explanations:</h4>
                {practiceResults.results?.map((res: any, idx: number) => (
                  <div key={idx} className="p-4 rounded-2xl border border-[#E2D5C1] dark:border-[#2C312E] space-y-2">
                    <div className="flex items-center space-x-2">
                      {res.is_correct ? (
                        <Check className="w-4 h-4 text-emerald-500" />
                      ) : (
                        <X className="w-4 h-4 text-rose-500" />
                      )}
                      <span className="text-xs font-bold text-[#1D2421] dark:text-[#F4EBDD]">{res.question}</span>
                    </div>
                    <div className="text-xs text-[#5C6660] dark:text-[#A39B8E] font-mono">
                      Selected: <strong>{res.options[res.selected_option_index] || 'None'}</strong> | Correct: <strong className="text-emerald-500">{res.options[res.correct_option_index]}</strong>
                    </div>
                    <div className="text-xs text-[#5C6660] dark:text-[#F4EBDD]/85 bg-[#EFE3D0] dark:bg-[#242825] p-3 rounded-xl border border-[#E2D5C1]/60 dark:border-[#2C312E]">
                      <span className="font-bold text-[#E76F45] dark:text-[#E6A65D]">Explanation:</span> {res.explanation}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Practice History Table */}
          <div className="bg-white dark:bg-[#1C1F1D] rounded-2xl border border-[#E2D5C1] dark:border-[#2C312E] p-6 space-y-4">
            <h3 className="text-sm font-bold text-[#1D2421] dark:text-[#F4EBDD] flex items-center space-x-2">
              <Layers className="w-4 h-4 text-[#E76F45] dark:text-[#E6A65D]" />
              <span>Practice History & Attempts</span>
            </h3>
            {practiceHistory.length === 0 ? (
              <div className="text-xs text-[#5C6660] dark:text-[#A39B8E] italic text-center py-4">No previous practice sessions found.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs font-mono">
                  <thead>
                    <tr className="border-b border-[#E2D5C1] dark:border-[#2C312E] text-[#5C6660] dark:text-[#A39B8E] uppercase">
                      <th className="pb-2">Session ID</th>
                      <th className="pb-2">Concept</th>
                      <th className="pb-2">Tier</th>
                      <th className="pb-2">Score</th>
                      <th className="pb-2">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2D5C1] dark:divide-[#2C312E]">
                    {practiceHistory.map((s: any) => (
                      <tr key={s.practice_id} className="py-2">
                        <td className="py-2.5 font-bold">#{s.practice_id}</td>
                        <td className="py-2.5">{s.concept}</td>
                        <td className="py-2.5">{s.difficulty}</td>
                        <td className="py-2.5 font-bold text-[#E76F45] dark:text-[#E6A65D]">{s.score_percentage != null ? `${s.score_percentage}%` : 'Incomplete'}</td>
                        <td className="py-2.5 text-[#5C6660] dark:text-[#A39B8E]">{new Date(s.created_at).toLocaleDateString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── TAB 5: LEARNING IMPROVEMENT & OUTCOMES ── */}
      {activeTab === 'outcomes' && (
        <div className="space-y-6">
          <div className="bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-500/20 rounded-2xl p-4 flex items-start space-x-3 text-xs text-emerald-800 dark:text-emerald-300">
            <Award className="w-4 h-4 mt-0.5 text-emerald-500 flex-shrink-0" />
            <div>
              <span className="font-bold">Evidence Standard:</span> Outcomes strictly compare equivalent pre- and post-intervention assessments on the same concept. We measure learning progress honestly without unfounded causal claims.
            </div>
          </div>

          <h2 className="text-base font-extrabold text-[#1D2421] dark:text-[#F4EBDD]">Intervention Outcome Evaluations</h2>

          {interventionOutcomes.length === 0 ? (
            <div className="bg-white dark:bg-[#1C1F1D] rounded-2xl border border-[#E2D5C1] dark:border-[#2C312E] p-8 text-center text-xs text-[#5C6660] dark:text-[#A39B8E] space-y-2">
              <TrendingUp className="w-8 h-8 text-[#5C6660] mx-auto" />
              <div>Not enough data to evaluate improvement.</div>
              <div className="text-[11px] text-[#5C6660] dark:text-[#A39B8E]">Complete at least two comparable practice sessions or revision reassessments on the same concept to view progress metrics.</div>
            </div>
          ) : (
            <div className="space-y-3">
              {interventionOutcomes.map((item: any) => (
                <div
                  key={item.id}
                  className="bg-white dark:bg-[#1C1F1D] rounded-2xl border border-[#E2D5C1] dark:border-[#2C312E] p-5 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-mono font-bold text-[#E76F45] dark:text-[#E6A65D] uppercase">{item.concept}</span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase border ${
                      item.target_met ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/30' : 'bg-[#FAF6EE]0/10 text-[#5C6660] dark:text-[#A39B8E] border-[#D5C5AE]/40'
                    }`}>
                      {item.target_met ? 'Proficiency Target Met' : 'Reinforcement In Progress'}
                    </span>
                  </div>

                  <p className="text-xs text-[#1D2421] dark:text-[#F4EBDD]/85 font-medium">{item.outcome_summary}</p>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-[#E2D5C1] dark:border-[#2C312E] text-[11px] font-mono">
                    <div>
                      <span className="text-[#5C6660] dark:text-[#A39B8E]">Pre-Score: </span>
                      <strong>{item.pre_score != null ? `${item.pre_score}%` : 'N/A'}</strong>
                    </div>
                    <div>
                      <span className="text-[#5C6660] dark:text-[#A39B8E]">Post-Score: </span>
                      <strong>{item.post_score != null ? `${item.post_score}%` : 'N/A'}</strong>
                    </div>
                    <div>
                      <span className="text-[#5C6660] dark:text-[#A39B8E]">Score Delta: </span>
                      <strong className={Number(item.score_delta) > 0 ? 'text-emerald-500' : 'text-[#5C6660]'}>
                        {item.score_delta != null ? `${item.score_delta > 0 ? '+' : ''}${item.score_delta}%` : 'N/A'}
                      </strong>
                    </div>
                    <div>
                      <span className="text-[#5C6660] dark:text-[#A39B8E]">Date: </span>
                      <span>{new Date(item.evaluated_at).toLocaleDateString()}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <StudentCalendarModal
        isOpen={calendarOpen}
        onClose={() => setCalendarOpen(false)}
        onEventsChanged={loadDueReminders}
      />
    </div>
  );
};

function learning_path_data_summary(summary?: string) {
  if (!summary) return null;
  return (
    <div className="text-xs font-mono text-[#5C6660] hidden sm:block max-w-sm text-right">
      {summary}
    </div>
  );
}
