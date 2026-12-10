import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "../api/client";
import { IBlogPost, IBlogCategory, IBlogComment, IBlogPostQuery, IBlogAuthorProfile } from "@store4riders/shared-types";
import { toast } from "sonner";
import { revalidateStorefrontPaths } from "../utils/revalidateStorefront";

export interface PaginatedBlogResponse {
  items: IBlogPost[];
  totalCount: number;
  page: number;
  limit: number;
  totalPages: number;
}

// ===================== PUBLIC HOOKS =====================

export function usePublicBlogPosts(
  params: IBlogPostQuery = {},
  options?: {
    initialData?: PaginatedBlogResponse;
    initialDataUpdatedAt?: number;
    enabled?: boolean;
  }
) {
  return useQuery({
    queryKey: ["blog-posts", params],
    queryFn: async () => {
      const query = new URLSearchParams();
      if (params.page) query.set("page", params.page.toString());
      if (params.limit) query.set("limit", params.limit.toString());
      if (params.categorySlug) query.set("categorySlug", params.categorySlug);
      if (params.authorSlug) query.set("authorSlug", params.authorSlug);
      if (params.search) query.set("search", params.search);
      if (params.tag) query.set("tag", params.tag);
      if (params.sortBy) query.set("sortBy", params.sortBy);
      if (params.sortOrder) query.set("sortOrder", params.sortOrder);

      const response = await apiClient.get(`/blog/posts?${query.toString()}`);
      return response.data.data as PaginatedBlogResponse;
    },
    initialData: options?.initialData,
    initialDataUpdatedAt: options?.initialDataUpdatedAt,
    enabled: options?.enabled ?? true,
  });
}

export function usePublicBlogPost(slug: string) {
  return useQuery({
    queryKey: ["blog-post", slug],
    queryFn: async () => {
      const response = await apiClient.get(`/blog/posts/${encodeURIComponent(slug)}`);
      return response.data.data as IBlogPost;
    },
    enabled: !!slug,
  });
}

export function useRelatedBlogPosts(
  slug: string,
  limit: number = 3,
  options?: {
    initialData?: IBlogPost[];
    initialDataUpdatedAt?: number;
  }
) {
  return useQuery({
    queryKey: ["blog-related", slug, limit],
    queryFn: async () => {
      const response = await apiClient.get(
        `/blog/posts/${encodeURIComponent(slug)}/related?limit=${limit}`
      );
      return (response.data.data || []) as IBlogPost[];
    },
    enabled: !!slug,
    initialData: options?.initialData,
    initialDataUpdatedAt: options?.initialDataUpdatedAt,
  });
}

export function usePublicBlogCategories(options?: {
  initialData?: IBlogCategory[];
  initialDataUpdatedAt?: number;
}) {
  return useQuery({
    queryKey: ["blog-categories"],
    queryFn: async () => {
      const response = await apiClient.get("/blog/categories");
      return response.data.data as IBlogCategory[];
    },
    initialData: options?.initialData,
    initialDataUpdatedAt: options?.initialDataUpdatedAt,
  });
}

// ===================== ADMIN HOOKS =====================

export function useAdminBlogPosts(params: IBlogPostQuery = {}) {
  return useQuery({
    queryKey: ["admin-blog-posts", params],
    queryFn: async () => {
      const query = new URLSearchParams();
      if (params.page) query.set("page", params.page.toString());
      if (params.limit) query.set("limit", params.limit.toString());
      if (params.status) query.set("status", params.status);
      if (params.categorySlug) query.set("categorySlug", params.categorySlug);
      if (params.authorSlug) query.set("authorSlug", params.authorSlug);
      if (params.search) query.set("search", params.search);
      if (params.sortBy) query.set("sortBy", params.sortBy);
      if (params.sortOrder) query.set("sortOrder", params.sortOrder);

      const response = await apiClient.get(`/blog/admin/posts?${query.toString()}`);
      return response.data.data as PaginatedBlogResponse;
    },
  });
}

export function useAdminBlogPost(id: string) {
  return useQuery({
    queryKey: ["admin-blog-post", id],
    queryFn: async () => {
      const response = await apiClient.get(`/blog/admin/posts/${id}`);
      return response.data.data as IBlogPost;
    },
    enabled: !!id,
  });
}

