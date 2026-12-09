import { describe, it, expect, vi } from "vitest";
import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { CATEGORY_SPEC_DEFINITIONS } from "@store4riders/shared-utils";
import { DetailAndReviews } from "../DetailAndReviews";

// Mock next/navigation
vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
  }),
}));

// Mock WriteReviewModal
vi.mock("../WriteReviewModal", () => ({
  WriteReviewModal: () => <div data-testid="mock-write-review-modal" />,
}));

// Mock AllReviewsModal
vi.mock("../AllReviewsModal", () => ({
  AllReviewsModal: () => <div data-testid="mock-all-reviews-modal" />,
}));

describe("DetailAndReviews Component — Category Specifications & Attributes Template", () => {
  it("renders description and does NOT show specifications table if template/specifications are missing", () => {
    render(
      <DetailAndReviews
        fullDescription="<p>Test description for helmet</p>"
        reviews={[]}
        productName="MT Blade 2"
      />
    );

    expect(screen.getByText(/Test description for helmet/i)).toBeInTheDocument();
    expect(screen.queryByText(/Technical Specifications & Standards/i)).not.toBeInTheDocument();
  });

  it("renders specifications strictly from Category Specifications & Attributes Template and excludes unconfigured raw keys", () => {
    const attributes = {
      material: "High-Impact Polycarbonate",
      certification: "ECE 22.06 & ISI",
      pinlock_ready: "Pinlock 70 MaxVision Ready",
      closure_type: "Double D-Ring",
      suitable_for_tank: "No", // Unconfigured key — must NOT be auto-generated
      ship_cost: "250",
      attribute_set_code: "Helmets",
    };

    render(
      <DetailAndReviews
        fullDescription="<p>Full face helmet description</p>"
        reviews={[]}
        productName="MT Blade 2"
        attributes={attributes}
        specTemplate={CATEGORY_SPEC_DEFINITIONS.Helmets.fields}
      />
    );

    expect(screen.getByText(/Technical Specifications & Standards/i)).toBeInTheDocument();

    // Template labels from Helmets Category Specifications & Attributes Template
    expect(screen.getByText("Shell Material")).toBeInTheDocument();
    expect(screen.getByText("High-Impact Polycarbonate")).toBeInTheDocument();

    expect(screen.getByText("Safety Certification")).toBeInTheDocument();
    expect(screen.getByText("ECE 22.06 & ISI")).toBeInTheDocument();

    expect(screen.getByText("Pinlock Anti-Fog Ready")).toBeInTheDocument();
    expect(screen.getByText("Pinlock 70 MaxVision Ready")).toBeInTheDocument();

    expect(screen.getByText("Chin Strap Fastening")).toBeInTheDocument();
    expect(screen.getByText("Double D-Ring")).toBeInTheDocument();

    expect(screen.getAllByText("Core Spec").length).toBeGreaterThanOrEqual(1);

    // Unconfigured & ignored keys must NOT appear
    expect(screen.queryByText(/Suitable For Tank/i)).not.toBeInTheDocument();
    expect(screen.queryByText("250")).not.toBeInTheDocument();
    expect(screen.queryByText("Helmets")).not.toBeInTheDocument();
  });

  it("renders backend-resolved specifications from custom category template labels (e.g. Dry Bag luggage)", () => {
    const specifications = [
      { key: "magnetic_non_magnetic", label: "Mounting System", value: "Non Magnetic", isHighlight: false },
      { key: "convertible_in_backpack", label: "Backpack / Shoulder Conversion", value: "No", isHighlight: false },
    ];

    render(
      <DetailAndReviews
        fullDescription="<p>Rynox Expedition Dry Bag 2</p>"
        reviews={[]}
        productName="Rynox Expedition Dry Bag 2"
        specifications={specifications}
        attributes={{
          suitable_for_tank: "No",
          magnetic_non_magnetic: "Non Magnetic",
          convertible_in_backpack: "No",
        }}
      />
    );

    expect(screen.getByText("Mounting System")).toBeInTheDocument();
    expect(screen.getByText("Non Magnetic")).toBeInTheDocument();
    expect(screen.getByText("Backpack / Shoulder Conversion")).toBeInTheDocument();
    expect(screen.getByText("No")).toBeInTheDocument();

    // Verify semantic table markup is used for mobile/desktop presentation
    const table = screen.getByRole("table", { name: /Technical Specifications & Standards/i });
    expect(table).toBeInTheDocument();

    // Raw unconfigured attributes must not leak
    expect(screen.queryByText(/Suitable For Tank/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Magnetic Non Magnetic/i)).not.toBeInTheDocument();
  });

  it("strictly filters out legacy Magento junk (Condition, mangled keys, HTML size charts)", () => {
    const legacyJunkAttributes = {
      Condition: "New",
      '|"Unisex",Brand': "SMK Helmets",
      "Size Chart 01": "<p><strong>SMK Size Chart:</strong></p><table><tbody><tr><td>M</td></tr></tbody></table>",
    };

    render(
      <DetailAndReviews
        fullDescription="<p>Full face helmet description</p>"
        reviews={[]}
        productName="SMK Gullwing"
        attributes={legacyJunkAttributes}
        specTemplate={CATEGORY_SPEC_DEFINITIONS.Helmets.fields}
      />
    );

    expect(screen.queryByText(/Technical Specifications & Standards/i)).not.toBeInTheDocument();
    expect(screen.queryByText("New")).not.toBeInTheDocument();
    expect(screen.queryByText(/SMK Size Chart/i)).not.toBeInTheDocument();
  });

  it("does NOT auto-generate specifications by scraping description bullet points when template fields have no values", () => {
    const descriptionWithSpecs = `
      <p>SMK Gullwing Modular Helmet</p>
      <ul>
        <li>External Shell: Aerodynamic Energy Impact Resistant Thermoplastic (EIRT)</li>
        <li>Homologation: Double ECE 22.05 (P/J) homologation</li>
      </ul>
    `;

    render(
      <DetailAndReviews
        fullDescription={descriptionWithSpecs}
        reviews={[]}
        productName="SMK Gullwing"
        attributes={{ Condition: "New" }}
        specTemplate={CATEGORY_SPEC_DEFINITIONS.Helmets.fields}
      />
    );

    // Description renders above, but no Technical Specifications & Standards table is auto-generated
    expect(screen.getByText(/SMK Gullwing Modular Helmet/i)).toBeInTheDocument();
    expect(screen.queryByText(/Technical Specifications & Standards/i)).not.toBeInTheDocument();
  });

  it("resolves and displays fullDescription images with valid AWS S3 URLs", () => {
    const descriptionWithImages = `
      <p>Rynox Jacket Features</p>
      <img src="{{media url=&quot;wysiwyg/Rynox product description photos/Rynox Urban X riding jacket Powertector Air-Tec Chest Protection.jpg&quot;}}" alt="Chest Protection" />
      <img src="https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/wysiwyg/smk-twister-specification.JPG" alt="Twister Specs" />
      <img src="https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/axor-apex-turbine-security.jpg" alt="Axor Security" />
    `;

    const { container } = render(
      <DetailAndReviews
        fullDescription={descriptionWithImages}
        reviews={[]}
        productName="Rynox Urban X"
      />
    );

    const images = container.querySelectorAll("img");
    expect(images.length).toBe(3);

    expect(images[0].getAttribute("src")).toBe(
      "https://store4riders.s3.ap-south-2.amazonaws.com/wysiwyg/Rynox%20product%20description%20photos/Rynox%20Urban%20X%20riding%20jacket%20Powertector%20Air-Tec%20Chest%20Protection.jpg"
    );
    expect(images[1].getAttribute("src")).toBe(
      "https://store4riders.s3.ap-south-2.amazonaws.com/wysiwyg/smk-twister-specification.JPG"
    );
    expect(images[2].getAttribute("src")).toBe(
      "https://store4riders.s3.ap-south-2.amazonaws.com/wysiwyg/axor-apex-turbine-security.jpg"
    );
  });

  it("expands and collapses long descriptions and long customer reviews cleanly", () => {
    const longDesc = `<p>${"High-impact polycarbonate touring helmet shell. ".repeat(15)}</p>`;
    const longReviewText =
      "Completed a 1,200 km Ladakh ride in heavy rain and crosswinds; zero visor fogging, snug cheek pads, and super quiet aerodynamics even at highway speeds.";

    render(
      <DetailAndReviews
        fullDescription={longDesc}
        reviews={[
          {
            id: "rev-1",
            author: "Aarav",
            rating: 5,
            date: "2026-11-10",
            text: longReviewText,
            isVerified: true,
          },
        ]}
        productName="MT Blade 2"
      />
    );

    const viewMoreBtn = screen.getByRole("button", { name: /view more/i });
    expect(viewMoreBtn.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(viewMoreBtn);

    const viewLessBtn = screen.getByRole("button", { name: /view less/i });
    expect(viewLessBtn.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(viewLessBtn);
    expect(screen.getByRole("button", { name: /view more/i })).toBeInTheDocument();

    const readMoreBtn = screen.getByRole("button", { name: /read more/i });
    expect(readMoreBtn.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(readMoreBtn);

    const showLessBtn = screen.getByRole("button", { name: /show less/i });
    expect(showLessBtn.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(showLessBtn);
    expect(screen.getByRole("button", { name: /read more/i })).toBeInTheDocument();
  });

  it("preserves FAQs embedded inside description HTML and renders customSpecs first without duplicating", () => {
    render(
      <DetailAndReviews
        fullDescription="<p>Waterproof riding bag with 1 year manufacturer warranty.</p><h3>Frequently Asked Questions</h3><p><strong>Q1. Is it waterproof?</strong><br/>Yes, 100% stormproof seams.</p>"
        reviews={[]}
        productName="Rynox Dry Bag"
        attributes={{ country_of_origin: "India", warranty: "1 Year Brand Warranty" }}
        specTemplate={CATEGORY_SPEC_DEFINITIONS.Default.fields}
        customSpecs={[
          { label: "Warranty", value: "2 Years Official Warranty" },
          { label: "Capacity", value: "15 Liters" },
        ]}
      />
    );

    // Custom specs appear inside Technical Specifications & Standards with no duplicate Warranty (row[0] is thead)
    const specTable = screen.getByRole("table", { name: /Technical Specifications & Standards/i });
    const specRows = screen.getAllByRole("row");
    expect(specRows[1]).toHaveTextContent("Warranty");
    expect(specRows[1]).toHaveTextContent("2 Years Official Warranty");
    expect(specRows[2]).toHaveTextContent("Capacity");
    expect(specTable).not.toHaveTextContent("1 Year Brand Warranty");

    // FAQs embedded in product description HTML are preserved without any separate FAQ box
    expect(screen.getByText(/Frequently Asked Questions/i)).toBeInTheDocument();
    expect(screen.getByText(/Yes, 100% stormproof seams\./i)).toBeInTheDocument();
  });

  it("renders serverFullDescription directly and demotes description H1 to H2", () => {
    const serverNode = <div data-testid="server-full-desc">Server rendered Bluetooth intercom specs</div>;

    const { container, rerender } = render(
      <DetailAndReviews
        fullDescription="Server rendered Bluetooth intercom specs"
        serverFullDescription={serverNode}
        reviews={[]}
        productName="BluArmor C10"
      />
    );

    expect(screen.getByTestId("server-full-desc")).toBeInTheDocument();

    rerender(
      <DetailAndReviews
        fullDescription="<h1>BluArmor C10</h1><p>Intercom details</p>"
        reviews={[]}
        productName="BluArmor C10"
      />
    );

    expect(container.querySelectorAll("h1")).toHaveLength(0);
    expect(container.querySelector(".magento-layout h2")?.textContent).toBe("BluArmor C10");
  });
});
