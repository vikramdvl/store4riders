import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { FloatingCatalogBar } from "../FloatingCatalogBar";

let mockSearchParams = new URLSearchParams();

vi.mock("next/navigation", () => ({
  usePathname: () => "/riding-gears/helmets",
  useParams: () => ({ categorySlug: ["riding-gears", "helmets"] }),
  useSearchParams: () => mockSearchParams,
}));

vi.mock("@/core/hooks/useProducts", () => ({
  usePrefetchProductAggregations: () => vi.fn(),
}));

vi.mock("@/stores/useUIStore", () => ({
  useUIStore: (selector: (s: { isMobileMenuOpen: boolean }) => unknown) =>
    selector({ isMobileMenuOpen: false }),
}));

vi.mock("../SidebarFilters", () => ({
  SidebarFilters: () => <div data-testid="mock-sidebar-filters">Sidebar Filters</div>,
}));

describe("FloatingCatalogBar — Mobile Filter Drawer & Background Scroll Lock", () => {
  beforeEach(() => {
    mockSearchParams = new URLSearchParams();
    document.body.style.overflow = "";
    Object.defineProperty(window, "innerWidth", {
      writable: true,
      configurable: true,
      value: 375,
    });
  });

  afterEach(() => {
    document.body.style.overflow = "";
  });

  it("opens and closes via Close button, Backdrop, Apply button, and Escape without leaving body scroll frozen", () => {
    render(<FloatingCatalogBar totalCount={24} />);

    // Initially closed & background unlocked
    expect(document.body.style.overflow).toBe("");
    expect(screen.queryByText("Filter & Sort Products")).not.toBeInTheDocument();

    // 1. Open -> locks body scroll
    fireEvent.click(screen.getByRole("button", { name: /FILTER & SORT/i }));
    expect(screen.getByText("Filter & Sort Products")).toBeInTheDocument();
    expect(document.body.style.overflow).toBe("hidden");

    // 2. Close via X button -> unlocks body scroll & removes overlay
    fireEvent.click(screen.getByRole("button", { name: "Close filters" }));
    expect(screen.queryByText("Filter & Sort Products")).not.toBeInTheDocument();
    expect(document.body.style.overflow).toBe("");

    // 3. Re-open & close via backdrop click
    fireEvent.click(screen.getByRole("button", { name: /FILTER & SORT/i }));
    expect(document.body.style.overflow).toBe("hidden");
    fireEvent.click(screen.getByTestId("mobile-filter-backdrop"));
    expect(screen.queryByText("Filter & Sort Products")).not.toBeInTheDocument();
    expect(document.body.style.overflow).toBe("");

    // 4. Re-open & close via Escape key
    fireEvent.click(screen.getByRole("button", { name: /FILTER & SORT/i }));
    expect(document.body.style.overflow).toBe("hidden");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByText("Filter & Sort Products")).not.toBeInTheDocument();
    expect(document.body.style.overflow).toBe("");

    // 5. Re-open & close via Apply Filters button
    fireEvent.click(screen.getByRole("button", { name: /FILTER & SORT/i }));
    expect(document.body.style.overflow).toBe("hidden");
    fireEvent.click(screen.getByRole("button", { name: /Apply Filters/i }));
    expect(screen.queryByText("Filter & Sort Products")).not.toBeInTheDocument();
    expect(document.body.style.overflow).toBe("");
  });

  it("closes drawer and restores background scroll on resize to desktop (>= 1024px) or unmount", () => {
    document.body.style.overflow = "auto";
    const { unmount } = render(<FloatingCatalogBar totalCount={12} />);

    fireEvent.click(screen.getByRole("button", { name: /FILTER & SORT/i }));
    expect(document.body.style.overflow).toBe("hidden");

    // Resize to desktop (>= 1024px)
    window.innerWidth = 1024;
    fireEvent(window, new Event("resize"));
    expect(screen.queryByText("Filter & Sort Products")).not.toBeInTheDocument();
    expect(document.body.style.overflow).toBe("auto");

    // Re-open on mobile & unmount mid-open
    window.innerWidth = 375;
    fireEvent.click(screen.getByRole("button", { name: /FILTER & SORT/i }));
    expect(document.body.style.overflow).toBe("hidden");
    unmount();
    expect(document.body.style.overflow).toBe("auto");
  });

  it("renders mobile Sort By dropdown in a fixed portal outside the drawer overflow container", () => {
    render(<FloatingCatalogBar totalCount={12} />);
    fireEvent.click(screen.getByRole("button", { name: /FILTER & SORT/i }));

    const sortButton = document.getElementById("mobile-drawer-sort")!;
    expect(sortButton).toBeInTheDocument();
    fireEvent.click(sortButton);

    const option = screen.getByRole("button", { name: /Price: Low to High/i });
    expect(option).toBeInTheDocument();
    // Portaled menu lives directly under document.body (not inside the drawer's overflow-hidden sheet)
    const menuContainer = option.closest("div.fixed");
    expect(menuContainer).not.toBeNull();
    expect(menuContainer?.parentElement).toBe(document.body);
  });

  it("scrolls up to catalog results top on drawer close when filters changed, and skips scroll when unchanged", () => {
    const scrollToSpy = vi.fn();
    const origScrollTo = window.scrollTo;
    const origScrollY = window.scrollY;
    const origRaf = window.requestAnimationFrame;
    window.scrollTo = scrollToSpy as unknown as typeof window.scrollTo;
    window.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      cb(0);
      return 1;
    }) as typeof window.requestAnimationFrame;
    Object.defineProperty(window, "scrollY", { value: 700, configurable: true, writable: true });

    try {
      const { rerender } = render(<FloatingCatalogBar totalCount={24} />);

      // 1. Open and close without filter changes -> preserves user scroll position
      fireEvent.click(screen.getByRole("button", { name: /FILTER & SORT/i }));
      fireEvent.click(screen.getByRole("button", { name: /Apply Filters/i }));
      expect(scrollToSpy).not.toHaveBeenCalled();

      // 2. Open, mutate active filter query inside drawer, then Apply Filters -> scrolls up after unlocking
      fireEvent.click(screen.getByRole("button", { name: /FILTER & SORT/i }));
      mockSearchParams = new URLSearchParams("colour=Red");
      rerender(<FloatingCatalogBar totalCount={3} />);
      fireEvent.click(screen.getByRole("button", { name: /Apply Filters/i }));

      expect(document.body.style.overflow).toBe("");
      expect(scrollToSpy).toHaveBeenCalledWith({ top: 120, behavior: "smooth" });
    } finally {
      window.scrollTo = origScrollTo;
      window.requestAnimationFrame = origRaf;
      Object.defineProperty(window, "scrollY", { value: origScrollY, configurable: true, writable: true });
    }
  });
});
