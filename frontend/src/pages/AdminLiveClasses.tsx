import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { Video, Users, Clock, CheckCircle2, Radio, UserCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { StatePanel } from '../components/common/StatePanel';
import { buildApiUrl } from '../services/api';

export const AdminLiveClasses: React.FC = () => {
  const { getStoredToken } = useAuth();
  const [classes, setClasses] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedClass, setSelectedClass] = useState<any | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const handleEndClass = async (classId: number) => {
    if (!window.confirm('End this live class session now?')) return;
    setActionError(null);
    try {
      const token = getStoredToken();
      const res = await fetch(buildApiUrl(`/api/v1/live-classes/${classId}/end`), {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || `HTTP ${res.status}: Failed to end live class.`);
      }
      fetchLiveClasses();
    } catch (err: any) {
      setActionError(err.message || 'Failed to end live class.');
    }
  };

  const fetchLiveClasses = async () => {
    setLoading(true);
    setError(null);
    try {
      const token = getStoredToken();
      const res = await fetch(buildApiUrl('/api/v1/admin/live-classes'), {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}: Failed to fetch live class directory.`);
      const data = await res.json();
      setClasses(data);
    } catch (err: any) {
      console.error("Fetch admin live classes error:", err);
      setError(err.message || "Failed to load live classes");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLiveClasses();
  }, []);

  return (
    <div className="space-y-6 max-w-7xl mx-auto font-sans pb-12">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white dark:bg-[#1C1F1D] text-[#1D2421] dark:text-[#F4EBDD] p-6 md:p-8 rounded-3xl border border-[#E2D5C1] dark:border-[#2C312E] shadow-sm">
        <div>
          <h1 className="font-display text-2xl md:text-3xl font-extrabold text-[#1D2421] dark:text-[#F4EBDD] tracking-tight flex items-center space-x-3">
            <div className="p-2 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] text-[#E76F45] dark:text-[#E6A65D] border border-[#E2D5C1] dark:border-[#2C312E]">
              <Video className="w-6 h-6" />
            </div>
            <span>Live Class Management</span>
          </h1>
          <p className="text-xs text-[#5C6660] dark:text-[#A39B8E] mt-1.5 font-mono">
            EDUFLOW ADMIN • CLASSROOM MONITORING • PARTICIPANT ROSTERS
          </p>
        </div>
      </div>

      {actionError && (
        <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs font-mono flex items-center justify-between">
          <span>{actionError}</span>
          <button type="button" onClick={() => setActionError(null)} className="font-bold">✕</button>
        </div>
      )}

      {/* Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Classes Table */}
        <div className="lg:col-span-2 bg-white dark:bg-[#1C1F1D] rounded-2xl border border-[#E2D5C1] dark:border-[#2C312E] overflow-hidden shadow-sm">
          {loading ? (
            <StatePanel variant="loading" title="Loading live classrooms" message="Fetching active and scheduled live classes..." className="border-0 rounded-none" />
          ) : error ? (
            <div className="p-4">
              <StatePanel variant="error" title="Failed to load live classes" message={error} actionLabel="Retry" onAction={fetchLiveClasses} />
            </div>
          ) : classes.length === 0 ? (
            <StatePanel variant="empty" title="No live classes found" message="No live classes have been scheduled or recorded yet." className="border-0 rounded-none" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs font-sans">
                <thead className="bg-[#EFE3D0] dark:bg-[#242825] border-b border-[#E2D5C1] dark:border-[#2C312E] font-mono uppercase text-[10px] text-[#5C6660] dark:text-[#A39B8E] tracking-wider">
                  <tr>
                    <th className="p-4">Live Class</th>
                    <th className="p-4">Instructor</th>
                    <th className="p-4">Status</th>
                    <th className="p-4">Present</th>
                    <th className="p-4 text-right">Roster</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2D5C1] dark:divide-[#2C312E] font-mono">
                  {classes.map((c: any) => (
                    <tr 
                      key={c.id} 
                      className={`hover:bg-[#EFE3D0] dark:hover:bg-[#242825] cursor-pointer transition-colors ${
                        selectedClass?.id === c.id ? 'bg-[#EFE3D0] dark:bg-[#242825] border-l-4 border-[#253B35] dark:border-[#E6A65D]' : ''
                      }`}
                      onClick={() => setSelectedClass(c)}
                    >
                      <td className="p-4">
                        <div className="font-bold text-[#1D2421] dark:text-[#F4EBDD] font-sans text-sm">{c.title}</div>
                        <div className="text-[11px] text-[#5C6660] dark:text-[#A39B8E]">Code: <strong className="text-[#E76F45] dark:text-[#E6A65D]">{c.class_code}</strong></div>
                      </td>
                      <td className="p-4">
                        <div className="font-semibold text-[#1D2421] dark:text-[#F4EBDD] font-sans">{c.teacher_name}</div>
                        <div className="text-[11px] text-[#5C6660] dark:text-[#A39B8E]">{c.teacher_email}</div>
                      </td>
                      <td className="p-4">
                        {c.status === 'LIVE' ? (
                          <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 text-[10px] font-bold uppercase flex items-center space-x-1.5 w-fit">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping inline-block" />
                            <span>LIVE</span>
                          </span>
                        ) : (
                          <span className="px-2.5 py-0.5 rounded-full bg-[#EFE3D0] dark:bg-[#242825] text-[#5C6660] dark:text-[#A39B8E] border border-[#E2D5C1] dark:border-[#2C312E] text-[10px] font-bold uppercase">
                            {c.status}
                          </span>
                        )}
                      </td>
                      <td className="p-4">
                        <span className="font-bold text-[#E76F45] dark:text-[#E6A65D]">
                          {c.connected_count} Present
                        </span>
                      </td>
                      <td className="p-4 text-right space-x-2">
                        {c.status === 'LIVE' && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleEndClass(c.id);
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/30 text-[11px] font-bold hover:bg-rose-500/20"
                          >
                            End
                          </button>
                        )}
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedClass(c);
                          }}
                          className="interactive-btn px-3 py-1.5 rounded-lg bg-[#EFE3D0] dark:bg-[#242825] text-[#1D2421] dark:text-[#F4EBDD] hover:bg-[#E2D5C1]/80 dark:hover:bg-[#2C312E]/60 text-[11px] font-bold border border-[#E2D5C1] dark:border-[#2C312E]"
                        >
                          Inspect Roster →
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Participant Roster Details Side Panel */}
        <div className="bg-white dark:bg-[#1C1F1D] p-6 rounded-2xl border border-[#E2D5C1] dark:border-[#2C312E] space-y-4 shadow-sm">
          <h3 className="text-sm font-extrabold text-[#1D2421] dark:text-[#F4EBDD] flex items-center space-x-2">
            <Users className="w-4 h-4 text-[#E76F45] dark:text-[#E6A65D]" />
            <span>Participant Roster Audit</span>
          </h3>

          {!selectedClass ? (
            <StatePanel variant="empty" title="No class selected" message="Click a live class row to inspect authenticated student join records." />
          ) : (
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] space-y-1">
                <div className="font-bold text-xs text-[#1D2421] dark:text-[#F4EBDD]">{selectedClass.title}</div>
                <div className="text-[11px] font-mono text-[#5C6660] dark:text-[#A39B8E]">Instructor: {selectedClass.teacher_name}</div>
                <div className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400 font-bold">
                  Status: {selectedClass.status} ({selectedClass.connected_count} Connected)
                </div>
              </div>

              {(!selectedClass.roster || selectedClass.roster.length === 0) ? (
                <div className="p-6 text-center text-xs font-mono text-[#5C6660] dark:text-[#A39B8E]">
                  No students have joined this class yet.
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
                  {selectedClass.roster.map((st: any) => (
                    <div key={st.student_id} className="p-3 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] space-y-1 text-xs font-mono">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-[#1D2421] dark:text-[#F4EBDD] font-sans">{st.full_name}</span>
                        {st.connection_status === 'CONNECTED' ? (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 text-[10px] font-bold">
                            ● CONNECTED
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-[#FAF6EE]0/10 text-[#5C6660] border border-[#D5C5AE]/30 text-[10px] font-bold">
                            DISCONNECTED
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#5C6660] dark:text-[#A39B8E]">{st.email}</div>
                      <div className="text-[10px] text-[#5C6660] dark:text-[#A39B8E] pt-1 flex justify-between">
                        <span>Joined: {st.joined_at ? new Date(st.joined_at).toLocaleTimeString() : 'N/A'}</span>
                        {st.left_at && <span>Left: {new Date(st.left_at).toLocaleTimeString()}</span>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default AdminLiveClasses;
