import { renderHook, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useProductBySlug, useCreateProduct, useUpdateProduct, IBackendProduct } from "../useProducts";
import { apiClient } from "../../api/client";

vi.mock("../../api/client", () => ({
  apiClient: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
  },
}));

describe("useProductBySlug — Cache Poisoning Guard", () => {
  let queryClient: QueryClient;

  const createWrapper = () => {
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
      },
    });
    return ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders placeholderOnly listing data immediately without storing partial data in the PDP query cache", async () => {
    const slimListingProduct = {
      _id: "p1",
      name: "Axor Apex Helmet",
      slug: "axor-apex-helmet",
      sku: "AX-1",
      basePrice: 4999,
      minCartQty: 1,
      maxCartQty: 3,
    } as unknown as IBackendProduct;

    const fullPdpProduct = {
      ...slimListingProduct,
      description: "<p>Full PDP description with ECE 22.06 details</p>",
      faqs: [{ question: "Pinlock ready?", answer: "Yes" }],
    } as IBackendProduct;

    vi.mocked(apiClient.get).mockResolvedValueOnce({
      data: { data: fullPdpProduct },
    } as any);

    const { result } = renderHook(
      () =>
        useProductBySlug("axor-apex-helmet", slimListingProduct, {
          placeholderOnly: true,
        }),
      { wrapper: createWrapper() }
    );

    // Immediately returns placeholder listing data while cache entry remains unseeded
    expect(result.current.data?.name).toBe("Axor Apex Helmet");
    expect(queryClient.getQueryData(["product", "axor-apex-helmet"])).toBeUndefined();

    await waitFor(() => {
      expect(result.current.data?.description).toBe(
        "<p>Full PDP description with ECE 22.06 details</p>"
      );
    });

    expect(apiClient.get).toHaveBeenCalledWith("/products/axor-apex-helmet");
    expect(
      (queryClient.getQueryData(["product", "axor-apex-helmet"]) as IBackendProduct)?.description
    ).toContain("ECE 22.06");
  });

  it("uses extended 60s timeout on product create and update mutations for external image mirroring", async () => {
    vi.mocked(apiClient.post).mockResolvedValueOnce({
      data: { data: { _id: "p2", slug: "new-item" }, message: "Product created successfully" },
    } as any);
    vi.mocked(apiClient.put).mockResolvedValueOnce({
      data: {
        data: { _id: "p2", slug: "new-item" },
        message:
          "Product updated successfully — 1 external image could not be copied to CloudFront (original link kept): External image exceeds maximum allowed size (15 MB).",
      },
    } as any);

    const onCreateWarning = vi.fn();
    const createHook = renderHook(() => useCreateProduct({ onMediaWarning: onCreateWarning }), {
      wrapper: createWrapper(),
    });
    await createHook.result.current.mutateAsync({ name: "New Item" });
    expect(apiClient.post).toHaveBeenCalledWith("/products", { name: "New Item" }, { timeout: 60000 });
    expect(onCreateWarning).not.toHaveBeenCalled();

    const onUpdateWarning = vi.fn();
    const updateHook = renderHook(() => useUpdateProduct({ onMediaWarning: onUpdateWarning }), {
      wrapper: createWrapper(),
    });
    await updateHook.result.current.mutateAsync({ id: "p2", data: { name: "Updated Item" } });
    expect(apiClient.put).toHaveBeenCalledWith("/products/p2", { name: "Updated Item" }, { timeout: 60000 });
    expect(onUpdateWarning).toHaveBeenCalledWith(expect.stringContaining("15 MB"));
  });
});
