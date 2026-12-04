import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/core/api/client";
import type {
  INewsletterTemplate,
  INewsletterCampaign,
  INewsletterSubscriber,
} from "@store4riders/shared-types";
import type {
  NewsletterTemplateInput,
  SendNewsletterCampaignInput,
} from "@store4riders/shared-validation";

export function useNewsletterSubscribers(page: number = 1, limit: number = 20) {
  return useQuery<{
    items: INewsletterSubscriber[];
    totalCount: number;
    page: number;
    limit: number;
    totalPages: number;
  }>({
    queryKey: ["newsletter-subscribers", page, limit],
    queryFn: async () => {
      const response = await apiClient.get(`/newsletter/subscribers?page=${page}&limit=${limit}`);
      return response.data.data;
    },
  });
}

export function useNewsletterTemplates() {
  return useQuery<INewsletterTemplate[]>({
    queryKey: ["newsletter-templates"],
    queryFn: async () => {
      const response = await apiClient.get("/newsletter/templates");
      return response.data.data;
    },
  });
}

export function useCreateNewsletterTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (data: NewsletterTemplateInput) => {
      const response = await apiClient.post("/newsletter/templates", data);
      return response.data.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["newsletter-templates"] });
    },
  });
}

export function useUpdateNewsletterTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, data }: { id: string; data: NewsletterTemplateInput }) => {
      const response = await apiClient.put(`/newsletter/templates/${id}`, data);
      return response.data.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["newsletter-templates"] });
    },
  });
}

export function useDeleteNewsletterTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const response = await apiClient.delete(`/newsletter/templates/${id}`);
      return response.data.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["newsletter-templates"] });
    },
  });
}

export function useNewsletterCampaigns(page: number = 1, limit: number = 15) {
  return useQuery<{
    items: INewsletterCampaign[];
    totalCount: number;
    page: number;
    limit: number;
    totalPages: number;
  }>({
    queryKey: ["newsletter-campaigns", page, limit],
    queryFn: async () => {
      const response = await apiClient.get(`/newsletter/campaigns?page=${page}&limit=${limit}`);
      return response.data.data;
    },
  });
}

export function useSendNewsletterCampaign() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (data: SendNewsletterCampaignInput) => {
      const response = await apiClient.post("/newsletter/send", data);
      return response.data.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["newsletter-campaigns"] });
    },
  });
}

export function useCancelNewsletterCampaign() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const response = await apiClient.post(`/newsletter/campaigns/${id}/cancel`);
      return response.data.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["newsletter-campaigns"] });
    },
  });
}
