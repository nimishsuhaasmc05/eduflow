import React, { useCallback, useEffect, useState } from 'react';
import { userApi, formatApiError } from '../services/api';
import { User } from '../types';
import { Trophy, Award, Flame, Sparkles } from 'lucide-react';
import { PageHeader } from '../components/common/PageHeader';
import { StaggerGrid, StaggerItem } from '../components/common/MotionPrimitives';
import { StatePanel } from '../components/common/StatePanel';

export const LeaderboardPage: React.FC = () => {
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const fetchLeaderboard = useCallback(() => {
    setLoading(true);
    setError(null);
    userApi.getLeaderboard()
      .then(setUsers)
      .catch((err) => {
        console.warn('Failed to load leaderboard:', err);
        setError(formatApiError(err, 'Unable to load leaderboard standings right now.'));
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    document.title = 'EduFlow | Leaderboard';
    fetchLeaderboard();
  }, [fetchLeaderboard]);

  const getBadge = (rank: number, xp: number) => {
    if (rank === 1) return 'Focus Titan';
    if (rank === 2) return 'Master Learner';
    if (rank === 3) return 'Deep Focus';
    if (xp >= 500) return 'Rising Star';
    return 'Active Learner';
  };

  const topThree = users.slice(0, 3);

  return (
    <div className="space-y-6 max-w-5xl mx-auto font-sans pb-12">
      <PageHeader
        palette="graphite"
        kicker="EDUFLOW STANDINGS • MASTERY XP"
        kickerIcon={<Trophy className="w-3.5 h-3.5 text-[#E76F45] dark:text-[#E6A65D]" />}
        title="Leaderboard & Mastery XP"
        subtitle="Rankings sorted by total XP, learning streak consistency, and adaptive check-in mastery."
      />

      {/* Top 3 Podium Cards */}
      {!loading && topThree.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {topThree.map((leader, idx) => {
            const rank = idx + 1;
            const ringStyle =
              rank === 1
                ? 'border-[#E76F45] dark:border-[#E76F45]/60 bg-white dark:bg-[#1C1F1D] text-[#1D2421] dark:text-[#F4EBDD] shadow-md shadow-[#E76F45]/10'
                : rank === 2
                ? 'border-[#E2D5C1] dark:border-[#2C312E] bg-[#EFE3D0] dark:bg-[#242825] text-[#1D2421] dark:text-[#F4EBDD] shadow-sm'
                : 'border-[#E2D5C1] dark:border-[#2C312E] bg-white dark:bg-[#1C1F1D] text-[#1D2421] dark:text-[#F4EBDD] shadow-sm';
            return (
              <div
                key={`podium-${leader.id ?? idx}`}
                className={`rounded-3xl border p-5 space-y-3 transition-transform hover:-translate-y-1 ${ringStyle}`}
              >
                <div className="flex items-center justify-between">
                  <span
                    className={`font-mono text-xs font-extrabold px-3 py-1 rounded-full ${
                      rank === 1
                        ? 'bg-[#253B35] dark:bg-[#E76F45] text-white'
                        : rank === 2
                        ? 'bg-[#EFE3D0] dark:bg-[#1C1F1D] text-[#E76F45] dark:text-[#E6A65D] border border-[#E2D5C1] dark:border-[#2C312E]'
                        : 'bg-[#EFE3D0] dark:bg-[#242825] text-[#1D2421] dark:text-[#F4EBDD]/85 border border-[#E2D5C1] dark:border-[#2C312E]'
                    }`}
                  >
                    RANK #{rank}
                  </span>
                  <span className="font-mono text-xs text-[#E76F45] dark:text-[#E6A65D] font-bold">
                    {leader.total_xp || 0} XP
                  </span>
                </div>
                <div>
                  <div className="font-display text-lg font-extrabold truncate text-[#1D2421] dark:text-[#F4EBDD]">{leader.full_name}</div>
                  <div className="font-mono text-[11px] text-[#E76F45] dark:text-[#E6A65D]">{getBadge(rank, leader.total_xp || 0)}</div>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-[#E2D5C1]/60 dark:border-[#2C312E] text-xs font-mono text-[#5C6660] dark:text-[#A39B8E]">
                  <span className="flex items-center gap-1">
                    <Flame className="w-3.5 h-3.5 text-[#E76F45] dark:text-[#E6A65D]" />
                    {leader.streak_days || 0}d streak
                  </span>
                  <span>{Math.round((leader.avg_attention_score || 0.85) * 100)}% focus</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Full Rankings Table */}
      <div className="bg-white dark:bg-[#1C1F1D] text-[#1D2421] dark:text-[#F4EBDD] rounded-3xl p-6 md:p-8 border border-[#E2D5C1] dark:border-[#2C312E] space-y-4 shadow-sm">
        {loading ? (
          <StatePanel variant="loading" title="Fetching leaderboard standings" message="Ranking learners by XP, streak consistency, and engagement..." />
        ) : error ? (
          <StatePanel variant="error" title="Leaderboard unavailable" message={error} actionLabel="Retry" onAction={fetchLeaderboard} />
        ) : users.length === 0 ? (
          <StatePanel variant="empty" title="No standings yet" message="Complete lessons and adaptive check-ins to appear on the leaderboard." />
        ) : (
          <StaggerGrid className="space-y-3">
            {users.map((item, index) => {
              const rank = index + 1;
              const badge = getBadge(rank, item.total_xp || 0);
              const attPercent = `${Math.round((item.avg_attention_score || 0.85) * 100)}%`;
              return (
                <StaggerItem key={`lb-${item.id ?? index}`}>
                  <div
                    className={`p-4 md:p-5 rounded-2xl border flex items-center justify-between transition-all duration-200 ${
                      rank === 1
                        ? 'bg-[#EFE3D0] dark:bg-[#242825] border-[#E76F45] dark:border-[#E76F45]/60'
                        : 'bg-white dark:bg-[#242825]/70 border-[#E2D5C1] dark:border-[#2C312E] hover:border-[#E76F45]/60 dark:hover:border-[#E76F45]/60/50'
                    }`}
                  >
                    <div className="flex items-center space-x-4 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center font-mono font-bold text-xs shrink-0 ${
                          rank === 1
                            ? 'bg-[#253B35] dark:bg-[#E76F45] text-white font-black'
                            : rank === 2
                            ? 'bg-[#E76F45] text-white font-bold'
                            : rank === 3
                            ? 'bg-[#EFE3D0] dark:bg-[#1C1F1D] text-[#E76F45] dark:text-[#E6A65D] border border-[#E2D5C1] dark:border-[#2C312E] font-bold'
                            : 'bg-[#EFE3D0] dark:bg-[#1C1F1D] text-[#5C6660] dark:text-[#F4EBDD]/85 border border-[#E2D5C1] dark:border-[#2C312E]'
                        }`}
                      >
                        #{rank}
                      </div>
                      <div className="min-w-0">
                        <h4 className="text-sm font-bold text-[#1D2421] dark:text-[#F4EBDD] flex items-center space-x-2 flex-wrap gap-y-1">
                          <span className="truncate">{item.full_name}</span>
                          <span className="text-[10px] font-mono bg-[#EFE3D0] dark:bg-[#1C1F1D] text-[#E76F45] dark:text-[#E6A65D] border border-[#E2D5C1] dark:border-[#2C312E] px-2.5 py-0.5 rounded-full">
                            {badge}
                          </span>
                        </h4>
                        <div className="flex items-center space-x-3 text-[11px] font-mono text-[#5C6660] dark:text-[#A39B8E] mt-0.5">
                          <span className="flex items-center space-x-1">
                            <Flame className="w-3.5 h-3.5 text-[#E76F45] dark:text-[#E6A65D]" />
                            <span>{item.streak_days || 0}d streak</span>
                          </span>
                          <span>•</span>
                          <span className="flex items-center space-x-1">
                            <Sparkles className="w-3.5 h-3.5 text-[#E76F45] dark:text-[#E6A65D]" />
                            <span>{attPercent} engagement</span>
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="text-right font-mono shrink-0">
                      <div className="text-base md:text-lg font-extrabold text-[#E76F45] dark:text-[#E6A65D] flex items-center justify-end space-x-1">
                        <Award className="w-4 h-4" />
                        <span>{item.total_xp || 0} XP</span>
                      </div>
                    </div>
                  </div>
                </StaggerItem>
              );
            })}
          </StaggerGrid>
        )}
      </div>
    </div>
  );
};
