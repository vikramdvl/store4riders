import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { DeferredAnalytics } from "../DeferredAnalytics";

let mockPathname = "/amaroq-urbane-motorcycle-riding-sneakers";
vi.mock("next/navigation", () => ({
  usePathname: () => mockPathname,
}));

const mockUsePublicSettings = vi.fn();
vi.mock("@/core/hooks/usePaymentSettings", () => ({
  usePublicSettings: (...args: any[]) => mockUsePublicSettings(...args),
}));

vi.mock("@/core/utils/analytics", () => ({
  generateMetaEventId: () => "pv-test-id",
  trackPageView: vi.fn(),
}));

describe("DeferredAnalytics", () => {
  const originalReadyState = Object.getOwnPropertyDescriptor(document, "readyState");
  const originalRIC = Object.getOwnPropertyDescriptor(window, "requestIdleCallback");
  const originalCIC = Object.getOwnPropertyDescriptor(window, "cancelIdleCallback");
  const idleWin = window as unknown as {
    dataLayer?: any[];
    gtag?: (...args: any[]) => void;
    fbq?: any;
    clarity?: any;
  };

  const setIdleCallbacks = (
    ric?: (cb: IdleRequestCallback, opts?: IdleRequestOptions) => number,
    cic?: (id: number) => void
  ) => {
    Object.defineProperty(window, "requestIdleCallback", {
      configurable: true,
      writable: true,
      value: ric,
    });
    Object.defineProperty(window, "cancelIdleCallback", {
      configurable: true,
      writable: true,
      value: cic,
    });
  };

  beforeEach(() => {
    vi.useFakeTimers();
    mockUsePublicSettings.mockReturnValue({ data: undefined });
    mockPathname = "/amaroq-urbane-motorcycle-riding-sneakers";
    document.head.querySelectorAll("#gtm-container-script,#ga4-gtag-script,#fb-pixel-script,#ms-clarity-script").forEach((el) => el.remove());
    delete idleWin.dataLayer;
    delete idleWin.gtag;
    delete idleWin.fbq;
    delete idleWin.clarity;
    Object.defineProperty(document, "readyState", {
      configurable: true,
      get: () => "complete",
    });
    setIdleCallbacks(undefined, undefined);
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    if (originalReadyState) {
      Object.defineProperty(document, "readyState", originalReadyState);
    }
    if (originalRIC) {
      Object.defineProperty(window, "requestIdleCallback", originalRIC);
    } else {
      Reflect.deleteProperty(window, "requestIdleCallback");
    }
    if (originalCIC) {
      Object.defineProperty(window, "cancelIdleCallback", originalCIC);
    } else {
      Reflect.deleteProperty(window, "cancelIdleCallback");
    }
  });

  it("initializes dataLayer, gtag, and fbq queues synchronously at 0ms and injects scripts automatically after idle", () => {
    render(
      <DeferredAnalytics
        gtmId="GTM-TEST123"
        gaMeasurementId="G-TEST456"
        fbPixelId="1234567890"
      />
    );

    // Queues exist immediately so zero events are dropped
    expect(Array.isArray(idleWin.dataLayer)).toBe(true);
    expect(idleWin.dataLayer!.length).toBeGreaterThanOrEqual(2);
    expect(typeof idleWin.gtag).toBe("function");
    expect(typeof idleWin.fbq).toBe("function");

    // External scripts have not yet blocked hydration
    expect(document.getElementById("gtm-container-script")).toBeNull();
    expect(document.getElementById("ga4-gtag-script")).toBeNull();
    expect(document.getElementById("fb-pixel-script")).toBeNull();

    // Advance fallback timer (no scroll or click required!)
    vi.advanceTimersByTime(600);

    expect(document.getElementById("gtm-container-script")?.getAttribute("src")).toBe(
      "https://www.googletagmanager.com/gtm.js?id=GTM-TEST123"
    );
    expect(document.getElementById("ga4-gtag-script")?.getAttribute("src")).toBe(
      "https://www.googletagmanager.com/gtag/js?id=G-TEST456"
    );
    expect(document.getElementById("fb-pixel-script")?.getAttribute("src")).toBe(
      "https://connect.facebook.net/en_US/fbevents.js"
    );
  });

  it("does not duplicate scripts on rerender or inject after unmount", () => {
    const { rerender, unmount } = render(
      <DeferredAnalytics gtmId="GTM-ONCE" />
    );

    vi.advanceTimersByTime(600);
    expect(document.head.querySelectorAll("#gtm-container-script").length).toBe(1);

    rerender(<DeferredAnalytics gtmId="GTM-ONCE" gaMeasurementId="G-LATE" />);
    expect(document.head.querySelectorAll("#gtm-container-script").length).toBe(1);

    // Unmount before pending GA4 timer fires -> must not leak script injection
    unmount();
    vi.advanceTimersByTime(2000);
    expect(document.getElementById("ga4-gtag-script")).toBeNull();
  });

  it("initializes Microsoft Clarity stub and injects tag script after idle on storefront routes", () => {
    render(<DeferredAnalytics clarityId="plwkb8uljf" />);

    expect(typeof idleWin.clarity).toBe("function");
    expect(document.getElementById("ms-clarity-script")).toBeNull();

    vi.advanceTimersByTime(600);
    const script = document.getElementById("ms-clarity-script") as HTMLScriptElement | null;
    expect(script?.getAttribute("src")).toBe("https://www.clarity.ms/tag/plwkb8uljf");
    expect(script?.async).toBe(true);
  });

  it("skips Microsoft Clarity on /admin routes and ignores invalid project IDs", () => {
    mockPathname = "/admin/orders";
    const { unmount } = render(<DeferredAnalytics clarityId="plwkb8uljf" />);
    vi.advanceTimersByTime(2000);
    expect(document.getElementById("ms-clarity-script")).toBeNull();
    unmount();

    mockPathname = "/motorcycle-helmets";
    render(<DeferredAnalytics clarityId="bad/id?x=1" />);
    vi.advanceTimersByTime(2000);
    expect(document.getElementById("ms-clarity-script")).toBeNull();
  });
});
