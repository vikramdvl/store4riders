import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { SidebarFilters } from "../SidebarFilters";
import { ActiveFilterBar } from "../ActiveFilterBar";

let currentSearchParams = new URLSearchParams();
const mockUpdateQueryUrlShallow = vi.fn((url: string) => {
  const [, qs = ""] = url.split("?");
  currentSearchParams = new URLSearchParams(qs);
});

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), prefetch: vi.fn() }),
  useParams: () => ({ categorySlug: ["riding-gears", "riding-jackets"] }),
  usePathname: () => "/riding-gears/riding-jackets",
  useSearchParams: () => currentSearchParams,
}));

vi.mock("@/core/utils/shallowUrl", () => ({
  updateQueryUrlShallow: (url: string, opts?: { replace?: boolean }) =>
    mockUpdateQueryUrlShallow(url),
}));

const MOCK_AGGREGATIONS: {
  isLoading: boolean;
  data: {
    priceStats: { min: number; max: number };
    priceCounts?: Record<string, number>;
    brands: { name: string; count: number }[];
    sizes: { name: string; count: number }[];
    colors: { name: string; count: number }[];
    categories: never[];
    dynamicAttributes: Record<string, any>;
  };
} = {
  isLoading: false,
  data: {
    priceStats: { min: 1500, max: 15000 },
    brands: [
      { name: "Rynox", count: 12 },
      { name: "Viaterra", count: 8 },
    ],
    sizes: [
      { name: "M", count: 5 },
      { name: "L", count: 7 },
    ],
    colors: [
      { name: "Black", count: 10 },
      { name: "Red", count: 4 },
    ],
    categories: [],
    dynamicAttributes: {},
  },
};

const mockUseProductAggregations = vi.fn((_params?: any) => MOCK_AGGREGATIONS);

vi.mock("@/core/hooks/useProducts", () => ({
  useProductAggregations: (params?: any) => mockUseProductAggregations(params),
}));

