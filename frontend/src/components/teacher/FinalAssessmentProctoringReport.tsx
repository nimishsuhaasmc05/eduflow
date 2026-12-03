import React, { useEffect, useState } from 'react';
import { ShieldCheck, Eye, Clock, AlertTriangle, ChevronDown, ChevronUp } from 'lucide-react';
import { courseApi } from '../../services/api';
import type { TeacherProctoringReportResponse } from '../../types';

interface FinalAssessmentProctoringReportProps {
  courseId: number;
}

export const FinalAssessmentProctoringReport: React.FC<FinalAssessmentProctoringReportProps> = ({
  courseId,
}) => {
  const [loading, setLoading] = useState(true);
  const [report, setReport] = useState<TeacherProctoringReportResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [expandedAttemptId, setExpandedAttemptId] = useState<number | null>(null);
  const [approvingStudentId, setApprovingStudentId] = useState<number | null>(null);

  const loadReport = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await courseApi.getTeacherProctoringReport(courseId);
      setReport(res);
    } catch (err: any) {
      if (err?.response?.status === 404) {
        setReport(null);
      } else {
        setErrorMsg(err?.response?.data?.detail || 'Unable to load proctoring report.');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadReport();
  }, [courseId]);

  const handleApproveRetry = async (studentId: number) => {
    const reason = window.prompt('Optional reason for approving a single-use retry (logged in AuditLog):') ?? undefined;
    setApprovingStudentId(studentId);
    try {
      await courseApi.approveProctoringRetry(courseId, studentId, reason);
      await loadReport();
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.detail || 'Unable to approve student retry.');
    } finally {
      setApprovingStudentId(null);
    }
  };

  if (loading) {
    return (
      <div className="p-5 rounded-3xl bg-white dark:bg-[#0C1527] border border-slate-200 dark:border-[#1E3250] text-xs font-mono text-slate-500">
        Loading final assessment proctoring report...
      </div>
    );
  }

  if (errorMsg) {
    return (
      <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-500 text-xs">
        {errorMsg}
      </div>
    );
  }

  if (!report) {
    return null;
  }

  return (
    <div className="p-6 rounded-3xl bg-white dark:bg-[#0C1527] border border-slate-200 dark:border-[#1E3250] space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-[#1E3250] pb-4">
        <div className="flex items-center space-x-2.5">
          <ShieldCheck className="w-5 h-5 text-[#0EA5E9]" />
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
              Final Assessment Proctoring Report — {report.course_title}
            </h3>
            <p className="text-[11px] text-slate-500">
              Privacy-first metadata log. Flagged items are labeled neutrally as &ldquo;event requiring review&rdquo;
              and never auto-fail students.
            </p>
          </div>
        </div>
        <div className="flex items-center space-x-3 text-xs font-mono">
          <span className="px-3 py-1 rounded-xl bg-slate-100 dark:bg-[#070D18] border border-slate-200 dark:border-[#1E3250]">
            Attempts: <strong>{report.total_attempts}</strong>
          </span>
          <span className="px-3 py-1 rounded-xl bg-slate-100 dark:bg-[#070D18] border border-slate-200 dark:border-[#1E3250]">
            Total Monitoring Events: <strong>{report.total_monitoring_events}</strong>
          </span>
        </div>
      </div>

      {/* Aggregate Event Type Breakdown */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        {Object.entries(report.event_type_counts).map(([eventType, count]) => (
          <div
            key={eventType}
            className="p-3 rounded-2xl bg-slate-50 dark:bg-[#070D18] border border-slate-200 dark:border-[#1E3250] text-center"
          >
            <div className="text-[10px] font-mono text-slate-500 truncate" title={eventType}>
              {eventType}
            </div>
            <div className="text-lg font-extrabold font-mono text-slate-900 dark:text-white mt-0.5">{count}</div>
          </div>
        ))}
      </div>

      {/* Per-Attempt Table */}
      {report.attempts.length === 0 ? (
        <div className="text-xs text-slate-500 py-4 text-center">
          No final assessment attempts recorded for this course yet.
        </div>
      ) : (
        <div className="space-y-2.5">
          {report.attempts.map((att) => {
            const isExpanded = expandedAttemptId === att.attempt_id;
            const hasEvents = att.total_events > 0;
            return (
              <div
                key={att.attempt_id}
                className="rounded-2xl border border-slate-200 dark:border-[#1E3250] bg-slate-50/60 dark:bg-[#070D18] overflow-hidden"
              >
                <div className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="font-bold text-slate-900 dark:text-white">
                      {att.student_name}{' '}
                      <span className="font-normal text-slate-400">({att.student_email})</span>
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                      Attempt #{att.attempt_id} • Status: <strong className="uppercase">{att.status}</strong>
                      {att.score_percentage !== null && att.score_percentage !== undefined && (
                        <> • Score: <strong>{att.score_percentage}%</strong></>
                      )}{' '}
                      • Tech: {att.technical_status}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                    <span className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#0C1527] border border-slate-200 dark:border-[#1E3250]">
                      Events: <strong>{att.total_events}</strong>
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#0C1527] border border-slate-200 dark:border-[#1E3250]">
                      Face Absence: <strong>{att.face_absence_duration_seconds}s</strong>
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#0C1527] border border-slate-200 dark:border-[#1E3250]">
                      Cam Drops: <strong>{att.camera_interruptions}</strong>
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#0C1527] border border-slate-200 dark:border-[#1E3250]">
                      Focus Changes: <strong>{att.focus_changes}</strong>
                    </span>
                    <span
                      className={`px-2.5 py-1 rounded-lg font-bold flex items-center space-x-1 ${
                        hasEvents
                          ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/30'
                          : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30'
                      }`}
                    >
                      {hasEvents ? <AlertTriangle className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                      <span>{att.review_label}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setExpandedAttemptId(isExpanded ? null : att.attempt_id)}
                      className="px-2.5 py-1 rounded-lg bg-[#0EA5E9]/10 text-[#0EA5E9] font-bold flex items-center space-x-1"
                    >
                      <span>Timeline</span>
                      {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    </button>
                    {att.status === 'abandoned' && (
                      <button
                        type="button"
                        disabled={approvingStudentId === att.student_id}
                        onClick={() => void handleApproveRetry(att.student_id)}
                        className="px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 font-bold disabled:opacity-50"
                      >
                        {approvingStudentId === att.student_id ? 'Approving...' : 'Approve Retry'}
                      </button>
                    )}
                  </div>
                </div>

                {isExpanded && (
                  <div className="px-4 pb-4 pt-2 border-t border-slate-200 dark:border-[#1E3250] space-y-1.5 text-xs">
                    {att.events.length === 0 ? (
                      <div className="text-slate-500 font-mono text-[11px]">
                        No monitoring events recorded during this attempt.
                      </div>
                    ) : (
                      att.events.map((ev) => (
                        <div
                          key={ev.id}
                          className="flex flex-wrap items-center justify-between gap-2 p-2 rounded-xl bg-white dark:bg-[#0C1527] border border-slate-200 dark:border-[#1E3250] font-mono text-[11px]"
                        >
                          <div className="flex items-center space-x-2">
                            <Clock className="w-3.5 h-3.5 text-[#0EA5E9]" />
                            <span>{new Date(ev.event_timestamp).toLocaleString()}</span>
                            <span className="font-bold text-slate-900 dark:text-white">{ev.event_type}</span>
                          </div>
                          <div className="text-slate-500">
                            Count: {ev.event_count}
                            {ev.duration_seconds !== null && ev.duration_seconds !== undefined
                              ? ` • Duration: ${ev.duration_seconds}s`
                              : ''}
                            {` • Status: ${ev.technical_status}`}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
