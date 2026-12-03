/**
 * Quiz Feedback Humor Library
 * Provides varied, friendly, lighthearted humorous lines for post-answer feedback.
 * Tailored to answer correctness, streaks, milestones, with zero shaming or repetitive insults.
 */

export type QuizHumorMode = 'enabled' | 'reduced' | 'disabled';

const CORRECT_HUMOR = [
  "Look at you flexing those synapses! 💪",
  "Your CPU must be running at 5.0 GHz today. ⚡",
  "Even GPT-4 is getting a little nervous right now. 🤖",
  "One concept down — that's how the boss level gets unlocked! 🎮",
  "Flawless execution! Not even a compiler warning. 🚀",
  "Are you caching these answers or are you just genuinely brilliant? 🧠",
  "Big brain energy detected in your facial landmarks. 🌟",
  "That was so smooth it had O(1) execution time. ⏱️",
  "You solved that faster than a binary search on a 2-element array! 🔍",
  "Your cognitive pace just broke the speed limit in 3 countries. 🏎️",
  "Syntax: valid. Logic: immaculate. Coffee: well deserved. ☕",
  "10/10 engineers agree: that was clean. 🛠️",
  "Boom! Direct hit to the knowledge base. 🎯",
  "Rumor has it Ada Lovelace just nodded approvingly from the great beyond. 📜"
];

const INCORRECT_HUMOR = [
  "Close! The compiler threw an exception, but that's what stack traces are for. 🛠️",
  "A minor syntax error in your train of thought — easy hotfix! 💡",
  "Even NASA had unit test failures before Apollo 11. Let's re-run! 🚀",
  "404: Correct answer not found yet. But caching is already active! 🌐",
  "No stress! Even neural networks need a few training epochs to converge. 🧠",
  "Almost had it! Think of this as a free training checkpoint. 💾",
  "Even top-tier code has an occasional commit fix. You're leveling up! 📈",
  "A bold hypothesis! Science was built on slightly incorrect first guesses. 🔬",
  "Don't worry, your brain is just doing garbage collection right now. 🧹",
  "Debugging is where real engineers are forged. Check the insight below! ⚙️",
  "That was the scenic route to the right answer. Let's take the expressway now! 🗺️",
  "Close! We'll just patch that in the next release. 📦"
];

const STREAK_HUMOR: Record<number, string[]> = {
  2: [
    "Two in a row! You're compiling without warnings! 🔥",
    "Double trouble! Synapses are officially firing in parallel. ⚡",
    "Back-to-back correct! Keep that momentum rolling. 🏃"
  ],
  3: [
    "Three-streak combo! Are you secretly an LLM with zero temperature? 🎯",
    "Hat trick! You're cruising through this module like an O(log N) algorithm. 🎩",
    "Three consecutive hits! The cognitive metrics are pure green right now! 🟢"
  ],
  5: [
    "UNSTOPPABLE! 5 in a row! Time to challenge the instructor. 👑",
    "God-mode activated! 5-streak masterclass. 🏆",
    "A 5-streak?! Save some brainpower for tomorrow! 🌌"
  ]
};

const MILESTONE_HUMOR: Record<number, string> = {
  5: "5 questions conquered! That's 100 XP toward your next mastery badge. 🎖️",
  10: "10 questions conquered! You're officially in the upper percentile of daily learners. 🏅",
  25: "25 questions in the books! Your neural pathways are paved with fiber optic cables. 🌐"
};

const LAST_SHOWN_KEY = 'eduflow_last_humor_indices';
const STREAK_KEY = 'eduflow_quiz_streak';
const TOTAL_ANSWERED_KEY = 'eduflow_quiz_total_answered';
const HUMOR_SETTING_KEY = 'eduflow_quiz_humor_mode';

export const getQuizHumorSetting = (): QuizHumorMode => {
  try {
    const saved = localStorage.getItem(HUMOR_SETTING_KEY);
    if (saved === 'reduced' || saved === 'disabled' || saved === 'enabled') {
      return saved;
    }
  } catch {}
  return 'enabled';
};

export const setQuizHumorSetting = (mode: QuizHumorMode) => {
  try {
    localStorage.setItem(HUMOR_SETTING_KEY, mode);
  } catch {}
};

