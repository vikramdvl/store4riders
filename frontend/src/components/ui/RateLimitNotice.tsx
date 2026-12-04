"use client";

import React from "react";
import { formatRetryAfterDuration } from "@store4riders/shared-utils";

interface RateLimitNoticeProps {
  retryAfterSeconds: number;
  message?: string | null;
  className?: string;
}

/**
 * Shared inline countdown notice for rate-limited (HTTP 429) or cooldown-protected actions.
 */
export function RateLimitNotice({
  retryAfterSeconds,
  message,
  className = "",
}: RateLimitNoticeProps) {
  if (retryAfterSeconds <= 0 && !message) return null;

  const waitLabel = retryAfterSeconds > 0 ? formatRetryAfterDuration(retryAfterSeconds) : "";

  return (
    <div
      role="status"
      aria-live="polite"
      className={`rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 ${className}`}
    >
      <span>
        {message || "Too many attempts."}
        {waitLabel ? (
          <>
            {" "}
            Try again in <strong className="font-bold">{waitLabel}</strong>.
          </>
        ) : null}
      </span>
    </div>
  );
}
