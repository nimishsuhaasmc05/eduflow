import React, { useEffect, useState } from 'react';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import { BarChart3, Radio, RefreshCw } from 'lucide-react';
import { analyticsApi } from '../../services/api';
import { useTheme } from '../../context/ThemeContext';
import { SpotlightCard } from '../common/ReactBitsPrimitives';

interface AffectiveHeatmapProps {
  courseId?: number | null;
}

export const AffectiveHeatmap: React.FC<AffectiveHeatmapProps> = ({ courseId }) => {
  const { isDark } = useTheme();
  const [data, setData] = useState<Array<{ time: string; Attention: number; Confusion: number; LearningDifficulty: number }>>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!courseId) {
      setData([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    analyticsApi.getCourseAnalytics(courseId)
      .then((res) => {
        if (cancelled) return;
        const timeline = Array.isArray(res?.timeline) ? res.timeline : [];
        setData(timeline.map((pt: any, idx: number) => ({
          time: pt.time || `${idx * 30}s`,
          Attention: Math.round(Number(pt.attention ?? 0)),
          Confusion: Math.round(Number(pt.confusion ?? 0)),
          LearningDifficulty: Math.round(Number(pt.difficulty ?? pt.cognitive_load ?? 0)),
        })));
      })
      .catch(() => {
        if (!cancelled) setData([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [courseId]);

  const attentionStroke = isDark ? '#5BB396' : '#253B35';
  const confusionStroke = '#D9A441';
  const difficultyStroke = '#E76F45';
  const gridStroke = isDark ? '#2C312E' : '#E2D5C1';
  const axisStroke = isDark ? '#A39B8E' : '#5C6660';

  return (
    <SpotlightCard
      spotlightColor="rgba(231, 111, 69, 0.1)"
      className="bg-[#FAF6EE] dark:bg-[#1C1F1D] rounded-3xl p-6 md:p-8 border border-[#D5C5AE] dark:border-[#2C312E] space-y-5 shadow-[0_6px_24px_-10px_rgba(37,59,53,0.12)] dark:shadow-none font-sans"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] text-[#E76F45] dark:text-[#E6A65D] shrink-0">
            <BarChart3 className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-display font-extrabold text-[#1D2421] dark:text-[#F4EBDD] tracking-tight">
              Class-wide Timeline Affective Heatmap
            </h3>
            <p className="text-xs text-[#5C6660] dark:text-[#A39B8E] mt-0.5">
              {data.length > 0 ? `Aggregated database telemetry across ${data.length} timeline intervals` : 'Opt-in class affective timeline from PostgreSQL'}
            </p>
          </div>
        </div>
        {data.length > 0 && (
          <div className="flex items-center">
            <span className="text-[11px] bg-[#D9A441]/15 text-[#9A6B16] dark:text-[#E6A65D] border border-[#D9A441]/35 px-3.5 py-1.5 rounded-full font-mono font-bold inline-flex items-center gap-1.5 shadow-sm">
              <Radio className="w-3.5 h-3.5" />
              <span>Live Telemetry Active</span>
            </span>
          </div>
        )}
      </div>

      {loading ? (
        <div className="h-52 flex items-center justify-center rounded-2xl border border-[#E2D5C1] dark:border-[#2C312E] bg-[#EFE3D0]/50 dark:bg-[#242825]/50 text-xs text-[#5C6660] dark:text-[#A39B8E] font-mono gap-2">
          <RefreshCw className="w-4 h-4 animate-spin motion-reduce:animate-none text-[#E76F45] dark:text-[#E6A65D]" />
          <span>Loading course telemetry...</span>
        </div>
      ) : data.length === 0 ? (
        <div className="h-52 flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#D5C5AE] dark:border-[#2C312E] bg-[#EFE3D0]/40 dark:bg-[#181B19]/60 text-xs text-[#5C6660] dark:text-[#A39B8E] font-mono text-center px-6 gap-2">
          <BarChart3 className="w-5 h-5 text-[#5C6660]/70 dark:text-[#A39B8E]/70" />
          <span>No opt-in affective telemetry recorded for this course yet.</span>
        </div>
      ) : (
        <div className="h-72 w-full pt-2">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ top: 10, right: 24, left: -8, bottom: 0 }}>
              <defs>
                <linearGradient id="colorAtt" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={attentionStroke} stopOpacity={0.35} />
                  <stop offset="95%" stopColor={attentionStroke} stopOpacity={0} />
                </linearGradient>
                <linearGradient id="colorConf" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={confusionStroke} stopOpacity={0.45} />
                  <stop offset="95%" stopColor={confusionStroke} stopOpacity={0} />
                </linearGradient>
                <linearGradient id="colorDiff" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={difficultyStroke} stopOpacity={0.38} />
                  <stop offset="95%" stopColor={difficultyStroke} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
              <XAxis dataKey="time" stroke={axisStroke} fontSize={11} tickLine={false} />
              <YAxis stroke={axisStroke} fontSize={11} domain={[0, 100]} unit="%" tickLine={false} />
              <Tooltip
                contentStyle={{
                  backgroundColor: isDark ? '#1C1F1D' : '#FAF6EE',
                  borderColor: isDark ? '#2C312E' : '#D5C5AE',
                  borderRadius: '14px',
                  fontSize: '12px',
                  color: isDark ? '#F4EBDD' : '#1D2421',
                  boxShadow: '0 10px 25px -10px rgba(0, 0, 0, 0.25)',
                }}
              />
              <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '12px' }} />
              <Area type="monotone" dataKey="Attention" name="Attention Level" stroke={attentionStroke} strokeWidth={2} fillOpacity={1} fill="url(#colorAtt)" />
              <Area type="monotone" dataKey="Confusion" name="Confusion" stroke={confusionStroke} strokeWidth={2} fillOpacity={1} fill="url(#colorConf)" />
              <Area type="monotone" dataKey="LearningDifficulty" name="Learning Difficulty Indicator" stroke={difficultyStroke} strokeWidth={2} fillOpacity={1} fill="url(#colorDiff)" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </SpotlightCard>
  );
};
