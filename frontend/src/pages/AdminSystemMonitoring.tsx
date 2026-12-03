import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { BarChart3, Database, Server, Radio, RefreshCw, CheckCircle2 } from 'lucide-react';
import { StatePanel } from '../components/common/StatePanel';
import { buildApiUrl } from '../services/api';
import { PageHeader } from '../components/common/PageHeader';
import {
  BlurText,
  CountUp,
  MagnetButton,
  SpotlightCard,
  StaggerGrid,
  StaggerItem,
} from '../components/common/ReactBitsPrimitives';

export const AdminSystemMonitoring: React.FC = () => {
  const { getStoredToken } = useAuth();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchSystemData = async () => {
    setLoading(true);
    setError(null);
    try {
      const token = getStoredToken();
      const res = await fetch(buildApiUrl('/api/v1/admin/system'), {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}: Failed to fetch system health.`);
      const json = await res.json();
      setData(json);
    } catch (err: any) {
      console.error("Fetch system health error:", err);
      setError(err.message || "Failed to load system health metrics");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSystemData();
  }, []);

  return (
    <div className="space-y-6 max-w-7xl mx-auto font-sans pb-12">
      <PageHeader
        palette="graphite"
        kicker="EDUFLOW ADMIN • INFRASTRUCTURE HEALTH • DATABASE & WEBSOCKET METRICS"
        kickerIcon={<BarChart3 className="w-3.5 h-3.5 text-[#E76F45] dark:text-[#E6A65D]" />}
        title={<BlurText as="span" text="System Monitoring" />}
        subtitle="Live health probes across PostgreSQL, Redis signaling, WebSocket rooms, and the AI Tutor engine."
        actions={
          <MagnetButton>
            <button
              onClick={fetchSystemData}
              disabled={loading}
              className="interactive-btn px-4 py-2.5 rounded-full bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white text-xs font-extrabold transition-all flex items-center space-x-2 shrink-0 shadow-sm disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin motion-reduce:animate-none' : ''}`} />
              <span>Ping Systems</span>
            </button>
          </MagnetButton>
        }
      />

      {loading ? (
        <StatePanel variant="loading" title="Pinging backend services" message="Checking PostgreSQL, Redis, WebSocket hub, and AI Tutor health..." />
      ) : error || !data ? (
        <StatePanel variant="error" title="System health unavailable" message={error || 'Failed to load system metrics'} actionLabel="Ping Again" onAction={fetchSystemData} />
      ) : (
        <div className="space-y-6">
          {/* Services Grid */}
          <StaggerGrid className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 font-mono">
            <StaggerItem>
              <SpotlightCard
                spotlightColor="rgba(231, 111, 69, 0.1)"
                className="h-full bg-[#FAF6EE] dark:bg-[#1C1F1D] p-5 rounded-2xl border border-[#D5C5AE] dark:border-[#2C312E] hover:border-[#E76F45]/60 dark:hover:border-[#E6A65D]/50 shadow-[0_4px_18px_-8px_rgba(37,59,53,0.12)] dark:shadow-none transition-colors"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-[#5C6660] dark:text-[#A39B8E]">
                    <span className="text-[11px] font-bold uppercase tracking-wider">PostgreSQL DB</span>
                    <div className="p-1.5 rounded-lg bg-emerald-500/12 text-emerald-700 dark:text-emerald-400">
                      <Database className="w-4 h-4" />
                    </div>
                  </div>
                  <p className="font-display text-xl font-extrabold text-emerald-700 dark:text-emerald-400">
                    {data.services?.database?.status || 'ONLINE'}
                  </p>
                  <div className="text-[11px] text-[#5C6660] dark:text-[#A39B8E]">
                    Provider: {data.services?.database?.provider || '—'}
                  </div>
                </div>
              </SpotlightCard>
            </StaggerItem>

            <StaggerItem>
              <SpotlightCard
                spotlightColor="rgba(231, 111, 69, 0.1)"
                className="h-full bg-[#FAF6EE] dark:bg-[#1C1F1D] p-5 rounded-2xl border border-[#D5C5AE] dark:border-[#2C312E] hover:border-[#E76F45]/60 dark:hover:border-[#E6A65D]/50 shadow-[0_4px_18px_-8px_rgba(37,59,53,0.12)] dark:shadow-none transition-colors"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-[#5C6660] dark:text-[#A39B8E]">
                    <span className="text-[11px] font-bold uppercase tracking-wider">Redis Signaling</span>
                    <div className="p-1.5 rounded-lg bg-emerald-500/12 text-emerald-700 dark:text-emerald-400">
                      <Server className="w-4 h-4" />
                    </div>
                  </div>
                  <p className="font-display text-xl font-extrabold text-emerald-700 dark:text-emerald-400">
                    {data.services?.redis?.status || 'ONLINE'}
                  </p>
                  <div className="text-[11px] text-[#5C6660] dark:text-[#A39B8E]">
                    Provider: {data.services?.redis?.provider || '—'}
                  </div>
                </div>
              </SpotlightCard>
            </StaggerItem>

            <StaggerItem>
              <SpotlightCard
                spotlightColor="rgba(231, 111, 69, 0.1)"
                className="h-full bg-[#FAF6EE] dark:bg-[#1C1F1D] p-5 rounded-2xl border border-[#D5C5AE] dark:border-[#2C312E] hover:border-[#E76F45]/60 dark:hover:border-[#E6A65D]/50 shadow-[0_4px_18px_-8px_rgba(37,59,53,0.12)] dark:shadow-none transition-colors"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-[#5C6660] dark:text-[#A39B8E]">
                    <span className="text-[11px] font-bold uppercase tracking-wider">WebSocket Hub</span>
                    <div className="p-1.5 rounded-lg bg-[#E76F45]/12 text-[#E76F45] dark:text-[#E6A65D]">
                      <Radio className="w-4 h-4" />
                    </div>
                  </div>
                  <p className="font-display text-xl font-extrabold text-[#E76F45] dark:text-[#E6A65D]">
                    {data.services?.websocket?.status || 'ONLINE'}
                  </p>
                  <div className="text-[11px] text-[#5C6660] dark:text-[#A39B8E]">
                    Active Rooms: {data.services?.websocket?.active_signaling_rooms ?? 1}
                  </div>
                </div>
              </SpotlightCard>
            </StaggerItem>

            <StaggerItem>
              <SpotlightCard
                spotlightColor="rgba(231, 111, 69, 0.1)"
                className="h-full bg-[#FAF6EE] dark:bg-[#1C1F1D] p-5 rounded-2xl border border-[#D5C5AE] dark:border-[#2C312E] hover:border-[#E76F45]/60 dark:hover:border-[#E6A65D]/50 shadow-[0_4px_18px_-8px_rgba(37,59,53,0.12)] dark:shadow-none transition-colors"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-[#5C6660] dark:text-[#A39B8E]">
                    <span className="text-[11px] font-bold uppercase tracking-wider">AI Tutor Engine</span>
                    <div className="p-1.5 rounded-lg bg-emerald-500/12 text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="w-4 h-4" />
                    </div>
                  </div>
                  <p className="font-display text-xl font-extrabold text-emerald-700 dark:text-emerald-400">
                    {data.services?.ai_tutor?.status || 'ONLINE'}
                  </p>
                  <div className="text-[11px] text-[#5C6660] dark:text-[#A39B8E]">
                    {data.services?.ai_tutor?.provider || '—'}
                  </div>
                </div>
              </SpotlightCard>
            </StaggerItem>
          </StaggerGrid>

          {/* Infrastructure Metrics Overview */}
          <SpotlightCard
            spotlightColor="rgba(231, 111, 69, 0.08)"
            className="bg-[#FAF6EE] dark:bg-[#1C1F1D] p-6 md:p-7 rounded-3xl border border-[#D5C5AE] dark:border-[#2C312E] space-y-4 shadow-[0_6px_24px_-10px_rgba(37,59,53,0.12)] dark:shadow-none"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-extrabold text-[#1D2421] dark:text-[#F4EBDD]">
                Active System Capacity Summary
              </h3>
              <span className="px-2.5 py-0.5 rounded-full bg-[#EFE3D0] dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#2C312E] text-[10px] font-mono font-bold text-[#253B35] dark:text-[#E6A65D] uppercase">
                Live Snapshot
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs font-mono">
              <div className="p-4 rounded-2xl bg-[#EFE3D0]/80 dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#2C312E]">
                <div className="text-[11px] text-[#5C6660] dark:text-[#A39B8E] uppercase font-bold">Registered Users</div>
                <div className="font-display text-xl font-extrabold text-[#1D2421] dark:text-[#F4EBDD] mt-1.5 tabular-nums">
                  <CountUp to={Number(data.total_registered_users || 0)} suffix=" Accounts" />
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-[#EFE3D0]/80 dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#2C312E]">
                <div className="text-[11px] text-[#5C6660] dark:text-[#A39B8E] uppercase font-bold">Active Live Classes</div>
                <div className="font-display text-xl font-extrabold text-[#253B35] dark:text-emerald-400 mt-1.5 tabular-nums">
                  <CountUp to={Number(data.active_classes_count || 0)} suffix=" Broadcasting" />
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-[#EFE3D0]/80 dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#2C312E]">
                <div className="text-[11px] text-[#5C6660] dark:text-[#A39B8E] uppercase font-bold">Connected Students</div>
                <div className="font-display text-xl font-extrabold text-[#E76F45] dark:text-[#E6A65D] mt-1.5 tabular-nums">
                  <CountUp to={Number(data.connected_participants || 0)} suffix=" Active Streams" />
                </div>
              </div>
            </div>
          </SpotlightCard>
        </div>
      )}
    </div>
  );
};

export default AdminSystemMonitoring;
