import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NavDesktopLinks } from "../NavDesktopLinks";
import { DEFAULT_NAV_ITEMS } from "../nav.constants";
import { resolveStorefrontNavItems } from "../navOverlay.utils";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ prefetch: vi.fn(), push: vi.fn() }),
}));

vi.mock("next/link", () => ({
  default: ({ children, href, prefetch: _prefetch, ...props }: any) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("next/image", () => ({
  default: ({ fill: _fill, unoptimized: _unoptimized, ...props }: any) => (
    <img {...props} alt={props.alt || ""} />
  ),
}));

describe("NavDesktopLinks — No 1-Second Hidden Item Flash During DB Sync", () => {
  it("renders skeleton placeholders instead of deleted/hidden template items while isCategoriesSyncing=true, then renders settled items cleanly", () => {
    const initialItems = resolveStorefrontNavItems(DEFAULT_NAV_ITEMS, undefined, undefined);

    const { rerender } = render(
      <NavDesktopLinks
        items={initialItems}
        isLight={true}
        hoveredNavId="helmets"
        hoveredMenuId="helmets"
        isCategoriesSyncing={true}
        isBrandsSyncing={true}
        onNavEnter={vi.fn()}
        onNavLeave={vi.fn()}
      />
    );

    // Must NOT flash soft-deleted Helmet Cleaners or unverified links before DB responds
    expect(screen.getAllByTestId("nav-submenu-skeleton").length).toBeGreaterThan(0);
    expect(screen.queryByText("Helmet Cleaners")).toBeNull();
    expect(screen.queryByText("Full Face Helmets")).toBeNull();

    // Once DB category tree finishes loading (Helmet Cleaners deleted), settled items render accurately
    const settledItems = resolveStorefrontNavItems(
      DEFAULT_NAV_ITEMS,
      [],
      [{ _id: "del-hc", name: "Helmet Cleaners", slug: "helmet-cleaners", isDeleted: true }]
    );

    rerender(
      <NavDesktopLinks
        items={settledItems}
        isLight={true}
        hoveredNavId="helmets"
        hoveredMenuId="helmets"
        isCategoriesSyncing={false}
        isBrandsSyncing={false}
        onNavEnter={vi.fn()}
        onNavLeave={vi.fn()}
      />
    );

    expect(screen.queryAllByTestId("nav-submenu-skeleton")).toHaveLength(0);
    expect(screen.getByText("Full Face Helmets")).toBeDefined();
    expect(screen.queryByText("Helmet Cleaners")).toBeNull();
  });

  it("renders static Guides immediately even while categories/brands are syncing", () => {
    const initialItems = resolveStorefrontNavItems(DEFAULT_NAV_ITEMS, undefined, undefined);

    render(
      <NavDesktopLinks
        items={initialItems}
        isLight={true}
        hoveredNavId="guides"
        hoveredMenuId="guides"
        isCategoriesSyncing={true}
        isBrandsSyncing={true}
        onNavEnter={vi.fn()}
        onNavLeave={vi.fn()}
      />
    );

    expect(screen.queryAllByTestId("nav-submenu-skeleton")).toHaveLength(0);
    expect(screen.getByText("Choosing correct Riding Gear")).toBeDefined();
  });
});
