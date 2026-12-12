import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, screen } from "@testing-library/react";
import { AdminLogisticsDashboard } from "../components/AdminLogisticsDashboard";

let mockLogisticsData: any = null;

vi.mock("@/core/hooks/useAdminDashboard", () => ({
  useAdminLogisticsStats: () => ({
    data: mockLogisticsData,
    isLoading: false,
    isFetching: false,
    refetch: vi.fn(),
  }),
}));

vi.mock("next/link", () => ({
  default: ({ children, href, ...rest }: any) => <a href={href} {...rest}>{children}</a>,
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

describe("AdminLogisticsDashboard - UI Unpaid Order Safety Guards", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders 'Payment Pending' and disabled 'Unpaid' button for pending_payment orders instead of green 'Prepaid' or 'Pack'", () => {
    mockLogisticsData = {
      orders: [
        {
          id: "ord_unpaid_123",
          orderNumber: "OD-S4R-9999",
          createdAt: "2026-11-28T09:25:00.000Z",
          customer: {
            fullName: "Bbss sss",
            phone: "9876543210",
            city: "Dehradun",
            state: "Uttarakhand",
            pincode: "248001",
          },
          paymentMethod: "payu",
          paymentStatus: "pending",
          orderStatus: "pending_payment",
          fulfillmentStatus: "ISSUE",
          totalAmount: 8900,
          pricing: { total: 8900 },
          itemsCount: 4,
          items: [{ name: "LS2 Dart II Gloves", sku: "LS2-GLV", quantity: 4 }],
          shipment: null,
        },
      ],
      pagination: { totalCount: 1, page: 1, limit: 15, totalPages: 1 },
      last24Summary: { newOrders: 0, packedOrders: 0, inTransit: 0, delivered: 0, issues: 1 },
      overallPipeline: { pendingPackingTotal: 0, packedReadyTotal: 0, inTransitTotal: 0 },
    };

    render(<AdminLogisticsDashboard />);

    // 1. MUST show Payment Pending badge in both Amount and Status columns, MUST NOT show green Prepaid badge
    const pendingBadges = screen.getAllByText(/Payment Pending/i);
    expect(pendingBadges.length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText(/^Prepaid$/i)).toBeNull();

    // 2. MUST show disabled Unpaid indicator, MUST NOT show clickable "Pack" button
    expect(screen.getByText(/Unpaid/i)).toBeDefined();
    expect(screen.queryByTitle("Pack order and send to courier")).toBeNull();
  });

  it("renders 'Prepaid' and active 'Pack' button for verified confirmed paid orders", () => {
    mockLogisticsData = {
      orders: [
        {
          id: "ord_paid_123",
          orderNumber: "OD-S4R-8888",
          createdAt: "2026-11-28T09:25:00.000Z",
          customer: {
            fullName: "Rohan Sharma",
            phone: "9876543210",
            city: "Bengaluru",
            state: "Karnataka",
            pincode: "560001",
          },
          paymentMethod: "payu",
          paymentStatus: "paid",
          orderStatus: "confirmed",
          fulfillmentStatus: "NEW",
          totalAmount: 4500,
          pricing: { total: 4500 },
          itemsCount: 1,
          items: [{ name: "Axor Helmet", sku: "AX-1", quantity: 1 }],
          shipment: null,
        },
      ],
      pagination: { totalCount: 1, page: 1, limit: 15, totalPages: 1 },
      last24Summary: { newOrders: 1, packedOrders: 0, inTransit: 0, delivered: 0, issues: 0 },
      overallPipeline: { pendingPackingTotal: 1, packedReadyTotal: 0, inTransitTotal: 0 },
    };

    render(<AdminLogisticsDashboard />);

    // 1. MUST show Prepaid • Paid badge
    expect(screen.getByText(/Prepaid • Paid/i)).toBeDefined();

    // 2. MUST show active Pack button in table actions
    expect(screen.getByTitle("Pack order and send to courier")).toBeDefined();
  });

  it("blocks Pack and shows disabled Unpaid for refunded or gateway-unsettled orders", () => {
    mockLogisticsData = {
      orders: [
        {
          id: "ord_refunded_1",
          orderNumber: "OD-S4R-7777",
          createdAt: "2026-11-28T09:25:00.000Z",
          customer: {
            fullName: "Test Rider",
            phone: "9876543210",
            city: "Pune",
            state: "Maharashtra",
            pincode: "411001",
          },
          paymentMethod: "payu",
          paymentStatus: "refunded",
          orderStatus: "refunded",
          fulfillmentStatus: "NEW",
          totalAmount: 2500,
          pricing: { total: 2500 },
          itemsCount: 1,
          items: [{ name: "Riding Gloves", sku: "GLV-2", quantity: 1 }],
          shipment: null,
        },
      ],
      pagination: { totalCount: 1, page: 1, limit: 15, totalPages: 1 },
      last24Summary: { newOrders: 0, packedOrders: 0, inTransit: 0, delivered: 0, issues: 1 },
      overallPipeline: { pendingPackingTotal: 0, packedReadyTotal: 0, inTransitTotal: 0 },
    };

    render(<AdminLogisticsDashboard />);

    expect(screen.getAllByText(/Refunded/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Unpaid/i)).toBeDefined();
    expect(screen.queryByTitle("Pack order and send to courier")).toBeNull();
  });

  it.each([
    { orderStatus: "failed", paymentStatus: "failed", label: /Failed/i },
    { orderStatus: "cancelled", paymentStatus: "cancelled", label: /Cancelled/i },
  ])("blocks Pack and shows Unpaid for $orderStatus orders", ({ orderStatus, paymentStatus, label }) => {
    mockLogisticsData = {
      orders: [
        {
          id: `ord_${orderStatus}`,
          orderNumber: `OD-${orderStatus}`,
          createdAt: "2026-11-28T09:25:00.000Z",
          customer: {
            fullName: "Test Rider",
            phone: "9876543210",
            city: "Pune",
            state: "Maharashtra",
            pincode: "411001",
          },
          paymentMethod: "payu",
          paymentStatus,
          orderStatus,
          fulfillmentStatus: "NEW",
          totalAmount: 2500,
          pricing: { total: 2500 },
          itemsCount: 1,
          items: [{ name: "Riding Gloves", sku: "GLV-2", quantity: 1 }],
          shipment: null,
        },
      ],
      pagination: { totalCount: 1, page: 1, limit: 15, totalPages: 1 },
      last24Summary: { newOrders: 0, packedOrders: 0, inTransit: 0, delivered: 0, issues: 1 },
      overallPipeline: { pendingPackingTotal: 0, packedReadyTotal: 0, inTransitTotal: 0 },
    };

    render(<AdminLogisticsDashboard />);

    expect(screen.getAllByText(label).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Unpaid/i)).toBeDefined();
    expect(screen.queryByTitle("Pack order and send to courier")).toBeNull();
  });

  it("renders 'COD' and active 'Pack' button for confirmed COD / Partial COD orders", () => {
    mockLogisticsData = {
      orders: [
        {
          id: "ord_cod_ok",
          orderNumber: "OD-COD-99",
          createdAt: "2026-11-28T09:25:00.000Z",
          customer: {
            fullName: "Rohan Sharma",
            phone: "9876543210",
            city: "Bengaluru",
            state: "Karnataka",
            pincode: "560001",
          },
          paymentMethod: "cod",
          paymentStatus: "cod",
          orderStatus: "confirmed",
          fulfillmentStatus: "NEW",
          totalAmount: 4500,
          pricing: { total: 4500, codAmountToCollect: 3500 },
          itemsCount: 1,
          items: [{ name: "Axor Helmet", sku: "AX-1", quantity: 1 }],
          shipment: null,
        },
      ],
      pagination: { totalCount: 1, page: 1, limit: 15, totalPages: 1 },
      last24Summary: { newOrders: 1, packedOrders: 0, inTransit: 0, delivered: 0, issues: 0 },
      overallPipeline: { pendingPackingTotal: 1, packedReadyTotal: 0, inTransitTotal: 0 },
    };

    render(<AdminLogisticsDashboard />);

    expect(screen.getByText(/^COD$/i)).toBeDefined();
    expect(screen.getByTitle("Pack order and send to courier")).toBeDefined();
  });
});
