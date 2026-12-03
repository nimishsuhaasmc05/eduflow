import React, { useEffect, useState } from 'react';
import { analyticsApi } from '../../services/api';
import { Users, RefreshCw } from 'lucide-react';
import { SpotlightCard } from '../common/ReactBitsPrimitives';

interface StudentRosterItem {
  id: number;
  name: string;
  email: string;
  attention: string;
  confusion: string;
  progress_percentage: number;
  status: string;
  interventions: number;
}

interface StudentAnalyticsTableProps {
  courseId?: number | null;
  onSelectStudent?: (studentId: number, studentName: string) => void;
}

export const StudentAnalyticsTable: React.FC<StudentAnalyticsTableProps> = ({ courseId, onSelectStudent }) => {
  const [students, setStudents] = useState<StudentRosterItem[]>([]);
  const [loading, setLoading] = useState<boolean>(false);

  useEffect(() => {
    if (!courseId) {
      setStudents([]);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    analyticsApi.getCourseStudents(courseId)
      .then((data) => {
        if (!cancelled) setStudents(Array.isArray(data) ? data : []);
      })
      .catch((err) => {
        if (!cancelled) {
          setStudents([]);
          console.warn('Failed to load students:', err);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [courseId]);

  return (
    <SpotlightCard
      spotlightColor="rgba(231, 111, 69, 0.08)"
      className="bg-[#FAF6EE] dark:bg-[#1C1F1D] rounded-3xl p-6 md:p-8 border border-[#D5C5AE] dark:border-[#2C312E] space-y-5 shadow-[0_6px_24px_-10px_rgba(37,59,53,0.12)] dark:shadow-none font-sans"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] text-[#253B35] dark:text-[#E6A65D] shrink-0">
            <Users className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-display font-extrabold text-[#1D2421] dark:text-[#F4EBDD] tracking-tight">
              Enrolled Learner Telemetry Roster
            </h3>
            <p className="text-[11px] text-[#5C6660] dark:text-[#A39B8E]">
              {onSelectStudent ? 'Select a learner row to inspect adaptive profile & telemetry' : 'Course-wide learner engagement and progress snapshot'}
            </p>
          </div>
        </div>
        <span className="self-start sm:self-auto px-3 py-1 rounded-full bg-[#EFE3D0] dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#2C312E] text-[11px] text-[#253B35] dark:text-[#E6A65D] font-mono font-bold">
          {students.length} Active Learners Monitored
        </span>
      </div>

      {loading ? (
        <div className="p-8 rounded-2xl border border-[#E2D5C1] dark:border-[#2C312E] bg-[#EFE3D0]/40 dark:bg-[#242825]/40 text-center text-xs text-[#E76F45] dark:text-[#E6A65D] font-mono font-bold flex items-center justify-center gap-2">
          <RefreshCw className="w-4 h-4 animate-spin motion-reduce:animate-none" />
          <span>Fetching database learner telemetry...</span>
        </div>
      ) : students.length === 0 ? (
        <div className="p-8 rounded-2xl border border-dashed border-[#D5C5AE] dark:border-[#2C312E] bg-[#EFE3D0]/30 dark:bg-[#181B19]/60 text-center space-y-1.5">
          <p className="text-xs font-bold text-[#1D2421] dark:text-[#F4EBDD]">No enrolled learner telemetry recorded yet.</p>
          <p className="text-[11px] font-mono text-[#5C6660] dark:text-[#A39B8E]">
            Waiting for students to enroll or share opt-in affective telemetry.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-[#E2D5C1] dark:border-[#2C312E] bg-white/70 dark:bg-[#181B19]/60">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#EFE3D0]/80 dark:bg-[#242825] border-b border-[#E2D5C1] dark:border-[#2C312E] text-[#5C6660] dark:text-[#A39B8E] uppercase font-mono font-bold text-[10px] tracking-wider">
                <th className="py-3.5 px-4">Student Name</th>
                <th className="py-3.5 px-4">Avg Attention</th>
                <th className="py-3.5 px-4">Avg Confusion</th>
                <th className="py-3.5 px-4">Progress</th>
                <th className="py-3.5 px-4">Affective Status</th>
                <th className="py-3.5 px-4 text-right">Interventions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2D5C1] dark:divide-[#2C312E]/80">
              {students.map((st, idx) => {
                const progress = Math.max(0, Math.min(100, Number(st.progress_percentage ?? 0)));
                return (
                  <tr
                    key={`student-row-${st.id}-${idx}`}
                    onClick={() => onSelectStudent?.(st.id, st.name)}
                    className={`hover:bg-[#EFE3D0]/50 dark:hover:bg-[#242825]/70 transition-colors ${onSelectStudent ? 'cursor-pointer' : ''}`}
                  >
                    <td className="py-3.5 px-4 font-semibold text-[#1D2421] dark:text-[#F4EBDD]">
                      <div className="font-bold">{st.name}</div>
                      <div className="text-[10px] text-[#5C6660] dark:text-[#A39B8E] font-mono font-normal">{st.email}</div>
                    </td>
                    <td className="py-3.5 px-4 font-mono tabular-nums text-[#253B35] dark:text-[#E6A65D] font-bold">
                      {st.attention || '—'}
                    </td>
                    <td className="py-3.5 px-4 font-mono tabular-nums text-[#9A6B16] dark:text-[#D9A441] font-bold">
                      {st.confusion || '—'}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-2 min-w-[96px]">
                        <div className="flex-1 h-1.5 rounded-full bg-[#EFE3D0] dark:bg-[#242825] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#253B35] dark:bg-[#E76F45] transition-all"
                            style={{ width: `${progress}%` }}
                          />
                        </div>
                        <span className="font-mono tabular-nums text-[11px] text-[#1D2421] dark:text-[#F4EBDD] font-bold w-9 text-right">
                          {progress}%
                        </span>
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-[10px] font-bold border whitespace-nowrap ${
                        st.status === 'Confusion Alert'
                          ? 'bg-[#D9A441]/15 text-[#9A6B16] dark:text-[#E6A65D] border-[#D9A441]/35'
                          : st.status === 'Needs Support'
                          ? 'bg-[#E76F45]/12 text-[#C84E26] dark:text-[#F0835A] border-[#E76F45]/35'
                          : 'bg-[#253B35]/10 text-[#253B35] dark:bg-emerald-500/15 dark:text-emerald-400 border-[#253B35]/20 dark:border-emerald-500/30'
                      }`}>
                        {st.status}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[#5C6660] dark:text-[#E5DCCD]">
                      {st.interventions} Adapts
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </SpotlightCard>
  );
};
