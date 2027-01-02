import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/core/api/client";
import type {
  INewsletterTemplate,
  INewsletterCampaign,
  INewsletterSubscriber,
  INewsletterGroup,
  INewsletterAudiencePreview,
  INewsletterQueueStatus,
  INewsletterSegmentOptions,
} from "@store4riders/shared-types";
import type {
  NewsletterAudiencePreviewInput,
  NewsletterGroupInput,
  NewsletterGroupMembersInput,
  NewsletterTemplateInput,
  SendNewsletterCampaignInput,
} from "@store4riders/shared-validation";

export function useNewsletterSubscribers(
  page: number = 1,
  limit: number = 20,
  filters?: { groupId?: string; source?: string; search?: string }
) {
  const params = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  });
  if (filters?.groupId) params.set("groupId", filters.groupId);
  if (filters?.source) params.set("source", filters.source);
  if (filters?.search?.trim()) params.set("search", filters.search.trim());

  return useQuery<{
    items: INewsletterSubscriber[];
    totalCount: number;
    page: number;
    limit: number;
    totalPages: number;
  }>({
    queryKey: ["newsletter-subscribers", page, limit, filters?.groupId || "", filters?.source || "", filters?.search || ""],
    queryFn: async () => {
      const response = await apiClient.get(`/newsletter/subscribers?${params.toString()}`);
      return response.data.data;
    },
  });
}

export function useNewsletterQueueStatus() {
  return useQuery<INewsletterQueueStatus>({
    queryKey: ["newsletter-queue-status"],
    queryFn: async () => {
      const response = await apiClient.get("/newsletter/queue-status");
      return response.data.data;
    },
    refetchInterval: 30_000,
  });
}

export function useNewsletterGroups() {
  return useQuery<INewsletterGroup[]>({
    queryKey: ["newsletter-groups"],
    queryFn: async () => {
      const response = await apiClient.get("/newsletter/groups");
      return response.data.data;
    },
  });
}

export function useCreateNewsletterGroup() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (data: NewsletterGroupInput) => {
      const response = await apiClient.post("/newsletter/groups", data);
      return response.data.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["newsletter-groups"] });
    },
  });
}

export function useUpdateNewsletterGroup() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, data }: { id: string; data: NewsletterGroupInput }) => {
      const response = await apiClient.put(`/newsletter/groups/${id}`, data);
      return response.data.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["newsletter-groups"] });
    },
  });
}

export function useDeleteNewsletterGroup() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const response = await apiClient.delete(`/newsletter/groups/${id}`);
      return response.data.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["newsletter-groups"] });
      qc.invalidateQueries({ queryKey: ["newsletter-subscribers"] });
    },
  });
}

export function useAddNewsletterGroupMembers() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, data }: { id: string; data: NewsletterGroupMembersInput }) => {
      const response = await apiClient.post(`/newsletter/groups/${id}/members`, data);
      return response.data.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["newsletter-groups"] });
      qc.invalidateQueries({ queryKey: ["newsletter-subscribers"] });
    },
  });
}

export function useRemoveNewsletterGroupMembers() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, data }: { id: string; data: NewsletterGroupMembersInput }) => {
      const response = await apiClient.delete(`/newsletter/groups/${id}/members`, { data });
      return response.data.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["newsletter-groups"] });
      qc.invalidateQueries({ queryKey: ["newsletter-subscribers"] });
    },
  });
}

export function useNewsletterSegmentOptions() {
  return useQuery<INewsletterSegmentOptions>({
    queryKey: ["newsletter-segment-options"],
    queryFn: async () => {
      const response = await apiClient.get("/newsletter/segment-options");
      return response.data.data;
    },
    staleTime: 30_000,
  });
}

export function usePreviewNewsletterAudience() {
  return useMutation<INewsletterAudiencePreview, Error, NewsletterAudiencePreviewInput>({
    mutationFn: async (data) => {
      const response = await apiClient.post("/newsletter/audience/preview", data);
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
    refetchInterval: (query) => {
      const items = query.state.data?.items || [];
      const hasActive = items.some((c) => c.status === "queued" || c.status === "sending");
      return hasActive ? 10_000 : false;
    },
  });
}

export function useNewsletterCampaignDetails(id: string | null) {
  return useQuery<
    INewsletterCampaign & {
      recipientCounts: Record<"pending" | "queued" | "sent" | "failed" | "skipped", number>;
      failedRecipients: Array<{ email: string; error?: string; failedAt?: string; attempts?: number }>;
    }
  >({
    queryKey: ["newsletter-campaign-details", id],
    queryFn: async () => {
      const response = await apiClient.get(`/newsletter/campaigns/${id}`);
      return response.data.data;
    },
    enabled: Boolean(id),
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
      qc.invalidateQueries({ queryKey: ["newsletter-queue-status"] });
    },
  });
}

export function usePauseNewsletterCampaign() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const response = await apiClient.post(`/newsletter/campaigns/${id}/pause`);
      return response.data.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["newsletter-campaigns"] });
    },
  });
}

export function useResumeNewsletterCampaign() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const response = await apiClient.post(`/newsletter/campaigns/${id}/resume`);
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

export function useRetryFailedNewsletterCampaign() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const response = await apiClient.post(`/newsletter/campaigns/${id}/retry-failed`);
      return response.data.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["newsletter-campaigns"] });
    },
  });
}
