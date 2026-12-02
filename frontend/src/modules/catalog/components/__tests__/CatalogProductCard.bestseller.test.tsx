import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { CatalogProductCard } from "../CatalogProductCard";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), prefetch: vi.fn() }),
}));

vi.mock("next/image", () => ({
  default: (props: any) => <img src={props.src} alt={props.alt} />,
}));

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("@/stores/useCartStore", () => ({
  useCartStore: (selector: any) => selector({ addItem: vi.fn() }),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const baseProduct = {
  id: "prod_1",
  name: "Test Riding Helmet",
  category: "FULL FACE HELMETS",
  priceFormatted: "₹299",
  originalPriceFormatted: "₹899",
  discountBadge: "67%",
  isSoldOut: false,
  imageUrl: "/helmet.jpg",
  rating: 4.8,
  productUrl: "/test-riding-helmet",
};

describe("Regression: CatalogProductCard Badge Priority & UI", () => {
  it("shows only BESTSELLER top-left and inline discount next to price (never stacked boxes or star)", () => {
    render(
      <CatalogProductCard
        product={{
          ...baseProduct,
          isBestSeller: true,
          showFeaturedBadge: true,
        }}
      />
    );

    expect(screen.getAllByText("BESTSELLER").length).toBeGreaterThan(0);
    expect(screen.queryByText(/FEATURED/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/SALE •/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/★/)).not.toBeInTheDocument();
    expect(screen.getAllByText("67% OFF").length).toBeGreaterThan(0);
  });

  it("shows FEATURED top-left without star when not bestseller", () => {
    render(
      <CatalogProductCard
        product={{
          ...baseProduct,
          isBestSeller: false,
          showFeaturedBadge: true,
        }}
      />
    );

    expect(screen.getAllByText("FEATURED").length).toBeGreaterThan(0);
    expect(screen.queryByText(/★/)).not.toBeInTheDocument();
    expect(screen.queryByText(/SALE •/i)).not.toBeInTheDocument();
  });

  it("shows SALE badge top-left when neither bestseller nor featured", () => {
    render(
      <CatalogProductCard
        product={{
          ...baseProduct,
          isBestSeller: false,
          showFeaturedBadge: false,
        }}
      />
    );

    expect(screen.getAllByText("SALE • 67% OFF").length).toBeGreaterThan(0);
    expect(screen.getAllByAltText(baseProduct.name).length).toBeGreaterThan(0);
    expect(screen.getByRole("heading", { level: 3 })).toHaveTextContent(baseProduct.name);
    expect(screen.getAllByText(baseProduct.priceFormatted).length).toBeGreaterThan(0);
    const strikePrices = screen.getAllByText(baseProduct.originalPriceFormatted!);
    expect(strikePrices[0]).toHaveClass("line-through");
  });
});
