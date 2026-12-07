import { describe, it, expect } from "vitest";
import React from "react";
import { render, screen } from "@testing-library/react";
import { CategoryShowcaseSection } from "../CategoryShowcaseSection";
import { normalizeHomepageLinkUrl, resolveCategoryShowcaseDefaultUrl } from "@store4riders/shared-utils";

describe("CategoryShowcaseSection Component", () => {
  it("renders all 4 showcase categories correctly with canonical destination URLs", () => {
    render(<CategoryShowcaseSection />);

    // Verify all 4 category titles are displayed
    expect(screen.getByText("RIDING BOOTS")).toBeInTheDocument();
    expect(screen.getByText("RIDING PANTS")).toBeInTheDocument();
    expect(screen.getByText("MOTORCYCLE LUGGAGE")).toBeInTheDocument();
    expect(screen.getByText("BIKE ACCESSORIES AND SPARES")).toBeInTheDocument();

    // Verify images are rendered
    expect(screen.getByAltText("RIDING BOOTS")).toBeInTheDocument();
    expect(screen.getByAltText("RIDING PANTS")).toBeInTheDocument();
    expect(screen.getByAltText("MOTORCYCLE LUGGAGE")).toBeInTheDocument();
    expect(screen.getByAltText("BIKE ACCESSORIES AND SPARES")).toBeInTheDocument();

    // Verify guide link and bottom motocross note
    expect(screen.getByRole("link", { name: "chain lubing guide." })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "off-road and motocross gear." })).toBeInTheDocument();

    expect(screen.getByRole("link", { name: "RIDING BOOTS" })).toHaveAttribute(
      "href",
      "/riding-gear/motorcycle-riding-boots"
    );
    expect(screen.getByRole("link", { name: "RIDING PANTS" })).toHaveAttribute(
      "href",
      "/riding-gear/riding-pants"
    );
    expect(screen.getByRole("link", { name: "MOTORCYCLE LUGGAGE" })).toHaveAttribute(
      "href",
      "/motorcycle-bags-bike-luggage"
    );
    const accessoriesCardLink = screen.getByRole("link", { name: "BIKE ACCESSORIES AND SPARES" });
    expect(accessoriesCardLink).toHaveAttribute("href", "/motorcycle-accessories-online");
    const allLinks = screen.getAllByRole("link");
    expect(allLinks.some((link) => link.getAttribute("href") === "/bike-accessories")).toBe(false);
  });

  it("normalizes legacy showcase URLs for riding pants, luggage, boots, and accessories", () => {
    expect(normalizeHomepageLinkUrl("/riding-pants", "/riding-gear/riding-pants")).toBe(
      "/riding-gear/riding-pants"
    );
    expect(normalizeHomepageLinkUrl("/riding-pants.html")).toBe("/riding-gear/riding-pants");
    expect(normalizeHomepageLinkUrl("/luggage")).toBe("/motorcycle-bags-bike-luggage");
    expect(normalizeHomepageLinkUrl("/bike-luggage/")).toBe("/motorcycle-bags-bike-luggage");
    expect(normalizeHomepageLinkUrl("/motorcycle-bags")).toBe("/motorcycle-bags-bike-luggage");
    expect(normalizeHomepageLinkUrl("/riding-gear/riding-boots")).toBe(
      "/riding-gear/motorcycle-riding-boots"
    );
    expect(normalizeHomepageLinkUrl("/bike-accessories")).toBe("/motorcycle-accessories-online");
    expect(normalizeHomepageLinkUrl("", resolveCategoryShowcaseDefaultUrl({ id: "luggage" }))).toBe(
      "/motorcycle-bags-bike-luggage"
    );
    expect(resolveCategoryShowcaseDefaultUrl({ title: "RIDING PANTS" })).toBe(
      "/riding-gear/riding-pants"
    );
  });

  it("strips staging, sslip.io, localhost, and production Store4Riders origins while keeping external links intact", () => {
    expect(
      normalizeHomepageLinkUrl(
        "https://s4r.65.254.81.79.sslip.io/riding-gear/off-road-motocross-riding-gear"
      )
    ).toBe("/riding-gear/off-road-motocross-riding-gear");
    expect(
      normalizeHomepageLinkUrl("https://s4r.65.254.81.79.sslip.io/riding-gear/touring-gear")
    ).toBe("/riding-gear/touring-gear");
    expect(
      normalizeHomepageLinkUrl("https://staging.store4riders.com/riding-gear/touring-gear?sort=newest")
    ).toBe("/riding-gear/touring-gear?sort=newest");
    expect(
      normalizeHomepageLinkUrl("https://www.store4riders.com/riding-gear/riding-boots.html")
    ).toBe("/riding-gear/motorcycle-riding-boots");
    expect(
      normalizeHomepageLinkUrl("http://localhost:3000/riding-gear/off-road-motocross-riding-gear")
    ).toBe("/riding-gear/off-road-motocross-riding-gear");
    expect(normalizeHomepageLinkUrl("https://s4r.65.254.81.79.sslip.io")).toBe("/");
    expect(normalizeHomepageLinkUrl("https://www.instagram.com/store4riders/")).toBe(
      "https://www.instagram.com/store4riders/"
    );
    expect(normalizeHomepageLinkUrl("https://store4riders.com.evil.com/phish")).toBe(
      "https://store4riders.com.evil.com/phish"
    );
  });

  it("renders placeholder text when imageUrl is not provided", () => {
    render(
      <CategoryShowcaseSection
        cards={[
          {
            id: "boots",
            title: "RIDING BOOTS",
            description: "Short biking boots...",
            linkUrl: "/riding-gear/motorcycle-riding-boots",
            placeholderText: "PHOTO: RIDING BOOTS",
          },
        ]}
      />
    );
    expect(screen.getByText("PHOTO: RIDING BOOTS")).toBeInTheDocument();
  });

  it("renders with custom title and subtitle", () => {
    render(
      <CategoryShowcaseSection
        title="RIDER'S ESSENTIAL GEAR"
        subtitle="Curated gear for every rider"
      />
    );

    expect(screen.getByText("RIDER'S ESSENTIAL GEAR")).toBeInTheDocument();
    expect(
      screen.getByText("Curated gear for every rider")
    ).toBeInTheDocument();
  });

  it("renders custom card title, description, badge text, and bottom note", () => {
    render(
      <CategoryShowcaseSection
        title="CUSTOM GEAR HEADING"
        bottomNoteText="Need racing gear? Check "
        bottomNoteLinkText="track day suits."
        bottomNoteLinkUrl="/products?q=racing"
        cards={[
          {
            id: "custom-1",
            title: "TRACK SUITS",
            description: "Full grain 1.3mm leather suits with CE Level 2 protectors.",
            linkUrl: "/riding-gear/suits",
            imageUrl: "https://example.com/suit.jpg",
            placeholderText: "PHOTO: SUIT",
            badgeText: "HOT",
          },
        ]}
      />
    );

    expect(screen.getByText("CUSTOM GEAR HEADING")).toBeInTheDocument();
    expect(screen.getByText("TRACK SUITS")).toBeInTheDocument();
    expect(
      screen.getByText("Full grain 1.3mm leather suits with CE Level 2 protectors.")
    ).toBeInTheDocument();
    expect(screen.getByText("HOT")).toBeInTheDocument();
    expect(screen.getByText("Need racing gear? Check")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "track day suits." })).toBeInTheDocument();
  });
});
