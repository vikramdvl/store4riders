import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { CatalogModule } from "../../index";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({ categorySlug: ["riding-gear", "riding-pants", "knee-guards-bikers"] }),
  usePathname: () => "/riding-gear/riding-pants/knee-guards-bikers",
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
      description: "<p>   </p><br/>",
    };

    render(<CatalogModule products={[]} totalCount={0} categoryNode={categoryNode} />);
    expect(screen.queryByRole("button", { name: /Category Description/i })).toBeNull();
  });
});
