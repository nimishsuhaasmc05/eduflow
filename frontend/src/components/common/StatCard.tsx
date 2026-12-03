import React from 'react';
import { CountUp, SpotlightCard } from './ReactBitsPrimitives';

type StatTone =
  | 'sky'
  | 'emerald'
  | 'amber'
  | 'purple'
  | 'rose'
  | 'slate'
  | 'terracotta'
  | 'forest'
  | 'cobalt'
  | 'violet'
  | 'mint'
  | 'gold';

interface StatCardProps {
  label: string;
  value: string | number;
  sublabel?: string;
  icon?: React.ReactNode;
  tone?: StatTone;
  className?: string;
}

const TONE_CLASSES: Record<StatTone, { value: string; iconBg: string }> = {
  sky: {
    value: 'text-[#253B35] dark:text-[#E6A65D]',
    iconBg: 'bg-[#EFE3D0] text-[#253B35] dark:bg-[#E6A65D]/15 dark:text-[#E6A65D]',
  },
  emerald: {
    value: 'text-[#059669] dark:text-[#34D399]',
    iconBg: 'bg-emerald-50 text-[#059669] dark:bg-emerald-500/15 dark:text-[#34D399]',
  },
  amber: {
    value: 'text-[#D9A441] dark:text-[#E6A65D]',
    iconBg: 'bg-[#D9A441]/15 text-[#B45309] dark:bg-[#D9A441]/15 dark:text-[#E6A65D]',
  },
  purple: {
    value: 'text-[#6D28D9] dark:text-[#A78BFA]',
    iconBg: 'bg-violet-50 text-[#6D28D9] dark:bg-violet-500/15 dark:text-[#A78BFA]',
  },
  rose: {
    value: 'text-[#E11D48] dark:text-[#FB7185]',
    iconBg: 'bg-rose-50 text-[#E11D48] dark:bg-rose-500/15 dark:text-[#FB7185]',
  },
  slate: {
    value: 'text-[#1D2421] dark:text-[#F4EBDD]',
    iconBg: 'bg-[#EFE3D0] text-[#253B35] dark:bg-[#242825] dark:text-[#E5DCCD]',
  },
  terracotta: {
    value: 'text-[#E76F45] dark:text-[#F0835A]',
    iconBg: 'bg-[#E76F45]/12 text-[#E76F45] dark:bg-[#E76F45]/15 dark:text-[#F0835A]',
  },
  forest: {
    value: 'text-[#253B35] dark:text-[#7DD3C7]',
    iconBg: 'bg-[#253B35]/10 text-[#253B35] dark:bg-[#7DD3C7]/15 dark:text-[#7DD3C7]',
  },
  cobalt: {
    value: 'text-[#243BCE] dark:text-[#60A5FA]',
    iconBg: 'bg-[#243BCE]/10 text-[#243BCE] dark:bg-sky-500/15 dark:text-[#60A5FA]',
  },
  violet: {
    value: 'text-[#6D28D9] dark:text-[#A78BFA]',
    iconBg: 'bg-violet-50 text-[#6D28D9] dark:bg-violet-500/15 dark:text-[#A78BFA]',
  },
  mint: {
    value: 'text-[#0E7490] dark:text-[#55D6BE]',
    iconBg: 'bg-[#55D6BE]/20 text-[#0E7490] dark:bg-[#55D6BE]/15 dark:text-[#55D6BE]',
  },
  gold: {
    value: 'text-[#D9A441] dark:text-[#E6A65D]',
    iconBg: 'bg-[#D9A441]/15 text-[#B45309] dark:bg-[#D9A441]/15 dark:text-[#E6A65D]',
  },
};

export const StatCard: React.FC<StatCardProps> = ({
  label,
  value,
  sublabel,
  icon,
  tone = 'terracotta',
  className = '',
}) => {
  const styles = TONE_CLASSES[tone];
  const renderedValue =
    typeof value === 'number' && Number.isInteger(value) ? <CountUp to={value} /> : value;

  return (
    <SpotlightCard
      spotlightColor="rgba(231, 111, 69, 0.12)"
      className={`rounded-2xl bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] p-4 sm:p-5 transition-colors duration-200 hover:border-[#E76F45]/60 dark:hover:border-[#E6A65D]/50 shadow-[0_4px_18px_-8px_rgba(37,59,53,0.12)] dark:shadow-none ${className}`}
    >
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#5C6660] dark:text-[#A39B8E] truncate">
            {label}
          </span>
          {icon && <div className={`p-1.5 rounded-lg shrink-0 ${styles.iconBg}`}>{icon}</div>}
        </div>
        <div className={`font-display text-2xl sm:text-3xl font-extrabold tracking-tight ${styles.value}`}>
          {renderedValue}
        </div>
        {sublabel && (
          <div className="text-[11px] font-medium text-[#5C6660] dark:text-[#A39B8E] truncate">
            {sublabel}
          </div>
        )}
      </div>
    </SpotlightCard>
  );
};
