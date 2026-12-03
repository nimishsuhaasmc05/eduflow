import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { courseApi, aiVideoApi, adaptiveApi, buildApiUrl, getStoredToken, clearStoredToken } from '../services/api';
import { Course } from '../types';
import { CourseCard } from '../components/common/CourseCard';
import { AffectiveHeatmap } from '../components/teacher/AffectiveHeatmap';
import { StudentAnalyticsTable } from '../components/teacher/StudentAnalyticsTable';
import { CourseEditorModal } from '../components/teacher/CourseEditorModal';
import { AIVideoCreatorModal } from '../components/teacher/AIVideoCreatorModal';
import { FinalAssessmentProctoringReport } from '../components/teacher/FinalAssessmentProctoringReport';
import { PageHeader } from '../components/common/PageHeader';
import { StatePanel } from '../components/common/StatePanel';
import {
  BlurText,
  CountUp,
  SpotlightCard,
  MagnetButton,
  StaggerGrid,
  StaggerItem,
} from '../components/common/ReactBitsPrimitives';
import { 
  Plus, Sparkles, BookOpen, Users, BarChart3, Clock, Edit3, Eye, Trash2, 
  CheckCircle, FileEdit, Award, Layers, Search, Filter, AlertTriangle, Video, Play, ChevronRight 
} from 'lucide-react';

