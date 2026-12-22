"use client";

import React, { Suspense, useState, useMemo, useEffect } from "react";
import { useSearchParams, useRouter, usePathname } from "next/navigation";
import { formatPrice, inferExchangeProgressFromNotes, getExchangeWindowStatus, getOrderExchangesList } from "@store4riders/shared-utils";
import Link from "next/link";
import CdnImage from "@/components/ui/CdnImage";
import { 
  Package, 
  Truck, 
  ChevronRight, 
  Clock, 
  CheckCircle2, 
  XCircle, 
  AlertCircle,
  RefreshCw,
  ShoppingBag,
  ExternalLink
} from "lucide-react";
import { ExchangeOrderModal } from "./ExchangeOrderModal";
import { usePublicSettings } from "@/core/hooks/usePaymentSettings";
import { useMyOrders } from "@/core/hooks/useAccount";

type FilterTab = "all" | "processing" | "in_transit" | "delivered" | "exchanges" | "cancelled";

function OrderHistoryInner() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { data: publicSettings } = usePublicSettings({ staleTime: 60000 });
  const [activeTab, setActiveTab] = useState<FilterTab>("all");
  const [selectedExchangeOrder, setSelectedExchangeOrder] = useState<any | null>(null);

  useEffect(() => {
    const tabParam = searchParams?.get("tab");
    if (tabParam === "processing" || tabParam === "in_transit" || tabParam === "delivered" || tabParam === "exchanges" || tabParam === "cancelled") {
      setActiveTab(tabParam);
    } else if (tabParam === "active") {
      setActiveTab("processing");
    } else {
      setActiveTab("all");
    }
  }, [searchParams]);

  const handleTabSelect = (tabId: FilterTab) => {
    setActiveTab(tabId);
    const params = new URLSearchParams(searchParams?.toString() || "");
    if (tabId === "all") {
      params.delete("tab");
    } else {
      params.set("tab", tabId);
    }
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  const { data: ordersData, isLoading, error } = useMyOrders();
  const orders: any[] = useMemo(() => (Array.isArray(ordersData) ? ordersData : []), [ordersData]);

  // Status mapping helper
  const getStatusDisplay = (status: string = "") => {
    switch (status.toLowerCase()) {
      case "pending_payment":
        return { 
          text: "Awaiting Payment", 
          color: "bg-amber-50 text-amber-800 border-amber-200",
          icon: <Clock className="w-3 h-3 text-amber-600 shrink-0" />,
          dot: "bg-amber-500",
          category: "active"
        };
      case "confirmed":
        return { 
          text: "Order Confirmed", 
          color: "bg-emerald-50 text-emerald-800 border-emerald-200",
          icon: <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />,
          dot: "bg-emerald-500",
          category: "active"
        };
      case "processing":
        return { 
          text: "Preparing for Dispatch", 
          color: "bg-blue-50 text-blue-800 border-blue-200",
          icon: <Package className="w-3 h-3 text-blue-600 shrink-0" />,
          dot: "bg-blue-500",
          category: "active"
        };
      case "packed":
        return { 
          text: "Packed & Ready to Ship", 
          color: "bg-blue-50 text-blue-800 border-blue-200",
          icon: <Package className="w-3 h-3 text-blue-600 shrink-0" />,
          dot: "bg-blue-500",
          category: "active"
        };
      case "shipped":
        return { 
          text: "In Transit / Shipped", 
          color: "bg-indigo-50 text-indigo-800 border-indigo-200",
          icon: <Truck className="w-3 h-3 text-indigo-600 shrink-0" />,
          dot: "bg-indigo-500",
          category: "active"
        };
      case "delivered":
        return { 
          text: "Delivered", 
          color: "bg-emerald-50 text-emerald-800 border-emerald-200",
          icon: <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />,
          dot: "bg-emerald-500",
          category: "delivered"
        };
      case "return_requested":
        return { 
          text: "Exchange Requested", 
          color: "bg-amber-50 text-amber-800 border-amber-200",
          icon: <RefreshCw className="w-3 h-3 text-amber-600 shrink-0" />,
          dot: "bg-amber-500",
          category: "exchanges"
        };
      case "return_approved":
        return { 
          text: "Exchange Approved", 
          color: "bg-purple-50 text-purple-800 border-purple-200",
          icon: <CheckCircle2 className="w-3 h-3 text-purple-600 shrink-0" />,
          dot: "bg-purple-500",
          category: "exchanges"
        };
      case "return_picked":
        return { 
          text: "Exchange Picked Up", 
          color: "bg-blue-50 text-blue-800 border-blue-200",
          icon: <Truck className="w-3 h-3 text-blue-600 shrink-0" />,
          dot: "bg-blue-500",
          category: "exchanges"
        };
      case "returned":
        return { 
          text: "Exchange Completed", 
          color: "bg-emerald-50 text-emerald-800 border-emerald-200",
          icon: <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />,
          dot: "bg-emerald-500",
          category: "exchanges"
        };
      case "failed":
        return { 
          text: "Payment Failed", 
          color: "bg-red-50 text-red-800 border-red-200",
          icon: <AlertCircle className="w-3 h-3 text-red-600 shrink-0" />,
          dot: "bg-red-500",
          category: "cancelled_failed"
        };
      case "cancelled":
        return { 
          text: "Cancelled", 
          color: "bg-neutral-100 text-neutral-700 border-neutral-300",
          icon: <XCircle className="w-3 h-3 text-neutral-500 shrink-0" />,
          dot: "bg-neutral-400",
          category: "cancelled_failed"
        };
      case "refunded":
        return { 
          text: "Refunded", 
          color: "bg-purple-50 text-purple-800 border-purple-200",
          icon: <RefreshCw className="w-3 h-3 text-purple-600 shrink-0" />,
          dot: "bg-purple-500",
          category: "cancelled_failed"
        };
      default:
        return { 
          text: status ? status.replace(/_/g, " ").toUpperCase() : "CONFIRMED", 
          color: "bg-neutral-100 text-neutral-800 border-neutral-200",
          icon: <Package className="w-3 h-3 text-neutral-500 shrink-0" />,
          dot: "bg-neutral-400",
          category: "active"
        };
    }
  };

  // Shared order classification helpers (exclude unpaid/abandoned pending_payment & failed attempts)
  const isUnpaidAttempt = (o: any) =>
    ["pending_payment", "failed"].includes((o.status || "").toLowerCase());
  const isProcessingOrder = (o: any) =>
    ["confirmed", "processing", "packed"].includes((o.status || "").toLowerCase());
  const isInTransitOrder = (o: any) =>
    ["shipped", "in_transit", "out_for_delivery"].includes((o.status || "").toLowerCase());
  const isDeliveredOrder = (o: any) =>
    (o.status || "").toLowerCase() === "delivered";
  const isExchangeOrder = (o: any) =>
    ["return_requested", "return_approved", "return_picked", "returned"].includes(
      (o.status || "").toLowerCase()
    ) ||
    Boolean(o.exchangeDetails?.stage) ||
    getOrderExchangesList(o).length > 0;
  const isCancelledOrder = (o: any) =>
    ["cancelled", "refunded"].includes((o.status || "").toLowerCase());

  // Filtered orders
  const filteredOrders = useMemo(() => {
    if (activeTab === "all") return orders.filter((o) => !isUnpaidAttempt(o));
    if (activeTab === "processing") return orders.filter(isProcessingOrder);
    if (activeTab === "in_transit") return orders.filter(isInTransitOrder);
    if (activeTab === "delivered") return orders.filter(isDeliveredOrder);
    if (activeTab === "exchanges") return orders.filter(isExchangeOrder);
    if (activeTab === "cancelled") return orders.filter(isCancelledOrder);
    return orders.filter((o) => !isUnpaidAttempt(o));
  }, [orders, activeTab]);

  // Tab counts
  const tabCounts = useMemo(() => ({
    all: orders.filter((o) => !isUnpaidAttempt(o)).length,
    processing: orders.filter(isProcessingOrder).length,
    in_transit: orders.filter(isInTransitOrder).length,
    delivered: orders.filter(isDeliveredOrder).length,
    exchanges: orders.filter(isExchangeOrder).length,
    cancelled: orders.filter(isCancelledOrder).length,
  }), [orders]);

  if (isLoading) {
    return (
      <div className="flex flex-col gap-4 w-full animate-pulse">
        <div className="h-9 w-48 bg-neutral-200 rounded-lg mb-2" />
        <div className="h-10 w-full bg-neutral-100 rounded-lg mb-4" />
        {[1, 2, 3].map(i => (
          <div key={i} className="h-44 bg-white border border-neutral-200 rounded-xl p-4 flex flex-col gap-3">
            <div className="h-5 w-32 bg-neutral-200 rounded" />
            <div className="h-16 w-full bg-neutral-100 rounded" />
            <div className="h-8 w-24 bg-neutral-200 rounded mt-auto" />
          </div>
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <div className="py-16 text-center bg-white border border-red-100 rounded-2xl p-6">
        <div className="w-12 h-12 bg-red-50 text-red-600 rounded-full flex items-center justify-center mx-auto mb-3">
          <AlertCircle className="w-6 h-6" />
        </div>
        <h3 className="font-bold text-neutral-900 text-base mb-1">Failed to load orders</h3>
        <p className="text-xs text-neutral-500 mb-4">Please check your network connection and try again.</p>
        <button 
          onClick={() => window.location.reload()}
          className="bg-brand text-white font-bold text-xs uppercase px-5 py-2.5 rounded-lg hover:bg-red-800 transition-colors"
        >
          Try Again
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col w-full font-sans">
      
      {/* Page Title & Count */}
      <div className="flex items-center justify-between mb-4 sm:mb-6">
        <div>
          <h1 className="font-sans font-black text-xl sm:text-2xl lg:text-3xl text-neutral-900 tracking-tight uppercase">
            Order History
          </h1>
          <p className="text-xs text-neutral-500 mt-0.5 hidden sm:block">
            Track, view invoice, and manage your recent orders
          </p>
        </div>
        <span className="text-xs font-bold text-neutral-600 bg-neutral-100 px-3 py-1.5 rounded-full border border-neutral-200 shrink-0">
          {tabCounts.all} {tabCounts.all === 1 ? "Order" : "Orders"}
        </span>
      </div>

      {/* Horizontal Filter Tabs (Scrollable on Mobile) */}
      {tabCounts.all > 0 && (
        <div
          role="tablist"
          aria-label="Filter orders by status"
          className="flex items-center gap-1.5 overflow-x-auto scrollbar-none snap-x snap-proximity pb-2 mb-4 -mx-1 px-1"
        >
          {[
            { id: "all", label: "All Orders", count: tabCounts.all },
            { id: "processing", label: "Processing", count: tabCounts.processing },
            { id: "in_transit", label: "In Transit", count: tabCounts.in_transit },
            { id: "delivered", label: "Delivered", count: tabCounts.delivered },
            { id: "exchanges", label: "Exchanges", count: tabCounts.exchanges },
            { id: "cancelled", label: "Cancelled", count: tabCounts.cancelled },
          ].map(tab => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={(e) => {
                  handleTabSelect(tab.id as FilterTab);
                  e.currentTarget.scrollIntoView?.({ block: "nearest", inline: "nearest" });
                }}
                className={`relative flex items-center gap-1.5 px-3.5 min-h-[40px] py-2 rounded-lg text-xs font-bold whitespace-nowrap transition-all shrink-0 snap-start cursor-pointer border ${
                  isActive
                    ? "bg-neutral-900 text-white border-neutral-900 shadow-xs"
                    : "bg-white text-neutral-600 border-neutral-200 hover:border-neutral-300 hover:bg-neutral-50"
                }`}
              >
                <span>{tab.label}</span>
                <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold ${
                  isActive ? "bg-white/20 text-white" : "bg-neutral-100 text-neutral-600"
                }`}>
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Zero Orders Global Empty State */}
      {tabCounts.all === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 sm:py-20 text-center px-4 bg-white rounded-2xl border border-neutral-200 shadow-xs">
          <div className="w-16 h-16 sm:w-20 sm:h-20 bg-neutral-50 rounded-full flex items-center justify-center shadow-xs mb-4 text-neutral-300 border border-neutral-100">
            <ShoppingBag size={36} strokeWidth={1.5} />
          </div>
          <h2 className="text-xl sm:text-2xl font-black text-neutral-900 tracking-tight uppercase mb-1.5">
            No Orders Placed Yet
          </h2>
          <p className="text-neutral-500 max-w-sm mx-auto mb-6 text-xs sm:text-sm leading-relaxed">
            You haven't placed any orders yet. Discover our premium motorcycle helmets, jackets, boots and gear!
          </p>
          <Link href="/">
            <button className="bg-brand hover:bg-red-800 text-white font-bold px-7 py-3 text-xs tracking-wider uppercase transition-all rounded-lg shadow-sm">
              Start Shopping
            </button>
          </Link>
        </div>
      ) : filteredOrders.length === 0 ? (
        /* Tab Filter Empty State */
        <div className="py-12 text-center bg-white border border-neutral-200 rounded-xl p-6">
          <p className="text-neutral-700 text-sm font-semibold mb-1">
            No {activeTab === "in_transit" ? "in-transit" : activeTab} orders yet
          </p>
          <p className="text-neutral-400 text-xs">
            Orders in this category will appear here once updated.
          </p>
        </div>
      ) : (
        /* Orders List */
        <div className="flex flex-col gap-3.5 sm:gap-4">
          {filteredOrders.map((order) => {
            const statusConfig = getStatusDisplay(order.status);
            const firstItem = order.items?.[0];
            const productImg = firstItem?.image || firstItem?.product?.images?.[0]?.url || firstItem?.product?.image || "/no-image.svg";
            const itemSlug = firstItem?.slug || firstItem?.product?.slug || "";
            const itemName = firstItem?.name || firstItem?.product?.name || "Motorcycle Riding Gear";
            const itemCount = order.items?.length || 1;
            const additionalItemsCount = Math.max(0, itemCount - 1);
            const orderIdStr = order._id || order.id;
            const formattedDate = new Date(order.createdAt).toLocaleDateString("en-IN", {
              day: "numeric",
              month: "short",
              year: "numeric"
            });
            const isDelivered = (order.status || "").toLowerCase() === "delivered";
            const inferredEx = inferExchangeProgressFromNotes(order.notes, order.status);
            const exStage = order.exchangeDetails?.stage || inferredEx.stage;
            const effectiveExQc = order.exchangeDetails?.qcStatus || inferredEx.qcStatus;
            const effectiveExFee =
              typeof order.exchangeDetails?.shippingFee === "number"
                ? order.exchangeDetails.shippingFee
                : inferredEx.shippingFee;
            const effectiveExFeeStatus =
              order.exchangeDetails?.shippingFeeStatus || inferredEx.shippingFeeStatus;
            const isUnderExchange =
              ["return_requested", "return_approved", "return_picked", "returned"].includes((order.status || "").toLowerCase()) ||
              Boolean(order.exchangeDetails?.stage);
            const needsExchangeFeePay =
              effectiveExQc === "passed" &&
              effectiveExFeeStatus === "pending" &&
              effectiveExFee > 0;
            const isShippedOrProcessing = ["shipped", "processing", "packed"].includes((order.status || "").toLowerCase());

            return (
              <div 
                key={orderIdStr} 
                className="bg-white border border-neutral-200 hover:border-neutral-300 rounded-xl overflow-hidden transition-all shadow-2xs hover:shadow-sm flex flex-col"
              >
                
                {/* 1. Card Top Bar: Order Number, Date & Status */}
                <div className="flex items-center justify-between p-3.5 sm:p-4 bg-neutral-50/70 border-b border-neutral-100 flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs sm:text-sm font-bold text-neutral-900 tracking-tight">
                      #{order.orderNumber || orderIdStr.slice(-8).toUpperCase()}
                    </span>
                    <span className="text-[11px] text-neutral-400 hidden sm:inline">•</span>
                    <span className="text-[11px] text-neutral-500 font-medium hidden sm:inline">
                      Placed on {formattedDate}
                    </span>
                  </div>

                  {/* Status Badge */}
                  <div className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[10px] sm:text-[11px] font-bold rounded-md border ${statusConfig.color}`}>
                    {statusConfig.icon}
                    <span>{statusConfig.text}</span>
                  </div>
                </div>

                {/* Mobile-Only Date Line */}
                <div className="sm:hidden px-3.5 pt-2 text-[11px] text-neutral-500 font-medium">
                  Placed on {formattedDate}
                </div>

                {/* 2. Card Body: Product Thumbnail & Details */}
                <div className="p-3.5 sm:p-4 flex gap-3 sm:gap-4 items-center">
                  
                  {/* Thumbnail */}
                  <div className="relative w-16 h-16 sm:w-20 sm:h-20 bg-neutral-50 border border-neutral-100 rounded-lg shrink-0 flex items-center justify-center p-1.5 overflow-hidden">
                    <CdnImage 
                      src={productImg} 
                      alt={itemName} 
                      fill 
                      className="object-contain p-1 mix-blend-multiply" 
                      sizes="(max-width: 640px) 64px, 80px"
                    />
                  </div>

                  {/* Info */}
                  <div className="flex flex-col flex-1 min-w-0">
                    <p className="text-xs sm:text-sm font-bold text-neutral-900 line-clamp-2 leading-snug mb-1">
                      {itemName}
                    </p>

                    <div className="flex items-center gap-2 text-[11px] text-neutral-500 flex-wrap">
                      {firstItem?.variantId && (
                        <span>Variant: <strong className="text-neutral-700">{firstItem.variantId}</strong></span>
                      )}
                      <span>Qty: <strong className="text-neutral-700">{firstItem?.quantity || 1}</strong></span>
                      {firstItem?.unitPrice && (
                        <span>• {formatPrice(firstItem.unitPrice)}</span>
                      )}
                    </div>

                    {additionalItemsCount > 0 && (
                      <p className="text-[11px] font-bold text-brand mt-1">
                        + {additionalItemsCount} more {additionalItemsCount === 1 ? "item" : "items"}
                      </p>
                    )}
                    {(order.status || "").toLowerCase() === "pending_payment" && (
                      <p className="text-[11px] font-medium text-amber-800 bg-amber-50/80 border border-amber-200/70 rounded px-2 py-1 mt-1.5">
                        Awaiting bank confirmation — open Resolve Payment to auto-verify status before paying again.
                      </p>
                    )}
                  </div>

                  {/* Desktop Right Chevron */}
                  <Link 
                    href={`/account/orders/${orderIdStr}`}
                    className="hidden sm:flex items-center justify-center w-8 h-8 rounded-full bg-neutral-50 hover:bg-neutral-100 text-neutral-400 hover:text-neutral-900 transition-colors shrink-0"
                    aria-label="View order details"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </Link>
                </div>

                {/* 3. Card Bottom Bar: Total & Mobile-Friendly Action Buttons */}
                <div className="p-3.5 sm:p-4 bg-neutral-50/50 border-t border-neutral-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  
                  {/* Total & Payment Mode */}
                  <div className="flex items-baseline justify-between sm:justify-start sm:gap-3">
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-[11px] text-neutral-500 font-medium uppercase tracking-wider">Total:</span>
                      <span className="text-base sm:text-lg font-black text-neutral-900">
                        {formatPrice(order.pricing?.total || order.totalAmount || 0)}
                      </span>
                    </div>

                    {order.paymentMethod && (
                      <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-500 bg-neutral-200/60 px-2 py-0.5 rounded">
                        {order.paymentMethod === "cod" ? "Cash on Delivery" : order.paymentMethod.toUpperCase()}
                      </span>
                    )}
                  </div>

                  {/* Exchange Progress Strip (Clear 1-line summary for customers) */}
                  {isUnderExchange && (
                    <div className="w-full sm:w-auto flex items-center gap-2 px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 font-medium">
                      <RefreshCw className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      <span>
                        {exStage === "completed"
                          ? "Exchange completed — replacement delivered."
                          : exStage === "replacement_dispatched"
                          ? "Replacement shipped — on the way to you."
                          : exStage === "qc_passed"
                          ? "Quality check passed — preparing your replacement."
                          : exStage === "qc_failed"
                          ? "Quality check failed — open order for details."
                          : exStage === "picked_up"
                          ? "Item picked up — returning to warehouse for QC."
                          : exStage === "approved" || exStage === "pickup_scheduled"
                          ? "Exchange approved — reverse pickup scheduled."
                          : exStage === "rejected"
                          ? "Exchange request was declined."
                          : "Exchange requested — waiting for store approval."}
                      </span>
                    </div>
                  )}

                  {/* Actions Group (44px min tap targets on mobile) */}
                  <div className="flex items-center gap-2 w-full sm:w-auto flex-wrap sm:flex-nowrap">
                    {isUnderExchange ? (
                      <Link href={`/account/orders/${orderIdStr}`} className="flex-1 sm:flex-initial">
                        <button 
                          type="button"
                          className={`w-full sm:w-auto font-bold text-xs px-3.5 py-2.5 rounded-lg transition-colors flex items-center justify-center gap-1.5 shadow-2xs cursor-pointer ${
                            needsExchangeFeePay
                              ? "bg-brand hover:bg-red-800 text-white"
                              : effectiveExFeeStatus === "cod_on_replacement" && exStage !== "replacement_dispatched" && exStage !== "completed"
                              ? "bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200"
                              : exStage === "replacement_dispatched"
                              ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                              : "bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300"
                          }`}
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${
                            needsExchangeFeePay ||
                            exStage === "replacement_dispatched"
                              ? "text-white"
                              : effectiveExFeeStatus === "cod_on_replacement" && exStage !== "completed"
                              ? "text-indigo-600"
                              : "text-amber-600"
                          }`} />
                          <span>
                            {needsExchangeFeePay
                              ? `Pay ₹${effectiveExFee} Shipping Fee`
                              : effectiveExFeeStatus === "cod_on_replacement" && exStage !== "replacement_dispatched" && exStage !== "completed"
                              ? `Pay ₹${effectiveExFee} COD on Delivery`
                              : exStage === "replacement_dispatched"
                              ? "Replacement Dispatched"
                              : exStage === "qc_failed"
                              ? "QC Failed — View"
                              : exStage === "rejected"
                              ? "Exchange Declined"
                              : "Exchange Status"}
                          </span>
                        </button>
                      </Link>
                    ) : isDelivered ? (
                      <>
                        {(() => {
                          const configuredDays =
                            typeof publicSettings?.returnWindowDays === "number"
                              ? publicSettings.returnWindowDays
                              : undefined;
                          const winStatus = getExchangeWindowStatus(order?.deliveredAt || order?.updatedAt, configuredDays);
                          if (!winStatus.allowed) {
                            return winStatus.reason === "expired" ? (
                              <span className="flex-1 sm:flex-initial bg-neutral-100 text-neutral-500 border border-neutral-200 font-bold text-xs px-3 py-2.5 rounded-lg flex items-center justify-center gap-1.5">
                                <Clock className="w-3.5 h-3.5 text-neutral-400" />
                                <span>Window Closed ({configuredDays}d)</span>
                              </span>
                            ) : null;
                          }
                          return (
                            <button
                              type="button"
                              onClick={() => setSelectedExchangeOrder(order)}
                              className="flex-1 sm:flex-initial bg-white hover:bg-neutral-50 text-neutral-800 border border-neutral-300 hover:border-neutral-900 font-bold text-xs px-3.5 py-2.5 rounded-lg transition-colors flex items-center justify-center gap-1.5 shadow-2xs cursor-pointer"
                            >
                              <RefreshCw className="w-3.5 h-3.5 text-amber-600" />
                              <span>Request Exchange</span>
                            </button>
                          );
                        })()}
                        <Link href={`/account/orders/${orderIdStr}/tracking`} className="flex-1 sm:flex-initial hidden sm:block">
                          <button 
                            type="button"
                            className="w-full sm:w-auto border border-neutral-300 hover:border-neutral-900 bg-white text-neutral-800 font-bold text-xs px-3 py-2.5 rounded-lg transition-colors flex items-center justify-center gap-1.5 shadow-2xs"
                          >
                            <Truck className="w-3.5 h-3.5 text-neutral-600" />
                            <span>Tracking</span>
                          </button>
                        </Link>
                      </>
                    ) : isShippedOrProcessing && (
                      <Link href={`/account/orders/${orderIdStr}/tracking`} className="flex-1 sm:flex-initial">
                        <button 
                          type="button"
                          className="w-full sm:w-auto border border-neutral-300 hover:border-neutral-900 bg-white text-neutral-800 font-bold text-xs px-3.5 py-2.5 rounded-lg transition-colors flex items-center justify-center gap-1.5 shadow-2xs"
                        >
                          <Truck className="w-3.5 h-3.5 text-neutral-600" />
                          <span>Track Order</span>
                        </button>
                      </Link>
                    )}

                    {/* View Details Button */}
                    <Link href={`/account/orders/${orderIdStr}`} className="flex-1 sm:flex-initial">
                      <button 
                        type="button"
                        className="w-full sm:w-auto bg-neutral-900 hover:bg-black text-white font-bold text-xs px-4 py-2.5 rounded-lg transition-colors flex items-center justify-center gap-1 shadow-2xs"
                      >
                        <span>View Details</span>
                        <ChevronRight className="w-3.5 h-3.5 sm:hidden" />
                      </button>
                    </Link>

                  </div>

                </div>

              </div>
            );
          })}
        </div>
      )}

      {/* Exchange Request Modal */}
      <ExchangeOrderModal
        order={selectedExchangeOrder}
        isOpen={!!selectedExchangeOrder}
        onClose={() => setSelectedExchangeOrder(null)}
      />

    </div>
  );
}

export function OrderHistory() {
  return (
    <Suspense
      fallback={
        <div className="flex flex-col gap-4 w-full animate-pulse">
          <div className="h-9 w-48 bg-neutral-200 rounded-lg mb-2" />
          <div className="h-10 w-full bg-neutral-100 rounded-lg mb-4" />
          <div className="h-44 bg-white border border-neutral-200 rounded-xl p-4" />
        </div>
      }
    >
      <OrderHistoryInner />
    </Suspense>
  );
}
