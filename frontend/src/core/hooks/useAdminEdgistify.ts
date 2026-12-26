import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "../api/client";

export interface EdgistifyActionLine {
  sku?: string;
  productSku?: string;
  productId?: string;
  variantId?: string;
  quantity?: number;
  reason?: string;
}

export function useEdgistifyPush() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (orderId: string) => {
      const response = await apiClient.post(`/orders/admin/${orderId}/edgistify/push`);
      return response.data.data;
    },
    onSuccess: (_data, orderId) => {
      queryClient.invalidateQueries({ queryKey: ["admin-order", orderId] });
      queryClient.invalidateQueries({ queryKey: ["admin-orders"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "logistics-stats"] });
    },
  });
}

export function useEdgistifyCancel() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: { orderId: string; reason: string; lines?: EdgistifyActionLine[] }) => {
      const response = await apiClient.post(`/orders/admin/${params.orderId}/edgistify/cancel`, {
        reason: params.reason,
        ...(params.lines?.length ? { lines: params.lines } : {}),
      });
      return response.data.data;
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ["admin-order", variables.orderId] });
      queryClient.invalidateQueries({ queryKey: ["admin-orders"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "logistics-stats"] });
    },
  });
}

export function useEdgistifyReturn() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: { orderId: string; reason: string; lines?: EdgistifyActionLine[] }) => {
      const response = await apiClient.post(`/orders/admin/${params.orderId}/edgistify/return`, {
        reason: params.reason,
        ...(params.lines?.length ? { lines: params.lines } : {}),
      });
      return response.data.data;
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ["admin-order", variables.orderId] });
      queryClient.invalidateQueries({ queryKey: ["admin-orders"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "logistics-stats"] });
    },
  });
}
