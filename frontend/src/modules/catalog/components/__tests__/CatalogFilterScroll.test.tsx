import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render } from "@testing-library/react";
import { CatalogModule } from "../../index";
import type { CatalogProduct } from "../../types/catalog.types";

const makeProduct = (id: string): CatalogProduct => ({
  id,
  name: `Product ${id}`,
  category: "Touring Gear",
  priceFormatted: "₹1,999",
  imageUrl: "/sample.jpg",
  rating: 4.5,
  productUrl: `/products/${id}`,
});

let mockSearchParams = new URLSearchParams();
let mockPathname = "/riding-gear/touring-gear";
let mockCategorySlug = ["riding-gear", "touring-gear"];

vi.mock("next/navigation", () => ({
  useSearchParams: () => mockSearchParams,
  useParams: () => ({ categorySlug: mockCategorySlug }),
  usePathname: () => mockPathname,
  useRouter: () => ({ push: vi.fn(), prefetch: vi.fn() }),
}));

vi.mock("@/core/hooks/usePaymentSettings", () => ({
  usePublicSettings: () => ({ data: { googleRating: 4.8, googleReviewCount: 829 } }),
}));

vi.mock("@/core/hooks/useStoreReviews", () => ({
  useStoreReviews: () => ({ data: { pages: [{ data: [] }] } }),
}));

vi.mock("@/stores/useUIStore", () => ({
  useUIStore: (sel: (s: { homepageReviewIds: string[] }) => unknown) =>
    sel({ homepageReviewIds: [] }),
}));

vi.mock("@/modules/homepage/components/TopBanner", () => ({
  default: () => <div data-testid="top-banner" />,
}));

vi.mock("@/modules/homepage/components/Navbar", () => ({
  default: () => <nav data-testid="navbar" />,
}));

vi.mock("@/modules/homepage/components/Footer", () => ({
  default: () => <footer data-testid="footer" />,
}));

vi.mock("../CatalogGrid", () => ({
  CatalogGrid: () => <div data-testid="catalog-grid" />,
}));

vi.mock("../FloatingCatalogBar", () => ({
  default: () => <div data-testid="floating-catalog-bar" />,
}));

vi.mock("../SidebarFilters", () => ({
  SidebarFilters: () => <div data-testid="sidebar-filters" />,
}));

describe("CatalogModule — Category Filter Scroll Recovery", () => {
  const origScrollTo = window.scrollTo;
  const origScrollY = window.scrollY;
  const origRaf = window.requestAnimationFrame;
  let scrollToSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockSearchParams = new URLSearchParams();
    mockPathname = "/riding-gear/touring-gear";
    mockCategorySlug = ["riding-gear", "touring-gear"];
    document.body.style.overflow = "";

    scrollToSpy = vi.fn();
    window.scrollTo = scrollToSpy as unknown as typeof window.scrollTo;
    window.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      cb(0);
      return 1;
    }) as typeof window.requestAnimationFrame;
    Object.defineProperty(window, "scrollY", { value: 900, configurable: true, writable: true });
  });

  afterEach(() => {
    window.scrollTo = origScrollTo;
    window.requestAnimationFrame = origRaf;
    Object.defineProperty(window, "scrollY", { value: origScrollY, configurable: true, writable: true });
  });

  it("attaches #catalog-products-top anchor and scrolls back up once filtered products settle", () => {
    const categoryNode = { _id: "cat_1", name: "Touring Gear", slug: "touring-gear" };
    const manyProducts = Array.from({ length: 12 }, (_, idx) => makeProduct(`p-${idx}`));
    const fewProducts = [makeProduct("p-1"), makeProduct("p-2"), makeProduct("p-3")];

    const { rerender } = render(
      <CatalogModule products={manyProducts} totalCount={12} isFetching={false} categoryNode={categoryNode} />
    );

    const anchor = document.getElementById("catalog-products-top");
    expect(anchor).not.toBeNull();
    anchor!.getBoundingClientRect = () =>
      ({ top: -650, bottom: 100, left: 0, right: 800, width: 800, height: 750, x: 0, y: -650, toJSON: () => ({}) } as DOMRect);

    // Initial mount must not scroll
    expect(scrollToSpy).not.toHaveBeenCalled();

    // Filter applied -> fetch starts (isFetching = true)
    mockSearchParams = new URLSearchParams("colour=Red");
    rerender(
      <CatalogModule products={manyProducts} totalCount={12} isFetching={true} categoryNode={categoryNode} />
    );
    expect(scrollToSpy).not.toHaveBeenCalled();

    // Fetch finishes with only 3 products -> settles scroll back up to anchor (-650 + 900 - 96 = 154)
    rerender(
      <CatalogModule products={fewProducts} totalCount={3} isFetching={false} categoryNode={categoryNode} />
    );
    expect(scrollToSpy).toHaveBeenCalledWith({ top: 154, behavior: "smooth" });
  });

  it("does not trigger filter auto-scroll when only pagination (`page`) changes", () => {
    const categoryNode = { _id: "cat_1", name: "Touring Gear", slug: "touring-gear" };
    const products = [makeProduct("p-1")];

    const { rerender } = render(
      <CatalogModule products={products} totalCount={36} isFetching={false} categoryNode={categoryNode} />
    );

    mockSearchParams = new URLSearchParams("page=2");
    rerender(
      <CatalogModule products={products} totalCount={36} isFetching={false} categoryNode={categoryNode} />
    );

    expect(scrollToSpy).not.toHaveBeenCalled();
  });
});
