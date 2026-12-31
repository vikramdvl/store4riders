import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";

const mockAddItem = vi.fn();
const mockOpenDrawer = vi.fn();
const mockToastError = vi.fn();
const mockToastSuccess = vi.fn();

vi.mock("next/image", () => ({
  default: ({ fill: _fill, unoptimized: _unoptimized, priority: _priority, ...props }: any) => (
    <img {...props} alt={props.alt || ""} />
  ),
}));

vi.mock("next/link", () => ({
  default: ({ children, href, ...props }: any) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("sonner", () => ({
  toast: {
    error: (...args: any[]) => mockToastError(...args),
    success: (...args: any[]) => mockToastSuccess(...args),
  },
}));

vi.mock("@/stores/useCartStore", () => ({
  useCartStore: (selector: any) =>
    selector({
      addItem: mockAddItem,
      openDrawer: mockOpenDrawer,
    }),
}));

const mockUseProductBySlug = vi.fn((_slug: string, initialData?: any, _options?: any) => ({
  data: initialData,
}));

vi.mock("@/core/hooks/useProducts", () => ({
  useProductBySlug: (slug: string, initialData?: any, options?: any) =>
    mockUseProductBySlug(slug, initialData, options),
}));

vi.mock("@/modules/product-detail/components/ProductDetailPageModule", () => ({
  parseColorToBackground: () => "#111111",
  parseVariations: () => ({ colors: [], sizes: [], sizeLabel: "SIZE" }),
  isValidCssSwatch: () => false,
}));

import { QuickAddModal } from "../QuickAddModal";

describe("QuickAddModal Size Selection & Validation", () => {
  const catalogProduct: any = {
    id: "prod-1",
    name: "Axor Venomous Helmet",
    category: "Helmets",
    priceFormatted: "₹4,999",
    imageUrl: "https://example.com/helmet.jpg",
    rating: 4.5,
    productUrl: "/axor-venomous",
    rawSlug: "axor-venomous",
    colors: [{ name: "Red" }, { name: "Black" }],
    rawProduct: {
      _id: "prod-1",
      name: "Axor Venomous Helmet",
      basePrice: 4999,
      stockStatus: 1,
      variants: [
        { sku: "RD-S", stock: 3, price: 4999, attributes: { color: "Red", size: "S" } },
        { sku: "RD-M", stock: 0, price: 4999, attributes: { color: "Red", size: "M" } },
        { sku: "BK-S", stock: 5, price: 4999, attributes: { color: "Black", size: "S" } },
        { sku: "BK-M", stock: 4, price: 4999, attributes: { color: "Black", size: "M" } },
      ],
    },
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("does not auto-select a size when multiple sizes exist and blocks Add to Cart until size is picked", () => {
    render(<QuickAddModal isOpen={true} onClose={vi.fn()} product={catalogProduct} />);

    expect(screen.getByText(/Please Select/i)).toBeTruthy();

    const chooseSizeBtn = screen.getByRole("button", { name: /choose size to add/i });
    fireEvent.click(chooseSizeBtn);

    expect(mockAddItem).not.toHaveBeenCalled();
    expect(mockToastError).toHaveBeenCalledWith("Please choose a size to continue");

    // Pick size S and add
    fireEvent.click(screen.getByRole("button", { name: /^S$/i }));
    const addBtn = screen.getByRole("button", { name: /add to cart/i });
    fireEvent.click(addBtn);

    expect(mockAddItem).toHaveBeenCalledTimes(1);
    expect(mockAddItem.mock.calls[0][0].product.selectedSize).toBe("S");
  });

  it("pre-selects filtered size M and compatible in-stock color when initialSelectedSize='M'", () => {
    render(
      <QuickAddModal
        isOpen={true}
        onClose={vi.fn()}
        product={catalogProduct}
        initialSelectedSize="M"
      />
    );

    // Since Red has 0 stock in M, Black is chosen and M is pre-selected
    const addBtn = screen.getByRole("button", { name: /add to cart/i });
    fireEvent.click(addBtn);

    expect(mockAddItem).toHaveBeenCalledTimes(1);
    expect(mockAddItem.mock.calls[0][0].product.selectedColor).toBe("Black");
    expect(mockAddItem.mock.calls[0][0].product.selectedSize).toBe("M");
    expect(mockUseProductBySlug).toHaveBeenCalledWith(
      "axor-venomous",
      catalogProduct.rawProduct,
      { placeholderOnly: true }
    );
  });

  it("omits variantId when adding a simple product with no color, size, or variants", () => {
    const simpleProduct: any = {
      id: "simple-prod-48",
      name: "Chain Lube Spray",
      category: "Maintenance",
      priceFormatted: "₹499",
      imageUrl: "https://example.com/lube.jpg",
      rating: 4.8,
      productUrl: "/chain-lube-spray",
      rawSlug: "chain-lube-spray",
      colors: [],
      rawProduct: {
        _id: "simple-prod-48",
        name: "Chain Lube Spray",
        basePrice: 499,
        qty: 48,
        stockStatus: 1,
        variants: [],
      },
    };

    render(<QuickAddModal isOpen={true} onClose={vi.fn()} product={simpleProduct} />);

    const addBtn = screen.getByRole("button", { name: /add to cart/i });
    fireEvent.click(addBtn);

      expect(mockAddItem).toHaveBeenCalledTimes(1);
    expect(mockAddItem.mock.calls[0][0].productId).toBe("simple-prod-48");
    expect(mockAddItem.mock.calls[0][0].variantId).toBeUndefined();
  });

  it("matches pack_size variants accurately (label, price, MRP, discount, stock, SKU) like PDP", () => {
    const drybagProduct: any = {
      id: "drybag-5l",
      name: "Quipco AquaShield Waterproof Drybag 5L Black",
      category: "Touring Gear",
      priceFormatted: "₹399.00",
      imageUrl: "https://example.com/drybag.jpg",
      rating: 0,
      productUrl: "/quipco-aquashield-waterproof-drybag-5l-black",
      rawSlug: "quipco-aquashield-waterproof-drybag-5l-black",
      colors: [],
      rawProduct: {
        _id: "drybag-5l",
        name: "Quipco AquaShield Waterproof Drybag 5L Black",
        basePrice: 950,
        specialPrice: 399,
        stockStatus: 1,
        configurableVariationLabels: "pack_size=Pack Size",
        variants: [
          {
            sku: "QPC-5L-PACK2",
            stock: 24,
            price: 1900,
            specialPrice: 699,
            attributes: { pack_size: "Pack of 2" },
          },
          {
            sku: "QPC-5L-SINGLE",
            stock: 1,
            price: 950,
            specialPrice: 399,
            attributes: { pack_size: "Single" },
          },
        ],
      },
    };

    render(<QuickAddModal isOpen={true} onClose={vi.fn()} product={drybagProduct} />);

    // Heading must say "Pack Size:", NOT "Size:"
    expect(screen.getByText(/Pack Size:/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /choose pack size to add/i })).toBeTruthy();
    expect(screen.getByText("View full details")).toBeTruthy();

    // Selecting Pack of 2 must update price, MRP, discount, and stock immediately
    fireEvent.click(screen.getByRole("button", { name: /^Pack of 2$/i }));
    expect(screen.getByText("₹699.00")).toBeTruthy();
    expect(screen.getByText("₹1,900.00")).toBeTruthy();
    expect(screen.getByText("63% OFF")).toBeTruthy();
    expect(screen.getByText("24 available in stock")).toBeTruthy();

    // Switching to Single updates price, MRP, discount, and stock immediately
    fireEvent.click(screen.getByRole("button", { name: /^Single$/i }));
    expect(screen.getByText("₹399.00")).toBeTruthy();
    expect(screen.getByText("₹950.00")).toBeTruthy();
    expect(screen.getByText("58% OFF")).toBeTruthy();
    expect(screen.getByText("1 available in stock")).toBeTruthy();

    // Switch back to Pack of 2 and add to cart
    fireEvent.click(screen.getByRole("button", { name: /^Pack of 2$/i }));
    fireEvent.click(screen.getByRole("button", { name: /add to cart/i }));

    expect(mockAddItem).toHaveBeenCalledTimes(1);
    const added = mockAddItem.mock.calls[0][0];
    expect(added.sku).toBe("QPC-5L-PACK2");
    expect(added.variantId).toBe("QPC-5L-PACK2");
    expect(added.price).toBe(699);
    expect(added.product.selectedSize).toBe("Pack of 2");
    expect(added.product.maxStock).toBe(24);
  });

  it("matches variants with missing/standard color, normalized slash colors, and parent stockStatus=0", () => {
    const customProduct: any = {
      id: "hyd-pack",
      name: "Hydration Pack Kit",
      category: "Luggage",
      priceFormatted: "₹1,499.00",
      imageUrl: "https://example.com/hyd.jpg",
      rating: 0,
      productUrl: "/hydration-pack-kit",
      rawSlug: "hydration-pack-kit",
      colors: [{ name: "Black" }],
      rawProduct: {
        _id: "hyd-pack",
        name: "Hydration Pack Kit",
        basePrice: 1499,
        stockStatus: 0, // Parent marked 0 while variants carry real stock
        configurableVariationLabels: "hydration_pack_option=Hydration Option",
        variants: [
          {
            sku: "HYD-NO-BLADDER",
            stock: 0, // First variant out of stock must NOT block modal before selection
            price: 1499,
            attributes: { hydration_pack_option: "Bag Only" },
          },
          {
            sku: "HYD-2L",
            stock: 7,
            price: 2499,
            attributes: { color: "Standard", hydration_pack_option: "With 2L Bladder" },
          },
        ],
      },
    };

    render(<QuickAddModal isOpen={true} onClose={vi.fn()} product={customProduct} />);

    // Before selecting, must NOT falsely say Out of Stock because "With 2L Bladder" has stock 7
    expect(screen.getByText(/Hydration Option:/i)).toBeTruthy();
    expect(screen.queryByText(/^Out of Stock$/i)).toBeNull();
    expect(screen.getByText("7 available in stock")).toBeTruthy();

    // Selecting "With 2L Bladder" works and shows real variant price & stock
    fireEvent.click(screen.getByRole("button", { name: /^With 2L Bladder$/i }));
    expect(screen.getByText("₹2,499.00")).toBeTruthy();
    expect(screen.getByText("7 available in stock")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /add to cart/i }));
    expect(mockAddItem).toHaveBeenCalledTimes(1);
    expect(mockAddItem.mock.calls[0][0].sku).toBe("HYD-2L");
    expect(mockAddItem.mock.calls[0][0].price).toBe(2499);
    expect(mockAddItem.mock.calls[0][0].product.maxStock).toBe(7);
  });

  it("matches colors with slash/spacing/casing differences and preserves user choice across async fullProduct load", () => {
    const slimCatalogProduct: any = {
      id: "gloves-1",
      name: "Rynox Tornado Pro Gloves",
      category: "Gloves",
      priceFormatted: "₹3,250.00",
      imageUrl: "https://example.com/gloves.jpg",
      rating: 4.7,
      productUrl: "/rynox-tornado-pro-gloves",
      rawSlug: "rynox-tornado-pro-gloves",
      colors: [{ name: "Black / Red" }],
      rawProduct: {
        _id: "gloves-1",
        name: "Rynox Tornado Pro Gloves",
        basePrice: 3250,
        stockStatus: 1,
        variants: [
          { sku: "GLV-BR-M", stock: 3, price: 3250, attributes: { color: "black/red", size: "M" } },
          { sku: "GLV-BR-L", stock: 5, price: 3450, attributes: { color: "black/red", size: "L" } },
        ],
      },
    };

    const { rerender } = render(
      <QuickAddModal isOpen={true} onClose={vi.fn()} product={slimCatalogProduct} />
    );

    fireEvent.click(screen.getByRole("button", { name: /^L$/i }));
    expect(screen.getByText("₹3,450.00")).toBeTruthy();
    expect(screen.getByText("5 available in stock")).toBeTruthy();

    // Simulate async fullProduct returning a new array reference
    mockUseProductBySlug.mockReturnValueOnce({
      data: {
        ...slimCatalogProduct.rawProduct,
        variants: [...slimCatalogProduct.rawProduct.variants],
      },
    });
    rerender(<QuickAddModal isOpen={true} onClose={vi.fn()} product={slimCatalogProduct} />);

    // Selection must NOT be wiped back to "Please Select"
    expect(screen.queryByText(/Please Select/i)).toBeNull();
    expect(screen.getByText("₹3,450.00")).toBeTruthy();
    expect(screen.getByText("5 available in stock")).toBeTruthy();
  });

  it("extracts pack_size label and options from legacy configurableVariations string when rawVariants is empty", () => {
    const legacyProduct: any = {
      id: "legacy-pack",
      name: "Microfiber Cloth Set",
      category: "Care",
      priceFormatted: "₹299.00",
      imageUrl: "https://example.com/cloth.jpg",
      rating: 0,
      productUrl: "/microfiber-cloth-set",
      rawSlug: "microfiber-cloth-set",
      colors: [],
      rawProduct: {
        _id: "legacy-pack",
        name: "Microfiber Cloth Set",
        basePrice: 299,
        stockStatus: 1,
        variants: [],
        configurableVariationLabels: "pack_size=Pack Size",
        configurableVariations: "sku=MC-1,pack_size=Single|sku=MC-2,pack_size=Pack of 2",
      },
    };

    render(<QuickAddModal isOpen={true} onClose={vi.fn()} product={legacyProduct} />);

    expect(screen.getByText(/Pack Size:/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Single$/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Pack of 2$/i })).toBeTruthy();
  });

  it("disables sold-out colors when another color is in stock and does not trap users if all colors are sold out", () => {
    const mixedColorProduct: any = {
      id: "mixed-col",
      name: "Rynox Storm Jacket",
      category: "Jackets",
      priceFormatted: "₹6,500.00",
      imageUrl: "https://example.com/jacket.jpg",
      rating: 4.5,
      productUrl: "/rynox-storm-jacket",
      rawSlug: "rynox-storm-jacket",
      colors: [{ name: "Grey" }, { name: "Black" }],
      rawProduct: {
        _id: "mixed-col",
        name: "Rynox Storm Jacket",
        basePrice: 6500,
        stockStatus: 1,
        variants: [
          { sku: "GR-M", stock: 0, price: 6500, attributes: { color: "Grey", size: "M" } },
          { sku: "GR-L", stock: 0, price: 6500, attributes: { color: "Grey", size: "L" } },
          { sku: "BK-M", stock: 4, price: 6500, attributes: { color: "Black", size: "M" } },
        ],
      },
    };

    const { unmount } = render(
      <QuickAddModal isOpen={true} onClose={vi.fn()} product={mixedColorProduct} />
    );

    // Defaults to in-stock Black and disables fully sold-out Grey
    const greyBtn = screen.getByRole("button", { name: /Grey - Sold Out/i }) as HTMLButtonElement;
    const blackBtn = screen.getByRole("button", { name: /^Black$/i }) as HTMLButtonElement;
    expect(greyBtn.disabled).toBe(true);
    expect(blackBtn.disabled).toBe(false);
    unmount();

    // When ALL colors are sold out, colors remain inspectable (not all disabled)
    const allOosProduct: any = {
      ...mixedColorProduct,
      id: "all-oos",
      rawProduct: {
        ...mixedColorProduct.rawProduct,
        _id: "all-oos",
        variants: [
          { sku: "GR-M", stock: 0, price: 6500, attributes: { color: "Grey", size: "M" } },
          { sku: "BK-M", stock: 0, price: 6500, attributes: { color: "Black", size: "M" } },
        ],
      },
    };
    render(<QuickAddModal isOpen={true} onClose={vi.fn()} product={allOosProduct} />);
    expect((screen.getByRole("button", { name: /^Grey$/i }) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByRole("button", { name: /^Black$/i }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByRole("button", { name: /^OUT OF STOCK$/i })).toBeTruthy();
  });

  it("deduplicates secondary option pills case-insensitively and combines their stock", () => {
    const dupCaseProduct: any = {
      id: "dup-case",
      name: "Bungee Cord Pack",
      category: "Luggage",
      priceFormatted: "₹299.00",
      imageUrl: "https://example.com/bungee.jpg",
      rating: 0,
      productUrl: "/bungee-cord-pack",
      rawSlug: "bungee-cord-pack",
      colors: [],
      rawProduct: {
        _id: "dup-case",
        name: "Bungee Cord Pack",
        basePrice: 299,
        stockStatus: 1,
        configurableVariationLabels: "pack_size=Pack Size",
        variants: [
          { sku: "BC-S1", stock: 2, price: 299, attributes: { pack_size: "Single" } },
          { sku: "BC-S2", stock: 3, price: 299, attributes: { pack_size: "single" } },
          { sku: "BC-P2", stock: 5, price: 499, attributes: { pack_size: "Pack of 2" } },
        ],
      },
    };

    render(<QuickAddModal isOpen={true} onClose={vi.fn()} product={dupCaseProduct} />);

    // Only ONE "Single" pill should render (not "Single" and "single")
    expect(screen.getAllByRole("button", { name: /^single$/i })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: /^pack of 2$/i })).toHaveLength(1);
  });
});