export const getQuizStreak = (): number => {
  try {
    const val = localStorage.getItem(STREAK_KEY);
    return val ? parseInt(val, 10) || 0 : 0;
  } catch {
    return 0;
  }
};

export const updateQuizStreak = (isCorrect: boolean): number => {
  try {
    const current = getQuizStreak();
    const updated = isCorrect ? current + 1 : 0;
    localStorage.setItem(STREAK_KEY, String(updated));

    // Also track total answered
    const total = parseInt(localStorage.getItem(TOTAL_ANSWERED_KEY) || '0', 10) + 1;
    localStorage.setItem(TOTAL_ANSWERED_KEY, String(total));

    return updated;
  } catch {
    return isCorrect ? 1 : 0;
  }
};

export const getTotalQuizAnswered = (): number => {
  try {
    return parseInt(localStorage.getItem(TOTAL_ANSWERED_KEY) || '0', 10);
  } catch {
    return 0;
  }
};

const getRandomNonRepeating = (arr: string[]): string => {
  try {
    let recent: string[] = [];
    const stored = localStorage.getItem(LAST_SHOWN_KEY);
    if (stored) {
      recent = JSON.parse(stored);
    }
    const available = arr.filter((item) => !recent.includes(item));
    const pool = available.length > 0 ? available : arr;
    const picked = pool[Math.floor(Math.random() * pool.length)];

    recent.push(picked);
    if (recent.length > 5) recent.shift();
    localStorage.setItem(LAST_SHOWN_KEY, JSON.stringify(recent));

    return picked;
  } catch {
    return arr[Math.floor(Math.random() * arr.length)];
  }
};

export interface QuizHumorFeedback {
  humorLine: string | null;
  tag: string;
  isStreak: boolean;
  streakCount: number;
}

/**
 * Generates context-aware, witty, encouraging feedback based on submission outcome.
 */
export const getQuizHumorFeedback = (isCorrect: boolean): QuizHumorFeedback => {
  const mode = getQuizHumorSetting();
  const streak = updateQuizStreak(isCorrect);
  const total = getTotalQuizAnswered();

  if (mode === 'disabled') {
    return {
      humorLine: null,
      tag: isCorrect ? 'Correct' : 'Incorrect',
      isStreak: false,
      streakCount: streak
    };
  }

  // In reduced mode, only display humor on streaks or milestones
  if (mode === 'reduced' && streak < 2 && !MILESTONE_HUMOR[total]) {
    return {
      humorLine: isCorrect ? "Spot on! Well reasoned." : "Good attempt. Review the concept below.",
      tag: isCorrect ? 'Spot On' : 'Review Note',
      isStreak: false,
      streakCount: streak
    };
  }

  // Milestone check
  if (isCorrect && MILESTONE_HUMOR[total]) {
    return {
      humorLine: MILESTONE_HUMOR[total],
      tag: `Milestone: ${total} Questions`,
      isStreak: false,
      streakCount: streak
    };
  }

  // Streak check
  if (isCorrect && streak >= 5 && STREAK_HUMOR[5]) {
    return {
      humorLine: getRandomNonRepeating(STREAK_HUMOR[5]),
      tag: `${streak}x Answer Streak! 🔥`,
      isStreak: true,
      streakCount: streak
    };
  }
  if (isCorrect && streak >= 3 && STREAK_HUMOR[3]) {
    return {
      humorLine: getRandomNonRepeating(STREAK_HUMOR[3]),
      tag: `${streak}x Streak! 🎯`,
      isStreak: true,
      streakCount: streak
    };
  }
  if (isCorrect && streak === 2 && STREAK_HUMOR[2]) {
    return {
      humorLine: getRandomNonRepeating(STREAK_HUMOR[2]),
      tag: `2 in a row! ⚡`,
      isStreak: true,
      streakCount: streak
    };
  }

  // Standard Correct / Incorrect humor
  const pool = isCorrect ? CORRECT_HUMOR : INCORRECT_HUMOR;
  const picked = getRandomNonRepeating(pool);

  return {
    humorLine: picked,
    tag: isCorrect ? 'Tutor Wit' : 'Debug Hint',
    isStreak: false,
    streakCount: streak
  };
};
