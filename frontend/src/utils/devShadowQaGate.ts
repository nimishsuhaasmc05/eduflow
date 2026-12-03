/**
 * Developer-only access gate for local Webcam QA & Shadow Challenger Diagnostics.
 * Never exposed to ordinary students or teachers in production builds unless
 * explicitly enabled via `?devShadowQa=1` or `localStorage.eduflow_dev_shadow_qa === '1'`.
 */

export const DEV_SHADOW_QA_STORAGE_KEY = 'eduflow_dev_shadow_qa';

export function isDevShadowQaEnabled(): boolean {
  try {
    const isDevBuild = Boolean((import.meta as { env?: { DEV?: boolean } })?.env?.DEV);
    if (isDevBuild) return true;
  } catch {
    // Ignore import.meta access errors in non-Vite test runners
  }

  if (typeof window === 'undefined') return false;

  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('devShadowQa') === '1') {
      return true;
    }
  } catch {
    // Ignore URL parsing errors
  }

  try {
    return window.localStorage.getItem(DEV_SHADOW_QA_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}
