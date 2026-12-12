import axios, {
  AxiosError,
  type AxiosInstance,
  type InternalAxiosRequestConfig,
} from 'axios';
import type { ApiErrorResponse, ApiSuccessResponse, RefreshResponseData } from '../types/api';
import { authSessionStorage } from './sessionStorage';
import { mockApiAdapter } from '../mocks/mockAdapter';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api/v1';
export const IS_MOCK_API_ENABLED = import.meta.env.VITE_USE_MOCK_API !== 'false';

interface RetryableRequestConfig extends InternalAxiosRequestConfig {
  _retry?: boolean;
}

export const apiClient: AxiosInstance = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15000,
  withCredentials: true, // Supports HttpOnly Secure refresh cookie in production HTTPS
  headers: {
    'Content-Type': 'application/json',
  },
  ...(IS_MOCK_API_ENABLED ? { adapter: mockApiAdapter } : {}),
});

// 1. Attach JWT Access Token to every outgoing request
apiClient.interceptors.request.use((config) => {
  const accessToken = authSessionStorage.getAccessToken();
  if (accessToken && config.headers) {
    config.headers.set('Authorization', `Bearer ${accessToken}`);
  }
  if (config.data instanceof FormData && config.headers) {
    config.headers.delete('Content-Type');
  }
  return config;
});

// 2. 30-Day Silent Refresh Token Queue Interceptor (docs/API_CONTRACT.md §1.2 & §3.3)
let isRefreshing = false;
let refreshSubscribers: Array<{
  resolve: (newAccessToken: string) => void;
  reject: (err: unknown) => void;
}> = [];

function notifyRefreshSubscribers(newAccessToken: string) {
  refreshSubscribers.forEach(({ resolve }) => resolve(newAccessToken));
  refreshSubscribers = [];
}

function rejectRefreshSubscribers(err: unknown) {
  refreshSubscribers.forEach(({ reject }) => reject(err));
  refreshSubscribers = [];
}

const PUBLIC_AUTH_PATHS = [
  '/auth/login',
  '/auth/register',
  '/auth/refresh',
  '/auth/forgot-password',
  '/auth/reset-password',
];

apiClient.interceptors.response.use(
  (response) => response,
  async (error: AxiosError<ApiErrorResponse>) => {
    const originalRequest = error.config as RetryableRequestConfig | undefined;
    if (!originalRequest) {
      return Promise.reject(error);
    }

    const requestUrl = originalRequest.url || '';
    const isPublicAuthEndpoint = PUBLIC_AUTH_PATHS.some((path) => requestUrl.includes(path));
    const status = error.response?.status;
    const errorCode = error.response?.data?.error?.code;

    // Trigger silent token rotation on 401 (TOKEN_EXPIRED or standard 401 on protected routes)
    if (
      status === 401 &&
      !originalRequest._retry &&
      !isPublicAuthEndpoint &&
      errorCode !== 'INVALID_REFRESH_TOKEN'
    ) {
      const refreshToken = authSessionStorage.getRefreshToken();
      if (!refreshToken) {
        authSessionStorage.clearSession();
        return Promise.reject(error);
      }

      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          refreshSubscribers.push({
            resolve: (newToken: string) => {
              originalRequest.headers.set('Authorization', `Bearer ${newToken}`);
              resolve(apiClient(originalRequest));
            },
            reject,
          });
        });
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        const refreshRes = await apiClient.post<ApiSuccessResponse<RefreshResponseData>>(
          '/auth/refresh',
          { refresh_token: refreshToken }
        );

        const { access_token, refresh_token } = refreshRes.data.data;
        authSessionStorage.updateTokens(access_token, refresh_token);
        notifyRefreshSubscribers(access_token);

        originalRequest.headers.set('Authorization', `Bearer ${access_token}`);
        return apiClient(originalRequest);
      } catch (refreshError) {
        rejectRefreshSubscribers(refreshError);
        authSessionStorage.clearSession();
        return Promise.reject(refreshError);
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(error);
  }
);

/**
 * Extracts a clean, user-friendly Azerbaijani error message from Axios responses.
 */
export function extractApiError(err: unknown): { code: string; message: string } {
  if (axios.isAxiosError<ApiErrorResponse>(err)) {
    const apiErr = err.response?.data?.error;
    if (apiErr?.message) {
      return {
        code: apiErr.code || 'API_ERROR',
        message: apiErr.message,
      };
    }
    if (err.code === 'ECONNABORTED') {
      return {
        code: 'TIMEOUT',
        message: 'Sorğunun cavab vaxtı bitdi. Zəhmət olmasa bir neçə saniyə sonra yenidən yoxlayın.',
      };
    }
    const status = err.response?.status;
    if (status === 502 || status === 503 || status === 504) {
      return {
        code: `HTTP_${status}`,
        message: `Server müvəqqəti cavab vermir (HTTP ${status}). Bir neçə saniyə sonra yenidən cəhd edin.`,
      };
    }
  }
  return {
    code: 'UNKNOWN_ERROR',
    message: 'Şəbəkə və ya server xətası baş verdi. Zəhmət olmasa yenidən yoxlayın.',
  };
}
