import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { AdminLogisticsDashboard } from "../components/AdminLogisticsDashboard";

let mockLogisticsData: any = null;
const mockUseAdminLogisticsStats = vi.fn((_params?: any) => ({
  data: mockLogisticsData,
  isLoading: false,
  isFetching: false,
  refetch: mockRefetch,
}));
const mockCancelMutateAsync = vi.fn().mockResolvedValue({ status: "CANCELLED" });
const mockRefetch = vi.fn();

vi.mock("@/core/hooks/useAdminDashboard", () => ({
  useAdminLogisticsStats: (params?: any) => mockUseAdminLogisticsStats(params),
}));

vi.mock("@/core/hooks/useAdminShipments", () => ({
  useSyncTracking: () => ({
    mutate: vi.fn(),
    mutateAsync: vi.fn(),
    isPending: false,
  }),
  useCancelShipment: () => ({
    mutate: vi.fn(),
    mutateAsync: mockCancelMutateAsync,
    isPending: false,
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

  it("shows 'Prev. Shipment Cancelled' and active 'Pack' button when previous shipment was cancelled", () => {
    mockLogisticsData = {
      orders: [
        {
          id: "ord_cxl_ui_1",
          orderNumber: "OD-CXL-UI-1",
          createdAt: "2026-11-28T09:25:00.000Z",
          customer: {
            fullName: "Rohan Sharma",
            phone: "9876543210",
            city: "Pune",
            state: "Maharashtra",
            pincode: "411001",
          },
          paymentMethod: "payu",
          paymentStatus: "paid",
          orderStatus: "confirmed",
          fulfillmentStatus: "NEW",
          totalAmount: 4500,
          pricing: { total: 4500 },
          itemsCount: 1,
          items: [{ name: "Axor Helmet", sku: "AX-1", quantity: 1 }],
          shipment: {
            _id: "ship_cxl_ui_1",
            provider: "shiprocket",
            status: "CANCELLED",
            awb: "AWB_OLD_999",
          },
        },
      ],
      pagination: { totalCount: 1, page: 1, limit: 15, totalPages: 1 },
      last24Summary: { newOrders: 1, packedOrders: 0, inTransit: 0, delivered: 0, issues: 0 },
      overallPipeline: { pendingPackingTotal: 1, packedReadyTotal: 0, inTransitTotal: 0 },
    };

    render(<AdminLogisticsDashboard />);

    expect(screen.getByText(/Prev\. Shipment Cancelled/i)).toBeDefined();
    expect(screen.getByTitle("Pack order and send to courier")).toBeDefined();
  });

  it("opens ConfirmModal on Cancel click for a PACKED shipment and invokes cancelShipment mutation", async () => {
    mockLogisticsData = {
      orders: [
        {
          id: "ord_packed_cxl_1",
          orderNumber: "OD-PACKED-1",
          createdAt: "2026-11-28T09:25:00.000Z",
          customer: {
            fullName: "Rohan Sharma",
            phone: "9876543210",
            city: "Pune",
            state: "Maharashtra",
            pincode: "411001",
          },
          paymentMethod: "payu",
          paymentStatus: "paid",
          orderStatus: "packed",
          fulfillmentStatus: "PACKED",
          totalAmount: 4500,
          pricing: { total: 4500 },
          itemsCount: 1,
          items: [{ name: "Axor Helmet", sku: "AX-1", quantity: 1 }],
          shipment: {
            _id: "ship_packed_999",
            provider: "shiprocket",
            status: "SHIPMENT_CREATED",
          },
        },
      ],
      pagination: { totalCount: 1, page: 1, limit: 15, totalPages: 1 },
      last24Summary: { newOrders: 0, packedOrders: 1, inTransit: 0, delivered: 0, issues: 0 },
      overallPipeline: { pendingPackingTotal: 0, packedReadyTotal: 1, inTransitTotal: 0 },
    };

    render(<AdminLogisticsDashboard />);

    const cancelBtn = screen.getByTitle("Cancel shipment and re-pack from another warehouse");
    fireEvent.click(cancelBtn);

    expect(screen.getByText(/Cancel Shipment for #OD-PACKED-1\?/i)).toBeDefined();
    const confirmBtn = screen.getByRole("button", { name: /^Cancel Shipment$/i });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(mockCancelMutateAsync).toHaveBeenCalledWith({
        shipmentId: "ship_packed_999",
        reason: "Warehouse unavailable / re-routing",
      });
    });
  });

  it("shows lifetime deliveredTotal with Today subtitle and forwards From/To date filters to query hook", () => {
    mockLogisticsData = {
      orders: [],
      pagination: { totalCount: 0, page: 1, limit: 15, totalPages: 1 },
      last24Summary: { newOrders: 0, packedOrders: 0, inTransit: 0, delivered: 0, issues: 0 },
      overallPipeline: {
        pendingPackingTotal: 72,
        packedReadyTotal: 51,
        inTransitTotal: 78,
        deliveredTotal: 145,
        deliveredTodayTotal: 3,
        exceptionsTotal: 2,
      },
    };

    render(<AdminLogisticsDashboard />);

    expect(screen.getByText("145")).toBeDefined();
    expect(screen.getByText("Today: 3")).toBeDefined();
    expect(screen.getByRole("button", { name: "Filter by date range" })).toBeDefined();

    // Open custom date range popover and select Today shortcut
    fireEvent.click(screen.getByRole("button", { name: "Filter by date range" }));
    fireEvent.click(screen.getByRole("button", { name: "Today" }));

    const todayIst = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());

    expect(mockUseAdminLogisticsStats).toHaveBeenLastCalledWith(
      expect.objectContaining({
        page: 1,
        fromDate: todayIst,
        toDate: todayIst,
      })
    );
    expect(screen.queryByText("Today: 3")).toBeNull();
  });
});
