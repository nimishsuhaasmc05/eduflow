import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { 
  Users, UserCheck, GraduationCap, Shield, BookOpen, Video, 
  BarChart3, Activity, Sparkles, CheckCircle2, Clock, RefreshCw, Radio,
  Layers, TrendingUp, CheckCircle, Award
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { adaptiveApi, buildApiUrl } from '../services/api';
import { PageHeader } from '../components/common/PageHeader';
import { StatCard } from '../components/common/StatCard';
import { StatePanel } from '../components/common/StatePanel';
import {
  BlurText,
  CountUp,
  SpotlightCard,
  MagnetButton,
  StaggerGrid,
  StaggerItem,
} from '../components/common/ReactBitsPrimitives';

export const AdminDashboard: React.FC = () => {
  const { getStoredToken } = useAuth();
  const [data, setData] = useState<any>(null);
  const [platformAnalytics, setPlatformAnalytics] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchDashboardData = async () => {
    setLoading(true);
    setError(null);
    try {
      const token = getStoredToken();
      const [res, analyticsRes] = await Promise.allSettled([
        fetch(buildApiUrl('/api/v1/admin/dashboard'), {
          headers: { Authorization: `Bearer ${token}` }
        }),
        adaptiveApi.getPlatformAnalytics()
      ]);

      if (res.status === 'fulfilled') {
        if (!res.value.ok) throw new Error(`HTTP ${res.value.status}: Failed to load admin metrics.`);
        const json = await res.value.json();
        setData(json);
      } else {
        throw new Error(res.reason?.message || "Failed to load admin metrics");
      }

      if (analyticsRes.status === 'fulfilled') {
        setPlatformAnalytics(analyticsRes.value);
      }
    } catch (err: any) {
      console.error("Admin Dashboard Fetch Error:", err);
      setError(err.message || "Failed to load admin metrics");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    document.title = 'EduFlow | Admin Dashboard';
    fetchDashboardData();
  }, []);

  if (loading) {
    return (
      <StatePanel
        variant="loading"
        title="Loading Admin System Metrics"
        message="Fetching platform telemetry, health diagnostics, and recent audit logs..."
      />
    );
  }

  if (error || !data) {
    return (
      <StatePanel
        variant="error"
        title="Unable to Load Admin Metrics"
        message={error || "Unable to fetch backend system data."}
        actionLabel="Retry Connection"
        onAction={fetchDashboardData}
        className="max-w-lg mx-auto my-8"
      />
    );
  }

  const metrics = data.metrics || {};
  const activeClasses = data.active_live_classes || [];
  const recentLogs = data.recent_activity || [];
  const health = data.system_health || {};

  return (
    <div className="space-y-6 max-w-7xl mx-auto font-sans pb-12">
      <PageHeader
        palette="graphite"
        kicker="EDUFLOW GOVERNANCE • RBAC COMMAND"
        kickerIcon={<Shield className="w-3.5 h-3.5 text-[#E76F45] dark:text-[#E6A65D]" />}
        title={<BlurText as="span" text="Admin System Command" />}
        subtitle="Real-time platform metrics, system health, audit logs, and RBAC governance."
        actions={
          <MagnetButton>
            <button
              onClick={fetchDashboardData}
              className="interactive-btn px-4 py-2.5 rounded-full bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white text-xs font-extrabold transition-all flex items-center space-x-2 shrink-0 shadow-sm"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh Analytics</span>
            </button>
          </MagnetButton>
        }
      />

      {/* Primary Metrics Grid */}
      <StaggerGrid className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
        <StaggerItem>
          <StatCard
            label="Total Users"
            value={metrics.total_users || 0}
            sublabel={`● ${metrics.active_users || 0} Active Status`}
            icon={<Users className="w-4 h-4" />}
            tone="sky"
          />
        </StaggerItem>
        <StaggerItem>
          <StatCard
            label="Students"
            value={metrics.total_students || 0}
            sublabel="Registered Learners"
            icon={<GraduationCap className="w-4 h-4" />}
            tone="sky"
          />
        </StaggerItem>
        <StaggerItem>
          <StatCard
            label="Teachers"
            value={metrics.total_teachers || 0}
            sublabel="Active Educators"
            icon={<UserCheck className="w-4 h-4" />}
            tone="terracotta"
          />
        </StaggerItem>
        <StaggerItem>
          <StatCard
            label="Courses"
            value={metrics.total_courses || 0}
            sublabel="Published Catalog"
            icon={<BookOpen className="w-4 h-4" />}
            tone="amber"
          />
        </StaggerItem>
        <StaggerItem>
          <StatCard
            label="Live Classes"
            value={metrics.active_live_classes || 0}
            sublabel={`● ${metrics.connected_students || 0} Connected`}
            icon={<Radio className="w-4 h-4 animate-pulse" />}
            tone="emerald"
          />
        </StaggerItem>
      </StaggerGrid>

      {/* Main Grid: Active Classes & Audit Logs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Active Live Classes List */}
        <SpotlightCard className="bg-white dark:bg-[#1C1F1D] p-6 rounded-2xl border border-[#E2D5C1] dark:border-[#2C312E] shadow-sm">
          <div className="space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#E2D5C1] dark:border-[#2C312E]">
              <h3 className="text-sm font-extrabold text-[#1D2421] dark:text-[#F4EBDD] flex items-center space-x-2">
                <Video className="w-4 h-4 text-[#E76F45] dark:text-[#E6A65D]" />
                <span>Active Live Classrooms</span>
              </h3>
              <Link to="/admin/live-classes" className="text-xs text-[#E76F45] dark:text-[#E6A65D] font-bold hover:underline">
                View All Live Classes →
              </Link>
            </div>

            {activeClasses.length === 0 ? (
              <div className="p-8 text-center border border-dashed border-[#E2D5C1] dark:border-[#2C312E] rounded-xl text-[#5C6660] dark:text-[#A39B8E] text-xs font-mono">
                No live classes are currently broadcasting.
              </div>
            ) : (
              <div className="space-y-3">
                {activeClasses.map((ac: any) => (
                  <div key={ac.id} className="p-4 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] flex items-center justify-between hover:border-[#E76F45]/60 transition-colors">
                    <div className="space-y-1">
                      <h4 className="text-xs font-bold text-[#1D2421] dark:text-[#F4EBDD]">{ac.title}</h4>
                      <p className="text-[11px] font-mono text-[#5C6660] dark:text-[#A39B8E]">Instructor: {ac.teacher_name} ({ac.teacher_email})</p>
                      <div className="text-[10px] font-mono text-[#E76F45] dark:text-[#E6A65D]">Class Code: <strong>{ac.class_code}</strong></div>
                    </div>
                    <div className="text-right space-y-1">
                      <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 text-[10px] font-mono font-bold flex items-center space-x-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping inline-block" />
                        <span>{ac.connected_count} Connected</span>
                      </span>
                      <Link
                        to="/admin/live-classes"
                        className="inline-block mt-1 text-[11px] font-mono font-bold text-[#E76F45] dark:text-[#E6A65D] hover:underline"
                      >
                        Monitor Roster →
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </SpotlightCard>

        {/* System Audit Activity Logs */}
        <SpotlightCard className="bg-white dark:bg-[#1C1F1D] p-6 rounded-2xl border border-[#E2D5C1] dark:border-[#2C312E] shadow-sm">
          <div className="space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#E2D5C1] dark:border-[#2C312E]">
              <h3 className="text-sm font-extrabold text-[#1D2421] dark:text-[#F4EBDD] flex items-center space-x-2">
                <Sparkles className="w-4 h-4 text-[#E76F45] dark:text-[#E6A65D]" />
                <span>Recent Administrative Activity</span>
              </h3>
              <Link to="/admin/audit-logs" className="text-xs text-[#E76F45] dark:text-[#E6A65D] font-bold hover:underline">
                View Audit Logs →
              </Link>
            </div>

            {recentLogs.length === 0 ? (
              <div className="p-8 text-center border border-dashed border-[#E2D5C1] dark:border-[#2C312E] rounded-xl text-[#5C6660] dark:text-[#A39B8E] text-xs font-mono">
                No recent administrative activity logged.
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[320px] overflow-y-auto pr-1">
                {recentLogs.map((log: any) => (
                  <div key={log.id} className="p-3 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] flex items-start justify-between gap-2 text-xs font-mono">
                    <div className="space-y-0.5 min-w-0 flex-1">
                      <div className="font-bold text-[#E76F45] dark:text-[#E6A65D]">[{log.action}]</div>
                      <div className="text-[#1D2421] dark:text-[#F4EBDD]/85 break-words [overflow-wrap:anywhere]">{log.details}</div>
                    </div>
                    <span className="text-[10px] text-[#5C6660] dark:text-[#A39B8E] shrink-0 ml-2">
                      {log.created_at ? new Date(log.created_at).toLocaleTimeString() : ''}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </SpotlightCard>
      </div>

      {/* Platform Analytics & Course Performance Intelligence */}
      {platformAnalytics && (
        <div className="space-y-6">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div>
              <h2 className="text-lg font-bold text-[#1D2421] dark:text-[#F4EBDD] flex items-center space-x-2">
                <BarChart3 className="w-5 h-5 text-[#E76F45] dark:text-[#E6A65D]" />
                <span>Platform Adaptive & Learning Intelligence</span>
              </h2>
              <p className="text-xs text-[#5C6660] dark:text-[#A39B8E] font-mono">
                AGGREGATE ACADEMIC ACTIVITY • ZERO PERSONAL CONCEPT DATA EXPOSED (RBAC SAFE)
              </p>
            </div>
            <div className="flex items-center space-x-2 text-xs font-mono">
              <span className="px-2.5 py-1 rounded-full bg-[#EFE3D0] dark:bg-[#242825] text-[#E76F45] dark:text-[#E6A65D] font-bold border border-[#E2D5C1] dark:border-[#2C312E]">
                Global Completion: <CountUp to={Math.round(platformAnalytics.course_metrics?.global_completion_rate ?? platformAnalytics.learning_metrics?.global_completion_rate ?? 0)} suffix="%" />
              </span>
            </div>
          </div>

          {/* Aggregate Learning Metric Counters */}
          <StaggerGrid className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <StaggerItem>
              <SpotlightCard className="bg-white dark:bg-[#1C1F1D] p-4 rounded-xl border border-[#E2D5C1] dark:border-[#2C312E] h-full">
                <div className="space-y-1">
                  <div className="text-[10px] uppercase font-mono font-bold text-[#5C6660] dark:text-[#A39B8E]">Total Enrollments</div>
                  <div className="text-xl font-mono font-extrabold text-[#1D2421] dark:text-[#F4EBDD]">
                    <CountUp to={platformAnalytics.course_metrics?.total_enrollments ?? platformAnalytics.learning_metrics?.total_enrollments ?? 0} />
                  </div>
                </div>
              </SpotlightCard>
            </StaggerItem>
            <StaggerItem>
              <SpotlightCard className="bg-white dark:bg-[#1C1F1D] p-4 rounded-xl border border-[#E2D5C1] dark:border-[#2C312E] h-full">
                <div className="space-y-1">
                  <div className="text-[10px] uppercase font-mono font-bold text-[#5C6660] dark:text-[#A39B8E]">Total Quizzes</div>
                  <div className="text-xl font-mono font-extrabold text-emerald-600 dark:text-emerald-400">
                    <CountUp to={platformAnalytics.platform_activity?.total_quizzes_completed ?? platformAnalytics.learning_metrics?.completed_enrollments ?? 0} />
                  </div>
                </div>
              </SpotlightCard>
            </StaggerItem>
            <StaggerItem>
              <SpotlightCard className="bg-white dark:bg-[#1C1F1D] p-4 rounded-xl border border-[#E2D5C1] dark:border-[#2C312E] h-full">
                <div className="space-y-1">
                  <div className="text-[10px] uppercase font-mono font-bold text-[#5C6660] dark:text-[#A39B8E]">Signal Events</div>
                  <div className="text-xl font-mono font-extrabold text-[#E76F45] dark:text-[#E6A65D]">
                    <CountUp to={platformAnalytics.platform_activity?.total_learning_signals_recorded ?? platformAnalytics.learning_metrics?.total_signal_events ?? 0} />
                  </div>
                </div>
              </SpotlightCard>
            </StaggerItem>
            <StaggerItem>
              <SpotlightCard className="bg-white dark:bg-[#1C1F1D] p-4 rounded-xl border border-[#E2D5C1] dark:border-[#2C312E] h-full">
                <div className="space-y-1">
                  <div className="text-[10px] uppercase font-mono font-bold text-[#5C6660] dark:text-[#A39B8E]">Explainer Inquiries</div>
                  <div className="text-xl font-mono font-extrabold text-[#E76F45] dark:text-[#E6A65D]">
                    <CountUp to={platformAnalytics.platform_activity?.total_explainer_interactions ?? platformAnalytics.learning_metrics?.total_feedback_records ?? 0} />
                  </div>
                </div>
              </SpotlightCard>
            </StaggerItem>
            <StaggerItem>
              <SpotlightCard className="bg-white dark:bg-[#1C1F1D] p-4 rounded-xl border border-[#E2D5C1] dark:border-[#2C312E] h-full">
                <div className="space-y-1">
                  <div className="text-[10px] uppercase font-mono font-bold text-[#5C6660] dark:text-[#A39B8E]">AI Videos Created</div>
                  <div className="text-xl font-mono font-extrabold text-[#B85A3A] dark:text-[#E6A65D]">
                    <CountUp to={platformAnalytics.platform_activity?.total_ai_videos_created ?? platformAnalytics.learning_metrics?.total_adaptive_decisions ?? 0} />
                  </div>
                </div>
              </SpotlightCard>
            </StaggerItem>
            <StaggerItem>
              <SpotlightCard className="bg-white dark:bg-[#1C1F1D] p-4 rounded-xl border border-[#E2D5C1] dark:border-[#2C312E] h-full">
                <div className="space-y-1">
                  <div className="text-[10px] uppercase font-mono font-bold text-[#5C6660] dark:text-[#A39B8E]">Active Users %</div>
                  <div className="text-xl font-mono font-extrabold text-amber-600 dark:text-amber-400">
                    <CountUp to={Math.round(platformAnalytics.user_distribution?.active_percentage ?? 100)} suffix="%" />
                  </div>
                </div>
              </SpotlightCard>
            </StaggerItem>
          </StaggerGrid>

          {/* Course Performance Comparison Table */}
          <div className="bg-white dark:bg-[#1C1F1D] p-6 rounded-2xl border border-[#E2D5C1] dark:border-[#2C312E] space-y-4 shadow-sm">
            <div className="flex items-center justify-between pb-3 border-b border-[#E2D5C1] dark:border-[#2C312E]">
              <h3 className="text-sm font-extrabold text-[#1D2421] dark:text-[#F4EBDD] flex items-center space-x-2">
                <Layers className="w-4 h-4 text-[#E76F45] dark:text-[#E6A65D]" />
                <span>Course Performance Benchmarks</span>
              </h3>
              <span className="text-xs text-[#5C6660] dark:text-[#A39B8E] font-mono">
                {(platformAnalytics.course_metrics?.course_comparisons || platformAnalytics.course_performance_comparison || []).length} Catalog Courses
              </span>
            </div>

            {(!(platformAnalytics.course_metrics?.course_comparisons || platformAnalytics.course_performance_comparison) || (platformAnalytics.course_metrics?.course_comparisons || platformAnalytics.course_performance_comparison).length === 0) ? (
              <div className="p-8 text-center border border-dashed border-[#E2D5C1] dark:border-[#2C312E] rounded-xl text-[#5C6660] dark:text-[#A39B8E] text-xs font-mono">
                No course performance metrics recorded yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs font-mono">
                  <thead>
                    <tr className="border-b border-[#E2D5C1] dark:border-[#2C312E] text-[#5C6660] dark:text-[#A39B8E]">
                      <th className="pb-3 font-semibold">COURSE TITLE</th>
                      <th className="pb-3 font-semibold text-right">ENROLLMENTS</th>
                      <th className="pb-3 font-semibold text-right">COMPLETIONS</th>
                      <th className="pb-3 font-semibold text-right">AVG COMPLETION RATE</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2D5C1] dark:divide-[#2C312E]">
                    {(platformAnalytics.course_metrics?.course_comparisons || platformAnalytics.course_performance_comparison).map((course: any) => (
                      <tr key={course.course_id} className="hover:bg-[#EFE3D0] dark:hover:bg-[#242825] transition-colors">
                        <td className="py-3 font-bold text-[#1D2421] dark:text-[#F4EBDD]">
                          {course.title}
                        </td>
                        <td className="py-3 text-right font-bold text-[#1D2421] dark:text-[#F4EBDD]">
                          {course.total_enrolled ?? course.enrollments ?? 0}
                        </td>
                        <td className="py-3 text-right font-bold text-emerald-600 dark:text-emerald-400">
                          {course.completed_students ?? course.completions ?? 0}
                        </td>
                        <td className="py-3 text-right">
                          <div className="flex items-center justify-end space-x-2">
                            <div className="w-16 bg-[#EFE3D0] dark:bg-[#242825] h-1.5 rounded-full overflow-hidden">
                              <div
                                className="bg-[#253B35] dark:bg-[#E76F45] dark:bg-[#E6A65D] h-full rounded-full"
                                style={{ width: `${Math.min(course.avg_completion_rate ?? course.completion_rate ?? 0, 100)}%` }}
                              />
                            </div>
                            <span className="font-bold text-[#1D2421] dark:text-[#F4EBDD] w-10 text-right">
                              {course.avg_completion_rate ?? course.completion_rate ?? 0}%
                            </span>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* System Health Strip */}
      <div className="bg-white dark:bg-[#1C1F1D] p-6 rounded-2xl border border-[#E2D5C1] dark:border-[#2C312E] flex flex-wrap items-center justify-between gap-4 shadow-sm">
        <div className="flex items-center space-x-3">
          <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-500">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <div>
            <h4 className="text-xs font-bold text-[#1D2421] dark:text-[#F4EBDD]">Edu-Flow System Infrastructure</h4>
            <p className="text-[11px] font-mono text-[#5C6660] dark:text-[#A39B8E]">PostgreSQL Relational Storage • Redis PubSub Signaling • Multi-LLM Orchestration</p>
          </div>
        </div>

        <div className="flex items-center space-x-3 text-xs font-mono">
          <div className="px-3 py-1.5 rounded-lg bg-[#EFE3D0] dark:bg-[#242825] text-[#1D2421] dark:text-[#F4EBDD]/85 border border-[#E2D5C1] dark:border-[#2C312E]">
            Database: <strong className="text-[#1D2421] dark:text-[#F4EBDD]">{health.database || 'CONNECTED'}</strong>
          </div>
          <div className="px-3 py-1.5 rounded-lg bg-[#EFE3D0] dark:bg-[#242825] text-[#1D2421] dark:text-[#F4EBDD]/85 border border-[#E2D5C1] dark:border-[#2C312E]">
            Status: <strong className="text-emerald-500">{health.status || 'HEALTHY'}</strong>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AdminDashboard;
