import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { Users, Search, Filter, CheckCircle2, XCircle } from 'lucide-react';
import { StatePanel } from '../components/common/StatePanel';
import { buildApiUrl } from '../services/api';
import { Modal } from '../components/common/Modal';
import { PageHeader } from '../components/common/PageHeader';
import { BlurText } from '../components/common/ReactBitsPrimitives';

export const AdminUserManagement: React.FC = () => {
  const { user: currentUser, getStoredToken } = useAuth();
  const [users, setUsers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [selectedUser, setSelectedUser] = useState<any | null>(null);
  const [modalAction, setModalAction] = useState<'status' | 'role' | null>(null);
  const [newRole, setNewRole] = useState('student');
  const [actionError, setActionError] = useState<string | null>(null);

  const fetchUsers = async () => {
    setLoading(true);
    setError(null);
    try {
      const token = getStoredToken();
      const params = new URLSearchParams();
      if (search) params.append('search', search);
      if (roleFilter !== 'all') params.append('role', roleFilter);

      const res = await fetch(buildApiUrl(`/api/v1/admin/users?${params.toString()}`), {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}: Failed to fetch user list.`);
      const data = await res.json();
      setUsers(data);
    } catch (err: any) {
      console.error("Fetch users error:", err);
      setError(err.message || "Failed to load user list");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchUsers();
  }, [search, roleFilter]);

  const handleToggleStatus = async (targetUser: any) => {
    if (targetUser.id === currentUser?.id && targetUser.is_active) {
      alert("Action prohibited: You cannot deactivate your own admin account.");
      return;
    }

    try {
      const token = getStoredToken();
      const res = await fetch(buildApiUrl(`/api/v1/admin/users/${targetUser.id}/status`), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ is_active: !targetUser.is_active })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Status update failed.");
      fetchUsers();
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleChangeRole = async () => {
    if (!selectedUser) return;
    setActionError(null);

    if (selectedUser.id === currentUser?.id && newRole !== 'admin') {
      setActionError("Action prohibited: You cannot remove admin role from your own account.");
      return;
    }

    try {
      const token = getStoredToken();
      const res = await fetch(buildApiUrl(`/api/v1/admin/users/${selectedUser.id}/role`), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ role: newRole })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Role update failed.");
      setModalAction(null);
      setSelectedUser(null);
      fetchUsers();
    } catch (err: any) {
      setActionError(err.message);
    }
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto font-sans pb-12">
      <PageHeader
        palette="graphite"
        kicker="EDUFLOW ADMIN • AUTHENTICATED DB USER RECORDS • RBAC CONTROL"
        kickerIcon={<Users className="w-3.5 h-3.5 text-[#E76F45] dark:text-[#E6A65D]" />}
        title={<BlurText as="span" text="User Management" />}
        subtitle="Manage platform accounts, assign educator and administrator roles, and toggle active access."
        actions={
          !loading && !error ? (
            <span className="px-3.5 py-1.5 rounded-full bg-[#EFE3D0] dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#2C312E] text-xs font-mono font-bold text-[#253B35] dark:text-[#E6A65D]">
              {users.length} Account{users.length === 1 ? '' : 's'}
            </span>
          ) : undefined
        }
      />

      {/* Filter Controls */}
      <div className="bg-[#FAF6EE] dark:bg-[#1C1F1D] p-4 rounded-2xl border border-[#D5C5AE] dark:border-[#2C312E] flex flex-col sm:flex-row items-center justify-between gap-4 shadow-sm">
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-[#5C6660] dark:text-[#A39B8E] absolute left-3.5 top-3" />
          <input
            type="text"
            placeholder="Search by name, email or username..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#3B423E] text-xs font-mono text-[#1D2421] dark:text-[#F4EBDD] placeholder-[#5C6660] dark:placeholder-[#A39B8E] focus:outline-none focus:border-[#253B35] dark:focus:border-[#E6A65D] transition-colors"
          />
        </div>

        <div className="flex items-center space-x-3 w-full sm:w-auto">
          <Filter className="w-4 h-4 text-[#5C6660] dark:text-[#A39B8E] shrink-0" />
          <select
            aria-label="Filter users by role"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="w-full sm:w-auto px-3.5 py-2.5 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#3B423E] text-xs font-mono font-semibold text-[#1D2421] dark:text-[#F4EBDD] focus:outline-none focus:border-[#253B35] dark:focus:border-[#E6A65D] transition-colors"
          >
            <option value="all">All Roles</option>
            <option value="student">Student</option>
            <option value="teacher">Teacher / Instructor</option>
            <option value="admin">Admin</option>
          </select>
        </div>
      </div>

      {/* User Table */}
      <div className="bg-[#FAF6EE] dark:bg-[#1C1F1D] rounded-3xl border border-[#D5C5AE] dark:border-[#2C312E] overflow-hidden shadow-[0_6px_24px_-10px_rgba(37,59,53,0.12)] dark:shadow-none">
        {loading ? (
          <StatePanel variant="loading" title="Loading user directory" message="Fetching authenticated user accounts and roles..." className="border-0 rounded-none" />
        ) : error ? (
          <div className="p-4">
            <StatePanel variant="error" title="Failed to load users" message={error} actionLabel="Retry" onAction={fetchUsers} />
          </div>
        ) : users.length === 0 ? (
          <StatePanel variant="empty" title="No users found" message="No users found matching your search or role filter." className="border-0 rounded-none" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-sans">
              <thead className="bg-[#EFE3D0] dark:bg-[#242825] border-b border-[#D5C5AE] dark:border-[#2C312E] font-mono uppercase text-[10px] font-bold text-[#5C6660] dark:text-[#A39B8E] tracking-wider">
                <tr>
                  <th className="py-3.5 px-4">User</th>
                  <th className="py-3.5 px-4">Role</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-4">Joined Date</th>
                  <th className="py-3.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2D5C1] dark:divide-[#2C312E] font-mono">
                {users.map((u: any) => (
                  <tr key={u.id} className="hover:bg-[#EFE3D0]/60 dark:hover:bg-[#242825]/80 transition-colors">
                    <td className="py-3.5 px-4">
                      <div className="font-bold text-[#1D2421] dark:text-[#F4EBDD] font-sans text-sm">{u.full_name}</div>
                      <div className="text-[11px] text-[#5C6660] dark:text-[#A39B8E]">{u.email}</div>
                    </td>
                    <td className="py-3.5 px-4">
                      <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase border ${
                        u.role === 'admin'
                          ? 'bg-[#E76F45]/12 text-[#C84E26] dark:bg-[#E76F45]/15 dark:text-[#F0835A] border-[#E76F45]/35'
                          : u.role === 'teacher' || u.role === 'instructor'
                          ? 'bg-[#D9A441]/15 text-[#9A6B16] dark:bg-[#D9A441]/15 dark:text-[#E6A65D] border-[#D9A441]/35'
                          : 'bg-[#253B35]/10 text-[#253B35] dark:bg-[#242825] dark:text-[#E5DCCD] border-[#253B35]/25 dark:border-[#3B423E]'
                      }`}>
                        {u.role}
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      {u.is_active ? (
                        <span className="inline-flex items-center space-x-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 dark:text-emerald-400 font-bold text-[11px]">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Active</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center space-x-1.5 px-2.5 py-0.5 rounded-full bg-rose-500/10 border border-rose-500/25 text-rose-600 dark:text-rose-400 font-bold text-[11px]">
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Deactivated</span>
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-[#5C6660] dark:text-[#A39B8E] text-[11px] tabular-nums">
                      {u.created_at ? new Date(u.created_at).toLocaleDateString() : '—'}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="inline-flex items-center justify-end gap-2">
                        <button
                          onClick={() => {
                            setSelectedUser(u);
                            setNewRole(u.role);
                            setModalAction('role');
                            setActionError(null);
                          }}
                          className="interactive-btn px-3 py-1.5 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] text-[#1D2421] dark:text-[#F4EBDD] hover:bg-[#E2D5C1] dark:hover:bg-[#2C312E] text-[11px] font-bold border border-[#D5C5AE] dark:border-[#3B423E] whitespace-nowrap transition-colors"
                        >
                          Change Role
                        </button>

                        <button
                          onClick={() => handleToggleStatus(u)}
                          className={`interactive-btn px-3 py-1.5 rounded-xl text-[11px] font-bold border whitespace-nowrap transition-colors ${
                            u.is_active
                              ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400 hover:bg-rose-500/20 border-rose-500/25'
                              : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/20 border-emerald-500/25'
                          }`}
                        >
                          {u.is_active ? 'Deactivate' : 'Activate'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Role Change Modal */}
      <Modal
        isOpen={modalAction === 'role' && !!selectedUser}
        onClose={() => {
          setModalAction(null);
          setSelectedUser(null);
        }}
        titleId="admin-role-modal-title"
        title={selectedUser ? `Change Role for ${selectedUser.full_name}` : 'Change Role'}
        subtitle={selectedUser ? `Current Role: ${selectedUser.role} (${selectedUser.email})` : undefined}
        maxWidthClass="max-w-md"
        closeLabel="Close role change modal"
      >
        <div className="space-y-4">
          {actionError && (
            <StatePanel variant="error" title="Role update failed" message={actionError} />
          )}

          <div className="space-y-2 font-mono text-xs">
            <label htmlFor="admin-role-select" className="block text-[#5C6660] dark:text-[#A39B8E]">
              Select New Role:
            </label>
            <select
              id="admin-role-select"
              value={newRole}
              onChange={(e) => setNewRole(e.target.value)}
              className="w-full p-2.5 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] text-[#1D2421] dark:text-[#F4EBDD] font-mono text-xs focus:outline-none focus:border-[#253B35] dark:focus:border-[#E6A65D]"
            >
              <option value="student">Student</option>
              <option value="teacher">Teacher / Instructor</option>
              <option value="admin">Admin</option>
            </select>
          </div>

          <div className="flex items-center justify-end space-x-3 pt-2">
            <button
              type="button"
              onClick={() => {
                setModalAction(null);
                setSelectedUser(null);
              }}
              className="interactive-btn px-4 py-2 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] text-[#1D2421] dark:text-[#F4EBDD]/85 text-xs font-bold"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleChangeRole}
              className="interactive-btn px-4 py-2 rounded-xl bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white text-xs font-bold shadow-sm"
            >
              Save Role
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

export default AdminUserManagement;
