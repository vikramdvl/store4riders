import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";

const mockRouterPush = vi.fn();
const mockToastError = vi.fn();
const mockToastSuccess = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockRouterPush }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("next/image", () => ({
  default: ({ fill: _fill, unoptimized: _unoptimized, priority: _priority, ...props }: any) => (
    <img {...props} alt={props.alt || ""} />
  ),
}));

vi.mock("sonner", () => ({
  toast: {
    error: (...args: any[]) => mockToastError(...args),
    success: (...args: any[]) => mockToastSuccess(...args),
  },
}));

vi.mock("@/core/hooks/usePaymentSettings", () => ({
  usePublicSettings: () => ({ data: { googleRating: 4.8, googleReviewCount: 1200 } }),
}));

vi.mock("@/stores/useCartStore", () => ({
  useCartStore: (selector: any) => selector({ items: [], addItem: vi.fn() }),
}));

vi.mock("@/stores/useUIStore", () => ({
  useUIStore: (selector: any) =>
    selector({
      isMobileMenuOpen: false,
      setIsBottomModalOpen: vi.fn(),
      setIsPDP: vi.fn(),
      setCurrentProductName: vi.fn(),
    }),
}));

vi.mock("../SizeChartModal", () => ({
  SizeChartModal: () => null,
}));

// Lightweight mocks for dynamic imports in product-detail/index.tsx so resolveProductInitialSize imports cleanly
vi.mock("../CompleteKitSlider", () => ({ CompleteKitSlider: () => null }));
vi.mock("../StoreReviews", () => ({ StoreReviews: () => null }));
vi.mock("../DetailAndReviews", () => ({ DetailAndReviews: () => null, CustomerReviews: () => null }));
vi.mock("../UpSellProducts", () => ({ UpSellProducts: () => null }));

import { StickyFooterBar } from "../StickyFooterBar";
import {
  resolveProductInitialSize,
  resolveProductInitialColor,
  getDisabledColorsForSize,
  getDisabledSizesForColor,
} from "../../index";
import { inferRichColorFromUrl } from "../ProductDetailPageModule";

