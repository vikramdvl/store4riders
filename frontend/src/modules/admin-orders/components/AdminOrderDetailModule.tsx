"use client";

import React, { useState, useRef, useEffect } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { CartItemImage } from "@/components/ui/CartItemImage";
import { formatISTDateTime, formatISTShortDateTime } from "@/core/utils/istDate";
import { formatPrice, getOrderExchangesList } from "@store4riders/shared-utils";
import { useQueryClient } from "@tanstack/react-query";
import { useAdminOrderById } from "@/core/hooks/useOrderById";
import { syncOrderPaymentStatus } from "@/core/hooks/useCheckout";
import { 
  useAdminUpdateOrderStatus, 
  useAdminAddOrderNote, 
  useAdminRefundOrder,
  useAdminHandleReturn, 
  useAdminCompleteExchange,
  useAdminDeleteOrder,
  useAdminResendInvoiceEmail,
  useAdminAssignWarehouse,
  useAdminSendWhatsAppConfirm,
  useAdminReplyWhatsApp,
  useAdminSendInvoiceWhatsApp
} from "@/core/hooks/useAdminOrders";
import { useWarehouses } from "@/core/hooks/useWarehouses";
import { useGenerateInvoice } from "@/core/hooks/useOrderActions";
import { useOrderShipments } from "@/core/hooks/useShipments";
import {
  usePushToShiprocket,
  useCancelShipment,
  useSyncTracking,
  useLinkShiprocketShipment,
} from "@/core/hooks/useAdminShipments";
import { usePublicSettings } from "@/core/hooks/usePaymentSettings";
import { ConfirmModal, useConfirmDialog } from "@/components/ui/ConfirmModal";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import {
  ExchangeWorkflowModals,
  resolveOrderExchangeState,
  type ActiveExchangeActionModal,
} from "./ExchangeWorkflowModals";
import { EditOrderItemsModal } from "./EditOrderItemsModal";
import { toast } from "sonner";
import { 
  ArrowLeftIcon, 
  DocumentArrowDownIcon, 
  ChatBubbleLeftRightIcon, 
  TrashIcon, 
  ChevronDownIcon, 
  CheckIcon,
  EnvelopeIcon,
  BuildingStorefrontIcon,
  BanknotesIcon,
  CheckCircleIcon,
  ExclamationTriangleIcon,
  ExclamationCircleIcon,
  ClockIcon,
  XCircleIcon,
  LockClosedIcon,
  PhoneIcon,
  XMarkIcon,
  ClipboardDocumentIcon,
  TruckIcon,
  PrinterIcon,
  PencilSquareIcon,
  ArrowPathIcon,
  LinkIcon
} from "@heroicons/react/24/outline";
import { useRouter } from "next/navigation";
import { useAuthStore } from "@/stores/useAuthStore";

const STATUS_OPTIONS = [
  "pending_payment", "confirmed", "processing", "packed", "shipped", 
  "delivered", "cancelled", "failed", "refunded", 
  "return_requested", "return_approved", "return_picked", "returned"
];

const getStatusLabel = (status: string) => {
  switch (status) {
    case "return_requested": return "Exchange Requested";
    case "return_approved": return "Exchange Approved";
    case "return_picked": return "Exchange Picked Up";
    case "returned": return "Exchange Completed";
    default: return status.replace(/_/g, " ");
  }
};

const getStatusNotificationBadge = (
  status: string,
  order: any
): { label: string; className: string; title: string } | null => {
  const configs: Record<string, { waSent: boolean; emailSent: boolean; label: string }> = {
    shipped: {
      waSent: Boolean(order?.shippedWaSentAt),
      emailSent: Boolean(order?.shippedEmailSentAt),
      label: "Shipped",
    },
    delivered: {
      waSent: Boolean(order?.deliveredWaSentAt),
      emailSent: Boolean(order?.deliveredEmailSentAt),
      label: "Delivered",
    },
    cancelled: {
      waSent: Boolean(order?.cancelledWaSentAt),
      emailSent: Boolean(order?.cancelledEmailSentAt),
      label: "Cancelled",
    },
  };
  const cfg = configs[status];
  if (!cfg) return null;

  if (cfg.waSent && cfg.emailSent) {
    return {
      label: "Sent",
      className: "bg-neutral-100 text-neutral-600 border-neutral-200",
      title: `${cfg.label} WhatsApp & Email already sent (no duplicate will be sent)`,
    };
  }

  // Re-selecting the already active status does not trigger notifications in backend
  if (order?.status === status) return null;

  if (cfg.waSent && !cfg.emailSent) {
    return {
      label: "Email",
      className: "bg-blue-50 text-blue-700 border-blue-200",
      title: `${cfg.label} WhatsApp already sent; sends Email`,
    };
  }
  if (!cfg.waSent && cfg.emailSent) {
    return {
      label: "WA",
      className: "bg-emerald-50 text-emerald-700 border-emerald-200",
      title: `${cfg.label} Email already sent; sends WhatsApp`,
    };
  }
  return {
    label: status === "shipped" ? "WA + Email + PDF" : "WA + Email",
    className: "bg-emerald-50 text-emerald-700 border-emerald-200",
    title:
      status === "shipped"
        ? "Sends Shipped WhatsApp, Email & GST Invoice PDF"
        : `Sends ${cfg.label} WhatsApp & Email`,
  };
};

const isInterStateTax = (originState: string, buyerState: string): boolean => {
  const normalize = (st: string) => {
    const s = (st || "").toLowerCase().replace(/[^a-z]/g, "").trim();
    if (s === "mh" || s === "maharashtra") return "maharashtra";
    if (s === "wb" || s === "westbengal" || s === "bengal") return "westbengal";
    if (s === "br" || s === "bihar") return "bihar";
    if (s === "jh" || s === "jharkhand") return "jharkhand";
    if (s === "dl" || s === "delhi" || s === "nctofdelhi") return "delhi";
    if (s === "ka" || s === "karnataka") return "karnataka";
    if (s === "tn" || s === "tamilnadu") return "tamilnadu";
    if (s === "up" || s === "uttarpradesh") return "uttarpradesh";
    if (s === "gj" || s === "gujarat") return "gujarat";
    if (s === "rj" || s === "rajasthan") return "rajasthan";
    return s;
  };

  const normOrigin = normalize(originState);
  const normBuyer = normalize(buyerState);
  if (!normOrigin || !normBuyer) return false;
  return normOrigin !== normBuyer;
};

export interface AdminOrderDetailModuleProps {
  orderId: string;
  isModal?: boolean;
  onClose?: () => void;
}

