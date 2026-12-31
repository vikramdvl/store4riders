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

    expect(screen.getAllByText(/Refunded/i).length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByTitle("Pack order and send to courier")).toBeNull();
  });

  it.each([
    { orderStatus: "failed", paymentStatus: "failed", label: /Failed/i, actionText: /Unpaid/i },
    { orderStatus: "cancelled", paymentStatus: "cancelled", label: /Cancelled/i, actionText: /Cancelled/i },
  ])("blocks Pack and shows accurate badge for $orderStatus orders", ({ orderStatus, paymentStatus, label, actionText }) => {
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
    expect(screen.getAllByText(actionText).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByTitle("Pack order and send to courier")).toBeNull();
  });

  it("shows Cancel Req Pending · Hold badge and Hold · Review action instead of Pack when cancellationRequest is pending", () => {
    mockLogisticsData = {
      orders: [
        {
          id: "ord_cancel_hold",
          orderNumber: "OD-HOLD-1",
          createdAt: "2026-12-28T09:25:00.000Z",
          customer: {
            fullName: "Vikram Rider",
            phone: "9876543210",
            city: "Pune",
            state: "Maharashtra",
            pincode: "411001",
          },
          paymentMethod: "payu",
          paymentStatus: "paid",
          orderStatus: "confirmed",
          fulfillmentStatus: "NEW",
          cancellationRequest: {
            status: "pending",
            reason: "Ordered wrong size",
            requestedAt: "2026-12-28T10:00:00.000Z",
          },
          totalAmount: 4500,
          pricing: { total: 4500 },
          itemsCount: 1,
          items: [{ name: "Helmet", sku: "HL-1", quantity: 1 }],
          shipment: null,
        },
      ],
      pagination: { totalCount: 1, page: 1, limit: 15, totalPages: 1 },
      last24Summary: { newOrders: 1, packedOrders: 0, inTransit: 0, delivered: 0, issues: 0 },
      overallPipeline: { pendingPackingTotal: 1, packedReadyTotal: 0, inTransitTotal: 0, cancelRequestTotal: 1 },
    };

    render(<AdminLogisticsDashboard />);

    expect(screen.getByText(/Cancel Req Pending · Hold/i)).toBeDefined();
    expect(screen.getByRole("link", { name: /Hold · Review/i })).toHaveAttribute("href", "/admin/orders/ord_cancel_hold");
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

  it("renders WhatsApp Confirm Your Order Message Sent badge with IST timestamp tooltip when confirmedWaSentAt is present", () => {
    const sentIso = "2026-12-28T09:30:00.000Z";
    mockLogisticsData = {
      orders: [
        {
          id: "ord_wa_123",
          orderNumber: "OD-S4R-WA1",
          createdAt: "2026-12-28T09:29:00.000Z",
          customer: {
            fullName: "Vikram Kumar",
            phone: "9876543210",
            city: "Pune",
            state: "Maharashtra",
            pincode: "411001",
          },
          paymentMethod: "payu",
          paymentStatus: "paid",
          orderStatus: "confirmed",
          whatsappVerificationStatus: "sent",
          confirmedWaSentAt: sentIso,
          fulfillmentStatus: "NEW",
          totalAmount: 5000,
          pricing: { total: 5000 },
          itemsCount: 1,
          items: [{ name: "Rynox Jacket", sku: "RYX-1", quantity: 1 }],
          shipment: null,
        },
      ],
      pagination: { totalCount: 1, page: 1, limit: 15, totalPages: 1 },
      last24Summary: { newOrders: 1, packedOrders: 0, inTransit: 0, delivered: 0, issues: 0 },
      overallPipeline: { pendingPackingTotal: 1, packedReadyTotal: 0, inTransitTotal: 0 },
    };

    render(<AdminLogisticsDashboard />);

    const badgeText = screen.getByText("WhatsApp Confirm Your Order Message Sent");
    expect(badgeText).toBeDefined();
    const badgeEl = badgeText.closest("span[title]");
    expect(badgeEl?.getAttribute("title")).toContain("IST");
  });

  it("renders courier-only issue badge (NDR) for paid orders and hides it for searched unpaid orders even with fulfillmentStatus ISSUE", () => {
    mockLogisticsData = {
      orders: [
        {
          id: "ord_ndr_paid",
          orderNumber: "OD-NDR-1",
          createdAt: "2026-12-28T09:00:00.000Z",
          customer: {
            fullName: "Amit Rider",
            phone: "9876543210",
            city: "Pune",
            state: "Maharashtra",
            pincode: "411001",
          },
          paymentMethod: "payu",
          paymentStatus: "paid",
          orderStatus: "shipped",
          fulfillmentStatus: "ISSUE",
          totalAmount: 3200,
          pricing: { total: 3200 },
          itemsCount: 1,
          items: [{ name: "Riding Jacket", sku: "RJ-1", quantity: 1 }],
          shipment: {
            id: "ship_ndr_1",
            awb: "AWB123",
            provider: "shiprocket",
            courierName: "Delhivery",
            status: "NDR",
          },
        },
        {
          id: "ord_unpaid_ndr_edge",
          orderNumber: "OD-UNPAID-EDGE",
          createdAt: "2026-12-28T09:05:00.000Z",
          customer: {
            fullName: "Test Unpaid",
            phone: "9876543211",
            city: "Mumbai",
            state: "Maharashtra",
            pincode: "400001",
          },
          paymentMethod: "payu",
          paymentStatus: "pending",
          orderStatus: "pending_payment",
          fulfillmentStatus: "ISSUE",
          totalAmount: 1999,
          pricing: { total: 1999 },
          itemsCount: 1,
          items: [{ name: "Gloves", sku: "GLV-9", quantity: 1 }],
          shipment: {
            id: "ship_ignored",
            awb: "AWB999",
            provider: "shiprocket",
            courierName: "Delhivery",
            status: "RTO_INITIATED",
          },
        },
      ],
      pagination: { totalCount: 2, page: 1, limit: 15, totalPages: 1 },
      last24Summary: { newOrders: 0, packedOrders: 0, inTransit: 0, delivered: 0, issues: 1 },
      overallPipeline: { pendingPackingTotal: 0, packedReadyTotal: 0, inTransitTotal: 0, exceptionsTotal: 1 },
    };

    render(<AdminLogisticsDashboard />);

    // Paid courier issue order MUST show NDR badge
    expect(screen.getByText("NDR (Delivery Attempt Failed)")).toBeDefined();

    // Unpaid order MUST show Payment Pending and MUST NOT show RTO Initiated courier badge
    expect(screen.getAllByText(/Payment Pending/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText("RTO Initiated")).toBeNull();
  });
});