describe("PDP Size Selection & Flipkart-Style Validation Popup", () => {
  const sampleProduct = {
    name: "Axor Apex Hunter Helmet",
    sizes: ["S", "M", "L", "XL"],
    colors: [
      { name: "Red", background: "#DC2626" },
      { name: "Black", background: "#111111" },
    ],
    rawVariants: [
      { sku: "RD-S", stock: 3, attributes: { color: "Red", size: "S" } },
      { sku: "RD-M", stock: 0, attributes: { color: "Red", size: "M" } },
      { sku: "BK-S", stock: 4, attributes: { color: "Black", size: "S" } },
      { sku: "BK-M", stock: 6, attributes: { color: "Black", size: "M" } },
      { sku: "BK-L", stock: 2, attributes: { color: "Black", size: "L" } },
      { sku: "BK-XL", stock: 1, attributes: { color: "Black", size: "XL" } },
    ],
    allowBackorders: false,
    stockStatus: 1,
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("resolveProductInitialSize & resolveProductInitialColor", () => {
    it("leaves size unselected by default when multiple sizes exist and no size filter was applied", () => {
      expect(resolveProductInitialSize(sampleProduct, "Black", null)).toBe("");
    });

    it("leaves color unselected by default when multiple colors exist and no color or size filter was applied", () => {
      expect(resolveProductInitialColor(sampleProduct, null, null)).toBe("");
    });

    it("auto-selects color when product strictly has a single color option", () => {
      const singleColorProduct = {
        ...sampleProduct,
        colors: [{ name: "Matte Black", background: "#111111" }],
      };
      expect(resolveProductInitialColor(singleColorProduct, null, null)).toBe("Matte Black");
    });

    it("pre-selects matching filtered size (case-insensitive) when available in stock", () => {
      expect(resolveProductInitialSize(sampleProduct, "Black", "m")).toBe("M");
    });

    it("selects a color that has the filtered size in stock when no color filter was specified", () => {
      const productWithThumbOnRed = {
        ...sampleProduct,
        thumbnail: "https://example.com/red.jpg",
        images: [{ url: "https://example.com/red.jpg", altText: "Axor Apex Hunter - Red" }],
      };
      expect(resolveProductInitialColor(productWithThumbOnRed, null, "M")).toBe("Black");
    });

    it("does not select an out-of-stock filtered size for the chosen color", () => {
      expect(resolveProductInitialSize(sampleProduct, "Red", "M")).toBe("");
    });

    it("auto-selects when a product strictly has a single size option", () => {
      const singleSizeProduct = {
        ...sampleProduct,
        sizes: ["Free Size"],
        rawVariants: [{ sku: "FS", stock: 5, attributes: { color: "Black", size: "Free Size" } }],
      };
      expect(resolveProductInitialSize(singleSizeProduct, "Black", null)).toBe("Free Size");
    });

    it("preserves multi-word and finish-specific variant color names without corrupting them into generic colors", () => {
      expect(
        inferRichColorFromUrl(
          "https://cdn.example.com/axor-apex-marvel-spider-man-edition-full-face-helmet-with-spoiler-matt-black-white--_1_.jpg",
          "Matt Black White"
        )
      ).toBe("Matt Black White");

      expect(
        inferRichColorFromUrl(
          "https://cdn.example.com/axor-apex-marvel-spider-man-edition-full-face-helmet-with-spoiler-black-white-_8__1.jpg",
          "Black/White"
        )
      ).toBe("Black/White");
    });
  });

  describe("StickyFooterBar Validation & Size Popup", () => {
    it("blocks Add to Cart and opens size popup with product details when size is unselected", () => {
      const onAddToCart = vi.fn().mockReturnValue(true);
      const onSizeChange = vi.fn();

      const { rerender } = render(
        <StickyFooterBar
          productName="Axor Apex Hunter Helmet"
          productImage="https://example.com/helmet.jpg"
          priceFormatted="₹4,999"
          colors={[{ name: "Black", background: "#111111" }]}
          sizes={["S", "M", "L", "XL"]}
          selectedColor="Black"
          selectedSize=""
          onSizeChange={onSizeChange}
          onAddToCart={onAddToCart}
        />
      );

      // Mobile size button shows Select instead of auto-selecting S
      expect(screen.getByText("Select")).toBeTruthy();

      // Click Add to Cart without choosing a size
      const addButtons = screen.getAllByRole("button", { name: /add to cart/i });
      fireEvent.click(addButtons[addButtons.length - 1]);

      expect(onAddToCart).not.toHaveBeenCalled();
      expect(mockToastError).toHaveBeenCalledTimes(1);

      // Popup dialog opens showing product name, price, validation banner, and size options
      const dialog = screen.getByRole("dialog");
      expect(dialog).toBeTruthy();
      expect(dialog.textContent).toContain("Axor Apex Hunter Helmet");
      expect(dialog.textContent).toContain("₹4,999");
      expect(dialog.textContent).toContain("Please select a size to add this item to your cart.");

      // Pick size M inside the dialog
      const sizeMButton = Array.from(dialog.querySelectorAll("button")).find(
        (btn) => btn.textContent?.trim() === "M"
      );
      expect(sizeMButton).toBeTruthy();
      fireEvent.click(sizeMButton!);
      expect(onSizeChange).toHaveBeenCalledWith("M");

      // Re-render with updated selectedSize="M" from parent state
      rerender(
        <StickyFooterBar
          productName="Axor Apex Hunter Helmet"
          productImage="https://example.com/helmet.jpg"
          priceFormatted="₹4,999"
          colors={[{ name: "Black", background: "#111111" }]}
          sizes={["S", "M", "L", "XL"]}
          selectedColor="Black"
          selectedSize="M"
          onSizeChange={onSizeChange}
          onAddToCart={onAddToCart}
        />
      );

      // Click Add to Cart inside popup now that M is selected
      const dialogAddBtn = Array.from(screen.getByRole("dialog").querySelectorAll("button")).find((btn) =>
        /add to cart/i.test(btn.textContent || "")
      );
      expect(dialogAddBtn).toBeTruthy();
      fireEvent.click(dialogAddBtn!);

      expect(onAddToCart).toHaveBeenCalledWith("Black", "M", 1);
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("adds directly to cart when size M is already selected (e.g. from filter)", () => {
      const onAddToCart = vi.fn().mockReturnValue(true);

      render(
        <StickyFooterBar
          productName="Axor Apex Hunter Helmet"
          priceFormatted="₹4,999"
          colors={[{ name: "Black", background: "#111111" }]}
          sizes={["S", "M", "L"]}
          selectedColor="Black"
          selectedSize="M"
          onAddToCart={onAddToCart}
        />
      );

      const addButtons = screen.getAllByRole("button", { name: /add to cart/i });
      fireEvent.click(addButtons[0]);

      expect(onAddToCart).toHaveBeenCalledWith("Black", "M", 1);
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("adds directly to cart for products with no sizes", () => {
      const onAddToCart = vi.fn().mockReturnValue(true);

      render(
        <StickyFooterBar
          productName="Motul Chain Lube"
          priceFormatted="₹650"
          colors={[]}
          sizes={[]}
          selectedColor=""
          selectedSize=""
          onAddToCart={onAddToCart}
        />
      );

      const addButtons = screen.getAllByRole("button", { name: /add to cart/i });
      fireEvent.click(addButtons[0]);

      expect(onAddToCart).toHaveBeenCalledWith("", "", 1);
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("disables Add to Cart with RESTOCKING SOON when all sizes are out of stock", () => {
      render(
        <StickyFooterBar
          productName="Axor Apex Hunter Helmet"
          priceFormatted="₹4,999"
          colors={[{ name: "Black", background: "#111111" }]}
          sizes={["S", "M"]}
          disabledSizes={["S", "M"]}
          selectedColor="Black"
          selectedSize=""
          onAddToCart={vi.fn()}
        />
      );

      const restockButtons = screen.getAllByRole("button", { name: /restocking soon/i });
      expect(restockButtons.length).toBeGreaterThan(0);
      expect((restockButtons[0] as HTMLButtonElement).disabled).toBe(true);
    });
    it("blocks Add to Cart and triggers error toast when color is unselected on a multi-color product", () => {
      const onAddToCart = vi.fn().mockReturnValue(true);

      render(
        <StickyFooterBar
          productName="Axor Apex Hunter Helmet"
          priceFormatted="₹4,999"
          colors={[
            { name: "Black", background: "#111111" },
            { name: "White", background: "#FFFFFF" },
          ]}
          sizes={["M"]}
          selectedColor=""
          selectedSize="M"
          onAddToCart={onAddToCart}
        />
      );

      const addButtons = screen.getAllByRole("button", { name: /add to cart/i });
      fireEvent.click(addButtons[0]);

      expect(onAddToCart).not.toHaveBeenCalled();
      expect(mockToastError).toHaveBeenCalledWith("Please select a color to add to cart");
    });

    it("calculates and displays live total price when quantity is increased and passes quantity to onAddToCart", () => {
      const onAddToCart = vi.fn().mockReturnValue(true);

      render(
        <StickyFooterBar
          productName="Axor Apex Hunter Helmet"
          priceFormatted="₹4,999"
          unitPrice={4999}
          colors={[{ name: "Black", background: "#111111" }]}
          sizes={["M"]}
          selectedColor="Black"
          selectedSize="M"
          onAddToCart={onAddToCart}
        />
      );

      // Initially shows ₹4,999
      expect(screen.getAllByText("₹4,999").length).toBeGreaterThan(0);

      // Increase quantity to 2
      const increaseButtons = screen.getAllByRole("button", { name: /increase quantity/i });
      fireEvent.click(increaseButtons[0]);

      // Total price updates dynamically to ₹9,998 with (₹4,999 × 2) breakdown
      expect(screen.getAllByText("₹9,998").length).toBeGreaterThan(0);
      expect(screen.getAllByText("(₹4,999 × 2)").length).toBeGreaterThan(0);

      // Click Add to Cart and verify quantity 2 is passed
      const addButtons = screen.getAllByRole("button", { name: /add to cart/i });
      fireEvent.click(addButtons[0]);

      expect(onAddToCart).toHaveBeenCalledWith("Black", "M", 2);
    });

    it("ensures BUY NOW button is never rendered on PDP sticky footer or modal", () => {
      render(
        <StickyFooterBar
          productName="Axor Apex Hunter Helmet"
          priceFormatted="₹4,999"
          unitPrice={4999}
          colors={[{ name: "Black", background: "#111111" }]}
          sizes={["S", "M", "L"]}
          selectedColor="Black"
          selectedSize=""
          onAddToCart={vi.fn()}
        />
      );

      // No BUY NOW button should exist in the document
      expect(screen.queryByRole("button", { name: /buy now/i })).toBeNull();
    });

    it("enforces minQty and maxStock bounds on quantity steppers", () => {
      const onAddToCart = vi.fn().mockReturnValue(true);

      render(
        <StickyFooterBar
          productName="Twin Pack Chain Lube"
          priceFormatted="₹500"
          unitPrice={500}
          colors={[]}
          sizes={[]}
          minQty={2}
          maxStock={3}
          onAddToCart={onAddToCart}
        />
      );

      const decreaseButtons = screen.getAllByRole("button", { name: /decrease quantity/i });
      const increaseButtons = screen.getAllByRole("button", { name: /increase quantity/i });

      // Starts at minQty=2 so decrease is aria-disabled and clicking it keeps qty at 2
      expect(decreaseButtons[0].getAttribute("aria-disabled")).toBe("true");
      expect(increaseButtons[0].getAttribute("aria-disabled")).toBe("false");
      fireEvent.click(decreaseButtons[0]);

      // Step up to 3 (maxStock=3), then increase becomes aria-disabled and clamps at 3
      fireEvent.click(increaseButtons[0]);
      expect(increaseButtons[0].getAttribute("aria-disabled")).toBe("true");
      fireEvent.click(increaseButtons[0]);

      const addButtons = screen.getAllByRole("button", { name: /add to cart/i });
      fireEvent.click(addButtons[0]);
      expect(onAddToCart).toHaveBeenCalledWith("", "", 3);
    });

    it("keeps price non-shrinking and renders long option lists in an overflow-safe container", () => {
      render(
        <StickyFooterBar
          productName="Test Nov88 All-Column Touring Jacket"
          priceFormatted="₹5,999"
          unitPrice={5999}
          colors={[{ name: "Yellow", background: "#EAB308" }, { name: "Blue", background: "#2563EB" }]}
          sizes={["XS", "S", "M", "L", "XL", "2XL", "3XL", "4XL", "5XL"]}
          selectedColor="Blue"
          selectedSize=""
          onAddToCart={vi.fn()}
        />
      );

      const priceNodes = screen.getAllByText("₹5,999");
      const desktopSummaryBox = priceNodes[priceNodes.length - 1].closest("div.shrink-0");
      expect(desktopSummaryBox).toBeTruthy();

      const sizeButton = screen.getByRole("button", { name: "5XL" });
      expect(sizeButton.className).toContain("shrink-0");
      expect(sizeButton.parentElement?.className).toContain("overflow-x-auto");
    });

    it("disables colors out of stock for a pre-selected size without locking out color switching once a color is picked", () => {
      const jacketProduct = {
        colors: [
          { name: "Yellow", background: "#EAB308" },
          { name: "Blue", background: "#2563EB" },
        ],
        rawVariants: [
          { sku: "YL-M", stock: 7, attributes: { color: "Yellow", size: "M" } },
          { sku: "YL-L", stock: 0, attributes: { color: "Yellow", size: "L" } },
          { sku: "BL-M", stock: 4, attributes: { color: "Blue", size: "M" } },
          { sku: "BL-L", stock: 3, attributes: { color: "Blue", size: "L" } },
        ],
        allowBackorders: false,
      };

      // 1. User picks Size L first (no color chosen yet) -> Yellow is disabled, Blue stays enabled
      expect(getDisabledColorsForSize(jacketProduct, "", "L")).toEqual(["Yellow"]);

      // 2. User picks Size M first -> both Yellow & Blue are available
      expect(getDisabledColorsForSize(jacketProduct, "", "M")).toEqual([]);

      // 3. Once a color (Blue) is selected with Size L, Yellow stays clickable so user is never trapped
      expect(getDisabledColorsForSize(jacketProduct, "Blue", "L")).toEqual([]);
    });

    it("keeps legacy Magento variants (status='disabled') with stock > 0 purchasable on PDP while disabling 0-stock sizes", () => {
      const legacyHelmet = {
        colors: [{ name: "White/Red", background: "#FFFFFF" }],
        sizes: ["S", "M", "L"],
        rawVariants: [
          { sku: "AARFFH-S", stock: 0, status: "disabled", attributes: { color: "White/Red", size: "S" } },
          { sku: "AARFFH-M", stock: 50, status: "disabled", attributes: { color: "White/Red", size: "M" } },
          { sku: "AARFFH-L", stock: 50, status: "disabled", attributes: { color: "White/Red", size: "L" } },
        ],
        allowBackorders: false,
      };

      expect(getDisabledSizesForColor(legacyHelmet, "White/Red")).toEqual(["S"]);
      expect(getDisabledColorsForSize(legacyHelmet, "", "M")).toEqual([]);
      expect(resolveProductInitialSize(legacyHelmet, "White/Red", "M")).toBe("M");
      expect(resolveProductInitialSize(legacyHelmet, "White/Red", "S")).toBe("");
      expect(resolveProductInitialColor(legacyHelmet, "White/Red")).toBe("White/Red");
    });

    it("disables Add to Cart and shows restocking when availableStock is 0 even if stockStatus is stale (1)", () => {
      render(
        <StickyFooterBar
          productName="Cramster Rage Bionic Knee Guards"
          productImage="https://example.com/knee-guard.jpg"
          priceFormatted="₹3,099"
          unitPrice={3099}
          colors={[]}
          sizes={[]}
          selectedColor=""
          selectedSize=""
          availableStock={0}
          stockStatus={1}
          allowBackorders={false}
          onAddToCart={vi.fn()}
        />
      );

      expect(screen.queryByRole("button", { name: /add to cart/i })).not.toBeInTheDocument();
      const restockingButtons = screen.getAllByRole("button", { name: /restocking/i });
      expect(restockingButtons.length).toBeGreaterThan(0);
      restockingButtons.forEach((btn) => expect(btn).toBeDisabled());
    });
  });
});
