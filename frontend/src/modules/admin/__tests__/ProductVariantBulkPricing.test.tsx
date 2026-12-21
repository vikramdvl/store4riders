import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

const useProductFormContextMock = vi.fn();

vi.mock("../components/product-form/ProductFormContext", () => ({
  useProductFormContext: () => useProductFormContextMock(),
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("next/image", () => ({
  default: (props: any) => <img {...props} alt={props.alt || ""} />,
}));

vi.mock("@/core/hooks/useCategories", () => ({
  useCategoryTree: () => ({ data: [] }),
}));

vi.mock("../components/SizeChartUploader", () => ({
  SizeChartUploader: () => <div data-testid="size-chart-uploader" />,
}));

import { ProductPricingTab } from "../components/product-form/tabs/ProductPricingTab";
import { ProductVariantsTab } from "../components/product-form/tabs/ProductVariantsTab";

describe("Admin Product Pricing & Variants Bulk Price Helpers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("ProductPricingTab shows variant price summary and updates only matching variants when syncing Base Price", () => {
    let variantsState = [
      { id: "v1", sku: "RBRJ-XS-STREET", color: "Black/Red", size: "XS", price: 6250, stock: 10 },
      { id: "v2", sku: "RBRJ-S-STREET", color: "Black/Red", size: "S", price: 6250, stock: 10 },
      { id: "v3", sku: "RBRJ-XS-SPORTZ", color: "Black/Red", size: "XS", price: 7650, stock: 0 },
    ];
    const setVariants = vi.fn((updater: any) => {
      variantsState = typeof updater === "function" ? updater(variantsState) : updater;
    });
    const setActiveTab = vi.fn();

    useProductFormContextMock.mockReturnValue({
      hasAttemptedSubmit: false,
      basePrice: 6450,
      setBasePrice: vi.fn(),
      specialPrice: "",
      setSpecialPrice: vi.fn(),
      specialPriceFromDate: "",
      setSpecialPriceFromDate: vi.fn(),
      specialPriceToDate: "",
      setSpecialPriceToDate: vi.fn(),
      mapPrice: "",
      setMapPrice: vi.fn(),
      msrpPrice: "",
      setMsrpPrice: vi.fn(),
      stockStatus: 1,
      setStockStatus: vi.fn(),
      qty: 30,
      setQty: vi.fn(),
      outOfStockQty: 0,
      setOutOfStockQty: vi.fn(),
      minCartQty: 1,
      setMinCartQty: vi.fn(),
      maxCartQty: "",
      setMaxCartQty: vi.fn(),
      notifyOnStockBelow: 2,
      setNotifyOnStockBelow: vi.fn(),
      allowBackorders: false,
      setAllowBackorders: vi.fn(),
      taxClassName: "Taxable Goods (GST 18%)",
      setTaxClassName: vi.fn(),
      isCustomTaxRate: false,
      setIsCustomTaxRate: vi.fn(),
      customTaxRateInput: "",
      setCustomTaxRateInput: vi.fn(),
      hsnCode: "62033300",
      setHsnCode: vi.fn(),
      shippingFee: "",
      setShippingFee: vi.fn(),
      variants: variantsState,
      setVariants,
      existingProduct: { basePrice: 6250 },
      setActiveTab,
    });

    render(<ProductPricingTab />);

    expect(screen.getByText(/Why these fields exist on configurable products \(3 variants\):/i)).toBeTruthy();
    expect(screen.getByText(/Sync here or Bulk Price Update in Variants/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Sync ₹6,250 → ₹6,450 \(2 variants\)/i }));

    expect(setVariants).toHaveBeenCalledTimes(1);
    expect(variantsState.map((v) => v.price)).toEqual([6450, 6450, 7650]);
  });

  it("ProductVariantsTab replaces only matching variant prices and can clear all special prices", () => {
    let variantsState: any[] = [
      { id: "v1", sku: "RBRJ-XS-STREET", color: "Black/Red", size: "XS", price: 6250, specialPrice: 4700.5, stock: 10 },
      { id: "v2", sku: "RBRJ-S-STREET", color: "Black/Red", size: "S", price: 6250, specialPrice: 4700.5, stock: 10 },
      { id: "v3", sku: "RBRJ-XS-SPORTZ", color: "Black/Red", size: "XS", price: 7650, specialPrice: 6043.5, stock: 0 },
    ];
    const setVariants = vi.fn((updater: any) => {
      variantsState = typeof updater === "function" ? updater(variantsState) : updater;
    });

    useProductFormContextMock.mockReturnValue({
      variants: variantsState,
      setVariants,
      colorSwatches: {},
      setColorSwatches: vi.fn(),
      sku: "RBRJ",
      basePrice: 6450,
      setBasePrice: vi.fn(),
      specialPrice: "",
      name: "Raida Bolt Riding Jacket",
      categoryId: "riding-jackets",
      attributeSetCode: "Jackets",
      images: [],
      setImages: vi.fn(),
      setVariantImageModalIndex: vi.fn(),
      sizeChart: "",
      setSizeChart: vi.fn(),
      productType: "configurable",
      handleDeleteVariant: vi.fn(),
    });

    render(<ProductVariantsTab />);

    fireEvent.click(screen.getByRole("button", { name: "₹6,250" }));
    fireEvent.change(screen.getByLabelText("New variant price"), { target: { value: "6450" } });
    fireEvent.click(screen.getByRole("button", { name: /Replace Matching/i }));

    expect(variantsState.map((v) => v.price)).toEqual([6450, 6450, 7650]);

    fireEvent.click(screen.getByRole("button", { name: /Clear All/i }));
    expect(variantsState.map((v) => v.specialPrice)).toEqual(["", "", ""]);
  });

  it("ProductPricingTab warns when parent specialPrice is cleared while undated variants remain discounted", () => {
    let variantsState: any[] = [
      { id: "v1", sku: "RRWBC-XXL-Orange", color: "Orange", size: "XXL", price: 1049, specialPrice: 828.71, stock: 5 },
      { id: "v2", sku: "RRWBC-M-Black", color: "Black", size: "M", price: 689, specialPrice: "", stock: 5 },
    ];
    const setVariants = vi.fn((updater: any) => {
      variantsState = typeof updater === "function" ? updater(variantsState) : updater;
    });

    useProductFormContextMock.mockReturnValue({
      hasAttemptedSubmit: false,
      basePrice: 689,
      setBasePrice: vi.fn(),
      specialPrice: "",
      setSpecialPrice: vi.fn(),
      specialPriceFromDate: "",
      setSpecialPriceFromDate: vi.fn(),
      specialPriceToDate: "",
      setSpecialPriceToDate: vi.fn(),
      mapPrice: "",
      setMapPrice: vi.fn(),
      msrpPrice: "",
      setMsrpPrice: vi.fn(),
      stockStatus: 1,
      setStockStatus: vi.fn(),
      qty: 10,
      setQty: vi.fn(),
      outOfStockQty: 0,
      setOutOfStockQty: vi.fn(),
      minCartQty: 1,
      setMinCartQty: vi.fn(),
      maxCartQty: "",
      setMaxCartQty: vi.fn(),
      notifyOnStockBelow: 2,
      setNotifyOnStockBelow: vi.fn(),
      allowBackorders: false,
      setAllowBackorders: vi.fn(),
      taxClassName: "Taxable Goods (GST 18%)",
      setTaxClassName: vi.fn(),
      isCustomTaxRate: false,
      setIsCustomTaxRate: vi.fn(),
      customTaxRateInput: "",
      setCustomTaxRateInput: vi.fn(),
      hsnCode: "8714",
      setHsnCode: vi.fn(),
      shippingFee: "",
      setShippingFee: vi.fn(),
      variants: variantsState,
      setVariants,
      existingProduct: { basePrice: 689 },
      setActiveTab: vi.fn(),
    });

    render(<ProductPricingTab />);

    expect(screen.getByText(/1 variant still have a Special Price set/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Clear Special Price on All 1 Variants/i }));
    expect(variantsState[0].specialPrice).toBe("");
    expect(variantsState[0].specialPriceFromDate).toBe("");
    expect(variantsState[0].specialPriceToDate).toBe("");
  });
});
