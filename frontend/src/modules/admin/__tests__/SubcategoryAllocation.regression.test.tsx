import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";

const { useProductFormContextMock, mockCategoryTree, mockApiGet } = vi.hoisted(() => ({
  useProductFormContextMock: vi.fn(),
  mockCategoryTree: [] as any[],
  mockApiGet: vi.fn().mockResolvedValue({ data: { data: { items: [] } } }),
}));

vi.mock("next/image", () => ({
  default: ({ src, alt, fill: _fill, ...props }: any) => (
    <img src={src} alt={alt} {...props} />
  ),
}));

vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: any) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

vi.mock("@/core/api/client", () => ({
  apiClient: {
    get: (...args: any[]) => mockApiGet(...args),
  },
}));

vi.mock("@/core/hooks/useCategories", () => ({
  useCategoryTree: () => ({ data: mockCategoryTree }),
  useCreateCategory: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

vi.mock("@/core/hooks/useSearch", () => ({
  useSearchRedirects: () => ({
    data: { items: [], totalCount: 0, page: 1, limit: 20, totalPages: 1 },
    isLoading: false,
    refetch: vi.fn(),
  }),
  useCreateSearchRedirect: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateSearchRedirect: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeleteSearchRedirect: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

vi.mock("../components/product-form/ProductFormContext", () => ({
  useProductFormContext: () => useProductFormContextMock(),
}));

import {
  ProductBasicTab,
  findDirectParentSlugForSubcategory,
} from "../components/product-form/tabs/ProductBasicTab";
import { ProductCategoryPicker } from "../components/ProductCategoryPicker";
import { AdminSearchRedirectsManager } from "../components/AdminSearchRedirectsManager";

const HELMET_TREE = [
  {
    _id: "cat-helmets",
    name: "Motorcycle Helmets",
    slug: "motorcycle-helmets",
    includeInMenu: true,
    children: [
      {
        _id: "cat-ff",
        name: "Full Face Helmets",
        slug: "full-face-helmets",
        parentId: "cat-helmets",
        includeInMenu: true,
        children: [
          {
            _id: "cat-ls2-800",
            name: "LS2 FF800 Storm II Helmets (Touring Range)",
            slug: "ls2-ff800-storm-ii-helmets-touring-range",
            parentId: "cat-ff",
            includeInMenu: false,
            children: [],
          },
        ],
      },
    ],
  },
  {
    _id: "cat-ls2-320-orphan",
    name: "LS2 FF320 Stream II (Daily Rider Range)",
    slug: "ls2-ff320-stream-ii-daily-rider-range",
    includeInMenu: false,
    children: [],
  },
  {
    _id: "cat-luggage",
    name: "Luggage",
    slug: "motorcycle-bags-bike-luggage",
    includeInMenu: true,
    children: [
      {
        _id: "cat-saddle",
        name: "Saddle Bags for bikes",
        slug: "saddle-bags-bikes",
        parentId: "cat-luggage",
        includeInMenu: true,
        children: [],
      },
    ],
  },
  {
    _id: "cat-gadgets",
    name: "Gadgets",
    slug: "gadgets",
    includeInMenu: true,
    children: [
      {
        _id: "cat-smart-display",
        name: "Motorcycle Smart Display",
        slug: "motorcycle-smart-display",
        parentId: "cat-gadgets",
        includeInMenu: true,
        children: [],
      },
    ],
  },
  {
    _id: "cat-deleted-parent",
    name: "Deleted Parent",
    slug: "deleted-parent",
    isDeleted: true,
    children: [
      {
        _id: "cat-under-deleted",
        name: "Orphan Under Deleted",
        slug: "orphan-under-deleted",
        parentId: "cat-deleted-parent",
        children: [],
      },
    ],
  },
];

describe("Subcategory Allocation, Parent Preservation & Deep Picker Regression Suite", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCategoryTree.splice(0, mockCategoryTree.length, ...HELMET_TREE);
  });

  it("findDirectParentSlugForSubcategory resolves parent for L2 subcategories and returns null safely when unparented or auto-expanded", () => {
    expect(
      findDirectParentSlugForSubcategory(
        HELMET_TREE,
        "ls2-ff800-storm-ii-helmets-touring-range"
      )
    ).toBe("full-face-helmets");

    // Unparented standalone category -> null (no error, no extra parent)
    expect(
      findDirectParentSlugForSubcategory(
        HELMET_TREE,
        "ls2-ff320-stream-ii-daily-rider-range"
      )
    ).toBeNull();

    // L1 category covered by PARENT_EXPANSION_RULES -> null
    expect(
      findDirectParentSlugForSubcategory(HELMET_TREE, "saddle-bags-bikes")
    ).toBeNull();

    // Gadgets isolation pair -> null
    expect(
      findDirectParentSlugForSubcategory(HELMET_TREE, "motorcycle-smart-display")
    ).toBeNull();

    // Deleted parent subtree -> null
    expect(
      findDirectParentSlugForSubcategory(HELMET_TREE, "orphan-under-deleted")
    ).toBeNull();
  });

  it("preserves Full Face Helmets in Additional Categories when switching Primary to LS2 FF800 Storm II, and adds nothing extra for unparented categories", () => {
    let currentCategoryId = "full-face-helmets";
    let currentCategorySlugs = ["full-face-helmets"];
    const setCategoryId = vi.fn((val: string) => {
      currentCategoryId = val;
    });
    const setCategorySlugs = vi.fn((updater: any) => {
      currentCategorySlugs =
        typeof updater === "function" ? updater(currentCategorySlugs) : updater;
    });

    const buildCtx = () => ({
      existingProduct: null,
      name: "LS2 FF800 Storm II Nerve Helmet",
      setName: vi.fn(),
      sku: "LS2-FF800-01",
      setSku: vi.fn(),
      slug: "ls2-ff800-storm-ii-nerve",
      setSlug: vi.fn(),
      brand: "LS2 Helmets",
      setBrand: vi.fn(),
      brands: [],
      setIsAddBrandOpen: vi.fn(),
      setNewBrandName: vi.fn(),
      setNewBrandSlug: vi.fn(),
      setNewBrandLogo: vi.fn(),
      setNewBrandShowInMenu: vi.fn(),
      setNewBrandMenuGroup: vi.fn(),
      categoryId: currentCategoryId,
      setCategoryId,
      categorySlugs: currentCategorySlugs,
      setCategorySlugs,
      applyCategoryBlueprint: vi.fn(),
      activeBlueprint: null,
      categoryTree: HELMET_TREE,
      attributeSetCode: "Helmets",
      setAttributeSetCode: vi.fn(),
      productType: "configurable",
      setProductType: vi.fn(),
      status: "published",
      setStatus: vi.fn(),
      visibility: "Catalog, Search",
      setVisibility: vi.fn(),
      weight: 1.5,
      setWeight: vi.fn(),
      weightUnit: "kg",
      setWeightUnit: vi.fn(),
      length: "",
      setLength: vi.fn(),
      breadth: "",
      setBreadth: vi.fn(),
      height: "",
      setHeight: vi.fn(),
      dimensionUnit: "cm",
      setDimensionUnit: vi.fn(),
      countryOfManufacture: "India",
      setCountryOfManufacture: vi.fn(),
      isFeatured: false,
      setIsFeatured: vi.fn(),
      isBestSeller: false,
      setIsBestSeller: vi.fn(),
      showFeaturedBadge: false,
      setShowFeaturedBadge: vi.fn(),
      isFreeShipping: true,
      setIsFreeShipping: vi.fn(),
      shippingFee: "",
      hasAttemptedSubmit: false,
      hiddenCategorySlugs: [],
      setHiddenCategorySlugs: vi.fn(),
      updateHiddenCategorySlugs: vi.fn(),
      isSavingCategoryVisibility: false,
    });

    useProductFormContextMock.mockImplementation(buildCtx);
    const { rerender } = render(<ProductBasicTab />);

    // Open Primary Category ModernCategorySelect
    fireEvent.click(screen.getByRole("button", { name: /Full Face Helmets/i }));
    fireEvent.click(
      screen.getByRole("button", {
        name: /LS2 FF800 Storm II Helmets \(Touring Range\)/i,
      })
    );

    expect(setCategoryId).toHaveBeenCalledWith("ls2-ff800-storm-ii-helmets-touring-range");
    expect(currentCategorySlugs).toEqual([
      "ls2-ff800-storm-ii-helmets-touring-range",
      "full-face-helmets",
    ]);

    // Fresh unparented selection: start with no parent/additional categories
    currentCategoryId = "";
    currentCategorySlugs = [];
    rerender(<ProductBasicTab />);
    fireEvent.click(screen.getByRole("button", { name: /Select Category/i }));
    fireEvent.click(
      screen.getByRole("button", {
        name: /LS2 FF320 Stream II \(Daily Rider Range\)/i,
      })
    );
    expect(currentCategorySlugs).toEqual([
      "ls2-ff320-stream-ii-daily-rider-range",
    ]);
  });

  it("allows selecting L2 nested subcategories directly inside ProductCategoryPicker Category Hierarchy tab", () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();

    render(
      <ProductCategoryPicker
        isOpen={true}
        onClose={onClose}
        onSelect={onSelect}
        mode="category-only"
      />
    );

    expect(screen.getByText(/LS2 FF800 Storm II Helmets \(Touring Range\)/i)).toBeDefined();
    const ls2Text = screen.getByText(/LS2 FF800 Storm II Helmets \(Touring Range\)/i);
    const ls2Row = ls2Text.closest("div.flex.items-center.justify-between") as HTMLElement;
    const selectBtn = ls2Row.querySelector("button")!;
    fireEvent.click(selectBtn);

    expect(onSelect).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "category",
        title: "LS2 FF800 Storm II Helmets (Touring Range)",
        linkUrl: "/motorcycle-helmets/full-face-helmets/ls2-ff800-storm-ii-helmets-touring-range",
      })
    );
  });

  it("exposes hidden & legacy L2 subcategories inside AdminSearchRedirectsManager destination list", () => {
    render(<AdminSearchRedirectsManager />);
    fireEvent.click(screen.getByRole("button", { name: /Add Search Term Redirect/i }));
    fireEvent.click(
      screen.getByRole("button", { name: /Search or select a store menu or category/i })
    );

    expect(
      screen.getByText(/LS2 FF800 Storm II Helmets \(Touring Range\)/i)
    ).toBeDefined();
  });

  it("preserves touring-pants when switching Primary category away from riding-pants", () => {
    const pantsTree = [
      {
        _id: "cat-rg",
        name: "Riding Gear",
        slug: "riding-gear",
        includeInMenu: true,
        children: [
          {
            _id: "cat-rp",
            name: "Riding Pants",
            slug: "riding-pants",
            parentId: "cat-rg",
            includeInMenu: true,
            children: [
              {
                _id: "cat-tp",
                name: "Touring Pants",
                slug: "touring-pants",
                parentId: "cat-rp",
                includeInMenu: true,
                children: [],
              },
            ],
          },
        ],
      },
      {
        _id: "cat-touring",
        name: "Touring Gear",
        slug: "touring-gear",
        includeInMenu: true,
        children: [],
      },
    ];
    mockCategoryTree.splice(0, mockCategoryTree.length, ...pantsTree);

    let currentCategoryId = "riding-pants";
    let currentCategorySlugs = ["riding-gear", "riding-pants", "touring-pants"];
    const setCategoryId = vi.fn((val: string) => {
      currentCategoryId = val;
    });
    const setCategorySlugs = vi.fn((updater: any) => {
      currentCategorySlugs =
        typeof updater === "function" ? updater(currentCategorySlugs) : updater;
    });

    useProductFormContextMock.mockImplementation(() => ({
      existingProduct: null,
      name: "Solace Ion Air Mesh Riding Pants Black",
      setName: vi.fn(),
      sku: "SOL-IONAIR-BLK",
      setSku: vi.fn(),
      slug: "solace-ion-air-mesh-riding-pants-black",
      setSlug: vi.fn(),
      brand: "Solace",
      setBrand: vi.fn(),
      brands: [],
      setIsAddBrandOpen: vi.fn(),
      setNewBrandName: vi.fn(),
      setNewBrandSlug: vi.fn(),
      setNewBrandLogo: vi.fn(),
      setNewBrandShowInMenu: vi.fn(),
      setNewBrandMenuGroup: vi.fn(),
      categoryId: currentCategoryId,
      setCategoryId,
      categorySlugs: currentCategorySlugs,
      setCategorySlugs,
      applyCategoryBlueprint: vi.fn(),
      activeBlueprint: null,
      categoryTree: pantsTree,
      attributeSetCode: "Riding Pants",
      setAttributeSetCode: vi.fn(),
      productType: "configurable",
      setProductType: vi.fn(),
      status: "draft",
      setStatus: vi.fn(),
      visibility: "Catalog, Search",
      setVisibility: vi.fn(),
      weight: 1.2,
      setWeight: vi.fn(),
      weightUnit: "kg",
      setWeightUnit: vi.fn(),
      length: "",
      setLength: vi.fn(),
      breadth: "",
      setBreadth: vi.fn(),
      height: "",
      setHeight: vi.fn(),
      dimensionUnit: "cm",
      setDimensionUnit: vi.fn(),
      countryOfManufacture: "India",
      setCountryOfManufacture: vi.fn(),
      isFeatured: false,
      setIsFeatured: vi.fn(),
      isBestSeller: false,
      setIsBestSeller: vi.fn(),
      showFeaturedBadge: false,
      setShowFeaturedBadge: vi.fn(),
      isFreeShipping: true,
      setIsFreeShipping: vi.fn(),
      shippingFee: "",
      hasAttemptedSubmit: false,
      hiddenCategorySlugs: [],
      setHiddenCategorySlugs: vi.fn(),
      updateHiddenCategorySlugs: vi.fn(),
      isSavingCategoryVisibility: false,
    }));

    render(<ProductBasicTab />);
    fireEvent.click(screen.getByRole("button", { name: /Riding Pants/i }));
    fireEvent.click(screen.getByRole("button", { name: /^Touring Gear$/i }));

    expect(setCategoryId).toHaveBeenCalledWith("touring-gear");
    expect(currentCategorySlugs).toContain("touring-gear");
    expect(currentCategorySlugs).toContain("touring-pants");
    expect(currentCategorySlugs).not.toContain("riding-pants");
  });
});
