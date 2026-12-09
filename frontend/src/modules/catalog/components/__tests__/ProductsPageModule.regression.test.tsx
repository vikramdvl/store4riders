import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, screen } from "@testing-library/react";

let mockSearchParams = new URLSearchParams();
let mockRouteParams: Record<string, any> = { categorySlug: ["riding-gear"] };
const mockUseProducts = vi.fn();
const mockPrefetchProducts = vi.fn();
const capturedCatalogProps: any[] = [];

vi.mock("next/navigation", () => ({
  useSearchParams: () => mockSearchParams,
  useParams: () => mockRouteParams,
}));

vi.mock("@/core/hooks/useProducts", () => ({
  useProducts: (...args: any[]) => mockUseProducts(...args),
  usePrefetchProducts: () => mockPrefetchProducts,
}));

vi.mock("@/core/hooks/useCategories", () => ({
  useCategoryTree: () => ({ data: [] }),
}));

vi.mock("@/core/hooks/useBrands", () => ({
  useBrand: () => ({ data: null }),
}));

vi.mock("@/modules/catalog", () => ({
  CatalogModule: (props: any) => {
    capturedCatalogProps.push(props);
    return (
      <div data-testid="catalog-module">
        <span data-testid="total-count">{props.totalCount}</span>
        {props.products.map((p: any) => (
          <div key={p.id} data-testid={`card-${p.id}`} data-img={p.imageUrl} data-url={p.productUrl} data-soldout={String(p.isSoldOut)}>
            {p.name}
          </div>
        ))}
      </div>
    );
  },
}));

import { ProductsPageModule } from "../ProductsPageModule";

