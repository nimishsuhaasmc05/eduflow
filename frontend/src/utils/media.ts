const DEFAULT_API_URL = 'http://localhost:8000/api/v1';

const getConfiguredApiUrl = (): string => {
  try {
    const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> })?.env;
    if (metaEnv && typeof metaEnv.VITE_API_URL === 'string') {
      return metaEnv.VITE_API_URL;
    }
  } catch {
    // Ignore when running outside Vite (e.g., Node test runner)
  }
  return DEFAULT_API_URL;
};

/**
 * Strips trailing `/api/v1` and slashes from an API base URL to derive the backend origin.
 */
export const getBackendOrigin = (apiBaseUrl?: string): string => {
  const raw = typeof apiBaseUrl === 'string' ? apiBaseUrl.trim() : getConfiguredApiUrl().trim();
  if (!raw) return '';
  return raw.replace(/\/api\/v1\/?$/i, '').replace(/\/+$/, '');
};

/**
 * Safely resolves a media URL (avatar, video, thumbnail, attachment) into a browser-usable URL.
 * Returns `null` for missing, empty, or malformed URLs.
 */
export const resolveMediaUrl = (url?: string | null, apiBaseUrl?: string): string | null => {
  if (typeof url !== 'string') return null;

  const trimmed = url.trim();
  if (!trimmed || trimmed === 'null' || trimmed === 'undefined') {
    return null;
  }

  // Reject unsafe script schemes
  if (/^(javascript|vbscript):/i.test(trimmed)) {
    return null;
  }

  // Handle data: URLs
  if (/^data:/i.test(trimmed)) {
    return /^data:[a-z0-9.+-]+\/[a-z0-9.+-]+[^,\s]*,/i.test(trimmed) ? trimmed : null;
  }

  // Handle blob: URLs
  if (/^blob:/i.test(trimmed)) {
    try {
      new URL(trimmed);
      return trimmed;
    } catch {
      return null;
    }
  }

  // Handle absolute http:// and https:// URLs
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (!parsed.hostname) return null;
      return trimmed;
    } catch {
      return null;
    }
  }

  // Handle protocol-relative URLs (//cdn.example.com/...)
  if (trimmed.startsWith('//')) {
    try {
      const parsed = new URL(`https:${trimmed}`);
      if (!parsed.hostname) return null;
      return trimmed;
    } catch {
      return null;
    }
  }

  // Reject any other explicit/malformed scheme (e.g., ftp:, ht!tp:, mailto:)
  if (/^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(trimmed) || /^[^/]*:/.test(trimmed)) {
    return null;
  }

  // Reject strings containing whitespace or control characters in relative paths
  if (/\s/.test(trimmed) || [...trimmed].some((ch) => ch.charCodeAt(0) < 32)) {
    return null;
  }

  const origin = getBackendOrigin(apiBaseUrl);
  const normalizedPath = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;

  if (!origin) {
    return normalizedPath;
  }

  if (/^https?:\/\//i.test(origin)) {
    try {
      new URL(`${origin}${normalizedPath}`);
      return `${origin}${normalizedPath}`;
    } catch {
      return null;
    }
  }

  return `${origin}${normalizedPath}`;
};
