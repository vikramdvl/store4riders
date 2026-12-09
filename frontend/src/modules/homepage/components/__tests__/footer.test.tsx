import { describe, it, expect, vi } from "vitest";
import React from "react";
import { render, screen } from "@testing-library/react";
import { Footer } from "../Footer";

let mockPublicSettingsData: Record<string, unknown> = {
  footerConfig: {
    column1Title: "EXCHANGE & REPLACEMENTS",
    column2Title: "SUPPORT AND SERVICES",
    column3Title: "POLICIES & LEGAL",
    column4Title: "ABOUT US",
  },
};

vi.mock("@/core/hooks/usePaymentSettings", () => ({
  usePublicSettings: () => ({
    data: mockPublicSettingsData,
  }),
}));

describe("Footer Component Navigation Architecture", () => {
  it("renders distinct tabs for About Us, Exchange, Policies, and Support", () => {
    render(<Footer />);

    // Verify all 4 tab headings exist
    expect(screen.getByText("ABOUT US")).toBeInTheDocument();
    expect(screen.getByText("EXCHANGE & REPLACEMENTS")).toBeInTheDocument();
    expect(screen.getByText("POLICIES & LEGAL")).toBeInTheDocument();
    expect(screen.getByText("SUPPORT AND SERVICES")).toBeInTheDocument();

    // Verify About Us and Contact Us are rendered
    expect(screen.getByRole("link", { name: "About us" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Contact Us" })).toBeInTheDocument();

    // Verify Policy links are rendered
    expect(screen.getByRole("link", { name: "Conditions of Sale & Use" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Privacy and Cookie Policy" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Legal" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Store Policies" })).toBeInTheDocument();

    // Verify Exchange links are rendered
    expect(screen.getByRole("link", { name: "Exchange & Replacements" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Warranty" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Shipping Policies" })).toBeInTheDocument();

    // Verify Support links are rendered
    expect(screen.getByRole("link", { name: "Your Account" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Rider Assist" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Cash on Delivery" })).toBeInTheDocument();
  });

  it("renders Contact Us phone as a clickable tel link on one line without breaking", () => {
    mockPublicSettingsData = {
      footerConfig: {
        showContact: true,
        contactPhone: "+91 7263007788",
        contactEmail: "contact@store4riders.com",
      },
    };

    render(<Footer />);

    const contactLink = screen.getByRole("link", { name: /Contact Us:/i });
    expect(contactLink).toBeInTheDocument();
    expect(contactLink).toHaveAttribute("href", "tel:+917263007788");
    expect(contactLink).toHaveClass("whitespace-nowrap");
    expect(contactLink).toHaveTextContent("+91 7263007788");

    const emailLink = screen.getByRole("link", { name: /Email:/i });
    expect(emailLink).toBeInTheDocument();
    expect(emailLink).toHaveAttribute("href", "mailto:contact@store4riders.com");
    expect(emailLink).toHaveClass("whitespace-nowrap");
  });

  it("renders admin-edited footer copy, custom links, openInNewTab attributes, and removes deleted links", () => {
    const year = new Date().getFullYear().toString();
    mockPublicSettingsData = {
      footerConfig: {
        aboutText: "Custom Store4Riders Bio",
        showContact: true,
        contactPhone: "+91 8888877777",
        contactEmail: "care@store4riders.com",
        contactAddress: "FC Road, Pune",
        showSocialLinks: true,
        column1Title: "CUSTOM EXCHANGE",
        column1Links: [
          { label: "Only One Return Link", url: "/returns-replacements-store4riders", openInNewTab: false },
        ],
        column2Title: "CUSTOM SUPPORT",
        column2Links: [
          { label: "External Helpdesk", url: "https://help.store4riders.com", openInNewTab: true },
        ],
        column3Title: "CUSTOM POLICIES",
        column3Links: [
          { label: "Custom Privacy", url: "/privacy-policy-cookie-restriction-mode", openInNewTab: false },
        ],
        column4Title: "CUSTOM ABOUT",
        column4Links: [
          { label: "Our Story", url: "/about-us-store4riders", openInNewTab: false },
        ],
        newsletterTitle: "JOIN THE RIDE",
        newsletterSubtitle: "Weekly gear drops.",
        newsletterPlaceholder: "you@example.com",
        copyrightText: "© {year} Custom MotoHive",
        bottomLinks: [
          { label: "Custom Bottom Link", url: "/legal-stuff", openInNewTab: true },
        ],
      },
    };

    render(<Footer />);

    expect(screen.getByText("Custom Store4Riders Bio")).toBeInTheDocument();
    expect(screen.getByText("FC Road, Pune")).toBeInTheDocument();
    expect(screen.getByText("CUSTOM EXCHANGE")).toBeInTheDocument();
    expect(screen.getByText("CUSTOM SUPPORT")).toBeInTheDocument();
    expect(screen.getByText("CUSTOM POLICIES")).toBeInTheDocument();
    expect(screen.getByText("CUSTOM ABOUT")).toBeInTheDocument();

    // Deleted default links should not appear when custom non-empty links exist
    expect(screen.queryByRole("link", { name: "Warranty" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Only One Return Link" })).toBeInTheDocument();

    const externalLink = screen.getByRole("link", { name: "External Helpdesk" });
    expect(externalLink).toHaveAttribute("target", "_blank");
    expect(externalLink).toHaveAttribute("rel", "noopener noreferrer");

    expect(screen.getByText("JOIN THE RIDE")).toBeInTheDocument();
    expect(screen.getByText("Weekly gear drops.")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("you@example.com")).toBeInTheDocument();
    expect(screen.getByText(`© ${year} Custom MotoHive`)).toBeInTheDocument();

    const bottomLink = screen.getByRole("link", { name: "Custom Bottom Link" });
    expect(bottomLink).toHaveAttribute("href", "/legal-stuff");
    expect(bottomLink).toHaveAttribute("target", "_blank");
    expect(bottomLink).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("does NOT revert to default links when admin deletes all links in a column or bottomLinks", () => {
    mockPublicSettingsData = {
      footerConfig: {
        column1Title: "EXCHANGE & REPLACEMENTS",
        column1Links: [],
        column2Title: "SUPPORT AND SERVICES",
        column2Links: [],
        column3Title: "POLICIES & LEGAL",
        column3Links: [],
        column4Title: "ABOUT US",
        column4Links: [],
        bottomLinks: [],
      },
    };

    render(<Footer />);

    expect(screen.queryByRole("link", { name: "Warranty" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "About us" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Privacy Policy" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Rider Assist" })).not.toBeInTheDocument();
  });

  it("hides contact and social sections when showContact=false and showSocialLinks=false", () => {
    mockPublicSettingsData = {
      footerConfig: {
        showContact: false,
        contactPhone: "+91 7263007788",
        contactEmail: "hidden@store4riders.com",
        showSocialLinks: false,
      },
    };

    render(<Footer />);

    expect(screen.queryByRole("link", { name: /Contact Us:/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Email:/i })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Instagram")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Facebook")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("YouTube")).not.toBeInTheDocument();
  });
});
