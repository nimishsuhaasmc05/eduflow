import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { UserCheck, Search, BookOpen, Video, CheckCircle2, XCircle } from 'lucide-react';
import { StatePanel } from '../components/common/StatePanel';
import { buildApiUrl } from '../services/api';

export const AdminTeacherManagement: React.FC = () => {
  const { getStoredToken } = useAuth();
  const [teachers, setTeachers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const fetchTeachers = async () => {
    setLoading(true);
    setError(null);
    try {
      const token = getStoredToken();
      const params = new URLSearchParams();
      if (search) params.append('search', search);

      const res = await fetch(buildApiUrl(`/api/v1/admin/teachers?${params.toString()}`), {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}: Failed to fetch teachers list.`);
      const data = await res.json();
      setTeachers(data);
    } catch (err: any) {
      console.error("Fetch teachers error:", err);
      setError(err.message || "Failed to load teacher directory");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTeachers();
  }, [search]);

  return (
    <div className="space-y-6 max-w-7xl mx-auto font-sans pb-12">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white dark:bg-[#1C1F1D] text-[#1D2421] dark:text-[#F4EBDD] p-6 md:p-8 rounded-3xl border border-[#E2D5C1] dark:border-[#2C312E] shadow-sm">
        <div>
          <h1 className="font-display text-2xl md:text-3xl font-extrabold text-[#1D2421] dark:text-[#F4EBDD] tracking-tight flex items-center space-x-3">
            <div className="p-2 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] text-[#E76F45] dark:text-[#E6A65D] border border-[#E2D5C1] dark:border-[#2C312E]">
              <UserCheck className="w-6 h-6" />
            </div>
            <span>Teacher Management</span>
          </h1>
          <p className="text-xs text-[#5C6660] dark:text-[#A39B8E] mt-1.5 font-mono">
            EDUFLOW ADMIN • FACULTY DIRECTORY • TAUGHT COURSES
          </p>
        </div>
      </div>

      {/* Search Bar */}
      <div className="bg-white dark:bg-[#1C1F1D] p-4 rounded-2xl border border-[#E2D5C1] dark:border-[#2C312E] shadow-sm">
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-[#5C6660] absolute left-3.5 top-3" />
          <input
            type="text"
            placeholder="Search teachers by name or email..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] text-xs font-mono text-[#1D2421] dark:text-[#F4EBDD] placeholder-[#5C6660] focus:outline-none focus:border-[#253B35] dark:focus:border-[#E6A65D] transition-colors"
          />
        </div>
      </div>

      {/* Teacher Table */}
      <div className="bg-white dark:bg-[#1C1F1D] rounded-2xl border border-[#E2D5C1] dark:border-[#2C312E] overflow-hidden shadow-sm">
        {loading ? (
          <StatePanel variant="loading" title="Loading teacher directory" message="Fetching faculty accounts and course counts..." className="border-0 rounded-none" />
        ) : error ? (
          <div className="p-4">
            <StatePanel variant="error" title="Failed to load teachers" message={error} actionLabel="Retry" onAction={fetchTeachers} />
          </div>
        ) : teachers.length === 0 ? (
          <StatePanel variant="empty" title="No teachers found" message="No registered teachers matched your search." className="border-0 rounded-none" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-sans">
              <thead className="bg-[#EFE3D0] dark:bg-[#242825] border-b border-[#E2D5C1] dark:border-[#2C312E] font-mono uppercase text-[10px] text-[#5C6660] dark:text-[#A39B8E] tracking-wider">
                <tr>
                  <th className="p-4">Faculty Member</th>
                  <th className="p-4">Status</th>
                  <th className="p-4">Courses Created</th>
                  <th className="p-4">Live Classes</th>
                  <th className="p-4">Joined Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2D5C1] dark:divide-[#2C312E] font-mono">
                {teachers.map((t: any) => (
                  <tr key={t.id} className="hover:bg-[#EFE3D0] dark:hover:bg-[#242825] transition-colors">
                    <td className="p-4">
                      <div className="font-bold text-[#1D2421] dark:text-[#F4EBDD] font-sans text-sm">{t.full_name}</div>
                      <div className="text-[11px] text-[#5C6660] dark:text-[#A39B8E]">{t.email}</div>
                    </td>
                    <td className="p-4">
                      {t.is_active ? (
                        <span className="text-emerald-600 dark:text-emerald-400 font-bold flex items-center space-x-1.5 text-[11px]">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Active Faculty</span>
                        </span>
                      ) : (
                        <span className="text-rose-600 dark:text-rose-400 font-bold flex items-center space-x-1.5 text-[11px]">
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Inactive</span>
                        </span>
                      )}
                    </td>
                    <td className="p-4">
                      <span className="px-2.5 py-1 rounded-full bg-[#EFE3D0] dark:bg-[#242825] text-[#E76F45] dark:text-[#E6A65D] border border-[#E2D5C1] dark:border-[#2C312E] font-bold">
                        {t.courses_count} Courses
                      </span>
                    </td>
                    <td className="p-4">
                      <span className="px-2.5 py-1 rounded-full bg-[#EFE3D0] dark:bg-[#242825] text-[#E76F45] dark:text-[#E6A65D] border border-[#E2D5C1] dark:border-[#2C312E] font-bold">
                        {t.live_classes_count} Classes
                      </span>
                    </td>
                    <td className="p-4 text-[#5C6660] dark:text-[#A39B8E] text-[11px]">
                      {t.created_at ? new Date(t.created_at).toLocaleDateString() : 'N/A'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default AdminTeacherManagement;
