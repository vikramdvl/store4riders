import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, screen, within } from "@testing-library/react";

const mockProducts = [
  {
    _id: "p1",
    name: "OOS Published Kit",
    slug: "oos-published-kit",
    sku: "KIT-OOS-1",
    basePrice: 2500,
    status: "published",
    stockStatus: 0,
    qty: 0,
    allowBackorders: false,
    productType: "simple",
    images: [],
    variants: [],
  },
  {
    _id: "p2",
    name: "Draft In-Stock Kit",
    slug: "draft-in-stock-kit",
    sku: "KIT-DFT-1",
    basePrice: 3100,
    status: "draft",
    stockStatus: 1,
    qty: 7,
    allowBackorders: false,
    productType: "simple",
    images: [],
    variants: [],
  },
  {
    _id: "p3",
    name: "Backorder Kit",
    slug: "backorder-kit",
    sku: "KIT-BKO-1",
    basePrice: 4200,
    status: "published",
    stockStatus: 0,
    qty: 0,
    allowBackorders: true,
    productType: "simple",
    images: [],
    variants: [],
  },
  {
    _id: "p4",
    name: "Stale Parent Flag Configurable Kit",
    slug: "stale-parent-flag-kit",
    sku: "KIT-CFG-1",
    basePrice: 5200,
    status: "published",
    stockStatus: 0,
    qty: 0,
    allowBackorders: false,
    productType: "configurable",
    images: [],
    variants: [
      { id: "v1", sku: "KIT-CFG-1-A", price: 5200, stock: 3 },
      { id: "v2", sku: "KIT-CFG-1-B", price: 5200, stock: 0 },
    ],
  },
];

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: any) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock("@/core/hooks/useCategories", () => ({
  useCategoryTree: () => ({ data: [] }),
}));

vi.mock("@/core/hooks/useBrands", () => ({
  useBrands: () => ({ data: [] }),
}));

vi.mock("@/core/hooks/useProducts", () => ({
  useAdminProducts: () => ({
    data: {
      items: mockProducts,
      totalCount: mockProducts.length,
      page: 1,
      limit: 20,
      totalPages: 1,
    },
    isLoading: false,
    isFetching: false,
  }),
  useDeleteProduct: () => ({ mutate: vi.fn() }),
}));

vi.mock("@/core/api/client", () => ({
  apiClient: {
    get: vi.fn().mockResolvedValue({ data: { data: { exists: false } } }),
    post: vi.fn(),
    delete: vi.fn(),
  },
}));

vi.mock("../components/AdminProductThumbnail", () => ({
  AdminProductThumbnail: () => null,
}));

import { AdminProducts } from "../components/AdminProducts";

describe("AdminProducts — Separate Status & Stock columns", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders Status and Stock separately so OOS published products never show as Disabled", () => {
    render(<AdminProducts />);

    expect(screen.getByRole("columnheader", { name: "Status" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Stock" })).toBeInTheDocument();

    // p1: published + OOS -> Enabled | Out of Stock
    const row1 = screen.getByText("OOS Published Kit").closest("tr")!;
    expect(within(row1).getByText("Enabled")).toBeInTheDocument();
    expect(within(row1).getByText("Out of Stock")).toBeInTheDocument();
    expect(within(row1).queryByText("Disabled")).not.toBeInTheDocument();

    // p2: draft + qty 7 -> Draft | In Stock
    const row2 = screen.getByText("Draft In-Stock Kit").closest("tr")!;
    expect(within(row2).getByText("Draft")).toBeInTheDocument();
    expect(within(row2).getByText("In Stock")).toBeInTheDocument();
    expect(within(row2).getByText("7 qty")).toBeInTheDocument();

    // p3: allowBackorders -> Enabled | Backorder
    const row3 = screen.getByText("Backorder Kit").closest("tr")!;
    expect(within(row3).getByText("Enabled")).toBeInTheDocument();
    expect(within(row3).getByText("Backorder")).toBeInTheDocument();

    // p4: configurable with in-stock variant & stale parent stockStatus=0 -> Enabled | In Stock | Parent flag: OOS
    const row4 = screen.getByText("Stale Parent Flag Configurable Kit").closest("tr")!;
    expect(within(row4).getByText("Enabled")).toBeInTheDocument();
    expect(within(row4).getByText("In Stock")).toBeInTheDocument();
    expect(within(row4).getByText("3 qty (1/2 var.)")).toBeInTheDocument();
    expect(within(row4).getByText("Parent flag: OOS")).toBeInTheDocument();
  });
});
