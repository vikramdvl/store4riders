"use client";

import React, { useState } from "react";
import { toast } from "sonner";
import {
  ExclamationTriangleIcon,
  ArrowPathIcon,
  XCircleIcon,
  ArrowUturnLeftIcon,
  CheckCircleIcon,
} from "@heroicons/react/24/outline";
import { formatDateTimeIST, formatPrice } from "@store4riders/shared-utils";
import type { IOrderEdgistifySync } from "@store4riders/shared-types";
import {
  useEdgistifyCancel,
  useEdgistifyPush,
  useEdgistifyReturn,
} from "@/core/hooks/useAdminEdgistify";

interface EdgistifyFulfillmentCardProps {
  orderId: string;
  edgistify: IOrderEdgistifySync;
}

const STATUS_BADGE_STYLES: Record<string, string> = {
  synced: "bg-emerald-100 text-emerald-800 border-emerald-300",
  syncing: "bg-blue-100 text-blue-800 border-blue-300",
  pending: "bg-amber-100 text-amber-800 border-amber-300",
  failed: "bg-rose-100 text-rose-800 border-rose-300",
  partially_cancelled: "bg-orange-100 text-orange-800 border-orange-300",
  cancelled: "bg-slate-200 text-slate-800 border-slate-300",
  partially_returned: "bg-purple-100 text-purple-800 border-purple-300",
  returned: "bg-indigo-100 text-indigo-800 border-indigo-300",
};

