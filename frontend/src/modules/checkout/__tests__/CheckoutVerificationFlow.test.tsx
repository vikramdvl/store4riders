import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CheckoutPageModule } from "../components/CheckoutPageModule";
import { CheckoutCallbackModule } from "../components/CheckoutCallbackModule";
import * as checkoutHooks from "@/core/hooks/useCheckout";
import {
  savePendingPaymentOrder,
  loadPendingPaymentOrder,
  clearPendingPaymentOrder,
  PENDING_ORDER_STORAGE_KEY,
  launchGatewayPayment,
  getOrCreateCheckoutIdempotencyKey,
  clearCheckoutIdempotencyKey,
  publishPaymentWindowResult,
  subscribePaymentWindowResult,
} from "@/core/utils/paymentSubmit";

const mockPush = vi.fn();
let currentSearchParams = new URLSearchParams();

vi.mock("react-dom", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-dom")>();
  return {
    ...actual,
    preload: vi.fn(),
  };
});

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
  useSearchParams: () => currentSearchParams,
}));

vi.mock("next/image", () => ({
  default: ({ fill: _fill, priority: _priority, unoptimized: _unoptimized, ...props }: any) => (
    <img {...props} alt={props.alt || ""} />
  ),
}));

vi.mock("next/link", () => ({
  default: ({ children, href, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("@/modules/homepage/components/TopBanner", () => ({
  default: () => <div data-testid="top-banner" />,
}));
vi.mock("@/modules/homepage/components/Navbar", () => ({
  default: () => <nav data-testid="navbar" />,
}));
vi.mock("@/modules/homepage/components/Footer", () => ({
  default: () => <footer data-testid="footer" />,
}));
vi.mock("@/components/ui/Breadcrumb", () => ({
  Breadcrumb: () => <div data-testid="breadcrumb" />,
}));

const mockClearCart = vi.fn();
let mockCartState: any = {
  items: [
    {
      productId: "prod-1",
      quantity: 1,
      price: 2500,
      product: { name: "Riding Gloves", weight: 0.5 },
    },
  ],
  clearCart: mockClearCart,
  isLoaded: true,
};

vi.mock("@/stores/useCartStore", () => ({
  useCartStore: () => mockCartState,
}));

let mockAuthUser: any = null;
let mockAuthHasHydrated = true;
let mockFinishHydrationCb: (() => void) | null = null;

vi.mock("@/stores/useAuthStore", () => ({
  useAuthStore: Object.assign(
    () => ({ user: mockAuthUser }),
    {
      persist: {
        hasHydrated: () => mockAuthHasHydrated,
        onFinishHydration: (cb: () => void) => {
          mockFinishHydrationCb = cb;
          return () => {
            if (mockFinishHydrationCb === cb) mockFinishHydrationCb = null;
          };
        },
      },
    }
  ),
}));

vi.mock("@/core/hooks/useCoupons", () => ({
  useValidateCoupon: () => ({ mutateAsync: vi.fn(), isPending: false }),
  usePublicCoupons: () => ({ data: [] }),
}));

vi.mock("@/core/hooks/useAddresses", () => ({
  useUserAddresses: () => ({ data: [] }),
  useAddAddress: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateAddress: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeleteAddress: () => ({ mutateAsync: vi.fn() }),
}));

vi.mock("@/core/hooks/usePaymentSettings", () => ({
  usePublicSettings: () => ({
    data: {
      enabledGateways: ["payu", "ccavenue", "snapmint", "cod"],
      snapmintMinOrderValue: 0,
      shippingCost: 0,
      freeShippingThreshold: 0,
    },
    isLoading: false,
  }),
}));

vi.mock("@/core/hooks/usePincodeLookup", () => ({
  usePincodeLookup: () => ({ data: undefined, isLoading: false }),
}));

vi.mock("@/core/hooks/useIndianStates", () => ({
  useIndianStates: () => ({ data: ["Karnataka", "Maharashtra", "Delhi"], isLoading: false }),
}));

vi.mock("@/core/hooks/useProducts", () => ({
  useProductsBySkus: () => ({ data: [] }),
}));

vi.mock("@/core/hooks/useCheckout", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/core/hooks/useCheckout")>();
  return {
    ...actual,
    syncOrderPaymentStatus: vi.fn(),
    useCheckout: () => ({
      mutate: vi.fn(),
      mutateAsync: vi.fn(),
      isPending: false,
    }),
  };
});

describe("Checkout Auto-Verification & Callback Flow Edge Cases", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(checkoutHooks.syncOrderPaymentStatus).mockReset();
    clearPendingPaymentOrder();
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
    currentSearchParams = new URLSearchParams();
    mockCartState = {
      items: [
        {
          productId: "prod-1",
          quantity: 1,
          price: 2500,
          product: { name: "Riding Gloves", weight: 0.5 },
        },
      ],
      clearCart: mockClearCart,
      isLoaded: true,
    };
    window.scrollTo = vi.fn() as any;
    window.history.replaceState = vi.fn();
  });

  afterEach(() => {
    vi.useRealTimers();
    clearPendingPaymentOrder();
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
  });

  it("shows gateway-agnostic verification view on ?verifying=true without redirecting empty cart, and confirms automatically on retry", async () => {
    mockCartState = {
      items: [],
      clearCart: mockClearCart,
      isLoaded: true,
    };
    currentSearchParams = new URLSearchParams("verifying=true&orderId=OD-S4R-9001");

    vi.mocked(checkoutHooks.syncOrderPaymentStatus)
      .mockResolvedValueOnce({
        status: "pending_payment",
        orderNumber: "OD-S4R-9001",
        paymentMethod: "ccavenue",
        isConfirmed: false,
        isPending: true,
        gatewayStatus: "pending",
        message: "Pending at bank",
      })
      .mockResolvedValueOnce({
        status: "confirmed",
        orderNumber: "OD-S4R-9001",
        paymentMethod: "ccavenue",
        isConfirmed: true,
        isPending: false,
        gatewayStatus: "confirmed",
        message: "Payment captured!",
      });

    render(<CheckoutPageModule />);

    expect(await screen.findByText(/CONFIRMING YOUR PAYMENT\.\.\./i)).toBeInTheDocument();
    expect(await screen.findByText(/CCAvenue & your bank/i)).toBeInTheDocument();
    expect(mockPush).not.toHaveBeenCalledWith("/cart");

    // Trigger manual check button immediately to simulate user/timer resolution without real-timer wait
    const checkBtn = screen.getByRole("button", { name: /Check Status Now|Checking Bank Status/i });
    fireEvent.click(checkBtn);

    await waitFor(() => {
      expect(screen.getByText(/PAYMENT SUCCESS!/i)).toBeInTheDocument();
    });
    expect(mockClearCart).toHaveBeenCalledTimes(1);
  });

  it("transitions to failure banner with reason without losing cart or re-polling when verification returns declined", async () => {
    currentSearchParams = new URLSearchParams("verifying=true&orderId=OD-S4R-9002");

    vi.mocked(checkoutHooks.syncOrderPaymentStatus).mockResolvedValue({
      status: "failed",
      orderNumber: "OD-S4R-9002",
      paymentMethod: "snapmint",
      isConfirmed: false,
      isPending: false,
      gatewayStatus: "failed",
      failureReason: "Cardless EMI rejected",
      message: "Declined",
    });

    render(<CheckoutPageModule />);

    await waitFor(() => {
      expect(screen.getByText(/Payment Unsuccessful or Bank Declined/i)).toBeInTheDocument();
    });

    expect(screen.getByText(/Cardless EMI rejected/i)).toBeInTheDocument();
    expect(mockClearCart).not.toHaveBeenCalled();
    // Should only invoke syncOrderPaymentStatus once (no redundant re-poll from CheckoutPaymentStep)
    expect(checkoutHooks.syncOrderPaymentStatus).toHaveBeenCalledTimes(1);
  });

  it("re-checks bank status immediately on browser visibilitychange when returning from UPI/banking app", async () => {
    vi.useFakeTimers();
    currentSearchParams = new URLSearchParams("verifying=true&orderId=OD-S4R-9003");

    vi.mocked(checkoutHooks.syncOrderPaymentStatus)
      .mockResolvedValueOnce({
        status: "pending_payment",
        orderNumber: "OD-S4R-9003",
        paymentMethod: "payu",
        isConfirmed: false,
        isPending: true,
        gatewayStatus: "pending",
        message: "Awaiting UPI approval",
      })
      .mockResolvedValueOnce({
        status: "confirmed",
        orderNumber: "OD-S4R-9003",
        paymentMethod: "payu",
        isConfirmed: true,
        isPending: false,
        gatewayStatus: "confirmed",
        message: "Captured via UPI",
      });

    await act(async () => {
      render(<CheckoutPageModule />);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(checkoutHooks.syncOrderPaymentStatus).toHaveBeenCalledTimes(1);

    // Advance past 1200ms focus/visibility throttle (before scheduled 1500ms retry fires)
    await act(async () => {
      vi.advanceTimersByTime(1300);
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        value: "visible",
      });
      document.dispatchEvent(new Event("visibilitychange"));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(checkoutHooks.syncOrderPaymentStatus).toHaveBeenCalledTimes(2);
    expect(screen.getByText(/PAYMENT SUCCESS!/i)).toBeInTheDocument();
  });

  it("exhausts progressive backoff schedule across 7 checks (~29.5s) and shows pending timeout helper cleanly", async () => {
    vi.useFakeTimers();
    currentSearchParams = new URLSearchParams("verifying=true&orderId=OD-S4R-9004");

    vi.mocked(checkoutHooks.syncOrderPaymentStatus).mockResolvedValue({
      status: "pending_payment",
      orderNumber: "OD-S4R-9004",
      paymentMethod: "payu",
      isConfirmed: false,
      isPending: true,
      gatewayStatus: "pending",
      message: "Still processing",
    });

    await act(async () => {
      render(<CheckoutPageModule />);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(checkoutHooks.syncOrderPaymentStatus).toHaveBeenCalledTimes(1);

    // Advance through [1500, 2500, 3500, 5000, 7000, 10000] step by step
    for (const delay of [1500, 2500, 3500, 5000, 7000, 10000]) {
      await act(async () => {
        vi.advanceTimersByTime(delay);
        await Promise.resolve();
        await Promise.resolve();
      });
    }

    expect(checkoutHooks.syncOrderPaymentStatus).toHaveBeenCalledTimes(7);
    expect(screen.getByText(/Bank Confirmation Still Processing/i)).toBeInTheDocument();
    expect(screen.getByText(/please do not pay again/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Re-check Payment Status with Bank/i })).not.toBeInTheDocument();
    expect(mockClearCart).not.toHaveBeenCalled();
  });

  it("CheckoutCallbackModule routes pending status straight to /checkout?verifying=true", () => {
    currentSearchParams = new URLSearchParams("status=pending&orderId=OD-CB-555");
    render(<CheckoutCallbackModule />);

    expect(screen.getByText(/Verifying Payment Status/i)).toBeInTheDocument();
    expect(mockPush).toHaveBeenCalledWith("/checkout?verifying=true&orderId=OD-CB-555");
  });

  it("keeps polling through transient sync network errors and confirms once bank recovers", async () => {
    vi.useFakeTimers();
    currentSearchParams = new URLSearchParams("verifying=true&orderId=OD-NET-1");

    vi.mocked(checkoutHooks.syncOrderPaymentStatus)
      .mockRejectedValueOnce(new Error("Network error"))
      .mockResolvedValueOnce({
        status: "confirmed",
        orderNumber: "OD-NET-1",
        paymentMethod: "payu",
        isConfirmed: true,
        isPending: false,
        gatewayStatus: "confirmed",
        message: "Confirmed after retry!",
      });

    await act(async () => {
      render(<CheckoutPageModule />);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(checkoutHooks.syncOrderPaymentStatus).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/CONFIRMING YOUR PAYMENT\.\.\./i)).toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(1500);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(checkoutHooks.syncOrderPaymentStatus).toHaveBeenCalledTimes(2);
    expect(screen.getByText(/PAYMENT SUCCESS!/i)).toBeInTheDocument();
    expect(mockClearCart).toHaveBeenCalledTimes(1);
  });

  it("renders confirmation screen immediately on ?success=true and resolves actual gateway method non-blockingly", async () => {
    currentSearchParams = new URLSearchParams("success=true&orderId=OD-S4R-CC99");
    vi.mocked(checkoutHooks.syncOrderPaymentStatus).mockResolvedValue({
      status: "confirmed",
      orderNumber: "OD-S4R-CC99",
      paymentMethod: "ccavenue",
      isConfirmed: true,
      isPending: false,
      gatewayStatus: "confirmed",
      message: "Confirmed",
    });

    render(<CheckoutPageModule />);

    expect(await screen.findByText(/PAYMENT SUCCESS!/i)).toBeInTheDocument();
    expect(screen.getByText(/#OD-S4R-CC99/i)).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText("CCAVENUE")).toBeInTheDocument();
    });
  });

  it("shows weak-network notice when offline/slow-internet fails check and auto-confirms when online event fires", async () => {
    vi.useFakeTimers();
    currentSearchParams = new URLSearchParams("verifying=true&orderId=OD-S4R-NETDROP");

    vi.mocked(checkoutHooks.syncOrderPaymentStatus)
      .mockRejectedValueOnce(new Error("timeout of 12000ms exceeded"))
      .mockResolvedValueOnce({
        status: "confirmed",
        orderNumber: "OD-S4R-NETDROP",
        paymentMethod: "payu",
        isConfirmed: true,
        isPending: false,
        gatewayStatus: "confirmed",
        message: "Confirmed after reconnect!",
      });

    await act(async () => {
      render(<CheckoutPageModule />);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByText(/Weak or disconnected internet detected/i)).toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(1300);
      Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
      window.dispatchEvent(new Event("online"));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(checkoutHooks.syncOrderPaymentStatus).toHaveBeenCalledTimes(2);
    expect(screen.getByText(/PAYMENT SUCCESS!/i)).toBeInTheDocument();
  });

  it("recovers and auto-confirms an in-flight payment after device switch-off / tab crash when reopening clean /checkout", async () => {
    savePendingPaymentOrder({
      orderNumber: "OD-CRASH-101",
      gatewayOrderId: "TXN-CRASH-101",
      paymentMethod: "payu",
    });
    // Simulate backend webhook already cleared DB cart while customer's phone was off
    mockCartState = {
      items: [],
      clearCart: mockClearCart,
      isLoaded: true,
    };
    currentSearchParams = new URLSearchParams();

    vi.mocked(checkoutHooks.syncOrderPaymentStatus).mockResolvedValueOnce({
      status: "confirmed",
      orderNumber: "OD-CRASH-101",
      paymentMethod: "payu",
      isConfirmed: true,
      isPending: false,
      gatewayStatus: "confirmed",
      message: "Captured via webhook while offline",
    });

    render(<CheckoutPageModule />);

    expect(await screen.findByText(/PAYMENT SUCCESS!/i)).toBeInTheDocument();
    expect(screen.getByText(/#OD-CRASH-101/i)).toBeInTheDocument();
    expect(checkoutHooks.syncOrderPaymentStatus).toHaveBeenCalledWith("OD-CRASH-101");
    expect(mockPush).not.toHaveBeenCalledWith("/cart");
    expect(mockClearCart).toHaveBeenCalled();
    expect(loadPendingPaymentOrder()).toBeNull();
  });

  it("resumes verification polling when reopening /checkout after browser kill while gateway settlement is still pending", async () => {
    savePendingPaymentOrder({
      orderNumber: "OD-CRASH-202",
      gatewayOrderId: "TXN-CRASH-202",
      paymentMethod: "ccavenue",
    });
    currentSearchParams = new URLSearchParams();

    vi.mocked(checkoutHooks.syncOrderPaymentStatus)
      .mockResolvedValueOnce({
        status: "pending_payment",
        orderNumber: "OD-CRASH-202",
        paymentMethod: "ccavenue",
        isConfirmed: false,
        isPending: true,
        gatewayStatus: "pending",
        message: "Still awaiting settlement",
      })
      .mockResolvedValueOnce({
        status: "pending_payment",
        orderNumber: "OD-CRASH-202",
        paymentMethod: "ccavenue",
        isConfirmed: false,
        isPending: true,
        gatewayStatus: "pending",
        message: "Still awaiting settlement",
      })
      .mockResolvedValueOnce({
        status: "confirmed",
        orderNumber: "OD-CRASH-202",
        paymentMethod: "ccavenue",
        isConfirmed: true,
        isPending: false,
        gatewayStatus: "confirmed",
        message: "Settled!",
      });

    render(<CheckoutPageModule />);

    expect(await screen.findByText(/CONFIRMING YOUR PAYMENT\.\.\./i)).toBeInTheDocument();
    expect(screen.getByText(/Order Ref: #OD-CRASH-202/i)).toBeInTheDocument();

    const checkBtn = await screen.findByRole("button", { name: /Check Status Now/i });
    fireEvent.click(checkBtn);

    expect(await screen.findByText(/PAYMENT SUCCESS!/i)).toBeInTheDocument();
    expect(loadPendingPaymentOrder()).toBeNull();
  });

  it("holds crash recovery in verification mode when rebooted offline and auto-confirms once internet reconnects", async () => {
    vi.useFakeTimers();
    savePendingPaymentOrder({
      orderNumber: "OD-CRASH-OFFLINE",
      gatewayOrderId: "TXN-OFF-1",
      paymentMethod: "payu",
    });
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    currentSearchParams = new URLSearchParams();

    vi.mocked(checkoutHooks.syncOrderPaymentStatus)
      .mockRejectedValueOnce(new Error("Network error"))
      .mockResolvedValueOnce({
        status: "confirmed",
        orderNumber: "OD-CRASH-OFFLINE",
        paymentMethod: "payu",
        isConfirmed: true,
        isPending: false,
        gatewayStatus: "confirmed",
        message: "Confirmed after reconnect",
      });

    await act(async () => {
      render(<CheckoutPageModule />);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByText(/CONFIRMING YOUR PAYMENT\.\.\./i)).toBeInTheDocument();
    expect(screen.getByText(/Weak or disconnected internet detected/i)).toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(1300);
      Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
      window.dispatchEvent(new Event("online"));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByText(/PAYMENT SUCCESS!/i)).toBeInTheDocument();
    expect(loadPendingPaymentOrder()).toBeNull();
  });

  it("ignores expired (>2h) persisted pending payment records without blocking normal checkout", () => {
    window.localStorage.setItem(
      PENDING_ORDER_STORAGE_KEY,
      JSON.stringify({
        orderNumber: "OD-STALE-OLD",
        paymentMethod: "payu",
        createdAt: Date.now() - 3 * 60 * 60 * 1000,
      })
    );

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    expect(loadPendingPaymentOrder()).toBeNull();
    render(
      <QueryClientProvider client={queryClient}>
        <CheckoutPageModule />
      </QueryClientProvider>
    );
    expect(checkoutHooks.syncOrderPaymentStatus).not.toHaveBeenCalled();
  });

  it("clears persisted pending order silently without error or verifying banners when user backed out before paying (not_initiated)", async () => {
    savePendingPaymentOrder({
      orderNumber: "OD-BACK-1",
      gatewayOrderId: "TXN-BACK-1",
      paymentMethod: "payu",
    });
    currentSearchParams = new URLSearchParams();

    vi.mocked(checkoutHooks.syncOrderPaymentStatus).mockResolvedValueOnce({
      status: "pending_payment",
      orderNumber: "OD-BACK-1",
      paymentMethod: "payu",
      isConfirmed: false,
      isPending: false,
      isCancelled: false,
      isNotInitiated: true,
      gatewayStatus: "not_initiated",
      message: "No payment initiated",
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <CheckoutPageModule />
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(checkoutHooks.syncOrderPaymentStatus).toHaveBeenCalledWith("OD-BACK-1");
    });
    await waitFor(() => {
      expect(loadPendingPaymentOrder()).toBeNull();
    });

    expect(screen.queryByText(/CONFIRMING YOUR PAYMENT/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/CHECKING CHECKOUT SESSION/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Bank Confirmation Still Processing/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Payment Failed/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Payment Cancelled/i)).not.toBeInTheDocument();
  });

  it("clears storage and updates URL to ?pending=true on timeout, and dismisses permanently when user clicks Didn't pay? Dismiss", async () => {
    vi.useFakeTimers();
    try {
      savePendingPaymentOrder({
        orderNumber: "OD-S4R-TOUT1",
        gatewayOrderId: "TXN-TOUT-1",
        paymentMethod: "payu",
      });
      currentSearchParams = new URLSearchParams("verifying=true&orderId=OD-S4R-TOUT1");

      vi.mocked(checkoutHooks.syncOrderPaymentStatus).mockResolvedValue({
        status: "pending_payment",
        orderNumber: "OD-S4R-TOUT1",
        paymentMethod: "payu",
        isConfirmed: false,
        isPending: true,
        gatewayStatus: "pending",
        message: "Still processing",
      });

      await act(async () => {
        render(<CheckoutPageModule />);
        await Promise.resolve();
        await Promise.resolve();
      });

      for (const delay of [1500, 2500, 3500, 5000, 7000, 10000]) {
        await act(async () => {
          vi.advanceTimersByTime(delay);
          await Promise.resolve();
          await Promise.resolve();
        });
      }

      expect(screen.getByText(/Bank Confirmation Still Processing/i)).toBeInTheDocument();
      expect(loadPendingPaymentOrder()).toBeNull();
      expect(window.history.replaceState).toHaveBeenCalledWith(
        null,
        "",
        "/checkout?pending=true&orderId=OD-S4R-TOUT1"
      );

      const dismissBtn = screen.getByRole("button", { name: /Didn't pay\? Dismiss/i });
      fireEvent.click(dismissBtn);

      expect(screen.queryByText(/Bank Confirmation Still Processing/i)).not.toBeInTheDocument();
      expect(window.history.replaceState).toHaveBeenCalledWith(null, "", "/checkout");
    } finally {
      vi.useRealTimers();
    }
  });

  it("allows backing out of active verification via Didn't pay? Back to Checkout and stops polling", async () => {
    vi.useFakeTimers();
    try {
      savePendingPaymentOrder({
        orderNumber: "OD-ESC-1",
        gatewayOrderId: "TXN-ESC-1",
        paymentMethod: "payu",
      });
      currentSearchParams = new URLSearchParams("verifying=true&orderId=OD-ESC-1");

      vi.mocked(checkoutHooks.syncOrderPaymentStatus).mockResolvedValue({
        status: "pending_payment",
        orderNumber: "OD-ESC-1",
        paymentMethod: "payu",
        isConfirmed: false,
        isPending: true,
        gatewayStatus: "pending",
        message: "Checking",
      });

      await act(async () => {
        render(<CheckoutPageModule />);
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(screen.getByText(/CONFIRMING YOUR PAYMENT\.\.\./i)).toBeInTheDocument();
      expect(checkoutHooks.syncOrderPaymentStatus).toHaveBeenCalledTimes(1);

      const backBtn = screen.getByRole("button", { name: /Didn't pay\? Back to Checkout/i });
      fireEvent.click(backBtn);

      expect(screen.queryByText(/CONFIRMING YOUR PAYMENT/i)).not.toBeInTheDocument();
      expect(loadPendingPaymentOrder()).toBeNull();
      expect(window.history.replaceState).toHaveBeenCalledWith(null, "", "/checkout");

      await act(async () => {
        vi.advanceTimersByTime(30000);
        await Promise.resolve();
      });
      expect(checkoutHooks.syncOrderPaymentStatus).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("clears persisted pending order on bfcache pageshow restore when gateway reports not_initiated", async () => {
    currentSearchParams = new URLSearchParams();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <CheckoutPageModule />
      </QueryClientProvider>
    );

    savePendingPaymentOrder({
      orderNumber: "OD-BFC-1",
      gatewayOrderId: "TXN-BFC-1",
      paymentMethod: "payu",
    });

    vi.mocked(checkoutHooks.syncOrderPaymentStatus).mockResolvedValueOnce({
      status: "pending_payment",
      orderNumber: "OD-BFC-1",
      paymentMethod: "payu",
      isConfirmed: false,
      isPending: false,
      isCancelled: false,
      isNotInitiated: true,
      gatewayStatus: "not_initiated",
      message: "No payment initiated",
    });

    const pageshowEvent = new Event("pageshow");
    Object.defineProperty(pageshowEvent, "persisted", { value: true });
    await act(async () => {
      window.dispatchEvent(pageshowEvent);
      await Promise.resolve();
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(checkoutHooks.syncOrderPaymentStatus).toHaveBeenCalledWith("OD-BFC-1");
    });
    await waitFor(() => {
      expect(loadPendingPaymentOrder()).toBeNull();
    });

    expect(screen.queryByText(/CONFIRMING YOUR PAYMENT/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Bank Confirmation Still Processing/i)).not.toBeInTheDocument();
  });

  it("renders dedicated pending status card without payment method form on ?pending=true and promotes to success via Check Status Now", async () => {
    currentSearchParams = new URLSearchParams("pending=true&orderId=OD-LATE-1");

    vi.mocked(checkoutHooks.syncOrderPaymentStatus).mockResolvedValueOnce({
      status: "confirmed",
      orderNumber: "OD-LATE-1",
      paymentMethod: "payu",
      isConfirmed: true,
      isPending: false,
      gatewayStatus: "confirmed",
      message: "Late capture confirmed!",
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <CheckoutPageModule />
      </QueryClientProvider>
    );

    expect(screen.getByText(/Bank Confirmation Still Processing/i)).toBeInTheDocument();
    expect(screen.getByText(/You don't need to wait on this page/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Continue Shopping/i })).toHaveAttribute("href", "/products");
    expect(screen.queryByText(/PROCEED TO PAY/i)).not.toBeInTheDocument();

    const checkBtn = screen.getByRole("button", { name: /Check Status Now/i });
    fireEvent.click(checkBtn);

    expect(await screen.findByText(/PAYMENT SUCCESS!/i)).toBeInTheDocument();
    expect(screen.getByText(/#OD-LATE-1/i)).toBeInTheDocument();
  });

  it("pauses retry-budget exhaustion during offline/network glitches and confirms immediately when online resumes", async () => {
    vi.useFakeTimers();
    try {
      currentSearchParams = new URLSearchParams("verifying=true&orderId=OD-NET-1");

      vi.mocked(checkoutHooks.syncOrderPaymentStatus)
        .mockRejectedValueOnce(new Error("Network Error"))
        .mockResolvedValueOnce({
          status: "confirmed",
          orderNumber: "OD-NET-1",
          paymentMethod: "payu",
          isConfirmed: true,
          isPending: false,
          gatewayStatus: "confirmed",
          message: "Confirmed after reconnect",
        });

      await act(async () => {
        render(<CheckoutPageModule />);
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(screen.getByText(/Weak or disconnected internet detected/i)).toBeInTheDocument();
      expect(checkoutHooks.syncOrderPaymentStatus).toHaveBeenCalledTimes(1);

      await act(async () => {
        Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
        vi.advanceTimersByTime(1300);
        window.dispatchEvent(new Event("online"));
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(checkoutHooks.syncOrderPaymentStatus).toHaveBeenCalledTimes(2);
      expect(screen.getByText(/PAYMENT SUCCESS!/i)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("launchGatewayPayment supports managed popup window across gateways and falls back to redirect when blocked", () => {
    const fakePopup: any = {
      closed: false,
      location: { href: "" },
      document: { open: vi.fn(), write: vi.fn(), close: vi.fn() },
    };
    const openSpy = vi.spyOn(window, "open").mockReturnValue(fakePopup);
    const submitSpy = vi.spyOn(HTMLFormElement.prototype, "submit").mockImplementation(() => {});

    const payuRes = launchGatewayPayment(
      "payu",
      { key: "k", txnid: "T1", actionUrl: "https://test.payu.in/_payment" },
      { preferManagedWindow: true }
    );
    expect(payuRes.launched).toBe(true);
    expect(payuRes.mode).toBe("window");

    const ccavRes = launchGatewayPayment(
      "ccavenue",
      { encRequest: "abc", access_code: "xyz", actionUrl: "https://test.ccavenue.com/pay" },
      { preferManagedWindow: true }
    );
    expect(ccavRes.launched).toBe(true);
    expect(ccavRes.mode).toBe("window");

    const snapRes = launchGatewayPayment(
      "snapmint",
      { redirectUrl: "https://pay.snapmint.com/checkout/123" },
      { preferManagedWindow: true }
    );
    expect(snapRes.launched).toBe(true);
    expect(snapRes.mode).toBe("window");
    expect(fakePopup.location.href).toBe("https://pay.snapmint.com/checkout/123");

    // Blocked popup falls back cleanly to same-tab redirect
    openSpy.mockReturnValue(null);
    const fallbackRes = launchGatewayPayment(
      "payu",
      { key: "k", txnid: "T2", actionUrl: "https://test.payu.in/_payment" },
      { preferManagedWindow: true }
    );
    expect(fallbackRes.launched).toBe(true);
    expect(fallbackRes.mode).toBe("redirect");

    openSpy.mockRestore();
    submitSpy.mockRestore();
  });

  it("reuses deterministic checkout idempotency key for identical fingerprint and broadcasts popup completion", () => {
    clearCheckoutIdempotencyKey();
    const k1 = getOrCreateCheckoutIdempotencyKey("payu||122001|p1:v1:1");
    const k2 = getOrCreateCheckoutIdempotencyKey("payu||122001|p1:v1:1");
    const k3 = getOrCreateCheckoutIdempotencyKey("ccavenue||122001|p1:v1:1");
    expect(k1).toBe(k2);
    expect(k3).not.toBe(k1);
    clearCheckoutIdempotencyKey();

    const received: any[] = [];
    const unsubscribe = subscribePaymentWindowResult((msg) => received.push(msg));

    // Cross-origin message must be ignored
    window.dispatchEvent(
      new MessageEvent("message", {
        origin: "https://evil.example.com",
        data: { type: "S4R_PAYMENT_RESULT", status: "success", orderId: "OD-EVIL", timestamp: 100 },
      })
    );
    expect(received).toHaveLength(0);

    // Same-origin postMessage from popup must be accepted
    window.dispatchEvent(
      new MessageEvent("message", {
        origin: window.location.origin,
        data: { type: "S4R_PAYMENT_RESULT", status: "success", orderId: "OD-SYNC-1", timestamp: Date.now() },
      })
    );
    unsubscribe();

    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({
      type: "S4R_PAYMENT_RESULT",
      status: "success",
      orderId: "OD-SYNC-1",
    });

    const openerPostMessage = vi.fn();
    const originalOpener = window.opener;
    Object.defineProperty(window, "opener", {
      configurable: true,
      value: { closed: false, postMessage: openerPostMessage },
    });
    publishPaymentWindowResult({ status: "success", orderId: "OD-SYNC-2" });
    expect(openerPostMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "S4R_PAYMENT_RESULT",
        status: "success",
        orderId: "OD-SYNC-2",
      }),
      window.location.origin
    );
    Object.defineProperty(window, "opener", { configurable: true, value: originalOpener });
  });

  it("fires GA4 purchase and Meta Purchase once on redirect success using orderSummary when snapshot is missing", async () => {
    window.dataLayer = [];
    window.fbq = vi.fn();
    sessionStorage.clear();
    currentSearchParams = new URLSearchParams("success=true&orderId=S4R-REDIR-1");

    const syncSpy = vi.spyOn(checkoutHooks, "syncOrderPaymentStatus").mockResolvedValueOnce({
      status: "confirmed",
      orderNumber: "S4R-REDIR-1",
      paymentMethod: "payu",
      isConfirmed: true,
      message: "Confirmed",
      orderSummary: {
        orderNumber: "S4R-REDIR-1",
        pricing: { total: 5498, tax: 838.68, shipping: 0, couponCode: "RIDER10" },
        items: [
          {
            id: "67a1b2c3d4e5f67890123456",
            sku: "HGBAH-M-Black/Green",
            name: "Axor Apex Hunter Helmets - Gloss",
            price: 5498,
            quantity: 1,
          },
        ],
      },
    });

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <CheckoutPageModule />
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(syncSpy).toHaveBeenCalledWith("S4R-REDIR-1");
      expect(window.dataLayer).toContainEqual(
        expect.objectContaining({
          event: "purchase",
          ecommerce: expect.objectContaining({
            transaction_id: "S4R-REDIR-1",
            value: 5498,
            tax: 838.68,
            shipping: 0,
            coupon: "RIDER10",
            currency: "INR",
            items: [
              expect.objectContaining({
                item_id: "HGBAH-M-Black/Green",
                price: 5498,
                quantity: 1,
              }),
            ],
          }),
        })
      );
    });

    expect(window.fbq).toHaveBeenCalledWith(
      "track",
      "Purchase",
      expect.objectContaining({
        content_ids: ["HGBAH-M-Black/Green"],
        value: 5498,
        currency: "INR",
      }),
      { eventID: "S4R-REDIR-1" }
    );
    expect(sessionStorage.getItem("s4r_tracked_purchase_S4R-REDIR-1")).toBe("1");
  });

  it("deduplicates begin_checkout in sessionStorage across checkout refreshes with the same cart", async () => {
    window.dataLayer = [];
    window.fbq = vi.fn();
    sessionStorage.clear();
    currentSearchParams = new URLSearchParams();

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const firstRender = render(
      <QueryClientProvider client={queryClient}>
        <CheckoutPageModule />
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect((window.dataLayer || []).filter((e: any) => e?.event === "begin_checkout")).toHaveLength(1);
    });
    firstRender.unmount();

    // Simulate reload/return from payment gateway with the exact same cart
    render(
      <QueryClientProvider client={queryClient}>
        <CheckoutPageModule />
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect((window.dataLayer || []).filter((e: any) => e?.event === "begin_checkout")).toHaveLength(1);
    });
  });

  it("hides PostCheckoutRegisterForm and shows VIEW ORDER HISTORY for already logged-in users returning on ?success=true even if auth hydrates after mount", async () => {
    mockAuthUser = null;
    mockAuthHasHydrated = false;
    mockFinishHydrationCb = null;
    localStorage.setItem(
      "s4r_checkout_contact",
      JSON.stringify({ name: "Vikram", email: "vikuraj209@gmail.com", phone: "8789494263" })
    );
    currentSearchParams = new URLSearchParams("success=true&orderId=OD-S4R-LOGGEDIN");
    vi.spyOn(checkoutHooks, "syncOrderPaymentStatus").mockResolvedValueOnce({
      status: "confirmed",
      orderNumber: "OD-S4R-LOGGEDIN",
      paymentMethod: "payu",
      isConfirmed: true,
      message: "Confirmed",
    });

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <CheckoutPageModule />
      </QueryClientProvider>
    );

    // Simulate auth rehydrating with logged-in user after initial mount
    mockAuthUser = { id: "u-1", email: "vikuraj209@gmail.com", name: "Vikram", role: "customer" };
    mockAuthHasHydrated = true;
    await act(async () => {
      mockFinishHydrationCb?.();
    });
    rerender(
      <QueryClientProvider client={queryClient}>
        <CheckoutPageModule />
      </QueryClientProvider>
    );

    expect(screen.getByText(/PAYMENT SUCCESS!/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /VIEW ORDER HISTORY/i })).toBeInTheDocument();
    expect(screen.queryByText(/SIGN IN & TRACK/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/TRACK YOUR ORDER/i)).not.toBeInTheDocument();

    localStorage.removeItem("s4r_checkout_contact");
    mockAuthUser = null;
    mockAuthHasHydrated = true;
  });

  it("hides VIEW ORDER HISTORY for guest users on ?success=true and sends guests to order confirmation on CheckoutCallbackModule success", async () => {
    mockAuthUser = null;
    mockAuthHasHydrated = true;
    localStorage.setItem(
      "s4r_checkout_contact",
      JSON.stringify({ name: "Guest Rider", email: "guest@example.com", phone: "8789494263" })
    );
    currentSearchParams = new URLSearchParams("success=true&orderId=OD-S4R-GUEST");
    vi.spyOn(checkoutHooks, "syncOrderPaymentStatus").mockResolvedValueOnce({
      status: "confirmed",
      orderNumber: "OD-S4R-GUEST",
      paymentMethod: "payu",
      isConfirmed: true,
      message: "Confirmed",
    });

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <CheckoutPageModule />
      </QueryClientProvider>
    );

    expect(await screen.findByText(/PAYMENT SUCCESS!/i)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /VIEW ORDER HISTORY/i })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /CONTINUE SHOPPING/i })).toBeInTheDocument();

    // CheckoutCallbackModule guest success routes to confirmation screen, not /account/orders
    currentSearchParams = new URLSearchParams("status=success&orderId=OD-S4R-GUEST&guestToken=tok123");
    mockPush.mockClear();
    render(<CheckoutCallbackModule />);
    const guestBtn = screen.getByRole("button", { name: /View Order Confirmation/i });
    fireEvent.click(guestBtn);
    expect(mockPush).toHaveBeenCalledWith(
      "/checkout?success=true&orderId=OD-S4R-GUEST&guestToken=tok123"
    );

    localStorage.removeItem("s4r_checkout_contact");
  });
});
