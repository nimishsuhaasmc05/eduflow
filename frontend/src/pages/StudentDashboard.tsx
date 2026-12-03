import React, { Suspense, lazy, useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { courseApi, adaptiveApi, buildApiUrl, getStoredToken } from '../services/api';
import { Course, Enrollment } from '../types';
import { CourseCard } from '../components/common/CourseCard';
import { CourseThumbnail } from '../components/common/CourseThumbnail';
import { StatCard } from '../components/common/StatCard';
import { StatePanel } from '../components/common/StatePanel';
import { DepthStage } from '../components/common/MotionPrimitives';
import {
  BlurText,
  CountUp,
  SpotlightCard,
  MagnetButton,
  StaggerGrid,
  StaggerItem,
} from '../components/common/ReactBitsPrimitives';
import { getEducationImageUrl } from '../utils/images';

const KnowledgeCore3D = lazy(() => import('../components/common/KnowledgeCore3D'));
import { 
  Clock, Brain, ArrowRight, Play, Compass, Activity, Cpu, ShieldCheck,
  Video, Link as LinkIcon, AlertCircle, Key, Target, Sparkles, BookOpen, CheckCircle2
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';

interface LiveClassItem {
  id: number;
  title: string;
  teacher_name: string;
  course_title?: string;
  class_code: string;
  join_token: string;
  status: string;
}

export const StudentDashboard: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [courses, setCourses] = useState<Course[]>([]);
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [loading, setLoading] = useState(true);

  // Live Classes State
  const [liveClasses, setLiveClasses] = useState<LiveClassItem[]>([]);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);

  // Adaptive Learning Profile State (Phase 3)
  const [adaptiveProfile, setAdaptiveProfile] = useState<any>(null);

  useEffect(() => {
    document.title = 'EduFlow | Student Dashboard';
    Promise.all([
      courseApi.getCourses(),
      courseApi.getMyEnrollments().catch(() => []),
    ])
      .then(([coursesData, enrollmentsData]) => {
        setCourses(coursesData);
        setEnrollments(enrollmentsData as Enrollment[]);
      })
      .catch(err => console.error("Failed to load student courses:", err))
      .finally(() => setLoading(false));

    fetchLiveClasses();

    adaptiveApi.getMyProfile()
      .then(profile => setAdaptiveProfile(profile))
      .catch(err => console.debug("Adaptive profile load note:", err));
  }, []);

  const fetchLiveClasses = async () => {
    try {
      const token = getStoredToken();
      if (!token) return;
      const res = await fetch(buildApiUrl('/api/v1/live-classes'), {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setLiveClasses(data);
      }
    } catch (e) {
      console.warn('Error fetching live classes for student dashboard:', e);
    }
  };

  const handleJoinByPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinError(null);
    if (!pinInput.trim()) return;

    try {
      const token = getStoredToken();
      let codeOrToken = pinInput.trim();
      if (codeOrToken.includes('/live/')) {
        codeOrToken = codeOrToken.split('/live/')[1].split('/')[0];
      }

      const res = await fetch(buildApiUrl('/api/v1/live-classes/validate-join'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: token ? `Bearer ${token}` : ''
        },
        body: JSON.stringify({ token_or_code: codeOrToken })
      });

      const data = await res.json();
      if (res.ok && data.valid) {
        navigate(`/live/${data.join_token}`);
      } else {
        setPinError(data.error_message || 'Invalid Class Code or Link');
      }
    } catch (err) {
      setPinError('Unable to join live class. Please verify code.');
    }
  };

  const formatLiveClassTitle = (item?: LiveClassItem) => {
    if (!item) return 'Live Classroom Portal';
    const t = item.title?.trim() || '';
    if (t.toLowerCase() === 'ml') return 'Machine Learning Live Masterclass';
    if (t.toLowerCase() === 'ai') return 'Artificial Intelligence Live Workshop';
    return t.length < 4 ? `Live Session: ${t.toUpperCase()}` : t;
  };

  const activeLiveClass = liveClasses.find(c => c.status === 'LIVE') || liveClasses[0];

  const featuredCourse = courses[0];
  const recommendedCourses = courses.length > 1 ? courses.slice(1) : courses;
  const completedCount = enrollments.filter(e => e.is_completed).length;
  const inProgressCount = enrollments.filter(e => !e.is_completed && (e.progress_percentage || 0) > 0).length;
  const notStartedCount = Math.max(0, courses.length - completedCount - inProgressCount);
  const overallProgressPct = enrollments.length > 0
    ? Math.round(enrollments.reduce((acc, e) => acc + (e.progress_percentage || 0), 0) / enrollments.length)
    : 0;
  const featuredEnrollment = featuredCourse
    ? enrollments.find(e => e.course_id === featuredCourse.id)
    : undefined;
  const featuredProgress = Math.round(featuredEnrollment?.progress_percentage ?? 0);

  return (
    <div className="space-y-6 font-sans">
      
      {/* Dimensional Continue-Learning Hero Stage (Light-Blue Visual Identity + 3D Core) */}
      <DepthStage className="rounded-3xl bg-white dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] p-6 md:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6 shadow-sm">
        <div className="space-y-3 max-w-xl">
          <div className="inline-flex items-center space-x-2 px-3 py-1 rounded-full bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] text-[#E76F45] dark:text-[#E6A65D] text-xs font-mono font-bold tracking-wider">
            <Activity className="w-3.5 h-3.5" />
            <span>Opt-In Adaptive Workspace</span>
          </div>

          <BlurText
            as="h1"
            text={`Welcome back, ${user?.full_name?.split(' ')[0] || 'Learner'}`}
            className="font-display text-2xl md:text-4xl font-extrabold text-[#1D2421] dark:text-[#F4EBDD] tracking-tight"
          />
          <p className="text-xs sm:text-sm text-[#5C6660] dark:text-[#F4EBDD]/85 leading-relaxed">
            Pick up right where you left off with Graph RAG tutoring, active check-ins, and optional local-only pacing support.
          </p>

          {featuredCourse && (
            <div className="pt-1 flex flex-wrap items-center gap-3">
              <MagnetButton>
                <Link
                  to={`/course/${featuredCourse.id}`}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white text-xs font-bold shadow-sm transition-all interactive-btn"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>{featuredProgress > 0 ? `Resume (${featuredProgress}%)` : 'Start Learning'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </MagnetButton>
              <span className="text-xs font-mono text-[#5C6660] dark:text-[#A39B8E] truncate max-w-[240px]">
                {featuredCourse.title}
              </span>
            </div>
          )}
        </div>

        {/* Center-Right: Compact 3D Knowledge Core + Continue Learning Queue */}
        <div className="flex flex-col sm:flex-row items-stretch gap-4 shrink-0">
          <div className="hidden xl:flex w-44 h-44 rounded-2xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] overflow-hidden items-center justify-center">
            <Suspense fallback={<div className="font-mono text-[10px] text-[#E76F45] dark:text-[#E6A65D]">3D...</div>}>
              <KnowledgeCore3D palette="oceanic" />
            </Suspense>
          </div>

          <div className="w-full sm:w-72 shrink-0 space-y-2.5">
            <div className="relative w-full h-32 rounded-2xl overflow-hidden border border-[#E2D5C1] dark:border-[#2C312E] shadow-md">
              <CourseThumbnail
                src={featuredCourse ? getEducationImageUrl(featuredCourse.thumbnail_url, featuredCourse.category) : null}
                alt="Active Learning Streak"
                category={featuredCourse?.category || 'Adaptive Learning'}
                className="w-full h-full"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#121413]/90 via-[#121413]/20 to-transparent pointer-events-none" />
              <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between text-[#F4EBDD] text-xs font-mono font-bold">
                <span><CountUp to={user?.streak_days ?? 0} suffix="-Day Learning Streak" /></span>
                {featuredProgress > 0 && <span className="text-[#E6A65D]"><CountUp to={featuredProgress} suffix="%" /></span>}
              </div>
            </div>

            {featuredCourse?.modules && featuredCourse.modules.length > 0 && (
              <div className="rounded-2xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] p-2.5 space-y-1.5">
                <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#5C6660] dark:text-[#A39B8E] px-1">
                  Up Next in Course
                </div>
                {featuredCourse.modules.slice(0, 2).map((mod, idx) => (
                  <Link
                    key={mod.id || idx}
                    to={`/course/${featuredCourse.id}`}
                    className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg hover:bg-white dark:hover:bg-[#1C1F1D] transition-colors text-xs"
                  >
                    <span className="truncate font-medium text-[#1D2421] dark:text-[#F4EBDD]">
                      0{idx + 1}. {mod.title}
                    </span>
                    <span className="text-[10px] font-mono text-[#E76F45] dark:text-[#E6A65D] shrink-0 font-bold">
                      {mod.duration_minutes || 15}m
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>
      </DepthStage>

      {/* Live Online Class Banner & Quick PIN Access */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <SpotlightCard className="lg:col-span-2 bg-[#EFE3D0] dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] rounded-3xl p-6 shadow-sm text-[#1D2421] dark:text-[#F4EBDD]">
          <div className="flex flex-col justify-between space-y-4 h-full">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] text-[#E76F45] dark:text-[#E6A65D] text-xs font-semibold">
                <span className="w-2 h-2 rounded-full bg-[#E76F45] dark:bg-[#E6A65D] animate-pulse" />
                <span>Live Online Classroom Engine</span>
              </div>
              {activeLiveClass && (
                <span className="text-xs font-mono text-[#E76F45] dark:text-[#E6A65D] bg-white dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] px-3 py-1 rounded-xl shadow-sm font-bold">
                  PIN: {activeLiveClass.class_code}
                </span>
              )}
            </div>

            <div className="space-y-1.5">
              <h2 className="font-display text-xl md:text-2xl font-bold text-[#1D2421] dark:text-[#F4EBDD] tracking-tight">
                {formatLiveClassTitle(activeLiveClass)}
              </h2>
              <p className="text-xs text-[#5C6660] dark:text-[#F4EBDD]/85">
                Instructor: <span className="text-[#1D2421] dark:text-[#F4EBDD] font-semibold">{activeLiveClass?.teacher_name || 'Course Instructor'}</span> • Interactive Session Ready
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <span className="text-xs text-[#E76F45] dark:text-[#E6A65D] flex items-center gap-1.5 font-mono font-semibold">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Privacy-First Browser Processing</span>
              </span>

              <MagnetButton>
                <button
                  onClick={() => {
                    if (activeLiveClass) {
                      navigate(`/live/${activeLiveClass.join_token}`);
                    } else {
                      navigate('/live');
                    }
                  }}
                  className="px-5 py-2.5 rounded-full bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white font-extrabold text-xs shadow-sm transition-all flex items-center gap-2 interactive-btn"
                >
                  <Video className="w-4 h-4" />
                  <span>{activeLiveClass ? 'Join Live Class Now' : 'Explore Live Classes'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </MagnetButton>
            </div>
          </div>
        </SpotlightCard>

        {/* Quick Class Code / Link Entry Card */}
        <SpotlightCard className="bg-white dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] rounded-3xl p-6 shadow-sm">
          <div className="flex flex-col justify-between space-y-4 h-full">
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-[#1D2421] dark:text-[#F4EBDD] flex items-center gap-2">
                <Key className="w-4 h-4 text-[#E76F45] dark:text-[#E6A65D]" />
                <span>Join via Class Code / Share Link</span>
              </h3>
              <p className="text-xs text-[#5C6660] dark:text-[#A39B8E]">
                Received a Class Code or shareable link from your instructor?
              </p>
            </div>

            <form onSubmit={handleJoinByPin} className="space-y-3">
              <input
                type="text"
                placeholder="Enter Class Code (e.g. LZ7945M) or Link"
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                className="w-full bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] rounded-xl px-3.5 py-2.5 text-xs font-mono text-[#1D2421] dark:text-[#F4EBDD] placeholder-[#5C6660] focus:outline-none focus:border-[#253B35] dark:focus:border-[#E6A65D] uppercase transition-colors"
              />

              {pinError && (
                <p className="text-xs text-rose-500 flex items-center gap-1 font-semibold">
                  <AlertCircle className="w-3.5 h-3.5" />
                  <span>{pinError}</span>
                </p>
              )}

              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-[#EFE3D0] hover:bg-[#E2D5C1] dark:bg-[#242825] dark:hover:bg-[#2C312E]/60 text-[#1D2421] dark:text-[#F4EBDD] border border-[#E2D5C1] dark:border-[#2C312E] font-bold text-xs transition-colors flex items-center justify-center gap-2 interactive-btn"
              >
                <LinkIcon className="w-3.5 h-3.5 text-[#E76F45] dark:text-[#E6A65D]" />
                <span>Join Class</span>
              </button>
            </form>
          </div>
        </SpotlightCard>
      </div>

      {/* Personalization Hub Feature Card */}
      <SpotlightCard className="bg-white dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] rounded-3xl p-6 hover-lift text-[#1D2421] dark:text-[#F4EBDD] shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#EFE3D0] dark:bg-[#242825] text-[#E76F45] dark:text-[#E6A65D] border border-[#E2D5C1] dark:border-[#2C312E] font-mono text-[10px] font-bold uppercase tracking-wider">
              <Sparkles className="w-3 h-3" />
              <span>Adaptive Personalization Hub</span>
            </div>
            <h2 className="font-display text-lg font-extrabold text-[#1D2421] dark:text-[#F4EBDD]">
              My Learning & Personalization Hub
            </h2>
            <p className="text-xs text-[#5C6660] dark:text-[#F4EBDD]/85 max-w-xl">
              Access your personalized learning paths, spaced revision tasks, and AI practice studio with grounded question generation.
            </p>
          </div>
          <MagnetButton className="self-start md:self-auto">
            <Link
              to="/personalization-hub"
              className="px-5 py-2.5 rounded-full bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white text-xs font-bold transition-all shadow-sm flex items-center justify-center space-x-2"
            >
              <span>Open Personalization Hub</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </MagnetButton>
        </div>
      </SpotlightCard>

      {/* Learning Progress Telemetry */}
      <SpotlightCard className="bg-white dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] rounded-3xl p-6 shadow-sm">
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#E2D5C1] dark:border-[#2C312E] pb-3">
            <h2 className="text-xs font-mono font-bold tracking-wider text-[#1D2421] dark:text-[#F4EBDD] flex items-center space-x-2">
              <Brain className="w-4 h-4 text-[#E76F45] dark:text-[#E6A65D]" />
              <span>Learning Progress Telemetry</span>
            </h2>
            <span className="text-xs font-mono text-[#E76F45] dark:text-[#E6A65D] font-bold">
              <CountUp to={overallProgressPct} suffix="% Overall Complete" />
            </span>
          </div>

          {/* Diagnostic Progress Bar */}
          <div className="space-y-1.5">
            <div className="w-full bg-[#EFE3D0] dark:bg-[#242825] rounded-full h-3 overflow-hidden p-0.5 border border-[#E2D5C1] dark:border-[#2C312E]">
              <div className="bg-gradient-to-r from-[#253B35] dark:from-[#E76F45] to-[#E6A65D] h-full rounded-full transition-all duration-500 smooth-metric" style={{ width: `${overallProgressPct}%` }} />
            </div>
            <div className="flex justify-between text-xs font-mono text-[#5C6660] dark:text-[#A39B8E]">
              <span>0%</span>
              <span className="font-bold text-[#1D2421] dark:text-[#F4EBDD]">
                <CountUp to={overallProgressPct} suffix="% Mastered" />
              </span>
              <span>100%</span>
            </div>
          </div>

          {/* Diagnostic Metrics Grid */}
          <StaggerGrid className="grid grid-cols-2 md:grid-cols-4 gap-3 pt-2">
            <StaggerItem>
              <StatCard label="Total Courses" value={courses.length} tone="slate" />
            </StaggerItem>
            <StaggerItem>
              <StatCard label="Completed" value={completedCount} tone="emerald" />
            </StaggerItem>
            <StaggerItem>
              <StatCard label="In Progress" value={inProgressCount} tone="sky" />
            </StaggerItem>
            <StaggerItem>
              <StatCard label="Not Started" value={notStartedCount} tone="amber" />
            </StaggerItem>
          </StaggerGrid>
        </div>
      </SpotlightCard>

      {/* Featured "Continue Learning" Section */}
      <div className="space-y-3">
        <h2 className="text-xs font-mono font-bold tracking-wider text-[#1D2421] dark:text-[#F4EBDD] flex items-center space-x-2">
          <Play className="w-3.5 h-3.5 text-[#E76F45] dark:text-[#E6A65D]" />
          <span>Continue Learning Workspace</span>
        </h2>

        {loading ? (
          <StatePanel variant="loading" message="Loading your courses..." />
        ) : featuredCourse ? (
          <div className="bg-white dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] rounded-3xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 gap-0 group shadow-sm">
            <div className="lg:col-span-5 relative min-h-[220px] bg-[#121413] overflow-hidden">
              <CourseThumbnail
                src={getEducationImageUrl(featuredCourse.thumbnail_url, featuredCourse.category)}
                alt={featuredCourse.title}
                category={featuredCourse.category}
                className="w-full h-full"
                imgClassName="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#121413]/90 via-transparent to-transparent pointer-events-none" />

              <div className="absolute top-4 left-4 flex items-center space-x-2">
                <span className="px-3 py-1 rounded-xl border border-white/20 bg-[#121413]/80 backdrop-blur-md text-xs font-mono font-bold text-white tracking-wider shadow-sm">
                  {featuredCourse.category}
                </span>
                <span className="px-3 py-1 rounded-xl bg-[#253B35] dark:bg-[#E76F45] text-xs font-mono font-bold text-white shadow-sm">
                  {featuredCourse.difficulty}
                </span>
              </div>
            </div>

            {/* Course Details Content */}
            <div className="lg:col-span-7 p-6 md:p-8 flex flex-col justify-between space-y-4">
              <div className="space-y-2">
                <div className="text-xs font-mono font-bold text-[#E76F45] dark:text-[#E6A65D] flex items-center space-x-1.5">
                  <Clock className="w-3.5 h-3.5" />
                  <span>{featuredCourse.modules?.length || 0} Modules • {featuredProgress}% Complete</span>
                </div>

                <h3 className="font-display text-xl font-extrabold text-[#1D2421] dark:text-[#F4EBDD] group-hover:text-[#E76F45] dark:group-hover:text-[#E6A65D] transition-colors">
                  {featuredCourse.title}
                </h3>
                <p className="text-xs text-[#5C6660] dark:text-[#A39B8E] line-clamp-2 leading-relaxed font-sans">
                  {featuredCourse.description}
                </p>
              </div>

              {/* Progress bar line */}
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs font-mono">
                  <span className="text-[#5C6660] dark:text-[#A39B8E]">Course Progress</span>
                  <span className="text-[#E76F45] dark:text-[#E6A65D] font-bold">{featuredProgress}%</span>
                </div>
                <div className="w-full bg-[#EFE3D0] dark:bg-[#242825] rounded-full h-2.5 overflow-hidden border border-[#E2D5C1] dark:border-[#2C312E] p-0.5">
                  <div className="bg-gradient-to-r from-[#253B35] dark:from-[#E76F45] to-[#E6A65D] h-full rounded-full smooth-metric" style={{ width: `${featuredProgress}%` }} />
                </div>
              </div>

              <div className="pt-2 flex items-center justify-between gap-3">
                <span className="text-xs text-[#5C6660] dark:text-[#A39B8E] font-mono flex items-center space-x-1.5">
                  <Cpu className="w-3.5 h-3.5 text-[#E76F45] dark:text-[#E6A65D]" />
                  <span>Affective Controller Ready</span>
                </span>

                <MagnetButton>
                  <Link
                    to={`/course/${featuredCourse.id}`}
                    className="px-5 py-2.5 rounded-xl bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white font-mono font-bold text-xs tracking-wider transition-all shadow-sm flex items-center space-x-2 interactive-btn hover-lift"
                  >
                    <span>{featuredCourse.is_premium && !featuredCourse.is_enrolled ? 'Unlock Course →' : 'Continue Learning →'}</span>
                  </Link>
                </MagnetButton>
              </div>
            </div>

          </div>
        ) : null}
      </div>

      {/* Adaptive Learning Profile & Concept Mastery Section (Phase 3) */}
      <SpotlightCard className="bg-white dark:bg-[#1C1F1D] rounded-3xl border border-[#E2D5C1] dark:border-[#2C312E] p-6 shadow-sm">
        <div className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center space-x-2.5">
            <div className="p-2 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] text-[#E76F45] dark:text-[#E6A65D]">
              <Target className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h2 className="text-base font-bold text-[#1D2421] dark:text-[#F4EBDD]">
                  My Adaptive Learning Profile
                </h2>
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[10px] font-mono font-bold">
                  MULTI-SIGNAL ACTIVE
                </span>
              </div>
              <p className="text-xs text-[#5C6660] dark:text-[#A39B8E]">
                Dynamically adjusted across quiz accuracy, video interactions, questions asked & comprehension feedback.
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-3 text-xs font-mono">
            <span className="text-[#5C6660] dark:text-[#A39B8E]">Style:</span>
            <span className="px-2.5 py-1 rounded-lg bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] text-[#E76F45] dark:text-[#E6A65D] font-bold">
              {adaptiveProfile?.preferred_explanation_style || 'Balanced'}
            </span>
          </div>
        </div>

        {/* Overall Mastery Bar */}
        <div className="space-y-1.5 p-4 rounded-2xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E]">
          <div className="flex justify-between items-center text-xs font-mono">
            <span className="font-bold text-[#1D2421] dark:text-[#F4EBDD]/85">Composite Mastery Index</span>
            <span className="font-extrabold text-[#E76F45] dark:text-[#E6A65D]">
              <CountUp
                to={
                  adaptiveProfile?.composite_mastery_index !== undefined && adaptiveProfile?.composite_mastery_index !== null
                    ? Math.round(adaptiveProfile.composite_mastery_index * 100)
                    : 0
                }
                suffix="%"
              />
            </span>
          </div>
          <div className="w-full bg-white dark:bg-[#1C1F1D] rounded-full h-2.5 overflow-hidden border border-[#E2D5C1] dark:border-[#2C312E]">
            <div 
              className="bg-gradient-to-r from-[#253B35] dark:from-[#E76F45] to-[#E6A65D] h-full rounded-full transition-all duration-500"
              style={{ width: `${Math.round((adaptiveProfile?.composite_mastery_index ?? 0) * 100)}%` }}
            />
          </div>
          <div className="flex justify-between text-[11px] text-[#5C6660] dark:text-[#A39B8E] font-mono pt-1">
            <span>Cognitive State: <strong className="text-[#1D2421] dark:text-[#F4EBDD]">{adaptiveProfile?.cognitive_load_state || 'NOT_RECORDED'}</strong></span>
            <span>Total Quizzes: <strong className="text-[#1D2421] dark:text-[#F4EBDD]"><CountUp to={adaptiveProfile?.total_quizzes_completed || 0} /></strong></span>
          </div>
        </div>

        {/* Strong & Weak Topics Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Strong Concepts */}
          <div className="p-4 rounded-2xl bg-emerald-50/50 dark:bg-emerald-950/20 border border-emerald-200/60 dark:border-emerald-800/30 space-y-2">
            <div className="flex items-center space-x-1.5 text-xs font-mono font-bold text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="w-4 h-4" />
              <span>Mastered & Strong Topics ({adaptiveProfile?.strong_topics?.length || 0})</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(adaptiveProfile?.strong_topics && adaptiveProfile.strong_topics.length > 0) ? (
                adaptiveProfile.strong_topics.map((t: string, idx: number) => (
                  <span key={idx} className="px-2.5 py-1 rounded-lg bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 text-xs font-mono">
                    ✓ {t}
                  </span>
                ))
              ) : (
                <span className="text-xs text-[#5C6660] dark:text-[#A39B8E] font-sans">No topics marked as mastered yet. Complete quizzes to build mastery.</span>
              )}
            </div>
          </div>

          {/* Weak / Revision Concepts */}
          <div className="p-4 rounded-2xl bg-amber-50/50 dark:bg-amber-950/20 border border-amber-200/60 dark:border-amber-800/30 space-y-2">
            <div className="flex items-center space-x-1.5 text-xs font-mono font-bold text-amber-700 dark:text-amber-400">
              <Sparkles className="w-4 h-4" />
              <span>Topics Needing Revision ({adaptiveProfile?.weak_topics?.length || 0})</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(adaptiveProfile?.weak_topics && adaptiveProfile.weak_topics.length > 0) ? (
                adaptiveProfile.weak_topics.map((t: string, idx: number) => (
                  <span key={idx} className="px-2.5 py-1 rounded-lg bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 text-xs font-mono flex items-center space-x-1">
                    <span>⚡ {t}</span>
                  </span>
                ))
              ) : (
                <span className="text-xs text-emerald-600 dark:text-emerald-400 font-sans">Great job! No weak topics detected at this moment.</span>
              )}
            </div>
          </div>
        </div>

        {/* Recent Adaptations Log */}
        {adaptiveProfile?.adaptation_history && adaptiveProfile.adaptation_history.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-[#E2D5C1] dark:border-[#2C312E]">
            <h4 className="text-xs font-mono font-bold text-[#5C6660] dark:text-[#A39B8E] uppercase tracking-wider">
              Recent Adaptive Interventions
            </h4>
            <div className="space-y-1.5">
              {adaptiveProfile.adaptation_history.slice(-3).map((a: any, i: number) => (
                <div key={i} className="text-xs p-2.5 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] flex items-center justify-between">
                  <span className="font-mono text-[#E76F45] dark:text-[#E6A65D] font-bold capitalize">[{a.decision_type || 'Adaptation'}]</span>
                  <span className="text-[#5C6660] dark:text-[#F4EBDD]/85 truncate max-w-md mx-2">{a.rationale || a.concept}</span>
                  <span className="text-[10px] text-[#5C6660] dark:text-[#A39B8E] font-mono shrink-0">{a.timestamp ? new Date(a.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Recent'}</span>
                </div>
              ))}
            </div>
          </div>
        )}
        </div>
      </SpotlightCard>

      {/* Recommended Catalog Section */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-mono font-bold tracking-wider text-[#1D2421] dark:text-[#F4EBDD] flex items-center space-x-2">
            <Compass className="w-3.5 h-3.5 text-[#E76F45] dark:text-[#E6A65D]" />
            <span>Recommended Course Catalog</span>
          </h2>
          <Link to="/explore" className="text-xs text-[#E76F45] dark:text-[#E6A65D] font-mono font-bold hover:underline">
            View All Courses →
          </Link>
        </div>

        <StaggerGrid className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-6">
          {recommendedCourses.map((c) => (
            <StaggerItem key={c.id}>
              <CourseCard course={c} />
            </StaggerItem>
          ))}
        </StaggerGrid>
      </div>

    </div>
  );
};
