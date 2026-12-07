import { renderHook, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useProductBySlug, IBackendProduct } from "../useProducts";
import { apiClient } from "../../api/client";

vi.mock("../../api/client", () => ({
  apiClient: {
    get: vi.fn(),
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
});