export const AdminOrderDetailModule = ({ orderId, isModal = false, onClose }: AdminOrderDetailModuleProps) => {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);

  const { user } = useAuthStore();
  const userRole = user?.role;
  const isCustomerCare = userRole === "customer_care";
  const isLogistic = userRole === "logistic";
  const isAdminOrSuperAdmin = userRole === "admin" || userRole === "super_admin";

  const { data: order, isLoading } = useAdminOrderById(orderId);
  const { data: publicSettings } = usePublicSettings();
  const { data: warehouses } = useWarehouses();
  const { data: orderShipments } = useOrderShipments(orderId);
  const forwardShipments = (orderShipments || []).filter(
    (s: any) =>
      s.shipmentType !== "reverse" &&
      !String(s.idempotencyKey || "").startsWith("exchange_fwd_")
  );
  const activeForwardShipments = forwardShipments.filter(
    (s: any) => !["CANCELLED", "FAILED"].includes(String(s.status || "").toUpperCase())
  );
  const latestShipment =
    activeForwardShipments[0] ||
    forwardShipments[0] ||
    (orderShipments || []).find((s: any) => s.shipmentType !== "reverse") ||
    null;
  const updateStatusMutation = useAdminUpdateOrderStatus();
  const addNoteMutation = useAdminAddOrderNote();
  const refundOrderMutation = useAdminRefundOrder();
  const handleReturnMutation = useAdminHandleReturn();
  const completeExchangeMutation = useAdminCompleteExchange();
  const generateInvoiceMutation = useGenerateInvoice();
  const resendInvoiceMutation = useAdminResendInvoiceEmail();
  const assignWarehouseMutation = useAdminAssignWarehouse();
  const sendWhatsAppConfirmMutation = useAdminSendWhatsAppConfirm();
  const sendInvoiceWhatsAppMutation = useAdminSendInvoiceWhatsApp();
  const replyWhatsAppMutation = useAdminReplyWhatsApp();
  const [waReplyText, setWaReplyText] = useState("");
  const deleteOrderMutation = useAdminDeleteOrder();
  const pushToShiprocketMutation = usePushToShiprocket();
  const cancelShipmentMutation = useCancelShipment();
  const syncTrackingMutation = useSyncTracking();
  const linkShiprocketMutation = useLinkShiprocketShipment();
  const [showLinkShiprocket, setShowLinkShiprocket] = useState(false);
  const [linkSrOrderId, setLinkSrOrderId] = useState("");
  const [linkSrAwb, setLinkSrAwb] = useState("");
  const router = useRouter();
  const queryClient = useQueryClient();

  const [isSyncingGateway, setIsSyncingGateway] = useState(false);
  const [noteText, setNoteText] = useState("");
  const [returnNote, setReturnNote] = useState("");
  const [isRefundModalOpen, setIsRefundModalOpen] = useState(false);
  const [isEditItemsModalOpen, setIsEditItemsModalOpen] = useState(false);
  const [refundAmountInput, setRefundAmountInput] = useState("");
  const [refundReason, setRefundReason] = useState("");
  const [refundRestoreStock, setRefundRestoreStock] = useState(true);
  const [activeExchangeModal, setActiveExchangeModal] = useState<ActiveExchangeActionModal>(null);
  const [isStatusDropdownOpen, setIsStatusDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const {
    confirmState,
    isConfirmLoading,
    askConfirm,
    closeConfirm,
    handleConfirm,
  } = useConfirmDialog();

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsStatusDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  if (isLoading) {
    if (isModal) {
      if (!mounted || typeof document === "undefined") return null;
      return createPortal(
        <div className="fixed inset-0 z-[100] bg-slate-900/80 flex items-center justify-center p-3 sm:p-6 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl p-10 max-w-sm w-full text-center space-y-3 shadow-2xl border border-slate-200">
            <div className="w-10 h-10 border-4 border-brand border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="text-slate-800 font-bold text-xs uppercase tracking-wider">Loading Full Order File...</p>
          </div>
        </div>,
        document.body
      );
    }
    return <div className="p-12 text-center animate-pulse text-neutral-500 font-bold uppercase">Loading Order...</div>;
  }

  if (!order) {
    if (isModal) {
      if (!mounted || typeof document === "undefined") return null;
      return createPortal(
        <div className="fixed inset-0 z-[100] bg-slate-900/80 flex items-center justify-center p-3 sm:p-6 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl p-8 max-w-sm w-full text-center space-y-3 shadow-2xl border border-slate-200">
            <p className="text-red-600 font-bold text-sm">Order file could not be found.</p>
            {onClose && (
              <button onClick={onClose} className="px-4 py-2 bg-slate-900 text-white rounded-lg text-xs font-bold uppercase">
                Close
              </button>
            )}
          </div>
        </div>,
        document.body
      );
    }
    return <div className="p-12 text-center text-red-500 font-bold">Order not found.</div>;
  }

  // Resolve assigned warehouse dynamically
  const assignedWarehouse = warehouses?.find((w: any) => String(w.id || w._id) === String((order as any).warehouseId)) 
    || warehouses?.find((w: any) => w.isDefault) 
    || warehouses?.[0];

  const originState = (assignedWarehouse?.state || "Maharashtra").trim();
  const customerState = (order.shippingAddress?.state || "").trim();
  const isInterState = isInterStateTax(originState, customerState);

  // Dynamic Tax calculations
  const orderTaxRate = typeof order.pricing?.taxRate === "number" ? order.pricing.taxRate : 0;
  const halfTaxRate = orderTaxRate > 0 ? (orderTaxRate / 2) : 0;
  const igstRateLabel = orderTaxRate % 1 === 0 ? `${orderTaxRate}%` : `${orderTaxRate.toFixed(1)}%`;
  const halfRateLabel = halfTaxRate % 1 === 0 ? `${halfTaxRate}%` : `${halfTaxRate.toFixed(1)}%`;

  // Status & Settlement flags
  const isPaymentFailed = order.status === "failed";
  const isPendingPayment = order.status === "pending_payment";
  const isCancelled = order.status === "cancelled";
  const isRefunded = order.status === "refunded";
  const isUnsettled = isPaymentFailed || isPendingPayment || isCancelled;
  const isNonDispatchable = isUnsettled || isRefunded;
  const paymentSummary = order.paymentSummary;
  const hasCapturedOnlineFunds = Boolean(
    paymentSummary &&
      ["captured", "partially_refunded", "refunded"].includes(paymentSummary.status) &&
      (paymentSummary.amount || 0) > 0
  );
  const canAdminIssueRefund = Boolean(isAdminOrSuperAdmin && (paymentSummary?.refundableAmount || 0) > 0);
  const hasBlockingShipment = Boolean(
    latestShipment &&
      !["CANCELLED", "FAILED", "RETURNED"].includes(String(latestShipment.status || "").toUpperCase()) &&
      (Boolean(latestShipment.awb) ||
        !["DRAFT", "CREATED", ""].includes(String(latestShipment.status || "").toUpperCase()))
  );
  const isPackingEditableStatus = ["confirmed", "processing", "packed"].includes(order.status);
  const canEditOrderItems = Boolean(
    (isAdminOrSuperAdmin || isLogistic || userRole === "order_manager") &&
      isPackingEditableStatus &&
      !hasBlockingShipment
  );

  // COD & Payment calculations
  const isCod = String(order.paymentMethod || "").toLowerCase() === "cod";
  const advancePaid = isRefunded
    ? (paymentSummary?.amount || order.pricing?.codPartialPaymentAmount || (!isCod ? (order.pricing?.total || 0) : 0))
    : isUnsettled
    ? (hasCapturedOnlineFunds ? paymentSummary!.amount : 0)
    : isCod
    ? (order.pricing?.codPartialPaymentAmount || 0)
    : (order.pricing?.total || 0);

  const balanceCodToCollect = isCod && !isNonDispatchable
    ? (order.pricing?.codAmountToCollect !== undefined
        ? order.pricing.codAmountToCollect
        : Math.max(0, (order.pricing?.total || 0) - (order.pricing?.codPartialPaymentAmount || 0)))
    : 0;

  const openRefundModal = () => {
    const defaultAmt = paymentSummary?.refundableAmount ?? 0;
    setRefundAmountInput(defaultAmt > 0 ? String(defaultAmt) : "");
    setRefundReason("");
    setRefundRestoreStock(["confirmed", "processing", "packed"].includes(order.status));
    setIsRefundModalOpen(true);
  };

  const handleSubmitRefund = (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentSummary || refundOrderMutation.isPending) return;
    const parsedAmount = Number(refundAmountInput);
    const maxRefundable = paymentSummary.refundableAmount;
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0 || parsedAmount > maxRefundable + 0.01) {
      toast.error(`Enter a valid refund amount between ₹1 and ₹${maxRefundable}`);
      return;
    }
    const cleanReason = refundReason.trim();
    if (cleanReason.length < 3) {
      toast.error("Please enter a refund reason (at least 3 characters)");
      return;
    }

    const isFullRemaining = Math.abs(parsedAmount - maxRefundable) <= 0.01;
    askConfirm({
      title: isFullRemaining ? "Confirm Full Gateway Refund" : "Confirm Partial Gateway Refund",
      message: `Issue ${isFullRemaining ? "full" : "partial"} refund of ${formatPrice(parsedAmount)} via ${(paymentSummary.gateway || "gateway").toUpperCase()} for Order #${order.orderNumber}?`,
      confirmLabel: "Process Refund",
      variant: "danger",
      onConfirm: () => {
        refundOrderMutation.mutate(
          {
            orderId,
            amount: parsedAmount,
            reason: cleanReason,
            restoreStock:
              isFullRemaining && order.status !== "failed" && order.status !== "cancelled"
                ? refundRestoreStock
                : undefined,
          },
          {
            onSuccess: () => {
              setIsRefundModalOpen(false);
            },
          }
        );
      },
    });
  };

  const handleStatusChange = (newStatus: string) => {
    setIsStatusDropdownOpen(false);
    const pendingOnlineAmt = paymentSummary?.refundableAmount || 0;
    const gwLabel = (paymentSummary?.gateway || "PayU").toUpperCase();

    if (
      newStatus === "refunded" &&
      order.status !== "refunded" &&
      pendingOnlineAmt > 0
    ) {
      askConfirm({
        title: "Status Only — No Gateway Refund Will Be Sent",
        message: `Changing Status to "Refunded" ONLY updates the order label in Store4Riders — it will NOT transfer ${formatPrice(pendingOnlineAmt)} back from ${gwLabel} to the customer.\n\nTo actually send money back via ${gwLabel}, click "Cancel" and use the red "Issue Refund" button instead.\n\nOnly proceed if you ALREADY refunded manually inside the ${gwLabel} dashboard.`,
        confirmLabel: "Mark Status Only (No Money Sent)",
        cancelLabel: "Cancel (Use Issue Refund)",
        variant: "warning",
        onConfirm: () => {
          updateStatusMutation.mutate({ orderId, status: newStatus });
        },
      });
      return;
    }

    if (
      newStatus === "cancelled" &&
      order.status !== "cancelled" &&
      pendingOnlineAmt > 0
    ) {
      askConfirm({
        title: "Order Has Online Payment — Action Required After Cancel",
        message: isCustomerCare
          ? `Cancelling marks Order #${order.orderNumber} as Cancelled & restores stock, but Customer Care cannot release gateway money directly.\n\nRefundable online payment: ${formatPrice(pendingOnlineAmt)} (${gwLabel}).\nA system note will queue this for an Admin to run "Issue Refund".`
          : `Cancelling marks Order #${order.orderNumber} as Cancelled & restores stock, but does NOT send ${formatPrice(pendingOnlineAmt)} back via ${gwLabel} automatically.\n\nAfter cancelling, click the red "Issue Refund" button:\n• Not dispatched yet → refund full online amount\n• Dispatched / RTO → enter partial amount deducting shipping/COD costs`,
        confirmLabel: "Confirm Cancel Status",
        cancelLabel: "Keep Current Status",
        variant: "warning",
        onConfirm: () => {
          updateStatusMutation.mutate({ orderId, status: newStatus });
        },
      });
      return;
    }

    updateStatusMutation.mutate({ orderId, status: newStatus });
  };

  const handleAdminSyncPayment = async () => {
    const orderRef = order?.orderNumber || String((order as any)?._id || order?.id || orderId);
    if (!orderRef || isSyncingGateway) return;
    try {
      setIsSyncingGateway(true);
      const res = await syncOrderPaymentStatus(orderRef);
      if (res?.isConfirmed) {
        toast.success(res.message || "Payment verified with gateway! Order is now confirmed.");
      } else {
        toast.info(res?.message || "Payment has not been captured at the gateway yet.");
      }
      queryClient.invalidateQueries({ queryKey: ["admin", "order", orderId] });
      queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
    } catch (err: any) {
      toast.error(err?.response?.data?.error || "Could not verify payment with gateway.");
    } finally {
      setIsSyncingGateway(false);
    }
  };

  const handleAddNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteText.trim()) return;
    addNoteMutation.mutate({ orderId, text: noteText }, {
      onSuccess: () => setNoteText("")
    });
  };

  const handleReturnAction = (action: "approve" | "reject", exchangeId?: string) => {
    handleReturnMutation.mutate({
      orderId,
      ...(exchangeId ? { exchangeId } : {}),
      action,
      adminNote: returnNote,
    });
  };

  const handleDeleteOrder = () => {
    askConfirm({
      title: "Delete Order",
      message: "Are you sure you want to completely delete this order? This cannot be undone.",
      confirmLabel: "Delete Order",
      variant: "danger",
      onConfirm: () => {
        deleteOrderMutation.mutate(orderId, {
          onSuccess: () => {
            router.push("/admin/orders");
          },
        });
      },
    });
  };

  const handleShareWhatsApp = () => {
    const rawPhone = order.shippingAddress?.phone || "";
    const cleanPhone = rawPhone.replace(/[^0-9]/g, "");
    const formattedPhone = cleanPhone.startsWith("91") ? cleanPhone : `91${cleanPhone}`;
    const invoiceUrl = `${typeof window !== "undefined" ? window.location.origin : ""}/orders/${order.id || (order as any)._id}/invoice`;

    const total = formatPrice(order.pricing?.total || 0);
    const advanceStr = formatPrice(order.pricing?.codPartialPaymentAmount || 0);
    const dueStr = formatPrice(balanceCodToCollect);

    let msg = "";
    if (isPaymentFailed || isPendingPayment) {
      msg = `*Store4Riders — Order Assistance (Payment Update)*\n`;
      msg += `Hello *${order.shippingAddress?.fullName || "Rider"}*,\n`;
      msg += `We noticed you attempted to place order *#${order.orderNumber}* for *${total}*, but payment was not completed at the gateway.\n\n`;
      msg += `Would you like us to help you complete this order or retry payment with UPI/Card?\n\n`;
      msg += `Reply to this message or call our support team for quick assistance!\n`;
      msg += `— Team Store4Riders`;
    } else {
      msg = `*Store4Riders — Tax Invoice & Order Update*\n`;
      msg += `Hello *${order.shippingAddress?.fullName || "Rider"}*,\n`;
      msg += `Thank you for your order *#${order.orderNumber}*!\n\n`;
      msg += `📦 *Order Summary:*\n`;
      msg += `• Total Amount: ${total}\n`;
      if (isCod) {
        msg += `• Online Advance Paid: ${advanceStr}\n`;
        msg += `• *Cash Due on Delivery: ${dueStr}*\n`;
      } else {
        const isSnapmint = String(order.paymentMethod || "").toLowerCase() === "snapmint";
        msg += isSnapmint
          ? `• Payment: Paid Online (Snapmint EMI)\n`
          : `• Payment: Paid Online (Prepaid)\n`;
      }
      const activeReturnDays =
        typeof publicSettings?.returnWindowDays === "number" ? publicSettings.returnWindowDays : undefined;
      const policyStr =
        typeof activeReturnDays === "number" && activeReturnDays > 0
          ? `*Exchange Policy:* Store4Riders offers a ${activeReturnDays}-day size & gear exchange only. No monetary returns/refunds.\n\n`
          : typeof activeReturnDays === "number" && activeReturnDays === 0
            ? `*Exchange Policy:* All items are final sale. Size and fit exchanges are not applicable.\n\n`
            : `*Exchange Policy:* Store4Riders offers a size & gear exchange only. No monetary returns/refunds.\n\n`;
      msg += `\n📄 *Download Tax Invoice PDF:*\n${invoiceUrl}\n\n`;
      msg += policyStr;
      msg += `Need help? Contact support@store4riders.com`;
    }

    const url = `https://wa.me/${formattedPhone}?text=${encodeURIComponent(msg)}`;
    window.open(url, "_blank");
  };

  const mainContent = (
    <>
      {(order.status === "failed" || order.status === "pending_payment") && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <ExclamationTriangleIcon className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="text-xs font-bold uppercase tracking-wider text-red-900">
                {order.status === "failed" ? "Payment Failed / Transaction Uncaptured" : "Pending Payment / Checkout Drop-Off"}
              </div>
              <p className="text-xs text-red-700">
                Reason: <span className="font-semibold">{order.failureReason || "Transaction was declined or abandoned at payment gateway"}</span>
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {(order.paymentMethod !== "cod" || Boolean((order as any).gatewayOrderId)) && (
              <button
                type="button"
                onClick={handleAdminSyncPayment}
                disabled={isSyncingGateway}
                className="shrink-0 px-3.5 py-2 bg-slate-900 hover:bg-black disabled:opacity-50 text-white text-xs font-bold rounded-lg transition-colors cursor-pointer"
              >
                {isSyncingGateway ? "Checking Gateway..." : "Verify with Gateway / Bank"}
              </button>
            )}
            {canAdminIssueRefund && (
              <button
                type="button"
                onClick={openRefundModal}
                disabled={refundOrderMutation.isPending}
                className="shrink-0 px-3.5 py-2 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-bold rounded-lg transition-colors cursor-pointer"
              >
                Issue Refund ({formatPrice(paymentSummary?.refundableAmount || 0)})
              </button>
            )}
          </div>
        </div>
      )}

      {order.status === "cancelled" && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <XCircleIcon className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="text-xs font-bold uppercase tracking-wider text-neutral-900">
                Order Cancelled
                {(order as any).cancelledBy
                  ? ` (${(order as any).cancelledBy === "customer" ? "Requested by Customer" : "By Staff"})`
                  : ""}
              </div>
              {(order as any).cancelReason && (
                <p className="text-xs text-neutral-700">
                  Reason: <span className="font-semibold">{(order as any).cancelReason}</span>
                </p>
              )}
              {(paymentSummary?.refundableAmount || 0) > 0 && (
                <p className="text-xs text-amber-900 font-semibold">
                  Pending Refund Review: {formatPrice(paymentSummary?.refundableAmount || 0)} captured via {(paymentSummary?.gateway || "gateway").toUpperCase()}.
                </p>
              )}
            </div>
          </div>
          {canAdminIssueRefund && (
            <button
              type="button"
              onClick={openRefundModal}
              disabled={refundOrderMutation.isPending}
              className="shrink-0 px-3.5 py-2 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-bold rounded-lg transition-colors cursor-pointer"
            >
              Issue Refund ({formatPrice(paymentSummary?.refundableAmount || 0)})
            </button>
          )}
        </div>
      )}

      {latestShipment &&
        ["NDR", "RTO_INITIATED", "RTO_IN_TRANSIT", "RTO_DELIVERED"].includes(
          String(latestShipment.status || "").toUpperCase()
        ) && (
        <div className="bg-rose-50 border border-rose-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <ExclamationTriangleIcon className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="text-xs font-bold uppercase tracking-wider text-rose-900">
                {String(latestShipment.status || "").toUpperCase() === "NDR"
                  ? "Delivery Attempt Failed (NDR)"
                  : String(latestShipment.status || "").toUpperCase() === "RTO_DELIVERED"
                  ? "Parcel Returned to Warehouse (RTO Delivered)"
                  : `Return to Origin Active (${String(latestShipment.status || "").replace(/_/g, " ")})`}
              </div>
              <p className="text-xs text-rose-800">
                {latestShipment.provider ? `${latestShipment.provider.toUpperCase()} ` : ""}
                {latestShipment.awb ? `(AWB: ${latestShipment.awb}) • ` : ""}
                {String(latestShipment.status || "").toUpperCase() === "NDR"
                  ? "Contact customer to confirm address/availability for re-attempt."
                  : String(latestShipment.status || "").toUpperCase() === "RTO_DELIVERED"
                  ? "Inspect returned parcel before marking cancelled or issuing any partial/full refund."
                  : "Shipment is returning to origin warehouse. Verify before processing any refund."}
              </p>
            </div>
          </div>
          {canAdminIssueRefund &&
            String(latestShipment.status || "").toUpperCase() === "RTO_DELIVERED" && (
            <button
              type="button"
              onClick={openRefundModal}
              disabled={refundOrderMutation.isPending}
              className="shrink-0 px-3.5 py-2 bg-rose-700 hover:bg-rose-800 disabled:opacity-50 text-white text-xs font-bold rounded-lg transition-colors cursor-pointer"
            >
              Review / Issue Refund
            </button>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column - Details */}
        <div className="lg:col-span-2 space-y-6">
          
          {/* Order Items */}
          <div className="bg-white border border-neutral-200 rounded-lg p-6">
            {(() => {
              const totalUnits = (order.items || []).reduce((sum: number, i: any) => sum + (i.quantity || 1), 0);
              const distinctCount = order.items?.length || 0;
              return (
                <>
                  <div className="flex items-center justify-between mb-4 border-b border-neutral-100 pb-2 gap-2 flex-wrap">
                    <h2 className="text-sm font-black uppercase text-neutral-900">
                      Order Items
                    </h2>
                    <div className="flex items-center gap-2">
                      <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 font-bold text-xs font-sans tabular-nums">
                        {totalUnits} {totalUnits === 1 ? "Unit" : "Total Units"}
                      </span>
                      {distinctCount > 1 && (
                        <span className="text-xs text-neutral-500 font-medium">
                          • {distinctCount} Products
                        </span>
                      )}
                      {canEditOrderItems && (
                        <button
                          type="button"
                          onClick={() => setIsEditItemsModalOpen(true)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold uppercase tracking-wider transition-colors cursor-pointer"
                        >
                          <PencilSquareIcon className="w-3.5 h-3.5" />
                          Edit Items
                        </button>
                      )}
                      {(isAdminOrSuperAdmin || isLogistic || userRole === "order_manager") &&
                        isPackingEditableStatus &&
                        hasBlockingShipment && (
                          <span
                            title="Cancel the active shipment/AWB first to edit order items"
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-neutral-100 text-neutral-500 border border-neutral-200 text-[10px] font-bold uppercase"
                          >
                            <LockClosedIcon className="w-3 h-3" />
                            Shipment Active
                          </span>
                        )}
                    </div>
                  </div>
                  <div className="divide-y divide-neutral-100">
                    {order.items?.map((item: any, idx: number) => {
                      const itemImg = item.image || item.product?.images?.[0]?.url || item.product?.image || "/no-image.svg";
                      const itemSlug = item.slug || item.product?.slug || "";
                      const qty = item.quantity || 1;
                      return (
                        <div key={item.productId + (item.variantId || "") + idx} className="py-4 flex justify-between items-center gap-4">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-14 h-14 bg-neutral-50 border border-neutral-200 rounded-lg flex items-center justify-center p-1 shrink-0 relative overflow-hidden shadow-xs">
                              <CartItemImage
                                item={item}
                                src={itemImg}
                                alt={item.name || "Product"}
                                className="object-contain p-0.5 mix-blend-multiply"
                                sizes="56px"
                              />
                              <div className="absolute top-1 left-1 bg-slate-900/90 text-white font-mono font-bold text-[8px] px-1 rounded">
                                #{idx + 1}
                              </div>
                            </div>
                            <div className="min-w-0">
                              {itemSlug ? (
                                <Link href={`/${itemSlug}`} target="_blank" className="font-bold text-neutral-900 hover:text-brand transition-colors line-clamp-1">
                                  {item.name}
                                </Link>
                              ) : (
                                <div className="font-bold text-neutral-900 line-clamp-1">{item.name}</div>
                              )}
                              <div className="flex items-center gap-2 text-xs text-neutral-500 font-mono mt-0.5">
                                <span>SKU: {item.sku}</span>
                                {item.variantId && <span>• Variant: {item.variantId}</span>}
                              </div>
                            </div>
                          </div>
                          <div className="text-right shrink-0 flex flex-col items-end gap-1">
                            <div className="text-sm font-bold text-neutral-900 font-mono">{formatPrice(item.unitPrice * qty)}</div>
                            <div className="flex items-center gap-1.5">
                              <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 font-bold text-xs font-sans tabular-nums">
                                {qty} {qty === 1 ? "PC" : "PCS"}
                              </span>
                              {qty > 1 && (
                                <span className="text-[11px] text-neutral-400 font-mono">
                                  ({formatPrice(item.unitPrice)} each)
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              );
            })()}
          </div>

          {/* Payment & Cash Collection Card */}
          <div className={`border rounded-lg p-6 shadow-sm ${
            isPaymentFailed 
              ? "bg-red-50/50 border-red-200" 
              : isRefunded
              ? "bg-slate-50 border-slate-300"
              : isPendingPayment 
              ? "bg-amber-50/50 border-amber-200" 
              : isCod 
              ? "bg-amber-50/50 border-amber-200" 
              : "bg-emerald-50/40 border-emerald-200"
          }`}>
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-neutral-200/70 mb-4">
              <div className="flex items-center gap-2">
                {isPaymentFailed ? (
                  <ExclamationCircleIcon className="w-5 h-5 text-red-600" />
                ) : isPendingPayment ? (
                  <ClockIcon className="w-5 h-5 text-amber-600" />
                ) : isCod ? (
                  <BanknotesIcon className="w-5 h-5 text-amber-600" />
                ) : (
                  <BanknotesIcon className="w-5 h-5 text-emerald-600" />
                )}
                <h2 className="text-sm font-black uppercase tracking-tight text-neutral-900">
                  {isPaymentFailed 
                    ? "Payment Failed / Uncaptured Transaction"
                    : isRefunded
                    ? "Refunded Order & Gateway Summary"
                    : isPendingPayment
                    ? "Pending Payment / Checkout Drop-Off"
                    : isCod 
                    ? "COD Payment & Doorstep Cash Collection" 
                    : "Online Prepaid Payment Summary"}
                </h2>
              </div>
              <div className="flex items-center gap-2">
                {canAdminIssueRefund && (
                  <button
                    type="button"
                    onClick={openRefundModal}
                    disabled={refundOrderMutation.isPending}
                    className="px-3 py-1.5 rounded bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer"
                  >
                    Issue Refund
                  </button>
                )}
                <span className={`px-2.5 py-1 rounded text-xs font-black uppercase tracking-wider ${
                  isPaymentFailed
                    ? "bg-red-100 text-red-900 border border-red-300"
                    : isRefunded
                    ? "bg-slate-200 text-slate-900 border border-slate-300"
                    : isPendingPayment
                    ? "bg-amber-100 text-amber-900 border border-amber-300"
                    : isCod
                    ? "bg-amber-100 text-amber-900 border border-amber-300"
                    : "bg-emerald-100 text-emerald-900 border border-emerald-300"
                }`}>
                  {isPaymentFailed
                    ? (hasCapturedOnlineFunds ? "Captured — Action Needed" : "Payment Failed")
                    : isRefunded || paymentSummary?.status === "refunded"
                    ? "Refunded"
                    : isPendingPayment
                    ? "Awaiting Payment"
                    : paymentSummary?.status === "partially_refunded"
                    ? "Partially Refunded"
                    : isCancelled
                    ? ((paymentSummary?.refundableAmount || 0) > 0 ? "Refund Pending" : "Cancelled")
                    : isCod
                    ? (advancePaid > 0 ? "Partial COD" : "COD")
                    : "Paid Online"}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-4">
              <div className="bg-white p-4 rounded-lg border border-neutral-200 shadow-sm">
                <span className="text-[10px] uppercase font-bold text-neutral-400 block tracking-wider">Total Order Value</span>
                <span className="text-lg font-black text-neutral-900 mt-1 block">{formatPrice(order.pricing?.total || 0)}</span>
                <span className="text-[11px] text-neutral-500 mt-0.5 block">Includes Taxes & Delivery</span>
              </div>

              <div className={`p-4 rounded-lg border shadow-sm ${
                isUnsettled && !hasCapturedOnlineFunds ? "bg-red-50/40 border-red-200" : "bg-white border-neutral-200"
              }`}>
                <span className="text-[10px] uppercase font-bold text-neutral-400 block tracking-wider">
                  {isRefunded
                    ? "Original Online Capture"
                    : isUnsettled
                    ? "Online Funds Captured"
                    : isCod
                    ? "Advance Paid Online (UPI/Gateway)"
                    : "Total Paid Online"}
                </span>
                <span className={`text-lg font-black mt-1 block ${
                  isUnsettled && !hasCapturedOnlineFunds ? "text-red-700" : isRefunded ? "text-slate-800" : "text-emerald-600"
                }`}>
                  {formatPrice(advancePaid)}
                </span>
                {isUnsettled && !hasCapturedOnlineFunds ? (
                  <span className="text-[11px] text-red-700 font-bold mt-0.5 flex items-center gap-1">
                    <XCircleIcon className="w-3.5 h-3.5 inline text-red-600 shrink-0" />
                    {isPaymentFailed ? "Gateway Declined / Not Received" : "Awaiting Gateway / Abandoned"}
                  </span>
                ) : hasCapturedOnlineFunds && isPaymentFailed ? (
                  <span className="text-[11px] text-amber-800 font-bold mt-0.5 flex items-center gap-1">
                    <ExclamationTriangleIcon className="w-3.5 h-3.5 inline text-amber-600 shrink-0" />
                    Captured at Gateway — Refund Required
                  </span>
                ) : isRefunded ? (
                  <span className="text-[11px] text-slate-600 font-bold mt-0.5 block">
                    Refunded: {formatPrice(paymentSummary?.totalRefunded || advancePaid)}
                  </span>
                ) : (
                  <span className="text-[11px] text-emerald-700 font-bold mt-0.5 flex items-center gap-1">
                    <CheckCircleIcon className="w-3.5 h-3.5 inline" />
                    {paymentSummary?.totalRefunded
                      ? `Verified (Refunded ${formatPrice(paymentSummary.totalRefunded)})`
                      : "Verified Gateway Payment"}
                  </span>
                )}
              </div>

              <div className={`p-4 rounded-lg border shadow-sm ${
                isNonDispatchable
                  ? "bg-red-100/60 border-red-300"
                  : isCod
                  ? "bg-red-50 border-red-300"
                  : "bg-neutral-50 border-neutral-200"
              }`}>
                <span className="text-[10px] uppercase font-bold text-neutral-600 block tracking-wider">
                  {isNonDispatchable ? "Fulfillment Instruction" : isCod ? "Doorstep Cash to Collect (COD)" : "Balance Due"}
                </span>
                <span className={`text-xl font-black mt-1 block ${
                  isNonDispatchable ? "text-red-800" : isCod ? "text-red-700" : "text-neutral-500"
                }`}>
                  {isNonDispatchable ? "DO NOT DISPATCH" : formatPrice(isCod ? balanceCodToCollect : 0)}
                </span>
                {isNonDispatchable ? (
                  <span className="text-[10px] text-red-700 font-bold uppercase tracking-wider block mt-1">
                    {isRefunded ? "⚠️ Order Refunded — Closed" : "⚠️ Order on hold until payment clears"}
                  </span>
                ) : isCod ? (
                  <span className="text-[10px] text-red-700 font-bold uppercase tracking-wider block mt-1">
                    ⚠️ Delivery Agent must collect
                  </span>
                ) : (
                  <span className="text-[11px] text-neutral-400 font-bold block mt-0.5">Nil (Fully settled online)</span>
                )}
              </div>
            </div>

            {paymentSummary && paymentSummary.refunds.length > 0 && (
              <div className="mt-3 pt-3 border-t border-neutral-200/70 space-y-2">
                <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-neutral-600">
                  <span>Gateway Refund Ledger ({paymentSummary.gateway.toUpperCase()})</span>
                  <span>
                    Total Refunded: {formatPrice(paymentSummary.totalRefunded)}
                    {paymentSummary.refundableAmount > 0
                      ? ` • Remaining: ${formatPrice(paymentSummary.refundableAmount)}`
                      : " • Settled"}
                  </span>
                </div>
                <div className="space-y-1.5">
                  {paymentSummary.refunds.map((refItem, idx) => (
                    <div
                      key={`${refItem.refundId}_${idx}`}
                      className="flex flex-wrap items-center justify-between gap-2 bg-white border border-neutral-200 rounded px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-mono font-bold text-neutral-900">{refItem.refundId || "Refund"}</span>
                        {refItem.reason && (
                          <span className="text-neutral-500 ml-2">• {refItem.reason}</span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 font-mono font-bold text-emerald-700">
                        <span>{formatPrice(refItem.amount)}</span>
                        {refItem.createdAt && (
                          <span className="text-[10px] text-neutral-400 font-sans">
                            {formatISTShortDateTime(refItem.createdAt)}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Pricing Breakdown with Dynamic GST */}
          <div className="bg-white border border-neutral-200 rounded-lg p-6">
            <h2 className="text-sm font-black uppercase text-neutral-900 mb-4 border-b border-neutral-100 pb-2">Pricing</h2>
            <div className="space-y-2 text-sm text-neutral-600">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span className="font-bold text-neutral-900">{formatPrice(order.pricing?.subtotal || 0)}</span>
              </div>
              <div className="flex justify-between">
                <span>Shipping</span>
                <span className="font-bold text-neutral-900">{formatPrice(order.pricing?.shipping || 0)}</span>
              </div>
              {order.paymentMethod === "cod" && (order.pricing?.codHandlingFee || 0) > 0 && (
                <div className="flex justify-between text-amber-800">
                  <span>COD Handling Fee</span>
                  <span className="font-bold text-amber-900">+{formatPrice(order.pricing?.codHandlingFee || 0)}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span>Tax ({order.pricing?.taxRate || 0}%)</span>
                <span className="font-bold text-neutral-900">{formatPrice(order.pricing?.tax || 0)}</span>
              </div>
              
              {/* Dynamic GST Regime Breakdown */}
              <div className="flex justify-between items-center text-xs text-neutral-500 pt-0.5">
                <span className="flex items-center gap-1.5 font-medium">
                  {orderTaxRate === 0
                    ? "0% Tax (Exempt / Zero-Rated)"
                    : isInterState
                      ? `IGST (${igstRateLabel})`
                      : `CGST (${halfRateLabel}) + SGST (${halfRateLabel})`}
                  <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                    orderTaxRate === 0
                      ? "bg-neutral-100 text-neutral-700 border border-neutral-200"
                      : isInterState 
                        ? "bg-amber-100 text-amber-800" 
                        : "bg-emerald-100 text-emerald-800"
                  }`}>
                    {orderTaxRate === 0 ? "Exempt / 0%" : isInterState ? "Inter-State" : "Intra-State"}
                  </span>
                </span>
                <span className="font-medium text-neutral-700">Place of Supply: {customerState || "N/A"}</span>
              </div>

              {order.pricing?.discount > 0 && (
                <div className="flex justify-between text-green-600">
                  <span>Discount</span>
                  <span className="font-bold">-{formatPrice(order.pricing.discount)}</span>
                </div>
              )}
              {order.pricing?.couponDiscount > 0 && (
                <div className="flex justify-between text-green-600">
                  <span>Coupon ({order.pricing.couponCode})</span>
                  <span className="font-bold">-{formatPrice(order.pricing.couponDiscount)}</span>
                </div>
              )}
              <div className="flex justify-between pt-4 border-t border-neutral-100 mt-2 text-lg font-black text-neutral-900">
                <span>Total</span>
                <span className="text-brand">{formatPrice(order.pricing?.total || 0)}</span>
              </div>
            </div>
          </div>

          {/* WhatsApp Conversation & Verification Status */}
          <div className="bg-white border border-neutral-200 rounded-lg p-6">
            <div className="flex items-center justify-between gap-2 mb-4 border-b border-neutral-100 pb-2">
              <h2 className="text-sm font-black uppercase text-neutral-900 flex items-center gap-2">
                <ChatBubbleLeftRightIcon className="w-5 h-5 text-emerald-600" />
                WhatsApp Chat
              </h2>
              {(order as any).whatsappVerificationStatus === "confirmed" && (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase bg-emerald-100 text-emerald-800 border border-emerald-200">
                  Confirmed on WA
                </span>
              )}
              {(order as any).whatsappVerificationStatus === "cancelled" && (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase bg-red-100 text-red-800 border border-red-200">
                  Cancel Requested on WA
                </span>
              )}
              {(order as any).whatsappVerificationStatus === "replied" && (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase bg-blue-100 text-blue-800 border border-blue-200">
                  Customer Replied
                </span>
              )}
              {(order as any).whatsappVerificationStatus === "sent" && (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase bg-amber-100 text-amber-800 border border-amber-200">
                  Confirmation Sent
                </span>
              )}
            </div>

            <div className="space-y-2.5 mb-4 max-h-60 overflow-y-auto custom-scrollbar">
              {!Array.isArray((order as any).whatsappMessages) || (order as any).whatsappMessages.length === 0 ? (
                <div className="text-xs text-neutral-400 italic">
                  No WhatsApp messages yet. Customer replies from AiSensy webhook will appear here.
                </div>
              ) : (
                (order as any).whatsappMessages.map((msg: any, idx: number) => {
                  const isInbound = msg.direction === "inbound";
                  return (
                    <div
                      key={idx}
                      className={`p-3 rounded-lg text-xs max-w-[85%] ${
                        isInbound
                          ? "bg-emerald-50 border border-emerald-200 text-neutral-900 mr-auto"
                          : "bg-neutral-900 text-white ml-auto"
                      }`}
                    >
                      <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                      <div
                        className={`mt-1 text-[10px] font-semibold ${
                          isInbound ? "text-emerald-700" : "text-neutral-400"
                        }`}
                      >
                        {isInbound ? "Customer" : "Admin"} •{" "}
                        {msg.timestamp ? new Date(msg.timestamp).toLocaleString("en-IN") : ""}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!waReplyText.trim() || replyWhatsAppMutation.isPending) return;
                await replyWhatsAppMutation.mutateAsync({ orderId, text: waReplyText.trim() });
                setWaReplyText("");
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                placeholder="Type WhatsApp reply to customer (within 24h chat window)..."
                value={waReplyText}
                onChange={(e) => setWaReplyText(e.target.value)}
                className="flex-1 border border-neutral-300 rounded px-3 py-2 text-xs focus:outline-none focus:border-emerald-600"
              />
              <button
                type="submit"
                disabled={!waReplyText.trim() || replyWhatsAppMutation.isPending}
                className="px-4 py-2 bg-emerald-600 text-white font-bold text-xs uppercase rounded hover:bg-emerald-700 transition-colors disabled:opacity-50"
              >
                {replyWhatsAppMutation.isPending ? "Sending..." : "Reply"}
              </button>
            </form>
          </div>

          {/* Internal Notes */}
          <div className="bg-white border border-neutral-200 rounded-lg p-6">
            <h2 className="text-sm font-black uppercase text-neutral-900 mb-4 border-b border-neutral-100 pb-2 flex items-center gap-2">
              <ChatBubbleLeftRightIcon className="w-5 h-5 text-neutral-400" />
              Internal Notes & Audit Log
            </h2>
            
            <div className="space-y-4 mb-6 max-h-64 overflow-y-auto custom-scrollbar">
              {(order as any).notes?.length === 0 ? (
                <div className="text-sm text-neutral-400 italic">No notes added yet.</div>
              ) : (
                (order as any).notes?.map((note: any, idx: number) => (
                  <div key={idx} className="bg-neutral-50 border border-neutral-100 p-3 rounded text-sm">
                    <p className="text-neutral-800">{note.text}</p>
                    <div className="flex justify-between items-center mt-2 text-[10px] uppercase font-bold text-neutral-400">
                      <span>{note.author}</span>
                      <span>{formatISTShortDateTime(note.timestamp)}</span>
                    </div>
                  </div>
                ))
              )}
            </div>

            <form onSubmit={handleAddNote} className="flex gap-2">
              <input
                type="text"
                value={noteText}
                onChange={e => setNoteText(e.target.value)}
                placeholder="Type an internal note..."
                className="flex-1 px-3 py-2 border border-neutral-300 rounded text-sm focus:outline-none focus:border-brand"
              />
              <button 
                type="submit" 
                disabled={addNoteMutation.isPending || !noteText.trim()}
                className="px-4 py-2 bg-neutral-900 text-white font-bold text-xs uppercase rounded disabled:opacity-50"
              >
                {addNoteMutation.isPending ? "..." : "Add Note"}
              </button>
            </form>
          </div>

        </div>

        {/* Right Column - Status & Communications */}
        <div className="space-y-6">
          
          {/* Status Updater */}
          <div className="bg-white border border-neutral-200 rounded-lg p-6">
            <h2 className="text-sm font-black uppercase text-neutral-900 mb-4 border-b border-neutral-100 pb-2">Status</h2>
            
            <div className="mb-2 relative" ref={dropdownRef}>
              <label className="text-[10px] font-bold text-neutral-500 uppercase tracking-wider block mb-1">Current Status</label>
              <button
                onClick={() => !updateStatusMutation.isPending && setIsStatusDropdownOpen(!isStatusDropdownOpen)}
                disabled={updateStatusMutation.isPending || (isCustomerCare && order.status === "cancelled")}
                className="w-full px-4 py-3 border border-neutral-300 rounded text-sm focus:outline-none focus:border-brand font-bold uppercase text-neutral-800 bg-white shadow-sm flex items-center justify-between transition-all hover:border-neutral-400 disabled:opacity-50"
              >
                <span>{getStatusLabel(order.status)}</span>
                <ChevronDownIcon className={`w-4 h-4 text-neutral-500 transition-transform duration-300 ${isStatusDropdownOpen ? "rotate-180" : ""}`} />
              </button>
              
              {isStatusDropdownOpen && (
                <div className="absolute z-10 w-full mt-1 bg-white border border-neutral-200 rounded-lg shadow-xl max-h-64 overflow-y-auto custom-scrollbar animate-in fade-in slide-in-from-top-2">
                  <div className="p-1">
                    {isCustomerCare ? (
                      /* Customer Care can only cancel active orders */
                      order.status !== "cancelled" ? (
                        (() => {
                          const cancelBadge = getStatusNotificationBadge("cancelled", order);
                          return (
                            <button
                              onClick={() => handleStatusChange("cancelled")}
                              className="w-full text-left px-3 py-2 text-xs font-bold uppercase rounded text-red-600 hover:bg-red-50 transition-colors flex items-center justify-between gap-2"
                            >
                              <span>Cancel Order (Customer Request)</span>
                              {cancelBadge && (
                                <span
                                  title={cancelBadge.title}
                                  className={`shrink-0 px-1.5 py-0.5 text-[9px] font-bold tracking-wide rounded border normal-case whitespace-nowrap ${cancelBadge.className}`}
                                >
                                  {cancelBadge.label}
                                </span>
                              )}
                            </button>
                          );
                        })()
                      ) : (
                        <div className="px-3 py-2 text-xs text-neutral-400 italic">
                          Order is already cancelled
                        </div>
                      )
                    ) : (
                      /* Logistics and Admins can update through all statuses */
                      STATUS_OPTIONS.map(s => {
                        const notifyBadge = getStatusNotificationBadge(s, order);
                        return (
                          <button
                            key={s}
                            onClick={() => handleStatusChange(s)}
                            className={`w-full text-left px-3 py-2 text-xs font-bold uppercase rounded flex items-center justify-between gap-2 transition-colors ${
                              order.status === s 
                                ? "bg-brand/10 text-brand" 
                                : s === "refunded" && (paymentSummary?.refundableAmount || 0) > 0
                                ? "text-amber-800 hover:bg-amber-50"
                                : "text-neutral-700 hover:bg-neutral-50 hover:text-neutral-900"
                            }`}
                          >
                            <span className="truncate">
                              {s === "refunded" && (paymentSummary?.refundableAmount || 0) > 0
                                ? "Refunded (Status Only — No Money Sent)"
                                : getStatusLabel(s)}
                            </span>
                            <span className="flex items-center gap-1.5 shrink-0">
                              {notifyBadge && (
                                <span
                                  title={notifyBadge.title}
                                  className={`px-1.5 py-0.5 text-[9px] font-bold tracking-wide rounded border normal-case whitespace-nowrap ${notifyBadge.className}`}
                                >
                                  {notifyBadge.label}
                                </span>
                              )}
                              {order.status === s && <CheckIcon className="w-4 h-4 shrink-0" />}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>
            {canAdminIssueRefund && (
              <div className="mt-3 p-3.5 bg-rose-50/70 border border-rose-200 rounded-xl text-xs text-slate-700 space-y-2.5">
                <div>
                  <p className="font-bold text-slate-900">Refund Money to Customer</p>
                  <p className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">
                    Changing the status above only updates the label. Use the button below to actually return funds via {(paymentSummary?.gateway || "PayU").toUpperCase()}.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={openRefundModal}
                  disabled={refundOrderMutation.isPending}
                  className="w-full py-2.5 px-3 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-bold text-xs rounded-lg transition-colors cursor-pointer tabular-nums"
                >
                  Send Refund via {(paymentSummary?.gateway || "Gateway").toUpperCase()} ({formatPrice(paymentSummary?.refundableAmount || 0)})
                </button>
              </div>
            )}
            {isCustomerCare && (
              <p className="text-[11px] text-neutral-500 mt-2">
                Customer Care: Can view order details and cancel order upon rider request.
              </p>
            )}
          </div>

          {/* Customer Invoice & Communications / Payment Recovery */}
          <div className="bg-white border border-neutral-200 rounded-lg p-6 space-y-3">
            <h2 className="text-sm font-black uppercase text-neutral-900 mb-1 border-b border-neutral-100 pb-2">
              {isRefunded
                ? "Order Refunded & Closed"
                : isUnsettled
                ? "Payment Recovery & Customer Follow-Up"
                : "Customer Invoice & Dispatch"}
            </h2>
            <p className="text-xs text-neutral-500 leading-relaxed mb-3">
              {isRefunded
                ? "This order has been refunded and closed. Dispatch and new GST tax invoice actions are disabled."
                : isUnsettled
                ? "Payment was not captured for this order. Official GST tax invoices cannot be issued for unpaid or dropped transactions. Reach out to the rider to assist with payment completion."
                : "Generate official GST tax invoices and send directly to customer via Email or WhatsApp."}
            </p>

            {isNonDispatchable ? (
              <div className="space-y-2.5">
                {isUnsettled && (
                  <>
                    {/* WhatsApp Recovery Button */}
                    <button
                      onClick={handleShareWhatsApp}
                      className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-[#25D366] text-white font-bold text-xs uppercase tracking-wider rounded hover:bg-[#1ebd59] transition-colors shadow-sm"
                    >
                      <ChatBubbleLeftRightIcon className="w-4 h-4" />
                      Send Payment Recovery via WhatsApp
                    </button>

                    {/* Call Customer Button */}
                    {order.shippingAddress?.phone && (
                      <a
                        href={`tel:${order.shippingAddress.phone.replace(/[^0-9]/g, "")}`}
                        className="w-full flex items-center justify-center gap-2 px-4 py-3 border border-neutral-300 bg-white text-neutral-900 font-bold text-xs uppercase tracking-wider rounded hover:bg-neutral-50 transition-colors"
                      >
                        <PhoneIcon className="w-4 h-4 text-neutral-600" />
                        Call Customer ({order.shippingAddress.phone})
                      </a>
                    )}
                  </>
                )}

                <div className="p-3 bg-neutral-50 border border-neutral-200 rounded text-center">
                  <span className="text-[11px] font-bold text-neutral-500 flex items-center justify-center gap-1.5">
                    <LockClosedIcon className="w-3.5 h-3.5" />
                    {isRefunded
                      ? "GST Invoice & Dispatch locked (Order Refunded)"
                      : "GST Invoice locked (Requires confirmed payment)"}
                  </span>
                </div>
              </div>
            ) : (
              <>
                {/* Button 1: Download PDF */}
                <button
                  onClick={() => generateInvoiceMutation.mutate(orderId)}
                  disabled={generateInvoiceMutation.isPending}
                  className="w-full flex items-center justify-center gap-2 px-4 py-3 border border-neutral-300 bg-white text-neutral-800 font-bold text-xs uppercase tracking-wider rounded hover:bg-neutral-50 transition-colors disabled:opacity-50"
                >
                  <DocumentArrowDownIcon className="w-4 h-4 text-neutral-600" />
                  {generateInvoiceMutation.isPending ? "Generating..." : "Download Invoice PDF"}
                </button>

                {/* Button 2: Resend Email */}
                <button
                  onClick={() => resendInvoiceMutation.mutate(orderId)}
                  disabled={resendInvoiceMutation.isPending}
                  className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-neutral-900 text-white font-bold text-xs uppercase tracking-wider rounded hover:bg-neutral-800 transition-colors disabled:opacity-50"
                >
                  <EnvelopeIcon className="w-4 h-4" />
                  {resendInvoiceMutation.isPending ? "Sending Email..." : "Resend Invoice via Email"}
                </button>

                {/* Button 3: WhatsApp PDF Invoice */}
                <button
                  onClick={() => sendInvoiceWhatsAppMutation.mutate(orderId)}
                  disabled={sendInvoiceWhatsAppMutation.isPending}
                  className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-[#25D366] text-white font-bold text-xs uppercase tracking-wider rounded hover:bg-[#1ebd59] transition-colors shadow-sm disabled:opacity-50"
                >
                  <ChatBubbleLeftRightIcon className="w-4 h-4" />
                  {sendInvoiceWhatsAppMutation.isPending ? "Sending PDF..." : "Send Invoice via WhatsApp"}
                </button>

                {/* Button 4: Send Automated Order Confirmation Check */}
                <button
                  onClick={() => sendWhatsAppConfirmMutation.mutate(orderId)}
                  disabled={sendWhatsAppConfirmMutation.isPending}
                  className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-emerald-700 text-white font-bold text-xs uppercase tracking-wider rounded hover:bg-emerald-800 transition-colors shadow-sm disabled:opacity-50"
                >
                  <ChatBubbleLeftRightIcon className="w-4 h-4" />
                  {sendWhatsAppConfirmMutation.isPending ? "Sending Check..." : "Send Order Confirm (WhatsApp)"}
                </button>
              </>
            )}
          </div>

          {/* Dispatch Origin Warehouse Card */}
          <div className="bg-white border border-neutral-200 rounded-lg p-6">
            <div className="flex items-center justify-between pb-3 border-b border-neutral-100 mb-4">
              <div className="flex items-center gap-2">
                <BuildingStorefrontIcon className="w-5 h-5 text-neutral-500" />
                <h2 className="text-sm font-black uppercase text-neutral-900">Dispatch Origin & GST State</h2>
              </div>
              <span className={`px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider ${
                orderTaxRate === 0
                  ? "bg-neutral-100 text-neutral-700 border border-neutral-200"
                  : isInterState 
                    ? "bg-amber-100 text-amber-800 border border-amber-300" 
                    : "bg-emerald-100 text-emerald-800 border border-emerald-300"
              }`}>
                {orderTaxRate === 0
                  ? (isInterState ? "Inter-State (0% Exempt)" : "Intra-State (0% Exempt)")
                  : (isInterState ? `Inter-State (IGST ${igstRateLabel})` : `Intra-State (CGST+SGST ${halfRateLabel}+${halfRateLabel})`)}
              </span>
            </div>

            <div className="space-y-3">
              {latestShipment?.provider && !["CANCELLED", "FAILED"].includes(String(latestShipment.status || "").toUpperCase()) ? (
                /* Auto-synced from Courier Dashboard */
                (() => {
                  const shipSt = String(latestShipment.status || "").toUpperCase();
                  const isRtoOrNdr = shipSt.startsWith("RTO_") || shipSt === "NDR";
                  const isCancellable = ["PENDING", "SHIPMENT_CREATED", "AWB_ASSIGNED", "READY_TO_SHIP"].includes(shipSt);
                  const latestShipmentId = String((latestShipment as any)._id || (latestShipment as any).id || "");
                  return (
                    <div
                      className={`rounded-lg p-3.5 space-y-2 border ${
                        isRtoOrNdr
                          ? "bg-rose-50 border-rose-200"
                          : "bg-emerald-50 border-emerald-200"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span
                          className={`text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 ${
                            isRtoOrNdr ? "text-rose-800" : "text-emerald-800"
                          }`}
                        >
                          <span
                            className={`w-2 h-2 rounded-full ${
                              isRtoOrNdr ? "bg-rose-500" : "bg-emerald-500 animate-pulse"
                            }`}
                          />
                          {isRtoOrNdr
                            ? `${shipSt.replace(/_/g, " ")} (${latestShipment.provider.toUpperCase()})`
                            : `Synced with ${latestShipment.provider.toUpperCase()}`}
                        </span>
                        {latestShipment.awb ? (
                          <span
                            className={`font-mono text-xs font-bold text-neutral-900 bg-white px-2 py-0.5 rounded border ${
                              isRtoOrNdr ? "border-rose-300" : "border-emerald-300"
                            }`}
                          >
                            AWB: {latestShipment.awb}
                          </span>
                        ) : (
                          <span className="text-[10px] bg-amber-100 text-amber-800 font-bold px-2 py-0.5 rounded">
                            In Courier Processing
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-bold text-neutral-900">
                        {assignedWarehouse?.name || "Warehouse"} — {assignedWarehouse?.city}, {assignedWarehouse?.state} ({assignedWarehouse?.pincode})
                      </p>
                      <p className={`text-[11px] ${isRtoOrNdr ? "text-rose-800 font-semibold" : "text-emerald-700"}`}>
                        Courier: <span className="capitalize font-semibold">{latestShipment.courierName || latestShipment.provider}</span> • Status: {latestShipment.providerStatus || latestShipment.status}
                      </p>
                      {(latestShipment.labelUrl || !isCustomerCare) && (
                        <div className={`pt-2 border-t flex flex-wrap items-center justify-between gap-2 ${isRtoOrNdr ? "border-rose-200" : "border-emerald-200"}`}>
                          {latestShipment.labelUrl ? (
                            <a
                              href={latestShipment.labelUrl}
                              target="_blank"
                              rel="noreferrer"
                              className={`inline-flex items-center gap-1.5 text-xs font-bold hover:underline ${
                                isRtoOrNdr ? "text-rose-800 hover:text-rose-950" : "text-emerald-800 hover:text-emerald-950"
                              }`}
                            >
                              <PrinterIcon className="w-3.5 h-3.5" />
                              <span>Print Shipping Label (PDF)</span>
                            </a>
                          ) : <span />}
                          <div className="flex flex-wrap items-center gap-1.5">
                            {latestShipmentId && (
                              <button
                                type="button"
                                disabled={syncTrackingMutation.isPending}
                                onClick={() => {
                                  syncTrackingMutation.mutate(latestShipmentId, {
                                    onSuccess: (synced: any) => {
                                      if (String(synced?.status || "").toUpperCase() === "CANCELLED") {
                                        toast.info("Shipment was cancelled in courier dashboard. Order is ready to re-dispatch.");
                                      } else if (synced?.awb) {
                                        toast.success(`Synced tracking (AWB: ${synced.awb})`);
                                      } else {
                                        toast.info(synced?.message || "Courier status synced.");
                                      }
                                    },
                                    onError: (err: any) => {
                                      toast.error(
                                        err?.response?.data?.error ||
                                          err?.response?.data?.message ||
                                          err?.message ||
                                          "Failed to sync courier status"
                                      );
                                    },
                                  });
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white hover:bg-neutral-50 text-neutral-700 border border-neutral-300 text-xs font-bold transition-colors disabled:opacity-50"
                              >
                                <ArrowPathIcon className={`w-3.5 h-3.5 ${syncTrackingMutation.isPending ? "animate-spin" : ""}`} />
                                <span>{syncTrackingMutation.isPending ? "Syncing..." : "Sync Status"}</span>
                              </button>
                            )}
                            {isCancellable && latestShipmentId && !isCustomerCare && (
                              <button
                                type="button"
                                disabled={cancelShipmentMutation.isPending}
                                onClick={() => {
                                  askConfirm({
                                    title: `Cancel Shipment for #${order.orderNumber}?`,
                                    message: "This will cancel the shipment with the courier and mark the order ready to re-dispatch from another warehouse.",
                                    confirmLabel: "Cancel Shipment",
                                    variant: "danger",
                                    onConfirm: async () => {
                                      try {
                                        await cancelShipmentMutation.mutateAsync({
                                          shipmentId: latestShipmentId,
                                          reason: "Warehouse unavailable / re-routing",
                                        });
                                        toast.success("Shipment cancelled. You can now dispatch from another warehouse.");
                                      } catch (err: any) {
                                        toast.error(
                                          err?.response?.data?.error ||
                                            err?.response?.data?.message ||
                                            err?.message ||
                                            "Failed to cancel shipment"
                                        );
                                      }
                                    },
                                  });
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-colors disabled:opacity-50"
                              >
                                {cancelShipmentMutation.isPending ? "Cancelling..." : "Cancel Shipment"}
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()
              ) : (
                /* Pending Courier Dispatch (including after previous shipment cancellation) */
                <div className="bg-amber-50 border border-amber-200 rounded-lg p-3.5 space-y-2.5">
                  {latestShipment && ["CANCELLED", "FAILED"].includes(String(latestShipment.status || "").toUpperCase()) && (
                    <div className="rounded border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-semibold text-rose-800">
                      Previous {String(latestShipment.provider || "courier").toUpperCase()} shipment
                      {latestShipment.awb ? ` (AWB: ${latestShipment.awb})` : ""} was {String(latestShipment.status).toLowerCase()}. Ready to create a new shipment.
                    </div>
                  )}
                  <div className="flex items-center gap-1.5 text-amber-800 text-[10px] font-black uppercase tracking-wider">
                    <span className="w-2 h-2 rounded-full bg-amber-500" />
                    Pending Courier Dispatch
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] font-bold text-neutral-700">
                      Dispatch Warehouse
                    </label>
                    {!isNonDispatchable && !isCustomerCare && Array.isArray(warehouses) && warehouses.length > 0 ? (
                      <SearchableSelect
                        ariaLabel="Dispatch Warehouse"
                        value={assignedWarehouse?.id || String(assignedWarehouse?._id || "")}
                        onChange={(warehouseId) => {
                          if (!warehouseId) return;
                          assignWarehouseMutation.mutate(
                            { orderId, warehouseId },
                            {
                              onSuccess: () => toast.success("Dispatch warehouse updated"),
                              onError: (err: any) =>
                                toast.error(err?.response?.data?.error || err?.message || "Failed to update warehouse"),
                            }
                          );
                        }}
                        disabled={assignWarehouseMutation.isPending || pushToShiprocketMutation.isPending}
                        placeholder="Select dispatch warehouse..."
                        buttonClassName="!py-2 !px-2.5 !text-xs !border-amber-300"
                        options={warehouses.map((wh: any) => ({
                          value: wh.id || String(wh._id),
                          label: wh.name,
                          description: `${wh.city}, ${wh.state} (${wh.pincode})`,
                          ...(wh.isDefault ? { badge: "Default" } : {}),
                        }))}
                      />
                    ) : (
                      <p className="text-xs text-neutral-800">
                        <span className="font-bold">{assignedWarehouse?.name || "Central Warehouse"} ({originState})</span>
                      </p>
                    )}
                  </div>

                  {!isNonDispatchable && !isCustomerCare && (
                    <button
                      type="button"
                      onClick={() => pushToShiprocketMutation.mutate(
                        {
                          orderId,
                          ...(assignedWarehouse ? { warehouseId: String(assignedWarehouse.id || assignedWarehouse._id) } : {}),
                        },
                        {
                          onSuccess: (data: any) =>
                            toast.success(
                              data?.awb
                                ? `AWB ${data.awb} assigned and order dispatched via Shiprocket!`
                                : "Order pushed to Shiprocket Dashboard! Select courier inside Shiprocket."
                            ),
                          onError: (err: any) =>
                            toast.error(
                              err?.response?.data?.error ||
                                err?.response?.data?.message ||
                                err.message ||
                                "Failed to dispatch via Shiprocket"
                            )
                        }
                      )}
                      disabled={pushToShiprocketMutation.isPending}
                      className="w-full flex items-center justify-center gap-2 px-3.5 py-2.5 bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs uppercase tracking-wider rounded shadow-xs transition-colors disabled:opacity-50"
                    >
                      <TruckIcon className="w-4 h-4" />
                      {pushToShiprocketMutation.isPending ? "Pushing to Shiprocket..." : "Push Order to Shiprocket"}
                    </button>
                  )}
                </div>
              )}

              {/* Link Externally-Created Shiprocket Shipment + Multi-Shipment History */}
              {!isNonDispatchable && !isCustomerCare && (
                <div className="border border-neutral-200 rounded-lg p-3 bg-neutral-50/70 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setShowLinkShiprocket((v) => !v)}
                      className="inline-flex items-center gap-1.5 text-[11px] font-bold text-orange-700 hover:text-orange-900"
                    >
                      <LinkIcon className="w-3.5 h-3.5" />
                      <span>
                        {showLinkShiprocket
                          ? "Hide Shiprocket Linker"
                          : "Created New Shipment in Shiprocket Dashboard? Link to Order"}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={linkShiprocketMutation.isPending}
                      onClick={() => {
                        linkShiprocketMutation.mutate(
                          { orderId },
                          {
                            onSuccess: (linked: any) => {
                              toast.success(
                                linked?.awb
                                  ? `Linked Shiprocket shipment (AWB: ${linked.awb})`
                                  : "Linked active Shiprocket shipment to this order!"
                              );
                              setShowLinkShiprocket(false);
                            },
                            onError: (err: any) => {
                              toast.error(
                                err?.response?.data?.error ||
                                  err?.response?.data?.message ||
                                  err?.message ||
                                  "Could not auto-detect Shiprocket shipment. Try entering the AWB or Shiprocket Order ID."
                              );
                              setShowLinkShiprocket(true);
                            },
                          }
                        );
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white border border-orange-300 hover:bg-orange-50 text-orange-800 text-[11px] font-bold transition-colors disabled:opacity-50 shrink-0"
                    >
                      <ArrowPathIcon className={`w-3 h-3 ${linkShiprocketMutation.isPending ? "animate-spin" : ""}`} />
                      <span>{linkShiprocketMutation.isPending ? "Searching..." : "Auto-Detect"}</span>
                    </button>
                  </div>

                  <p className="text-[11px] text-neutral-600 leading-relaxed">
                    Use this if you created a replacement shipment directly in the Shiprocket dashboard (for example, after a warehouse stockout). Click <span className="font-semibold text-neutral-800">Auto-Detect</span> to fetch the new AWB and warehouse, or click the title above to enter the Shiprocket AWB / Order ID manually.
                  </p>

                  {showLinkShiprocket && (
                    <div className="pt-2 border-t border-neutral-200 space-y-2">
                      <p className="text-[11px] text-neutral-600">
                        Enter the Shiprocket AWB or Shiprocket Order ID (or leave blank to auto-search by #{order.orderNumber}).
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={linkSrAwb}
                          onChange={(e) => setLinkSrAwb(e.target.value)}
                          placeholder="Shiprocket AWB (optional)"
                          className="px-2.5 py-1.5 text-xs bg-white border border-neutral-300 rounded font-mono text-neutral-900 focus:outline-none focus:border-brand"
                        />
                        <input
                          type="text"
                          value={linkSrOrderId}
                          onChange={(e) => setLinkSrOrderId(e.target.value)}
                          placeholder="Shiprocket Order ID (optional)"
                          className="px-2.5 py-1.5 text-xs bg-white border border-neutral-300 rounded font-mono text-neutral-900 focus:outline-none focus:border-brand"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={linkShiprocketMutation.isPending}
                        onClick={() => {
                          linkShiprocketMutation.mutate(
                            {
                              orderId,
                              ...(linkSrAwb.trim() ? { awb: linkSrAwb.trim() } : {}),
                              ...(linkSrOrderId.trim() ? { shiprocketOrderId: linkSrOrderId.trim() } : {}),
                            },
                            {
                              onSuccess: (linked: any) => {
                                toast.success(
                                  linked?.awb
                                    ? `Linked Shiprocket shipment (AWB: ${linked.awb})`
                                    : "Linked Shiprocket shipment to this order!"
                                );
                                setLinkSrAwb("");
                                setLinkSrOrderId("");
                                setShowLinkShiprocket(false);
                              },
                              onError: (err: any) => {
                                toast.error(
                                  err?.response?.data?.error ||
                                    err?.response?.data?.message ||
                                    err?.message ||
                                    "Failed to link Shiprocket shipment"
                                );
                              },
                            }
                          );
                        }}
                        className="w-full py-1.5 px-3 rounded bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold transition-colors disabled:opacity-50"
                      >
                        {linkShiprocketMutation.isPending ? "Linking..." : "Link Shiprocket Shipment to Order"}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {forwardShipments.length > 1 && (
                <div className="border border-neutral-200 rounded-lg p-3 bg-white space-y-2">
                  <span className="text-[10px] font-black uppercase tracking-wider text-neutral-500 block">
                    All Order Shipments ({forwardShipments.length})
                  </span>
                  <div className="space-y-1.5">
                    {forwardShipments.map((sh: any, idx: number) => {
                      const shId = String(sh._id || sh.id || idx);
                      const shSt = String(sh.status || "").toUpperCase();
                      const isShCancelled = ["CANCELLED", "FAILED"].includes(shSt);
                      const canCancelSh = !isCustomerCare && ["PENDING", "SHIPMENT_CREATED", "AWB_ASSIGNED", "READY_TO_SHIP"].includes(shSt);
                      const shWh = warehouses?.find((w: any) => String(w.id || w._id) === String(sh.warehouseId));
                      return (
                        <div
                          key={shId}
                          className={`flex flex-wrap items-center justify-between gap-2 p-2 rounded border text-[11px] ${
                            isShCancelled ? "bg-neutral-50 border-neutral-200 text-neutral-500" : "bg-emerald-50/50 border-emerald-200 text-neutral-800"
                          }`}
                        >
                          <div className="min-w-0">
                            <span className="font-bold uppercase">{sh.provider || "courier"}</span>
                            {sh.awb ? <span className="font-mono ml-1.5">• {sh.awb}</span> : null}
                            {shWh ? <span className="ml-1.5 text-neutral-500">({shWh.name})</span> : null}
                            <span className={`ml-1.5 px-1.5 py-0.5 rounded text-[9px] font-black uppercase ${isShCancelled ? "bg-rose-100 text-rose-700" : "bg-emerald-100 text-emerald-800"}`}>
                              {shSt.replace(/_/g, " ")}
                            </span>
                          </div>
                          {!isShCancelled && (sh._id || sh.id) && (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={syncTrackingMutation.isPending}
                                onClick={() => syncTrackingMutation.mutate(String(sh._id || sh.id))}
                                className="px-2 py-0.5 rounded bg-white border border-neutral-300 hover:bg-neutral-100 text-[10px] font-bold"
                              >
                                Sync
                              </button>
                              {canCancelSh && (
                                <button
                                  type="button"
                                  disabled={cancelShipmentMutation.isPending}
                                  onClick={() =>
                                    askConfirm({
                                      title: `Cancel ${String(sh.provider || "").toUpperCase()} Shipment?`,
                                      message: `Cancel shipment${sh.awb ? ` (AWB: ${sh.awb})` : ""} with the courier?`,
                                      confirmLabel: "Cancel Shipment",
                                      variant: "danger",
                                      onConfirm: async () => {
                                        await cancelShipmentMutation.mutateAsync({
                                          shipmentId: String(sh._id || sh.id),
                                          reason: "Superseded / Warehouse out of stock",
                                        });
                                        toast.success("Shipment cancelled.");
                                      },
                                    })
                                  }
                                  className="px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-bold"
                                >
                                  Cancel
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* State Comparison & Place of Supply */}
              <div className="bg-neutral-50 border border-neutral-200 rounded p-3 text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-neutral-500">Origin State (Dispatch):</span>
                  <span className="font-bold text-neutral-900">{originState}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-neutral-500">Destination State (Customer):</span>
                  <span className="font-bold text-neutral-900">{customerState || "Not Specified"}</span>
                </div>
                <div className="flex justify-between pt-1 border-t border-neutral-200 text-neutral-800">
                  <span>Place of Supply:</span>
                  <span className="font-black text-brand">{customerState || originState}</span>
                </div>
              </div>

              {/* Collapsible Manual Override (For Offline / Emergency) */}
              {!isCustomerCare && (
              <details className="text-xs text-neutral-500 pt-1 group">
                <summary className="cursor-pointer font-bold text-[11px] text-neutral-600 hover:text-neutral-900 select-none flex items-center justify-between">
                  <span>Manual Warehouse Override (Offline Orders)</span>
                  <span className="text-[10px] text-neutral-400 group-open:rotate-180 transition-transform">▼</span>
                </summary>
                <div className="mt-2 pt-2 border-t border-neutral-100">
                  <SearchableSelect
                    ariaLabel="Manual Warehouse Override"
                    value={assignedWarehouse?.id || String(assignedWarehouse?._id || "")}
                    onChange={(warehouseId) => assignWarehouseMutation.mutate({ orderId, warehouseId })}
                    disabled={assignWarehouseMutation.isPending}
                    placeholder="Select warehouse..."
                    buttonClassName="!py-2 !px-3 !text-xs !border-neutral-300"
                    options={(warehouses || []).map((wh: any) => ({
                      value: wh.id || String(wh._id),
                      label: wh.name,
                      description: `${wh.city}, ${wh.state} (${wh.pincode})`,
                      ...(wh.isDefault ? { badge: "Default Hub" } : {}),
                    }))}
                  />
                  <p className="text-[10px] text-neutral-400 mt-1">
                    Only use manual override if shipping outside Shiprocket/courier dashboards.
                  </p>
                </div>
              </details>
              )}
            </div>
          </div>

          {/* Exchange Management (Visible for any active or audited exchange — supports multiple item-level exchanges) */}
          {(["return_requested", "return_approved", "return_picked", "returned"].includes(order.status) ||
            Boolean((order as any).exchangeDetails?.stage) ||
            getOrderExchangesList(order).length > 0) && (() => {
            const defaultExFee = typeof publicSettings?.exchangeShippingFee === "number" ? publicSettings.exchangeShippingFee : 299;
            const exchangesList = getOrderExchangesList(order);
            const entriesToRender = exchangesList.length > 0 ? exchangesList : [undefined];

            return (
              <div className="space-y-4">
                {entriesToRender.map((exEntry: any, exIdx: number) => {
                  const currentExchangeId = exEntry?.exchangeId;
                  const exState = resolveOrderExchangeState(order, defaultExFee, currentExchangeId);
                  const isPendingAction = exState.stage === "requested";
                  const isFeeSettled =
                    exState.feeAmount <= 0 ||
                    ["paid_online", "paid_manual", "cod_on_replacement", "waived"].includes(exState.feeStatus);
                  const itemsLabel = exState.items?.length > 0
                    ? exState.items.map((i: any) => `${i.name}${i.variantId ? ` [${i.variantId}]` : ""} x${i.quantity || 1}`).join(", ")
                    : exState.requestedItemNames;

                  return (
                    <div key={currentExchangeId || `adm_ex_${exIdx}`} className="bg-orange-50/90 border border-orange-200 rounded-lg p-5 space-y-3 animate-in fade-in">
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <h2 className="text-sm font-black uppercase text-orange-950 flex items-center gap-1.5">
                          <span>🔄</span>
                          <span>
                            {entriesToRender.length > 1
                              ? `Customer Exchange #${exIdx + 1}`
                              : "Customer Exchange Lifecycle"}
                          </span>
                        </h2>
                        <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full uppercase border ${
                          exState.stage === "rejected" || exState.stage === "qc_failed"
                            ? "bg-red-100 text-red-800 border-red-300"
                            : exState.stage === "completed" || exState.stage === "replacement_dispatched"
                            ? "bg-emerald-100 text-emerald-800 border-emerald-300"
                            : exState.stage === "qc_passed" || exState.stage === "requested"
                            ? "bg-amber-100 text-amber-800 border-amber-300"
                            : "bg-purple-100 text-purple-800 border-purple-300"
                        }`}>
                          {exState.stage.replace(/_/g, " ")}
                        </span>
                      </div>

                      {/* Parsed Reason & Replacement Box */}
                      <div className="bg-white rounded-lg p-3 border border-orange-200/80 space-y-2 text-xs">
                        {itemsLabel && (
                          <div className="bg-neutral-50 p-2 rounded border border-neutral-200">
                            <span className="text-[10px] uppercase font-bold text-neutral-500 block mb-0.5">Exchanged Item(s):</span>
                            <span className="font-bold text-neutral-900 text-xs">{itemsLabel}</span>
                          </div>
                        )}

                        <div>
                          <span className="text-[10px] uppercase font-bold text-neutral-400 block mb-0.5">Reason Category:</span>
                          <span className="font-bold text-neutral-900 bg-neutral-100 px-2 py-0.5 rounded text-xs">
                            {exState.reasonType}
                          </span>
                        </div>

                        {exState.desiredReplacement && (
                          <div className="bg-amber-50/80 p-2 rounded border border-amber-200">
                            <span className="text-[10px] uppercase font-bold text-amber-900 block mb-0.5">Desired Replacement:</span>
                            <span className="font-bold text-neutral-900 break-all text-xs">{exState.desiredReplacement}</span>
                          </div>
                        )}

                        {exState.customerNote && (
                          <div>
                            <span className="text-[10px] uppercase font-bold text-neutral-400 block mb-0.5">Customer Note:</span>
                            <p className="text-neutral-800 break-all bg-neutral-50 p-2 rounded border border-neutral-100 text-xs">
                              &ldquo;{exState.customerNote}&rdquo;
                            </p>
                          </div>
                        )}

                        {/* Logistics / QC / Fee Telemetry */}
                        <div className="pt-2 border-t border-neutral-100 space-y-1.5 text-[11px]">
                          <div className="flex justify-between">
                            <span className="text-neutral-500">Reverse Pickup AWB:</span>
                            <span className="font-mono font-bold text-neutral-900">
                              {exState.reverseAwb ? `${exState.reverseCourier} • ${exState.reverseAwb}` : "Not assigned"}
                            </span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-neutral-500">Warehouse QC:</span>
                            <span className={`font-bold uppercase ${
                              exState.qcStatus === "passed" ? "text-emerald-700" : exState.qcStatus === "failed" ? "text-red-700" : "text-neutral-600"
                            }`}>
                              {exState.qcStatus}
                            </span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-neutral-500">2-Way Shipping Fee (₹{exState.feeAmount}):</span>
                            <span className={`font-bold uppercase ${
                              exState.feeStatus === "paid_online" || exState.feeStatus === "paid_manual"
                                ? "text-emerald-700"
                                : exState.feeStatus === "cod_on_replacement"
                                ? "text-blue-700"
                                : "text-amber-800"
                            }`}>
                              {exState.feeStatus === "paid_online"
                                ? `PAID ONLINE (${(exState.feePaymentMethod || "GATEWAY").toUpperCase()})`
                                : exState.feeStatus === "pending"
                                ? "AWAITING ONLINE PAY"
                                : exState.feeStatus.replace(/_/g, " ")}
                            </span>
                          </div>
                          {exState.feePaymentRef && (
                            <div className="flex justify-between">
                              <span className="text-neutral-500">Fee Payment Ref:</span>
                              <span className="font-mono font-bold text-neutral-900">{exState.feePaymentRef}</span>
                            </div>
                          )}
                          {exState.replacementAwb && (
                            <div className="flex justify-between">
                              <span className="text-emerald-700 font-semibold">Replacement Forward AWB:</span>
                              <span className="font-mono font-bold text-emerald-900">
                                {exState.replacementCourier} • {exState.replacementAwb}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Admin Stage Actions */}
                      {!isCustomerCare && (
                        <div className="space-y-2 pt-2 border-t border-orange-200">
                          {isPendingAction && (
                            <>
                              <input 
                                type="text" 
                                value={returnNote}
                                onChange={e => setReturnNote(e.target.value)}
                                placeholder="Rejection reason or internal note..."
                                className="w-full px-3 py-2 border border-orange-200 rounded text-xs focus:outline-none focus:border-orange-400 bg-white"
                              />
                              <div className="flex gap-2">
                                <button 
                                  type="button"
                                  onClick={() => setActiveExchangeModal({ type: "approve", order, exchangeId: currentExchangeId })}
                                  className="flex-1 py-2 bg-emerald-600 text-white font-bold text-xs uppercase rounded hover:bg-emerald-700 transition-colors shadow-2xs cursor-pointer"
                                >
                                  Approve &amp; Pickup
                                </button>
                                <button 
                                  type="button"
                                  onClick={() => handleReturnAction("reject", currentExchangeId)}
                                  disabled={handleReturnMutation.isPending}
                                  className="flex-1 py-2 bg-red-600 text-white font-bold text-xs uppercase rounded hover:bg-red-700 transition-colors disabled:opacity-50 shadow-2xs cursor-pointer"
                                >
                                  Reject Exchange
                                </button>
                              </div>
                            </>
                          )}

                          {(exState.stage === "approved" || exState.stage === "picked_up") && exState.qcStatus !== "passed" && (
                            <div className="flex gap-2 flex-wrap">
                              {exState.stage === "approved" && (
                                <button
                                  type="button"
                                  onClick={() => setActiveExchangeModal({ type: "pickup", order, exchangeId: currentExchangeId })}
                                  className="flex-1 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs uppercase rounded shadow-2xs cursor-pointer"
                                >
                                  Pickup / Reverse AWB
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setActiveExchangeModal({ type: "qc", order, exchangeId: currentExchangeId })}
                                className="flex-1 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs uppercase rounded shadow-2xs cursor-pointer"
                              >
                                Perform Warehouse QC
                              </button>
                            </div>
                          )}

                          {exState.qcStatus === "passed" && exState.stage !== "replacement_dispatched" && exState.stage !== "completed" && (
                            <div className="flex gap-2 flex-wrap">
                              <button
                                type="button"
                                onClick={() => setActiveExchangeModal({ type: "fee", order, exchangeId: currentExchangeId })}
                                className="flex-1 py-2 bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs uppercase rounded shadow-2xs cursor-pointer"
                              >
                                {isFeeSettled ? "Fee / COD Options" : `Collect Fee (₹${exState.feeAmount})`}
                              </button>
                              {isFeeSettled && (
                                <button
                                  type="button"
                                  onClick={() => setActiveExchangeModal({ type: "dispatch", order, exchangeId: currentExchangeId })}
                                  className="flex-1 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs uppercase rounded shadow-2xs cursor-pointer"
                                >
                                  Dispatch Replacement
                                </button>
                              )}
                            </div>
                          )}

                          {exState.stage === "replacement_dispatched" && (
                            <button
                              type="button"
                              disabled={completeExchangeMutation.isPending}
                              onClick={() => {
                                askConfirm({
                                  title: "Complete Exchange",
                                  message: `Mark replacement delivered and complete exchange for Order #${order.orderNumber}?`,
                                  confirmLabel: "Mark Delivered",
                                  variant: "primary",
                                  onConfirm: () => {
                                    completeExchangeMutation.mutate(
                                      currentExchangeId ? { orderId, exchangeId: currentExchangeId } : orderId
                                    );
                                  },
                                });
                              }}
                              className="w-full py-2 bg-neutral-900 hover:bg-black text-white font-bold text-xs uppercase rounded shadow-2xs disabled:opacity-50 cursor-pointer"
                            >
                              Mark Replacement Delivered (Complete)
                            </button>
                          )}
                        </div>
                      )}

                      {isCustomerCare && (
                        <div className="text-xs font-semibold text-orange-800 bg-orange-100/60 p-2.5 rounded border border-orange-200">
                          ⓘ Logistics team handles pickup, QC inspection, and replacement dispatch.
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })()}

          {/* Customer Info */}
          <div className="bg-white border border-neutral-200 rounded-lg p-6">
            <h2 className="text-sm font-black uppercase text-neutral-900 mb-4 border-b border-neutral-100 pb-2">Customer & Shipping</h2>
            
            <div className="space-y-4 text-sm">
              <div>
                <span className="text-[10px] font-bold text-neutral-500 uppercase tracking-wider block">Name</span>
                <span className="font-bold text-neutral-900">{order.shippingAddress?.fullName}</span>
              </div>
              {(order as any).businessName && (
                <div>
                  <span className="text-[10px] font-bold text-neutral-500 uppercase tracking-wider block">Company (B2B)</span>
                  <span className="font-bold text-neutral-900">{(order as any).businessName}</span>
                </div>
              )}
              {(order as any).customerGstin && (
                <div>
                  <span className="text-[10px] font-bold text-neutral-500 uppercase tracking-wider block">Buyer GSTIN</span>
                  <span className="font-mono text-xs font-bold text-brand bg-brand/5 px-2 py-0.5 rounded border border-brand/20 inline-block">{(order as any).customerGstin}</span>
                </div>
              )}
              <div>
                <span className="text-[10px] font-bold text-neutral-500 uppercase tracking-wider block">Phone</span>
                <span className="text-neutral-800">{order.shippingAddress?.phone}</span>
              </div>
              {((order as any).customerEmail || (order as any).guestEmail || (order as any).userId?.email || (order as any).customer?.email || (order as any).shippingAddress?.email) && (
                <div>
                  <span className="text-[10px] font-bold text-neutral-500 uppercase tracking-wider block">Email</span>
                  <span className="text-neutral-800">
                    {(order as any).customerEmail || (order as any).guestEmail || (order as any).userId?.email || (order as any).customer?.email || (order as any).shippingAddress?.email}
                  </span>
                </div>
              )}
              <div>
                <span className="text-[10px] font-bold text-neutral-500 uppercase tracking-wider block">Address</span>
                <span className="text-neutral-800 block">{order.shippingAddress?.addressLine1}</span>
                {order.shippingAddress?.addressLine2 && <span className="text-neutral-800 block">{order.shippingAddress?.addressLine2}</span>}
                <span className="text-neutral-800 block">{order.shippingAddress?.city}, {order.shippingAddress?.state} - {order.shippingAddress?.pincode}</span>
              </div>
              <div>
                <span className="text-[10px] font-bold text-neutral-500 uppercase tracking-wider block">Payment Method</span>
                <span className="text-neutral-800 uppercase font-bold">
                  {order.paymentMethod === 'cod'
                    ? ((order.pricing?.codPartialPaymentAmount || 0) > 0 ? 'PARTIAL COD' : 'COD')
                    : 'PREPAID'}
                </span>
                <span className={`text-[10px] font-bold block mt-1 ${
                  isPaymentFailed
                    ? 'text-red-600 font-black'
                    : isRefunded
                    ? 'text-slate-700 font-black'
                    : isPendingPayment
                    ? 'text-amber-700 font-bold'
                    : isCancelled
                    ? 'text-neutral-500 font-bold'
                    : isCod
                    ? 'text-neutral-600 font-bold'
                    : 'text-emerald-600 font-bold'
                }`}>
                  STATUS: {
                    isPaymentFailed
                      ? (hasCapturedOnlineFunds ? 'FAILED ORDER (CAPTURED — REFUND NEEDED)' : 'PAYMENT FAILED / UNCAPTURED')
                      : isRefunded
                      ? 'REFUNDED'
                      : isPendingPayment
                      ? 'PENDING PAYMENT / CHECKOUT DROPPED'
                      : isCancelled
                      ? 'CANCELLED'
                      : isCod
                      ? (order.status === 'delivered' ? 'COLLECTED AT DOORSTEP' : 'DUE ON DELIVERY')
                      : 'PAID (VERIFIED GATEWAY)'
                  }
                </span>
                {(paymentSummary?.gateway || (order.paymentMethod && order.paymentMethod !== 'cod')) && (
                  <span className="text-[10px] font-bold block mt-1 text-neutral-400">
                    GATEWAY: {(paymentSummary?.gateway || order.paymentMethod).toUpperCase()}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Danger Zone (Admin & Super Admin ONLY) */}
          {isAdminOrSuperAdmin && (
            <div className="bg-red-50 border border-red-200 rounded-lg p-6 mt-6">
              <h2 className="text-sm font-black uppercase text-red-900 mb-2">Danger Zone</h2>
              <p className="text-xs text-red-700 mb-4">Deleting this order will permanently remove it from the system.</p>
              <button
                onClick={handleDeleteOrder}
                disabled={deleteOrderMutation.isPending}
                className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-red-600 text-white font-bold text-xs uppercase tracking-wider rounded hover:bg-red-700 transition-colors disabled:opacity-50"
              >
                <TrashIcon className="w-4 h-4" />
                {deleteOrderMutation.isPending ? "Deleting..." : "Delete Order"}
              </button>
            </div>
          )}

        </div>
      </div>

      <ExchangeWorkflowModals
        activeModal={activeExchangeModal}
        onClose={() => setActiveExchangeModal(null)}
      />

      {mounted && isRefundModalOpen && paymentSummary && typeof document !== "undefined" && createPortal(
        <div
          className="fixed inset-0 z-[120] bg-slate-900/75 flex items-center justify-center p-4"
          onClick={() => !refundOrderMutation.isPending && setIsRefundModalOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="issue-refund-modal-title"
            className="w-full max-w-md bg-white rounded-xl shadow-2xl border border-neutral-200 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-neutral-200 flex items-center justify-between bg-neutral-50">
              <div>
                <h3 id="issue-refund-modal-title" className="text-sm font-black uppercase text-neutral-900">
                  Issue Gateway Refund
                </h3>
                <p className="text-[11px] text-neutral-500 mt-0.5">
                  Order #{order.orderNumber} • Gateway: {(paymentSummary.gateway || "online").toUpperCase()}
                </p>
              </div>
              <button
                type="button"
                disabled={refundOrderMutation.isPending}
                onClick={() => setIsRefundModalOpen(false)}
                className="p-1.5 rounded-lg text-neutral-400 hover:text-neutral-700 hover:bg-neutral-200/70 transition-colors"
                aria-label="Close refund dialog"
              >
                <XMarkIcon className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitRefund} className="p-5 space-y-4">
              <div className="grid grid-cols-3 gap-2 bg-neutral-50 border border-neutral-200 rounded-lg p-3 text-center">
                <div>
                  <span className="text-[10px] uppercase font-bold text-neutral-400 block">Captured</span>
                  <span className="text-xs font-black text-neutral-900">{formatPrice(paymentSummary.amount)}</span>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-neutral-400 block">Refunded</span>
                  <span className="text-xs font-black text-emerald-700">{formatPrice(paymentSummary.totalRefunded)}</span>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-neutral-400 block">Refundable</span>
                  <span className="text-xs font-black text-brand">{formatPrice(paymentSummary.refundableAmount)}</span>
                </div>
              </div>

              {String(paymentSummary.gateway || "").toLowerCase() === "upi" && (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 font-medium">
                  Direct UPI orders do not execute bank transfers automatically — recording this logs an internal UPI refund reference (`UPI-REF-*`); ensure manual bank/UPI transfer is sent to the customer.
                </div>
              )}

              {isCod && paymentSummary.amount > 0 && (
                <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-900 font-medium">
                  <strong>Partial COD Order:</strong> Only the online advance ({formatPrice(paymentSummary.amount)} paid via {(paymentSummary.gateway || "PayU").toUpperCase()}) can be refunded here. You can enter a partial amount below (for example, deducting 2-way RTO shipping charges). Any cash collected at doorstep cannot be refunded via gateway.
                </div>
              )}

              {((latestShipment &&
                ["READY_TO_SHIP", "AWB_ASSIGNED", "PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY"].includes(
                  String(latestShipment.status || "").toUpperCase()
                )) ||
                order.status === "shipped") && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-900 font-medium">
                  <strong>Parcel Already Shipped / In Transit:</strong>{" "}
                  {latestShipment?.provider ? `${latestShipment.provider.toUpperCase()} ` : ""}
                  {latestShipment?.awb ? `(AWB: ${latestShipment.awb}) ` : ""}
                  Refunding here sends money back via {(paymentSummary.gateway || "gateway").toUpperCase()}, but does <strong>not</strong> auto-cancel the courier shipment. Recall / RTO the parcel inside your courier dashboard so it is not delivered.
                </div>
              )}

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="refund-amount-input" className="text-xs font-bold uppercase text-neutral-700">
                    Refund Amount (INR)
                  </label>
                  <button
                    type="button"
                    onClick={() => setRefundAmountInput(String(paymentSummary.refundableAmount))}
                    className="text-[11px] font-bold text-brand hover:underline cursor-pointer"
                  >
                    Max ({formatPrice(paymentSummary.refundableAmount)})
                  </button>
                </div>
                <input
                  id="refund-amount-input"
                  type="number"
                  step="0.01"
                  min="1"
                  max={paymentSummary.refundableAmount}
                  value={refundAmountInput}
                  onChange={(e) => setRefundAmountInput(e.target.value)}
                  required
                  className="w-full px-3 py-2 border border-neutral-300 rounded-lg text-sm font-mono font-bold focus:outline-none focus:border-brand"
                />
              </div>

              <div>
                <label htmlFor="refund-reason-input" className="text-xs font-bold uppercase text-neutral-700 block mb-1">
                  Reason (Shown in Audit Log & Customer Record)
                </label>
                <textarea
                  id="refund-reason-input"
                  rows={2}
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                  placeholder="e.g., Customer cancelled before dispatch / Stock unavailable"
                  required
                  className="w-full px-3 py-2 border border-neutral-300 rounded-lg text-sm focus:outline-none focus:border-brand"
                />
              </div>

              {order.status !== "failed" && order.status !== "cancelled" && (
                <label className="flex items-center gap-2 text-xs font-semibold text-neutral-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={refundRestoreStock}
                    onChange={(e) => setRefundRestoreStock(e.target.checked)}
                    className="rounded border-neutral-300 text-brand focus:ring-brand"
                  />
                  <span>Restore product stock on full refund</span>
                </label>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-neutral-100">
                <button
                  type="button"
                  disabled={refundOrderMutation.isPending}
                  onClick={() => setIsRefundModalOpen(false)}
                  className="px-4 py-2 text-xs font-bold uppercase text-neutral-600 hover:bg-neutral-100 rounded-lg transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={refundOrderMutation.isPending}
                  className="px-4 py-2 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-bold uppercase tracking-wider rounded-lg transition-colors cursor-pointer"
                >
                  {refundOrderMutation.isPending ? "Processing..." : "Process Refund"}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}
    </>
  );

  if (isModal) {
    if (!mounted || typeof document === "undefined") return null;
    return createPortal(
      <div className="fixed inset-0 z-[100] bg-slate-900/80 flex items-center justify-center p-3 sm:p-6 animate-in fade-in duration-150">
        <div 
          className="w-full max-w-6xl bg-slate-50 rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Modal Header */}
          <div className="px-6 py-4 border-b border-slate-200 bg-white flex items-center justify-between shrink-0">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-xl bg-slate-900 text-white">
                <ClipboardDocumentIcon className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2.5">
                  <h2 className="text-base sm:text-lg font-black text-slate-900 uppercase">
                    Full Order File #{order.orderNumber || order.id || (order as any)._id}
                  </h2>
                  <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${
                    order.status === "delivered" ? "bg-emerald-100 text-emerald-800 border border-emerald-200" :
                    order.status === "cancelled" ? "bg-slate-100 text-slate-700 border border-slate-200" :
                    order.status === "failed" ? "bg-rose-100 text-rose-800 border border-rose-200" :
                    "bg-amber-100 text-amber-800 border border-amber-200"
                  }`}>
                    {getStatusLabel(order.status)}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Placed on {formatISTDateTime(order.createdAt)} • Full Administrative Dossier &amp; Operations
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleShareWhatsApp}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors"
                title="Share on WhatsApp"
              >
                <ChatBubbleLeftRightIcon className="w-4 h-4" />
                <span className="hidden sm:inline">WhatsApp</span>
              </button>
              {onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
                  title="Close Full Order File"
                >
                  <XMarkIcon className="w-6 h-6" />
                </button>
              )}
            </div>
          </div>

          {/* Modal Scrollable Body */}
          <div className="p-5 sm:p-6 flex-1 overflow-y-auto overscroll-contain space-y-6 [will-change:scroll-position]">
            {mainContent}
          </div>
          <ConfirmModal
            state={confirmState}
            isLoading={isConfirmLoading}
            onClose={closeConfirm}
            onConfirm={handleConfirm}
          />
          <EditOrderItemsModal
            order={order}
            isOpen={isEditItemsModalOpen}
            onClose={() => setIsEditItemsModalOpen(false)}
          />
        </div>
      </div>,
      document.body
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <button
          type="button"
          onClick={() => {
            if (typeof window !== "undefined" && window.history.length > 1) {
              router.back();
            } else {
              router.push("/admin/orders");
            }
          }}
          className="p-2 border border-neutral-200 rounded hover:bg-neutral-50 cursor-pointer"
          title="Go back"
        >
          <ArrowLeftIcon className="w-5 h-5 text-neutral-600" />
        </button>
        <div>
          <h1 className="text-2xl font-black text-neutral-900 uppercase tabular-nums slashed-zero tracking-tight">Order #{order.orderNumber || order.id || (order as any)._id}</h1>
          <p className="text-sm text-neutral-500 mt-1">Placed on {formatISTDateTime(order.createdAt)}</p>
        </div>
      </div>

      {mainContent}

      <ConfirmModal
        state={confirmState}
        isLoading={isConfirmLoading}
        onClose={closeConfirm}
        onConfirm={handleConfirm}
      />
      <EditOrderItemsModal
        order={order}
        isOpen={isEditItemsModalOpen}
        onClose={() => setIsEditItemsModalOpen(false)}
      />
    </div>
  );
};
