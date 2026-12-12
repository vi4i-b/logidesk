import { apiClient } from '../lib/axios';
import type {
  ApiSuccessResponse,
  Client,
  CreateClientRequest,
  CreateDriverRequest,
  Driver,
  DriverDocument,
  DriverReliability,
  DriverType,
  UpdateClientRequest,
  UpdateDriverRequest,
} from '../types/api';

export interface DriversQueryParams {
  type?: DriverType | '';
  reliability?: DriverReliability | '';
  search?: string;
}

export interface ClientsQueryParams {
  search?: string;
}

export const crmService = {
  async getDrivers(params?: DriversQueryParams): Promise<Driver[]> {
    const res = await apiClient.get<ApiSuccessResponse<Driver[]>>('/drivers', { params });
    return res.data.data;
  },

  async createDriver(payload: CreateDriverRequest): Promise<Driver> {
    const res = await apiClient.post<ApiSuccessResponse<Driver>>('/drivers', payload);
    return res.data.data;
  },

  async updateDriver(id: string, payload: UpdateDriverRequest): Promise<Driver> {
    const res = await apiClient.patch<ApiSuccessResponse<Driver>>(`/drivers/${id}`, payload);
    return res.data.data;
  },

  async deleteDriver(id: string): Promise<void> {
    await apiClient.delete(`/drivers/${id}`);
  },

  // Driver Document Gallery (§6.3 — Category-less bulk upload)
  async getDriverDocuments(driverId: string): Promise<DriverDocument[]> {
    const res = await apiClient.get<ApiSuccessResponse<DriverDocument[]>>(
      `/drivers/${driverId}/documents`
    );
    return res.data.data;
  },

  async uploadDriverDocuments(driverId: string, files: File[]): Promise<DriverDocument[]> {
    const formData = new FormData();
    files.forEach((file) => {
      formData.append('files', file);
    });
    const res = await apiClient.post<ApiSuccessResponse<DriverDocument[]>>(
      `/drivers/${driverId}/documents`,
      formData,
      {
        headers: { 'Content-Type': 'multipart/form-data' },
      }
    );
    return res.data.data;
  },

  async deleteDriverDocument(driverId: string, docId: string): Promise<void> {
    await apiClient.delete(`/drivers/${driverId}/documents/${docId}`);
  },

  // Clients (Cargo Owners — phone optional/nullable)
  async getClients(params?: ClientsQueryParams): Promise<Client[]> {
    const res = await apiClient.get<ApiSuccessResponse<Client[]>>('/clients', { params });
    return res.data.data;
  },

  async createClient(payload: CreateClientRequest): Promise<Client> {
    const res = await apiClient.post<ApiSuccessResponse<Client>>('/clients', payload);
    return res.data.data;
  },

  async updateClient(id: string, payload: UpdateClientRequest): Promise<Client> {
    const res = await apiClient.patch<ApiSuccessResponse<Client>>(`/clients/${id}`, payload);
    return res.data.data;
  },

  async deleteClient(id: string): Promise<void> {
    await apiClient.delete(`/clients/${id}`);
  },
};
