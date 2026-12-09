import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "../api/client";
import { toast } from "sonner";

export interface IMotorcycleModelItem {
  _id?: string;
  name: string;
  slug: string;
  brand: string;
  isActive: boolean;
  sortOrder: number;
  productCount: number;
  isManaged: boolean;
}

export interface IModelProductSummary {
  _id: string;
  name: string;
  sku: string;
  slug: string;
  image: string;
  basePrice: number;
  specialPrice?: number | null;
  stockStatus: number;
  status: string;
  models: string[];
  isAssigned: boolean;
}

export function useMotorcycleModels() {
  return useQuery<IMotorcycleModelItem[]>({
    queryKey: ["motorcycle-models"],
    queryFn: async () => {
      const res = await apiClient.get("/motorcycle-models");
      return res.data.data || [];
    },
  });
}

export function useModelProducts(modelName: string | null) {
  return useQuery<{
    modelName: string;
    assignedCount: number;
    assignedProducts: IModelProductSummary[];
    catalogProducts: IModelProductSummary[];
  }>({
    queryKey: ["motorcycle-model-products", modelName],
    queryFn: async () => {
      const res = await apiClient.get(`/motorcycle-models/${encodeURIComponent(modelName!)}/products`);
      return res.data.data;
    },
    enabled: Boolean(modelName),
  });
}

export function useCreateMotorcycleModel() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: { name: string; brand?: string; isActive?: boolean }) => {
      const res = await apiClient.post("/motorcycle-models", data);
      return res.data.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["motorcycle-models"] });
      queryClient.invalidateQueries({ queryKey: ["product_aggregations"] });
      toast.success("Motorcycle model added");
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.error || "Failed to add motorcycle model");
    },
  });
}

export function useUpdateMotorcycleModel() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      idOrSlug,
      data,
    }: {
      idOrSlug: string;
      data: { name?: string; oldName?: string; brand?: string; isActive?: boolean };
    }) => {
      const res = await apiClient.put(`/motorcycle-models/${encodeURIComponent(idOrSlug)}`, data);
      return res.data.data;
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["motorcycle-models"] });
      queryClient.invalidateQueries({ queryKey: ["product_aggregations"] });
      queryClient.invalidateQueries({ queryKey: ["products"] });
      const count = res?.updatedProductsCount || 0;
      toast.success(
        count > 0 ? `Model updated (${count} products synced)` : "Motorcycle model updated"
      );
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.error || "Failed to update motorcycle model");
    },
  });
}

export function useToggleMotorcycleModelVisibility() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: { name: string; isActive: boolean; brand?: string }) => {
      const res = await apiClient.put("/motorcycle-models/visibility", data);
      return res.data.data;
    },
    onSuccess: (_res, vars) => {
      queryClient.invalidateQueries({ queryKey: ["motorcycle-models"] });
      queryClient.invalidateQueries({ queryKey: ["product_aggregations"] });
      toast.success(vars.isActive ? `"${vars.name}" is now visible on storefront` : `"${vars.name}" hidden from storefront`);
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.error || "Failed to update visibility");
    },
  });
}

export function useDeleteMotorcycleModel() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (idOrName: string) => {
      const res = await apiClient.delete(`/motorcycle-models/${encodeURIComponent(idOrName)}`);
      return res.data.data;
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["motorcycle-models"] });
      queryClient.invalidateQueries({ queryKey: ["product_aggregations"] });
      queryClient.invalidateQueries({ queryKey: ["products"] });
      const count = res?.updatedProductsCount || 0;
      toast.success(
        count > 0
          ? `Model deleted & removed from ${count} products`
          : "Motorcycle model deleted"
      );
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.error || "Failed to delete motorcycle model");
    },
  });
}

export function useAssignMotorcycleModelProducts() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: {
      modelName: string;
      addProductIds: string[];
      removeProductIds: string[];
    }) => {
      const res = await apiClient.post("/motorcycle-models/assign", data);
      return res.data.data;
    },
    onSuccess: (res, vars) => {
      queryClient.invalidateQueries({ queryKey: ["motorcycle-models"] });
      queryClient.invalidateQueries({ queryKey: ["motorcycle-model-products", vars.modelName] });
      queryClient.invalidateQueries({ queryKey: ["product_aggregations"] });
      queryClient.invalidateQueries({ queryKey: ["products"] });
      toast.success(`Updated ${res?.updatedCount || 0} products for "${vars.modelName}"`);
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.error || "Failed to update product assignments");
    },
  });
}
