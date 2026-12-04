"use client";

import { useState, useEffect, useCallback } from "react";
import { formatRetryAfterDuration } from "@store4riders/shared-utils";

export function useRetryCountdown(initialSeconds = 0) {
  const [retryAfterSeconds, setRetryAfterSeconds] = useState<number>(
    initialSeconds > 0 ? Math.ceil(initialSeconds) : 0
  );

  useEffect(() => {
    if (retryAfterSeconds <= 0) return;
    const timer = setInterval(() => {
      setRetryAfterSeconds((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [retryAfterSeconds]);

  const startCountdown = useCallback((seconds?: number | null) => {
    const clean = typeof seconds === "number" && Number.isFinite(seconds) ? Math.ceil(seconds) : 0;
    if (clean > 0) {
      setRetryAfterSeconds(clean);
    }
  }, []);

  const clearCountdown = useCallback(() => {
    setRetryAfterSeconds(0);
  }, []);

  return {
    retryAfterSeconds,
    isCoolingDown: retryAfterSeconds > 0,
    formattedWait: retryAfterSeconds > 0 ? formatRetryAfterDuration(retryAfterSeconds) : "",
    startCountdown,
    clearCountdown,
  };
}
