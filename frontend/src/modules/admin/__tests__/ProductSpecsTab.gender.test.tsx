import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ProductSpecsTab } from "../components/product-form/tabs/ProductSpecsTab";

const useProductFormContextMock = vi.fn();
vi.mock("../components/product-form/ProductFormContext", () => ({
  useProductFormContext: () => useProductFormContextMock(),
}));

vi.mock("sonner", () => ({
  toast: { info: vi.fn(), success: vi.fn(), error: vi.fn() },
}));

function buildMockContext(gender: string, setGender = vi.fn()) {
  return {
    name: "SMK Stellar Fury Gloss Helmet",
    shortDescription: "",
    description: "",
    countryOfManufacture: "India",
    weight: 1.5,
    weightUnit: "kg",
    length: "",
    breadth: "",
    height: "",
    dimensionUnit: "cm",
    customAttributes: [],
    setCustomAttributes: vi.fn(),
    brand: "SMK Helmets",
    setBrand: vi.fn(),
    brands: [{ name: "SMK Helmets", slug: "smk-helmets" }],
    setIsAddBrandOpen: vi.fn(),
    setNewBrandName: vi.fn(),
    setNewBrandSlug: vi.fn(),
    setNewBrandLogo: vi.fn(),
    setNewBrandShowInMenu: vi.fn(),
    setNewBrandMenuGroup: vi.fn(),
    gender,
    setGender,
    shippingFee: "",
    setShippingFee: vi.fn(),
    attributeSetCode: "helmets",
    setAttributeSetCode: vi.fn(),
    activeTemplate: "helmets",
    currentSpecDefinition: { title: "Motorcycle Helmets", fields: [] },
    categoryCustomSpecDef: null,
    isCustomCategoryTemplateActive: false,
    selectedCategoryNode: null,
    getAttr: () => "",
    setAttr: vi.fn(),
    additionalCustomAttributes: [],
  };
}

describe("ProductSpecsTab - Gender / Rider Fit normalization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('splits legacy Male"|"Unisex into two separate Men and Unisex pills instead of one malformed tag', () => {
    const setGender = vi.fn();
    useProductFormContextMock.mockReturnValue(buildMockContext('Male"|"Unisex', setGender));

    render(<ProductSpecsTab />);

    expect(screen.getByText("(2 selected)")).toBeDefined();
    expect(screen.getByText("Men, Unisex")).toBeDefined();
    expect(screen.queryByText('Male"|"Unisex')).toBeNull();

    // Toggling Unisex off keeps clean "Men"
    fireEvent.click(screen.getByRole("button", { name: "Unisex" }));
    expect(setGender).toHaveBeenCalledWith("Men");
  });

  it("normalizes pasted multi-value custom input into clean canonical tags", () => {
    const setGender = vi.fn();
    useProductFormContextMock.mockReturnValue(buildMockContext("Men", setGender));

    render(<ProductSpecsTab />);

    const input = screen.getByPlaceholderText("+ Custom fit (e.g. Youth)");
    fireEvent.change(input, { target: { value: 'Male"|"Women"|"Youth' } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));

    expect(setGender).toHaveBeenCalledWith("Men, Women, Kids");
  });
});
