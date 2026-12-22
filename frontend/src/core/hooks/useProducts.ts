import { useCallback } from "react";
import { useQuery, keepPreviousData, useMutation, useQueryClient } from "@tanstack/react-query";
import { ISpecFieldDefinition, IProductSpecification } from "@store4riders/shared-types";
import { apiClient } from "../api/client";
import { revalidateStorefrontPaths, collectProductStorefrontPaths } from "../utils/revalidateStorefront";
import { getProductThumbnailUrl, preloadImageUrls } from "../utils/mediaUrlHelper";

/**
 * Frontend interface matching the ACTUAL MongoDB product schema.
 * Field names must match backend model (product.model.ts) exactly.
 * See: .agents/rules/CODING_STANDARDS.md Section 7
 */
export interface IBackendProduct {
  _id: string;
  name: string;
  slug: string;
  sku: string;
  description: string;
  shortDescription?: string;
  categoryId?: string;
  category?: string;
  categorySlug?: string;
  subCategory?: string;
  subCategorySlug?: string;
  categoryHierarchy?: Array<{ name: string; slug: string }>;
  basePrice: number;
  specialPrice?: number;       // NOT "salePrice"
  specialPriceFromDate?: Date | string;
  specialPriceToDate?: Date | string;
  weight?: number;
  weightUnit?: string;
  stockStatus?: number;        // 0 or 1, NOT "stockQuantity"
  productType?: string;        // "simple" | "configurable"
  magentoCategories?: string;  // e.g. "Root/Riding Gear/Boots"
  displayCategory?: string;
  configurableVariations?: string; // e.g. "sku=CL-FR-BL-7,color=Black|sku=CL-FR-BR-7,color=Brown"
  configurableVariationLabels?: string; // e.g. "eu_size_for_boots=EU Size for boots,color=Color"
  brand?: string;
  brandSlug?: string;
  brandLogo?: string;
  sizeChart?: string;
  size_chart?: string;
  attributeSetCode?: string;
  categorySlugs?: string[];
  hiddenCategorySlugs?: string[];
  mapPrice?: number;
  msrpPrice?: number;
  qty?: number;
  outOfStockQty?: number;
  minCartQty?: number;
  maxCartQty?: number;
  notifyOnStockBelow?: number;
  countryOfManufacture?: string;
  taxClassName?: string;
  hsnCode?: string;
  visibility?: string;
  status?: "draft" | "published" | "archived";
  isFeatured?: boolean;
  isBestSeller?: boolean;
  isFreeShipping?: boolean;
  gender?: string;
  brandId?: string;
  tags?: string[];
  crosssellSkus?: string[];
  faqs?: Array<{ question: string; answer: string }>;
  images: Array<{
    id?: string;
    url: string;
    altText?: string;
  }>;
  colorImages?: Record<string, string>;
  colorSwatches?: Record<string, string>;
  variants?: Array<{
    id?: string;
    sku: string;
    price: number;
    specialPrice?: number;
    specialPriceFromDate?: Date | string | null;
    specialPriceToDate?: Date | string | null;
    stock: number;
    status?: "enabled" | "disabled";
    attributes?: Record<string, string>;
    imageUrl?: string;
  }>;
  relatedSkus?: string[];
  upsellSkus?: string[];
  metaTitle?: string;
  metaKeywords?: string;
  metaDescription?: string;
  googleProductCategory?: string | null;
  createdAt?: string;
  updatedAt?: string;
  allowBackorders?: boolean;
  videoUrl?: string;
  attributes?: Record<string, string>;
  categorySpecTemplate?: ISpecFieldDefinition[];
  specifications?: IProductSpecification[];
  avgRating?: number;
  reviewCount?: number;
}

