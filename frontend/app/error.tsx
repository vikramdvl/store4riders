"use client";

import React, { useEffect } from "react";
import { useRouter } from "next/navigation";
import { ErrorView } from "@/components/ui/ErrorView";

export default function GlobalErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const router = useRouter();
  useEffect(() => {
    const msg = error?.message || "";
    const isChunkError =
      error?.name === "ChunkLoadError" ||
      msg.includes("Loading chunk") ||
      msg.includes("Failed to fetch dynamically imported module");

    if (isChunkError && typeof window !== "undefined") {
      const reloadKey = `chunk_reload_${window.location.pathname}`;
      if (!sessionStorage.getItem(reloadKey)) {
        sessionStorage.setItem(reloadKey, "1");
        window.location.reload();
        return;
      }
    }

    console.error("[App Error Boundary]:", error?.message || error, error?.digest || "");
  }, [error]);

  const debugDetails =
    process.env.NODE_ENV === "development"
      ? error?.message
      : error?.digest
      ? `Error Reference: ${error.digest}`
      : undefined;

  return (
    <ErrorView
      code={500}
      onRetry={() => {
        router.refresh();
        reset();
      }}
      details={debugDetails}
      fullPage={true}
    />
  );
}
