import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { AdminReturnsDashboard } from "../components/AdminReturnsDashboard";

vi.mock("@/core/hooks/useReturn", () => ({
  useAdminReturns: () => ({
    data: { items: [] },
    isLoading: false,
  }),
  useInwardScanQC: () => ({ mutate: vi.fn() }),
  useProcessQC: () => ({ mutate: vi.fn(), isPending: false }),
}));

describe("AdminReturnsDashboard", () => {
  it("renders empty-state message when no returns or QC requests exist", () => {
    render(<AdminReturnsDashboard />);
    expect(screen.getByText("No returns or QC requests found")).toBeInTheDocument();
    expect(
      screen.getByText(/Cancelled or refunded orders are managed under All Placed Orders/i)
    ).toBeInTheDocument();
  });
});
