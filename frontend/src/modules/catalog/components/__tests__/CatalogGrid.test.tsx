import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { CatalogGrid } from "../CatalogGrid";
import { CatalogProduct } from "../../types/catalog.types";

const mockRouterPush = vi.fn();
const mockRouterReplace = vi.fn();
let currentSearch = "category=helmets&page=1";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockRouterPush, replace: mockRouterReplace }),
  useSearchParams: () => new URLSearchParams(currentSearch),
  usePathname: () => "/motorcycle-helmets",
}));

vi.mock("../CatalogProductCard", () => ({
  CatalogProductCard: ({ product }: { product: CatalogProduct }) => (
    <div data-testid="catalog-card">{product.name}</div>
  ),
}));

const sampleProducts: CatalogProduct[] = [
  {
    id: "p1",
    name: "Axor Apex Venomous",
    category: "Helmets",
    priceFormatted: "₹4,999",
    imageUrl: "/helmet.jpg",
    rating: 0,
    productUrl: "/axor-apex-venomous",
  },
];

describe("CatalogGrid Pagination Performance", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentSearch = "category=helmets&page=1";
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  });

  it("updates URL via shallow history.pushState instead of router.push or router.replace on page click", () => {
    const pushStateSpy = vi.spyOn(window.history, "pushState");

    render(
      <CatalogGrid
        products={sampleProducts}
        totalCount={36}
        isLoading={false}
        isFetching={false}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "2" }));

    expect(pushStateSpy).toHaveBeenCalledWith(null, "", "/motorcycle-helmets?category=helmets&page=2");
    expect(mockRouterPush).not.toHaveBeenCalled();
    expect(mockRouterReplace).not.toHaveBeenCalled();

    pushStateSpy.mockRestore();
  });

  it("omits page query param when navigating back to page 1", () => {
    currentSearch = "category=helmets&page=2";
    const pushStateSpy = vi.spyOn(window.history, "pushState");

    render(
      <CatalogGrid
        products={sampleProducts}
        totalCount={36}
        isLoading={false}
        isFetching={false}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "1" }));

    expect(pushStateSpy).toHaveBeenCalledWith(null, "", "/motorcycle-helmets?category=helmets");
    expect(mockRouterReplace).not.toHaveBeenCalled();

    pushStateSpy.mockRestore();
  });

  it("allows jumping directly to page 80 out of 90 with prefetching and shallow navigation", () => {
    const pushStateSpy = vi.spyOn(window.history, "pushState");
    const onPrefetchPage = vi.fn();

    render(
      <CatalogGrid
        products={sampleProducts}
        totalCount={1080}
        isLoading={false}
        isFetching={false}
        onPrefetchPage={onPrefetchPage}
      />
    );

    const input = screen.getByLabelText("Page number");
    fireEvent.change(input, { target: { value: "80" } });
    expect(onPrefetchPage).toHaveBeenCalledWith(80);

    fireEvent.submit(input.closest("form")!);

    expect(pushStateSpy).toHaveBeenCalledWith(null, "", "/motorcycle-helmets?category=helmets&page=80");
    expect(mockRouterPush).not.toHaveBeenCalled();
    expect(mockRouterReplace).not.toHaveBeenCalled();

    pushStateSpy.mockRestore();
  });

  it("clamps out-of-range jump input to totalPages", () => {
    const pushStateSpy = vi.spyOn(window.history, "pushState");

    render(
      <CatalogGrid
        products={sampleProducts}
        totalCount={1080}
        isLoading={false}
        isFetching={false}
      />
    );

    const input = screen.getByLabelText("Page number");
    fireEvent.change(input, { target: { value: "999" } });
    fireEvent.submit(input.closest("form")!);

    expect(pushStateSpy).toHaveBeenCalledWith(null, "", "/motorcycle-helmets?category=helmets&page=90");

    pushStateSpy.mockRestore();
  });

  it("prefetches target page on hover and next button hover", () => {
    const onPrefetchPage = vi.fn();

    render(
      <CatalogGrid
        products={sampleProducts}
        totalCount={36}
        isLoading={false}
        isFetching={false}
        onPrefetchPage={onPrefetchPage}
      />
    );

    fireEvent.mouseEnter(screen.getByRole("button", { name: "3" }));
    expect(onPrefetchPage).toHaveBeenCalledWith(3);

    fireEvent.mouseEnter(screen.getByRole("button", { name: "Next page" }));
    expect(onPrefetchPage).toHaveBeenCalledWith(2);
  });
});