export interface UseProductsParams {
  category?: string;
  brand?: string;
  brandSlug?: string;
  brandLogo?: string;
  search?: string;
  page?: number;
  limit?: number;
  minPrice?: number;
  maxPrice?: number;
  priceFrom?: number;
  priceTo?: number;
  sort?: string;
  scope?: string;
  status?: string;
  stock?: string;
  attributeSet?: string;
  attributeSetCode?: string;
  productType?: string;
  sku?: string;
  name?: string;
  id?: string;
  parentOnly?: string;
  // Dynamic attribute filters
  [key: string]: string | number | undefined;
}

const DYNAMIC_PRODUCT_PARAMS = [
  "helmet_type",
  "material",
  "riding_style",
  "certification",
  "gender",
  "suitable_for_tank",
  "convertible_in_backpack",
  "luggage_suitable_for_upswept_e",
  "magnetic_non_magnetic",
  "size",
  "colour",
  "motorcycle_model",
  "inStock",
  "onSale",
] as const;

export interface PaginatedProductsResult {
  items: IBackendProduct[];
  totalCount: number;
  page?: number;
  limit?: number;
  totalPages?: number;
}

export function getProductsQueryKey(params?: UseProductsParams) {
  return ["products", params] as const;
}

export async function fetchProductsPage(params?: UseProductsParams): Promise<PaginatedProductsResult> {
  const queryParams = new URLSearchParams();
  if (params?.category) queryParams.append("category", params.category);
  if (params?.brand) queryParams.append("brand", params.brand);
  if (params?.search) queryParams.append("search", params.search);
  if (params?.page) queryParams.append("page", params.page.toString());
  if (params?.limit) queryParams.append("limit", params.limit.toString());
  if (params?.minPrice !== undefined) queryParams.append("minPrice", params.minPrice.toString());
  if (params?.maxPrice !== undefined) queryParams.append("maxPrice", params.maxPrice.toString());
  if (params?.priceFrom !== undefined) queryParams.append("priceFrom", params.priceFrom.toString());
  if (params?.priceTo !== undefined) queryParams.append("priceTo", params.priceTo.toString());
  if (params?.sort) queryParams.append("sort", params.sort);
  if (params?.scope) queryParams.append("scope", params.scope);
  if (params?.status) queryParams.append("status", params.status);
  if (params?.stock) queryParams.append("stock", params.stock);
  if (params?.attributeSet) queryParams.append("attributeSet", params.attributeSet);
  if (params?.attributeSetCode) queryParams.append("attributeSetCode", params.attributeSetCode);
  if (params?.productType) queryParams.append("productType", params.productType);
  if (params?.sku) queryParams.append("sku", params.sku);
  if (params?.name) queryParams.append("name", params.name);
  if (params?.id) queryParams.append("id", params.id);
  if (params?.parentOnly) queryParams.append("parentOnly", String(params.parentOnly));

  for (const key of DYNAMIC_PRODUCT_PARAMS) {
    if (params?.[key]) queryParams.append(key, String(params[key]));
  }

  const queryString = queryParams.toString() ? `?${queryParams.toString()}` : "";

  interface PaginatedResponse {
    items: IBackendProduct[];
    totalCount: number;
    page: number;
    limit: number;
    totalPages: number;
  }

  const response = await apiClient.get<{ data: PaginatedResponse }>(`/products${queryString}`);
  return {
    items: response.data.data.items,
    totalCount: response.data.data.totalCount || 0,
    page: response.data.data.page,
    limit: response.data.data.limit,
    totalPages: response.data.data.totalPages,
  };
}

export interface UseBrowseRidingGearOptions {
  limit?: number;
  excludeIds?: string[];
  excludeSlugs?: string[];
  initialData?: IBackendProduct[];
  enabled?: boolean;
}

