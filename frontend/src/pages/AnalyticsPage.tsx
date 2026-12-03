import React, { useState, useEffect } from 'react';
import { adaptiveApi } from '../services/api';
import {
  BarChart, Bar, LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid
} from 'recharts';
import {
  Brain, Award, AlertCircle, ArrowUpRight, CheckCircle2,
  Sparkles, RefreshCw, Layers, TrendingUp, Compass, Clock
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { PageHeader } from '../components/common/PageHeader';
import { StatePanel } from '../components/common/StatePanel';
import {
  BlurText,
  CountUp,
  SpotlightCard,
  StaggerGrid,
  StaggerItem,
} from '../components/common/ReactBitsPrimitives';

export const AnalyticsPage: React.FC = () => {
  const [analytics, setAnalytics] = useState<any | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const fetchAnalytics = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await adaptiveApi.getStudentAnalytics();
      setAnalytics(data);
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Failed to load learning analytics.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    document.title = 'EduFlow | Student Learning Analytics';
    fetchAnalytics();
  }, []);

  // Format concepts for BarChart
  const conceptBarData = analytics?.concept_mastery_breakdown?.all_concepts?.map((c: any) => ({
    name: c.concept.length > 14 ? c.concept.slice(0, 14) + '...' : c.concept,
    fullName: c.concept,
    mastery: c.score_percentage,
    attempts: c.attempts,
    status: c.status
  })) || [];

  // Format quiz trend for LineChart
  const quizLineData = analytics?.quiz_performance_trends?.map((q: any, idx: number) => ({
    attempt: `Quiz #${idx + 1}`,
    score: q.score_percentage
  })) || [];

  const totalCoursesEnrolled = Number(analytics?.total_courses_enrolled ?? 0);
  const totalQuizzesCompleted = Number(analytics?.total_quizzes_completed ?? 0);
  const hasQuizScore = totalQuizzesCompleted > 0 && analytics?.avg_quiz_score != null;
  const allConceptsCount = analytics?.concept_mastery_breakdown?.all_concepts?.length ?? 0;
  const masteredCount = analytics?.concept_mastery_breakdown?.mastered?.length ?? 0;
  const revisionCount = analytics?.revision_recommendations?.length ?? 0;

  return (
    <div className="space-y-6 font-sans pb-12">
      <PageHeader
        palette="warm"
        kicker="LEARNING INTELLIGENCE • ANALYTICS"
        kickerIcon={<Brain className="w-3.5 h-3.5 text-[#E76F45] dark:text-[#E6A65D]" />}
        title="Student Learning Intelligence & Analytics"
        subtitle="Grounded concept mastery, learning difficulty indicators, and personalized revision recommendations."
        actions={
          <button
            type="button"
            onClick={fetchAnalytics}
            disabled={loading}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-mono font-bold bg-[#FAF6EE] dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#2C312E] text-[#1D2421] dark:text-[#F4EBDD] hover:bg-[#EFE3D0] dark:hover:bg-[#2C312E]/60 transition interactive-btn disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh Analytics</span>
          </button>
        }
      />

      {loading ? (
        <StatePanel
          variant="loading"
          title="Loading your learning records"
          message="Computing concept mastery, quiz trends, and revision priorities..."
        />
      ) : error ? (
        <StatePanel
          variant="error"
          title="Unable to load learning analytics"
          message={error}
          actionLabel="Retry"
          onAction={fetchAnalytics}
        />
      ) : (
        <>
          {/* Grounded Narrative Summary Card */}
          <SpotlightCard
            spotlightColor="rgba(231, 111, 69, 0.12)"
            className="bg-[#EFE3D0] dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#2C312E] rounded-3xl p-6 shadow-sm"
          >
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-2xl bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#D5C5AE] dark:border-[#2C312E] flex items-center justify-center text-[#E76F45] dark:text-[#E6A65D] shrink-0">
                <Sparkles className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <BlurText
                  as="h2"
                  text="AI Learning Intelligence Summary"
                  className="font-display text-base font-extrabold text-[#1D2421] dark:text-[#F4EBDD] tracking-tight"
                />
                <p className="text-xs sm:text-sm text-[#5C6660] dark:text-[#F4EBDD]/85 mt-1.5 leading-relaxed">
                  {analytics?.narrative_summary || 'Not enough learning data yet.'}
                </p>
                {analytics?.observed_learning_preferences?.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 mt-3.5">
                    <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#5C6660] dark:text-[#A39B8E]">
                      Observed Style:
                    </span>
                    {analytics.observed_learning_preferences.map((pref: string, idx: number) => (
                      <span
                        key={idx}
                        className="px-2.5 py-1 rounded-full text-[11px] font-mono font-semibold bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#D5C5AE] dark:border-[#2C312E] text-[#E76F45] dark:text-[#E6A65D]"
                      >
                        {pref}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </SpotlightCard>

          {/* Metric KPI Cards */}
          <StaggerGrid className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <StaggerItem>
              <SpotlightCard
                spotlightColor="rgba(37, 59, 53, 0.12)"
                className="h-full rounded-2xl bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] p-5 hover:border-[#E76F45]/60 dark:hover:border-[#E6A65D]/50 shadow-[0_4px_18px_-8px_rgba(37,59,53,0.12)] dark:shadow-none transition-colors"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#5C6660] dark:text-[#A39B8E] truncate">
                      Course Progress
                    </span>
                    <div className="p-1.5 rounded-lg bg-[#EFE3D0] text-[#253B35] dark:bg-[#E6A65D]/15 dark:text-[#E6A65D] shrink-0">
                      <TrendingUp className="w-4 h-4" aria-hidden="true" />
                    </div>
                  </div>
                  <div className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#253B35] dark:text-[#E6A65D]">
                    {totalCoursesEnrolled > 0 ? (
                      <CountUp to={Math.round(Number(analytics?.overall_course_progress ?? 0))} suffix="%" />
                    ) : (
                      '—'
                    )}
                  </div>
                  <div className="text-[11px] font-medium text-[#5C6660] dark:text-[#A39B8E] truncate">
                    {totalCoursesEnrolled > 0
                      ? `Across ${totalCoursesEnrolled} enrolled courses`
                      : 'No courses enrolled yet'}
                  </div>
                </div>
              </SpotlightCard>
            </StaggerItem>

            <StaggerItem>
              <SpotlightCard
                spotlightColor="rgba(16, 185, 129, 0.12)"
                className="h-full rounded-2xl bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] p-5 hover:border-[#E76F45]/60 dark:hover:border-[#E6A65D]/50 shadow-[0_4px_18px_-8px_rgba(37,59,53,0.12)] dark:shadow-none transition-colors"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#5C6660] dark:text-[#A39B8E] truncate">
                      Average Quiz Accuracy
                    </span>
                    <div className="p-1.5 rounded-lg bg-emerald-50 text-[#059669] dark:bg-emerald-500/15 dark:text-[#34D399] shrink-0">
                      <Award className="w-4 h-4" aria-hidden="true" />
                    </div>
                  </div>
                  <div className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#059669] dark:text-[#34D399]">
                    {hasQuizScore ? (
                      <CountUp to={Math.round(Number(analytics.avg_quiz_score))} suffix="%" />
                    ) : (
                      '—'
                    )}
                  </div>
                  <div className="text-[11px] font-medium text-[#5C6660] dark:text-[#A39B8E] truncate">
                    {totalQuizzesCompleted > 0
                      ? `${totalQuizzesCompleted} total quizzes evaluated`
                      : 'Insufficient quiz attempts yet'}
                  </div>
                </div>
              </SpotlightCard>
            </StaggerItem>

            <StaggerItem>
              <SpotlightCard
                spotlightColor="rgba(231, 111, 69, 0.12)"
                className="h-full rounded-2xl bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] p-5 hover:border-[#E76F45]/60 dark:hover:border-[#E6A65D]/50 shadow-[0_4px_18px_-8px_rgba(37,59,53,0.12)] dark:shadow-none transition-colors"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#5C6660] dark:text-[#A39B8E] truncate">
                      Mastered Concepts
                    </span>
                    <div className="p-1.5 rounded-lg bg-[#E76F45]/12 text-[#E76F45] dark:bg-[#E76F45]/15 dark:text-[#F0835A] shrink-0">
                      <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                    </div>
                  </div>
                  <div className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#E76F45] dark:text-[#F0835A]">
                    {allConceptsCount > 0 ? <CountUp to={masteredCount} /> : '—'}
                  </div>
                  <div className="text-[11px] font-medium text-[#5C6660] dark:text-[#A39B8E] truncate">
                    {allConceptsCount > 0
                      ? 'Score ≥ 75% on objective checks'
                      : 'No objective checks yet'}
                  </div>
                </div>
              </SpotlightCard>
            </StaggerItem>

            <StaggerItem>
              <SpotlightCard
                spotlightColor="rgba(217, 164, 65, 0.12)"
                className="h-full rounded-2xl bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] p-5 hover:border-[#E76F45]/60 dark:hover:border-[#E6A65D]/50 shadow-[0_4px_18px_-8px_rgba(37,59,53,0.12)] dark:shadow-none transition-colors"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#5C6660] dark:text-[#A39B8E] truncate">
                      Revision Required
                    </span>
                    <div className="p-1.5 rounded-lg bg-[#D9A441]/15 text-[#B45309] dark:bg-[#D9A441]/15 dark:text-[#E6A65D] shrink-0">
                      <Clock className="w-4 h-4" aria-hidden="true" />
                    </div>
                  </div>
                  <div className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#D9A441] dark:text-[#E6A65D]">
                    {allConceptsCount > 0 ? <CountUp to={revisionCount} /> : '—'}
                  </div>
                  <div className="text-[11px] font-medium text-[#5C6660] dark:text-[#A39B8E] truncate">
                    {allConceptsCount > 0
                      ? 'Topics needing targeted practice'
                      : 'No revision flags yet'}
                  </div>
                </div>
              </SpotlightCard>
            </StaggerItem>
          </StaggerGrid>

          {/* Charts Row */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Concept Mastery Bar Chart */}
            <SpotlightCard
              spotlightColor="rgba(231, 111, 69, 0.08)"
              className="bg-[#FAF6EE] dark:bg-[#1C1F1D] rounded-3xl p-6 border border-[#E2D5C1] dark:border-[#2C312E] shadow-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4 pb-3 border-b border-[#E2D5C1] dark:border-[#2C312E]">
                <h3 className="font-display text-sm font-extrabold text-[#1D2421] dark:text-[#F4EBDD] flex items-center gap-2">
                  <Layers className="w-4 h-4 text-[#E76F45] dark:text-[#E6A65D]" aria-hidden="true" />
                  <span>Concept-Wise Mastery Breakdown</span>
                </h3>
                <span className="px-2.5 py-0.5 rounded-full bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] text-[10px] font-mono font-bold text-[#5C6660] dark:text-[#A39B8E]">
                  Threshold: 75% Proficient
                </span>
              </div>
              {conceptBarData.length === 0 ? (
                <div className="h-64 rounded-2xl border border-dashed border-[#D5C5AE] dark:border-[#2C312E] bg-[#EFE3D0]/35 dark:bg-[#181B19]/60 flex flex-col items-center justify-center p-6 text-center space-y-2">
                  <Layers className="w-6 h-6 text-[#A39B8E]" aria-hidden="true" />
                  <p className="text-xs text-[#5C6660] dark:text-[#A39B8E] max-w-xs leading-relaxed">
                    Not enough learning data yet. Complete lessons and quizzes to view concept mastery.
                  </p>
                </div>
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={conceptBarData} margin={{ top: 10, right: 10, left: -20, bottom: 20 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#A39B8E" opacity={0.2} />
                      <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#8C8478' }} angle={-25} textAnchor="end" />
                      <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#8C8478' }} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#1C1F1D',
                          borderColor: '#2C312E',
                          borderRadius: '12px',
                          fontSize: '12px',
                          color: '#F4EBDD',
                        }}
                        formatter={(val: any, _name: any, item: any) => [`${val}% (Attempts: ${item.payload.attempts})`, item.payload.fullName]}
                      />
                      <Bar dataKey="mastery" fill="#E76F45" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </SpotlightCard>

            {/* Quiz Performance Trends Line Chart */}
            <SpotlightCard
              spotlightColor="rgba(217, 164, 65, 0.08)"
              className="bg-[#FAF6EE] dark:bg-[#1C1F1D] rounded-3xl p-6 border border-[#E2D5C1] dark:border-[#2C312E] shadow-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4 pb-3 border-b border-[#E2D5C1] dark:border-[#2C312E]">
                <h3 className="font-display text-sm font-extrabold text-[#1D2421] dark:text-[#F4EBDD] flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-[#D9A441] dark:text-[#E6A65D]" aria-hidden="true" />
                  <span>Quiz Score Progression</span>
                </h3>
                <span className="px-2.5 py-0.5 rounded-full bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] text-[10px] font-mono font-bold text-[#5C6660] dark:text-[#A39B8E]">
                  Target: ≥ 80% Mastery
                </span>
              </div>
              {quizLineData.length === 0 ? (
                <div className="h-64 rounded-2xl border border-dashed border-[#D5C5AE] dark:border-[#2C312E] bg-[#EFE3D0]/35 dark:bg-[#181B19]/60 flex flex-col items-center justify-center p-6 text-center space-y-2">
                  <TrendingUp className="w-6 h-6 text-[#A39B8E]" aria-hidden="true" />
                  <p className="text-xs text-[#5C6660] dark:text-[#A39B8E] max-w-xs leading-relaxed">
                    Not enough learning data yet. Take quizzes to view your performance trajectory.
                  </p>
                </div>
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={quizLineData} margin={{ top: 10, right: 10, left: -20, bottom: 20 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#A39B8E" opacity={0.2} />
                      <XAxis dataKey="attempt" tick={{ fontSize: 11, fill: '#8C8478' }} />
                      <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#8C8478' }} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#1C1F1D',
                          borderColor: '#2C312E',
                          borderRadius: '12px',
                          fontSize: '12px',
                          color: '#F4EBDD',
                        }}
                        formatter={(val: any) => [`${val}%`, 'Score']}
                      />
                      <Line
                        type="monotone"
                        dataKey="score"
                        stroke="#D9A441"
                        strokeWidth={3}
                        dot={{ r: 4, fill: '#E76F45', stroke: '#FAF6EE', strokeWidth: 1.5 }}
                        activeDot={{ r: 6, fill: '#E76F45' }}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
            </SpotlightCard>
          </div>

          {/* Revision Recommendations Section */}
          <div className="bg-[#FAF6EE] dark:bg-[#1C1F1D] rounded-3xl p-6 border border-[#E2D5C1] dark:border-[#2C312E] shadow-sm">
            <h3 className="font-display text-sm font-extrabold text-[#1D2421] dark:text-[#F4EBDD] flex items-center gap-2 mb-3.5">
              <AlertCircle className="w-4 h-4 text-[#D9A441] dark:text-[#E6A65D]" aria-hidden="true" />
              <span>Evidence-Grounded Revision Recommendations</span>
            </h3>
            {revisionCount === 0 ? (
              <div className="p-4 rounded-2xl bg-[#EFE3D0]/60 dark:bg-[#242825]/60 border border-[#E2D5C1] dark:border-[#2C312E] text-xs text-[#5C6660] dark:text-[#A39B8E]">
                {allConceptsCount === 0
                  ? 'No revision flags yet. Recommendations will appear here once quiz and lesson checks are recorded.'
                  : 'Great job! No urgent concepts require revision at this time. All tracked concepts meet mastery expectations.'}
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {analytics?.revision_recommendations?.map((rec: any, idx: number) => (
                  <SpotlightCard
                    key={idx}
                    spotlightColor="rgba(231, 111, 69, 0.08)"
                    className="p-4 rounded-2xl border border-[#D5C5AE] dark:border-[#2C312E] bg-[#EFE3D0] dark:bg-[#242825] flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-mono font-bold text-[#1D2421] dark:text-[#F4EBDD] uppercase tracking-wider truncate">
                          {rec.concept}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase shrink-0 ${
                          rec.urgency === 'high'
                            ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-400'
                            : 'bg-[#D9A441]/20 text-[#9A6B16] dark:bg-[#D9A441]/20 dark:text-[#E6A65D]'
                        }`}>
                          {rec.urgency} Priority
                        </span>
                      </div>
                      <p className="text-xs text-[#5C6660] dark:text-[#F4EBDD]/85 mt-2 leading-relaxed">
                        {rec.reason}
                      </p>
                    </div>
                    <div className="mt-3 pt-3 border-t border-[#D5C5AE] dark:border-[#2C312E] flex items-center justify-between text-[11px]">
                      <span className="text-[#5C6660] dark:text-[#A39B8E] font-mono font-medium">
                        Mastery: {rec.current_mastery_percentage}%
                      </span>
                      <Link
                        to="/explore"
                        className="text-[#E76F45] dark:text-[#E6A65D] hover:underline font-mono font-bold flex items-center gap-1"
                      >
                        <span>Review Lesson</span>
                        <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </Link>
                    </div>
                  </SpotlightCard>
                ))}
              </div>
            )}
          </div>

          {/* Recent Adaptive Interventions */}
          {analytics?.recent_interventions?.length > 0 && (
            <div className="bg-[#FAF6EE] dark:bg-[#1C1F1D] rounded-3xl p-6 border border-[#E2D5C1] dark:border-[#2C312E] shadow-sm">
              <h3 className="font-display text-sm font-extrabold text-[#1D2421] dark:text-[#F4EBDD] flex items-center gap-2 mb-3.5">
                <Compass className="w-4 h-4 text-[#E76F45] dark:text-[#E6A65D]" aria-hidden="true" />
                <span>Recent Adaptive Tutor Interventions</span>
              </h3>
              <div className="space-y-3">
                {analytics.recent_interventions.map((int: any, idx: number) => (
                  <div key={idx} className="p-3.5 rounded-2xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] flex items-start gap-3">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 flex-shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#1D2421] dark:text-[#F4EBDD] capitalize">
                          {int.decision_type?.replace(/_/g, ' ')} {int.concept ? `• ${int.concept}` : ''}
                        </span>
                        <span className="text-[10px] font-mono text-[#5C6660] dark:text-[#A39B8E]">
                          {int.created_at ? new Date(int.created_at).toLocaleDateString() : 'Recent'}
                        </span>
                      </div>
                      <p className="text-xs text-[#5C6660] dark:text-[#F4EBDD]/85 mt-1 leading-relaxed">
                        {int.rationale}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
