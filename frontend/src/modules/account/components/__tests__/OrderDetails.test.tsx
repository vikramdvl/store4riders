import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { OrderDetails } from "../OrderDetails";

let mockOrderState: any = {};

const baseShippedOrder = {
  _id: "674000000000000000a58b62",
  orderNumber: "A58B62",
  status: "shipped",
  paymentMethod: "payu",
  createdAt: "2026-11-20T10:30:00.000Z",
  pricing: {
    subtotal: 4999,
    shipping: 0,
    tax: 762,
    taxRate: 18,
    total: 4999,
  },
  shippingAddress: {
    fullName: "Vikram Kumar",
    street: "12 MG Road",
    city: "Bengaluru",
    state: "Karnataka",
    pincode: "560001",
    phone: "+919876543210",
  },
  items: [
    {
      _id: "item-1",
      productId: "prod-1",
      name: "Axor Apex Venomous Helmet",
      slug: "axor-apex-venomous-helmet",
      variantId: "Size: L",
      quantity: 1,
      unitPrice: 4999,
      image: "/helmet.jpg",
    },
  ],
};

const mockCancelOrderMutate = vi.fn();

vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({
    data: { success: true, data: mockOrderState },
    isLoading: false,
    error: null,
  }),
  useQueryClient: () => ({
    invalidateQueries: vi.fn(),
  }),
}));

vi.mock("next/image", () => ({
  default: ({ fill: _fill, ...props }: any) => <img {...props} alt={props.alt || ""} />,
}));

vi.mock("next/link", () => ({
  default: ({ children, href, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
    back: vi.fn(),
  }),
  usePathname: () => "/account/orders/674000000000000000a58b62",
  useSearchParams: () => new URLSearchParams(),
}));

let mockReturnWindowDays = 7;

vi.mock("@/core/hooks/usePaymentSettings", () => ({
  usePublicSettings: () => ({
    data: {
      enabledGateways: ["payu"],
      returnWindowDays: mockReturnWindowDays,
      exchangeShippingFee: 299,
      whatsappNumber: "+91 7263007788",
    },
  }),
}));

let mockShipmentsState: any[] = [];

vi.mock("@/core/hooks/useShipments", () => ({
  useOrderShipments: () => ({
    data: mockShipmentsState,
    isLoading: false,
  }),
}));

vi.mock("@/core/hooks/useOrderActions", () => ({
  useCancelOrder: () => ({
    mutate: mockCancelOrderMutate,
    isPending: false,
  }),
  usePayExchangeFee: () => ({
    mutate: vi.fn(),
    isPending: false,
  }),
  useRequestReturn: () => ({
    mutate: vi.fn(),
    isPending: false,
  }),
}));

vi.mock("../ExchangeOrderModal", () => ({
  ExchangeOrderModal: () => null,
}));

vi.mock("@/modules/checkout/components/DirectUpiModal", () => ({
  DirectUpiModal: () => null,
}));