describe("SidebarFilters — Attribute Filters, Active Tags & Clear", () => {
  beforeEach(() => {
    currentSearchParams = new URLSearchParams();
    mockUpdateQueryUrlShallow.mockClear();
    mockUseProductAggregations.mockClear();
  });

  it("applies Price, Size, Brand, and Color filters via URL query params", () => {
    const { rerender } = render(<SidebarFilters />);

    // Price filter
    fireEvent.click(screen.getByText("₹3,000.00 - ₹5,999.99"));
    expect(mockUpdateQueryUrlShallow).toHaveBeenLastCalledWith(
      "/riding-gears/riding-jackets?minPrice=3000&maxPrice=6000"
    );
    rerender(<SidebarFilters />);

    // Size filter
    fireEvent.click(screen.getByLabelText("M"));
    expect(mockUpdateQueryUrlShallow).toHaveBeenLastCalledWith(
      "/riding-gears/riding-jackets?minPrice=3000&maxPrice=6000&size=M"
    );
    rerender(<SidebarFilters />);

    // Brand filter
    fireEvent.click(screen.getByLabelText("Rynox"));
    expect(mockUpdateQueryUrlShallow).toHaveBeenLastCalledWith(
      "/riding-gears/riding-jackets?minPrice=3000&maxPrice=6000&size=M&brand=Rynox"
    );
    rerender(<SidebarFilters />);

    // Color filter
    fireEvent.click(screen.getByLabelText("Black"));
    expect(mockUpdateQueryUrlShallow).toHaveBeenLastCalledWith(
      "/riding-gears/riding-jackets?minPrice=3000&maxPrice=6000&size=M&brand=Rynox&colour=Black"
    );
  });

  it("displays active filter tags under Now Shopping By and removes individual tags cleanly", () => {
    currentSearchParams = new URLSearchParams(
      "minPrice=3000&maxPrice=6000&size=M&brand=Rynox&color=Black"
    );

    render(
      <>
        <SidebarFilters />
        <ActiveFilterBar />
      </>
    );

    expect(screen.getByText("Now Shopping By:")).toBeInTheDocument();
    expect(screen.getByText("₹3k – ₹6k")).toBeInTheDocument();
    expect(screen.getByLabelText("Remove Price ₹3k – ₹6k")).toBeInTheDocument();
    expect(screen.getByLabelText("Remove Size M")).toBeInTheDocument();
    expect(screen.getByLabelText("Remove Brand Rynox")).toBeInTheDocument();
    expect(screen.getByLabelText("Remove Color Black")).toBeInTheDocument();

    // Remove Color tag (and normalize ?color=Black cleanly)
    fireEvent.click(screen.getByLabelText("Remove Color Black"));
    expect(mockUpdateQueryUrlShallow).toHaveBeenLastCalledWith(
      "/riding-gears/riding-jackets?minPrice=3000&maxPrice=6000&size=M&brand=Rynox"
    );
    expect(mockUseProductAggregations).toHaveBeenCalledWith(
      expect.objectContaining({
        category: "riding-jackets",
        brand: "Rynox",
        size: "M",
        colour: "Black",
      })
    );
  });

  it("clears all attribute filters while preserving active sort", () => {
    currentSearchParams = new URLSearchParams(
      "sort=price-asc&minPrice=3000&maxPrice=6000&size=M&brand=Rynox&colour=Black"
    );

    render(<SidebarFilters />);

    fireEvent.click(screen.getByRole("button", { name: /Clear All/i }));
    expect(mockUpdateQueryUrlShallow).toHaveBeenLastCalledWith(
      "/riding-gears/riding-jackets?sort=price-asc"
    );
  });

  it("renders compact drawer variant with horizontal active filter pills and tick checkboxes", () => {
    currentSearchParams = new URLSearchParams("minPrice=3000&maxPrice=6000&size=M");
    render(<SidebarFilters variant="drawer" />);

    expect(screen.getByText(/Active Filters \(2\)/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove Price ₹3k – ₹6k" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove Size M" })).toBeInTheDocument();
    expect(screen.getByText("₹3,000.00 - ₹5,999.99")).toBeInTheDocument();
    expect(screen.getByLabelText("M")).toBeChecked();
  });

  it("auto-collapses accordion sections on option select in drawer mode, while keeping desktop sidebar open", () => {
    // 1. Drawer mode: opening Brand and ticking Rynox auto-collapses Brand
    const { unmount } = render(<SidebarFilters variant="drawer" />);
    const brandToggle = screen.getByRole("button", { name: /^Brand$/i });
    expect(brandToggle).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(brandToggle);
    expect(brandToggle).toHaveAttribute("aria-expanded", "true");

    fireEvent.click(screen.getByLabelText("Rynox"));
    expect(brandToggle).toHaveAttribute("aria-expanded", "false");

    // Price section: open and select a price range -> auto-collapses
    const priceToggle = screen.getByRole("button", { name: /^Price$/i });
    fireEvent.click(priceToggle);
    expect(priceToggle).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(screen.getByText("₹3,000.00 - ₹5,999.99"));
    expect(priceToggle).toHaveAttribute("aria-expanded", "false");
    unmount();

    // 2. Desktop sidebar mode: Price stays open after selection
    currentSearchParams = new URLSearchParams();
    render(<SidebarFilters variant="sidebar" />);
    const desktopPriceToggle = screen.getByRole("button", { name: /^Price$/i });
    expect(desktopPriceToggle).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(screen.getByText("₹3,000.00 - ₹5,999.99"));
    expect(desktopPriceToggle).toHaveAttribute("aria-expanded", "true");
  });

  it("renders price bucket counts and hides zero-count price buckets when priceCounts is provided", () => {
    currentSearchParams = new URLSearchParams("minPrice=3000&maxPrice=6000");
    mockUseProductAggregations.mockReturnValue({
      isLoading: false,
      data: {
        ...MOCK_AGGREGATIONS.data,
        priceCounts: {
          "under-3k": 0,
          "3k-6k": 17,
          "6k-10k": 9,
          "above-10k": 0,
        },
      },
    });

    try {
      render(<SidebarFilters />);

      expect(screen.getByText("₹3,000.00 - ₹5,999.99")).toBeInTheDocument();
      expect(screen.getByText("(17)")).toBeInTheDocument();
      expect(screen.getByText("₹6,000.00 - ₹9,999.99")).toBeInTheDocument();
      expect(screen.getByText("(9)")).toBeInTheDocument();
      expect(screen.queryByText("₹0.00 - ₹2,999.99")).toBeNull();
      expect(screen.queryByText("₹10,000.00 and above")).toBeNull();

      expect(mockUseProductAggregations).toHaveBeenCalledWith(
        expect.objectContaining({
          minPrice: "3000",
          maxPrice: "6000",
        })
      );
    } finally {
      mockUseProductAggregations.mockReturnValue(MOCK_AGGREGATIONS);
    }
  });
});
