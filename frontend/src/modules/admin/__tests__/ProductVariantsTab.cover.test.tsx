import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";

vi.mock("next/image", () => ({
  default: ({ src, alt, fill: _fill, ...props }: any) => <img src={src} alt={alt} {...props} />,
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));

vi.mock("@/core/hooks/useCategories", () => ({
  useCategoryTree: () => ({ data: [] }),
}));

vi.mock("../components/product-form/modals/ColorSwatchModal", () => ({
  ColorSwatchModal: () => null,
}));

vi.mock("../components/product-form/modals/AddSizeRunModal", () => ({
  AddSizeRunModal: () => null,
}));

vi.mock("../components/SizeChartUploader", () => ({
  SizeChartUploader: () => null,
}));

const useProductFormContextMock = vi.fn();
vi.mock("../components/product-form/ProductFormContext", () => ({
  useProductFormContext: () => useProductFormContextMock(),
}));

import { ProductVariantsTab } from "../components/product-form/tabs/ProductVariantsTab";

describe("ProductVariantsTab — Front Cover Thumbnail Selection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("moves an existing variant color photo to images[0] and marks isBase=true when clicking Set Front", () => {
    let imagesState = [
      { id: "img-1", url: "https://cdn.example.com/black.webp", altText: "Helmet - Black", isBase: true },
      { id: "img-2", url: "https://cdn.example.com/red.webp", altText: "Helmet - Red", isBase: false },
    ];
    const setImages = vi.fn((updater: any) => {
      imagesState = typeof updater === "function" ? updater(imagesState) : updater;
    });

    useProductFormContextMock.mockReturnValue({
      variants: [
        { id: "v1", sku: "H-BLK-M", color: "Black", size: "M", price: 4999, stock: 5, imageUrl: "https://cdn.example.com/black.webp" },
        { id: "v2", sku: "H-RED-M", color: "Red", size: "M", price: 4999, stock: 3, imageUrl: "https://cdn.example.com/red.webp" },
      ],
      setVariants: vi.fn(),
      colorSwatches: {},
      setColorSwatches: vi.fn(),
      sku: "H",
      basePrice: 4999,
      specialPrice: "",
      name: "Axor Apex Helmet",
      categoryId: "motorcycle-helmets",
      attributeSetCode: "",
      images: imagesState,
      setImages,
      setVariantImageModalIndex: vi.fn(),
      sizeChart: "",
      setSizeChart: vi.fn(),
      productType: "configurable",
      handleDeleteVariant: vi.fn(),
    });

    render(<ProductVariantsTab />);

    fireEvent.click(screen.getByRole("button", { name: /Set Front/i }));

    expect(setImages).toHaveBeenCalledTimes(1);
    expect(imagesState).toEqual([
      { id: "img-2", url: "https://cdn.example.com/red.webp", altText: "Helmet - Red", isBase: true },
      { id: "img-1", url: "https://cdn.example.com/black.webp", altText: "Helmet - Black", isBase: false },
    ]);
  });
});