export function useBrowseRidingGear(options?: UseBrowseRidingGearOptions) {
  const limit = options?.limit ?? 8;
  const excludeIds = options?.excludeIds ?? [];
  const excludeSlugs = options?.excludeSlugs ?? [];
  const excludeIdsKey = excludeIds.slice().sort().join(",");
  const excludeSlugsKey = excludeSlugs.slice().sort().join(",");

  return useQuery<IBackendProduct[]>({
    queryKey: ["products", "browse-riding-gear", limit, excludeIdsKey, excludeSlugsKey],
    queryFn: async () => {
      const q = new URLSearchParams({ limit: String(limit) });
      if (excludeIds.length > 0) q.set("excludeIds", excludeIds.join(","));
      if (excludeSlugs.length > 0) q.set("excludeSlugs", excludeSlugs.join(","));
      const response = await apiClient.get<{ data: IBackendProduct[] }>(
        `/products/browse-riding-gear?${q.toString()}`
      );
      return Array.isArray(response.data.data) ? response.data.data : [];
    },
    initialData: options?.initialData,
    initialDataUpdatedAt: 0,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
    retry: false,
    enabled: options?.enabled ?? true,
  });
}

export function useProducts(
  params?: UseProductsParams,
  options?: {
    enabled?: boolean;
    initialData?: PaginatedProductsResult;
    staleTime?: number;
  }
) {
  return useQuery({
    queryKey: getProductsQueryKey(params),
    queryFn: () => fetchProductsPage(params),
    enabled: options?.enabled !== undefined ? options.enabled : true,
    initialData: options?.initialData || undefined,
    initialDataUpdatedAt: options?.initialData ? 0 : undefined,
    staleTime: options?.staleTime ?? 1000 * 60 * 3, // 3 minutes instant cache for storefront
    gcTime: 1000 * 60 * 10,    // 10 minutes memory
    placeholderData: keepPreviousData,
  });
}

export function usePrefetchProducts() {
  const queryClient = useQueryClient();
  return useCallback(
    async (params: UseProductsParams) => {
      await queryClient.prefetchQuery({
        queryKey: getProductsQueryKey(params),
        queryFn: () => fetchProductsPage(params),
        staleTime: 1000 * 60 * 3,
      });
      const cachedPage = queryClient.getQueryData<PaginatedProductsResult>(getProductsQueryKey(params));
      if (cachedPage?.items?.length) {
        preloadImageUrls(
          cachedPage.items.slice(0, 4).map((item) => getProductThumbnailUrl(item)),
          { convertToCdnWebp: true }
        );
      }
    },
    [queryClient]
  );
}

export function useAdminProducts(params?: UseProductsParams) {
  return useProducts(
    {
      ...params,
      scope: "admin",
    },
    { staleTime: 0 }
  );
}

export function useProductBySlug(
  slug: string,
  initialData?: IBackendProduct,
  options?: { placeholderOnly?: boolean; scope?: "admin" }
) {
  const usePlaceholderOnly = Boolean(options?.placeholderOnly && initialData);
  const scope = options?.scope;
  return useQuery({
    queryKey: scope ? ["product", slug, scope] : ["product", slug],
    initialData: usePlaceholderOnly ? undefined : initialData,
    placeholderData: usePlaceholderOnly ? initialData : undefined,
    queryFn: async () => {
      const response = await apiClient.get<{ data: IBackendProduct }>(
        scope ? `/products/${slug}?scope=${scope}` : `/products/${slug}`
      );
      return response.data.data;
    },
    enabled: !!slug,
    staleTime: scope === "admin" ? 0 : 1000 * 60 * 3, // Admin always fetches live stock/status
    refetchOnMount: scope === "admin" ? "always" : true,
    gcTime: 1000 * 60 * 10,    // 10 minutes memory
  });
}

/**
 * Fetch smart kit recommendations for a product.
 * Returns complementary gear across different riding categories.
 */
export function useProductKit(slug: string, enabled: boolean = true, initialData?: IBackendProduct[]) {
  return useQuery({
    queryKey: ["product-kit", slug],
    initialData,
    queryFn: async () => {
      if (!slug) return [];
      const response = await apiClient.get<{ data: IBackendProduct[] }>(`/products/${slug}/kit`);
      return response.data.data;
    },
    enabled: Boolean(slug && enabled),
    staleTime: 1000 * 60 * 5,
  });
}