export const TeacherDashboard: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [courses, setCourses] = useState<Course[]>([]);
  const [aiVideos, setAiVideos] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeFilter, setActiveFilter] = useState<'all' | 'published' | 'draft'>('all');
  const [selectedCourseForEdit, setSelectedCourseForEdit] = useState<Course | null>(null);
  const [showEditorModal, setShowEditorModal] = useState(false);
  const [courseToDelete, setCourseToDelete] = useState<Course | null>(null);
  const [aiReportGenerated, setAiReportGenerated] = useState(false);
  const [showAIVideoModal, setShowAIVideoModal] = useState(false);
  const [selectedAiVideoId, setSelectedAiVideoId] = useState<number | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [studentDrilldown, setStudentDrilldown] = useState<{ name: string; loading: boolean; error?: string; profile?: any } | null>(null);
  const [classIntelligence, setClassIntelligence] = useState<any>(null);
  const [selectedCourseForIntelligence, setSelectedCourseForIntelligence] = useState<number | null>(null);
  const [intelligenceLoading, setIntelligenceLoading] = useState<boolean>(false);
  // Start Online Class Modal States
  const [showCreateClassModal, setShowCreateClassModal] = useState(false);
  const [classTitle, setClassTitle] = useState('');
  const [classDescription, setClassDescription] = useState('');
  const [createClassLoading, setCreateClassLoading] = useState(false);
  const [createClassError, setCreateClassError] = useState<string | null>(null);

  const handleStartOnlineClass = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateClassError(null);

    const trimmedTitle = classTitle.trim();
    if (!trimmedTitle) {
      setCreateClassError('Class Title is required.');
      return;
    }

    const token = getStoredToken();
    if (!token) {
      setCreateClassError('Your session has expired. Please log in again.');
      setTimeout(() => navigate('/login'), 1500);
      return;
    }

    setCreateClassLoading(true);

    try {
      const res = await fetch(buildApiUrl('/api/v1/live-classes'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          title: trimmedTitle,
          description: classDescription.trim(),
          start_now: true
        })
      });

      if (res.status === 401) {
        clearStoredToken();
        setCreateClassError('Your session has expired. Please log in again.');
        setTimeout(() => navigate('/login'), 1500);
        return;
      }

      if (res.status === 403) {
        setCreateClassError('You do not have permission to start an online class.');
        return;
      }

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.detail || `Unable to create the class. Please try again. (Status ${res.status})`);
      }

      const data = await res.json();
      const roomToken = data.join_token || data.room_id || data.join_code;
      
      setShowCreateClassModal(false);
      navigate(`/live/${roomToken}/room`);
    } catch (err: any) {
      console.error('Start Online Class Error:', err);
      setCreateClassError(err.message || 'Unable to create class. Backend server is unavailable.');
    } finally {
      setCreateClassLoading(false);
    }
  };

  const fetchTeacherCourses = async () => {
    setLoading(true);
    try {
      const data = await courseApi.getCourses({ mine: true });
      setCourses(data);
      if (data && data.length > 0) {
        setSelectedCourseForIntelligence(data[0].id);
        fetchClassIntelligence(data[0].id);
      }
      try {
        const myVideos = await aiVideoApi.getMyVideos();
        setAiVideos(myVideos || []);
      } catch (vErr) {
        console.warn("Could not load AI videos:", vErr);
      }
    } catch (err) {
      console.error("Failed to load courses:", err);
    } finally {
      setLoading(false);
    }
  };

  const fetchClassIntelligence = async (courseId: number) => {
    setIntelligenceLoading(true);
    try {
      const intel = await adaptiveApi.getClassIntelligence(courseId);
      setClassIntelligence(intel);
    } catch (err) {
      console.error("Failed to load class intelligence:", err);
    } finally {
      setIntelligenceLoading(false);
    }
  };

  useEffect(() => {
    document.title = 'EduFlow | Teacher Dashboard';
    fetchTeacherCourses();
  }, []);

  const handleToggleStatus = async (c: Course) => {
    const newStatus = c.status === 'published' ? 'draft' : 'published';
    setActionError(null);
    try {
      await courseApi.updateCourse(c.id, { status: newStatus });
      fetchTeacherCourses();
    } catch (err: any) {
      console.error("Failed to toggle course status:", err);
      setActionError(err?.response?.data?.detail || 'Failed to update course status.');
    }
  };

  const handleDeleteCourseConfirmed = async () => {
    if (!courseToDelete) return;
    setActionError(null);
    try {
      await courseApi.deleteCourse(courseToDelete.id);
      setCourseToDelete(null);
      fetchTeacherCourses();
    } catch (err: any) {
      console.error("Failed to delete course:", err);
      setActionError(err?.response?.data?.detail || 'Failed to delete course.');
      setCourseToDelete(null);
    }
  };

  const filteredCourses = courses.filter((c) => {
    if (activeFilter === 'published') return (c.status || 'published') === 'published';
    if (activeFilter === 'draft') return c.status === 'draft';
    return true;
  });

  const publishedCount = courses.filter(c => (c.status || 'published') === 'published').length;
  const draftCount = courses.filter(c => c.status === 'draft').length;

  return (
    <div className="space-y-8 font-sans min-w-0 overflow-x-hidden">
      
      {/* Header Banner */}
      <PageHeader
        palette="warm"
        kicker="INSTRUCTOR STUDIO • AUTHORING & TELEMETRY"
        kickerIcon={<Sparkles className="w-3.5 h-3.5 text-[#E76F45] dark:text-[#E6A65D]" />}
        title={
          <BlurText
            as="span"
            text={`Good morning, ${
              user?.full_name?.startsWith('Dr.')
                ? user.full_name.split(' ').slice(0, 2).join(' ')
                : user?.full_name?.split(' ')[0] || 'Instructor'
            }`}
          />
        }
        subtitle="Manage your courses, configure final assessments, and monitor opt-in learner pacing signals."
        actions={
          <>
            <MagnetButton>
              <button
                onClick={() => {
                  setClassTitle('');
                  setClassDescription('');
                  setCreateClassError(null);
                  setShowCreateClassModal(true);
                }}
                className="px-4 py-2.5 rounded-full bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white font-bold text-xs transition-all flex items-center space-x-2 shadow-sm interactive-btn"
              >
                <Video className="w-4 h-4" />
                <span>Start Live Class</span>
              </button>
            </MagnetButton>

            <button
              onClick={() => {
                setSelectedAiVideoId(null);
                setShowAIVideoModal(true);
              }}
              className="px-4 py-2.5 rounded-full bg-white dark:bg-[#242825] hover:bg-[#EFE3D0] dark:hover:bg-[#2C312E]/60 text-[#1D2421] dark:text-[#F4EBDD] border border-[#E2D5C1] dark:border-[#2C312E] font-bold text-xs transition-all flex items-center space-x-2 shadow-sm interactive-btn"
            >
              <Sparkles className="w-4 h-4 text-[#E76F45] dark:text-[#E6A65D]" />
              <span>AI Video Creator</span>
            </button>

            <button
              onClick={() => setAiReportGenerated(true)}
              className="px-4 py-2.5 rounded-full bg-[#EFE3D0] dark:bg-[#242825] text-[#E76F45] dark:text-[#E6A65D] border border-[#E2D5C1] dark:border-[#2C312E] hover:bg-[#E2D5C1]/70 dark:hover:bg-[#2C312E]/60 text-xs font-bold flex items-center space-x-1.5 transition-all interactive-btn"
            >
              <Sparkles className="w-4 h-4 text-[#E76F45] dark:text-[#E6A65D]" />
              <span>AI Class Report</span>
            </button>

            <MagnetButton>
              <button
                onClick={() => {
                  setSelectedCourseForEdit(null);
                  setShowEditorModal(true);
                }}
                className="px-4 py-2.5 rounded-full bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white font-bold text-xs transition-all flex items-center space-x-1.5 shadow-sm interactive-btn"
              >
                <Plus className="w-4 h-4 stroke-[2.5]" />
                <span>Create New Course</span>
              </button>
            </MagnetButton>
          </>
        }
      />

      {actionError && (
        <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs font-mono flex items-center justify-between">
          <span>{actionError}</span>
          <button type="button" onClick={() => setActionError(null)} className="font-bold">✕</button>
        </div>
      )}

      {/* Generated AI Digest Alert */}
      {aiReportGenerated && (
        <div className="bg-amber-50 dark:bg-amber-950/30 p-5 rounded-3xl border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 space-y-2 shadow-sm hover-lift">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-extrabold uppercase tracking-wider text-amber-800 dark:text-amber-300 flex items-center space-x-2">
              <Sparkles className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              <span>Class Pedagogical Intelligence Digest</span>
            </h4>
            <button onClick={() => setAiReportGenerated(false)} className="text-xs text-amber-600 dark:text-amber-400 hover:text-amber-900 font-bold">✕</button>
          </div>
          {classIntelligence ? (
            <p className="text-xs text-amber-900 dark:text-amber-300 leading-relaxed">
              <strong>Course Summary:</strong> {classIntelligence.enrolled_count ?? 0} enrolled students, average progress{' '}
              {Math.round(classIntelligence.avg_progress_percentage ?? 0)}%, and{' '}
              {classIntelligence.students_needing_support ?? 0} learners currently flagged for reinforcement.
              {classIntelligence.top_struggling_topics?.length
                ? ` Most common review topics: ${classIntelligence.top_struggling_topics.slice(0, 3).join(', ')}.`
                : ' No critical topic bottlenecks detected yet.'}
            </p>
          ) : (
            <p className="text-xs text-amber-900 dark:text-amber-300 leading-relaxed">
              Select a course with enrolled learners and recorded activity to view its pedagogical intelligence summary.
            </p>
          )}
        </div>
      )}

      {/* Statistics Cards Grid */}
      <StaggerGrid className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
        <StaggerItem>
          <SpotlightCard className="bg-white dark:bg-[#1C1F1D] rounded-2xl p-4 border border-[#E2D5C1] dark:border-[#2C312E] shadow-sm hover-lift h-full">
            <div className="space-y-1">
              <span className="text-[11px] font-bold text-[#5C6660] dark:text-[#A39B8E] uppercase tracking-wider">Total Courses</span>
              <div className="text-2xl font-extrabold text-[#1D2421] dark:text-[#F4EBDD] font-mono"><CountUp to={courses.length} /></div>
              <p className="text-[10px] text-[#5C6660] dark:text-[#A39B8E] font-medium">Authoring Catalog</p>
            </div>
          </SpotlightCard>
        </StaggerItem>

        <StaggerItem>
          <SpotlightCard className="bg-white dark:bg-[#1C1F1D] rounded-2xl p-4 border border-[#E2D5C1] dark:border-[#2C312E] shadow-sm hover-lift h-full">
            <div className="space-y-1">
              <span className="text-[11px] font-bold text-[#5C6660] dark:text-[#A39B8E] uppercase tracking-wider">Published</span>
              <div className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 font-mono"><CountUp to={publishedCount} /></div>
              <p className="text-[10px] text-emerald-700 dark:text-emerald-300 font-medium">Active in Student Hub</p>
            </div>
          </SpotlightCard>
        </StaggerItem>

        <StaggerItem>
          <SpotlightCard className="bg-white dark:bg-[#1C1F1D] rounded-2xl p-4 border border-[#E2D5C1] dark:border-[#2C312E] shadow-sm hover-lift h-full">
            <div className="space-y-1">
              <span className="text-[11px] font-bold text-[#5C6660] dark:text-[#A39B8E] uppercase tracking-wider">Drafts</span>
              <div className="text-2xl font-extrabold text-amber-500 font-mono"><CountUp to={draftCount} /></div>
              <p className="text-[10px] text-amber-700 dark:text-amber-400 font-medium">Under Preparation</p>
            </div>
          </SpotlightCard>
        </StaggerItem>

        <StaggerItem>
          <SpotlightCard className="bg-white dark:bg-[#1C1F1D] rounded-2xl p-4 border border-[#E2D5C1] dark:border-[#2C312E] shadow-sm hover-lift h-full">
            <div className="space-y-1">
              <span className="text-[11px] font-bold text-[#5C6660] dark:text-[#A39B8E] uppercase tracking-wider">Total Students</span>
              <div className="text-2xl font-extrabold text-[#E76F45] dark:text-[#E6A65D] font-mono"><CountUp to={classIntelligence?.total_enrolled ?? 0} /></div>
              <p className="text-[10px] text-[#5C6660] dark:text-[#A39B8E] font-medium">Enrolled Learners</p>
            </div>
          </SpotlightCard>
        </StaggerItem>

        <StaggerItem>
          <SpotlightCard className="bg-white dark:bg-[#1C1F1D] rounded-2xl p-4 border border-[#E2D5C1] dark:border-[#2C312E] shadow-sm hover-lift h-full">
            <div className="space-y-1">
              <span className="text-[11px] font-bold text-[#5C6660] dark:text-[#A39B8E] uppercase tracking-wider">Avg Completion</span>
              <div className="text-2xl font-extrabold text-[#E76F45] dark:text-[#E6A65D] font-mono">
                {classIntelligence?.avg_completion_rate != null ? <CountUp to={Math.round(classIntelligence.avg_completion_rate)} suffix="%" /> : '—'}
              </div>
              <p className="text-[10px] text-[#5C6660] dark:text-[#A39B8E] font-medium">Cohort Progress</p>
            </div>
          </SpotlightCard>
        </StaggerItem>

        <StaggerItem>
          <SpotlightCard className="bg-white dark:bg-[#1C1F1D] rounded-2xl p-4 border border-[#E2D5C1] dark:border-[#2C312E] shadow-sm hover-lift h-full">
            <div className="space-y-1">
              <span className="text-[11px] font-bold text-[#5C6660] dark:text-[#A39B8E] uppercase tracking-wider">Avg Attention</span>
              <div className="text-2xl font-extrabold text-[#B85A3A] dark:text-[#E6A65D] font-mono">
                {classIntelligence?.avg_attention_score != null ? <CountUp to={Math.round(classIntelligence.avg_attention_score)} suffix="%" /> : '—'}
              </div>
              <p className="text-[10px] text-[#5C6660] dark:text-[#A39B8E] font-medium">MediaPipe Telemetry</p>
            </div>
          </SpotlightCard>
        </StaggerItem>
      </StaggerGrid>

      {/* Course Management Section */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E2D5C1] dark:border-[#2C312E] pb-3">
          <h2 className="text-lg font-bold text-[#1D2421] dark:text-[#F4EBDD] flex items-center space-x-2">
            <BookOpen className="w-5 h-5 text-[#E76F45] dark:text-[#E6A65D]" />
            <span>My Authoring Courses</span>
          </h2>

          <div className="flex items-center space-x-2 font-mono text-xs font-bold">
            <button
              onClick={() => setActiveFilter('all')}
              className={`px-3 py-1.5 rounded-xl transition-all interactive-btn ${
                activeFilter === 'all' 
                  ? 'bg-[#253B35] dark:bg-[#E76F45] text-white font-bold shadow-sm' 
                  : 'bg-white dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] text-[#5C6660] dark:text-[#A39B8E] hover:text-[#1D2421] dark:hover:text-[#F4EBDD]'
              }`}
            >
              All ({courses.length})
            </button>
            <button
              onClick={() => setActiveFilter('published')}
              className={`px-3 py-1.5 rounded-xl transition-all interactive-btn ${
                activeFilter === 'published' 
                  ? 'bg-emerald-600 text-white font-bold shadow-sm' 
                  : 'bg-white dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] text-[#5C6660] dark:text-[#A39B8E] hover:text-[#1D2421] dark:hover:text-[#F4EBDD]'
              }`}
            >
              Published ({publishedCount})
            </button>
            <button
              onClick={() => setActiveFilter('draft')}
              className={`px-3 py-1.5 rounded-xl transition-all interactive-btn ${
                activeFilter === 'draft' 
                  ? 'bg-amber-500 text-[#1D2421] font-bold shadow-sm' 
                  : 'bg-white dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] text-[#5C6660] dark:text-[#A39B8E] hover:text-[#1D2421] dark:hover:text-[#F4EBDD]'
              }`}
            >
              Drafts ({draftCount})
            </button>
          </div>
        </div>

        {/* Course Cards Grid */}
        {loading ? (
          <StatePanel variant="loading" message="Loading course catalog..." />
        ) : filteredCourses.length === 0 ? (
          <StatePanel
            variant="empty"
            title="No courses found"
            message='Click "Create New Course" above to author your first curriculum.'
          />
        ) : (
          <StaggerGrid className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-6">
            {filteredCourses.map((c) => (
              <StaggerItem key={c.id}>
                <CourseCard
                  course={c}
                  isTeacher={true}
                  onEdit={(selected) => {
                    setSelectedCourseForEdit(selected);
                    setShowEditorModal(true);
                  }}
                  onToggleStatus={handleToggleStatus}
                  onDelete={(selected) => setCourseToDelete(selected)}
                />
              </StaggerItem>
            ))}
          </StaggerGrid>
        )}
      </div>

      {/* AI Educational Video Studio Section */}
      <div className="space-y-4 pt-4 border-t border-[#E2D5C1] dark:border-[#2C312E]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center space-x-2">
              <span className="w-2.5 h-2.5 rounded-full bg-[#EFE3D0]0 animate-pulse" />
              <h2 className="text-lg font-bold text-[#1D2421] dark:text-[#F4EBDD] flex items-center space-x-2 flex-wrap gap-y-1">
                <span>AI Educational Video Creator Studio</span>
                <span className="px-2.5 py-0.5 rounded-full bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] text-[#E76F45] dark:text-[#E6A65D] text-[10px] font-mono font-bold whitespace-nowrap shrink-0">
                  PHASE 2 READY
                </span>
              </h2>
            </div>
            <p className="text-xs text-[#5C6660] dark:text-[#A39B8E] mt-0.5">
              Generate structured video lessons with scene narration, OpenCV assembly, and WebVTT subtitles.
            </p>
          </div>

          <MagnetButton className="self-start sm:self-center">
            <button
              onClick={() => setShowAIVideoModal(true)}
              className="px-4 py-2 rounded-xl bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white font-extrabold text-xs transition-all shadow-sm flex items-center space-x-1.5 interactive-btn hover-lift"
            >
              <Sparkles className="w-4 h-4 text-[#F4EBDD]" />
              <span>+ Create AI Video Lesson</span>
            </button>
          </MagnetButton>
        </div>

        {aiVideos.length === 0 ? (
          <div className="p-6 rounded-2xl bg-[#EFE3D0] dark:bg-[#242825] border border-dashed border-[#E2D5C1] dark:border-[#2C312E] text-center space-y-2">
            <Video className="w-7 h-7 text-[#E76F45] dark:text-[#E6A65D] mx-auto" />
            <h4 className="text-xs font-bold text-[#1D2421] dark:text-[#F4EBDD]">No AI Video Lessons Created Yet</h4>
            <p className="text-[11px] text-[#5C6660] dark:text-[#A39B8E]">Click "+ Create AI Video Lesson" above to script and assemble your first lesson.</p>
          </div>
        ) : (
          <StaggerGrid className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
            {aiVideos.map((v) => (
              <StaggerItem key={v.id}>
                <SpotlightCard
                  onClick={() => {
                    setSelectedAiVideoId(v.id);
                    setShowAIVideoModal(true);
                  }}
                  className="p-5 rounded-2xl bg-white dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] hover:border-[#E76F45]/60 transition-all cursor-pointer group shadow-sm hover-lift h-full"
                >
                  <div className="flex flex-col justify-between space-y-3 h-full">
                    <div>
                      <div className="flex items-center justify-between text-[11px] font-mono mb-1.5">
                        <span className="text-[#E76F45] dark:text-[#E6A65D] font-bold uppercase">{v.topic}</span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          v.status === 'published' ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30' :
                          v.status === 'approved' ? 'bg-[#EFE3D0]0/15 text-[#E76F45] dark:text-[#E6A65D] border border-[#E76F45]/30' :
                          v.status === 'rejected' ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30' :
                          'bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30'
                        }`}>
                          {v.status}
                        </span>
                      </div>
                      <h4 className="text-sm font-bold text-[#1D2421] dark:text-[#F4EBDD] group-hover:text-[#E76F45] dark:group-hover:text-[#E6A65D] transition-colors line-clamp-1">
                        {v.title}
                      </h4>
                      <p className="text-[11px] text-[#5C6660] dark:text-[#A39B8E] mt-1 line-clamp-2">
                        {v.description || "Interactive structured multimedia video lesson."}
                      </p>
                    </div>

                    <div className="pt-2 border-t border-[#E2D5C1]/60 dark:border-[#2C312E] flex items-center justify-between text-[11px] text-[#5C6660] dark:text-[#A39B8E] font-mono">
                      <span className="flex items-center space-x-1">
                        <Clock className="w-3 h-3 text-[#5C6660]" />
                        <span>{v.total_duration_seconds || 60}s ({v.scenes_count || 4} scenes)</span>
                      </span>
                      <span className="text-[#E76F45] dark:text-[#E6A65D] font-bold group-hover:underline flex items-center space-x-0.5">
                        <span>Review</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </span>
                    </div>
                  </div>
                </SpotlightCard>
              </StaggerItem>
            ))}
          </StaggerGrid>
        )}
      </div>

      {/* Class Telemetry & Heatmap Sections */}
      <div className="space-y-6 pt-4 border-t border-[#E2D5C1] dark:border-[#2C312E]">
        <h2 className="text-lg font-bold text-[#1D2421] dark:text-[#F4EBDD] flex items-center space-x-2">
          <BarChart3 className="w-5 h-5 text-[#E76F45] dark:text-[#E6A65D]" />
          <span>Real-Time Class Affective Analytics</span>
        </h2>
        <AffectiveHeatmap courseId={selectedCourseForIntelligence} />
        <StudentAnalyticsTable
          courseId={selectedCourseForIntelligence}
          onSelectStudent={async (studentId, studentName) => {
            setStudentDrilldown({ name: studentName, loading: true });
            try {
              const profile = await adaptiveApi.getStudentProfile(studentId);
              setStudentDrilldown({ name: studentName, loading: false, profile });
            } catch (err: any) {
              setStudentDrilldown({
                name: studentName,
                loading: false,
                error: err?.response?.data?.detail || 'Unable to load student adaptive profile.',
              });
            }
          }}
        />

        {/* Phase 4 Teacher Class Intelligence & Cohort Confusion Hotspots */}
        <div className="p-6 md:p-8 rounded-3xl bg-white dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] space-y-6 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E2D5C1] dark:border-[#2C312E] pb-4">
            <div>
              <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                <span className="w-2.5 h-2.5 rounded-full bg-[#253B35] dark:bg-[#E76F45] dark:bg-[#E6A65D] animate-pulse" />
                <h3 className="text-base font-bold text-[#1D2421] dark:text-[#F4EBDD]">
                  Teacher Class Intelligence & Pedagogical Recommendations
                </h3>
                <span className="px-2 py-0.5 rounded-full bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] text-[#E76F45] dark:text-[#E6A65D] text-[10px] font-mono font-bold">
                  PHASE 4 COHORT INTEL
                </span>
              </div>
              <p className="text-xs text-[#5C6660] dark:text-[#A39B8E] mt-1">
                Evidence-based confusion hotspot detection, mastery distribution, and student drilldown.
              </p>
            </div>

            {/* Course Selector Dropdown */}
            {courses.length > 0 && (
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-[#5C6660] dark:text-[#A39B8E]">Course:</span>
                <select
                  value={selectedCourseForIntelligence || courses[0].id}
                  onChange={(e) => {
                    const cid = Number(e.target.value);
                    setSelectedCourseForIntelligence(cid);
                    fetchClassIntelligence(cid);
                  }}
                  className="bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] rounded-xl px-3 py-1.5 text-xs font-semibold text-[#1D2421] dark:text-[#F4EBDD] focus:outline-none focus:border-[#253B35] dark:focus:border-[#E6A65D]"
                >
                  {courses.map(c => (
                    <option key={c.id} value={c.id}>{c.title}</option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {intelligenceLoading ? (
            <div className="py-8 text-center text-xs text-[#5C6660] dark:text-[#A39B8E]">
              <Sparkles className="w-6 h-6 text-[#E76F45] dark:text-[#E6A65D] animate-spin mx-auto mb-2" />
              Analyzing cohort mastery and confusion telemetry...
            </div>
          ) : !classIntelligence ? (
            <div className="py-6 text-center text-xs text-[#5C6660] dark:text-[#A39B8E]">
              Select a course above to view class intelligence and confusion analysis.
            </div>
          ) : (
            <div className="space-y-6">
              {/* Cohort Overview Metrics */}
              <StaggerGrid className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <StaggerItem>
                  <SpotlightCard className="p-4 rounded-2xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] h-full">
                    <span className="text-[11px] font-semibold text-[#5C6660] dark:text-[#A39B8E]">Enrolled Students</span>
                    <div className="text-2xl font-extrabold text-[#E76F45] dark:text-[#E6A65D] font-mono mt-0.5">
                      <CountUp to={classIntelligence.total_enrolled ?? 0} />
                    </div>
                    <span className="text-[10px] text-[#5C6660] dark:text-[#A39B8E]">Active participants in course</span>
                  </SpotlightCard>
                </StaggerItem>
                <StaggerItem>
                  <SpotlightCard className="p-4 rounded-2xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] h-full">
                    <span className="text-[11px] font-semibold text-[#5C6660] dark:text-[#A39B8E]">Cohort Completion Rate</span>
                    <div className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 font-mono mt-0.5">
                      <CountUp to={Math.round(classIntelligence.avg_completion_rate ?? 0)} suffix="%" />
                    </div>
                    <span className="text-[10px] text-[#5C6660] dark:text-[#A39B8E]">Average lesson progress</span>
                  </SpotlightCard>
                </StaggerItem>
                <StaggerItem>
                  <SpotlightCard className="p-4 rounded-2xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] h-full">
                    <span className="text-[11px] font-semibold text-[#5C6660] dark:text-[#A39B8E]">Average Quiz Performance</span>
                    <div className="text-2xl font-extrabold text-[#E76F45] dark:text-[#E6A65D] font-mono mt-0.5">
                      {classIntelligence.avg_cohort_quiz_score != null ? (
                        <CountUp to={Math.round(classIntelligence.avg_cohort_quiz_score)} suffix="%" />
                      ) : '—'}
                    </div>
                    <span className="text-[10px] text-[#5C6660] dark:text-[#A39B8E]">Cohort objective mastery</span>
                  </SpotlightCard>
                </StaggerItem>
              </StaggerGrid>

              {/* Class Confusion Hotspots & Teaching Recommendations */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {/* Hotspots */}
                <div className="p-5 rounded-2xl bg-rose-50/40 dark:bg-rose-950/20 border border-rose-200/60 dark:border-rose-900/30 space-y-3">
                  <h4 className="text-xs font-mono font-bold text-rose-700 dark:text-rose-400 uppercase tracking-wider flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4" />
                    <span>Class Confusion Hotspots</span>
                  </h4>
                  {!classIntelligence.class_confusion_hotspots?.length ? (
                    <p className="text-xs text-[#5C6660] dark:text-[#A39B8E] py-3 text-center">
                      No persistent class confusion hotspots detected across this cohort.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {(classIntelligence.class_confusion_hotspots ?? []).map((h: any, idx: number) => (
                        <div key={idx} className="p-3 rounded-xl bg-white dark:bg-[#1C1F1D] border border-rose-200/40 dark:border-rose-900/40 flex items-start justify-between gap-3">
                          <div>
                            <span className="text-xs font-bold text-[#1D2421] dark:text-[#F4EBDD] capitalize">
                              {h.concept}
                            </span>
                            <p className="text-[11px] text-[#5C6660] dark:text-[#F4EBDD]/85 mt-0.5 leading-relaxed">
                              {h.evidence}
                            </p>
                          </div>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase shrink-0 ${
                            h.severity === 'high' ? 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300' : 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
                          }`}>
                            {h.severity}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Evidence-Based Recommendations */}
                <div className="p-5 rounded-2xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] space-y-3">
                  <h4 className="text-xs font-mono font-bold text-[#E76F45] dark:text-[#E6A65D] uppercase tracking-wider flex items-center gap-2">
                    <Sparkles className="w-4 h-4" />
                    <span>Evidence-Based Teaching Suggestions</span>
                  </h4>
                  <div className="space-y-2.5">
                    {classIntelligence.teaching_recommendations?.map((rec: any, idx: number) => (
                      <div key={idx} className="p-3 rounded-xl bg-white dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] flex items-start gap-2.5">
                        <CheckCircle className="w-4 h-4 text-[#E76F45] dark:text-[#E6A65D] shrink-0 mt-0.5" />
                        <div>
                          <span className="text-xs font-bold text-[#1D2421] dark:text-[#F4EBDD] capitalize">
                            {rec.concept} Recommendation
                          </span>
                          <p className="text-[11px] text-[#5C6660] dark:text-[#F4EBDD]/85 mt-0.5">
                            {rec.suggestion}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Enrolled Students Drilldown Table */}
              {classIntelligence.student_roster?.length > 0 && (
                <div className="space-y-3 pt-2">
                  <h4 className="text-xs font-mono font-bold text-[#1D2421] dark:text-[#F4EBDD]/85 uppercase tracking-wider flex items-center gap-2">
                    <Users className="w-4 h-4 text-[#E76F45] dark:text-[#E6A65D]" />
                    <span>Enrolled Student Mastery Roster ({classIntelligence.student_roster.length})</span>
                  </h4>
                  <div className="overflow-x-auto rounded-2xl border border-[#E2D5C1] dark:border-[#2C312E]">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#EFE3D0] dark:bg-[#242825] text-[#5C6660] dark:text-[#A39B8E] font-semibold border-b border-[#E2D5C1] dark:border-[#2C312E]">
                        <tr>
                          <th className="py-2.5 px-4">Student</th>
                          <th className="py-2.5 px-4">Progress</th>
                          <th className="py-2.5 px-4">Avg Quiz</th>
                          <th className="py-2.5 px-4">Strong Concepts</th>
                          <th className="py-2.5 px-4">Weak / Struggling</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2D5C1] dark:divide-[#2C312E]">
                        {classIntelligence.student_roster.map((st: any, idx: number) => (
                          <tr key={idx} className="hover:bg-[#EFE3D0] dark:hover:bg-[#242825]">
                            <td className="py-2.5 px-4 font-bold text-[#1D2421] dark:text-[#F4EBDD]">
                              {st.full_name}
                              <span className="block text-[10px] font-normal text-[#5C6660] dark:text-[#A39B8E]">{st.email}</span>
                            </td>
                            <td className="py-2.5 px-4 font-mono">{st.progress_percentage}%</td>
                            <td className="py-2.5 px-4 font-mono font-bold text-emerald-600 dark:text-emerald-400">
                              {st.avg_quiz_score != null ? `${st.avg_quiz_score}%` : <span className="text-[#5C6660] dark:text-[#A39B8E] font-normal">No attempts</span>}
                            </td>
                            <td className="py-2.5 px-4">
                              {st.strong_topics?.length > 0 ? (
                                <div className="flex flex-wrap gap-1">
                                  {st.strong_topics.map((t: string, i: number) => (
                                    <span key={i} className="px-1.5 py-0.5 rounded text-[10px] bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                                      {t}
                                    </span>
                                  ))}
                                </div>
                              ) : <span className="text-[#5C6660] text-[10px]">-</span>}
                            </td>
                            <td className="py-2.5 px-4">
                              {st.weak_topics?.length > 0 ? (
                                <div className="flex flex-wrap gap-1">
                                  {st.weak_topics.map((t: string, i: number) => (
                                    <span key={i} className="px-1.5 py-0.5 rounded text-[10px] bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 font-semibold">
                                      {t}
                                    </span>
                                  ))}
                                </div>
                              ) : <span className="text-emerald-600 dark:text-emerald-400 text-[10px] font-semibold">Proficient</span>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {selectedCourseForIntelligence &&
        courses.find((c) => c.id === selectedCourseForIntelligence)?.has_final_assessment && (
        <FinalAssessmentProctoringReport courseId={selectedCourseForIntelligence} />
      )}

      {/* Course Editor Modal */}
      {showEditorModal && (
        <CourseEditorModal
          course={selectedCourseForEdit}
          onClose={() => {
            setShowEditorModal(false);
            setSelectedCourseForEdit(null);
          }}
          onSaved={() => {
            fetchTeacherCourses();
          }}
        />
      )}

      {/* Delete Confirmation Modal */}
      {courseToDelete && (
        <div className="fixed inset-0 z-50 bg-[#121413]/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] rounded-3xl p-6 md:p-8 max-w-md w-full space-y-4 shadow-xl">
            <div className="flex items-center space-x-3 text-rose-600">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <h3 className="text-base font-bold text-[#1D2421] dark:text-[#F4EBDD]">Delete Course Confirmation</h3>
            </div>
            <p className="text-xs text-[#5C6660] dark:text-[#A39B8E] leading-relaxed font-sans">
              Are you sure you want to delete <strong>"{courseToDelete.title}"</strong>? This will permanently remove the course, modules, and enrollments from PostgreSQL.
            </p>
            <div className="flex justify-end space-x-3 pt-2">
              <button
                onClick={() => setCourseToDelete(null)}
                className="px-4 py-2 rounded-xl border border-[#E2D5C1] dark:border-[#2C312E] text-xs font-bold text-[#1D2421] dark:text-[#F4EBDD]/85 hover:bg-[#EFE3D0] dark:hover:bg-[#242825] interactive-btn"
              >
                Cancel
              </button>
              <button
                onClick={handleDeleteCourseConfirmed}
                className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold hover:bg-rose-700 shadow-sm interactive-btn"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}
      {showCreateClassModal && (
        <div className="fixed inset-0 z-50 bg-[#121413]/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] rounded-3xl max-w-lg w-full p-6 md:p-8 shadow-2xl space-y-6">
            <div className="flex items-center justify-between border-b border-[#E2D5C1] dark:border-[#2C312E] pb-3">
              <h3 className="text-lg font-bold text-[#1D2421] dark:text-[#F4EBDD] flex items-center gap-2">
                <Video className="w-5 h-5 text-[#E76F45] dark:text-[#E6A65D]" />
                <span>Start Online Class</span>
              </h3>
              <button
                onClick={() => setShowCreateClassModal(false)}
                className="text-[#5C6660] hover:text-[#5C6660] dark:hover:text-[#F4EBDD] text-sm font-semibold"
              >
                ✕
              </button>
            </div>

            {createClassError && (
              <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs font-mono flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{createClassError}</span>
              </div>
            )}

            <form onSubmit={handleStartOnlineClass} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-mono font-bold text-[#1D2421] dark:text-[#F4EBDD]/85 uppercase tracking-wider">
                  Class Title *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Machine Learning Basics & Neural Networks"
                  value={classTitle}
                  onChange={(e) => setClassTitle(e.target.value)}
                  className="w-full bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] rounded-xl px-4 py-3 text-[#1D2421] dark:text-[#F4EBDD] placeholder-[#5C6660] text-xs font-sans focus:outline-none focus:border-[#253B35] dark:focus:border-[#E6A65D] transition-colors"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-mono font-bold text-[#1D2421] dark:text-[#F4EBDD]/85 uppercase tracking-wider">
                  Optional Description
                </label>
                <textarea
                  rows={3}
                  placeholder="Overview of lesson topics, algorithms, or concepts..."
                  value={classDescription}
                  onChange={(e) => setClassDescription(e.target.value)}
                  className="w-full bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] rounded-xl px-4 py-3 text-[#1D2421] dark:text-[#F4EBDD] placeholder-[#5C6660] text-xs font-sans focus:outline-none focus:border-[#253B35] dark:focus:border-[#E6A65D] resize-none transition-colors"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateClassModal(false)}
                  className="px-4 py-2.5 rounded-xl border border-[#E2D5C1] dark:border-[#2C312E] text-[#5C6660] dark:text-[#F4EBDD]/85 text-xs font-bold hover:bg-[#EFE3D0] dark:hover:bg-[#242825] interactive-btn"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createClassLoading}
                  className="px-6 py-2.5 rounded-xl bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white font-mono font-bold text-xs shadow-sm transition-all flex items-center gap-2 interactive-btn hover-lift"
                >
                  {createClassLoading ? 'Starting Class...' : 'Start Now'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* AI Video Creator Modal */}
      <AIVideoCreatorModal
        courses={courses}
        isOpen={showAIVideoModal}
        initialVideoId={selectedAiVideoId}
        onClose={() => {
          setShowAIVideoModal(false);
          setSelectedAiVideoId(null);
        }}
        onCreated={() => fetchTeacherCourses()}
      />

      {/* Student Drilldown Modal */}
      {studentDrilldown && (
        <div className="fixed inset-0 z-50 bg-[#121413]/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] rounded-3xl p-6 max-w-lg w-full space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b border-[#E2D5C1] dark:border-[#2C312E] pb-3">
              <div>
                <h3 className="text-sm font-bold text-[#1D2421] dark:text-[#F4EBDD]">{studentDrilldown.name}</h3>
                <p className="text-[11px] font-mono text-[#5C6660] dark:text-[#A39B8E]">Student Adaptive Telemetry & Mastery Drilldown</p>
              </div>
              <button type="button" onClick={() => setStudentDrilldown(null)} className="text-xs font-bold text-[#5C6660] hover:text-[#1D2421] dark:hover:text-[#F4EBDD]">
                ✕
              </button>
            </div>
            {studentDrilldown.loading ? (
              <p className="text-xs font-mono text-[#5C6660] dark:text-[#A39B8E] py-4">Loading student profile...</p>
            ) : studentDrilldown.error ? (
              <p className="text-xs font-mono text-rose-500 py-4">{studentDrilldown.error}</p>
            ) : studentDrilldown.profile ? (
              <div className="space-y-3 text-xs font-mono">
                <div className="grid grid-cols-2 gap-3">
                  <div className="p-3 rounded-xl bg-[#EFE3D0] dark:bg-[#242825]">
                    <div className="text-[10px] text-[#5C6660] dark:text-[#A39B8E]">MASTERY INDEX</div>
                    <div className="text-lg font-bold text-[#E76F45] dark:text-[#E6A65D]">
                      {Math.round((studentDrilldown.profile.composite_mastery_index ?? 0) * 100)}%
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-[#EFE3D0] dark:bg-[#242825]">
                    <div className="text-[10px] text-[#5C6660] dark:text-[#A39B8E]">COGNITIVE STATE</div>
                    <div className="text-sm font-bold text-[#1D2421] dark:text-[#F4EBDD]">
                      {studentDrilldown.profile.cognitive_load_state || 'NOT_RECORDED'}
                    </div>
                  </div>
                </div>
                {studentDrilldown.profile.adaptive_recommendation && (
                  <p className="font-sans text-[#2D3632] dark:text-[#E5DCCD] leading-relaxed">
                    {studentDrilldown.profile.adaptive_recommendation}
                  </p>
                )}
              </div>
            ) : null}
          </div>
        </div>
      )}

    </div>
  );
};
