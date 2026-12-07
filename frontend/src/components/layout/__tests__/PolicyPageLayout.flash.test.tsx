import React from "react";
import { render, screen, within } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { PolicyPageLayout } from "../PolicyPageLayout";

const mockUsePublicSettings = vi.fn();

vi.mock("next/navigation", () => ({
  usePathname: () => "/about-us-store4riders",
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("@/core/hooks/usePaymentSettings", () => ({
  usePublicSettings: () => mockUsePublicSettings(),
}));

vi.mock("@/modules/homepage/components/TopBanner", () => ({
  TopBanner: () => <div>TopBanner</div>,
}));

vi.mock("@/modules/homepage/components/Navbar", () => ({
  Navbar: () => <div>Navbar</div>,
}));

vi.mock("@/modules/homepage/components/Footer", () => ({
  Footer: () => <div>Footer</div>,
}));

describe("Regression: PolicyPageLayout Zero-Flash Skeleton", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders loading skeleton while settings are loading (prevents fallback flash)", () => {
    mockUsePublicSettings.mockReturnValue({ data: undefined, isLoading: true });

    render(
      <PolicyPageLayout
        title="Fallback Title"
        subtitle="Fallback Subtitle"
        badge="Fallback Badge"
        lastUpdated="Oct 2026"
        currentSlug="/about-us-store4riders"
      >
        <p>Fallback Body Content</p>
      </PolicyPageLayout>
    );

    expect(screen.getByLabelText("Loading policy content")).toBeInTheDocument();
    expect(screen.queryByText("Fallback Title")).not.toBeInTheDocument();
    expect(screen.queryByText("Fallback Body Content")).not.toBeInTheDocument();
    expect(screen.queryByText("Fallback Subtitle")).not.toBeInTheDocument();
  });

  it("renders Admin custom policy content once loaded", () => {
    mockUsePublicSettings.mockReturnValue({
      isLoading: false,
      data: {
        policyPages: [
          {
            slug: "about-us-store4riders",
            title: "Admin Custom About",
            subtitle: "Admin Custom Subtitle",
            contentHtml: "<p>Admin Saved Story</p>",
            isActive: true,
          },
        ],
      },
    });

    render(
      <PolicyPageLayout
        title="Fallback Title"
        subtitle="Fallback Subtitle"
        badge="Fallback Badge"
        lastUpdated="Oct 2026"
        currentSlug="/about-us-store4riders"
      >
        <p>Fallback Body Content</p>
      </PolicyPageLayout>
    );

    expect(screen.getByRole("heading", { name: "Admin Custom About" })).toBeInTheDocument();
    expect(screen.getByText("Admin Saved Story")).toBeInTheDocument();
    expect(screen.queryByText("Fallback Body Content")).not.toBeInTheDocument();
  });

  it("renders clickable Breadcrumb without duplicate middle link on Store Policies hub and with Store Policies link on sub-policies", () => {
    mockUsePublicSettings.mockReturnValue({ isLoading: false, data: { policyPages: [] } });

    const { rerender } = render(
      <PolicyPageLayout
        title="Store Policies & Customer Guide"
        currentSlug="/store4riders-store-policies"
      >
        <p>Hub Content</p>
      </PolicyPageLayout>
    );

    let nav = screen.getByRole("navigation", { name: /Breadcrumb/i });
    expect(within(nav).getByRole("link", { name: "Home" })).toHaveAttribute("href", "/");
    expect(within(nav).queryByRole("link", { name: /Store Policies|Support & Policies/i })).not.toBeInTheDocument();
    expect(within(nav).getByText("Store Policies & Customer Guide")).toHaveAttribute("aria-current", "page");

    rerender(
      <PolicyPageLayout
        title="Shipping & Delivery Policy"
        currentSlug="/shipping-policies-store4riders"
      >
        <p>Shipping Content</p>
      </PolicyPageLayout>
    );

    nav = screen.getByRole("navigation", { name: /Breadcrumb/i });
    expect(within(nav).getByRole("link", { name: "Home" })).toHaveAttribute("href", "/");
    expect(within(nav).getByRole("link", { name: "Store Policies" })).toHaveAttribute(
      "href",
      "/store4riders-store-policies"
    );
    expect(within(nav).getByText("Shipping & Delivery Policy")).toHaveAttribute("aria-current", "page");
  });
});
