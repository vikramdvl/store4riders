"use client";

import React, { useEffect, useState, Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { apiClient } from "@/core/api/client";

function UnsubscribeContent() {
  const searchParams = useSearchParams();
  const emailParam = searchParams.get("email") || "";
  const tokenParam = searchParams.get("token") || "";

  const [status, setStatus] = useState<"loading" | "success" | "error">("loading");
  const [message, setMessage] = useState("Processing your unsubscribe request...");

  useEffect(() => {
    if (!emailParam) {
      setStatus("error");
      setMessage("Missing email address in unsubscribe link.");
      return;
    }

    let cancelled = false;
    apiClient
      .post("/newsletter/unsubscribe", {
        email: emailParam,
        ...(tokenParam ? { token: tokenParam } : {}),
      })
      .then((res) => {
        if (cancelled) return;
        setStatus("success");
        setMessage(
          res.data?.message ||
            "You have been successfully unsubscribed from Store4Riders updates."
        );
      })
      .catch((err: any) => {
        if (cancelled) return;
        setStatus("error");
        setMessage(
          err?.response?.data?.error ||
            err?.message ||
            "Could not process your unsubscribe request."
        );
      });

    return () => {
      cancelled = true;
    };
  }, [emailParam, tokenParam]);

  return (
    <div className="min-h-screen bg-neutral-50 flex items-center justify-center px-4">
      <div className="max-w-md w-full bg-white border border-neutral-200 rounded-2xl p-6 sm:p-8 shadow-sm text-center">
        <h1 className="text-xl font-bold text-neutral-900 mb-2">
          Store4Riders Newsletter
        </h1>
        {status === "loading" && (
          <div className="w-8 h-8 border-4 border-brand border-t-transparent rounded-full animate-spin mx-auto my-4" />
        )}
        <p
          className={`text-sm leading-relaxed mb-6 ${
            status === "error" ? "text-red-600" : "text-neutral-600"
          }`}
        >
          {message}
        </p>
        <Link
          href="/"
          className="inline-flex items-center justify-center px-5 py-2.5 rounded-lg bg-brand text-white text-sm font-semibold hover:opacity-90 transition-opacity"
        >
          Back to Store4Riders
        </Link>
      </div>
    </div>
  );
}

export default function NewsletterUnsubscribePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-neutral-50 flex items-center justify-center">
          <div className="w-8 h-8 border-4 border-brand border-t-transparent rounded-full animate-spin" />
        </div>
      }
    >
      <UnsubscribeContent />
    </Suspense>
  );
}