/**
 * Fetch multiple products by their SKUs (for related/upsell sections).
 */
/**
 * Fetch upsell recommendations for a product ("You May Also Like").
 */
export function useProductUpsell(slug: string, enabled: boolean = true, initialData?: IBackendProduct[]) {
  return useQuery({
    queryKey: ["product-upsell", slug],
    initialData,
    queryFn: async () => {
      if (!slug) return [];
      const response = await apiClient.get<{ data: IBackendProduct[] }>(`/products/${slug}/upsell`);
      return response.data.data;
    },
    enabled: Boolean(slug && enabled),
    staleTime: 1000 * 60 * 5,
  });
}

/**
 * Fetch cross-sell recommendations for a product ("Frequently Bought Together").
 */
export function useProductCrossSell(slug: string, enabled: boolean = true, initialData?: IBackendProduct[]) {
  return useQuery({
    queryKey: ["product-cross-sell", slug],
    initialData,
    queryFn: async () => {
      if (!slug) return [];
      const response = await apiClient.get<{ data: IBackendProduct[] }>(`/products/${slug}/cross-sell`);
      return response.data.data;
    },
    enabled: Boolean(slug && enabled),
    staleTime: 1000 * 60 * 5,
  });
}

export function useProductsBySkus(skus: string[], options?: { inStockOnly?: boolean }) {
  const inStockOnly = options?.inStockOnly !== false;
  return useQuery({
    queryKey: ["products-by-skus", skus, inStockOnly],
    queryFn: async () => {
      if (!skus || skus.length === 0) return [];
      const query = inStockOnly
        ? `/products/by-skus?skus=${encodeURIComponent(skus.join(','))}`
        : `/products/by-skus?skus=${encodeURIComponent(skus.join(','))}&inStockOnly=false`;
      const response = await apiClient.get<{ data: IBackendProduct[] }>(query);
      return response.data.data;
    },
    enabled: skus.length > 0,
    ...(inStockOnly ? {} : { staleTime: 0, refetchOnMount: "always" as const }),
  });
}

/**
 * Fetch reviews for a specific product.
 */
export function useProductReviews(productId: string) {
  return useQuery({
    queryKey: ["product-reviews", productId],
    queryFn: async () => {
      const response = await apiClient.get<{ data: any[] }>(`/reviews/product/${productId}`);
      return response.data.data;
    },
    enabled: !!productId,
  });
}

/**
 * Submit a new review for a product.
 */
export function useAddReview(productId?: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (reviewData: {
      productId: string;
      rating: number;
      comment: string;
      userName?: string;
      userEmail?: string;
      city?: string;
      title?: string;
      website?: string;
    }) => {
      const response = await apiClient.post<{ data: any }>("/reviews", reviewData);
      return response.data.data;
    },
    onSuccess: (_data, variables) => {
      const targetId = variables.productId || productId;
      if (targetId) {
        queryClient.invalidateQueries({ queryKey: ["product-reviews", targetId] });
      }
      queryClient.invalidateQueries({ queryKey: ["product"] });
    },
  });
}

export function useBulkUpdateProducts() {
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const queryClient = useQueryClient();
  // eslint-disable-next-line react-hooks/rules-of-hooks
  return useMutation({
    mutationFn: async (file: File) => {
      const formData = new FormData();
      formData.append("file", file);
      const response = await apiClient.post("/admin/products/bulk-update", formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      return response.data.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["products"] });
      queryClient.invalidateQueries({ queryKey: ["product"] });
      queryClient.invalidateQueries({ queryKey: ["product_aggregations"] });
      queryClient.invalidateQueries({ queryKey: ["admin-products"] });
      queryClient.invalidateQueries({ queryKey: ["admin-order-edit-product"] });
      revalidateStorefrontPaths(["/", "/products", "/sale"]);
    },
  });
}