export function useCreateBlogPost() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: Partial<IBlogPost>) => {
      const response = await apiClient.post("/blog/admin/posts", data);
      return response.data.data;
    },
    onSuccess: (createdPost) => {
      queryClient.invalidateQueries({ queryKey: ["admin-blog-posts"] });
      queryClient.invalidateQueries({ queryKey: ["blog-posts"] });
      queryClient.invalidateQueries({ queryKey: ["blog-categories"] });
      queryClient.invalidateQueries({ queryKey: ["admin-blog-categories"] });
      revalidateStorefrontPaths([
        "/guides",
        createdPost?.slug ? `/guides/post/${createdPost.slug}` : undefined,
        createdPost?.slug ? `/guides/${createdPost.slug}` : undefined,
        createdPost?.categorySlug ? `/guides/category/${createdPost.categorySlug}` : undefined,
        createdPost?.categorySlug ? `/guides/${createdPost.categorySlug}` : undefined,
      ]);
      toast.success("Blog post created successfully!");
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.error || "Failed to create blog post");
    },
  });
}

export function useUpdateBlogPost() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      data,
    }: {
      id: string;
      data: Partial<IBlogPost>;
      previousSlug?: string;
      previousCategorySlug?: string;
    }) => {
      const response = await apiClient.put(`/blog/admin/posts/${id}`, data);
      return response.data.data;
    },
    onSuccess: (updatedPost, variables) => {
      queryClient.invalidateQueries({ queryKey: ["admin-blog-posts"] });
      queryClient.invalidateQueries({ queryKey: ["admin-blog-post", variables.id] });
      queryClient.invalidateQueries({ queryKey: ["blog-posts"] });
      if (updatedPost?.slug) {
        queryClient.invalidateQueries({ queryKey: ["blog-post", updatedPost.slug] });
        queryClient.invalidateQueries({ queryKey: ["blog-related", updatedPost.slug] });
      }
      if (variables.previousSlug && variables.previousSlug !== updatedPost?.slug) {
        queryClient.invalidateQueries({ queryKey: ["blog-post", variables.previousSlug] });
        queryClient.invalidateQueries({ queryKey: ["blog-related", variables.previousSlug] });
      }
      queryClient.invalidateQueries({ queryKey: ["blog-categories"] });
      queryClient.invalidateQueries({ queryKey: ["admin-blog-categories"] });
      revalidateStorefrontPaths([
        "/guides",
        updatedPost?.slug ? `/guides/post/${updatedPost.slug}` : undefined,
        updatedPost?.slug ? `/guides/${updatedPost.slug}` : undefined,
        variables.previousSlug && variables.previousSlug !== updatedPost?.slug
          ? `/guides/post/${variables.previousSlug}`
          : undefined,
        variables.previousSlug && variables.previousSlug !== updatedPost?.slug
          ? `/guides/${variables.previousSlug}`
          : undefined,
        updatedPost?.categorySlug ? `/guides/category/${updatedPost.categorySlug}` : undefined,
        updatedPost?.categorySlug ? `/guides/${updatedPost.categorySlug}` : undefined,
        variables.previousCategorySlug && variables.previousCategorySlug !== updatedPost?.categorySlug
          ? `/guides/category/${variables.previousCategorySlug}`
          : undefined,
      ]);
      toast.success("Blog post updated successfully!");
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.error || error.response?.data?.message || "Failed to update blog post");
    },
  });
}

export function useDeleteBlogPost() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const response = await apiClient.delete(`/blog/admin/posts/${id}`);
      return response.data.data;
    },
    onSuccess: (deletedPost) => {
      queryClient.invalidateQueries({ queryKey: ["admin-blog-posts"] });
      queryClient.invalidateQueries({ queryKey: ["blog-posts"] });
      queryClient.invalidateQueries({ queryKey: ["blog-categories"] });
      queryClient.invalidateQueries({ queryKey: ["admin-blog-categories"] });
      revalidateStorefrontPaths([
        "/guides",
        deletedPost?.slug ? `/guides/post/${deletedPost.slug}` : undefined,
        deletedPost?.slug ? `/guides/${deletedPost.slug}` : undefined,
        deletedPost?.categorySlug ? `/guides/category/${deletedPost.categorySlug}` : undefined,
        deletedPost?.categorySlug ? `/guides/${deletedPost.categorySlug}` : undefined,
      ]);
      toast.success("Blog post deleted successfully!");
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.error || "Failed to delete blog post");
    },
  });
}

export function useAdminBlogCategories() {
  return useQuery({
    queryKey: ["admin-blog-categories"],
    queryFn: async () => {
      const response = await apiClient.get("/blog/admin/categories");
      return response.data.data as IBlogCategory[];
    },
  });
}

