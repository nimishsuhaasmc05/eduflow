export interface AuthTokenStorage {
  getAccessToken: () => string | null;
  getRefreshToken: () => string | null;
  setTokens: (accessToken: string, refreshToken?: string) => void;
  clearTokens: () => void;
}

export interface RefreshResponsePayload {
  access_token: string;
  refresh_token?: string;
  token_type?: string;
}

const EXCLUDED_AUTH_PATHS = ['/auth/login', '/auth/register', '/auth/refresh', '/auth/verify-firebase', '/auth/verify-email'];

/**
 * Returns true if the request URL is an auth endpoint that must never trigger
 * automatic 401 refresh-and-retry (prevents infinite loops).
 */
export function isAuthRefreshExcludedUrl(url?: string): boolean {
  if (!url || typeof url !== 'string') return false;
  const normalized = url.toLowerCase();
  return EXCLUDED_AUTH_PATHS.some((path) => normalized.includes(path));
}

export interface SingleFlightRefreshController {
  handleUnauthorizedError: (error: any) => Promise<any>;
  reset: () => void;
}

export interface SingleFlightRefreshOptions {
  storage: AuthTokenStorage;
  requestRefresh: (refreshToken: string) => Promise<RefreshResponsePayload>;
  retryRequest: (config: any) => Promise<any>;
  onAuthFailure?: () => void;
}

/**
 * Creates a single-flight 401 response error handler.
 * Concurrent 401 responses share one in-flight refresh promise and never loop.
 */
export function createSingleFlightRefreshHandler(
  options: SingleFlightRefreshOptions
): SingleFlightRefreshController {
  let inFlightRefresh: Promise<string> | null = null;

  const failAndClear = (originalError: any) => {
    options.storage.clearTokens();
    if (options.onAuthFailure) {
      try {
        options.onAuthFailure();
      } catch {
        // Ignore listener errors during auth cleanup
      }
    }
    return Promise.reject(originalError);
  };

  const handleUnauthorizedError = async (error: any): Promise<any> => {
    const status = error?.response?.status;
    const originalRequest = error?.config;

    if (status !== 401 || !originalRequest) {
      return Promise.reject(error);
    }

    if (originalRequest._retry || isAuthRefreshExcludedUrl(originalRequest.url)) {
      return Promise.reject(error);
    }

    const refreshToken = options.storage.getRefreshToken();
    if (!refreshToken) {
      return failAndClear(error);
    }

    originalRequest._retry = true;

    if (!inFlightRefresh) {
      inFlightRefresh = (async () => {
        const data = await options.requestRefresh(refreshToken);
        if (!data || !data.access_token || typeof data.access_token !== 'string') {
          throw new Error('Invalid refresh token response');
        }
        options.storage.setTokens(data.access_token, data.refresh_token);
        return data.access_token;
      })().finally(() => {
        inFlightRefresh = null;
      });
    }

    try {
      const newAccessToken = await inFlightRefresh;
      originalRequest.headers = originalRequest.headers || {};
      originalRequest.headers.Authorization = `Bearer ${newAccessToken}`;
      return await options.retryRequest(originalRequest);
    } catch (refreshError) {
      return failAndClear(refreshError);
    }
  };

  return {
    handleUnauthorizedError,
    reset: () => {
      inFlightRefresh = null;
    },
  };
}
