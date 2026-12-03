import React, { useEffect, useState } from 'react';
import { userApi } from '../../services/api';
import { User } from '../../types';
import { Users, CheckCircle2, XCircle } from 'lucide-react';
import { StatePanel } from '../common/StatePanel';
import { SpotlightCard } from '../common/ReactBitsPrimitives';

export const UserManagement: React.FC = () => {
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [updatingId, setUpdatingId] = useState<number | null>(null);

  const loadUsers = async () => {
    try {
      const data = await userApi.getUsers();
      setUsers(data);
    } catch (e) {
      console.warn('Failed to load users for admin:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadUsers();
  }, []);

  const handleRoleChange = async (userId: number, newRole: string) => {
    setUpdatingId(userId);
    try {
      await userApi.updateRole(userId, newRole);
      await loadUsers();
    } catch (err) {
      console.warn('Failed to update role:', err);
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <SpotlightCard
      spotlightColor="rgba(231, 111, 69, 0.08)"
      className="bg-[#FAF6EE] dark:bg-[#1C1F1D] rounded-3xl p-6 md:p-8 border border-[#D5C5AE] dark:border-[#2C312E] space-y-5 shadow-[0_6px_24px_-10px_rgba(37,59,53,0.12)] dark:shadow-none font-sans"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] text-[#E76F45] dark:text-[#E6A65D] shrink-0">
            <Users className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-display font-extrabold text-[#1D2421] dark:text-[#F4EBDD] tracking-tight">
              User &amp; RBAC Permissions Management
            </h3>
            <p className="text-xs text-[#5C6660] dark:text-[#A39B8E] mt-0.5">
              Control system access, roles, and audit security logs
            </p>
          </div>
        </div>
        <span className="self-start sm:self-auto px-3 py-1 rounded-full bg-[#EFE3D0] dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#2C312E] text-[11px] font-mono text-[#253B35] dark:text-[#E6A65D] font-bold">
          {users.length} Database Users Listed
        </span>
      </div>

      {loading ? (
        <StatePanel
          variant="loading"
          title="Fetching database user directory"
          message="Loading authenticated user roles and active statuses..."
          className="border-[#E2D5C1] dark:border-[#2C312E]"
        />
      ) : users.length === 0 ? (
        <StatePanel
          variant="empty"
          title="No users listed"
          message="No database user records were returned."
        />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-[#E2D5C1] dark:border-[#2C312E] bg-white/70 dark:bg-[#181B19]/60">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#EFE3D0]/80 dark:bg-[#242825] border-b border-[#E2D5C1] dark:border-[#2C312E] text-[#5C6660] dark:text-[#A39B8E] uppercase font-mono font-bold text-[10px] tracking-wider">
                <th className="py-3.5 px-4">User</th>
                <th className="py-3.5 px-4">Role</th>
                <th className="py-3.5 px-4">Status</th>
                <th className="py-3.5 px-4 text-right">Role Management</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2D5C1] dark:divide-[#2C312E]/80">
              {users.map((u) => (
                <tr key={u.id} className="hover:bg-[#EFE3D0]/50 dark:hover:bg-[#242825]/70 transition-colors">
                  <td className="py-3.5 px-4 font-semibold text-[#1D2421] dark:text-[#F4EBDD]">
                    <div className="font-bold">{u.full_name}</div>
                    <div className="text-[11px] font-mono text-[#5C6660] dark:text-[#A39B8E] font-normal">{u.email}</div>
                  </td>
                  <td className="py-3.5 px-4">
                    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold border capitalize ${
                      u.role === 'admin'
                        ? 'bg-[#E76F45]/12 text-[#C84E26] dark:bg-[#E76F45]/15 dark:text-[#F0835A] border-[#E76F45]/35'
                        : u.role === 'teacher'
                        ? 'bg-[#D9A441]/15 text-[#9A6B16] dark:bg-[#D9A441]/15 dark:text-[#E6A65D] border-[#D9A441]/35'
                        : 'bg-[#253B35]/10 text-[#253B35] dark:bg-[#242825] dark:text-[#E5DCCD] border-[#253B35]/25 dark:border-[#3B423E]'
                    }`}>
                      {u.role}
                    </span>
                  </td>
                  <td className="py-3.5 px-4">
                    {u.is_active ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 dark:text-emerald-400 font-bold text-[11px]">
                        <CheckCircle2 className="w-3 h-3" />
                        <span>Active</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-rose-500/10 border border-rose-500/25 text-rose-600 dark:text-rose-400 font-bold text-[11px]">
                        <XCircle className="w-3 h-3" />
                        <span>Disabled</span>
                      </span>
                    )}
                  </td>
                  <td className="py-3.5 px-4 text-right">
                    <select
                      aria-label={`Change role for ${u.full_name}`}
                      value={u.role}
                      disabled={updatingId === u.id}
                      onChange={(e) => handleRoleChange(u.id, e.target.value)}
                      className="bg-[#EFE3D0] dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#3B423E] rounded-xl px-3 py-1.5 text-[11px] font-mono font-semibold text-[#1D2421] dark:text-[#F4EBDD] focus:border-[#253B35] dark:focus:border-[#E6A65D] focus:outline-none disabled:opacity-50"
                    >
                      <option value="student">Student</option>
                      <option value="teacher">Teacher</option>
                      <option value="admin">Admin</option>
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </SpotlightCard>
  );
};