describe("ProductsPageModule — Pagination, Multi-Color Split & Thumbnail Regression Suite", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    capturedCatalogProps.length = 0;
    mockSearchParams = new URLSearchParams();
    mockRouteParams = { categorySlug: ["riding-gear"] };
  });

  it("expands matching multi-color variants (Black + Red) into separate cards even when legacy variant status is disabled", () => {
    mockSearchParams = new URLSearchParams("colour=Black,Red");
    mockUseProducts.mockReturnValue({
      data: {
        totalCount: 1,
        items: [
          {
            _id: "jacket-1",
            name: "Rynox H2Go Pro 4 Rain Jacket",
            slug: "rynox-h2go-pro-4-rain-jacket",
            basePrice: 3250,
            stockStatus: 1,
            allowBackorders: false,
            images: [
              { url: "https://d2zuvpvc0pfkya.cloudfront.net/uploads/179500-cover.webp", altText: "Rynox H2Go" },
            ],
            colorImages: {
              Black: "https://store4riders.s3.ap-south-2.amazonaws.com/h2go-black.jpg",
              Red: "https://store4riders.s3.ap-south-2.amazonaws.com/h2go-red.jpg",
            },
            variants: [
              { sku: "H2GO-BLK-M", price: 3250, stock: 5, status: "disabled", attributes: { color: "Black", size: "M" } },
              { sku: "H2GO-RED-M", price: 3250, stock: 3, status: "disabled", attributes: { color: "Red", size: "M" } },
            ],
          },
        ],
      },
      isLoading: false,
      isFetching: false,
      error: null,
    });

    render(<ProductsPageModule />);

    const blackCard = screen.getByTestId("card-jacket-1::black");
    const redCard = screen.getByTestId("card-jacket-1::red");
    expect(blackCard.getAttribute("data-url")).toContain("color=Black");
    expect(redCard.getAttribute("data-url")).toContain("color=Red");
    expect(blackCard.getAttribute("data-img")).toContain("h2go-black.jpg");
    expect(redCard.getAttribute("data-img")).toContain("h2go-red.jpg");
    expect(blackCard.getAttribute("data-soldout")).toBe("false");
    expect(redCard.getAttribute("data-soldout")).toBe("false");
  });

  it("queries page=2 cleanly without stale initialData and keeps products with at least one in-stock legacy variant active", () => {
    mockSearchParams = new URLSearchParams("page=2");
    mockRouteParams = { categorySlug: ["motorcycle-helmets"] };
    mockUseProducts.mockReturnValue({
      data: {
        totalCount: 129,
        items: [
          {
            _id: "helmet-2",
            name: "Axor Agera Rush Full Face Helmet",
            slug: "axor-agera-rush-full-face-helmet",
            basePrice: 9251,
            stockStatus: 1,
            allowBackorders: false,
            images: [
              {
                url: "https://d2zuvpvc0pfkya.cloudfront.net/uploads/1795409565305-Axor_Agera_Rush_Full_Face_Helmet.webp?v=2",
                altText: "Axor Agera Rush Full Face Helmet",
              },
            ],
            colorImages: {
              "White/Red": "https://store4riders.s3.ap-south-2.amazonaws.com/agera-wr.jpg",
            },
            variants: [
              { sku: "AARFFH-S", price: 9251, stock: 0, status: "disabled", attributes: { color: "White/Red", size: "S" } },
              { sku: "AARFFH-M", price: 9251, stock: 50, status: "disabled", attributes: { color: "White/Red", size: "M" } },
            ],
          },
        ],
      },
      isLoading: false,
      isFetching: false,
      error: null,
    });

    render(
      <ProductsPageModule
        initialProductsData={{ totalCount: 3, items: [] }}
      />
    );

    expect(mockUseProducts).toHaveBeenCalledWith(
      expect.objectContaining({ category: "motorcycle-helmets", page: 2, limit: 12 }),
      undefined
    );
    expect(screen.getByTestId("total-count").textContent).toBe("129");
    const card = screen.getByTestId("card-helmet-2");
    expect(card.getAttribute("data-soldout")).toBe("false");
    expect(card.getAttribute("data-img")).toBe(
      "https://d2zuvpvc0pfkya.cloudfront.net/uploads/1795409565305-Axor_Agera_Rush_Full_Face_Helmet.webp?v=2"
    );
  });

  it("preserves Admin-set neutral cover thumbnail even when another color is out of stock or name includes CE Certified", () => {
    mockUseProducts.mockReturnValue({
      data: {
        totalCount: 1,
        items: [
          {
            _id: "jacket-ce-1",
            name: "Rynox Outlander Pro Jacket - CE Certified Class AA",
            slug: "rynox-outlander-pro-jacket",
            basePrice: 12999,
            stockStatus: 1,
            allowBackorders: false,
            images: [
              {
                url: "https://d2zuvpvc0pfkya.cloudfront.net/uploads/1796210458476-Rynox_Outlander_Pro_Jacket_-_CE_Certified_Class_AA.webp?v=2",
                altText: "Rynox Outlander Pro Jacket - CE Certified Class AA",
              },
            ],
            colorImages: {
              Black: "https://store4riders.s3.ap-south-2.amazonaws.com/outlander-black.jpg",
              Grey: "https://store4riders.s3.ap-south-2.amazonaws.com/outlander-grey.jpg",
            },
            variants: [
              { sku: "ROPJ-BLK-M", price: 12999, stock: 5, attributes: { color: "Black", size: "M" } },
              { sku: "ROPJ-GRY-M", price: 12999, stock: 0, attributes: { color: "Grey", size: "M" } },
            ],
          },
        ],
      },
      isLoading: false,
      isFetching: false,
      error: null,
    });

    render(<ProductsPageModule />);

    const card = screen.getByTestId("card-jacket-ce-1");
    expect(card.getAttribute("data-img")).toBe(
      "https://d2zuvpvc0pfkya.cloudfront.net/uploads/1796210458476-Rynox_Outlander_Pro_Jacket_-_CE_Certified_Class_AA.webp?v=2"
    );
  });

  it("does NOT reuse unfiltered initialProductsData when ?category=sprocket-kits is active on /products", () => {
    mockRouteParams = {};
    mockSearchParams = new URLSearchParams("category=sprocket-kits");
    mockUseProducts.mockReturnValue({
      data: { totalCount: 65, items: [] },
      isLoading: false,
      isFetching: false,
      error: null,
    });

    render(<ProductsPageModule initialProductsData={{ totalCount: 671, items: [] }} />);

    expect(mockUseProducts).toHaveBeenCalledWith(
      expect.objectContaining({ category: "sprocket-kits" }),
      undefined
    );
  });
});