export function useCreateBlogCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: Partial<IBlogCategory>) => {
      const response = await apiClient.post("/blog/admin/categories", data);
      return response.data.data;
    },
    onSuccess: (createdCat) => {
      queryClient.invalidateQueries({ queryKey: ["admin-blog-categories"] });
      queryClient.invalidateQueries({ queryKey: ["blog-categories"] });
      revalidateStorefrontPaths([
        "/guides",
        createdCat?.slug ? `/guides/category/${createdCat.slug}` : undefined,
        createdCat?.slug ? `/guides/${createdCat.slug}` : undefined,
      ]);
      toast.success("Category created successfully!");
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.error || "Failed to create category");
    },
  });
}

export function useUpdateBlogCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, data }: { id: string; data: Partial<IBlogCategory> }) => {
      const response = await apiClient.put(`/blog/admin/categories/${id}`, data);
      return response.data.data;
    },
    onSuccess: (updatedCat) => {
      queryClient.invalidateQueries({ queryKey: ["admin-blog-categories"] });
      queryClient.invalidateQueries({ queryKey: ["blog-categories"] });
      queryClient.invalidateQueries({ queryKey: ["admin-blog-posts"] });
      queryClient.invalidateQueries({ queryKey: ["blog-posts"] });
      revalidateStorefrontPaths([
        "/guides",
        updatedCat?.slug ? `/guides/category/${updatedCat.slug}` : undefined,
        updatedCat?.slug ? `/guides/${updatedCat.slug}` : undefined,
      ]);
      toast.success("Category updated successfully!");
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.error || error.response?.data?.message || "Failed to update category");
    },
  });
}

export function useDeleteBlogCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const response = await apiClient.delete(`/blog/admin/categories/${id}`);
      return response.data.data;
    },
    onSuccess: (deletedCat) => {
      queryClient.invalidateQueries({ queryKey: ["admin-blog-categories"] });
      queryClient.invalidateQueries({ queryKey: ["blog-categories"] });
      queryClient.invalidateQueries({ queryKey: ["admin-blog-posts"] });
      queryClient.invalidateQueries({ queryKey: ["blog-posts"] });
      revalidateStorefrontPaths([
        "/guides",
        deletedCat?.slug ? `/guides/category/${deletedCat.slug}` : undefined,
        deletedCat?.slug ? `/guides/${deletedCat.slug}` : undefined,
      ]);
      toast.success("Category deleted successfully!");
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.error || error.response?.data?.message || "Failed to delete category");
    },
  });
}

export function useSeedBlogContent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: { categories: any[]; posts: any[] }) => {
      const response = await apiClient.post("/blog/admin/seed", data);
      return response.data.data;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["admin-blog-posts"] });
      queryClient.invalidateQueries({ queryKey: ["admin-blog-categories"] });
      revalidateStorefrontPaths(["/guides"]);
      toast.success(`Seeded ${data.postsSeeded} articles and ${data.categoriesSeeded} categories!`);
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.error || "Failed to seed content");
    },
  });
}

// ===================== RELATED PRODUCTS & COMMENTS =====================

export function useRelatedBlogProducts(slug: string) {
  return useQuery({
    queryKey: ["blog-related-products", slug],
    queryFn: async () => {
      const response = await apiClient.get(`/blog/posts/${encodeURIComponent(slug)}/related-products`);
      return (response.data.data || []) as any[];
    },
    enabled: !!slug,
  });
}

export function useBlogComments(slug: string) {
  return useQuery({
    queryKey: ["blog-comments", slug],
    queryFn: async () => {
      const response = await apiClient.get(`/blog/posts/${encodeURIComponent(slug)}/comments`);
      return (response.data.data || []) as IBlogComment[];
    },
    enabled: !!slug,
  });
}

export function useSubmitBlogComment(slug: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: {
      authorName: string;
      authorEmail: string;
      comment: string;
      website?: string;
      formLoadedAt?: number;
    }) => {
      const response = await apiClient.post(
        `/blog/posts/${encodeURIComponent(slug)}/comments`,
        data
      );
      return response.data;
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["blog-comments", slug] });
      toast.success(res?.message || "Comment posted!");
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.error || error?.response?.data?.message || "Failed to submit comment");
    },
  });
}

