"use client";

import { useState, useEffect, useCallback } from "react";
import { formatRetryAfterDuration } from "@store4riders/shared-utils";

const COOLDOWN_STORAGE_PREFIX = "s4r_retry_cd:";

function readStoredExpiryMs(storageKey?: string): number {
  if (!storageKey || typeof window === "undefined") return 0;
  try {
    const raw = window.localStorage.getItem(`${COOLDOWN_STORAGE_PREFIX}${storageKey}`);
    if (!raw) return 0;
    const expiryMs = Number(raw);
    if (!Number.isFinite(expiryMs) || expiryMs <= Date.now()) {
      window.localStorage.removeItem(`${COOLDOWN_STORAGE_PREFIX}${storageKey}`);
      return 0;
    }
    return expiryMs;
  } catch {
    return 0;
  }
}

function writeStoredExpiryMs(storageKey: string | undefined, expiryMs: number): void {
  if (!storageKey || typeof window === "undefined") return;
  try {
    if (expiryMs > Date.now()) {
      window.localStorage.setItem(`${COOLDOWN_STORAGE_PREFIX}${storageKey}`, String(expiryMs));
    } else {
      window.localStorage.removeItem(`${COOLDOWN_STORAGE_PREFIX}${storageKey}`);
    }
  } catch {
    // Ignore storage quota or private-mode errors cleanly
  }
}

export interface UseRetryCountdownOptions {
  /**
   * Optional persistence key (e.g. `register:user@example.com` or `forgot:customer:user@example.com`).
   * Stores an absolute epoch expiry in localStorage so page refreshes and backgrounded tabs keep exact countdowns.
   */
  storageKey?: string;
}

export function useRetryCountdown(initialSeconds = 0, options?: UseRetryCountdownOptions) {
  const storageKey = options?.storageKey;

  const [expiresAtMs, setExpiresAtMs] = useState<number>(() =>
    initialSeconds > 0 ? Date.now() + Math.ceil(initialSeconds) * 1000 : 0
  );
  const [retryAfterSeconds, setRetryAfterSeconds] = useState<number>(
    initialSeconds > 0 ? Math.ceil(initialSeconds) : 0
  );

  // Hydrate persisted expiry after mount (client-only) to avoid SSR hydration mismatches
  useEffect(() => {
    if (!storageKey) return;
    const storedExpiry = readStoredExpiryMs(storageKey);
    if (storedExpiry > Date.now()) {
      setExpiresAtMs(storedExpiry);
      setRetryAfterSeconds(Math.ceil((storedExpiry - Date.now()) / 1000));
    } else {
      setExpiresAtMs(0);
      setRetryAfterSeconds(0);
    }
  }, [storageKey]);

  // Wall-clock tick + visibility/cross-tab sync so throttled tabs stay accurate to the real second
  useEffect(() => {
    if (expiresAtMs <= 0 && !storageKey) return;

    const syncRemaining = () => {
      if (expiresAtMs <= 0) return;
      const left = Math.max(0, Math.ceil((expiresAtMs - Date.now()) / 1000));
      setRetryAfterSeconds(left);
      if (left <= 0) {
        setExpiresAtMs(0);
        writeStoredExpiryMs(storageKey, 0);
      }
    };

    const handleStorage = (event: StorageEvent) => {
      if (!storageKey || event.key !== `${COOLDOWN_STORAGE_PREFIX}${storageKey}`) return;
      const nextExpiry = readStoredExpiryMs(storageKey);
      setExpiresAtMs(nextExpiry);
      setRetryAfterSeconds(
        nextExpiry > Date.now() ? Math.ceil((nextExpiry - Date.now()) / 1000) : 0
      );
    };

    let timer: ReturnType<typeof setInterval> | undefined;
    if (expiresAtMs > 0) {
      syncRemaining();
      timer = setInterval(syncRemaining, 1000);
    }

    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", syncRemaining);
    }
    if (typeof window !== "undefined") {
      window.addEventListener("storage", handleStorage);
    }

    return () => {
      if (timer) clearInterval(timer);
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", syncRemaining);
      }
      if (typeof window !== "undefined") {
        window.removeEventListener("storage", handleStorage);
      }
    };
  }, [expiresAtMs, storageKey]);

  const startCountdown = useCallback(
    (seconds?: number | null, overrideStorageKey?: string) => {
      const clean = typeof seconds === "number" && Number.isFinite(seconds) ? Math.ceil(seconds) : 0;
      if (clean > 0) {
        const nextExpiry = Date.now() + clean * 1000;
        setExpiresAtMs(nextExpiry);
        setRetryAfterSeconds(clean);
        writeStoredExpiryMs(overrideStorageKey ?? storageKey, nextExpiry);
      }
    },
    [storageKey]
  );

  const clearCountdown = useCallback(
    (overrideStorageKey?: string) => {
      setExpiresAtMs(0);
      setRetryAfterSeconds(0);
      writeStoredExpiryMs(overrideStorageKey ?? storageKey, 0);
    },
    [storageKey]
  );

  return {
    retryAfterSeconds,
    isCoolingDown: retryAfterSeconds > 0,
    formattedWait: retryAfterSeconds > 0 ? formatRetryAfterDuration(retryAfterSeconds) : "",
    startCountdown,
    clearCountdown,
  };
}
