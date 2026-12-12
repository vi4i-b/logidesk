import { apiClient } from '../lib/axios';
import type {
  ApiSuccessResponse,
  CmrStatus,
  CmrUploadResponseData,
  CreateTripRequest,
  DriverType,
  PublicLocationInfo,
  RequestLocationResponseData,
  SubmitDriverLocationRequest,
  SubmitDriverLocationResponseData,
  TripDetail,
  TripLocation,
  TripStatus,
  TripSummaryItem,
  ZayavkaData,
} from '../types/api';

export interface TripsQueryParams {
  status?: TripStatus | '';
  cmr_status?: CmrStatus | '';
  driver_type?: DriverType | '';
  search?: string;
}

export const tripsService = {
  async getTrips(params?: TripsQueryParams): Promise<TripSummaryItem[]> {
    const res = await apiClient.get<ApiSuccessResponse<TripSummaryItem[]>>('/trips', { params });
    return res.data.data;
  },

  async getTripById(id: string): Promise<TripDetail> {
    const res = await apiClient.get<ApiSuccessResponse<TripDetail>>(`/trips/${id}`);
    return res.data.data;
  },

  async createTrip(payload: CreateTripRequest): Promise<TripSummaryItem> {
    const res = await apiClient.post<ApiSuccessResponse<TripSummaryItem>>('/trips', payload);
    return res.data.data;
  },

  async updateTripStatus(id: string, status: TripStatus): Promise<TripSummaryItem> {
    const res = await apiClient.patch<ApiSuccessResponse<TripSummaryItem>>(`/trips/${id}/status`, {
      status,
    });
    return res.data.data;
  },

  async uploadTripCmr(id: string, file: File): Promise<CmrUploadResponseData> {
    const formData = new FormData();
    formData.append('file', file);
    const res = await apiClient.post<ApiSuccessResponse<CmrUploadResponseData>>(
      `/trips/${id}/cmr`,
      formData,
      {
        headers: { 'Content-Type': 'multipart/form-data' },
      }
    );
    return res.data.data;
  },

  async getZayavkaData(id: string): Promise<ZayavkaData> {
    const res = await apiClient.get<ApiSuccessResponse<ZayavkaData>>(`/trips/${id}/zayavka-data`);
    return res.data.data;
  },

  async requestDriverLocation(id: string): Promise<RequestLocationResponseData> {
    const res = await apiClient.post<ApiSuccessResponse<RequestLocationResponseData>>(
      `/trips/${id}/request-location`,
      undefined,
      { timeout: 30_000 }
    );
    return res.data.data;
  },

  async getTripLocations(id: string): Promise<TripLocation[]> {
    const res = await apiClient.get<ApiSuccessResponse<TripLocation[]>>(`/trips/${id}/locations`);
    return res.data.data;
  },

  // Public Driver Endpoints (/loc/:token — No Auth Header Needed)
  async getPublicLocationInfo(token: string): Promise<PublicLocationInfo> {
    const res = await apiClient.get<ApiSuccessResponse<PublicLocationInfo>>(`/loc/${token}`);
    return res.data.data;
  },

  async submitPublicDriverLocation(
    token: string,
    payload: SubmitDriverLocationRequest
  ): Promise<SubmitDriverLocationResponseData> {
    const res = await apiClient.post<ApiSuccessResponse<SubmitDriverLocationResponseData>>(
      `/loc/${token}`,
      payload
    );
    return res.data.data;
  },
};
