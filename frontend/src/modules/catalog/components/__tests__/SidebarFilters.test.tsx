import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { SidebarFilters } from "../SidebarFilters";
import { ActiveFilterBar } from "../ActiveFilterBar";

let currentSearchParams = new URLSearchParams();
let currentRouteParams: Record<string, any> = { categorySlug: ["riding-gears", "riding-jackets"] };
let currentPathname = "/riding-gears/riding-jackets";
const mockUpdateQueryUrlShallow = vi.fn((url: string) => {
  const [, qs = ""] = url.split("?");
  currentSearchParams = new URLSearchParams(qs);
});

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), prefetch: vi.fn() }),
  useParams: () => currentRouteParams,
  usePathname: () => currentPathname,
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
    currentRouteParams = { categorySlug: ["riding-gears", "riding-jackets"] };
    currentPathname = "/riding-gears/riding-jackets";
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

  it("keeps multi-select sections open in drawer mode while auto-collapsing single-select Price, and keeps desktop sidebar open", () => {
    // 1. Drawer mode: opening Brand and ticking Rynox keeps Brand open for multi-select
    const { unmount } = render(<SidebarFilters variant="drawer" />);
    const brandToggle = screen.getByRole("button", { name: /^Brand$/i });
    expect(brandToggle).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(brandToggle);
    expect(brandToggle).toHaveAttribute("aria-expanded", "true");

    fireEvent.click(screen.getByLabelText("Rynox"));
    expect(brandToggle).toHaveAttribute("aria-expanded", "true");

    // Price section: open and select a price range -> auto-collapses
    const priceToggle = screen.getByRole("button", { name: /^Price$/i });
    fireEvent.click(priceToggle);
    expect(priceToggle).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(screen.getByText("₹3,000.00 - ₹5,999.99"));
    expect(priceToggle).toHaveAttribute("aria-expanded", "false");
    unmount();

    // 2. Desktop sidebar mode: Price starts collapsed by default, and stays open after selection
    currentSearchParams = new URLSearchParams();
    render(<SidebarFilters variant="sidebar" />);
    const desktopPriceToggle = screen.getByRole("button", { name: /^Price$/i });
    expect(desktopPriceToggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(desktopPriceToggle);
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

  it("hides pure numeric Magento option IDs like 5588 from the Color filter while keeping valid colors and numeric sizes", () => {
    mockUseProductAggregations.mockReturnValue({
      isLoading: false,
      data: {
        ...MOCK_AGGREGATIONS.data,
        sizes: [
          { name: "42", count: 5 },
          { name: "M", count: 7 },
        ],
        colors: [
          { name: "Black", count: 12 },
          { name: "5588", count: 3 },
          { name: "standard", count: 2 },
          { name: "Hi-Viz 360", count: 4 },
        ],
      },
    });

    try {
      render(<SidebarFilters />);
      expect(screen.getByLabelText("Black")).toBeInTheDocument();
      expect(screen.getByLabelText("Hi-Viz 360")).toBeInTheDocument();
      expect(screen.queryByLabelText("5588")).not.toBeInTheDocument();
      expect(screen.queryByLabelText("standard")).not.toBeInTheDocument();
      expect(screen.getByLabelText("42")).toBeInTheDocument();
    } finally {
      mockUseProductAggregations.mockReturnValue(MOCK_AGGREGATIONS);
    }
  });

  it("scrolls back up to catalog results top when scrolled down before selecting a filter", () => {
    const scrollToSpy = vi.fn();
    const origScrollTo = window.scrollTo;
    const origScrollY = window.scrollY;
    window.scrollTo = scrollToSpy as unknown as typeof window.scrollTo;
    Object.defineProperty(window, "scrollY", { value: 650, configurable: true, writable: true });

    const anchor = document.createElement("section");
    anchor.id = "catalog-products-top";
    anchor.getBoundingClientRect = () =>
      ({ top: -400, bottom: 0, left: 0, right: 0, width: 800, height: 400, x: 0, y: -400, toJSON: () => ({}) } as DOMRect);
    document.body.appendChild(anchor);

    try {
      render(<SidebarFilters />);
      fireEvent.click(screen.getByLabelText("Black"));

      // targetTop = Math.max(0, -400 + 650 - 96) = 154
      expect(scrollToSpy).toHaveBeenCalledWith({ top: 154, behavior: "smooth" });
    } finally {
      anchor.remove();
      window.scrollTo = origScrollTo;
      Object.defineProperty(window, "scrollY", { value: origScrollY, configurable: true, writable: true });
    }
  });

  it("keeps Brand filter section, Brand active pill, and Clear All working when filtering by brand on /products", () => {
    currentRouteParams = {};
    currentPathname = "/products";
    currentSearchParams = new URLSearchParams("brand=Rynox");

    render(
      <>
        <SidebarFilters />
        <ActiveFilterBar />
      </>
    );

    // Brand accordion and both brand options must remain visible (not hidden as a dedicated /brands/ page)
    expect(screen.getByRole("button", { name: /^Brand$/i })).toBeInTheDocument();
    expect(screen.getByLabelText("Rynox")).toBeChecked();
    expect(screen.getByLabelText("Viaterra")).not.toBeChecked();

    // Brand active pill must appear and Clear All (both sidebar & active bar) must clear ?brand=Rynox
    expect(screen.getByLabelText("Remove Brand Rynox")).toBeInTheDocument();
    const clearButtons = screen.getAllByRole("button", { name: /Clear All/i });
    expect(clearButtons.length).toBeGreaterThanOrEqual(2);
    fireEvent.click(clearButtons[0]);
    expect(mockUpdateQueryUrlShallow).toHaveBeenLastCalledWith("/products");
    fireEvent.click(clearButtons[1]);
    expect(mockUpdateQueryUrlShallow).toHaveBeenLastCalledWith("/products");
  });

  it("keeps already-checked brand, size, and color options visible with (0) when narrowing other filters", () => {
    currentRouteParams = {};
    currentPathname = "/products";
    currentSearchParams = new URLSearchParams("brand=Rynox,SMK%20Helmets&size=44&colour=Black/Blue");
    mockUseProductAggregations.mockReturnValue({
      isLoading: false,
      data: {
        ...MOCK_AGGREGATIONS.data,
        brands: [{ name: "Rynox", count: 2 }], // SMK Helmets dropped to 0 after narrowing
        sizes: [{ name: "M", count: 6 }], // Size 44 dropped to 0
        colors: [{ name: "Black", count: 2 }], // Black/Blue dropped to 0
      },
    });

    try {
      render(<SidebarFilters />);
      expect(screen.getByLabelText("SMK Helmets")).toBeChecked();
      expect(screen.getByLabelText("44")).toBeChecked();
      expect(screen.getByLabelText("Black/Blue")).toBeChecked();
      expect(screen.getAllByText("(0)")).toHaveLength(3);
    } finally {
      mockUseProductAggregations.mockReturnValue(MOCK_AGGREGATIONS);
    }
  });

  it("auto-collapses a filter accordion when its last checked option is unticked", () => {
    currentSearchParams = new URLSearchParams("brand=Rynox");
    const { rerender } = render(<SidebarFilters variant="sidebar" />);
    const brandToggle = screen.getByRole("button", { name: /^Brand$/i });
    expect(brandToggle).toHaveAttribute("aria-expanded", "true");

    // Simulate unticking the last brand so URL param is cleared
    currentSearchParams = new URLSearchParams();
    rerender(<SidebarFilters variant="sidebar" />);
    expect(brandToggle).toHaveAttribute("aria-expanded", "false");
  });

  it("renders motorcycle_model filter options in alphabetical order on bike-spares", () => {
    currentRouteParams = { categorySlug: ["bike-spares"] };
    currentPathname = "/bike-spares";
    currentSearchParams = new URLSearchParams();
    mockUseProductAggregations.mockReturnValue({
      isLoading: false,
      data: {
        ...MOCK_AGGREGATIONS.data,
        dynamicAttributes: {
          motorcycle_model: [
            { name: "Yamaha R15 V4", count: 12 },
            { name: "Apache RR 310", count: 3 },
            { name: "Himalayan 450", count: 8 },
            { name: "Duke 390", count: 5 },
            { name: "Himalayan 411", count: 2 },
          ],
        },
      },
    });

    try {
      render(<SidebarFilters variant="sidebar" />);
      const modelToggle = screen.getByRole("button", { name: /MOTORCYCLE MODEL/i });
      fireEvent.click(modelToggle);

      const expectedOrder = [
        "Apache RR 310",
        "Duke 390",
        "Himalayan 411",
        "Himalayan 450",
        "Yamaha R15 V4",
      ];
      const buttons = expectedOrder.map((name) => screen.getByText(name).closest("button")!);
      for (let i = 0; i < buttons.length - 1; i++) {
        expect(
          buttons[i].compareDocumentPosition(buttons[i + 1]) & Node.DOCUMENT_POSITION_FOLLOWING
        ).toBeTruthy();
      }
    } finally {
      mockUseProductAggregations.mockReturnValue(MOCK_AGGREGATIONS);
    }
  });

  it("groups nested category facets under their actual parent instead of mixing by global count", () => {
    currentRouteParams = { brandSlug: "ls2-helmets" };
    currentPathname = "/brands/ls2-helmets";
    currentSearchParams = new URLSearchParams();
    mockUseProductAggregations.mockReturnValue({
      isLoading: false,
      data: {
        ...MOCK_AGGREGATIONS.data,
        categories: [
          { name: "Motorcycle Helmets", count: 18 },
          { name: "Motorcycle Helmets > Full Face Helmets", count: 16 },
          { name: "Riding Gear", count: 13 },
          { name: "Motorcycle Helmets > LS2 FF320 Stream II", count: 10 },
          { name: "Riding Gear > Riding Jackets", count: 6 },
          { name: "Riding Gear > Riding Jackets > LS2 Riding Jackets", count: 6 },
          { name: "Motorcycle Helmets > Full Face Helmets > LS2 FF800 Storm II", count: 6 },
          { name: "Motorcycle Helmets > Full Face Helmets > Premium Full Face Helmets", count: 6 },
        ] as any,
      },
    });

    try {
      render(<SidebarFilters variant="sidebar" />);
      const catToggle = screen.getByRole("button", { name: /^Category$/i });
      fireEvent.click(catToggle);

      const expectedOrder = [
        "Motorcycle Helmets",
        "Full Face Helmets",
        "LS2 FF800 Storm II",
        "Premium Full Face Helmets",
        "LS2 FF320 Stream II",
        "Riding Gear",
        "Riding Jackets",
        "LS2 Riding Jackets",
      ];
      const labels = expectedOrder.map((name) => screen.getByText(name).closest("label")!);
      for (let i = 0; i < labels.length - 1; i++) {
        expect(
          labels[i].compareDocumentPosition(labels[i + 1]) & Node.DOCUMENT_POSITION_FOLLOWING
        ).toBeTruthy();
      }
      expect(labels[0].style.paddingLeft).toBe("0px");
      expect(labels[1].style.paddingLeft).toBe("12px");
      expect(labels[2].style.paddingLeft).toBe("24px");
      expect(labels[4].style.paddingLeft).toBe("12px");
      expect(labels[5].style.paddingLeft).toBe("0px");
      expect(labels[6].style.paddingLeft).toBe("12px");
      expect(labels[7].style.paddingLeft).toBe("24px");
    } finally {
      mockUseProductAggregations.mockReturnValue(MOCK_AGGREGATIONS);
    }
  });

  it("renders brand filter options alphabetically without truncating past 15 brands", () => {
    mockUseProductAggregations.mockReturnValue({
      isLoading: false,
      data: {
        ...MOCK_AGGREGATIONS.data,
        brands: [
          { name: "Raida Gears", count: 28 },
          { name: "Biking Brotherhood", count: 17 },
          { name: "Solace Gears", count: 15 },
          { name: "Rs Taichi", count: 14 },
          { name: "LS2 Helmets", count: 13 },
          { name: "Tvs Racing Performance Gear", count: 13 },
          { name: "Scala Gears", count: 11 },
          { name: "Furygan", count: 5 },
          { name: "Alpinestars", count: 4 },
          { name: "Axor Helmets", count: 4 },
          { name: "DSG", count: 3 },
          { name: "Forma Boots", count: 3 },
          { name: "Invictus", count: 2 },
          { name: "Knox", count: 2 },
          { name: "Macna", count: 2 },
          { name: "Rynox", count: 1 },
          { name: "Viaterra", count: 1 },
        ],
      },
    });

    try {
      render(<SidebarFilters variant="sidebar" />);
      const brandToggle = screen.getByRole("button", { name: /^Brand$/i });
      fireEvent.click(brandToggle);

      const expectedOrder = [
        "Alpinestars",
        "Axor Helmets",
        "Biking Brotherhood",
        "DSG",
        "Forma Boots",
        "Furygan",
        "Invictus",
        "Knox",
        "LS2 Helmets",
        "Macna",
        "Raida Gears",
        "Rs Taichi",
        "Rynox",
        "Scala Gears",
        "Solace Gears",
        "Tvs Racing Performance Gear",
        "Viaterra",
      ];
      const labels = expectedOrder.map((name) => screen.getByText(name).closest("label")!);
      for (let i = 0; i < labels.length - 1; i++) {
        expect(
          labels[i].compareDocumentPosition(labels[i + 1]) & Node.DOCUMENT_POSITION_FOLLOWING
        ).toBeTruthy();
      }
    } finally {
      mockUseProductAggregations.mockReturnValue(MOCK_AGGREGATIONS);
    }
  });
});
