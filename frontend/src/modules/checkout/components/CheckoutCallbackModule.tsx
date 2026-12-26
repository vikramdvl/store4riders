"use client";

import { useEffect, useState, useRef } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { CheckCircleIcon, XCircleIcon } from "@heroicons/react/24/solid";
import Button from "@/components/ui/Button";
import { useAuthStore } from "@/stores/useAuthStore";
import {
  publishPaymentWindowResult,
  isManagedGatewayWindow,
} from "@/core/utils/paymentSubmit";
import { reportCheckoutClientError } from "@/core/utils/checkoutTelemetry";

export const CheckoutCallbackModule = () => {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { user } = useAuthStore();
  
  const status = searchParams.get("status");
  const orderId = searchParams.get("orderId");
  const guestToken = searchParams.get("guestToken");
  const guestTokenSuffix = guestToken ? `&guestToken=${encodeURIComponent(guestToken)}` : "";
  const successTargetUrl = user
    ? "/account/orders"
    : orderId
      ? `/checkout?success=true&orderId=${encodeURIComponent(orderId)}${guestTokenSuffix}`
      : "/checkout?success=true";
  
  const [countdown, setCountdown] = useState(5);
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const reportedCallbackFailureRef = useRef(false);

  const isCancelled = status === "cancel" || status === "cancelled";
  const isFailed = status === "failed" || status === "failure";
  const isSuccess = status === "success";
  const isVerifying = status === "pending" || status === "verifying";

  // Notify parent checkout Control Tower if this callback landed inside the managed gateway popup window
  useEffect(() => {
    const resolvedStatus = isSuccess
      ? "success"
      : isCancelled
      ? "cancelled"
      : isFailed
      ? "failed"
      : isVerifying
      ? "verifying"
      : orderId
      ? "verifying"
      : "failed";
    publishPaymentWindowResult({
      status: resolvedStatus,
      orderId: orderId || undefined,
      guestToken: guestToken || undefined,
    });
    if ((isFailed || (!isSuccess && !isCancelled && !isVerifying && !orderId)) && !reportedCallbackFailureRef.current) {
      reportedCallbackFailureRef.current = true;
      reportCheckoutClientError({
        step: "verify_payment",
        orderNumber: orderId || undefined,
        errorMessage: orderId
          ? `Post-redirect payment callback returned status=${status || "unknown"}`
          : "Post-redirect payment callback landed without orderId",
      });
    }
    if (isManagedGatewayWindow()) {
      const closeTimer = setTimeout(() => {
        try {
          window.close();
        } catch {
          // Browser prevented auto-close; callback page still redirects cleanly below
        }
      }, 250);
      return () => clearTimeout(closeTimer);
    }
  }, [isSuccess, isCancelled, isFailed, isVerifying, orderId, guestToken]);

  useEffect(() => {
    timerRef.current = setInterval(() => {
      setCountdown((prev) => prev - 1);
    }, 1000);

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, []);

  useEffect(() => {
    if (countdown <= 0 || isVerifying) {
      if (isSuccess) {
        router.push(successTargetUrl);
      } else if (isCancelled) {
        const cancelledUrl = orderId
          ? `/checkout?cancelled=true&orderId=${encodeURIComponent(orderId)}${guestTokenSuffix}`
          : "/checkout?cancelled=true";
        router.push(cancelledUrl);
      } else if (isFailed) {
        const failedUrl = orderId
          ? `/checkout?failed=true&orderId=${encodeURIComponent(orderId)}${guestTokenSuffix}`
          : "/checkout?failed=true";
        router.push(failedUrl);
      } else if (orderId) {
        router.push(`/checkout?verifying=true&orderId=${encodeURIComponent(orderId)}${guestTokenSuffix}`);
      } else {
        router.push("/checkout?failed=true");
      }
    }
  }, [countdown, router, isSuccess, isCancelled, isFailed, isVerifying, orderId, guestTokenSuffix, successTargetUrl]);

  return (
    <div className="min-h-[60vh] flex flex-col items-center justify-center p-4">
      <div className="bg-white p-8 rounded-xl shadow-lg max-w-md w-full text-center flex flex-col items-center">
        {isSuccess ? (
          <CheckCircleIcon className="w-20 h-20 text-emerald-500 mb-4" />
        ) : isCancelled ? (
          <div className="w-20 h-20 rounded-full bg-neutral-100 border border-neutral-300 flex items-center justify-center text-3xl mb-4 text-neutral-600">
            🛒
          </div>
        ) : (
          <div className="w-16 h-16 rounded-full border-4 border-slate-900 border-t-transparent animate-spin mb-4" />
        )}
        
        <h1 className="text-2xl font-bold mb-2 text-neutral-900">
          {isSuccess ? "Payment Successful!" : isCancelled ? "Payment Cancelled" : "Verifying Payment Status..."}
        </h1>
        
        <p className="text-neutral-600 mb-6 text-sm leading-relaxed">
          {isSuccess 
            ? `Your order ${orderId ? "#" + orderId : ""} has been placed successfully.` 
            : isCancelled
            ? "You cancelled the payment. All your items are safely in your cart. Returning to checkout..."
            : "Confirming transaction status with your bank. Please wait..."}
        </p>

        {!isVerifying && (
          <p className="text-xs text-neutral-400 mb-6">
            Redirecting in {countdown} seconds...
          </p>
        )}

        <Button 
          onClick={() => {
            if (isSuccess) {
              router.push(successTargetUrl);
            } else if (isCancelled) {
              router.push(orderId ? `/checkout?cancelled=true&orderId=${encodeURIComponent(orderId)}${guestTokenSuffix}` : "/checkout?cancelled=true");
            } else if (isFailed) {
              router.push(orderId ? `/checkout?failed=true&orderId=${encodeURIComponent(orderId)}${guestTokenSuffix}` : "/checkout?failed=true");
            } else if (orderId) {
              router.push(`/checkout?verifying=true&orderId=${encodeURIComponent(orderId)}${guestTokenSuffix}`);
            } else {
              router.push("/checkout?failed=true");
            }
          }}
          className="w-full"
        >
          {isSuccess ? (user ? "View Orders Now" : "View Order Confirmation") : isCancelled || isFailed ? "Back to Checkout" : "Verify Payment Status"}
        </Button>
      </div>
    </div>
  );
};