export const EdgistifyFulfillmentCard: React.FC<EdgistifyFulfillmentCardProps> = ({
  orderId,
  edgistify,
}) => {
  const pushMutation = useEdgistifyPush();
  const cancelMutation = useEdgistifyCancel();
  const returnMutation = useEdgistifyReturn();

  const [activeAction, setActiveAction] = useState<"cancel" | "return" | null>(null);
  const [reason, setReason] = useState("");

  if (edgistify.fulfillmentMode !== "edgistify" && edgistify.fulfillmentMode !== "mixed") {
    return null;
  }

  const isPureEdgistify = edgistify.fulfillmentMode === "edgistify";
  const status = edgistify.syncStatus || "pending";
  const badgeClass = STATUS_BADGE_STYLES[status] || "bg-slate-100 text-slate-700 border-slate-300";

  const canPush = status === "pending" || status === "failed" || status === "not_applicable";
  const canCancel = status === "synced" || status === "partially_cancelled";
  const canReturn = status === "synced" || status === "partially_returned";

  const handlePush = () => {
    pushMutation.mutate(orderId, {
      onSuccess: (res: any) => {
        toast.success(res?.message || "Order synced with Edgistify!");
      },
      onError: (err: any) => {
        const msg =
          err?.response?.data?.error ||
          err?.response?.data?.message ||
          err?.message ||
          "Failed to push order to Edgistify";
        toast.error(msg);
      },
    });
  };

  const handleSubmitAction = () => {
    const cleanReason = reason.trim();
    if (cleanReason.length < 3) {
      toast.error("Please enter a reason (minimum 3 characters)");
      return;
    }

    if (activeAction === "cancel") {
      cancelMutation.mutate(
        { orderId, reason: cleanReason },
        {
          onSuccess: (res: any) => {
            toast.success(res?.message || "Edgistify order cancelled!");
            setActiveAction(null);
            setReason("");
          },
          onError: (err: any) => {
            const msg =
              err?.response?.data?.error ||
              err?.response?.data?.message ||
              err?.message ||
              "Edgistify rejected cancellation";
            toast.error(msg);
          },
        }
      );
    } else if (activeAction === "return") {
      returnMutation.mutate(
        { orderId, reason: cleanReason },
        {
          onSuccess: (res: any) => {
            toast.success(res?.message || "Edgistify return created!");
            setActiveAction(null);
            setReason("");
          },
          onError: (err: any) => {
            const msg =
              err?.response?.data?.error ||
              err?.response?.data?.message ||
              err?.message ||
              "Edgistify rejected return";
            toast.error(msg);
          },
        }
      );
    }
  };

  const settlement = edgistify.settlement;
  const submittedItems = Array.isArray(edgistify.submittedItems) ? edgistify.submittedItems : [];
  const events = Array.isArray(edgistify.events) ? edgistify.events : [];
  const isInvalidSkuError = /invalid product\s*-\s*sku id/i.test(edgistify.lastError || "");

  return (
    <div
      className={`p-3.5 rounded-xl border text-xs space-y-3 ${
        isPureEdgistify
          ? "bg-orange-50/90 border-orange-300 text-orange-950"
          : "bg-amber-50/90 border-amber-300 text-amber-950"
      }`}
    >
      {/* Header & Warning */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2 min-w-0">
          {status === "synced" ? (
            <CheckCircleIcon className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
          ) : (
            <ExclamationTriangleIcon className="w-5 h-5 text-orange-600 shrink-0 mt-0.5" />
          )}
          <div className="min-w-0">
            <p className="font-black uppercase tracking-wider text-[10px]">
              {isPureEdgistify
                ? "Fulfilled by Edgistify (Rynox / Cramster)"
                : "Mixed Order — Split Fulfillment Active"}
            </p>
            <p className="text-[11px] mt-0.5 font-medium">
              {isPureEdgistify
                ? "DO NOT book Shiprocket, Delhivery, or Xpressbees for this order. Edgistify ships it directly."
                : "Rynox / Cramster items go to Edgistify. Only Store4Riders items will be booked below."}
            </p>
          </div>
        </div>
        <span
          className={`px-2 py-0.5 rounded-full border text-[10px] font-black uppercase tracking-wider shrink-0 ${badgeClass}`}
        >
          {status.replace(/_/g, " ")}
        </span>
      </div>

      {/* Meta Row */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px]">
        {edgistify.externalOrderId && (
          <span>
            <span className="font-semibold text-slate-600">Order ID:</span>{" "}
            <span className="font-mono font-bold text-slate-900">{edgistify.externalOrderId}</span>
          </span>
        )}
        <span>
          <span className="font-semibold text-slate-600">Attempts:</span>{" "}
          <span className="font-bold text-slate-900">{edgistify.attempts ?? 0}</span>
        </span>
        {edgistify.externalStatus && (
          <span>
            <span className="font-semibold text-slate-600">Courier Status:</span>{" "}
            <span className="font-bold text-slate-900">
              {edgistify.externalStatus.replace(/_/g, " ")}
            </span>
            {edgistify.externalStatusAt ? (
              <span className="text-slate-500"> · {formatDateTimeIST(edgistify.externalStatusAt)}</span>
            ) : null}
          </span>
        )}
        {edgistify.awb && (
          <span>
            <span className="font-semibold text-slate-600">AWB:</span>{" "}
            {edgistify.trackingUrl ? (
              <a
                href={edgistify.trackingUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-mono font-bold text-blue-700 underline hover:text-blue-900"
              >
                {edgistify.awb}
              </a>
            ) : (
              <span className="font-mono font-bold text-slate-900">{edgistify.awb}</span>
            )}
            {edgistify.courierName ? ` (${edgistify.courierName})` : ""}
          </span>
        )}
      </div>

      {/* Last Error */}
      {edgistify.lastError && (
        <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-900 text-[11px] space-y-1">
          <div className="flex flex-wrap items-center gap-1.5 font-bold text-rose-800">
            <span>
              Last Error{edgistify.lastHttpStatus ? ` (HTTP ${edgistify.lastHttpStatus})` : ""}
            </span>
            {typeof edgistify.lastRetryable === "boolean" && (
              <span
                className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider border ${
                  edgistify.lastRetryable
                    ? "bg-amber-100 text-amber-800 border-amber-300"
                    : "bg-rose-100 text-rose-800 border-rose-300"
                }`}
              >
                {edgistify.lastRetryable ? "Retryable" : "Non-retryable"}
              </span>
            )}
          </div>
          <p className="font-mono text-[11px] font-semibold break-words text-rose-900">
            {edgistify.lastError}
          </p>
          {isInvalidSkuError && (
            <p className="text-[10.5px] text-rose-800/90 leading-snug">
              This SKU was not found in the connected Edgistify account&apos;s catalog (staging sandbox only contains test SKUs). Verify the SKU spelling, map an <code className="font-mono font-semibold">edgistifySku</code> on the product/variant, or ask Edgistify to add this SKU.
            </p>
          )}
        </div>
      )}

      {/* Settlement Snapshot */}
      {settlement && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
          <div className="p-2 rounded-lg bg-white/80 border border-slate-200">
            <span className="block text-[9px] uppercase font-bold text-slate-500">Edgistify Value</span>
            <span className="font-extrabold text-slate-900">{formatPrice(settlement.edgPayableTotal)}</span>
          </div>
          <div className="p-2 rounded-lg bg-white/80 border border-slate-200">
            <span className="block text-[9px] uppercase font-bold text-slate-500">Online (S4R)</span>
            <span className="font-extrabold text-slate-900">
              {formatPrice(settlement.onlineAllocatedToEdgistify)}
            </span>
          </div>
          <div className="p-2 rounded-lg bg-white/80 border border-slate-200">
            <span className="block text-[9px] uppercase font-bold text-slate-500">Edgistify COD</span>
            <span className="font-extrabold text-slate-900">{formatPrice(settlement.codSentToEdgistify)}</span>
          </div>
          <div className="p-2 rounded-lg bg-white/80 border border-slate-200">
            <span className="block text-[9px] uppercase font-bold text-slate-500">Own COD (S4R)</span>
            <span className="font-extrabold text-slate-900">{formatPrice(settlement.internalCodAmount)}</span>
          </div>
        </div>
      )}

      {/* Submitted Snapshot Items */}
      {submittedItems.length > 0 && (
        <div className="rounded-lg bg-white/80 border border-slate-200 overflow-hidden">
          <div className="grid grid-cols-12 px-2.5 py-1.5 bg-slate-100 text-[9px] font-black uppercase tracking-wider text-slate-600">
            <span className="col-span-6">Submitted SKU</span>
            <span className="col-span-2 text-center">Ord</span>
            <span className="col-span-2 text-center">Cxl</span>
            <span className="col-span-2 text-center">Ret</span>
          </div>
          <div className="divide-y divide-slate-100">
            {submittedItems.map((it, idx) => (
              <div key={`${it.productSku}-${idx}`} className="grid grid-cols-12 px-2.5 py-1.5 text-[11px] items-center">
                <span className="col-span-6 font-mono font-semibold text-slate-900 truncate" title={it.productSku}>
                  {it.productSku}
                </span>
                <span className="col-span-2 text-center font-bold text-slate-900">{it.quantity}</span>
                <span className="col-span-2 text-center font-semibold text-rose-700">{it.cancelledQty}</span>
                <span className="col-span-2 text-center font-semibold text-purple-700">{it.returnedQty}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Attempt History */}
      {events.length > 0 && (
        <details className="rounded-lg bg-white/80 border border-slate-200 p-2 text-[11px]">
          <summary className="cursor-pointer font-bold text-slate-700 select-none">
            Sync Attempt History ({events.length})
          </summary>
          <div className="mt-2 space-y-1.5 divide-y divide-slate-100">
            {events.slice().reverse().map((ev, idx) => (
              <div key={`${ev.action}-${ev.timestamp}-${idx}`} className={idx > 0 ? "pt-1.5" : ""}>
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="font-bold uppercase text-[10px] text-slate-800">
                    {ev.action} · HTTP {ev.status} ·{" "}
                    <span className={ev.ok ? "text-emerald-700" : "text-rose-700"}>
                      {ev.ok ? "OK" : "FAILED"}
                    </span>
                  </span>
                  <span className="text-[10px] text-slate-500">
                    {ev.timestamp ? formatDateTimeIST(ev.timestamp) : ""}
                  </span>
                </div>
                {Array.isArray(ev.payloadSkus) && ev.payloadSkus.length > 0 && (
                  <p className="font-mono text-[10px] text-slate-600 break-all">
                    SKU: {ev.payloadSkus.join(", ")}
                  </p>
                )}
                <p className="text-[10.5px] text-slate-800 break-words">{ev.message}</p>
              </div>
            ))}
          </div>
        </details>
      )}

      {/* Action Buttons */}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        {canPush && (
          <button
            type="button"
            disabled={pushMutation.isPending}
            onClick={handlePush}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-[11px] font-bold transition-colors disabled:opacity-50 cursor-pointer"
          >
            <ArrowPathIcon className={`w-3.5 h-3.5 ${pushMutation.isPending ? "animate-spin" : ""}`} />
            {pushMutation.isPending ? "Syncing..." : status === "failed" ? "Retry Push" : "Push to Edgistify"}
          </button>
        )}
        {canCancel && (
          <button
            type="button"
            onClick={() => setActiveAction(activeAction === "cancel" ? null : "cancel")}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold transition-colors cursor-pointer"
          >
            <XCircleIcon className="w-3.5 h-3.5" />
            Cancel on Edgistify
          </button>
        )}
        {canReturn && (
          <button
            type="button"
            onClick={() => setActiveAction(activeAction === "return" ? null : "return")}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold transition-colors cursor-pointer"
          >
            <ArrowUturnLeftIcon className="w-3.5 h-3.5" />
            Return on Edgistify
          </button>
        )}
      </div>

      {/* Inline Reason Input for Cancel / Return */}
      {activeAction && (
        <div className="flex flex-col sm:flex-row gap-2 pt-1">
          <input
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={
              activeAction === "cancel"
                ? "Enter cancellation reason..."
                : "Enter return reason (required by Edgistify)..."
            }
            className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-orange-400"
          />
          <button
            type="button"
            disabled={cancelMutation.isPending || returnMutation.isPending}
            onClick={handleSubmitAction}
            className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold disabled:opacity-50 cursor-pointer shrink-0"
          >
            {cancelMutation.isPending || returnMutation.isPending
              ? "Submitting..."
              : activeAction === "cancel"
                ? "Confirm Cancel"
                : "Confirm Return"}
          </button>
        </div>
      )}
    </div>
  );
};