describe("OrderDetails — Clean Flipkart-Style Order Detail UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockOrderState = { ...baseShippedOrder };
    mockShipmentsState = [];
    mockReturnWindowDays = 7;
  });

  it("renders order header, tracking route link, items, payment breakdown, live courier ETD, and hides Cancel button when shipped", () => {
    const futureEtd = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
    mockShipmentsState = [
      {
        _id: "ship_live_1",
        shipmentType: "forward",
        provider: "delhivery",
        courierName: "Delhivery Surface",
        awb: "142890111222",
        status: "OUT_FOR_DELIVERY",
        estimatedDeliveryDate: futureEtd,
      },
    ];
    render(<OrderDetails orderId="674000000000000000a58b62" />);

    expect(screen.getByText(/Order #A58B62/i)).toBeInTheDocument();
    expect(screen.getByText("In Transit")).toBeInTheDocument();
    expect(screen.getByText("Delhivery Surface")).toBeInTheDocument();
    expect(screen.getByText(/AWB: 142890111222/i)).toBeInTheDocument();
    expect(screen.getByText(/Expected by/i)).toBeInTheDocument();
    expect(screen.getByText("Axor Apex Venomous Helmet")).toBeInTheDocument();
    expect(screen.getByText("Size: L")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /cancel order/i })).not.toBeInTheDocument();
    expect(screen.getByText(/self-cancellation closes once an order is packed or shipped/i)).toBeInTheDocument();
    expect(screen.queryByText(/refuse delivery|doorstep|reach out via whatsapp/i)).not.toBeInTheDocument();

    const trackLink = screen.getByRole("link", { name: /track shipment/i });
    expect(trackLink).toHaveAttribute(
      "href",
      "/account/orders/674000000000000000a58b62/tracking"
    );

    const supportLink = screen.getByRole("link", { name: /rider support/i });
    expect(supportLink).toHaveAttribute("href", "/contact-store4riders?from=orders");

    const policyLink = screen.getByRole("link", { name: /exchange policy/i });
    expect(policyLink).toHaveAttribute("href", "/returns-replacements-store4riders");
  });

  it("lets customer cancel a confirmed order with reason selection and refund transparency", () => {
    mockOrderState = { ...baseShippedOrder, status: "confirmed" };
    render(<OrderDetails orderId="674000000000000000a58b62" />);

    const cancelBtn = screen.getByRole("button", { name: /cancel order/i });
    fireEvent.click(cancelBtn);

    expect(screen.getByText(/Automatic Online Refund/i)).toBeInTheDocument();
    const confirmBtn = screen.getByRole("button", { name: /confirm cancel order/i });
    fireEvent.click(confirmBtn);

    expect(mockCancelOrderMutate).toHaveBeenCalledWith(
      {
        orderId: "674000000000000000a58b62",
        reason: "Ordered by mistake / Changed my mind",
      },
      expect.any(Object)
    );
  });

  it("displays cancellation reason and automatic refund ledger summary on cancelled orders", () => {
    mockOrderState = {
      ...baseShippedOrder,
      status: "cancelled",
      cancelReason: "Ordered wrong size or model",
      paymentSummary: {
        id: "pay_1",
        gateway: "payu",
        status: "refunded",
        amount: 4999,
        totalRefunded: 4999,
        refundableAmount: 0,
        refunds: [{ refundId: "PAYU_REF_777", amount: 4999 }],
      },
    };
    render(<OrderDetails orderId="674000000000000000a58b62" />);

    expect(screen.getByText("Order Cancelled")).toBeInTheDocument();
    expect(screen.getByText(/Ordered wrong size or model/i)).toBeInTheDocument();
    expect(screen.getByText(/Refund Initiated:/i)).toBeInTheDocument();
    expect(screen.getByText(/PAYU_REF_777/i)).toBeInTheDocument();
  });

  it("hides Cancel Order immediately once order status becomes packed", () => {
    mockOrderState = { ...baseShippedOrder, status: "packed" };
    render(<OrderDetails orderId="674000000000000000a58b62" />);

    expect(screen.queryByRole("button", { name: /cancel order/i })).not.toBeInTheDocument();
    expect(screen.getByText(/self-cancellation closes once an order is packed or shipped/i)).toBeInTheDocument();
    expect(screen.queryByText(/refuse delivery|doorstep|reach out via whatsapp/i)).not.toBeInTheDocument();
  });

  it("hides Cancel Order immediately when Logistic pushes a Shiprocket shipment (SHIPMENT_CREATED)", () => {
    mockOrderState = { ...baseShippedOrder, status: "processing" };
    mockShipmentsState = [
      {
        _id: "ship_sr_opt_b",
        shipmentType: "forward",
        provider: "shiprocket",
        courierName: "Shiprocket Dashboard",
        status: "SHIPMENT_CREATED",
      },
    ];
    render(<OrderDetails orderId="674000000000000000a58b62" />);

    expect(screen.queryByRole("button", { name: /cancel order/i })).not.toBeInTheDocument();
    expect(screen.getByText(/self-cancellation closes once an order is packed or shipped/i)).toBeInTheDocument();
    expect(screen.queryByText(/refuse delivery|doorstep|reach out via whatsapp/i)).not.toBeInTheDocument();
  });

  it("shows Request Exchange within Admin 2-day deliveredAt window and Exchange Closed (2d) once expired", () => {
    mockReturnWindowDays = 2;
    mockOrderState = {
      ...baseShippedOrder,
      status: "delivered",
      deliveredAt: new Date(Date.now() - 1 * 24 * 60 * 60 * 1000).toISOString(),
    };
    const { rerender } = render(<OrderDetails orderId="674000000000000000a58b62" />);
    expect(screen.getAllByRole("button", { name: /request exchange/i }).length).toBeGreaterThan(0);

    mockOrderState = {
      ...baseShippedOrder,
      status: "delivered",
      deliveredAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString(),
    };
    rerender(<OrderDetails orderId="674000000000000000a58b62" />);
    expect(screen.queryByRole("button", { name: /request exchange/i })).not.toBeInTheDocument();
    expect(screen.getAllByText("Exchange Closed (2d)").length).toBeGreaterThan(0);
  });

  it("shows Exchange Completed badge (not Exchange Active) and resolves Reverse Pickup AWB or Not provided", () => {
    mockOrderState = {
      ...baseShippedOrder,
      status: "returned",
      exchanges: [
        {
          exchangeId: "ex_1",
          stage: "completed",
          reasonType: "size_too_large",
          shippingFee: 299,
          shippingFeeStatus: "paid_online",
          replacementAwb: "77358736082",
        },
      ],
    };
    mockShipmentsState = [
      {
        _id: "ship_rev_1",
        shipmentType: "reverse",
        courierName: "Delhivery",
        awb: "REV-AWB-12345",
      },
    ];
    const { rerender } = render(<OrderDetails orderId="674000000000000000a58b62" />);
    expect(screen.queryByText("Exchange Active")).not.toBeInTheDocument();
    expect(screen.getAllByText("Exchange Completed").length).toBeGreaterThan(0);
    expect(screen.getByText(/Delhivery: REV-AWB-12345/)).toBeInTheDocument();
    expect(screen.queryByText("Pending assignment")).not.toBeInTheDocument();

    // When completed without any reverse AWB, show "Not provided" instead of "Pending assignment"
    mockShipmentsState = [];
    rerender(<OrderDetails orderId="674000000000000000a58b62" />);
    expect(screen.getByText("Not provided")).toBeInTheDocument();
    expect(screen.queryByText("Pending assignment")).not.toBeInTheDocument();
  });
});
