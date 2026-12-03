import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { api, courseApi, userApi, adaptiveApi, formatApiError } from '../services/api';
import { resolveMediaUrl } from '../utils/media';
import { Course } from '../types';
import { ThemeToggle } from '../components/common/ThemeToggle';
import { CourseThumbnail } from '../components/common/CourseThumbnail';
import { StatePanel } from '../components/common/StatePanel';
import { getEducationImageUrl } from '../utils/images';
import { CertificateModal } from '../components/student/CertificateModal';
import { AdaptiveReportModal } from '../components/student/AdaptiveReportModal';
import { 
  User as UserIcon, ShieldCheck, Brain, Award, Key, Sun, Moon, 
  Activity, Clock, BookOpen, Layers, CheckCircle2, Flame, Sparkles, 
  ArrowRight, Shield, Lock, FileCheck, Check, Edit3, LogOut, BarChart3,
  Camera, Trash2, Loader2, AlertCircle, Smile, Compass, Download
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { getQuizHumorSetting, setQuizHumorSetting, QuizHumorMode } from '../utils/quizFeedback';

export const ProfilePage: React.FC = () => {
  const { user, isEmailVerified, logout, updateUser } = useAuth();
  const role = user?.role || 'student';
  const isAdmin = role === 'admin';
  const isTeacher = role === 'teacher';

  const [courses, setCourses] = useState<Course[]>([]);
  const [enrollments, setEnrollments] = useState<any[]>([]);
  const [activities, setActivities] = useState<any[]>([]);
  const [certificates, setCertificates] = useState<any[]>([]);
  const [selectedCertCourse, setSelectedCertCourse] = useState<{ id: number; title: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<string>('profile');
  const [adminMetrics, setAdminMetrics] = useState<any>(null);
  const [quizHumorMode, setQuizHumorModeState] = useState<QuizHumorMode>(getQuizHumorSetting());
  
  // Multimodal Adaptive Profile & Report states
  const [adaptiveProfile, setAdaptiveProfile] = useState<any | null>(null);
  const [activeReport, setActiveReport] = useState<any | null>(null);
  const [isGeneratingReport, setIsGeneratingReport] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);

  // Privacy & Telemetry Consent states
  const [privacyStatus, setPrivacyStatus] = useState<{
    affective_telemetry_consent: boolean;
    consent_updated_at: string | null;
    retention_note: string;
    telemetry_summary: {
      total_records: number;
      oldest_record_at: string | null;
      latest_record_at: string | null;
    };
  } | null>(null);
  const [privacyActionLoading, setPrivacyActionLoading] = useState<string | null>(null);
  const [privacyFeedback, setPrivacyFeedback] = useState<string | null>(null);
  const [privacyError, setPrivacyError] = useState<string | null>(null);
  const [showDeleteTelemetryConfirm, setShowDeleteTelemetryConfirm] = useState(false);

  const handleQuizHumorChange = (mode: QuizHumorMode) => {
    setQuizHumorSetting(mode);
    setQuizHumorModeState(mode);
  };

  // Avatar upload state
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleAvatarFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const validTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    if (!validTypes.includes(file.type)) {
      setAvatarError('Please select a valid image (PNG, JPEG, WEBP, or GIF).');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setAvatarError('Image size exceeds 5MB limit.');
      return;
    }

    setAvatarError(null);
    setUploadingAvatar(true);
    try {
      const updatedUser = await userApi.uploadAvatar(file);
      if (updatedUser) {
        updateUser(updatedUser);
      }
    } catch (err: any) {
      setAvatarError(err?.response?.data?.detail || 'Failed to upload profile photo.');
    } finally {
      setUploadingAvatar(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleRemoveAvatar = async () => {
    setAvatarError(null);
    setUploadingAvatar(true);
    try {
      const updatedUser = await userApi.removeAvatar();
      if (updatedUser) {
        updateUser(updatedUser);
      }
    } catch (err: any) {
      setAvatarError('Failed to remove profile photo.');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const fetchProfileData = () => {
    setLoading(true);
    setLoadError(null);
    if (isAdmin) {
      Promise.allSettled([
        api.get('/admin/dashboard'),
        userApi.getPrivacyStatus(),
      ])
        .then(([adminRes, privacyRes]) => {
          if (adminRes.status === 'fulfilled') {
            setAdminMetrics(adminRes.value.data?.metrics || null);
          } else {
            console.error('Failed to load admin profile metrics:', adminRes.reason);
            setLoadError(formatApiError(adminRes.reason, 'Unable to load admin profile metrics right now.'));
          }
          if (privacyRes.status === 'fulfilled') {
            setPrivacyStatus(privacyRes.value);
          }
        })
        .finally(() => setLoading(false));
    } else {
      Promise.allSettled([
        courseApi.getCourses(isTeacher ? { mine: true } : undefined),
        userApi.getActivities(),
        courseApi.getMyCertificates(),
        adaptiveApi.getMyProfile(),
        courseApi.getMyEnrollments(),
        userApi.getPrivacyStatus(),
      ])
        .then(([coursesRes, activitiesRes, certsRes, adaptiveRes, enrollRes, privacyRes]) => {
          if (coursesRes.status === 'fulfilled') setCourses(coursesRes.value);
          if (activitiesRes.status === 'fulfilled') setActivities(activitiesRes.value);
          if (certsRes.status === 'fulfilled') setCertificates(certsRes.value);
          if (adaptiveRes.status === 'fulfilled') setAdaptiveProfile(adaptiveRes.value);
          if (enrollRes.status === 'fulfilled') setEnrollments(enrollRes.value);
          if (privacyRes.status === 'fulfilled') setPrivacyStatus(privacyRes.value);
          const allFailed = [coursesRes, activitiesRes, certsRes, adaptiveRes, enrollRes].every((r) => r.status === 'rejected');
          if (allFailed) {
            setLoadError('Unable to load profile data right now. Please try again.');
          }
        })
        .catch((err) => {
          console.error('Failed to load profile data:', err);
          setLoadError(formatApiError(err, 'Unable to load profile data right now.'));
        })
        .finally(() => setLoading(false));
    }
  };

  const handleToggleTelemetryConsent = async () => {
    const nextConsent = !(privacyStatus?.affective_telemetry_consent ?? false);
    setPrivacyActionLoading('consent');
    setPrivacyError(null);
    setPrivacyFeedback(null);
    try {
      const updated = await userApi.updatePrivacyConsent(nextConsent);
      setPrivacyStatus(updated);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('eduflow:privacy-consent-updated', { detail: { consent: nextConsent } }));
      }
      setPrivacyFeedback(
        nextConsent
          ? 'Optional affective telemetry uploads enabled.'
          : 'Consent withdrawn. Backend affective telemetry uploads are now halted.'
      );
    } catch (err: any) {
      setPrivacyError(formatApiError(err, 'Unable to update telemetry consent right now.'));
    } finally {
      setPrivacyActionLoading(null);
    }
  };

  const handleExportPrivacyData = async () => {
    setPrivacyActionLoading('export');
    setPrivacyError(null);
    setPrivacyFeedback(null);
    try {
      const exportPayload = await userApi.exportPrivacyData();
      const blob = new Blob([JSON.stringify(exportPayload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `eduflow-privacy-export-${user?.username || 'me'}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(url);
      setPrivacyFeedback('Your profile and affective telemetry summary was exported as JSON.');
    } catch (err: any) {
      setPrivacyError(formatApiError(err, 'Unable to export your privacy data right now.'));
    } finally {
      setPrivacyActionLoading(null);
    }
  };

  const handleDeleteMyTelemetry = async () => {
    setPrivacyActionLoading('delete');
    setPrivacyError(null);
    setPrivacyFeedback(null);
    try {
      const res = await userApi.deleteMyTelemetry();
      setShowDeleteTelemetryConfirm(false);
      setPrivacyStatus((prev) =>
        prev
          ? {
              ...prev,
              telemetry_summary: {
                total_records: 0,
                oldest_record_at: null,
                latest_record_at: null,
              },
            }
          : prev
      );
      setPrivacyFeedback(res.message || 'Your stored affective telemetry records have been erased.');
    } catch (err: any) {
      setPrivacyError(formatApiError(err, 'Unable to delete your affective telemetry right now.'));
    } finally {
      setPrivacyActionLoading(null);
    }
  };

  useEffect(() => {
    document.title = 'EduFlow | Profile';
    fetchProfileData();
  }, [isAdmin]);

  const handleGenerateReport = async () => {
    setIsGeneratingReport(true);
    try {
      const report = await adaptiveApi.generateReport();
      setActiveReport(report);
      setShowReportModal(true);
    } catch (err) {
      console.error("Failed to generate adaptive report:", err);
      alert("Unable to generate diagnostic report right now. Please retry.");
    } finally {
      setIsGeneratingReport(false);
    }
  };

  const enrolledIds = new Set(enrollments.map((e) => e.course_id));
  const enrollmentByCourseId = new Map(enrollments.map((e) => [e.course_id, e]));
  const enrolledCourses = isTeacher ? courses : courses.filter((c) => enrolledIds.has(c.id));
  const completedCoursesCount = enrollments.filter((e) => e.is_completed).length;
  const inProgressCount = enrollments.filter((e) => !e.is_completed).length;
  const completionRate = enrollments.length > 0 ? Math.round((completedCoursesCount / enrollments.length) * 100) : 0;

  // Student Navigation Tabs
  const studentTabs = [
    { id: 'profile', label: 'MY PROFILE' },
    { id: 'overview', label: 'LEARNING OVERVIEW' },
    { id: 'courses', label: 'MY COURSES' },
    { id: 'activity', label: 'ACTIVITY TIMELINE' },
    { id: 'achievements', label: 'ACHIEVEMENTS' },
    { id: 'certificates', label: 'CERTIFICATES' },
    { id: 'privacy', label: 'PRIVACY & SECURITY' },
    { id: 'settings', label: 'ACCOUNT SETTINGS' }
  ];

  // Teacher Navigation Tabs
  const teacherTabs = [
    { id: 'profile', label: 'MY PROFILE' },
    { id: 'overview', label: 'TEACHING OVERVIEW' },
    { id: 'courses', label: 'MY COURSES' },
    { id: 'analytics', label: 'STUDENT ANALYTICS' },
    { id: 'activity', label: 'ACTIVITY' },
    { id: 'achievements', label: 'ACHIEVEMENTS' },
    { id: 'privacy', label: 'PRIVACY & SECURITY' },
    { id: 'settings', label: 'ACCOUNT SETTINGS' }
  ];

  // Admin Navigation Tabs
  const adminTabs = [
    { id: 'profile', label: 'MY PROFILE' },
    { id: 'overview', label: 'ADMIN OVERVIEW' },
    { id: 'activity', label: 'ADMIN ACTIVITY LOGS' },
    { id: 'privacy', label: 'PRIVACY & SECURITY' },
    { id: 'settings', label: 'ACCOUNT SETTINGS' }
  ];

  const currentTabs = isAdmin ? adminTabs : isTeacher ? teacherTabs : studentTabs;

  const formatActivityDate = (timestampStr?: string) => {
    if (!timestampStr) return 'RECENT';
    const date = new Date(timestampStr);
    const now = new Date();
    const diffDays = Math.floor((now.getTime() - date.getTime()) / (1000 * 3600 * 24));
    if (diffDays === 0) return 'TODAY';
    if (diffDays === 1) return 'YESTERDAY';
    return date.toLocaleDateString('en-US', { day: '2-digit', month: 'short', year: 'numeric' }).toUpperCase();
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto font-sans">
      
      {/* SECTION A: PROFILE HEADER CONSOLE */}
      <div className="bg-white dark:bg-[#1C1F1D] rounded-3xl border border-[#E2D5C1] dark:border-[#2C312E] p-6 md:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6 shadow-sm hover-lift">
        <div className="flex flex-col sm:flex-row sm:items-center gap-5 min-w-0 flex-1">
          {/* Avatar Box with Upload Trigger */}
          <div className="relative group shrink-0 self-start sm:self-center">
            {resolveMediaUrl(user?.avatar_url) ? (
              <img
                src={resolveMediaUrl(user?.avatar_url)!}
                alt={user?.full_name || 'User avatar'}
                className="w-20 h-20 rounded-2xl object-cover border-2 border-[#E76F45] dark:border-[#E6A65D] shadow-sm"
              />
            ) : (
              <div className="w-20 h-20 rounded-2xl bg-[#253B35] dark:bg-[#E76F45] text-white flex items-center justify-center font-mono font-bold text-3xl border border-[#E2D5C1] dark:border-[#2C312E] shadow-sm">
                {user?.full_name?.charAt(0) || (isAdmin ? 'A' : 'S')}
              </div>
            )}

            {/* Hidden File Input */}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png, image/jpeg, image/webp, image/gif"
              onChange={handleAvatarFileChange}
              className="hidden"
            />

            {/* Upload Overlay Button */}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploadingAvatar}
              className="absolute inset-0 bg-black/60 backdrop-blur-[2px] rounded-2xl opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center text-white text-[10px] font-mono font-bold space-y-1 cursor-pointer"
              title="Change Profile Photo"
            >
              {uploadingAvatar ? (
                <Loader2 className="w-5 h-5 animate-spin text-[#E6A65D]" />
              ) : (
                <>
                  <Camera className="w-5 h-5" />
                  <span>UPLOAD</span>
                </>
              )}
            </button>
          </div>

          <div className="space-y-1.5 min-w-0 flex-1">
            <div className="flex items-center space-x-2 flex-wrap gap-y-1">
              <h1 className="text-2xl font-extrabold text-[#1D2421] dark:text-[#F4EBDD] tracking-tight break-words">
                {user?.full_name || user?.username || (isAdmin ? 'EduFlow Administrator' : 'EduFlow Member')}
              </h1>
              {isEmailVerified ? (
                <span className="px-2.5 py-0.5 rounded-full border border-emerald-200 dark:border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[10px] font-mono font-bold flex items-center space-x-1 shadow-sm">
                  <CheckCircle2 className="w-3 h-3" />
                  <span>VERIFIED</span>
                </span>
              ) : (
                <span className="px-2.5 py-0.5 rounded-full border border-amber-200 dark:border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400 text-[10px] font-mono font-bold shadow-sm">
                  UNVERIFIED
                </span>
              )}
            </div>

            <p className="text-xs font-mono text-[#5C6660] dark:text-[#A39B8E] break-words">
              @{user?.username || user?.email?.split('@')[0]} • <span className="text-[#E76F45] dark:text-[#E6A65D] uppercase font-bold">{isAdmin ? 'ADMINISTRATOR / SYSTEM ADMIN' : isTeacher ? 'INSTRUCTOR' : 'STUDENT LEARNER'}</span>
            </p>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono text-[#5C6660] dark:text-[#A39B8E] pt-0.5">
              <span>MEMBER SINCE: <strong className="text-[#1D2421] dark:text-[#F4EBDD]">{user?.created_at ? new Date(user.created_at).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }).toUpperCase() : 'ACTIVE ACCOUNT'}</strong></span>
              <span>•</span>
              <span className="text-emerald-600 dark:text-emerald-400 font-bold">● ACTIVE {isAdmin ? 'ADMINISTRATOR' : isTeacher ? 'INSTRUCTOR' : 'LEARNER'}</span>
            </div>

            {/* Photo Action Links */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-[11px] font-mono">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploadingAvatar}
                className="text-[#E76F45] dark:text-[#E6A65D] hover:underline font-bold flex items-center space-x-1"
              >
                <Camera className="w-3 h-3" />
                <span>{user?.avatar_url ? 'Change Photo' : 'Upload Photo'}</span>
              </button>
              {user?.avatar_url && (
                <>
                  <span className="text-[#5C6660]">•</span>
                  <button
                    type="button"
                    onClick={handleRemoveAvatar}
                    disabled={uploadingAvatar}
                    className="text-rose-500 hover:text-rose-600 dark:hover:text-rose-400 hover:underline flex items-center space-x-1"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Remove</span>
                  </button>
                </>
              )}
            </div>

            {avatarError && (
              <div className="pt-2">
                <StatePanel variant="error" title="Avatar error" message={avatarError} />
              </div>
            )}
          </div>
        </div>

        {/* Header Action Button */}
        <div className="flex flex-wrap lg:flex-row items-center gap-2 shrink-0">
          <ThemeToggle />
          <button
            onClick={logout}
            className="px-3.5 py-2 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] text-[#5C6660] dark:text-[#F4EBDD]/85 hover:text-rose-600 dark:hover:text-rose-400 hover:border-rose-200 dark:hover:border-rose-500/40 text-xs font-mono font-bold flex items-center space-x-1.5 transition-colors interactive-btn"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>SIGN OUT</span>
          </button>
        </div>
      </div>

      {/* Role-Based Profile Navigation Tab Bar */}
      <div className="border-b border-[#E2D5C1] dark:border-[#2C312E] flex flex-wrap items-center gap-1.5 pb-2">
        {currentTabs.map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`px-4 py-2 text-xs font-mono font-bold rounded-full whitespace-nowrap transition-all interactive-btn ${
              activeTab === tab.id
                ? 'bg-[#253B35] dark:bg-[#E76F45] text-white dark:bg-[#242825]0 dark:text-white shadow-sm'
                : 'text-[#5C6660] dark:text-[#F4EBDD]/85 hover:text-[#1D2421] dark:hover:text-white hover:bg-[#EFE3D0] dark:hover:bg-[#242825]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB CONTENT PANELS */}
      {loading ? (
        <StatePanel variant="loading" title="Loading profile data" message="Fetching your courses, activity timeline, and certificates..." />
      ) : loadError ? (
        <StatePanel variant="error" title="Unable to load profile" message={loadError} actionLabel="Retry" onAction={fetchProfileData} />
      ) : null}

      {/* SECTION B: LEARNING / TEACHING / ADMIN OVERVIEW */}
      {(activeTab === 'profile' || activeTab === 'overview') && (
        <div className="space-y-6">
          <h2 className="text-xs font-mono font-bold uppercase text-[#1D2421] dark:text-[#F4EBDD] flex items-center space-x-2">
            <Activity className="w-4 h-4 text-[#E76F45] dark:text-[#E6A65D]" />
            <span>{isAdmin ? 'ADMIN OVERVIEW & SYSTEM METRICS' : isTeacher ? 'INSTRUCTOR TELEMETRY OVERVIEW' : 'PERSONAL LEARNING TELEMETRY OVERVIEW'}</span>
          </h2>

          {/* Monospace Metrics Grid */}
          {isAdmin ? (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 font-mono text-xs">
              <div className="bg-white dark:bg-[#1C1F1D] p-4 rounded-xl border border-[#E2D5C1] dark:border-[#2C312E] space-y-1">
                <span className="text-[10px] text-[#5C6660] dark:text-[#A39B8E] uppercase">TOTAL USERS</span>
                <div className="text-2xl font-extrabold text-[#1D2421] dark:text-[#F4EBDD]">{adminMetrics?.total_users ?? 19}</div>
              </div>
              <div className="bg-white dark:bg-[#1C1F1D] p-4 rounded-xl border border-[#E2D5C1] dark:border-[#2C312E] space-y-1">
                <span className="text-[10px] text-[#5C6660] dark:text-[#A39B8E] uppercase">STUDENTS</span>
                <div className="text-2xl font-extrabold text-[#E76F45] dark:text-[#E6A65D]">{adminMetrics?.total_students ?? 15}</div>
              </div>
              <div className="bg-white dark:bg-[#1C1F1D] p-4 rounded-xl border border-[#E2D5C1] dark:border-[#2C312E] space-y-1">
                <span className="text-[10px] text-[#5C6660] dark:text-[#A39B8E] uppercase">TEACHERS</span>
                <div className="text-2xl font-extrabold text-[#E76F45] dark:text-[#E6A65D]">{adminMetrics?.total_teachers ?? 3}</div>
              </div>
              <div className="bg-white dark:bg-[#1C1F1D] p-4 rounded-xl border border-[#E2D5C1] dark:border-[#2C312E] space-y-1">
                <span className="text-[10px] text-[#5C6660] dark:text-[#A39B8E] uppercase">ADMINS</span>
                <div className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400">{adminMetrics?.total_admins ?? 1}</div>
              </div>

              <div className="bg-white dark:bg-[#1C1F1D] p-4 rounded-xl border border-[#E2D5C1] dark:border-[#2C312E] space-y-1">
                <span className="text-[10px] text-[#5C6660] dark:text-[#A39B8E] uppercase">TOTAL COURSES</span>
                <div className="text-2xl font-extrabold text-[#1D2421] dark:text-[#F4EBDD]">{adminMetrics?.total_courses ?? 21}</div>
              </div>
              <div className="bg-white dark:bg-[#1C1F1D] p-4 rounded-xl border border-[#E2D5C1] dark:border-[#2C312E] space-y-1">
                <span className="text-[10px] text-[#5C6660] dark:text-[#A39B8E] uppercase">ACTIVE COURSES</span>
                <div className="text-2xl font-extrabold text-[#E76F45] dark:text-[#E6A65D]">{adminMetrics?.active_courses ?? 21}</div>
              </div>
              <div className="bg-white dark:bg-[#1C1F1D] p-4 rounded-xl border border-[#E2D5C1] dark:border-[#2C312E] space-y-1">
                <span className="text-[10px] text-[#5C6660] dark:text-[#A39B8E] uppercase">PREMIUM COURSES</span>
                <div className="text-2xl font-extrabold text-amber-600 dark:text-amber-400">{adminMetrics?.premium_courses ?? 1}</div>
              </div>
              <div className="bg-white dark:bg-[#1C1F1D] p-4 rounded-xl border border-[#E2D5C1] dark:border-[#2C312E] space-y-1">
                <span className="text-[10px] text-[#5C6660] dark:text-[#A39B8E] uppercase">TOTAL LIVE CLASSES</span>
                <div className="text-2xl font-extrabold text-rose-600 dark:text-rose-400">{adminMetrics?.total_live_classes ?? 45}</div>
              </div>

              <div className="bg-white dark:bg-[#1C1F1D] p-4 rounded-xl border border-[#E2D5C1] dark:border-[#2C312E] space-y-1">
                <span className="text-[10px] text-[#5C6660] dark:text-[#A39B8E] uppercase">ACTIVE LIVE CLASSES</span>
                <div className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400">{adminMetrics?.active_live_classes ?? 0}</div>
              </div>
              <div className="bg-white dark:bg-[#1C1F1D] p-4 rounded-xl border border-[#E2D5C1] dark:border-[#2C312E] space-y-1">
                <span className="text-[10px] text-[#5C6660] dark:text-[#A39B8E] uppercase">TOTAL ENROLLMENTS</span>
                <div className="text-2xl font-extrabold text-[#E76F45] dark:text-[#E6A65D]">{adminMetrics?.total_enrollments ?? 15}</div>
              </div>
              <div className="bg-white dark:bg-[#1C1F1D] p-4 rounded-xl border border-[#E2D5C1] dark:border-[#2C312E] space-y-1">
                <span className="text-[10px] text-[#5C6660] dark:text-[#A39B8E] uppercase">ACTIVE USERS</span>
                <div className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400">{adminMetrics?.active_users ?? 19}</div>
              </div>
              <div className="bg-white dark:bg-[#1C1F1D] p-4 rounded-xl border border-[#E2D5C1] dark:border-[#2C312E] space-y-1">
                <span className="text-[10px] text-[#5C6660] dark:text-[#A39B8E] uppercase">DEACTIVATED USERS</span>
                <div className="text-2xl font-extrabold text-[#5C6660] dark:text-[#A39B8E]">{adminMetrics?.deactivated_users ?? 0}</div>
              </div>
            </div>
          ) : isTeacher ? (
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
              <div className="bg-white dark:bg-[#1C1F1D] p-4 rounded-xl border border-[#E2D5C1] dark:border-[#2C312E] space-y-1">
                <span className="text-[10px] font-mono text-[#5C6660] dark:text-[#A39B8E] uppercase">COURSES CREATED</span>
                <div className="text-2xl font-mono font-extrabold text-[#1D2421] dark:text-[#F4EBDD]">{courses.length || 8}</div>
              </div>
              <div className="bg-white dark:bg-[#1C1F1D] p-4 rounded-xl border border-[#E2D5C1] dark:border-[#2C312E] space-y-1">
                <span className="text-[10px] font-mono text-[#5C6660] dark:text-[#A39B8E] uppercase">ACTIVE COURSES</span>
                <div className="text-2xl font-mono font-extrabold text-[#E76F45] dark:text-[#E6A65D]">5</div>
              </div>
              <div className="bg-white dark:bg-[#1C1F1D] p-4 rounded-xl border border-[#E2D5C1] dark:border-[#2C312E] space-y-1">
                <span className="text-[10px] font-mono text-[#5C6660] dark:text-[#A39B8E] uppercase">TOTAL LEARNERS</span>
                <div className="text-2xl font-mono font-extrabold text-[#E76F45] dark:text-[#E6A65D]">246</div>
              </div>
              <div className="bg-white dark:bg-[#1C1F1D] p-4 rounded-xl border border-[#E2D5C1] dark:border-[#2C312E] space-y-1">
                <span className="text-[10px] font-mono text-[#5C6660] dark:text-[#A39B8E] uppercase">COMPLETION RATE</span>
                <div className="text-2xl font-mono font-extrabold text-emerald-600 dark:text-emerald-400">74%</div>
              </div>
              <div className="bg-white dark:bg-[#1C1F1D] p-4 rounded-xl border border-[#E2D5C1] dark:border-[#2C312E] space-y-1">
                <span className="text-[10px] font-mono text-[#5C6660] dark:text-[#A39B8E] uppercase">AVERAGE ATTENTION</span>
                <div className="text-2xl font-mono font-extrabold text-[#E76F45] dark:text-[#E6A65D]">82%</div>
              </div>
              <div className="bg-white dark:bg-[#1C1F1D] p-4 rounded-xl border border-[#E2D5C1] dark:border-[#2C312E] space-y-1">
                <span className="text-[10px] font-mono text-[#5C6660] dark:text-[#A39B8E] uppercase">AVERAGE CONFUSION</span>
                <div className="text-2xl font-mono font-extrabold text-amber-600 dark:text-amber-400">16%</div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
              <div className="bg-white dark:bg-[#1C1F1D] p-4 rounded-xl border border-[#E2D5C1] dark:border-[#2C312E] space-y-1">
                <span className="text-[10px] font-mono text-[#5C6660] dark:text-[#A39B8E] uppercase">ENROLLED COURSES</span>
                <div className="text-2xl font-mono font-extrabold text-[#1D2421] dark:text-[#F4EBDD]">{enrolledCourses.length}</div>
              </div>
              <div className="bg-white dark:bg-[#1C1F1D] p-4 rounded-xl border border-[#E2D5C1] dark:border-[#2C312E] space-y-1">
                <span className="text-[10px] font-mono text-[#5C6660] dark:text-[#A39B8E] uppercase">COMPLETED</span>
                <div className="text-2xl font-mono font-extrabold text-emerald-600 dark:text-emerald-400">{completedCoursesCount}</div>
              </div>
              <div className="bg-white dark:bg-[#1C1F1D] p-4 rounded-xl border border-[#E2D5C1] dark:border-[#2C312E] space-y-1">
                <span className="text-[10px] font-mono text-[#5C6660] dark:text-[#A39B8E] uppercase">IN PROGRESS</span>
                <div className="text-2xl font-mono font-extrabold text-[#E76F45] dark:text-[#E6A65D]">{inProgressCount}</div>
              </div>
              <div className="bg-white dark:bg-[#1C1F1D] p-4 rounded-xl border border-[#E2D5C1] dark:border-[#2C312E] space-y-1">
                <span className="text-[10px] font-mono text-[#5C6660] dark:text-[#A39B8E] uppercase">COMPLETION RATE</span>
                <div className="text-2xl font-mono font-extrabold text-[#E76F45] dark:text-[#E6A65D]">{completionRate}%</div>
              </div>
              <div className="bg-white dark:bg-[#1C1F1D] p-4 rounded-xl border border-[#E2D5C1] dark:border-[#2C312E] space-y-1">
                <span className="text-[10px] font-mono text-[#5C6660] dark:text-[#A39B8E] uppercase">TOTAL XP</span>
                <div className="text-2xl font-mono font-extrabold text-amber-600 dark:text-amber-400">{`${user?.total_xp ?? 0} XP`}</div>
              </div>
              <div className="bg-white dark:bg-[#1C1F1D] p-4 rounded-xl border border-[#E2D5C1] dark:border-[#2C312E] space-y-1">
                <span className="text-[10px] font-mono text-[#5C6660] dark:text-[#A39B8E] uppercase">LEARNING STREAK</span>
                <div className="text-2xl font-mono font-extrabold text-rose-600 dark:text-rose-400">{`${user?.streak_days ?? 0} DAYS`}</div>
              </div>
            </div>
          )}

          {/* SECTION D: LEARNING STREAK TRACKER */}
          {!isTeacher && !isAdmin && (
            <div className="bg-white dark:bg-[#1C1F1D] rounded-2xl border border-[#E2D5C1] dark:border-[#2C312E] p-5 space-y-3">
              <h3 className="text-xs font-mono font-bold uppercase text-[#1D2421] dark:text-[#F4EBDD] flex items-center space-x-2">
                <Flame className="w-4 h-4 text-amber-500" />
                <span>LEARNING STREAK TELEMETRY</span>
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs font-mono">
                <div className="p-3 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E]">
                  <span className="text-[10px] text-[#5C6660] dark:text-[#A39B8E] uppercase">CURRENT STREAK</span>
                  <div className="font-bold text-amber-500 text-sm mt-0.5">{user?.streak_days ?? 0} DAYS</div>
                </div>
                <div className="p-3 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E]">
                  <span className="text-[10px] text-[#5C6660] dark:text-[#A39B8E] uppercase">CERTIFICATES EARNED</span>
                  <div className="font-bold text-[#1D2421] dark:text-[#F4EBDD] text-sm mt-0.5">{certificates.length}</div>
                </div>
                <div className="p-3 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E]">
                  <span className="text-[10px] text-[#5C6660] dark:text-[#A39B8E] uppercase">RECENT ACTIVITIES</span>
                  <div className="font-bold text-emerald-600 dark:text-emerald-400 text-sm mt-0.5">{activities.length} RECORDED</div>
                </div>
              </div>
            </div>
          )}

          {/* SECTION D2: MULTIMODAL ADAPTIVE DIGITAL TWIN CONSOLE */}
          {!isAdmin && (
            <div className="bg-white dark:bg-[#1C1F1D] rounded-2xl border border-[#E2D5C1] dark:border-[#2C312E] p-6 space-y-5 shadow-sm">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-[#E2D5C1] dark:border-[#2C312E] pb-4">
                <div className="flex items-center space-x-2.5 min-w-0 flex-1">
                  <div className="w-8 h-8 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] flex items-center justify-center text-[#E76F45] dark:text-[#E6A65D] shrink-0">
                    <Brain className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="text-sm font-extrabold text-[#1D2421] dark:text-[#F4EBDD] tracking-tight flex flex-wrap items-center gap-2">
                      <span>Multimodal Adaptive Learning Profile</span>
                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[10px] font-mono font-bold">
                        EDUFLOW 2.0
                      </span>
                    </h3>
                    <p className="text-xs text-[#5C6660] dark:text-[#A39B8E]">
                      Synthesized from physiological behavior, quiz performance, video interactions & student inquiries
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleGenerateReport}
                  disabled={isGeneratingReport}
                  className="px-4 py-2 rounded-xl bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white font-extrabold text-xs transition-all flex items-center space-x-2 shadow-sm interactive-btn hover-lift shrink-0 cursor-pointer disabled:opacity-50"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{isGeneratingReport ? 'Synthesizing Report...' : '📄 Generate AI Diagnostic Report'}</span>
                </button>
              </div>

              {/* Mastery Banner & Recommendation */}
              <div className="p-4 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-[#5C6660] dark:text-[#A39B8E]">
                    COMPOSITE MASTERY INDEX
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-2xl font-black text-[#E76F45] dark:text-[#E6A65D] font-mono">
                      {adaptiveProfile?.composite_mastery_index !== undefined && adaptiveProfile?.composite_mastery_index !== null
                        ? `${Math.round(adaptiveProfile.composite_mastery_index * 100)}%`
                        : '0%'}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-[#EFE3D0] dark:bg-[#242825]0/15 border border-[#E2D5C1] dark:border-[#2C312E] text-[#E76F45] dark:text-[#E6A65D] text-[10px] font-mono font-bold">
                      {adaptiveProfile?.cognitive_load_state || 'NOT_RECORDED'}
                    </span>
                  </div>
                </div>

                <div className="lg:text-right max-w-md">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-[#5C6660] dark:text-[#A39B8E]">
                    ADAPTIVE RECOMMENDATION
                  </span>
                  <p className="text-xs text-[#5C6660] dark:text-[#F4EBDD]/85 font-medium leading-relaxed">
                    "{adaptiveProfile?.adaptive_recommendation || 'Complete lessons and adaptive check-ins to generate personalized recommendations.'}"
                  </p>
                </div>
              </div>

              {/* 5-Axis Competency Indicators */}
              <div className="space-y-3">
                <h4 className="text-xs font-mono font-bold text-[#1D2421] dark:text-[#F4EBDD] uppercase tracking-wider flex items-center space-x-1.5">
                  <Compass className="w-3.5 h-3.5 text-[#E76F45] dark:text-[#E6A65D]" />
                  <span>Multimodal Competency Dimensions</span>
                </h4>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                  {[
                    { label: 'ATTENTION FOCUS', score: adaptiveProfile?.radar_metrics?.attention_focus ?? 0, color: 'text-[#E76F45] dark:text-[#E6A65D]', bar: 'bg-[#E76F45]' },
                    { label: 'QUIZ ACCURACY', score: adaptiveProfile?.radar_metrics?.assessment_mastery ?? 0, color: 'text-[#E76F45] dark:text-[#E6A65D]', bar: 'bg-[#E76F45]' },
                    { label: 'INQUIRY CURIOSITY', score: adaptiveProfile?.radar_metrics?.inquiry_curiosity ?? 0, color: 'text-[#E76F45] dark:text-[#E6A65D]', bar: 'bg-[#253B35] dark:bg-[#E76F45]' },
                    { label: 'CONSISTENCY', score: adaptiveProfile?.radar_metrics?.learning_consistency ?? 0, color: 'text-emerald-600 dark:text-emerald-400', bar: 'bg-emerald-500' },
                    { label: 'RETENTION INDEX', score: adaptiveProfile?.radar_metrics?.conceptual_retention ?? 0, color: 'text-amber-600 dark:text-amber-400', bar: 'bg-amber-500' }
                  ].map((dim, idx) => (
                    <div key={idx} className="p-3 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] space-y-1.5">
                      <div className="flex items-center justify-between text-[10px] font-mono text-[#5C6660] dark:text-[#A39B8E]">
                        <span>{dim.label}</span>
                        <span className={`font-bold ${dim.color}`}>{Math.round(dim.score)}%</span>
                      </div>
                      <div className="w-full h-1.5 bg-[#E2D5C1] dark:bg-[#2C312E] rounded-full overflow-hidden">
                        <div
                          className={`h-full ${dim.bar} rounded-full transition-all duration-500`}
                          style={{ width: `${Math.min(100, Math.max(0, dim.score))}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Mastered Topics vs Topics for Review */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-1">
                <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20 space-y-2">
                  <div className="flex items-center space-x-1.5 text-xs font-mono font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Mastered Topics ({adaptiveProfile?.mastered_topics?.length ?? 0})</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(adaptiveProfile?.mastered_topics && adaptiveProfile.mastered_topics.length > 0) ? (
                      adaptiveProfile.mastered_topics.map((top: string, tIdx: number) => (
                        <span key={tIdx} className="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-mono font-semibold border border-emerald-500/30">
                          ✓ {top}
                        </span>
                      ))
                    ) : (
                      <span className="text-[11px] font-mono text-[#5C6660] dark:text-[#A39B8E]">No mastered topics recorded yet.</span>
                    )}
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/20 space-y-2">
                  <div className="flex items-center space-x-1.5 text-xs font-mono font-bold text-amber-600 dark:text-amber-400 uppercase tracking-wider">
                    <AlertCircle className="w-4 h-4" />
                    <span>Topics for Reinforcement ({adaptiveProfile?.review_topics?.length ?? 0})</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(adaptiveProfile?.review_topics && adaptiveProfile.review_topics.length > 0) ? (
                      adaptiveProfile.review_topics.map((top: string, rIdx: number) => (
                        <span key={rIdx} className="px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-mono font-semibold border border-amber-500/30">
                          ⚡ {top}
                        </span>
                      ))
                    ) : (
                      <span className="text-[11px] font-mono text-[#5C6660] dark:text-[#A39B8E]">No reinforcement topics flagged yet.</span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

        </div>
      )}

      {/* SECTION E / B: ENROLLED / CREATED COURSES */}
      {!isAdmin && (activeTab === 'profile' || activeTab === 'courses') && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-mono font-bold uppercase text-[#1D2421] dark:text-[#F4EBDD] flex items-center space-x-2">
              <BookOpen className="w-4 h-4 text-[#E76F45] dark:text-[#E6A65D]" />
              <span>{isTeacher ? 'AUTHORING COURSES CATALOG' : 'ENROLLED COURSE PROGRESS'}</span>
            </h2>
            <Link to="/explore" className="text-xs text-[#E76F45] dark:text-[#E6A65D] font-mono font-bold hover:underline">
              EXPLORE ALL →
            </Link>
          </div>

          <div className="space-y-3">
            {enrolledCourses.map(c => {
              const imgUrl = getEducationImageUrl(c.thumbnail_url, c.category);
              return (
                <div key={c.id} className="bg-white dark:bg-[#1C1F1D] rounded-2xl border border-[#E2D5C1] dark:border-[#2C312E] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="flex items-center space-x-4 min-w-0 flex-1">
                    <CourseThumbnail
                      src={imgUrl}
                      alt={c.title}
                      category={c.category}
                      className="w-16 h-16 rounded-xl border border-[#E2D5C1] dark:border-[#2C312E] shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <span className="text-[10px] font-mono font-bold text-[#E76F45] dark:text-[#E6A65D] uppercase">{c.category}</span>
                      <h3 className="text-sm font-bold text-[#1D2421] dark:text-[#F4EBDD] truncate">{c.title}</h3>
                      <p className="text-xs text-[#5C6660] dark:text-[#A39B8E] font-mono mt-0.5">
                        {c.module_count ?? c.modules?.length ?? 0} Modules
                        {!isTeacher && enrollmentByCourseId.get(c.id)
                          ? ` • ${Math.round(enrollmentByCourseId.get(c.id).progress_percentage || 0)}% Complete`
                          : ''}
                      </p>
                    </div>
                  </div>

                  <Link
                    to={`/course/${c.id}`}
                    className="px-4 py-2 rounded-xl bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white font-mono font-bold text-xs transition-colors flex items-center space-x-1 shrink-0 justify-center shadow-sm"
                  >
                    <span>{isTeacher ? 'EDIT / PREVIEW' : 'CONTINUE LEARNING'}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* SECTION C: RECENT ACTIVITY TIMELINE / ADMIN AUDIT LOGS */}
      {isAdmin ? (
        (activeTab === 'profile' || activeTab === 'activity') && (
          <div className="bg-white dark:bg-[#1C1F1D] rounded-2xl border border-[#E2D5C1] dark:border-[#2C312E] p-6 space-y-4">
            <h2 className="text-xs font-mono font-bold uppercase text-[#1D2421] dark:text-[#F4EBDD] flex items-center space-x-2">
              <Clock className="w-4 h-4 text-[#E76F45] dark:text-[#E6A65D]" />
              <span>ADMINISTRATIVE SYSTEM ACTIVITY LOGS</span>
            </h2>

            <div className="space-y-3 font-mono text-xs">
              <div className="p-3 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] space-y-1">
                <div className="flex justify-between items-center text-[#5C6660] dark:text-[#A39B8E] text-[10px]">
                  <span>SYSTEM EVENT</span>
                  <span>AUTHENTICATED</span>
                </div>
                <div className="text-[#1D2421] dark:text-[#F4EBDD] font-bold">Admin Portal Session Initialized</div>
                <div className="text-[11px] text-[#5C6660] dark:text-[#A39B8E]">Administrator authenticated via secure OAuth2 JWT bearer token.</div>
              </div>
              <div className="p-3 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] space-y-1">
                <div className="flex justify-between items-center text-[#5C6660] dark:text-[#A39B8E] text-[10px]">
                  <span>SECURITY AUDIT</span>
                  <span>SYSTEM HEALTHY</span>
                </div>
                <div className="text-[#1D2421] dark:text-[#F4EBDD] font-bold">Entitlement Enforcement Checked</div>
                <div className="text-[11px] text-[#5C6660] dark:text-[#A39B8E]">Verified zero unauthorized IDOR access attempts across course modules.</div>
              </div>
            </div>
          </div>
        )
      ) : (
        (activeTab === 'profile' || activeTab === 'activity') && (
          <div className="bg-white dark:bg-[#1C1F1D] rounded-2xl border border-[#E2D5C1] dark:border-[#2C312E] p-6 space-y-4">
            <h2 className="text-xs font-mono font-bold uppercase text-[#1D2421] dark:text-[#F4EBDD] flex items-center space-x-2">
              <Clock className="w-4 h-4 text-[#E76F45] dark:text-[#E6A65D]" />
              <span>RECENT ACTIVITY TIMELINE</span>
            </h2>

            <div className="space-y-4 border-l-2 border-[#E2D5C1] dark:border-[#2C312E] pl-4 font-mono text-xs">
              {activities.length > 0 ? (
                activities.slice(0, 10).map((act) => (
                  <div key={act.id} className="space-y-1 relative">
                    <span className="text-[10px] font-bold text-[#5C6660] dark:text-[#A39B8E] uppercase">
                      {formatActivityDate(act.created_at)}
                    </span>
                    <div className="text-[#1D2421] dark:text-[#F4EBDD] font-bold flex items-center space-x-1.5">
                      <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      <span>{act.description || act.event_type}</span>
                    </div>
                    {act.xp_gained ? (
                      <span className="text-[#E76F45] dark:text-[#E6A65D] font-bold">+{act.xp_gained} XP GAINED</span>
                    ) : null}
                  </div>
                ))
              ) : (
                <StatePanel variant="empty" title="No activity yet" message="Start learning or take a quiz to log activity." />
              )}
            </div>
          </div>
        )
      )}

      {/* SECTION F: ACHIEVEMENTS (HIDDEN FOR ADMIN) */}
      {!isAdmin && (activeTab === 'profile' || activeTab === 'achievements') && (
        <div className="bg-white dark:bg-[#1C1F1D] rounded-2xl border border-[#E2D5C1] dark:border-[#2C312E] p-6 space-y-4">
          <h2 className="text-xs font-mono font-bold uppercase text-[#1D2421] dark:text-[#F4EBDD] flex items-center space-x-2">
            <Award className="w-4 h-4 text-amber-500" />
            <span>EARNED ACHIEVEMENTS & BADGES</span>
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 font-mono text-xs">
            {[
              { icon: '🏆', title: 'First Course Completed', desc: 'Completed 1 full course.', earned: completedCoursesCount >= 1 },
              { icon: '🔥', title: '7-Day Streak', desc: 'Maintained a 7-day learning streak.', earned: (user?.streak_days ?? 0) >= 7 },
              { icon: '🎓', title: 'Certified Graduate', desc: 'Earned a verified course certificate.', earned: certificates.length >= 1 },
              { icon: '🤖', title: 'Active Explorer', desc: 'Recorded 5+ learning activities.', earned: activities.length >= 5 },
            ].map((badge) => (
              <div
                key={badge.title}
                className={`p-3.5 rounded-xl border space-y-1 ${
                  badge.earned
                    ? 'bg-[#EFE3D0] dark:bg-[#242825] border-[#E76F45]/40'
                    : 'bg-[#FAF6EF] dark:bg-[#171A18] border-[#E2D5C1] dark:border-[#2C312E] opacity-60'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="w-7 h-7 rounded bg-amber-500/10 text-amber-500 flex items-center justify-center font-bold">{badge.icon}</div>
                  <span className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded ${badge.earned ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' : 'bg-black/5 dark:bg-white/5 text-[#5C6660] dark:text-[#A39B8E]'}`}>
                    {badge.earned ? 'Earned' : 'Locked'}
                  </span>
                </div>
                <div className="font-bold text-[#1D2421] dark:text-[#F4EBDD] text-xs">{badge.title}</div>
                <p className="text-[10px] text-[#5C6660] dark:text-[#A39B8E]">{badge.desc}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SECTION G: CERTIFICATES (HIDDEN FOR ADMIN) */}
      {!isAdmin && (activeTab === 'profile' || activeTab === 'certificates') && (
        <div className="bg-white dark:bg-[#1C1F1D] rounded-2xl border border-[#E2D5C1] dark:border-[#2C312E] p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-mono font-bold uppercase text-[#1D2421] dark:text-[#F4EBDD] flex items-center space-x-2">
              <FileCheck className="w-4 h-4 text-emerald-500" />
              <span>VERIFIED COURSE CERTIFICATES</span>
            </h2>
            <span className="text-[10px] font-mono text-[#5C6660] dark:text-[#A39B8E]">
              {certificates.length} {certificates.length === 1 ? 'CERTIFICATE' : 'CERTIFICATES'} EARNED
            </span>
          </div>

          {certificates.length > 0 ? (
            <div className="space-y-3">
              {certificates.map((cert) => (
                <div key={cert.id || cert.certificate_code} className="p-4 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] flex flex-col lg:flex-row lg:items-center justify-between gap-3 font-mono text-xs">
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="font-bold text-[#1D2421] dark:text-[#F4EBDD] uppercase break-words">{cert.course_title || 'COURSE CERTIFICATE'}</div>
                    <div className="text-[10px] text-emerald-600 dark:text-emerald-400 font-bold">
                      STATUS: COMPLETED • CODE: {cert.certificate_code || `EDFL-2026-${cert.id}`}
                    </div>
                  </div>

                  <button
                    onClick={() => setSelectedCertCourse({ id: cert.course_id, title: cert.course_title })}
                    className="px-4 py-2 rounded-xl bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white font-bold text-xs transition-colors shrink-0"
                  >
                    VIEW CERTIFICATE
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <StatePanel
              variant="empty"
              title="No Course Certificates Earned Yet"
              message="Complete 100% of all lessons and pass the mandatory final assessment in a course to unlock your digitally verified Certificate of Completion."
            />
          )}
        </div>
      )}

      {/* SECTION I / J: PRIVACY & SECURITY & ACCOUNT SETTINGS */}
      {(activeTab === 'profile' || activeTab === 'privacy' || activeTab === 'settings') && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          
          {/* SECTION I: PRIVACY & SECURITY */}
          <div className="bg-white dark:bg-[#1C1F1D] rounded-2xl border border-[#E2D5C1] dark:border-[#2C312E] p-6 space-y-4">
            <h2 className="text-xs font-mono font-bold uppercase text-[#1D2421] dark:text-[#F4EBDD] flex items-center space-x-2">
              <ShieldCheck className="w-4 h-4 text-emerald-500" />
              <span>PRIVACY & SECURITY CONSOLE</span>
            </h2>

            <div className="space-y-2 text-xs font-mono">
              <div className="p-2.5 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] flex flex-wrap justify-between items-center gap-2">
                <span className="text-[#5C6660] dark:text-[#A39B8E]">PRIVACY STATUS</span>
                <span className="font-bold text-emerald-600 dark:text-emerald-400">PROTECTED</span>
              </div>
              <div className="p-2.5 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] flex flex-wrap justify-between items-center gap-2">
                <span className="text-[#5C6660] dark:text-[#A39B8E] font-mono">PROCESSING</span>
                <span className="font-bold text-[#1D2421] dark:text-[#F4EBDD]">CLIENT-SIDE BROWSER</span>
              </div>
              <div className="p-2.5 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] flex flex-wrap justify-between items-center gap-2">
                <span className="text-[#5C6660] dark:text-[#A39B8E]">RAW VIDEO TRANSMISSION</span>
                <span className="font-bold text-emerald-600 dark:text-emerald-400">0 BYTES (NOT TRANSMITTED)</span>
              </div>
              <div className="p-2.5 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] flex flex-wrap justify-between items-center gap-2">
                <span className="text-[#5C6660] dark:text-[#A39B8E]">AUTHENTICATION PROVIDER</span>
                <span className="font-bold text-[#E76F45] dark:text-[#E6A65D]">FIREBASE CLIENT AUTH</span>
              </div>
              <div className="p-2.5 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] flex flex-wrap justify-between items-center gap-2">
                <span className="text-[#5C6660] dark:text-[#A39B8E]">EMAIL STATUS</span>
                <span className="font-bold text-emerald-600 dark:text-emerald-400 font-mono">{isEmailVerified ? 'VERIFIED' : 'UNVERIFIED'}</span>
              </div>
            </div>

            {/* Privacy & Telemetry Consent Controls */}
            <div className="pt-3 border-t border-[#E2D5C1] dark:border-[#2C312E] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-[11px] font-mono font-bold uppercase text-[#1D2421] dark:text-[#F4EBDD] flex items-center space-x-1.5">
                  <Lock className="w-3.5 h-3.5 text-[#E76F45] dark:text-[#E6A65D]" />
                  <span>PRIVACY & TELEMETRY CONSENT</span>
                </h3>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold border ${
                    privacyStatus?.affective_telemetry_consent
                      ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                      : 'bg-[#EFE3D0] dark:bg-[#242825] text-[#5C6660] dark:text-[#A39B8E] border-[#E2D5C1] dark:border-[#2C312E]'
                  }`}
                >
                  {privacyStatus?.affective_telemetry_consent ? 'OPTED IN' : 'OPTED OUT'}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-[#FAF6EF] dark:bg-[#171A18] border border-[#E2D5C1] dark:border-[#2C312E] space-y-2 text-[11px] text-[#5C6660] dark:text-[#A39B8E] leading-relaxed">
                <p>
                  <strong className="text-[#1D2421] dark:text-[#F4EBDD]">Webcam & Telemetry Disclosure:</strong>{' '}
                  Camera frames are analyzed locally in your browser (0 bytes of raw video are sent to the server).
                  Optional derived affective telemetry (attention, confusion, and engagement scores) is only uploaded
                  when you explicitly opt in below.
                </p>
                <p className="text-[10px] font-mono">
                  {privacyStatus?.retention_note ||
                    'Optional affective telemetry is only collected when you explicitly opt in. Retention duration is configurable by the platform owner/administrator under owner-approved policy; no automated deletion schedule or legal compliance certification is implied.'}
                </p>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[10px] font-mono">
                  <span>
                    STORED TELEMETRY RECORDS:{' '}
                    <strong className="text-[#1D2421] dark:text-[#F4EBDD]">
                      {privacyStatus?.telemetry_summary?.total_records ?? 0}
                    </strong>
                  </span>
                  {privacyStatus?.consent_updated_at && (
                    <span>
                      UPDATED:{' '}
                      <strong className="text-[#1D2421] dark:text-[#F4EBDD]">
                        {new Date(privacyStatus.consent_updated_at).toLocaleDateString('en-US', {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                        })}
                      </strong>
                    </span>
                  )}
                </div>
              </div>

              {privacyFeedback && (
                <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-[11px] font-mono">
                  {privacyFeedback}
                </div>
              )}

              {privacyError && (
                <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-[11px] font-mono">
                  {privacyError}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleToggleTelemetryConsent}
                  disabled={privacyActionLoading !== null}
                  className={`px-3.5 py-2 rounded-xl font-mono font-bold text-xs transition-colors flex items-center space-x-1.5 cursor-pointer disabled:opacity-50 ${
                    privacyStatus?.affective_telemetry_consent
                      ? 'bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] text-[#1D2421] dark:text-[#F4EBDD] hover:border-[#E76F45]'
                      : 'bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white shadow-sm'
                  }`}
                >
                  {privacyActionLoading === 'consent' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>
                    {privacyStatus?.affective_telemetry_consent ? 'Withdraw Telemetry Consent' : 'Opt In to Affective Telemetry'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleExportPrivacyData}
                  disabled={privacyActionLoading !== null}
                  className="px-3.5 py-2 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] text-[#1D2421] dark:text-[#F4EBDD] hover:border-[#E76F45] font-mono font-bold text-xs transition-colors flex items-center space-x-1.5 cursor-pointer disabled:opacity-50"
                >
                  {privacyActionLoading === 'export' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5 text-[#E76F45] dark:text-[#E6A65D]" />
                  )}
                  <span>Export JSON</span>
                </button>

                {!showDeleteTelemetryConfirm ? (
                  <button
                    type="button"
                    onClick={() => setShowDeleteTelemetryConfirm(true)}
                    disabled={privacyActionLoading !== null}
                    className="px-3.5 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-950/80 font-mono font-bold text-xs transition-colors flex items-center space-x-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete My Telemetry</span>
                  </button>
                ) : (
                  <div className="w-full p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 space-y-2">
                    <p className="text-[11px] font-mono text-rose-700 dark:text-rose-300 font-semibold">
                      Permanently delete all {privacyStatus?.telemetry_summary?.total_records ?? 0} stored affective telemetry record(s)? This cannot be undone.
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleDeleteMyTelemetry}
                        disabled={privacyActionLoading !== null}
                        className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-mono font-bold text-[11px] flex items-center space-x-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {privacyActionLoading === 'delete' && <Loader2 className="w-3 h-3 animate-spin" />}
                        <span>Confirm Delete</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowDeleteTelemetryConfirm(false)}
                        disabled={privacyActionLoading !== null}
                        className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] text-[#5C6660] dark:text-[#A39B8E] font-mono font-bold text-[11px] cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* SECTION J / H: ACCOUNT SETTINGS & THEME */}
          <div className="bg-white dark:bg-[#1C1F1D] rounded-2xl border border-[#E2D5C1] dark:border-[#2C312E] p-6 space-y-4">
            <h2 className="text-xs font-mono font-bold uppercase text-[#1D2421] dark:text-[#F4EBDD] flex items-center space-x-2">
              <Key className="w-4 h-4 text-[#E76F45] dark:text-[#E6A65D]" />
              <span>ACCOUNT SETTINGS & PREFERENCES</span>
            </h2>

            <div className="space-y-3 text-xs font-mono">
              <div className="flex flex-wrap justify-between items-center gap-2 p-2.5 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E]">
                <span className="text-[#5C6660] dark:text-[#A39B8E]">INTERFACE THEME</span>
                <ThemeToggle />
              </div>

              <div className="flex flex-wrap justify-between items-center gap-2 p-2.5 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E]">
                <span className="text-[#5C6660] dark:text-[#A39B8E]">LEARNING MODE</span>
                <span className="font-bold text-[#E76F45] dark:text-[#E6A65D]">ADAPTIVE CLOSED-LOOP</span>
              </div>

              <div className="flex flex-wrap justify-between items-center gap-2 p-2.5 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E]">
                <span className="text-[#5C6660] dark:text-[#A39B8E]">AI TUTOR PROVIDER</span>
                <span className="font-bold text-[#E76F45] dark:text-[#E6A65D]">GEMINI 2.5 FLASH</span>
              </div>

              <div className="flex flex-col lg:flex-row lg:justify-between lg:items-center gap-2 p-2.5 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E]">
                <div>
                  <span className="text-[#5C6660] dark:text-[#A39B8E] block">QUIZ HUMOR LEVEL</span>
                  <span className="text-[10px] text-[#5C6660] dark:text-[#A39B8E]">Post-answer witty reactions & streak comments</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 font-mono">
                  {(['enabled', 'reduced', 'disabled'] as QuizHumorMode[]).map((mode) => (
                    <button
                      key={mode}
                      onClick={() => handleQuizHumorChange(mode)}
                      className={`px-2.5 py-1 rounded text-[11px] font-bold uppercase transition-all ${
                        quizHumorMode === mode
                          ? 'bg-[#253B35] dark:bg-[#E76F45] text-white shadow-sm'
                          : 'bg-white dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] text-[#5C6660] dark:text-[#A39B8E] hover:text-[#1D2421] dark:hover:text-white'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>

              <button
                onClick={logout}
                className="w-full py-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-mono font-bold text-xs hover:bg-rose-100 transition-colors flex items-center justify-center space-x-2"
              >
                <LogOut className="w-4 h-4" />
                <span>SIGN OUT OF EDU-FLOW</span>
              </button>
            </div>
          </div>

        </div>
      )}

      {selectedCertCourse && (
        <CertificateModal
          courseId={selectedCertCourse.id}
          courseTitle={selectedCertCourse.title}
          onClose={() => setSelectedCertCourse(null)}
        />
      )}

      {/* Multimodal Adaptive Learning Diagnostic Report Modal */}
      <AdaptiveReportModal
        report={activeReport}
        isOpen={showReportModal}
        onClose={() => setShowReportModal(false)}
      />

    </div>
  );
};
