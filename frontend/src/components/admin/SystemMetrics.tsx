import React, { useEffect, useState } from 'react';
import { analyticsApi } from '../../services/api';
import { SystemMetrics as SystemMetricsType } from '../../types';
import { Server, Activity, Cpu, ShieldCheck } from 'lucide-react';
import { StatePanel } from '../common/StatePanel';
import { CountUp, SpotlightCard, StaggerGrid, StaggerItem } from '../common/ReactBitsPrimitives';

export const SystemMetrics: React.FC = () => {
  const [metrics, setMetrics] = useState<SystemMetricsType | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    analyticsApi.getSystemMetrics()
      .then(setMetrics)
      .catch((err) => setError(err?.message || 'Unable to fetch system metrics'));
  }, []);

  if (error) {
    return (
      <StatePanel
        variant="error"
        title="System metrics unavailable"
        message={error}
      />
    );
  }

  if (!metrics) {
    return (
      <StatePanel
        variant="loading"
        title="Loading real-time system metrics"
        message="Querying platform user counts, telemetry volume, and database health..."
      />
    );
  }

  const items = [
    {
      label: 'Total Platform Users',
      rawVal: typeof metrics.total_users === 'number' ? metrics.total_users : null,
      val: metrics.total_users ?? '—',
      sub: `${(metrics as any).active_sessions ?? 0} Active Live Connections`,
      icon: Server,
      iconClass: 'bg-[#EFE3D0] text-[#253B35] dark:bg-[#E6A65D]/15 dark:text-[#E6A65D]',
      valClass: 'text-[#1D2421] dark:text-[#F4EBDD]',
    },
    {
      label: 'Affect Telemetry Events',
      rawVal: typeof metrics.telemetry_events_processed === 'number' ? metrics.telemetry_events_processed : null,
      val: (metrics.telemetry_events_processed ?? 0).toLocaleString(),
      sub: 'PostgreSQL Persisted Events',
      icon: Activity,
      iconClass: 'bg-[#E76F45]/12 text-[#E76F45] dark:bg-[#E76F45]/15 dark:text-[#F0835A]',
      valClass: 'text-[#E76F45] dark:text-[#F0835A]',
    },
    {
      label: 'AI Explainer Interactions',
      rawVal: typeof metrics.ai_tokens_consumed === 'number' ? metrics.ai_tokens_consumed : null,
      val: (metrics.ai_tokens_consumed ?? 0).toLocaleString(),
      sub: 'Recorded AI Queries',
      icon: Cpu,
      iconClass: 'bg-[#D9A441]/15 text-[#9A6B16] dark:bg-[#D9A441]/15 dark:text-[#E6A65D]',
      valClass: 'text-[#9A6B16] dark:text-[#E6A65D]',
    },
    {
      label: 'System Health',
      rawVal: null,
      val: metrics.system_health || '—',
      sub: 'Live Database Probe',
      icon: ShieldCheck,
      iconClass: 'bg-emerald-500/12 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400',
      valClass: 'text-emerald-700 dark:text-emerald-400',
    },
  ];

  return (
    <StaggerGrid className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <StaggerItem key={item.label}>
            <SpotlightCard
              spotlightColor="rgba(231, 111, 69, 0.1)"
              className="h-full rounded-2xl p-5 bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#D5C5AE] dark:border-[#2C312E] hover:border-[#E76F45]/60 dark:hover:border-[#E6A65D]/50 shadow-[0_4px_18px_-8px_rgba(37,59,53,0.12)] dark:shadow-none transition-colors"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 text-[#5C6660] dark:text-[#A39B8E]">
                  <span className="text-[11px] font-mono font-bold uppercase tracking-wider truncate">{item.label}</span>
                  <div className={`p-1.5 rounded-lg shrink-0 ${item.iconClass}`}>
                    <Icon className="w-4 h-4" />
                  </div>
                </div>
                <div className={`font-display text-2xl font-extrabold tracking-tight tabular-nums ${item.valClass}`}>
                  {item.rawVal !== null ? <CountUp to={item.rawVal} /> : item.val}
                </div>
                <div className="text-[11px] text-[#5C6660] dark:text-[#A39B8E] font-mono">{item.sub}</div>
              </div>
            </SpotlightCard>
          </StaggerItem>
        );
      })}
    </StaggerGrid>
  );
};
