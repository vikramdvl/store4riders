import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";

vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: any) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

const useProductFormContextMock = vi.fn();
vi.mock("../components/product-form/ProductFormContext", () => ({
  useProductFormContext: () => useProductFormContextMock(),
}));

import { computeStorefrontCategoryVisibility } from "../components/product-form/storefrontVisibility.utils";
import { StorefrontCategoryVisibilityPanel } from "../components/product-form/tabs/StorefrontCategoryVisibilityPanel";

const TEST_CATEGORY_TREE = [
  {
    _id: "id-luggage",
    name: "Luggage",
    slug: "motorcycle-bags-bike-luggage",
    includeInMenu: true,
    children: [
      {
        _id: "id-saddle",
        name: "Saddle Bags for bikes",
        slug: "saddle-bags-bikes",
        includeInMenu: true,
        children: [],
      },
    ],
  },
  {
    _id: "id-rg",
    name: "Riding Gear",
    slug: "riding-gear",
    includeInMenu: true,
    children: [
      {
        _id: "id-touring",
        name: "Touring Gear",
        slug: "touring-gear",
        includeInMenu: true,
        children: [],
      },
    ],
  },
];

describe("Storefront Category Visibility Preview & Instant Hide Override", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows assigned categories, parent expansion, guard-blocked riding-gear, and admin hidden overrides accurately", () => {
    const entries = computeStorefrontCategoryVisibility({
      productName: "Cramster Colt Lite Saddlebags 54L",
      categoryId: "saddle-bags-bikes",
      categorySlugs: ["saddle-bags-bikes", "touring-gear"],
      hiddenCategorySlugs: ["touring-gear"],
      dbCategories: TEST_CATEGORY_TREE,
    });

    const bySlug = new Map(entries.map((e) => [e.slug, e]));
    expect(bySlug.get("saddle-bags-bikes")?.status).toBe("visible");
    expect(bySlug.get("saddle-bags-bikes")?.source).toBe("primary");
    expect(bySlug.get("motorcycle-bags-bike-luggage")?.status).toBe("visible");
    expect(bySlug.get("motorcycle-bags-bike-luggage")?.source).toBe("parent");
    expect(bySlug.get("touring-gear")?.status).toBe("hidden_by_admin");
    expect(bySlug.get("riding-gear")?.status).toBe("auto_blocked");
  });

  it("displays clear Live vs Hidden states and instant-saves Hide from page and Unhide actions without separate Save", () => {
    let hiddenState: string[] = [];
    const setHiddenCategorySlugs = vi.fn();
    const updateHiddenCategorySlugs = vi.fn(async (nextSlugs: string[]) => {
      hiddenState = nextSlugs;
    });

    useProductFormContextMock.mockReturnValue({
      mode: "edit",
      name: "Cramster Colt Lite Saddlebags 54L",
      categoryId: "saddle-bags-bikes",
      categorySlugs: ["saddle-bags-bikes", "touring-gear"],
      hiddenCategorySlugs: hiddenState,
      setHiddenCategorySlugs,
      updateHiddenCategorySlugs,
      isSavingCategoryVisibility: false,
      categoryTree: TEST_CATEGORY_TREE,
      status: "published",
      visibility: "Catalog, Search",
    });

    const { rerender } = render(<StorefrontCategoryVisibilityPanel />);

    // Collapsed by default until admin opens the visibility drawer
    expect(screen.queryByRole("button", { name: /Hide from page/i })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Storefront Category Visibility/i }));

    expect(screen.getAllByText(/Live on Page/i).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/Auto-Guard Blocked/i)).toBeDefined();
    expect(screen.getByText("/motorcycle-bags-bike-luggage/saddle-bags-bikes")).toBeDefined();

    // Hide Touring Gear (index 1: Primary Saddle Bags [0], Tagged Touring Gear [1], Parent Luggage [2])
    const hideButtons = screen.getAllByRole("button", { name: /Hide from page/i });
    expect(hideButtons.length).toBe(3);
    fireEvent.click(hideButtons[1]);

    expect(updateHiddenCategorySlugs).toHaveBeenCalledWith(
      ["touring-gear"],
      expect.stringContaining("Touring Gear")
    );

    // Re-render with updated state showing solid HIDDEN ON STOREFRONT pill + Unhide button
    useProductFormContextMock.mockReturnValue({
      mode: "edit",
      name: "Cramster Colt Lite Saddlebags 54L",
      categoryId: "saddle-bags-bikes",
      categorySlugs: ["saddle-bags-bikes", "touring-gear"],
      hiddenCategorySlugs: hiddenState,
      setHiddenCategorySlugs,
      updateHiddenCategorySlugs,
      isSavingCategoryVisibility: false,
      categoryTree: TEST_CATEGORY_TREE,
      status: "published",
      visibility: "Catalog, Search",
    });
    rerender(<StorefrontCategoryVisibilityPanel />);

    expect(screen.getByText(/Hidden on Storefront/i)).toBeDefined();
    expect(screen.getByText(/Hidden by Admin Override \(1\)/i)).toBeDefined();

    const restoreBtn = screen.getByRole("button", { name: /^Unhide$/i });
    fireEvent.click(restoreBtn);
    expect(updateHiddenCategorySlugs).toHaveBeenLastCalledWith(
      [],
      expect.stringContaining("Touring Gear")
    );
  });
});
