import React, { useState, useEffect } from 'react';
import { adminApi } from '../services/api';
import { Sparkles, Search } from 'lucide-react';
import { StatePanel } from '../components/common/StatePanel';

export const AdminAuditLogs: React.FC = () => {
  const [logs, setLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('');

  const fetchLogs = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await adminApi.getAuditLogs({
        search: search.trim() || undefined,
        action: actionFilter.trim() || undefined,
      });
      setLogs(data);
    } catch (err: any) {
      console.error("Fetch audit logs error:", err);
      setError(err?.response?.data?.detail || err?.message || "Failed to load audit logs");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLogs();
  }, [search, actionFilter]);

  return (
    <div className="space-y-6 max-w-7xl mx-auto font-sans pb-12">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white dark:bg-[#1C1F1D] text-[#1D2421] dark:text-[#F4EBDD] p-6 md:p-8 rounded-3xl border border-[#E2D5C1] dark:border-[#2C312E] shadow-sm">
        <div>
          <h1 className="font-display text-2xl md:text-3xl font-extrabold text-[#1D2421] dark:text-[#F4EBDD] tracking-tight flex items-center space-x-3">
            <div className="p-2 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] text-[#E76F45] dark:text-[#E6A65D] border border-[#E2D5C1] dark:border-[#2C312E]">
              <Sparkles className="w-6 h-6" />
            </div>
            <span>Audit Logs & Security Ledger</span>
          </h1>
          <p className="text-xs text-[#5C6660] dark:text-[#A39B8E] mt-1.5 font-mono">
            EDUFLOW ADMIN • SECURITY ACTIONS • ROLE MODIFICATIONS
          </p>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-white dark:bg-[#1C1F1D] p-4 rounded-2xl border border-[#E2D5C1] dark:border-[#2C312E] shadow-sm flex flex-col sm:flex-row gap-3 items-center justify-between">
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-[#5C6660] absolute left-3.5 top-3" />
          <input
            type="text"
            placeholder="Search audit action or details..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] text-xs font-mono text-[#1D2421] dark:text-[#F4EBDD] placeholder-[#5C6660]"
          />
        </div>
        <select
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
          className="px-4 py-2.5 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] text-xs font-mono text-[#1D2421] dark:text-[#F4EBDD]"
        >
          <option value="">All Events</option>
          <option value="USER_STATUS_CHANGE">USER_STATUS_CHANGE</option>
          <option value="USER_ROLE_CHANGE">USER_ROLE_CHANGE</option>
          <option value="COURSE_STATUS_CHANGE">COURSE_STATUS_CHANGE</option>
          <option value="COURSE_UPDATE_ADMIN">COURSE_UPDATE_ADMIN</option>
          <option value="COURSE_DELETE_ADMIN">COURSE_DELETE_ADMIN</option>
          <option value="UPDATE_PLATFORM_SETTINGS">UPDATE_PLATFORM_SETTINGS</option>
        </select>
      </div>

      {/* Audit Log Table */}
      <div className="bg-white dark:bg-[#1C1F1D] rounded-2xl border border-[#E2D5C1] dark:border-[#2C312E] overflow-hidden shadow-sm">
        {loading ? (
          <StatePanel variant="loading" title="Loading audit logs" message="Fetching security events and role modification history..." className="border-0 rounded-none" />
        ) : error ? (
          <div className="p-4">
            <StatePanel variant="error" title="Failed to load audit logs" message={error} actionLabel="Retry" onAction={fetchLogs} />
          </div>
        ) : logs.length === 0 ? (
          <StatePanel variant="empty" title="No audit events" message="No administrative security events have been logged yet." className="border-0 rounded-none" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono">
              <thead className="bg-[#EFE3D0] dark:bg-[#242825] border-b border-[#E2D5C1] dark:border-[#2C312E] uppercase text-[10px] text-[#5C6660] dark:text-[#A39B8E] tracking-wider">
                <tr>
                  <th className="p-4">Action Event</th>
                  <th className="p-4">User / Operator</th>
                  <th className="p-4">Details</th>
                  <th className="p-4">IP Address</th>
                  <th className="p-4">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2D5C1] dark:divide-[#2C312E]">
                {logs.map((l: any) => (
                  <tr key={l.id} className="hover:bg-[#EFE3D0] dark:hover:bg-[#242825] transition-colors">
                    <td className="p-4 font-bold text-[#E76F45] dark:text-[#E6A65D]">
                      [{l.action}]
                    </td>
                    <td className="p-4 text-[#1D2421] dark:text-[#F4EBDD]">
                      {l.user_email}
                    </td>
                    <td className="p-4 text-[#5C6660] dark:text-[#F4EBDD]/85">
                      {l.details}
                    </td>
                    <td className="p-4 text-[#5C6660] dark:text-[#A39B8E] text-[11px]">
                      {l.ip_address || '—'}
                    </td>
                    <td className="p-4 text-[#5C6660] dark:text-[#A39B8E] text-[11px]">
                      {l.created_at ? new Date(l.created_at).toLocaleString() : 'N/A'}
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

export default AdminAuditLogs;
