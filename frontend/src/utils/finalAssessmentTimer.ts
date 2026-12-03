/**
 * Pure helper utilities for server-anchored Final Assessment countdowns and submission state.
 * Uses monotonic elapsed time from server-provided remaining_seconds so browser clock tampering
 * cannot extend or reset the deadline.
 */

export type TimerWarningLevel = 'normal' | 'warning_5m' | 'critical_1m' | 'expired';

export function computeInitialRemainingSeconds(startRes: {
  time_limit_minutes?: number | null;
  remaining_seconds?: number | null;
  expires_at?: string | null;
  server_now?: string | null;
  started_at?: string | null;
}): number | null {
  if (!startRes.time_limit_minutes || startRes.time_limit_minutes <= 0) {
    return null;
  }
  if (typeof startRes.remaining_seconds === 'number' && Number.isFinite(startRes.remaining_seconds)) {
    return Math.max(0, Math.floor(startRes.remaining_seconds));
  }
  if (startRes.expires_at && startRes.server_now) {
    const diffMs = Date.parse(startRes.expires_at) - Date.parse(startRes.server_now);
    return Math.max(0, Math.floor(diffMs / 1000));
  }
  return startRes.time_limit_minutes * 60;
}

export function computeMonotonicRemainingSeconds(
  initialRemainingSeconds: number,
  monotonicStartMs: number,
  monotonicNowMs: number
): number {
  const elapsedSeconds = Math.max(0, Math.floor((monotonicNowMs - monotonicStartMs) / 1000));
  return Math.max(0, initialRemainingSeconds - elapsedSeconds);
}

export function getTimerWarningLevel(remainingSeconds: number | null): TimerWarningLevel {
  if (remainingSeconds === null) return 'normal';
  if (remainingSeconds <= 0) return 'expired';
  if (remainingSeconds <= 60) return 'critical_1m';
  if (remainingSeconds <= 300) return 'warning_5m';
  return 'normal';
}

export function formatCountdown(remainingSeconds: number): string {
  const clamped = Math.max(0, Math.floor(remainingSeconds));
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

export function extractAssessmentErrorMessage(err: any, fallback: string): {
  message: string;
  isExpired: boolean;
} {
  const detail = err?.response?.data?.detail;
  if (detail && typeof detail === 'object') {
    const isExpired = detail.code === 'ASSESSMENT_TIME_EXPIRED';
    return {
      message: detail.message || fallback,
      isExpired,
    };
  }
  if (typeof detail === 'string' && detail.trim()) {
    return {
      message: detail,
      isExpired: detail.toLowerCase().includes('expired'),
    };
  }
  return { message: fallback, isExpired: false };
}
