import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "../api/client";
import { IShipment } from "@store4riders/shared-types";

interface GetShipmentsParams {
  page?: number;
  limit?: number;
  provider?: string;
  status?: string;
  search?: string;
}

export function useAdminShipments(params: GetShipmentsParams = {}) {
  return useQuery({
    queryKey: ["admin", "shipments", params],
    queryFn: async () => {
      const searchParams = new URLSearchParams();
      if (params.page) searchParams.set("page", String(params.page));
      if (params.limit) searchParams.set("limit", String(params.limit));
      if (params.provider) searchParams.set("provider", params.provider);
      if (params.status) searchParams.set("status", params.status);
      if (params.search) searchParams.set("search", params.search);
      
      const response = await apiClient.get(`/admin/shipments?${searchParams.toString()}`);
      return response.data.data;
    },
  });
}

export function useAdminShipmentById(id: string) {
  return useQuery({
    queryKey: ["admin", "shipments", id],
    queryFn: async () => {
      const response = await apiClient.get(`/admin/shipments/${id}`);
      return response.data.data as IShipment;
    },
    enabled: !!id,
  });
}

export function useShipmentRates() {
  return useMutation({
    mutationFn: async (data: { orderId: string; weightKg: number; length?: number; breadth?: number; height?: number; isCod?: boolean }) => {
      const response = await apiClient.post(`/shipments/rates`, {
        orderId: data.orderId,
        weightKg: data.weightKg,
        length: data.length,
        breadth: data.breadth,
        height: data.height,
        isCod: data.isCod
      });
      return response.data.data;
    },
  });
}

export function useCreateShipment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: { orderId: string; provider: string; warehouseId?: string; length?: number; breadth?: number; height?: number; weight?: number }) => {
      const response = await apiClient.post(`/shipments/admin`, data);
      return response.data.data as IShipment;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["admin", "shipments"] });
      queryClient.invalidateQueries({ queryKey: ["shipments", "order", data.orderId] });
      queryClient.invalidateQueries({ queryKey: ["admin", "logistics-stats"] });
      queryClient.invalidateQueries({ queryKey: ["admin-order", data.orderId] });
      queryClient.invalidateQueries({ queryKey: ["admin-orders"] });
    },
  });
}

export interface PushToShiprocketPayload {
  orderId: string;
  warehouseId?: string;
  weightKg?: number;
  length?: number;
  breadth?: number;
  height?: number;
  autoAssignAwb?: boolean;
  recipientPhone?: string;
  recipientEmail?: string;
}

export function usePushToShiprocket() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: string | PushToShiprocketPayload) => {
      const payload = typeof data === "string" ? { orderId: data } : data;
      const response = await apiClient.post(`/shipments/admin/push-shiprocket`, payload);
      return response.data.data as IShipment;
    },
    onSuccess: (data, variables) => {
      const oid = data?.orderId || (typeof variables === "string" ? variables : variables?.orderId);
      queryClient.invalidateQueries({ queryKey: ["admin", "shipments"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "logistics-stats"] });
      queryClient.invalidateQueries({ queryKey: ["admin-orders"] });
      if (oid) {
        queryClient.invalidateQueries({ queryKey: ["shipments", "order", oid] });
        queryClient.invalidateQueries({ queryKey: ["admin-order", oid] });
        queryClient.invalidateQueries({ queryKey: ["order", oid] });
      }
      queryClient.invalidateQueries({ queryKey: ["shipments", "order"] });
    },
  });
}

export interface LinkShiprocketPayload {
  orderId: string;
  shiprocketOrderId?: string;
  shipmentId?: string;
  awb?: string;
  warehouseId?: string;
}

export function useLinkShiprocketShipment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: LinkShiprocketPayload) => {
      const response = await apiClient.post(`/shipments/admin/link-shiprocket`, data);
      return response.data.data as IShipment;
    },
    onSuccess: (data, variables) => {
      const oid = data?.orderId || variables?.orderId;
      queryClient.invalidateQueries({ queryKey: ["admin", "shipments"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "logistics-stats"] });
      queryClient.invalidateQueries({ queryKey: ["admin-orders"] });
      if (oid) {
        queryClient.invalidateQueries({ queryKey: ["shipments", "order", oid] });
        queryClient.invalidateQueries({ queryKey: ["admin-order", oid] });
        queryClient.invalidateQueries({ queryKey: ["order", oid] });
      }
      queryClient.invalidateQueries({ queryKey: ["shipments", "order"] });
    },
  });
}

export function useCreateDirectShipment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: {
      orderId: string;
      provider: "delhivery" | "xpressbees";
      warehouseId: string;
      weightKg: number;
      length?: number;
      breadth?: number;
      height?: number;
      recipientPhone?: string;
      recipientEmail?: string;
    }) => {
      const response = await apiClient.post(`/shipments/admin/direct`, data);
      return response.data.data as IShipment;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["admin", "shipments"] });
      queryClient.invalidateQueries({ queryKey: ["shipments", "order", data.orderId] });
      queryClient.invalidateQueries({ queryKey: ["admin", "logistics-stats"] });
      queryClient.invalidateQueries({ queryKey: ["admin-order", data.orderId] });
      queryClient.invalidateQueries({ queryKey: ["admin-orders"] });
    },
  });
}

export function useCreateManualShipment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: {
      orderId: string;
      courierName: string;
      awb: string;
      trackingUrl?: string;
    }) => {
      const response = await apiClient.post(`/shipments/admin/manual`, data);
      return response.data.data as IShipment;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["admin", "shipments"] });
      queryClient.invalidateQueries({ queryKey: ["shipments", "order", data.orderId] });
      queryClient.invalidateQueries({ queryKey: ["admin", "logistics-stats"] });
      queryClient.invalidateQueries({ queryKey: ["admin-orders"] });
      queryClient.invalidateQueries({ queryKey: ["admin-order", data.orderId] });
    },
  });
}

export function useSyncTracking() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (shipmentId: string) => {
      const response = await apiClient.post(`/shipments/admin/${shipmentId}/sync`);
      return response.data.data as IShipment;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["admin", "shipments"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "logistics-stats"] });
      queryClient.invalidateQueries({ queryKey: ["admin-orders"] });
      if (data?.orderId) {
        queryClient.invalidateQueries({ queryKey: ["shipments", "order", data.orderId] });
        queryClient.invalidateQueries({ queryKey: ["admin-order", data.orderId] });
      } else {
        queryClient.invalidateQueries({ queryKey: ["shipments", "order"] });
      }
    },
  });
}

export function useRequestPickup() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (shipmentId: string) => {
      const response = await apiClient.post(`/shipments/admin/${shipmentId}/pickup`);
      return response.data.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin", "shipments"] });
    },
  });
}

export function useCancelShipment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      shipmentId,
      reason,
      forceLocal,
    }: {
      shipmentId: string;
      reason?: string;
      forceLocal?: boolean;
    }) => {
      const response = await apiClient.post(`/shipments/admin/${shipmentId}/cancel`, {
        reason,
        ...(forceLocal ? { forceLocal: true } : {}),
      });
      return response.data.data as IShipment;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["admin", "shipments"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "logistics-stats"] });
      queryClient.invalidateQueries({ queryKey: ["admin-orders"] });
      if (data?.orderId) {
        queryClient.invalidateQueries({ queryKey: ["shipments", "order", data.orderId] });
        queryClient.invalidateQueries({ queryKey: ["admin-order", data.orderId] });
      } else {
        queryClient.invalidateQueries({ queryKey: ["shipments", "order"] });
      }
    },
  });
}
