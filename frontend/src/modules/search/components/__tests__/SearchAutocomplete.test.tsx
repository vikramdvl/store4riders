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

    const brandLink = screen.getByRole("link", { name: /Brand:\s*Axor/i });
    expect(brandLink.getAttribute("href")).toBe("/brands/axor");
  });

  it("uses canonical brandLinks slug when provided and falls back to slugified brand name", () => {
    mockSuggestData = {
      ...mockSuggestData,
      brands: ["Raida Gears", "Axor Helmets"],
      brandLinks: [{ name: "Raida Gears", slug: "raida" }],
    };

    render(<SearchAutocomplete isLight />);
    const input = screen.getByPlaceholderText("Search catalog...");
    fireEvent.change(input, { target: { value: "raida" } });

    act(() => {
      vi.advanceTimersByTime(300);
    });

    const raidaLink = screen.getByRole("link", { name: /Brand:\s*Raida Gears/i });
    expect(raidaLink.getAttribute("href")).toBe("/brands/raida");

    const axorLink = screen.getByRole("link", { name: /Brand:\s*Axor Helmets/i });
    expect(axorLink.getAttribute("href")).toBe("/brands/axor-helmets");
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

    // Verify brand suggestion links directly to the brand page
    fireEvent.change(input, { target: { value: "axor" } });
    act(() => {
      vi.advanceTimersByTime(300);
    });
    const brandLink = screen.getByRole("link", { name: /Brand:\s*Axor/i });
    expect(brandLink.getAttribute("href")).toBe("/brands/axor");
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

  it("rewrites legacy S3 catalog thumbnail to CloudFront WebP and falls back cleanly on error", () => {
    mockSuggestData = {
      ...mockSuggestData,
      products: [
        {
          ...mockSuggestData.products[0],
          thumbnail: "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/n/g/ngk.jpg",
        },
      ],
    };

    const { container } = render(<SearchAutocomplete isLight />);
    const input = screen.getByPlaceholderText("Search catalog...");
    fireEvent.change(input, { target: { value: "ngk" } });

    act(() => {
      vi.advanceTimersByTime(300);
    });

    const getImg = () => container.querySelector("img");
    expect(getImg()?.getAttribute("src")).toBe(
      "https://d2zuvpvc0pfkya.cloudfront.net/catalog/product/n/g/ngk.webp"
    );

    // First error falls back to original S3 URL via CdnImage
    fireEvent.error(getImg()!);
    expect(getImg()?.getAttribute("src")).toBe(
      "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/n/g/ngk.jpg"
    );

    // Second error falls back to placeholder icon instead of broken image
    fireEvent.error(getImg()!);
    expect(getImg()).toBeNull();
  });
});
