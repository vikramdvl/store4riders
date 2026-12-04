import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, fireEvent, screen } from "@testing-library/react";
import { CatalogProductCard } from "../CatalogProductCard";
import type { CatalogProduct } from "../../types/catalog.types";

const preloadSpy = vi.fn();

vi.mock("next/image", () => ({
  default: ({
    src,
    alt,
    onError,
    className,
  }: {
    src: string;
    alt: string;
    onError?: () => void;
    className?: string;
  }) => <img src={src} alt={alt} onError={onError} className={className} />,
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    prefetch: _prefetch,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
    prefetch?: boolean;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/products",
}));

vi.mock("../QuickAddModal", () => ({
  QuickAddModal: () => null,
}));

vi.mock("@/core/utils/mediaUrlHelper", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/core/utils/mediaUrlHelper")>();
  return {
    ...actual,
    preloadImageUrls: (...args: Parameters<typeof actual.preloadImageUrls>) => {
      preloadSpy(...args);
      return actual.preloadImageUrls(...args);
    },
  };
});

describe("CatalogProductCard - Color Swatch Switching & Preloading", () => {
  const baseRawUrl =
    "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/b/a/base-black.jpg";
  const redRawUrl =
    "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/r/e/helmet-red.jpg";
  const blueRawUrl =
    "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/b/l/helmet-blue.jpg";

  const product: CatalogProduct = {
    id: "prod-1",
    name: "Rynox Storm Helmet",
    category: "HELMETS",
    priceFormatted: "₹4,999",
    imageUrl: baseRawUrl,
    rating: 4.8,
    productUrl: "/products/rynox-storm-helmet",
    colors: [
      { name: "Matte Black", imageUrl: baseRawUrl, background: "#111111" },
      { name: "Racing Red", imageUrl: redRawUrl, background: "#cc0000" },
      { name: "Cobalt Blue", imageUrl: blueRawUrl, background: "#0044cc" },
    ],
  };

  beforeEach(() => {
    preloadSpy.mockClear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("keeps the same <img> DOM node when switching colors (no unmount flash) and swaps to CDN WebP", () => {
    render(<CatalogProductCard product={product} />);

    const initialImgs = screen.getAllByAltText("Rynox Storm Helmet") as HTMLImageElement[];
    expect(initialImgs.length).toBeGreaterThanOrEqual(1);
    const firstImgBefore = initialImgs[0];

    const redButtons = screen
      .getAllByRole("button")
      .filter((btn) => /Racing Red/i.test(btn.getAttribute("aria-label") || btn.getAttribute("title") || ""));
    expect(redButtons.length).toBeGreaterThanOrEqual(1);

    fireEvent.click(redButtons[0]);

    const imgsAfterClick = screen.getAllByAltText("Rynox Storm Helmet") as HTMLImageElement[];
    expect(imgsAfterClick[0]).toBe(firstImgBefore);
    expect(imgsAfterClick[0].getAttribute("src")).toBe(
      "https://d2zuvpvc0pfkya.cloudfront.net/catalog/product/r/e/helmet-red.webp"
    );
  });

  it("falls back to the clicked color raw URL on CDN WebP error instead of snapping back to base product.imageUrl", () => {
    render(<CatalogProductCard product={product} />);

    const redButtons = screen
      .getAllByRole("button")
      .filter((btn) => /Racing Red/i.test(btn.getAttribute("aria-label") || btn.getAttribute("title") || ""));
    fireEvent.click(redButtons[0]);

    const imgs = screen.getAllByAltText("Rynox Storm Helmet") as HTMLImageElement[];
    expect(imgs[0].getAttribute("src")).toBe(
      "https://d2zuvpvc0pfkya.cloudfront.net/catalog/product/r/e/helmet-red.webp"
    );

    // Trigger WebP 404/error on the active color image: must try clicked color raw URL first
    fireEvent.error(imgs[0]);
    expect(imgs[0].getAttribute("src")).toBe(redRawUrl);

    // If raw color URL fails, fall back to base product imageUrl, then to /no-image.svg
    fireEvent.error(imgs[0]);
    expect(imgs[0].getAttribute("src")).toBe(baseRawUrl);

    fireEvent.error(imgs[0]);
    expect(imgs[0].getAttribute("src")).toBe("/no-image.svg");
  });

  it("preloads color swatch images on desktop hover but skips speculative downloads on mobile touch", () => {
    const { container } = render(<CatalogProductCard product={product} />);
    const cardRoot = container.firstElementChild as HTMLElement;

    // Touch scroll must NOT fire speculative swatch downloads
    fireEvent.touchStart(cardRoot);
    expect(preloadSpy).not.toHaveBeenCalled();

    // Non-hover touch devices must NOT fire speculative downloads on simulated mouseenter
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query === "(hover: hover)" ? false : false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    fireEvent.mouseEnter(cardRoot);
    expect(preloadSpy).not.toHaveBeenCalled();

    // Hover-capable desktop devices preload color swatches quietly
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query === "(hover: hover)",
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    fireEvent.mouseEnter(cardRoot);

    expect(preloadSpy).toHaveBeenCalledTimes(1);
    expect(preloadSpy).toHaveBeenCalledWith([baseRawUrl, redRawUrl, blueRawUrl], {
      convertToCdnWebp: true,
    });

    window.matchMedia = originalMatchMedia;
  });

  it("propagates active catalog color and size filters into the PDP link and updates when another swatch is clicked", () => {
    const filteredProduct: CatalogProduct = {
      ...product,
      rawSlug: "rynox-storm-helmet",
      productUrl: "/rynox-storm-helmet?color=Matte+Black&size=M",
      selectedFilterColor: "Matte Black",
      selectedFilterSize: "M",
    };

    render(<CatalogProductCard product={filteredProduct} />);

    const cardLinks = screen.getAllByRole("link");
    expect(cardLinks[0].getAttribute("href")).toBe("/rynox-storm-helmet?color=Matte+Black&size=M");

    const redButtons = screen
      .getAllByRole("button")
      .filter((btn) => /Racing Red/i.test(btn.getAttribute("aria-label") || btn.getAttribute("title") || ""));
    fireEvent.click(redButtons[0]);

    expect(screen.getAllByRole("link")[0].getAttribute("href")).toBe(
      "/rynox-storm-helmet?color=Racing+Red&size=M"
    );
  });
});
