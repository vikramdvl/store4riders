import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { CheckoutShippingDelivery } from "../components/CheckoutShippingDelivery";

vi.mock("@/core/hooks/useShippingServiceability", () => ({
  useShippingServiceability: () => ({ data: undefined, isLoading: false }),
}));

vi.mock("@/core/hooks/useIndianStates", () => ({
  useIndianStates: () => ({ data: ["Maharashtra"] }),
}));

vi.mock("@/core/hooks/usePincodeLookup", () => ({
  usePincodeLookup: () => ({ data: undefined, isFetching: false }),
}));

vi.mock("@/core/hooks/useVirtualKeyboardOffset", () => ({
  useVirtualKeyboardOffset: () => 0,
}));

const baseProps = {
  formData: {
    name: "Test Rider",
    phone: "9876543210",
    email: "rider@example.com",
    address: "123 Main St",
    state: "Maharashtra",
    city: "Pune",
    pinCode: "411001",
    countryCode: "IN",
  },
  handleInputChange: vi.fn(),
  setErrorMessage: vi.fn(),
  errorMessage: "",
  setCurrentStep: vi.fn(),
  handleContinueToPayment: vi.fn(),
  savedAddresses: [],
  selectedAddressId: null,
  onSelectAddress: vi.fn(),
  showAddressForm: true,
  onToggleAddressForm: vi.fn(),
  cartWeightKg: 0.5,
  setIsCodAvailable: vi.fn(),
  total: 1899,
};

describe("CheckoutShippingDelivery", () => {
  it("hides free shipping threshold copy when baseShippingFee is 0", () => {
    render(
      <CheckoutShippingDelivery
        {...baseProps}
        shippingCost={0}
        baseShippingFee={0}
        freeShippingThreshold={3000}
      />
    );

    expect(screen.getByText("Standard delivery across India.")).toBeInTheDocument();
    expect(screen.queryByText(/Free shipping on orders above/i)).not.toBeInTheDocument();
  });

  it("shows free shipping threshold copy when baseShippingFee is greater than 0", () => {
    render(
      <CheckoutShippingDelivery
        {...baseProps}
        shippingCost={99}
        baseShippingFee={99}
        freeShippingThreshold={3000}
      />
    );

    expect(
      screen.getByText(/Standard delivery across India\. Free shipping on orders above ₹3,000\.00\./i)
    ).toBeInTheDocument();
  });

  it("discloses item-specific delivery override and breakdown when order qualifies for free standard shipping", () => {
    render(
      <CheckoutShippingDelivery
        {...baseProps}
        shippingCost={299}
        baseShippingFee={99}
        freeShippingThreshold={3000}
        hasItemSpecificShipping={true}
        qualifiesForFreeShipping={true}
      />
    );

    expect(
      screen.getByText(
        /Standard delivery across India\. Free shipping on orders above ₹3,000\.00 \(excludes item-specific delivery charges\)\./i
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText("Standard shipping free • Item-specific delivery")
    ).toBeInTheDocument();
  });
});
