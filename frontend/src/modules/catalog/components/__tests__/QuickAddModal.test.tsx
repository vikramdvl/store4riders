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
});
