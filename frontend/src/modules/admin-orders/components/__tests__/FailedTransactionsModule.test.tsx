import { describe, it, expect, vi } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

const mockExportCancelledFailedCsv = vi.fn().mockResolvedValue(undefined);

vi.mock("@/core/hooks/useAdminOrders", () => ({
  exportAdminCancelledFailedCsv: (...args: any[]) => mockExportCancelledFailedCsv(...args),
  useAdminOrders: () => ({
    data: {
      items: [
        {
          id: "ord_180",
          orderNumber: "OD-S4R-2612100180",
          status: "failed",
          paymentMethod: "payu",
          createdAt: "2026-12-18T12:00:19.000Z",
          failureReason: "Transaction failed due to customer pressing cancel button.",
          pricing: { total: 9251 },
          shippingAddress: { fullName: "Test", phone: "+918789494263", city: "Aurangabad", state: "Bihar" },
          items: [{ name: "Axor Helmet", quantity: 1, sku: "AASFFH-M" }],
        },
        {
          id: "ord_179",
          orderNumber: "OD-S4R-2612100179",
          status: "failed",
          paymentMethod: "payu",
          createdAt: "2026-12-18T10:18:00.000Z",
          failureReason: "Checkout abandoned / Payment window expired (30m)",
          pricing: { total: 4950 },
          shippingAddress: { fullName: "Sayyad Abrar", phone: "+918855991833", city: "Aurangabad", state: "Maharashtra" },
          items: [{ name: "Raida Jacket", quantity: 1, sku: "RTRJ-L" }],
        },
      ],
      totalCount: 2,
      totalPages: 1,
    },
    isLoading: false,
    isFetching: false,
  }),
  useAdminOrderCounts: () => ({ data: { activeCount: 10, failedCount: 2, exchangeCount: 0 } }),
}));

vi.mock("@/stores/useAuthStore", () => ({
  useAuthStore: () => ({ user: { role: "admin" } }),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => "/admin/orders/failed",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/components/ui/CartItemImage", () => ({
  CartItemImage: ({ alt }: any) => <img alt={alt} />,
}));

import {
  FailedTransactionsModule,
  formatFailedTransactionReason,
} from "../FailedTransactionsModule";

describe("FailedTransactionsModule", () => {
  it("formats PayU cancel, bounced, and abandoned reasons into accurate status badges", () => {
    expect(
      formatFailedTransactionReason("Transaction failed due to customer pressing cancel button.", "failed")
    ).toBe("Cancelled by User");
    expect(
      formatFailedTransactionReason("PayU (bounced): Customer exited checkout before completing payment", "failed")
    ).toBe("Cancelled by User");
    expect(
      formatFailedTransactionReason("Checkout abandoned / Payment window expired (30m)", "failed")
    ).toBe("Session Expired");
    expect(formatFailedTransactionReason("Bank declined card", "failed")).toBe("Card / UPI Declined");
    expect(formatFailedTransactionReason("Insufficient funds", "failed")).toBe("Insufficient Funds");
  });

  it("renders Cancelled by User pill instead of truncating PayU cancel button text", () => {
    render(<FailedTransactionsModule />);
    expect(screen.getByText("Cancelled by User")).toBeTruthy();
    expect(screen.getByText("Session Expired")).toBeTruthy();
    expect(screen.getByText("Transaction failed due to customer pressing cancel button.")).toBeTruthy();
  });

  it("triggers failed orders CSV download when clicking Export CSV", async () => {
    render(<FailedTransactionsModule />);
    const btn = screen.getByRole("button", { name: /Export CSV/i });
    fireEvent.click(btn);
    await waitFor(() => {
      expect(mockExportCancelledFailedCsv).toHaveBeenCalledWith({
        status: "failed",
        search: undefined,
      });
    });
  });
});