export function useToggleBlogCommentLike(slug: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ commentId, action }: { commentId: string; action: "like" | "unlike" }) => {
      const response = await apiClient.post(`/blog/comments/${encodeURIComponent(commentId)}/like`, {
        action,
      });
      return response.data.data as IBlogComment;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["blog-comments", slug] });
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.error || "Could not update like");
    },
  });
}

export interface AdminBlogCommentsResponse {
  items: IBlogComment[];
  totalCount: number;
  page: number;
  limit: number;
  totalPages: number;
  counts: { all: number; pending: number; approved: number; rejected: number };
}

export function useAdminBlogComments(params: {
  page?: number;
  limit?: number;
  status?: string;
  search?: string;
} = {}) {
  return useQuery({
    queryKey: ["admin-blog-comments", params],
    queryFn: async () => {
      const query = new URLSearchParams();
      if (params.page) query.set("page", String(params.page));
      if (params.limit) query.set("limit", String(params.limit));
      if (params.status) query.set("status", params.status);
      if (params.search) query.set("search", params.search);
      const response = await apiClient.get(`/blog/admin/comments?${query.toString()}`);
      return response.data.data as AdminBlogCommentsResponse;
    },
  });
}

export function useModerateBlogComment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      status,
      adminReply,
    }: {
      id: string;
      status?: "pending" | "approved" | "rejected";
      adminReply?: string;
    }) => {
      const response = await apiClient.patch(`/blog/admin/comments/${id}`, { status, adminReply });
      return response.data.data as IBlogComment;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-blog-comments"] });
      queryClient.invalidateQueries({ queryKey: ["blog-comments"] });
      toast.success("Comment updated!");
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.error || "Failed to update comment");
    },
  });
}

export function useDeleteBlogComment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await apiClient.delete(`/blog/admin/comments/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-blog-comments"] });
      queryClient.invalidateQueries({ queryKey: ["blog-comments"] });
      toast.success("Comment deleted!");
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.error || "Failed to delete comment");
    },
  });
}

// ===================== AUTHORS HOOKS =====================

export function usePublicBlogAuthors(options?: {
  initialData?: IBlogAuthorProfile[];
  initialDataUpdatedAt?: number;
}) {
  return useQuery({
    queryKey: ["blog-authors"],
    queryFn: async () => {
      const response = await apiClient.get("/blog/authors");
      return (response.data.data || []) as IBlogAuthorProfile[];
    },
    initialData: options?.initialData,
    initialDataUpdatedAt: options?.initialDataUpdatedAt,
  });
}

export function useAdminBlogAuthors() {
  return useQuery({
    queryKey: ["admin-blog-authors"],
    queryFn: async () => {
      const response = await apiClient.get("/blog/admin/authors");
      return (response.data.data || []) as IBlogAuthorProfile[];
    },
  });
}

export function useCreateBlogAuthor() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: Partial<IBlogAuthorProfile>) => {
      const response = await apiClient.post("/blog/admin/authors", data);
      return response.data.data as IBlogAuthorProfile;
    },
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ["admin-blog-authors"] });
      queryClient.invalidateQueries({ queryKey: ["blog-authors"] });
      toast.success("Author created!");
      if (created?.slug) {
        void revalidateStorefrontPaths([`/guides/author/${created.slug}`, "/guides"]);
      }
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.error || "Failed to create author");
    },
  });
}

export function useUpdateBlogAuthor() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, data }: { id: string; data: Partial<IBlogAuthorProfile> }) => {
      const response = await apiClient.put(`/blog/admin/authors/${id}`, data);
      return response.data.data as IBlogAuthorProfile;
    },
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ["admin-blog-authors"] });
      queryClient.invalidateQueries({ queryKey: ["blog-authors"] });
      queryClient.invalidateQueries({ queryKey: ["admin-blog-posts"] });
      queryClient.invalidateQueries({ queryKey: ["blog-posts"] });
      queryClient.invalidateQueries({ queryKey: ["blog-post"] });
      toast.success("Author updated across all linked articles!");
      void revalidateStorefrontPaths([
        "/guides",
        ...(updated?.slug ? [`/guides/author/${updated.slug}`] : []),
      ]);
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.error || "Failed to update author");
    },
  });
}

export function useDeleteBlogAuthor() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await apiClient.delete(`/blog/admin/authors/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-blog-authors"] });
      queryClient.invalidateQueries({ queryKey: ["blog-authors"] });
      queryClient.invalidateQueries({ queryKey: ["admin-blog-posts"] });
      toast.success("Author removed!");
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.error || "Failed to delete author");
    },
  });
}
