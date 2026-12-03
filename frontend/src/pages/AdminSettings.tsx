import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { Settings, Shield, Cpu, Lock, CheckCircle2 } from 'lucide-react';
import { StatePanel } from '../components/common/StatePanel';
import { buildApiUrl } from '../services/api';

export const AdminSettings: React.FC = () => {
  const { getStoredToken } = useAuth();
  const [settings, setSettings] = useState<any>(null);
  const [platformName, setPlatformName] = useState('Edu-Flow SaaS Platform');
  const [defaultUserRole, setDefaultUserRole] = useState('student');
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const [maxParticipants, setMaxParticipants] = useState(200);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const fetchSettings = async () => {
    setLoading(true);
    setError(null);
    try {
      const token = getStoredToken();
      const res = await fetch(buildApiUrl('/api/v1/admin/settings'), {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: Failed to load platform settings.`);
      }
      const data = await res.json();
      setSettings(data);
      setPlatformName(data.platform_name || 'Edu-Flow SaaS Platform');
      setDefaultUserRole(data.default_user_role || 'student');
      setMaintenanceMode(Boolean(data.maintenance_mode));
      setMaxParticipants(Number(data.max_live_class_participants || 200));
    } catch (err: any) {
      console.error("Fetch admin settings error:", err);
      setError(err?.message || 'Failed to load platform settings.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSettings();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaveError(null);
    setSaved(false);
    try {
      const token = getStoredToken();
      const res = await fetch(buildApiUrl('/api/v1/admin/settings'), {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          platform_name: platformName,
          default_user_role: defaultUserRole,
          maintenance_mode: maintenanceMode,
          max_live_class_participants: Number(maxParticipants),
        }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.detail || `HTTP ${res.status}: Failed to save platform settings.`);
      }
      const updated = await res.json();
      setSettings(updated);
      setPlatformName(updated.platform_name || platformName);
      setDefaultUserRole(updated.default_user_role || defaultUserRole);
      setMaintenanceMode(Boolean(updated.maintenance_mode));
      setMaxParticipants(Number(updated.max_live_class_participants || maxParticipants));
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch (err: any) {
      setSaveError(err?.message || 'Failed to save platform settings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto font-sans pb-12">
      {/* Header */}
      <div className="flex items-center justify-between bg-white dark:bg-[#1C1F1D] text-[#1D2421] dark:text-[#F4EBDD] p-6 md:p-8 rounded-3xl border border-[#E2D5C1] dark:border-[#2C312E] shadow-sm">
        <div>
          <h1 className="font-display text-2xl md:text-3xl font-extrabold text-[#1D2421] dark:text-[#F4EBDD] tracking-tight flex items-center space-x-3">
            <div className="p-2 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] text-[#E76F45] dark:text-[#E6A65D] border border-[#E2D5C1] dark:border-[#2C312E]">
              <Settings className="w-6 h-6" />
            </div>
            <span>System Platform Settings</span>
          </h1>
          <p className="text-xs text-[#5C6660] dark:text-[#A39B8E] mt-1.5 font-mono">
            EDUFLOW ADMIN • GLOBAL CONFIGURATION • SECURITY POLICY
          </p>
        </div>
      </div>

      {loading ? (
        <StatePanel variant="loading" title="Loading platform settings" message="Fetching global configuration and security policies..." />
      ) : error ? (
        <StatePanel variant="error" title="Failed to load settings" message={error} actionLabel="Retry" onAction={fetchSettings} />
      ) : (
        <form onSubmit={handleSave} className="bg-white dark:bg-[#1C1F1D] p-6 md:p-8 rounded-2xl border border-[#E2D5C1] dark:border-[#2C312E] space-y-6 shadow-sm">
          {saved && (
            <StatePanel variant="success" title="Saved" message="Platform settings updated successfully." />
          )}
          {saveError && (
            <StatePanel variant="error" title="Save Failed" message={saveError} />
          )}

          <div className="space-y-4">
            <h3 className="text-sm font-extrabold text-[#1D2421] dark:text-[#F4EBDD] flex items-center space-x-2">
              <Shield className="w-4 h-4 text-[#E76F45] dark:text-[#E6A65D]" />
              <span>General Platform Configuration</span>
            </h3>

            <div className="space-y-2 text-xs font-mono">
              <label className="block text-[#5C6660] dark:text-[#A39B8E]">Platform Name</label>
              <input
                type="text"
                value={platformName}
                onChange={(e) => setPlatformName(e.target.value)}
                className="w-full p-3 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] text-[#1D2421] dark:text-[#F4EBDD] text-xs font-mono focus:outline-none focus:border-[#253B35] dark:focus:border-[#E6A65D] transition-colors"
              />
            </div>

            <div className="space-y-2 text-xs font-mono">
              <label className="block text-[#5C6660] dark:text-[#A39B8E]">Default User Role on Registration</label>
              <select
                value={defaultUserRole}
                onChange={(e) => setDefaultUserRole(e.target.value)}
                className="w-full p-3 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] text-[#1D2421] dark:text-[#F4EBDD] text-xs font-mono focus:outline-none focus:border-[#253B35] dark:focus:border-[#E6A65D] transition-colors"
              >
                <option value="student">Student (Learner)</option>
                <option value="teacher">Teacher (Instructor)</option>
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 text-xs font-mono">
              <div className="space-y-2">
                <label className="block text-[#5C6660] dark:text-[#A39B8E]">Max Live Class Participants</label>
                <input
                  type="number"
                  min={2}
                  max={1000}
                  value={maxParticipants}
                  onChange={(e) => setMaxParticipants(Number(e.target.value) || 200)}
                  className="w-full p-3 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] text-[#1D2421] dark:text-[#F4EBDD] text-xs font-mono"
                />
              </div>
              <label className="flex items-center space-x-3 pt-6 cursor-pointer text-[#1D2421] dark:text-[#F4EBDD]">
                <input
                  type="checkbox"
                  checked={maintenanceMode}
                  onChange={(e) => setMaintenanceMode(e.target.checked)}
                  className="rounded border-[#E2D5C1] dark:border-[#2C312E]"
                />
                <span>Maintenance Mode</span>
              </label>
            </div>
          </div>

          <div className="pt-4 border-t border-[#E2D5C1] dark:border-[#2C312E] space-y-4">
            <h3 className="text-sm font-extrabold text-[#1D2421] dark:text-[#F4EBDD] flex items-center space-x-2">
              <Cpu className="w-4 h-4 text-[#E76F45] dark:text-[#E6A65D]" />
              <span>AI Tutor & LLM Provider Engine</span>
            </h3>

            <div className="space-y-2 text-xs font-mono">
              <label className="block text-[#5C6660] dark:text-[#A39B8E]">Active AI Model Strategy</label>
              <input
                type="text"
                disabled
                value={settings?.ai_provider || 'Gemini 3.6 Flash + OpenAI GPT-4 Failover'}
                className="w-full p-3 rounded-xl bg-[#EFE3D0] dark:bg-[#242825]/60 border border-[#E2D5C1] dark:border-[#2C312E] text-xs font-mono text-[#5C6660] dark:text-[#A39B8E]"
              />
            </div>

            <div className="space-y-2 text-xs font-mono">
              <label className="block text-[#5C6660] dark:text-[#A39B8E]">Security Authorization Standard</label>
              <input
                type="text"
                disabled
                value={settings?.security_policy || 'JWT Bearer Authentication + RBAC'}
                className="w-full p-3 rounded-xl bg-[#EFE3D0] dark:bg-[#242825]/60 border border-[#E2D5C1] dark:border-[#2C312E] text-xs font-mono text-[#5C6660] dark:text-[#A39B8E]"
              />
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              className="interactive-btn px-6 py-2.5 rounded-xl bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white text-xs font-bold shadow-sm transition-all"
            >
              Save Platform Settings
            </button>
          </div>
        </form>
      )}
    </div>
  );
};

export default AdminSettings;
