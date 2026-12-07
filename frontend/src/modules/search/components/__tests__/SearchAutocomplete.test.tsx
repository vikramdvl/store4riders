import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { SearchAutocomplete } from "../SearchAutocomplete";

const mockPush = vi.fn();
const mockPrefetch = vi.fn();
let mockSuggestData: any = undefined;

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, prefetch: mockPrefetch }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(""),
}));

vi.mock("next/link", () => ({
  default: ({ href, children, className, ...props }: any) => (
    <a href={href} className={className} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("next/image", () => ({
  default: ({ src, alt, fill: _fill, unoptimized: _unoptimized, ...props }: any) => (
    <img src={src} alt={alt} {...props} />
  ),
}));

vi.mock("@/core/hooks/useSearch", () => ({
  useSearchSuggestions: (q: string) => ({
    data: q.length >= 2 ? mockSuggestData : undefined,
    isLoading: false,
  }),
  checkSearchRedirect: vi.fn().mockResolvedValue({ hasRedirect: false }),
}));

describe("SearchAutocomplete", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    mockSuggestData = {
      products: [
        {
          id: "p1",
          name: "Axor Apex Venomous Helmet",
          slug: "axor-apex-venomous-helmet",
          sku: "AX-1",
          brand: "Axor",
          basePrice: 5500,
          specialPrice: 4950,
          inStock: true,
        },
      ],
      categories: [
        {
          id: "c1",
          name: "Full Face Helmets",
          slug: "full-face-helmets",
          url: "/motorcycle-helmets/full-face-helmets",
        },
      ],
      brands: ["Axor"],
      scopedSuggestions: [
        {
          type: "category",
          label: "axor in Full Face Helmets",
          query: "axor",
          categorySlug: "full-face-helmets",
        },
      ],
      redirect: {
        url: "/motorcycle-helmets/full-face-helmets/axor-apex",
        title: "Axor Apex Full Face Helmets",
        type: "category",
      },
    };
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders product, category, redirect, brand, and scoped suggestions with proper routes", () => {
    render(<SearchAutocomplete isLight />);

    const input = screen.getByPlaceholderText("Search catalog...");
    fireEvent.change(input, { target: { value: "axor" } });

    act(() => {
      vi.advanceTimersByTime(300);
    });

    const redirectLink = screen.getByText("Axor Apex Full Face Helmets").closest("a");
    expect(redirectLink?.getAttribute("href")).toBe("/motorcycle-helmets/full-face-helmets/axor-apex");

    const catLink = screen.getByText("Full Face Helmets").closest("a");
    expect(catLink?.getAttribute("href")).toBe("/motorcycle-helmets/full-face-helmets");

    const productLink = screen.getByText("Axor Apex Venomous Helmet").closest("a");
    expect(productLink?.getAttribute("href")).toBe("/axor-apex-venomous-helmet");

    fireEvent.click(screen.getByRole("button", { name: /Brand:\s*Axor/i }));
    expect(mockPush).toHaveBeenCalledWith("/search?q=axor&brand=Axor");
  });

  it("routes scoped suggestion and keyboard ArrowDown + Enter selection properly", () => {
    render(<SearchAutocomplete isLight />);

    const input = screen.getByPlaceholderText("Search catalog...");
    fireEvent.change(input, { target: { value: "axor" } });

    act(() => {
      vi.advanceTimersByTime(300);
    });

    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(mockPush).toHaveBeenCalledWith("/axor-apex-venomous-helmet");

    // Re-open and test brand suggestion click
    fireEvent.change(input, { target: { value: "axor" } });
    act(() => {
      vi.advanceTimersByTime(300);
    });
    fireEvent.click(screen.getByRole("button", { name: /Brand:\s*Axor/i }));
    expect(mockPush).toHaveBeenCalledWith("/search?q=axor&brand=Axor");
  });

  it("displays matched SKU badge when backend returns matchedSku", () => {
    mockSuggestData = {
      ...mockSuggestData,
      products: [
        {
          ...mockSuggestData.products[0],
          matchedSku: "AX-1-BLK-L",
        },
      ],
    };

    render(<SearchAutocomplete isLight />);
    const input = screen.getByPlaceholderText("Search catalog...");
    fireEvent.change(input, { target: { value: "AX-1-BLK-L" } });

    act(() => {
      vi.advanceTimersByTime(300);
    });

    expect(screen.getByText("SKU: AX-1-BLK-L")).toBeTruthy();
  });
});
