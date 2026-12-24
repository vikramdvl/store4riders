export interface ScheduleAfterLoadAndIdleOptions {
  /** Maximum delay (ms) to wait for window `load` before proceeding anyway (prevents hanging on slow 3rd-party assets). */
  loadFallbackMs?: number;
  /** `requestIdleCallback` timeout ceiling (ms). */
  idleTimeoutMs?: number;
  /** Fallback delay (ms) when `requestIdleCallback` is unavailable (e.g. Safari < 16.4 / older WebViews). */
  fallbackDelayMs?: number;
}

/**
 * Schedules a callback to run automatically after `window.load` (or immediately if already loaded)
 * once the browser main thread is idle — with bounded timeouts and full cleanup.
 * Guarantees execution without requiring user interaction (scroll/click).
 */
export function scheduleAfterLoadAndIdle(
  callback: () => void,
  options: ScheduleAfterLoadAndIdleOptions = {}
): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }

  const {
    loadFallbackMs = 1500,
    idleTimeoutMs = 1500,
    fallbackDelayMs = 800,
  } = options;

  let cancelled = false;
  let executed = false;
  let loadFallbackTimer: number | null = null;
  let idleHandle: number | null = null;
  let idleFallbackTimer: number | null = null;
  let loadListenerAttached = false;

  const win = window as Window & {
    requestIdleCallback?: (cb: IdleRequestCallback, opts?: IdleRequestOptions) => number;
    cancelIdleCallback?: (id: number) => void;
  };

  const cleanupTimers = () => {
    if (loadListenerAttached) {
      window.removeEventListener("load", onLoad);
      loadListenerAttached = false;
    }
    if (loadFallbackTimer !== null) {
      window.clearTimeout(loadFallbackTimer);
      loadFallbackTimer = null;
    }
    if (idleHandle !== null && typeof win.cancelIdleCallback === "function") {
      win.cancelIdleCallback(idleHandle);
      idleHandle = null;
    }
    if (idleFallbackTimer !== null) {
      window.clearTimeout(idleFallbackTimer);
      idleFallbackTimer = null;
    }
  };

  const runCallback = () => {
    if (cancelled || executed) return;
    executed = true;
    cleanupTimers();
    callback();
  };

  const scheduleIdle = () => {
    if (cancelled || executed) return;
    if (typeof win.requestIdleCallback === "function") {
      idleHandle = win.requestIdleCallback(
        () => {
          idleHandle = null;
          runCallback();
        },
        { timeout: idleTimeoutMs }
      );
      return;
    }
    idleFallbackTimer = window.setTimeout(() => {
      idleFallbackTimer = null;
      runCallback();
    }, fallbackDelayMs);
  };

  const onLoad = () => {
    if (loadListenerAttached) {
      window.removeEventListener("load", onLoad);
      loadListenerAttached = false;
    }
    if (loadFallbackTimer !== null) {
      window.clearTimeout(loadFallbackTimer);
      loadFallbackTimer = null;
    }
    scheduleIdle();
  };

  if (typeof document !== "undefined" && document.readyState === "complete") {
    scheduleIdle();
  } else {
    loadListenerAttached = true;
    window.addEventListener("load", onLoad, { once: true });
    loadFallbackTimer = window.setTimeout(onLoad, loadFallbackMs);
  }

  return () => {
    cancelled = true;
    cleanupTimers();
  };
}
