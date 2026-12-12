import { apiClient } from '../lib/axios';
import type {
  AccountStatus,
  AdminWhatsAppStatus,
  AdminWhatsAppTestResponse,
  ApiSuccessResponse,
  Broker,
  ForgotPasswordRequest,
  ForgotPasswordResponseData,
  LoginRequest,
  LoginResponseData,
  RegisterRequest,
  RegisterResponseData,
  ResetPasswordRequest,
  ResetPasswordResponseData,
  StampUploadResponseData,
} from '../types/api';

export const authService = {
  async register(payload: RegisterRequest): Promise<RegisterResponseData> {
    const res = await apiClient.post<ApiSuccessResponse<RegisterResponseData>>(
      '/auth/register',
      payload
    );
    return res.data.data;
  },

  async login(payload: LoginRequest): Promise<LoginResponseData> {
    const res = await apiClient.post<ApiSuccessResponse<LoginResponseData>>('/auth/login', payload);
    return res.data.data;
  },

  async logout(refreshToken: string | null): Promise<void> {
    await apiClient.post('/auth/logout', { refresh_token: refreshToken });
  },

  async getMe(): Promise<Broker> {
    const res = await apiClient.get<ApiSuccessResponse<Broker>>('/auth/me');
    return res.data.data;
  },

  async uploadStamp(file: File): Promise<string> {
    const formData = new FormData();
    formData.append('file', file);
    const res = await apiClient.post<ApiSuccessResponse<StampUploadResponseData>>(
      '/auth/stamp',
      formData,
      {
        headers: { 'Content-Type': 'multipart/form-data' },
      }
    );
    return res.data.data.stamp_image_url;
  },

  async forgotPassword(payload: ForgotPasswordRequest): Promise<ForgotPasswordResponseData> {
    const res = await apiClient.post<ApiSuccessResponse<ForgotPasswordResponseData>>(
      '/auth/forgot-password',
      payload
    );
    return res.data.data;
  },

  async resetPassword(payload: ResetPasswordRequest): Promise<ResetPasswordResponseData> {
    const res = await apiClient.post<ApiSuccessResponse<ResetPasswordResponseData>>(
      '/auth/reset-password',
      payload
    );
    return res.data.data;
  },

  async listBrokers(status?: AccountStatus | ''): Promise<Broker[]> {
    const res = await apiClient.get<ApiSuccessResponse<Broker[]>>('/admin/brokers', {
      params: status ? { status } : undefined,
    });
    return res.data.data;
  },

  async updateBrokerStatus(brokerId: string, status: AccountStatus): Promise<Broker> {
    const res = await apiClient.patch<ApiSuccessResponse<Broker>>(
      `/admin/brokers/${brokerId}/status`,
      { status }
    );
    return res.data.data;
  },

  async getWhatsAppStatus(): Promise<AdminWhatsAppStatus> {
    const res = await apiClient.get<ApiSuccessResponse<AdminWhatsAppStatus>>(
      '/admin/whatsapp/status'
    );
    return res.data.data;
  },

  async connectWhatsApp(): Promise<AdminWhatsAppStatus> {
    const res = await apiClient.post<ApiSuccessResponse<AdminWhatsAppStatus>>(
      '/admin/whatsapp/connect',
      undefined,
      { timeout: 30_000 }
    );
    return res.data.data;
  },

  async disconnectWhatsApp(): Promise<AdminWhatsAppStatus> {
    const res = await apiClient.post<ApiSuccessResponse<AdminWhatsAppStatus>>(
      '/admin/whatsapp/disconnect',
      undefined,
      { timeout: 20_000 }
    );
    return res.data.data;
  },

  async sendTestWhatsApp(phone: string, message?: string): Promise<AdminWhatsAppTestResponse> {
    const res = await apiClient.post<ApiSuccessResponse<AdminWhatsAppTestResponse>>(
      '/admin/whatsapp/test',
      { phone, message },
      { timeout: 30_000 }
    );
    return res.data.data;
  },
};
