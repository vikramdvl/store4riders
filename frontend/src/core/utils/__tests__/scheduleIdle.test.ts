import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { scheduleAfterLoadAndIdle } from "../scheduleIdle";

describe("scheduleAfterLoadAndIdle", () => {
  const originalReadyState = Object.getOwnPropertyDescriptor(document, "readyState");
  const originalRIC = Object.getOwnPropertyDescriptor(window, "requestIdleCallback");
  const originalCIC = Object.getOwnPropertyDescriptor(window, "cancelIdleCallback");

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
  });

  afterEach(() => {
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

  const setReadyState = (state: DocumentReadyState) => {
    Object.defineProperty(document, "readyState", {
      configurable: true,
      get: () => state,
    });
  };

  it("schedules via requestIdleCallback immediately when document is already complete", () => {
    setReadyState("complete");
    const cb = vi.fn();
    let capturedIdleCb: IdleRequestCallback | null = null;
    const ric = vi.fn((fn: IdleRequestCallback) => {
      capturedIdleCb = fn;
      return 42;
    });
    const cic = vi.fn();
    setIdleCallbacks(ric, cic);

    scheduleAfterLoadAndIdle(cb, { idleTimeoutMs: 1500 });

    expect(ric).toHaveBeenCalledTimes(1);
    expect(ric).toHaveBeenCalledWith(expect.any(Function), { timeout: 1500 });
    expect(cb).not.toHaveBeenCalled();

    capturedIdleCb!({ didTimeout: false, timeRemaining: () => 50 });
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it("waits for window load when document is loading, then schedules idle callback once", () => {
    setReadyState("loading");
    const cb = vi.fn();
    let capturedIdleCb: IdleRequestCallback | null = null;
    const ric = vi.fn((fn: IdleRequestCallback) => {
      capturedIdleCb = fn;
      return 7;
    });
    setIdleCallbacks(ric, vi.fn());

    scheduleAfterLoadAndIdle(cb, { loadFallbackMs: 1200, idleTimeoutMs: 1500 });

    expect(ric).not.toHaveBeenCalled();

    window.dispatchEvent(new Event("load"));
    expect(ric).toHaveBeenCalledTimes(1);

    // Advancing past loadFallbackMs must NOT schedule a second idle callback
    vi.advanceTimersByTime(2000);
    expect(ric).toHaveBeenCalledTimes(1);

    capturedIdleCb!({ didTimeout: false, timeRemaining: () => 50 });
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it("falls back when window load stalls past loadFallbackMs", () => {
    setReadyState("loading");
    const cb = vi.fn();
    let capturedIdleCb: IdleRequestCallback | null = null;
    const ric = vi.fn((fn: IdleRequestCallback) => {
      capturedIdleCb = fn;
      return 9;
    });
    setIdleCallbacks(ric, vi.fn());

    scheduleAfterLoadAndIdle(cb, { loadFallbackMs: 1200, idleTimeoutMs: 1500 });

    vi.advanceTimersByTime(1199);
    expect(ric).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(ric).toHaveBeenCalledTimes(1);

    // Late load event after fallback must be ignored
    window.dispatchEvent(new Event("load"));
    expect(ric).toHaveBeenCalledTimes(1);

    capturedIdleCb!({ didTimeout: true, timeRemaining: () => 0 });
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it("falls back to setTimeout when requestIdleCallback is unavailable (Safari)", () => {
    setReadyState("complete");
    setIdleCallbacks(undefined, undefined);
    const cb = vi.fn();

    scheduleAfterLoadAndIdle(cb, { fallbackDelayMs: 600 });

    vi.advanceTimersByTime(599);
    expect(cb).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it("cancels pending load listener and idle callback cleanly on cleanup", () => {
    setReadyState("loading");
    const cb = vi.fn();
    const ric = vi.fn(() => 99);
    const cic = vi.fn();
    setIdleCallbacks(ric, cic);

    const cancel = scheduleAfterLoadAndIdle(cb, { loadFallbackMs: 1200, idleTimeoutMs: 1500 });
    window.dispatchEvent(new Event("load"));
    expect(ric).toHaveBeenCalledTimes(1);

    cancel();
    expect(cic).toHaveBeenCalledWith(99);

    vi.advanceTimersByTime(5000);
    expect(cb).not.toHaveBeenCalled();
  });
});
