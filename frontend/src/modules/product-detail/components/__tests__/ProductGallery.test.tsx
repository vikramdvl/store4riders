import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ProductGallery } from "../ProductGallery";
import { ProductImage } from "../../types/product-detail.types";

vi.mock("next/image", () => ({
  default: ({ alt, src, className }: { alt: string; src: string; className?: string }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} className={className} />
  ),
}));

const sampleImages: ProductImage[] = [
  { url: "https://cdn.example.com/img1.jpg", altText: "Front View" },
  { url: "https://cdn.example.com/img2.jpg", altText: "Side View" },
  { url: "https://cdn.example.com/img3.jpg", altText: "Back View" },
];

describe("ProductGallery — Swipe, Thumbnails & Cross-Device Zoom", () => {
  beforeEach(() => {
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

  it("swipes left and right horizontally on touch devices and ignores vertical scroll gestures", () => {
    render(<ProductGallery images={sampleImages} productTitle="SMK Typhoon" />);

    expect(screen.getByText("1 / 3")).toBeInTheDocument();
    const mainViewer = screen.getAllByAltText("Front View")[0].parentElement!;

    // Swipe left -> image 2
    fireEvent.touchStart(mainViewer, { touches: [{ clientX: 250, clientY: 200 }] });
    fireEvent.touchEnd(mainViewer, { changedTouches: [{ clientX: 120, clientY: 210 }] });
    expect(screen.getByText("2 / 3")).toBeInTheDocument();
    expect(screen.getAllByAltText("Side View").length).toBeGreaterThan(1);

    // Vertical scroll gesture (diffY > diffX) -> should NOT swipe
    fireEvent.touchStart(mainViewer, { touches: [{ clientX: 200, clientY: 300 }] });
    fireEvent.touchEnd(mainViewer, { changedTouches: [{ clientX: 140, clientY: 100 }] });
    expect(screen.getByText("2 / 3")).toBeInTheDocument();

    // Swipe right -> back to image 1
    fireEvent.touchStart(mainViewer, { touches: [{ clientX: 120, clientY: 200 }] });
    fireEvent.touchEnd(mainViewer, { changedTouches: [{ clientX: 250, clientY: 205 }] });
    expect(screen.getByText("1 / 3")).toBeInTheDocument();
  });

  it("switches active image when clicking thumbnails", () => {
    render(<ProductGallery images={sampleImages} productTitle="SMK Typhoon" />);

    const thumb3 = screen.getByAltText("Back View").closest("button")!;
    fireEvent.click(thumb3);

    expect(screen.getByText("3 / 3")).toBeInTheDocument();
    expect(thumb3.className).toContain("border-neutral-900");
  });

  it("opens Lightbox Zoom on mobile/tablet, toggles 2x zoom, and unlocks body scroll on close", () => {
    render(<ProductGallery images={sampleImages} productTitle="SMK Typhoon" />);

    fireEvent.click(screen.getByRole("button", { name: "Zoom image" }));
    expect(screen.getByRole("dialog", { name: "Product image zoom viewer" })).toBeInTheDocument();
    expect(document.body.style.overflow).toBe("hidden");

    const zoomedImg = screen.getAllByAltText("Front View").at(-1)!;
    expect(zoomedImg.className).toContain("scale-100");
    fireEvent.click(zoomedImg.parentElement!);
    expect(zoomedImg.className).toContain("scale-[2]");

    // Close via Escape
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Product image zoom viewer" })).not.toBeInTheDocument();
    expect(document.body.style.overflow).toBe("");
  });

  it("activates desktop hover magnifier zoom at >= 1024px", () => {
    window.innerWidth = 1024;
    render(<ProductGallery images={sampleImages} productTitle="SMK Typhoon" />);

    const mainViewer = screen.getAllByAltText("Front View")[0].parentElement!;
    fireEvent.mouseEnter(mainViewer);
    expect(screen.getByAltText("Front View (Zoomed)")).toBeInTheDocument();

    fireEvent.mouseLeave(mainViewer);
    expect(screen.queryByAltText("Front View (Zoomed)")).not.toBeInTheDocument();
  });

  it("preserves the clicked second-color angle image instead of snapping back to the first color", () => {
    const multiColorImages: ProductImage[] = [
      { url: "https://cdn.example.com/helmet-red-1.jpg", altText: "Red Angle 1", detectedColor: "Red" },
      { url: "https://cdn.example.com/helmet-black-1.jpg", altText: "Black Angle 1", detectedColor: "Black" },
      { url: "https://cdn.example.com/helmet-black-2.jpg", altText: "Black Angle 2", detectedColor: "Black" },
    ];
    const colors = [
      { name: "Red", background: "#DC2626", imageUrl: "https://cdn.example.com/helmet-red-1.jpg" },
      { name: "Black", background: "#111111", imageUrl: "https://cdn.example.com/helmet-black-1.jpg" },
    ];

    function Wrapper() {
      const [selectedColor, setSelectedColor] = React.useState("Red");
      const activeVariantImageUrl =
        selectedColor === "Red"
          ? "https://cdn.example.com/helmet-red-1.jpg"
          : "https://cdn.example.com/helmet-black-1.jpg";
      return (
        <ProductGallery
          images={multiColorImages}
          selectedColor={selectedColor}
          activeVariantImageUrl={activeVariantImageUrl}
          colors={colors}
          onColorChange={setSelectedColor}
        />
      );
    }

    render(<Wrapper />);

    // Click Black Angle 2 thumbnail while Red is active
    const blackAngle2Thumb = screen.getByAltText("Black Angle 2").closest("button")!;
    fireEvent.click(blackAngle2Thumb);

    // Main image MUST show Black Angle 2 (not snap back to Red Angle 1 or Black Angle 1)
    const mainImg = screen.getAllByAltText("Black Angle 2")[0] as HTMLImageElement;
    expect(mainImg.src).toContain("helmet-black-2.jpg");
  });

  it("initializes main image and active thumbnail directly to selectedColor on mount (no green/first-image flash)", () => {
    const multiColorImages: ProductImage[] = [
      { url: "https://cdn.example.com/helmet-green-1.jpg", altText: "Green Angle 1", detectedColor: "Green" },
      { url: "https://cdn.example.com/helmet-black-1.jpg", altText: "Black Angle 1", detectedColor: "Black" },
    ];
    const colors = [
      { name: "Green", background: "#16A34A", imageUrl: "https://cdn.example.com/helmet-green-1.jpg" },
      { name: "Black", background: "#111111", imageUrl: "https://cdn.example.com/helmet-black-1.jpg" },
    ];

    render(
      <ProductGallery
        images={multiColorImages}
        selectedColor="Black"
        colors={colors}
        productTitle="Axor Helmet"
      />
    );

    expect(screen.getByText("2 / 2")).toBeInTheDocument();
    const mainImg = screen.getAllByAltText("Black Angle 1")[0] as HTMLImageElement;
    expect(mainImg.src).toContain("helmet-black-1.jpg");
    const blackThumbBtn = screen.getAllByAltText("Black Angle 1").at(-1)!.closest("button")!;
    expect(blackThumbBtn.className).toContain("border-neutral-900");
  });

  it("falls back broken gallery thumbnails cleanly to /no-image.svg without looping", () => {
    const brokenImages: ProductImage[] = [
      { url: "https://cdn.example.com/test-black.webp", altText: "Test Edge - Black" },
      { url: "https://cdn.example.com/test-red.webp", altText: "Test Edge - Red" },
    ];

    render(<ProductGallery images={brokenImages} productTitle="Test Edge Jacket Multi-Row" />);

    const blackThumbImg = screen.getAllByAltText("Test Edge - Black").at(-1) as HTMLImageElement;
    const redThumbImg = screen.getByAltText("Test Edge - Red") as HTMLImageElement;

    fireEvent.error(blackThumbImg);
    fireEvent.error(redThumbImg);

    expect(blackThumbImg.getAttribute("src")).toBe("/no-image.svg");
    expect(redThumbImg.getAttribute("src")).toBe("/no-image.svg");
  });

  it("renders external vendor CloudFront images verbatim without rewriting to store4riders CDN", () => {
    const vendorUrl =
      "https://d32yu5nuptb5qv.cloudfront.net/products/SCX-1/original/product_1752415144_7809344.webp";
    const s3Url =
      "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/m/a/maddog_scout-x_auxiliary_lights_1__1.jpg";
    const mixedImages: ProductImage[] = [
      { url: vendorUrl, altText: "MadDog Scout X Hero" },
      { url: s3Url, altText: "MadDog Scout X Angle 2" },
    ];

    render(<ProductGallery images={mixedImages} productTitle="MadDog Scout X Auxiliary light set" />);

    const heroAndThumb = screen.getAllByAltText("MadDog Scout X Hero") as HTMLImageElement[];
    expect(heroAndThumb.length).toBeGreaterThanOrEqual(2);
    expect(heroAndThumb[0].getAttribute("src")).toBe(vendorUrl);
    expect(heroAndThumb[1].getAttribute("src")).toBe(vendorUrl);

    const angle2Thumb = screen.getByAltText("MadDog Scout X Angle 2") as HTMLImageElement;
    expect(angle2Thumb.getAttribute("src")).toBe(
      "https://d2zuvpvc0pfkya.cloudfront.net/catalog/product/m/a/maddog_scout-x_auxiliary_lights_1__1.webp?v=2"
    );
  });
});
