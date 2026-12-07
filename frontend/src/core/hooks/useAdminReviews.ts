import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/core/api/client";
import type { IReview, ReviewStatus } from "@store4riders/shared-types";

export interface AdminReviewsParams {
  page?: number;
  limit?: number;
  status?: "all" | ReviewStatus;
  search?: string;
  rating?: number;
}

export interface AdminReviewsResponse {
  items: IReview[];
  totalCount: number;
  page: number;
  limit: number;
  counts: {
    all: number;
    approved: number;
    pending: number;
    rejected: number;
  };
}

export function useAdminReviews(params: AdminReviewsParams) {
  const { page = 1, limit = 20, status = "all", search = "", rating } = params;
  return useQuery<AdminReviewsResponse>({
    queryKey: ["admin-reviews", page, limit, status, search, rating || ""],
    queryFn: async () => {
      const sp = new URLSearchParams({
        page: String(page),
        limit: String(limit),
        status,
      });
      if (search.trim()) sp.set("search", search.trim());
      if (rating) sp.set("rating", String(rating));
      const response = await apiClient.get(`/reviews/admin?${sp.toString()}`);
      return response.data.data;
    },
  });
}

export function useModerateReview() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      data,
    }: {
      id: string;
      data: { status?: ReviewStatus; isVerified?: boolean; adminReply?: string };
    }) => {
      const response = await apiClient.patch(`/reviews/admin/${id}`, data);
      return response.data.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin-reviews"] });
    },
  });
}

export function useDeleteAdminReview() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const response = await apiClient.delete(`/reviews/admin/${id}`);
      return response.data.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin-reviews"] });
    },
  });
}
