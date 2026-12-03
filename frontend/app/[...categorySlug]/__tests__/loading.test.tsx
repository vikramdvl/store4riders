import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import CategoryOrProductLoading from "../loading";
import { setPendingNavigationPath } from "@/core/utils/navigationTarget";

let mockPathname = "/";

vi.mock("next/navigation", () => ({
  usePathname: () => mockPathname,
}));

vi.mock("../../products/loading", () => ({
  default: () => <div data-testid="products-loading-skeleton">Products Loading</div>,
}));

vi.mock("../../products/[slug]/loading", () => ({
  default: () => <div data-testid="pdp-loading-skeleton">PDP Loading</div>,
}));

describe("CategoryOrProductLoading — No White Flash on Navigation", () => {
  beforeEach(() => {
    mockPathname = "/";
    setPendingNavigationPath(null);
  });

  it("renders ProductsLoading skeleton instead of null when navigating from homepage or non-catchall routes", () => {
    mockPathname = "/";
    setPendingNavigationPath("/riding-gears/helmets");
    render(<CategoryOrProductLoading />);
    expect(screen.getByTestId("products-loading-skeleton")).toBeInTheDocument();
  });

  it("renders ProductDetailLoading skeleton when navigating from a category to a product slug", () => {
    mockPathname = "/riding-gears/helmets";
    setPendingNavigationPath("/shoei-gt-air-3-helmet");
    render(<CategoryOrProductLoading />);
    expect(screen.getByTestId("pdp-loading-skeleton")).toBeInTheDocument();
  });

  it("never returns null even when pathname is /guides and no pending path is set", () => {
    mockPathname = "/guides";
    const { container } = render(<CategoryOrProductLoading />);
    expect(container.firstChild).not.toBeNull();
  });
});
