import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { CatalogModule } from "../../index";

let mockSearchParams = new URLSearchParams();
let mockParams: Record<string, any> = { categorySlug: ["riding-gear", "riding-pants", "knee-guards-bikers"] };
let mockPathname = "/riding-gear/riding-pants/knee-guards-bikers";

vi.mock("next/navigation", () => ({
  useSearchParams: () => mockSearchParams,
  useParams: () => mockParams,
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
  useUIStore: (sel: any) => sel({ homepageReviewIds: [] }),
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

vi.mock("../SidebarFilters", () => ({
  SidebarFilters: () => <div data-testid="sidebar-filters" />,
}));

vi.mock("../FloatingCatalogBar", () => ({
  default: () => <div data-testid="floating-catalog-bar" />,
}));

describe("Category Page — Mobile Tiles Banner, Title & Description", () => {
  it("renders official categoryNode.name as H1/breadcrumb, mobile-only SubcategoryTiles, and clean description", () => {
    const categoryNode = {
      _id: "cat_1",
      name: "Knee Guards",
      slug: "knee-guards-bikers",
      description: "<p>CE Level 2 certified riding knee guards.</p>",
      heroCategoryIds: ["sub_1"],
      heroCategories: [
        {
          _id: "sub_1",
          name: "CE Level 2 Guards",
          slug: "ce-level-2-guards",
          imageUrl: "https://cdn.example.com/guard.webp",
        },
      ],
    };

    const { container } = render(
      <CatalogModule products={[]} totalCount={0} categoryNode={categoryNode} />
    );

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("KNEE GUARDS");
    expect(screen.getByText("KNEE GUARDS", { selector: "span" })).toBeInTheDocument();

    const mobileTilesWrapper = container.querySelector(".block.lg\\:hidden");
    expect(mobileTilesWrapper).not.toBeNull();
    expect(mobileTilesWrapper).toHaveTextContent("CE Level 2 Guards");

    const descButton = screen.getByRole("button", { name: /Category Description/i });
    fireEvent.click(descButton);
    expect(screen.getByText("CE Level 2 certified riding knee guards.")).toBeInTheDocument();
  });

  it("hides Category Description accordion when description contains only empty HTML tags", () => {
    const categoryNode = {
      _id: "cat_2",
      name: "Riding Gloves",
      slug: "riding-gloves",
      description: "<p>   </p><br/><p>&nbsp;</p>",
    };

    render(<CatalogModule products={[]} totalCount={0} categoryNode={categoryNode} />);
    expect(screen.queryByRole("button", { name: /Category Description/i })).toBeNull();
  });

  it("preserves Category Description and FAQ answers containing FAQ or Question keywords instead of silently truncating", () => {
    const categoryNode = {
      _id: "cat_3",
      name: "Full Face Helmets",
      slug: "full-face-helmets",
      description:
        "<p>Choose certified helmets.</p><p><strong>Question:</strong> Why choose ECE 22.06?</p><p>Better rotational impact protection.</p>",
      faqs: [
        {
          question: "How should a new helmet fit?",
          answer: "<p>Question: Should cheek pads feel snug?</p><p>Yes, they break in after 10 hours of riding.</p>",
        },
        {
          question: "Can I view the FAQ sizing chart?",
          answer: "<p>FAQ: Measure circumference 1 inch above eyebrows.</p>",
        },
      ],
    };

    render(<CatalogModule products={[]} totalCount={0} categoryNode={categoryNode} />);

    fireEvent.click(screen.getByRole("button", { name: /Category Description/i }));
    expect(screen.getByText(/Why choose ECE 22.06\?/i)).toBeInTheDocument();
    expect(screen.getByText(/Better rotational impact protection\./i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /How should a new helmet fit\?/i }));
    expect(screen.getByText(/break in after 10 hours of riding\./i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Can I view the FAQ sizing chart\?/i }));
    expect(screen.getByText(/Measure circumference 1 inch above eyebrows\./i)).toBeInTheDocument();
  });

  it("keeps ALL PRODUCTS heading and PRODUCTS breadcrumb when filtering by ?brand= on /products, while keeping BRANDS view on /brands/[brandSlug]", () => {
    try {
      // 1. /products?brand=SMK+Helmets -> must remain ALL PRODUCTS
      mockParams = {};
      mockPathname = "/products";
      mockSearchParams = new URLSearchParams("brand=SMK%20Helmets");
      const { rerender } = render(<CatalogModule products={[]} totalCount={0} />);

      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("ALL PRODUCTS");
      expect(screen.queryByText("BRANDS")).toBeNull();

      // 2. /brands/smk-helmets -> dedicated brand page heading & breadcrumb
      mockParams = { brandSlug: "smk-helmets" };
      mockPathname = "/brands/smk-helmets";
      mockSearchParams = new URLSearchParams();
      rerender(
        <CatalogModule
          products={[]}
          totalCount={0}
          categoryNode={{ name: "SMK Helmets", slug: "smk-helmets", description: "<p>SMK Helmets India</p>" }}
        />
      );
      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("SMK HELMETS");
      expect(screen.getByText("BRANDS")).toBeInTheDocument();
    } finally {
      mockSearchParams = new URLSearchParams();
      mockParams = { categorySlug: ["riding-gear", "riding-pants", "knee-guards-bikers"] };
      mockPathname = "/riding-gear/riding-pants/knee-guards-bikers";
    }
  });
});