export function getProductAggregationsQueryKey(params?: any) {
  return ["product_aggregations", params] as const;
}

export async function fetchProductAggregations(params?: any) {
  const response = await apiClient.get("/products/aggregations", { params });
  return response.data.data;
}

export function useProductAggregations(params?: any, options?: { initialData?: any; enabled?: boolean }) {
  return useQuery({
    queryKey: getProductAggregationsQueryKey(params),
    queryFn: () => fetchProductAggregations(params),
    staleTime: 1000 * 60 * 5, // 5 minutes cache since it depends on params now
    placeholderData: keepPreviousData, // PREVENTS SIDEBAR FLICKERING/RELOADING
    enabled: options?.enabled ?? true,
    ...(options?.initialData !== undefined ? { initialData: options.initialData } : {}),
  });
}

export function usePrefetchProductAggregations() {
  const queryClient = useQueryClient();
  return useCallback(
    (params?: any) => {
      return queryClient.prefetchQuery({
        queryKey: getProductAggregationsQueryKey(params),
        queryFn: () => fetchProductAggregations(params),
        staleTime: 1000 * 60 * 5,
      });
    },
    [queryClient]
  );
}

export function useCreateProduct(options?: { onMediaWarning?: (message: string) => void }) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: any) => {
      const response = await apiClient.post("/products", data, { timeout: 60000 });
      const msg: string = response.data?.message || "";
      if (msg.includes("could not be copied to CloudFront")) {
        options?.onMediaWarning?.(msg);
      }
      return response.data.data;
    },
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ["products"] });
      queryClient.invalidateQueries({ queryKey: ["product"] });
      queryClient.invalidateQueries({ queryKey: ["products-by-skus"] });
      queryClient.invalidateQueries({ queryKey: ["admin-products"] });
      queryClient.invalidateQueries({ queryKey: ["admin-order-edit-product"] });
      queryClient.invalidateQueries({ queryKey: ["product_aggregations"] });
      revalidateStorefrontPaths(collectProductStorefrontPaths(created));
    },
  });
}

export function useUpdateProduct(options?: { onMediaWarning?: (message: string) => void }) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      data,
    }: {
      id: string;
      data: any;
      skipProductDetailInvalidate?: boolean;
    }) => {
      const response = await apiClient.put(`/products/${id}`, data, { timeout: 60000 });
      const msg: string = response.data?.message || "";
      if (msg.includes("could not be copied to CloudFront")) {
        options?.onMediaWarning?.(msg);
      }
      return response.data.data;
    },
    onSuccess: (updated, variables) => {
      queryClient.invalidateQueries({ queryKey: ["products"] });
      if (variables?.skipProductDetailInvalidate) {
        queryClient.setQueriesData<IBackendProduct | undefined>(
          { queryKey: ["product"] },
          (curr) =>
            curr && updated && String(curr._id) === String(updated._id)
              ? { ...curr, ...updated }
              : curr
        );
      } else {
        queryClient.invalidateQueries({ queryKey: ["product"] });
      }
      queryClient.invalidateQueries({ queryKey: ["products-by-skus"] });
      queryClient.invalidateQueries({ queryKey: ["admin-products"] });
      queryClient.invalidateQueries({ queryKey: ["admin-order-edit-product"] });
      queryClient.invalidateQueries({ queryKey: ["product_aggregations"] });
      revalidateStorefrontPaths([
        ...collectProductStorefrontPaths(updated),
        ...collectProductStorefrontPaths(variables?.data),
      ]);
    },
  });
}

export function useDeleteProduct() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const response = await apiClient.delete(`/products/${id}`);
      return response.data.data;
    },
    onSuccess: (deleted) => {
      queryClient.invalidateQueries({ queryKey: ["products"] });
      queryClient.invalidateQueries({ queryKey: ["product_aggregations"] });
      queryClient.invalidateQueries({ queryKey: ["admin-products"] });
      revalidateStorefrontPaths(collectProductStorefrontPaths(deleted));
    },
  });
}
