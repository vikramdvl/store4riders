import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { OrderHistory } from "../OrderHistory";

const mockReplace = vi.fn();
let mockSearchParams = new URLSearchParams();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mockReplace }),
  usePathname: () => "/account/orders",
  useSearchParams: () => mockSearchParams,
}));

vi.mock("next/link", () => ({
  default: ({ children, href, ...props }: any) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("next/image", () => ({
  default: (props: any) => <img {...props} alt={props.alt || ""} />,
}));

vi.mock("@/core/hooks/usePaymentSettings", () => ({
  usePublicSettings: () => ({ data: { returnWindowDays: 7 } }),
}));

const sampleOrders = [
  {
    _id: "ord-1",
    orderNumber: "OD-S4R-1001",
    status: "processing",
    createdAt: "2026-12-10T10:00:00.000Z",
    pricing: { total: 1999 },
    items: [{ name: "Riding Gloves", quantity: 1, unitPrice: 1999 }],
  },
  {
    _id: "ord-1b",
    orderNumber: "OD-S4R-1001B",
    status: "shipped",
    createdAt: "2026-12-10T09:00:00.000Z",
    pricing: { total: 2499 },
    items: [{ name: "Riding Boots", quantity: 1, unitPrice: 2499 }],
  },
  {
    _id: "ord-2",
    orderNumber: "OD-S4R-1002",
    status: "delivered",
    createdAt: "2026-12-09T10:00:00.000Z",
    pricing: { total: 4999 },
    items: [{ name: "Touring Helmet", quantity: 1, unitPrice: 4999 }],
  },
  {
    _id: "ord-3",
    orderNumber: "OD-S4R-1003",
    status: "return_requested",
    createdAt: "2026-12-08T10:00:00.000Z",
    pricing: { total: 2999 },
    items: [{ name: "Riding Jacket", quantity: 1, unitPrice: 2999 }],
  },
  {
    _id: "ord-4",
    orderNumber: "OD-S4R-1004",
    status: "cancelled",
    createdAt: "2026-12-07T10:00:00.000Z",
    pricing: { total: 999 },
    items: [{ name: "Balaclava", quantity: 1, unitPrice: 999 }],
  },
  {
    _id: "ord-5",
    orderNumber: "OD-S4R-1005",
    status: "pending_payment",
    createdAt: "2026-12-06T10:00:00.000Z",
    pricing: { total: 500 },
    items: [{ name: "Unpaid Item", quantity: 1, unitPrice: 500 }],
  },
];

vi.mock("@/core/hooks/useAccount", () => ({
  useMyOrders: () => ({
    data: sampleOrders,
    isLoading: false,
    error: null,
  }),
}));

describe("OrderHistory", () => {
  beforeEach(() => {
    mockReplace.mockClear();
    mockSearchParams = new URLSearchParams();
  });

  const renderWithQuery = () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    return render(
      <QueryClientProvider client={queryClient}>
        <OrderHistory />
      </QueryClientProvider>
    );
  };

  it("renders accurate tab counts excluding unpaid attempts", () => {
    renderWithQuery();

    expect(screen.getByRole("tab", { name: /All Orders/i })).toHaveTextContent("5");
    expect(screen.getByRole("tab", { name: /Processing/i })).toHaveTextContent("1");
    expect(screen.getByRole("tab", { name: /In Transit/i })).toHaveTextContent("1");
    expect(screen.getByRole("tab", { name: /Delivered/i })).toHaveTextContent("1");
    expect(screen.getByRole("tab", { name: /Exchanges/i })).toHaveTextContent("1");
    expect(screen.getByRole("tab", { name: /Cancelled/i })).toHaveTextContent("1");
  });

  it("filters orders and syncs URL query param when switching tabs", () => {
    renderWithQuery();

    fireEvent.click(screen.getByRole("tab", { name: /Delivered/i }));
    expect(mockReplace).toHaveBeenCalledWith("/account/orders?tab=delivered", { scroll: false });
    expect(screen.getByText("#OD-S4R-1002")).toBeInTheDocument();
    expect(screen.queryByText("#OD-S4R-1001")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /Cancelled/i }));
    expect(mockReplace).toHaveBeenCalledWith("/account/orders?tab=cancelled", { scroll: false });
    expect(screen.getByText("#OD-S4R-1004")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /All Orders/i }));
    expect(mockReplace).toHaveBeenCalledWith("/account/orders", { scroll: false });
  });

  it("initializes active tab from URL ?tab= query param", () => {
    mockSearchParams = new URLSearchParams("tab=exchanges");
    renderWithQuery();

    expect(screen.getByRole("tab", { name: /Exchanges/i })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("#OD-S4R-1003")).toBeInTheDocument();
    expect(screen.queryByText("#OD-S4R-1001")).not.toBeInTheDocument();
  });
});
