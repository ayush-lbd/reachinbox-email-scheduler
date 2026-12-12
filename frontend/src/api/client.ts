import axios, { AxiosError } from 'axios';
import type {
  EmailJob,
  EmailJobStatus,
  PaginatedResponse,
  SchedulePayload,
  ScheduleResponse,
  Sender,
  User,
} from '../types';

export const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000';

export const BULL_BOARD_URL =
  import.meta.env.VITE_BULL_BOARD_URL || `${API_BASE_URL}/admin/queues`;

export const TOKEN_STORAGE_KEY = 'reachinbox_jwt';

export class ApiError extends Error {
  status: number;
  details?: unknown;

  constructor(message: string, status = 500, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }
}

export const apiClient = axios.create({
  baseURL: `${API_BASE_URL}/api`,
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: 20000,
});

apiClient.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_STORAGE_KEY);
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  (error: AxiosError<{ error?: string; message?: string; details?: unknown }>) => {
    const status = error.response?.status ?? 500;
    const message =
      error.response?.data?.error ||
      error.response?.data?.message ||
      error.message ||
      'An unexpected error occurred';

    if (status === 401) {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
      window.dispatchEvent(new Event('reachinbox:unauthorized'));
    }

    return Promise.reject(new ApiError(message, status, error.response?.data?.details));
  }
);

export const authApi = {
  loginWithGoogle: async (credential: string): Promise<{ token: string; user: User }> => {
    const { data } = await apiClient.post<{ token: string; user: User }>('/auth/google', {
      credential,
    });
    return data;
  },

  getMe: async (): Promise<{ user: User }> => {
    const { data } = await apiClient.get<{ user: User }>('/auth/me');
    return data;
  },
};

export const slackApi = {
  getConnectUrl: async (): Promise<{ authUrl: string }> => {
    const { data } = await apiClient.get<{ authUrl: string }>('/slack/connect');
    return data;
  },

  disconnect: async (): Promise<{ success: boolean }> => {
    const { data } = await apiClient.delete<{ success: boolean }>('/slack/disconnect');
    return data;
  },
};

export const senderApi = {
  list: async (): Promise<{ senders: Sender[] }> => {
    const { data } = await apiClient.get<{ senders: Sender[] }>('/senders');
    return data;
  },

  create: async (payload: { name: string; hourlyLimit?: number }): Promise<{ sender: Sender }> => {
    const { data } = await apiClient.post<{ sender: Sender }>('/senders', payload);
    return data;
  },
};

export const emailApi = {
  schedule: async (payload: SchedulePayload): Promise<ScheduleResponse> => {
    const { data } = await apiClient.post<ScheduleResponse>('/emails/schedule', payload);
    return data;
  },

  getScheduled: async (page = 1, limit = 20): Promise<PaginatedResponse<EmailJob>> => {
    const { data } = await apiClient.get<PaginatedResponse<EmailJob>>('/emails/scheduled', {
      params: { page, limit },
    });
    return data;
  },

  getSent: async (page = 1, limit = 20): Promise<PaginatedResponse<EmailJob>> => {
    const { data } = await apiClient.get<PaginatedResponse<EmailJob>>('/emails/sent', {
      params: { page, limit },
    });
    return data;
  },

  search: async (params: {
    q: string;
    status?: EmailJobStatus | 'all';
    page?: number;
    limit?: number;
  }): Promise<PaginatedResponse<EmailJob>> => {
    const { data } = await apiClient.get<PaginatedResponse<EmailJob>>('/emails/search', {
      params,
    });
    return data;
  },
};
