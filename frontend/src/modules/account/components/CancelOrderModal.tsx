"use client";

import React, { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, XCircle } from "lucide-react";
import { formatPrice } from "@store4riders/shared-utils";
import Modal from "@/components/ui/Modal";
import { useCancelOrder } from "@/core/hooks/useOrderActions";

const CANCELLATION_REASONS = [
  "Ordered by mistake / Changed my mind",
  "Ordered wrong size or model",
  "Need to change delivery address or phone number",
  "Need to change payment method",
  "Found a better price or delivery timeline too long",
  "Other reason",
] as const;

interface CancelOrderModalProps {
  order: any;
  isOpen: boolean;
  onClose: () => void;
  onCancelled?: () => void;
}

export function CancelOrderModal({
  order,
  isOpen,
  onClose,
  onCancelled,
}: CancelOrderModalProps) {
  const cancelOrderMutation = useCancelOrder();
  const [selectedReason, setSelectedReason] = useState<string>(CANCELLATION_REASONS[0]);
  const [customNote, setCustomNote] = useState<string>("");

  useEffect(() => {
    if (isOpen) {
      setSelectedReason(CANCELLATION_REASONS[0]);
      setCustomNote("");
    }
  }, [isOpen]);

  if (!order) return null;

  const isOther = selectedReason === "Other reason";
  const finalReason = isOther
    ? customNote.trim()
    : customNote.trim()
    ? `${selectedReason} — ${customNote.trim()}`
    : selectedReason;

  const paymentMethod = String(order.paymentMethod || "").toLowerCase();
  const isCod = paymentMethod === "cod";
  const isDirectUpi = paymentMethod === "upi" || paymentMethod === "gpay";
  const partialAdvance = Number(order.pricing?.codPartialPaymentAmount || 0);
  const capturedSummaryAmount = Number(order.paymentSummary?.refundableAmount ?? order.paymentSummary?.amount ?? 0);
  const paidOnlineAmount =
    capturedSummaryAmount > 0
      ? capturedSummaryAmount
      : isCod
      ? partialAdvance
      : Number(order.pricing?.total || order.totalAmount || 0);

  const gatewayLabel = String(
    order.paymentSummary?.gateway || (isCod ? "payu" : paymentMethod) || "payment gateway"
  ).toUpperCase();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (finalReason.length < 3 || cancelOrderMutation.isPending) return;
    const targetId = String(order._id || order.id || order.orderNumber);
    cancelOrderMutation.mutate(
      { orderId: targetId, reason: finalReason },
      {
        onSuccess: () => {
          onCancelled?.();
          onClose();
        },
      }
    );
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => {
        if (!cancelOrderMutation.isPending) onClose();
      }}
      title={`Cancel Order #${order.orderNumber || String(order._id || order.id).slice(-8).toUpperCase()}`}
      maxWidth="max-w-lg"
      zIndex="z-[80]"
    >
      <form onSubmit={handleSubmit} className="space-y-4 font-sans">
        {/* Transparent Refund Expectancy Card */}
        {paidOnlineAmount > 0 ? (
          isDirectUpi ? (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 flex items-start gap-2.5">
              <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-bold">Manual UPI Refund (24–48 Hours)</p>
                <p className="text-amber-900 leading-relaxed">
                  You paid <strong>{formatPrice(paidOnlineAmount)}</strong> via Direct UPI. Once cancelled, our support team will refund it directly to your UPI source within 24–48 hours.
                </p>
              </div>
            </div>
          ) : (
            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-bold">Automatic Online Refund ({formatPrice(paidOnlineAmount)})</p>
                <p className="text-emerald-900 leading-relaxed">
                  {isCod
                    ? `Your COD advance of ${formatPrice(paidOnlineAmount)}`
                    : `Your online payment of ${formatPrice(paidOnlineAmount)}`}{" "}
                  will be refunded automatically via <strong>{gatewayLabel}</strong> to your original source in 1–5 business days per RBI guidelines.
                </p>
              </div>
            </div>
          )
        ) : (
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-800 flex items-start gap-2.5">
            <Info className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Cash on Delivery — ₹0 Paid Online</p>
              <p className="text-slate-600 mt-0.5">
                No online payment was collected for this order, so no refund is needed.
              </p>
            </div>
          </div>
        )}

        {/* Reason Selection */}
        <div className="space-y-2">
          <label className="block text-xs font-bold uppercase tracking-wider text-slate-700">
            Select Reason for Cancellation <span className="text-red-500">*</span>
          </label>
          <div className="space-y-1.5">
            {CANCELLATION_REASONS.map((reasonOption) => {
              const isChecked = selectedReason === reasonOption;
              return (
                <label
                  key={reasonOption}
                  className={`flex items-center gap-2.5 p-2.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                    isChecked
                      ? "bg-red-50/70 border-red-300 text-red-950 font-semibold"
                      : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <input
                    type="radio"
                    name="cancelReason"
                    value={reasonOption}
                    checked={isChecked}
                    onChange={() => setSelectedReason(reasonOption)}
                    className="text-red-600 focus:ring-red-500"
                  />
                  <span>{reasonOption}</span>
                </label>
              );
            })}
          </div>
        </div>

        {/* Optional Note / Required for Other */}
        <div>
          <label
            htmlFor="cancel-custom-note"
            className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1"
          >
            {isOther ? "Please specify reason *" : "Additional details (optional)"}
          </label>
          <textarea
            id="cancel-custom-note"
            rows={2}
            maxLength={400}
            value={customNote}
            onChange={(e) => setCustomNote(e.target.value)}
            placeholder={
              isOther
                ? "Please share why you are cancelling (minimum 3 characters)..."
                : "Any extra note for our team..."
            }
            required={isOther}
            className="w-full px-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-red-500"
          />
        </div>

        <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-600 flex items-center gap-2">
          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
          <span>Cancellation is immediate and cannot be undone once confirmed.</span>
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
          <button
            type="button"
            disabled={cancelOrderMutation.isPending}
            onClick={onClose}
            className="min-h-[40px] px-4 py-2 rounded-lg border border-slate-300 text-xs font-bold uppercase tracking-wider text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-50"
          >
            Keep Order
          </button>
          <button
            type="submit"
            disabled={cancelOrderMutation.isPending || finalReason.length < 3}
            className="min-h-[40px] px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold uppercase tracking-wider transition-colors inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <XCircle className="w-3.5 h-3.5" />
            <span>{cancelOrderMutation.isPending ? "Cancelling..." : "Confirm Cancel Order"}</span>
          </button>
        </div>
      </form>
    </Modal>
  );
}
