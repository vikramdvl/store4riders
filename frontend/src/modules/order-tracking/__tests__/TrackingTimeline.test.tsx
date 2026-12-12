import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import { TrackingTimeline } from "../components/TrackingTimeline";

describe("TrackingTimeline — Multi-Case Shipment Status Support", () => {
  it("marks Delivered milestone cleanly even when backend returns UPPERCASE 'DELIVERED'", () => {
    render(
      <TrackingTimeline
        events={[]}
        currentStatus={"DELIVERED" as any}
        orderCreatedAt="2026-12-01T10:00:00.000Z"
      />
    );

    const deliveredLabel = screen.getByText("Delivered");
    expect(deliveredLabel).toHaveClass("text-emerald-700");
  });

  it("shows clear Return to Origin alert banner for UPPERCASE RTO_DELIVERED and RTO_IN_TRANSIT", () => {
    const { rerender } = render(
      <TrackingTimeline
        events={[]}
        currentStatus={"RTO_IN_TRANSIT" as any}
        orderCreatedAt="2026-12-01T10:00:00.000Z"
      />
    );

    expect(screen.getByText(/Returning to Origin \(RTO In Transit\)/i)).toBeInTheDocument();

    rerender(
      <TrackingTimeline
        events={[]}
        currentStatus={"RTO_DELIVERED" as any}
        orderCreatedAt="2026-12-01T10:00:00.000Z"
      />
    );

    expect(screen.getByText(/Returned to Warehouse \(RTO Delivered\)/i)).toBeInTheDocument();
  });

  it("displays NDR failed delivery warning while preserving milestones", () => {
    render(
      <TrackingTimeline
        events={[]}
        currentStatus={"NDR" as any}
        orderCreatedAt="2026-12-01T10:00:00.000Z"
      />
    );

    expect(screen.getByText(/Delivery Attempt Unsuccessful \(NDR\)/i)).toBeInTheDocument();
    expect(screen.getByText("Out for Delivery")).toHaveClass("text-emerald-700");
  });
});
