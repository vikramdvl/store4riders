import { describe, it, expect, vi } from "vitest";
import React from "react";
import { render, screen } from "@testing-library/react";
import { ProductInfo } from "../ProductInfo";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));

vi.mock("@/core/hooks/useWishlist", () => ({
  useWishlist: () => ({ data: [] }),
}));

vi.mock("@/stores/useAuthStore", () => ({
  useAuthStore: (selector: any) => selector({ isAuthenticated: false }),
}));

const baseProps = {
  id: "prod-1",
  category: "Luggage",
  rating: 4.5,
  name: "Heavy Pannier Set",
  priceFormatted: "₹12,000",
  shortDescription: "<p>Heavy touring luggage</p>",
};

describe("ProductInfo — Shipping Charge Display", () => {
  it("displays configured shippingFee on both mobile and desktop badges when > 0", () => {
    render(<ProductInfo {...baseProps} isFreeShipping={false} shippingFee={250} />);

    expect(screen.getByText("₹250 Shipping")).toBeInTheDocument();
    expect(screen.getByText("Shipping: ₹250")).toBeInTheDocument();
    expect(screen.queryByText(/\.00/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Free Shipping/i)).not.toBeInTheDocument();
    expect(screen.getByText("₹250 Shipping").closest(".grid")).toHaveClass("grid-cols-3");
  });

  it("displays Free Shipping when isFreeShipping is true and shippingFee is not set", () => {
    render(<ProductInfo {...baseProps} isFreeShipping={true} />);

    expect(screen.getAllByText(/Free Shipping/i)).toHaveLength(2);
    expect(screen.queryByText(/Shipping:\s*₹/i)).not.toBeInTheDocument();
  });

  it("shows neither shipping badge when isFreeShipping is false and shippingFee is 0 or undefined", () => {
    render(<ProductInfo {...baseProps} isFreeShipping={false} shippingFee={0} />);

    expect(screen.queryByText(/Free Shipping/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Shipping:\s*₹/i)).not.toBeInTheDocument();
  });
});
