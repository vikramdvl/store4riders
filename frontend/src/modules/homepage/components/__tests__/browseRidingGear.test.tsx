import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useBrowseRidingGear } from "@/core/hooks/useProducts";
import { apiClient } from "@/core/api/client";
import {
  extractPinnedBrowseExclusions,
  mergeBrowseRidingGearSlots,
} from "../../utils/browseGearSlots";

describe("Browse Riding Gear — Hook & Slot Merge", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("keeps manually pinned admin slots fixed and fills empty slots with random hot-category products without duplicates", () => {
    const configuredItems = [
      {
        id: "pinned-1",
        name: "Pinned Riding Boot",
        priceFormatted: "₹ 8,999",
        imageUrl: "/pinned-boot.jpg",
        category: "RIDING BOOTS",
        productUrl: "/pinned-riding-boot",
      },
      { id: "slot-2", name: "", priceFormatted: "", imageUrl: "", productUrl: "" },
      { id: "slot-3", name: "", priceFormatted: "", imageUrl: "", productUrl: "" },
    ];

    const exclusions = extractPinnedBrowseExclusions(configuredItems);
    expect(exclusions.ids).toEqual(["pinned-1"]);
    expect(exclusions.slugs).toEqual(["pinned-riding-boot"]);

    const autoProducts = [
      // Duplicate of pinned item must be filtered out cleanly
      {
        _id: "pinned-1",
        name: "Pinned Riding Boot",
        slug: "pinned-riding-boot",
        basePrice: 8999,
        displayCategory: "RIDING BOOTS",
        images: [{ url: "/pinned-boot.jpg" }],
      },
      {
        _id: "auto-pant-1",
        name: "Rynox Airtex Riding Pant",
        slug: "rynox-airtex-riding-pant",
        basePrice: 6250,
        displayCategory: "RIDING PANTS",
        images: [{ url: "/pant.jpg" }],
      },
      {
        _id: "auto-bag-1",
        name: "Viaterra Claw Tail Bag",
        slug: "viaterra-claw-tail-bag",
        basePrice: 3699,
        displayCategory: "TAIL BAGS",
        images: [{ url: "/tailbag.jpg" }],
      },
    ];

    const merged = mergeBrowseRidingGearSlots({
      configuredItems,
      autoProducts,
      resolveConfiguredRating: () => 4.8,
    });

    expect(merged).toHaveLength(3);
    expect(merged[0]).toMatchObject({
      id: "pinned-1",
      name: "Pinned Riding Boot",
      productUrl: "/pinned-riding-boot",
      rating: 4.8,
    });
    expect(merged[1]).toMatchObject({
      id: "auto-pant-1",
      name: "Rynox Airtex Riding Pant",
      category: "RIDING PANTS",
      productUrl: "/rynox-airtex-riding-pant",
    });
    expect(merged[2]).toMatchObject({
      id: "auto-bag-1",
      name: "Viaterra Claw Tail Bag",
      category: "TAIL BAGS",
      productUrl: "/viaterra-claw-tail-bag",
    });
  });

  it("refetches fresh random items from /products/browse-riding-gear on mount even when hydrated with initialData", async () => {
    const initialBoot = {
      _id: "ssr-boot-1",
      name: "SSR Boot",
      slug: "ssr-boot",
      basePrice: 5000,
      images: [{ url: "/ssr.jpg" }],
    } as any;

    const freshRandomPant = {
      _id: "fresh-pant-2",
      name: "Fresh Random Pant",
      slug: "fresh-random-pant",
      basePrice: 6499,
      displayCategory: "RIDING PANTS",
      images: [{ url: "/fresh.jpg" }],
    } as any;

    const getSpy = vi.spyOn(apiClient, "get").mockResolvedValue({
      data: { success: true, data: [freshRandomPant] },
    } as any);

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const wrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(QueryClientProvider, { client: queryClient }, children);

    const { result } = renderHook(
      () =>
        useBrowseRidingGear({
          limit: 8,
          excludeSlugs: ["pinned-slug"],
          initialData: [initialBoot],
        }),
      { wrapper }
    );

    // Hydrates synchronously with SSR initialData before refetch finishes
    expect(result.current.data?.[0]._id).toBe("ssr-boot-1");

    await waitFor(() => {
      expect(result.current.data?.[0]._id).toBe("fresh-pant-2");
    });

    expect(getSpy).toHaveBeenCalledWith(
      "/products/browse-riding-gear?limit=8&excludeSlugs=pinned-slug"
    );
  });
});
