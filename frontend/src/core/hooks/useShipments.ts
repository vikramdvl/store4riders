import { useQuery, type UseQueryOptions } from "@tanstack/react-query";
import { apiClient } from "../api/client";
import { IShipment } from "@store4riders/shared-types";

export function useOrderShipments(
  orderId: string,
  options?: {
    enabled?: boolean;
    refetchInterval?: UseQueryOptions<IShipment[]>["refetchInterval"];
    refetchIntervalInBackground?: boolean;
  }
) {
  return useQuery({
    queryKey: ["shipments", "order", orderId],
    queryFn: async () => {
      const response = await apiClient.get(`/shipments/order/${orderId}`);
      return response.data.data as IShipment[];
    },
    enabled: options?.enabled !== undefined ? Boolean(orderId) && options.enabled : !!orderId,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    refetchInterval: options?.refetchInterval ?? false,
    refetchIntervalInBackground: options?.refetchIntervalInBackground ?? false,
  });
}
