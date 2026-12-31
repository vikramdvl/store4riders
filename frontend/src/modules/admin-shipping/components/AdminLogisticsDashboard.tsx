"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { formatISTDayMonthTime } from "@/core/utils/istDate";
import { toast } from "sonner";
import {
  Package,
  Truck,
  MapPin,
  CheckCircle2,
  AlertTriangle,
  Banknote,
  CreditCard,
  Search,
  RefreshCw,
  Copy,
  Printer,
  ChevronRight,
  ChevronLeft,
  Eye,
  Phone,
  MessageCircle,
  Layers,
  Clock,
  XCircle,
  Building2,
  Download
} from "lucide-react";
import { apiClient } from "@/core/api/client";
import { formatDateIST, formatPrice } from "@store4riders/shared-utils";
import { useAdminLogisticsStats } from "@/core/hooks/useAdminDashboard";
import { useSyncTracking, useCancelShipment } from "@/core/hooks/useAdminShipments";
import { ConfirmModal, useConfirmDialog } from "@/components/ui/ConfirmModal";
import { DateRangePicker } from "@/components/ui/DateRangePicker";
import { OrderFulfillmentPanel } from "./OrderFulfillmentPanel";
import { OrderQuickViewModal } from "@/modules/admin-orders/components/OrderQuickViewModal";
import { ShippingLabelModal } from "./ShippingLabelModal";
import { AdminTrackingModal } from "./AdminTrackingModal";

type FilterStatus = "ALL" | "NEW" | "PACKED" | "IN_TRANSIT" | "OUT_FOR_DELIVERY" | "DELIVERED" | "ISSUE" | "CANCEL_REQUESTED" | "CANCELLED" | "SNAPMINT_PORTAL" | "EDGISTIFY";

export function AdminLogisticsDashboard() {
  const [activeFilter, setActiveFilter] = useState<FilterStatus>("NEW");
  const [searchInputValue, setSearchInputValue] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(15);
  const [fulfillOrderId, setFulfillOrderId] = useState<string | null>(null);
  const [selectedQuickViewOrder, setSelectedQuickViewOrder] = useState<any | null>(null);
  const [selectedLabelOrder, setSelectedLabelOrder] = useState<any | null>(null);
  const [selectedTrackingOrder, setSelectedTrackingOrder] = useState<any | null>(null);
  const [syncingShipmentId, setSyncingShipmentId] = useState<string | null>(null);
  const [cancellingShipmentId, setCancellingShipmentId] = useState<string | null>(null);
  const [isExportingEdgistify, setIsExportingEdgistify] = useState(false);

  const handleExportEdgistifySettlement = async () => {
    try {
      setIsExportingEdgistify(true);
      const params = new URLSearchParams();
      if (fromDate) params.set("fromDate", fromDate);
      if (toDate) params.set("toDate", toDate);
      const qs = params.toString();
      const res = await apiClient.get(
        `/orders/admin/edgistify/settlement-export${qs ? `?${qs}` : ""}`,
        { responseType: "blob" }
      );
      const blob = new Blob([res.data], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `edgistify-settlement-${formatDateIST(new Date())}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      toast.success("Edgistify settlement Excel downloaded!");
    } catch (err: any) {
      toast.error(err?.response?.data?.error || err?.message || "Failed to export Edgistify settlement");
    } finally {
      setIsExportingEdgistify(false);
    }
  };
  const syncTrackingMutation = useSyncTracking();
  const cancelShipmentMutation = useCancelShipment();
  const { confirmState, isConfirmLoading, askConfirm, closeConfirm, handleConfirm } = useConfirmDialog();

  // Debounce search input to avoid lag and re-render thrashing
  useEffect(() => {
    const handler = setTimeout(() => {
      const term = searchInputValue.trim();
      setDebouncedSearch(term);
      if (term) {
        // Auto-switch to "ALL" so search finds the order across all warehouse stages!
        setActiveFilter("ALL");
      }
      setPage(1);
    }, 350);
    return () => clearTimeout(handler);
  }, [searchInputValue]);

  const handleFilterChange = (newFilter: FilterStatus) => {
    setActiveFilter(newFilter);
    setPage(1);
  };

  const hasDateFilter = Boolean(fromDate || toDate);

  const { data, isLoading, isFetching, isPlaceholderData, refetch } = useAdminLogisticsStats({
    page,
    limit,
    status: activeFilter,
    search: debouncedSearch,
    fromDate: fromDate || undefined,
    toDate: toDate || undefined,
  });

  const orders = data?.orders || data?.recentOrders || [];
  const pagination = data?.pagination || {
    totalCount: orders.length,
    page: 1,
    limit: 15,
    totalPages: 1,
  };

  // Copy AWB helper
  const handleCopyAwb = (awb?: string) => {
    if (!awb) return;
    navigator.clipboard.writeText(awb);
    toast.success(`AWB ${awb} copied!`);
  };

  // Copy Order Number helper
  const handleCopyOrderNumber = (orderNumber?: string) => {
    if (!orderNumber) return;
    navigator.clipboard.writeText(orderNumber);
    toast.success(`Order #${orderNumber} copied!`);
  };

  // Open shipping label
  const handleOpenLabel = (labelUrl?: string) => {
    if (labelUrl) {
      window.open(labelUrl, "_blank");
    } else {
      toast.error("Shipping label not yet generated by courier.");
    }
  };

  // WhatsApp customer directly from table
  const handleWhatsApp = (phone: string, fullName: string, orderNumber: string) => {
    if (!phone) return;
    const cleanPhone = phone.replace(/[^0-9]/g, "");
    const formattedPhone = cleanPhone.startsWith("91") ? cleanPhone : `91${cleanPhone}`;
    const msg = `Hello ${fullName}, regarding your Store4Riders order #${orderNumber}: Your package is being processed by our warehouse team.`;
    window.open(`https://wa.me/${formattedPhone}?text=${encodeURIComponent(msg)}`, "s4r_whatsapp_tab");
  };

  const pipeline = (data as any)?.overallPipeline;
  const summary = data?.last24Summary;

  const newOrdersCount = pipeline?.toPack ?? pipeline?.pendingPackingTotal ?? pipeline?.pendingPacking ?? summary?.newOrders ?? 0;
  const packedOrdersCount = pipeline?.packed ?? pipeline?.packedReadyTotal ?? summary?.packedOrders ?? 0;
  const inTransitCount = pipeline?.inTransit ?? pipeline?.inTransitTotal ?? ((summary?.inTransit ?? 0) + (summary?.outForDelivery ?? 0));
  const deliveredCount = pipeline?.delivered ?? pipeline?.deliveredTotal ?? pipeline?.deliveredTodayTotal ?? summary?.delivered ?? 0;
  const deliveredTodayCount = pipeline?.deliveredTodayTotal ?? pipeline?.deliveredToday;
  const issuesCount = pipeline?.issues ?? pipeline?.exceptionsTotal ?? summary?.issues ?? 0;

  return (
    <div className="space-y-6">
      
      {/* Top Warehouse Header */}
      <div className="bg-gradient-to-r from-[#1E293B] via-[#26334A] to-[#1E293B] border border-slate-700/60 rounded-2xl px-5 py-3.5 shadow-[0_8px_24px_-6px_rgba(15,23,42,0.28)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center text-white shrink-0">
            <Truck className="w-5 h-5" />
          </div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="text-base sm:text-lg font-bold tracking-tight text-white">
              Logistics Dispatch &amp; Tracking
            </h2>
            <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-white/15 text-white border border-white/20">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              Live Sync
            </span>
          </div>
        </div>

        {/* Actions Bar */}
        <div className="flex items-center gap-2">
          <DateRangePicker
            value={{ fromDate, toDate }}
            minDate={data?.earliestOrderDate}
            onChange={({ fromDate: nextFrom, toDate: nextTo }) => {
              setFromDate(nextFrom);
              setToDate(nextTo);
              setPage(1);
            }}
          />

          <button
            onClick={() => refetch()}
            disabled={isFetching}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-zinc-100 text-zinc-900 text-xs font-semibold border border-white/90 shadow-sm transition-colors disabled:opacity-50"
            title="Refresh order list"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? "animate-spin text-[#6326E8]" : "text-[#4C3585]"}`} />
            <span>{isFetching ? "Updating..." : "Refresh"}</span>
          </button>
        </div>
      </div>

      {/* 6 Warehouse Pipeline Status Cards — Crisp White + Vibrant Active Hero Gradient + Optimized Shadow */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3.5">
        
        {/* Card 1: To Pack */}
        <button
          type="button"
          onClick={() => handleFilterChange("NEW")}
          className={`relative overflow-hidden group p-4 rounded-2xl border text-left flex flex-col justify-between transition-colors ${
            activeFilter === "NEW"
              ? "bg-gradient-to-br from-[#8247FF] to-[#6326E8] border-[#6326E8] shadow-[0_10px_24px_-6px_rgba(116,56,245,0.42)]"
              : "bg-white border-zinc-200/80 hover:border-purple-300 hover:bg-purple-50/35 shadow-[0_6px_20px_-6px_rgba(15,23,42,0.08),0_2px_6px_-2px_rgba(15,23,42,0.04)]"
          }`}
        >
          <svg aria-hidden="true" viewBox="0 0 120 80" className={`pointer-events-none absolute -right-1 -bottom-1 w-24 h-16 ${activeFilter === "NEW" ? "text-white/20" : "text-zinc-300/70 group-hover:text-purple-300/70 transition-colors"}`}>
            <path d="M74 24 L94 14 L114 24 L114 54 L94 64 L74 54 Z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
            <path d="M74 24 L94 34 L114 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
            <path d="M94 34 L94 64" fill="none" stroke="currentColor" strokeWidth="2" />
            <path d="M84 19 L104 29" fill="none" stroke="currentColor" strokeWidth="1.75" strokeDasharray="3 2" />
          </svg>
          <div className="relative z-10 flex items-center justify-between w-full">
            <span className={`text-[11px] font-bold uppercase tracking-[0.06em] ${activeFilter === "NEW" ? "text-white/90" : "text-zinc-500"}`}>
              To Pack
            </span>
            <div className={`w-8 h-8 rounded-xl flex items-center justify-center transition-colors ${activeFilter === "NEW" ? "bg-white text-[#7438F5] shadow-sm" : "bg-[#F4F5F8] text-zinc-600 group-hover:bg-purple-100 group-hover:text-[#7438F5]"}`}>
              <Package className="w-4 h-4" />
            </div>
          </div>
          <div className={`relative z-10 text-[28px] font-extrabold mt-3 tabular-nums tracking-[-0.03em] leading-none ${activeFilter === "NEW" ? "text-white" : "text-zinc-950"}`}>
            {isLoading ? "-" : newOrdersCount}
          </div>
        </button>

        {/* Card 2: Packed & Ready */}
        <button
          type="button"
          onClick={() => handleFilterChange("PACKED")}
          className={`relative overflow-hidden group p-4 rounded-2xl border text-left flex flex-col justify-between transition-colors ${
            activeFilter === "PACKED"
              ? "bg-gradient-to-br from-[#14B8A6] to-[#0D9488] border-[#0D9488] shadow-[0_10px_24px_-6px_rgba(13,148,136,0.42)]"
              : "bg-white border-zinc-200/80 hover:border-teal-300 hover:bg-teal-50/35 shadow-[0_6px_20px_-6px_rgba(15,23,42,0.08),0_2px_6px_-2px_rgba(15,23,42,0.04)]"
          }`}
        >
          <svg aria-hidden="true" viewBox="0 0 120 80" className={`pointer-events-none absolute -right-2 -bottom-2 w-24 h-16 ${activeFilter === "PACKED" ? "text-white/20" : "text-zinc-300/60 group-hover:text-teal-300/70 transition-colors"}`}>
            <rect x="64" y="28" width="28" height="28" rx="6" fill="none" stroke="currentColor" strokeWidth="2" />
            <rect x="82" y="16" width="28" height="28" rx="6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="3 3" />
            <path d="M18 68 C 42 54, 52 38, 78 42" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
          <div className="relative z-10 flex items-center justify-between w-full">
            <span className={`text-[11px] font-bold uppercase tracking-[0.06em] ${activeFilter === "PACKED" ? "text-white/90" : "text-zinc-500"}`}>
              Packed &amp; Ready
            </span>
            <div className={`w-8 h-8 rounded-xl flex items-center justify-center transition-colors ${activeFilter === "PACKED" ? "bg-white text-teal-600 shadow-sm" : "bg-[#F4F5F8] text-zinc-600 group-hover:bg-teal-100 group-hover:text-teal-600"}`}>
              <Package className="w-4 h-4" />
            </div>
          </div>
          <div className={`relative z-10 text-[28px] font-extrabold mt-3 tabular-nums tracking-[-0.03em] leading-none ${activeFilter === "PACKED" ? "text-white" : "text-zinc-950"}`}>
            {isLoading ? "-" : packedOrdersCount}
          </div>
        </button>

        {/* Card 3: In Transit */}
        <button
          type="button"
          onClick={() => handleFilterChange("IN_TRANSIT")}
          className={`relative overflow-hidden group p-4 rounded-2xl border text-left flex flex-col justify-between transition-colors ${
            activeFilter === "IN_TRANSIT"
              ? "bg-gradient-to-br from-[#4F5DFB] to-[#3B47E6] border-[#3B47E6] shadow-[0_10px_24px_-6px_rgba(68,82,246,0.42)]"
              : "bg-white border-zinc-200/80 hover:border-zinc-300 shadow-[0_6px_20px_-6px_rgba(15,23,42,0.08),0_2px_6px_-2px_rgba(15,23,42,0.04)]"
          }`}
        >
          <svg aria-hidden="true" viewBox="0 0 120 80" className={`pointer-events-none absolute -right-2 -bottom-2 w-24 h-16 ${activeFilter === "IN_TRANSIT" ? "text-white/20" : "text-zinc-300/60"}`}>
            <path d="M8 62 C 35 62, 45 26, 76 34 S 105 18, 118 22" fill="none" stroke="currentColor" strokeWidth="2.5" strokeDasharray="4 4" strokeLinecap="round" />
            <circle cx="76" cy="34" r="4" fill="currentColor" />
            <circle cx="110" cy="22" r="5" fill="none" stroke="currentColor" strokeWidth="2" />
          </svg>
          <div className="relative z-10 flex items-center justify-between w-full">
            <span className={`text-[11px] font-bold uppercase tracking-[0.06em] ${activeFilter === "IN_TRANSIT" ? "text-white/90" : "text-zinc-500"}`}>
              In Transit
            </span>
            <div className={`w-8 h-8 rounded-xl flex items-center justify-center ${activeFilter === "IN_TRANSIT" ? "bg-white text-[#4452F6] shadow-sm" : "bg-[#F4F5F8] text-zinc-600"}`}>
              <Truck className="w-4 h-4" />
            </div>
          </div>
          <div className={`relative z-10 text-[28px] font-extrabold mt-3 tabular-nums tracking-[-0.03em] leading-none ${activeFilter === "IN_TRANSIT" ? "text-white" : "text-zinc-950"}`}>
            {isLoading ? "-" : inTransitCount}
          </div>
        </button>

        {/* Card 4: Delivered */}
        <button
          type="button"
          onClick={() => handleFilterChange("DELIVERED")}
          className={`relative overflow-hidden group p-4 rounded-2xl border text-left flex flex-col justify-between transition-colors ${
            activeFilter === "DELIVERED"
              ? "bg-gradient-to-br from-[#10B981] to-[#059669] border-[#059669] shadow-[0_10px_24px_-6px_rgba(16,185,129,0.42)]"
              : "bg-white border-zinc-200/80 hover:border-zinc-300 shadow-[0_6px_20px_-6px_rgba(15,23,42,0.08),0_2px_6px_-2px_rgba(15,23,42,0.04)]"
          }`}
        >
          <svg aria-hidden="true" viewBox="0 0 120 80" className={`pointer-events-none absolute -right-2 -bottom-2 w-24 h-16 ${activeFilter === "DELIVERED" ? "text-white/20" : "text-zinc-300/60"}`}>
            <circle cx="94" cy="46" r="22" fill="none" stroke="currentColor" strokeWidth="2" />
            <circle cx="94" cy="46" r="32" fill="none" stroke="currentColor" strokeWidth="1.2" strokeDasharray="3 3" />
            <path d="M84 46 L91 53 L105 39" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <div className="relative z-10 flex items-center justify-between w-full">
            <span className={`text-[11px] font-bold uppercase tracking-[0.06em] ${activeFilter === "DELIVERED" ? "text-white/90" : "text-zinc-500"}`}>
              Delivered
            </span>
            <div className={`w-8 h-8 rounded-xl flex items-center justify-center ${activeFilter === "DELIVERED" ? "bg-white text-emerald-600 shadow-sm" : "bg-[#F4F5F8] text-zinc-600"}`}>
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>
          <div className={`relative z-10 flex items-baseline gap-2 mt-3 ${activeFilter === "DELIVERED" ? "text-white" : "text-zinc-950"}`}>
            <span className="text-[28px] font-extrabold tabular-nums tracking-[-0.03em] leading-none">
              {isLoading ? "-" : deliveredCount}
            </span>
            {!hasDateFilter && typeof deliveredTodayCount === "number" && (
              <span className={`text-[10px] font-semibold tabular-nums ${activeFilter === "DELIVERED" ? "text-white/85" : "text-zinc-500"}`}>
                Today: {deliveredTodayCount}
              </span>
            )}
          </div>
        </button>

        {/* Card 5: Delivery Issues */}
        <button
          type="button"
          onClick={() => handleFilterChange("ISSUE")}
          className={`relative overflow-hidden group p-4 rounded-2xl border text-left flex flex-col justify-between transition-colors ${
            activeFilter === "ISSUE"
              ? "bg-gradient-to-br from-[#EF4444] to-[#DC2626] border-[#DC2626] shadow-[0_10px_24px_-6px_rgba(220,38,38,0.42)]"
              : "bg-white border-zinc-200/80 hover:border-red-300 hover:bg-red-50/35 shadow-[0_6px_20px_-6px_rgba(15,23,42,0.08),0_2px_6px_-2px_rgba(15,23,42,0.04)]"
          }`}
        >
          <svg aria-hidden="true" viewBox="0 0 120 80" className={`pointer-events-none absolute -right-2 -bottom-2 w-24 h-16 ${activeFilter === "ISSUE" ? "text-white/20" : "text-zinc-300/60 group-hover:text-red-300/70 transition-colors"}`}>
            <path d="M16 68 L44 48 L64 58 L98 22" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="98" cy="22" r="4" fill="currentColor" />
            <circle cx="98" cy="22" r="12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="3 3" />
          </svg>
          <div className="relative z-10 flex items-center justify-between w-full">
            <span className={`text-[11px] font-bold uppercase tracking-[0.06em] ${activeFilter === "ISSUE" ? "text-white/90" : "text-zinc-500"}`}>
              Issues
            </span>
            <div className={`w-8 h-8 rounded-xl flex items-center justify-center transition-colors ${activeFilter === "ISSUE" ? "bg-white text-red-600 shadow-sm" : "bg-[#F4F5F8] text-zinc-600 group-hover:bg-red-100 group-hover:text-red-600"}`}>
              <AlertTriangle className="w-4 h-4" />
            </div>
          </div>
          <div className={`relative z-10 text-[28px] font-extrabold mt-3 tabular-nums tracking-[-0.03em] leading-none ${activeFilter === "ISSUE" ? "text-white" : "text-zinc-950"}`}>
            {isLoading ? "-" : issuesCount}
          </div>
        </button>

        {/* Card 6: Edgistify (Rynox & Cramster) */}
        <button
          type="button"
          onClick={() => handleFilterChange("EDGISTIFY")}
          className={`relative overflow-hidden group p-4 rounded-2xl border text-left flex flex-col justify-between transition-colors ${
            activeFilter === "EDGISTIFY"
              ? "bg-gradient-to-br from-[#F97316] to-[#EA580C] border-[#EA580C] shadow-[0_10px_24px_-6px_rgba(234,88,12,0.42)]"
              : "bg-white border-zinc-200/80 hover:border-orange-300 hover:bg-orange-50/35 shadow-[0_6px_20px_-6px_rgba(15,23,42,0.08),0_2px_6px_-2px_rgba(15,23,42,0.04)]"
          }`}
        >
          <div className="relative z-10 flex items-center justify-between w-full">
            <span className={`text-[11px] font-bold uppercase tracking-[0.06em] ${activeFilter === "EDGISTIFY" ? "text-white/90" : "text-zinc-500"}`}>
              Edgistify
            </span>
            <div className={`w-8 h-8 rounded-xl flex items-center justify-center transition-colors ${activeFilter === "EDGISTIFY" ? "bg-white text-orange-600 shadow-sm" : "bg-orange-50 text-orange-600 group-hover:bg-orange-100"}`}>
              <Building2 className="w-4 h-4" />
            </div>
          </div>
          <div className={`relative z-10 flex items-baseline gap-2 mt-3 ${activeFilter === "EDGISTIFY" ? "text-white" : "text-zinc-950"}`}>
            <span className="text-[28px] font-extrabold tabular-nums tracking-[-0.03em] leading-none">
              {isLoading ? "-" : Number(pipeline?.edgistifyTotal || 0)}
            </span>
            {Number(pipeline?.edgistifyFailedTotal || 0) > 0 && (
              <span
                className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full tabular-nums ${
                  activeFilter === "EDGISTIFY"
                    ? "bg-white/25 text-white"
                    : "bg-rose-100 text-rose-700"
                }`}
              >
                {Number(pipeline?.edgistifyFailedTotal || 0)} failed
              </span>
            )}
          </div>
        </button>

      </div>

      {/* Orders Table Container (min-h-[580px] keeps layout 100% stable, zero jump) */}
      <div className="bg-white border border-zinc-200/80 shadow-[0_4px_20px_-4px_rgba(15,23,42,0.05)] rounded-2xl overflow-hidden min-h-[580px] flex flex-col justify-between">
        
        {/* Table Search & Status Chips */}
        <div>
          <div className="p-3.5 border-b border-zinc-200/80 bg-zinc-50/50 flex flex-col xl:flex-row gap-3 justify-between items-stretch xl:items-center">
            
            <div className="relative w-full sm:w-64 xl:w-72 shrink-0">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search order #, customer, city, AWB..."
                value={searchInputValue}
                onChange={(e) => setSearchInputValue(e.target.value)}
                className="w-full pl-8 pr-7 py-2 bg-white border border-zinc-200 rounded-xl text-xs font-medium focus:outline-none focus:border-zinc-400 transition-colors"
              />
              {searchInputValue && (
                <button
                  onClick={() => setSearchInputValue("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 text-xs font-bold"
                >
                  ✕
                </button>
              )}
            </div>

            {/* Enterprise Status Filter Buttons */}
            <div className="flex items-center gap-1 overflow-x-auto w-full xl:w-auto pb-0.5 xl:pb-0">
              {[
                { label: "All Orders", key: "ALL", icon: Layers },
                { label: "To Pack", key: "NEW", icon: Package },
                { label: "Packed", key: "PACKED", icon: CheckCircle2 },
                { label: "In Transit", key: "IN_TRANSIT", icon: Truck },
                { label: "Delivered", key: "DELIVERED", icon: CheckCircle2 },
                { label: "Issues", key: "ISSUE", icon: AlertTriangle },
                { label: "Cancel Req", key: "CANCEL_REQUESTED", icon: XCircle },
                { label: "Cancelled", key: "CANCELLED", icon: XCircle },
                { label: "Snapmint Portal", key: "SNAPMINT_PORTAL", icon: CreditCard },
                { label: "Edgistify", key: "EDGISTIFY", icon: Building2 },
              ].map((filter) => {
                const Icon = filter.icon;
                const isActive = activeFilter === filter.key;
                const isEdgTab = filter.key === "EDGISTIFY";
                const isCancelReqTab = filter.key === "CANCEL_REQUESTED";
                const edgCount = Number(pipeline?.edgistifyTotal || 0);
                const cancelReqCount = Number(pipeline?.cancelRequestTotal || 0);
                return (
                  <button
                    key={filter.key}
                    type="button"
                    onClick={() => handleFilterChange(filter.key as FilterStatus)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                      isActive
                        ? isEdgTab
                          ? "bg-orange-600 text-white"
                          : isCancelReqTab
                          ? "bg-red-600 text-white"
                          : "bg-zinc-900 text-white"
                        : isEdgTab
                          ? "bg-orange-50 text-orange-800 hover:bg-orange-100 border border-orange-200"
                          : isCancelReqTab && cancelReqCount > 0
                          ? "bg-red-50 text-red-800 hover:bg-red-100 border border-red-200"
                          : "bg-white text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 border border-zinc-200"
                    }`}
                  >
                    <Icon className={`w-3.5 h-3.5 ${isActive ? "text-white" : isEdgTab ? "text-orange-600" : isCancelReqTab && cancelReqCount > 0 ? "text-red-600" : "text-zinc-400"}`} />
                    <span>{filter.label}</span>
                    {isCancelReqTab && cancelReqCount > 0 && (
                      <span
                        className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                          isActive ? "bg-white/25 text-white" : "bg-red-200/80 text-red-900"
                        }`}
                      >
                        {cancelReqCount}
                      </span>
                    )}
                    {isEdgTab && edgCount > 0 && (
                      <span
                        className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                          isActive ? "bg-white/25 text-white" : "bg-orange-200/80 text-orange-900"
                        }`}
                      >
                        {edgCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

          </div>

          {activeFilter === "EDGISTIFY" && (
            <div className="px-4 py-2.5 bg-orange-50/80 border-b border-orange-200 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2 text-xs text-orange-950">
                <Building2 className="w-4 h-4 text-orange-600 shrink-0" />
                <span className="font-semibold">Edgistify (Rynox &amp; Cramster):</span>
                <span className="px-2 py-0.5 rounded-full bg-white border border-orange-200 text-[11px] font-bold text-slate-800">
                  Total: {Number(pipeline?.edgistifyTotal || 0)}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-[11px] font-bold text-emerald-800">
                  Synced: {Number(pipeline?.edgistifySyncedTotal || 0)}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-rose-50 border border-rose-200 text-[11px] font-bold text-rose-800">
                  Failed: {Number(pipeline?.edgistifyFailedTotal || 0)}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-[11px] font-bold text-slate-700">
                  Cxl/Ret: {Number(pipeline?.edgistifyCancelledReturnedTotal || 0)}
                </span>
              </div>
              <button
                type="button"
                disabled={isExportingEdgistify}
                onClick={handleExportEdgistifySettlement}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold transition-colors disabled:opacity-50 shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{isExportingEdgistify ? "Exporting..." : "Settlement Excel"}</span>
              </button>
            </div>
          )}

          {/* Table Content */}
          {isFetching && !isLoading && (
            <div className="px-4 py-2 bg-slate-50 border-b border-slate-100 flex items-center gap-2 text-xs font-semibold text-slate-600">
              <div className="w-3.5 h-3.5 border-2 border-brand border-t-transparent rounded-full animate-spin" />
              <span>Loading orders...</span>
            </div>
          )}
          {isLoading && orders.length === 0 ? (
            <div className="py-24 text-center">
              <div className="w-8 h-8 border-4 border-brand border-t-transparent rounded-full animate-spin mx-auto mb-3"></div>
              <p className="text-sm font-semibold text-slate-500">Loading warehouse orders...</p>
            </div>
          ) : orders.length === 0 ? (
            <div className="py-24 text-center">
              <Package className="w-12 h-12 text-slate-300 mx-auto mb-3" />
              <h3 className="text-base font-bold text-slate-800">No orders found</h3>
              <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                {debouncedSearch
                  ? `No orders matching "${debouncedSearch}" in current view.`
                  : "No orders found in this fulfillment stage."}
              </p>
              {activeFilter !== "ALL" && (
                <button
                  type="button"
                  onClick={() => handleFilterChange("ALL")}
                  className="mt-4 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 transition-colors shadow-sm"
                >
                  {debouncedSearch ? `Search all orders for "${debouncedSearch}"` : "View all orders"}
                </button>
              )}
              {activeFilter === "ALL" && debouncedSearch && (
                <button
                  type="button"
                  onClick={() => setSearchInputValue("")}
                  className="mt-4 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-100 text-slate-700 text-xs font-bold hover:bg-slate-200 border border-slate-300 transition-colors"
                >
                  Clear search
                </button>
              )}
            </div>
          ) : (
            <div className={`overflow-x-auto transition-opacity duration-200 ${isPlaceholderData ? "opacity-60" : "opacity-100"}`}>
              <table className="w-full text-left border-collapse table-auto">
                <thead>
                  <tr className="bg-slate-100/70 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                    <th className="py-2.5 px-3 w-[17%]">Order &amp; Date</th>
                    <th className="py-2.5 px-3 w-[23%]">Customer &amp; Destination</th>
                    <th className="py-2.5 px-3 w-[15%]">Items</th>
                    <th className="py-2.5 px-3 w-[13%]">Amount &amp; Pay</th>
                    <th className="py-2.5 px-3 w-[18%]">Status &amp; Courier</th>
                    <th className="py-2.5 px-3 w-[14%] text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
                  {orders.map((order) => {
                    const isPendingPayment = order.orderStatus === "pending_payment" || (order as any).paymentStatus === "pending";
                    const isPaymentFailed = order.orderStatus === "failed" || (order as any).paymentStatus === "failed";
                    const isCancelled = order.orderStatus === "cancelled" || (order as any).paymentStatus === "cancelled";
                    const isRefunded = order.orderStatus === "refunded" || order.orderStatus === "returned" || (order as any).paymentStatus === "refunded";
                    const isUnsettled = isPendingPayment || isPaymentFailed || isCancelled || isRefunded;
                    const hasPendingCancelRequest = Boolean(
                      (order as any).cancellationRequest?.status === "pending" && !isCancelled && !isRefunded
                    );

                    const isNew = order.fulfillmentStatus === "NEW" && !isUnsettled;
                    const isPacked = order.fulfillmentStatus === "PACKED" && !isUnsettled;
                    const isInTransit = (order.fulfillmentStatus === "IN_TRANSIT" || order.fulfillmentStatus === "OUT_FOR_DELIVERY") && !isUnsettled;
                    const isDelivered = order.fulfillmentStatus === "DELIVERED" && !isUnsettled;
                    const isIssue = order.fulfillmentStatus === "ISSUE" && !isUnsettled;

                    const customerPhone = order.customer?.phone || "";
                    const cleanPhone = customerPhone.replace(/[^0-9]/g, "");
                    const streetAddress = [order.customer?.addressLine1, order.customer?.addressLine2].filter(Boolean).join(", ");
                    const cityStatePin = [
                      order.customer?.city,
                      order.customer?.state ? `${order.customer.state}` : "",
                      order.customer?.pincode ? `(${order.customer.pincode})` : ""
                    ].filter(Boolean).join(" ");
                    const fullAddressTooltip = [streetAddress, cityStatePin, order.customer?.country || "India"].filter(Boolean).join(", ");

                    return (
                      <tr key={order.id} className="hover:bg-slate-50/80 transition-colors">
                        
                        {/* Order & Date */}
                        <td className="py-2.5 px-3 font-medium align-top">
                          <div className="flex flex-col">
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => setSelectedQuickViewOrder(order)}
                                className="font-bold text-slate-900 hover:text-brand text-left font-mono text-xs"
                                title="Click to view full order details"
                              >
                                #{order.orderNumber}
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleCopyOrderNumber(order.orderNumber);
                                }}
                                className="text-slate-400 hover:text-slate-700 p-0.5 rounded transition-colors shrink-0"
                                title="Copy order number"
                              >
                                <Copy className="w-3 h-3" />
                              </button>
                            </div>
                            <span className="text-[10px] text-slate-400 mt-0.5">
                              {formatISTDayMonthTime(order.createdAt)}
                            </span>
                            {order.slaBreached && (
                              <span className="mt-1 inline-flex items-center gap-0.5 text-[9px] font-bold text-red-600 bg-red-50 border border-red-200 px-1 py-0.5 rounded w-fit">
                                <AlertTriangle className="w-2.5 h-2.5 shrink-0" />
                                Delayed (&gt;24h)
                              </span>
                            )}
                          </div>
                        </td>

                        {/* Customer & Destination */}
                        <td className="py-2.5 px-3 align-top">
                          <div className="flex flex-col gap-0.5 max-w-[210px]" title={fullAddressTooltip}>
                            <div className="flex items-center justify-between gap-1">
                              <span className="font-bold text-slate-900 text-xs truncate">
                                {order.customer?.fullName || "Customer"}
                              </span>
                              <div className="flex items-center gap-1 shrink-0">
                                {customerPhone && (
                                  <button
                                    type="button"
                                    onClick={() => handleWhatsApp(customerPhone, order.customer?.fullName, order.orderNumber)}
                                    title="WhatsApp customer"
                                    className="text-emerald-600 hover:text-emerald-700 p-0.5"
                                  >
                                    <MessageCircle className="w-3 h-3" />
                                  </button>
                                )}
                                {customerPhone && (
                                  <a
                                    href={`tel:${cleanPhone}`}
                                    title="Call customer"
                                    className="text-slate-400 hover:text-slate-700 p-0.5"
                                  >
                                    <Phone className="w-3 h-3" />
                                  </a>
                                )}
                              </div>
                            </div>

                            {streetAddress && (
                              <span className="text-[11px] text-slate-600 truncate leading-snug">
                                {streetAddress}
                              </span>
                            )}

                            <div className="text-[10px] text-slate-500 flex items-center gap-1 truncate font-medium">
                              <MapPin className="w-2.5 h-2.5 text-slate-400 shrink-0" />
                              <span className="truncate">
                                {order.customer?.city || "City"}
                                {order.customer?.state ? `, ${order.customer.state}` : ""}
                                {order.customer?.pincode ? ` (${order.customer.pincode})` : ""}
                              </span>
                            </div>
                          </div>
                        </td>

                        {/* Items & Quantities */}
                        <td className="py-2.5 px-3 align-top">
                          {(() => {
                            const totalUnits = (order.items || []).reduce((sum: number, i: any) => sum + (i.quantity || 1), 0) || order.itemsCount || 1;
                            const distinctCount = order.items?.length || 1;
                            return (
                              <div className="flex flex-col max-w-[150px]">
                                <button
                                  type="button"
                                  onClick={() => setSelectedQuickViewOrder(order)}
                                  className="font-bold text-slate-900 hover:text-brand text-left text-xs flex items-center gap-1"
                                  title="Click to view all items and packing quantities"
                                >
                                  <span className="px-1.5 py-0.5 rounded bg-amber-100/90 text-amber-900 font-mono text-[10px] font-black border border-amber-200 shadow-xs">
                                    {totalUnits} {totalUnits === 1 ? "unit" : "units"}
                                  </span>
                                  {distinctCount > 1 && (
                                    <span className="text-[10px] text-slate-500 font-medium">
                                      ({distinctCount} products)
                                    </span>
                                  )}
                                </button>
                                <span 
                                  className="text-[10px] text-slate-500 truncate cursor-pointer hover:text-slate-800 mt-0.5" 
                                  title={order.items?.map((i: any) => `${i.name} (Qty: ${i.quantity})`).join(", ")}
                                  onClick={() => setSelectedQuickViewOrder(order)}
                                >
                                  {order.items?.[0]?.name ? `${order.items[0].name}${order.items.length > 1 ? ` +${order.items.length - 1} more` : ""}` : "View details"}
                                </span>
                              </div>
                            );
                          })()}
                        </td>

                        {/* Amount & Payment */}
                        <td className="py-2.5 px-3 align-top">
                          <div className="flex flex-col">
                            <span className="font-mono font-bold text-xs text-slate-900">
                              {formatPrice(order.pricing?.total ?? order.totalAmount ?? 0)}
                            </span>
                            <div className="mt-0.5">
                              {isPendingPayment ? (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-amber-50 text-amber-800 border border-amber-200 w-fit" title="Customer has not completed payment yet">
                                  <Clock className="w-2.5 h-2.5 text-amber-600" />
                                  Payment Pending
                                </span>
                              ) : isPaymentFailed ? (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-rose-50 text-rose-800 border border-rose-200 w-fit" title="Payment failed or was declined">
                                  <AlertTriangle className="w-2.5 h-2.5 text-rose-600" />
                                  Failed
                                </span>
                              ) : isCancelled ? (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-slate-100 text-slate-600 border border-slate-200 w-fit">
                                  Cancelled
                                </span>
                              ) : isRefunded ? (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-slate-100 text-slate-600 border border-slate-200 w-fit">
                                  Refunded
                                </span>
                              ) : order.paymentMethod === "partial_cod" || (order as any).isPartialCod ? (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-indigo-50 text-indigo-800 border border-indigo-200 w-fit">
                                  <Banknote className="w-2.5 h-2.5" />
                                  Partial COD • Advance Paid
                                </span>
                              ) : order.paymentMethod === "cod" ? (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-amber-50 text-amber-800 border border-amber-200 w-fit">
                                  <Banknote className="w-2.5 h-2.5" />
                                  COD
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-emerald-50 text-emerald-800 border border-emerald-200 w-fit">
                                  <CreditCard className="w-2.5 h-2.5" />
                                  {((order as any).payment?.status === "paid" || order.paymentStatus === "paid") ? "Prepaid • Paid" : "Prepaid"}
                                </span>
                              )}
                            </div>
                          </div>
                        </td>

                        {/* Status & Courier Combined */}
                        <td className="py-2.5 px-3 align-top">
                          <div className="flex flex-col gap-1 items-start">
                            {isPendingPayment && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200 whitespace-nowrap">
                                <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
                                Payment Pending
                              </span>
                            )}
                            {isPaymentFailed && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-800 border border-rose-200 whitespace-nowrap">
                                <span className="w-1.5 h-1.5 rounded-full bg-rose-500"></span>
                                Payment Failed
                              </span>
                            )}
                            {isCancelled && (
                              <span
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-50 text-red-700 border border-red-200 whitespace-nowrap"
                                title={(order as any).cancelReason ? `Cancelled: ${(order as any).cancelReason}` : "Order cancelled"}
                              >
                                <XCircle className="w-3 h-3 text-red-600 shrink-0" />
                                Cancelled
                              </span>
                            )}
                            {hasPendingCancelRequest && (
                              <span
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-100 text-red-800 border border-red-300 whitespace-nowrap"
                                title={
                                  (order as any).cancellationRequest?.reason
                                    ? `Customer requested cancellation: ${(order as any).cancellationRequest.reason} — HOLD PACKING`
                                    : "Customer requested cancellation — HOLD PACKING"
                                }
                              >
                                <AlertTriangle className="w-3 h-3 text-red-600 shrink-0" />
                                Cancel Req Pending · Hold
                              </span>
                            )}
                            {isRefunded && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200 whitespace-nowrap">
                                <span className="w-1.5 h-1.5 rounded-full bg-slate-400"></span>
                                Refunded
                              </span>
                            )}
                            {isNew && (order as any).edgistify?.fulfillmentMode !== "edgistify" && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200 whitespace-nowrap">
                                <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
                                To Pack
                              </span>
                            )}
                            {isNew && (order as any).edgistify?.fulfillmentMode === "edgistify" && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-orange-50 text-orange-800 border border-orange-200 whitespace-nowrap">
                                <span className="w-1.5 h-1.5 rounded-full bg-orange-500"></span>
                                Partner Fulfilled
                              </span>
                            )}
                            {order.whatsappVerificationStatus === "confirmed" && (
                              <span
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap"
                                title="Customer confirmed this order on WhatsApp"
                              >
                                <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                                <span>WhatsApp Confirmed</span>
                              </span>
                            )}
                            {order.whatsappVerificationStatus === "cancelled" && (
                              <span
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-50 text-rose-700 border border-rose-200 whitespace-nowrap"
                                title="Customer requested order cancellation on WhatsApp"
                              >
                                <AlertTriangle className="w-3 h-3 text-rose-600 shrink-0" />
                                <span>WhatsApp Cancel Request</span>
                              </span>
                            )}
                            {order.whatsappVerificationStatus === "replied" && (
                              <span
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-cyan-50 text-cyan-700 border border-cyan-200 whitespace-nowrap"
                                title="Customer replied to WhatsApp message"
                              >
                                <MessageCircle className="w-3 h-3 text-cyan-600 shrink-0" />
                                <span>WhatsApp Replied</span>
                              </span>
                            )}
                            {(order.whatsappVerificationStatus === "sent" ||
                              (!order.whatsappVerificationStatus && Boolean(order.confirmedWaSentAt))) && (
                              <span
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-teal-50 text-teal-700 border border-teal-200 whitespace-nowrap"
                                title={
                                  order.confirmedWaSentAt
                                    ? `WhatsApp order confirmation sent on ${new Date(order.confirmedWaSentAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST`
                                    : "WhatsApp order confirmation message sent to customer"
                                }
                              >
                                <MessageCircle className="w-3 h-3 text-teal-600 shrink-0" />
                                <span>WhatsApp Confirm Your Order Message Sent</span>
                              </span>
                            )}
                            {!order.whatsappVerificationStatus &&
                              !order.confirmedWaSentAt &&
                              order.notificationIssues?.confirmed_wa?.reason && (
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border whitespace-nowrap cursor-help ${
                                    order.notificationIssues.confirmed_wa.status === "skipped"
                                      ? "bg-amber-50 text-amber-700 border-amber-200"
                                      : "bg-red-50 text-red-700 border-red-200"
                                  }`}
                                  title={order.notificationIssues.confirmed_wa.reason}
                                >
                                  <AlertTriangle className="w-3 h-3 shrink-0" />
                                  <span>
                                    {order.notificationIssues.confirmed_wa.status === "skipped"
                                      ? "WA: Skipped"
                                      : "WA: Failed"}
                                  </span>
                                </span>
                              )}
                            {isPacked && (() => {
                              const shSt = String(order.shipment?.status || "").toUpperCase();
                              const hasAwb = Boolean(order.shipment?.awb);
                              const packedLabel =
                                !hasAwb || shSt === "SHIPMENT_CREATED"
                                  ? "Sent to Courier"
                                  : shSt === "READY_TO_SHIP"
                                  ? "Ready for Pickup"
                                  : "Courier Assigned";
                              const badgeClasses =
                                !hasAwb || shSt === "SHIPMENT_CREATED"
                                  ? "bg-violet-50 text-violet-700 border-violet-200"
                                  : shSt === "READY_TO_SHIP"
                                  ? "bg-indigo-50 text-indigo-700 border-indigo-200"
                                  : "bg-sky-50 text-sky-700 border-sky-200";
                              const dotColor =
                                !hasAwb || shSt === "SHIPMENT_CREATED"
                                  ? "bg-violet-500"
                                  : shSt === "READY_TO_SHIP"
                                  ? "bg-indigo-500"
                                  : "bg-sky-500";
                              return (
                                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border whitespace-nowrap ${badgeClasses}`}>
                                  <span className={`w-1.5 h-1.5 rounded-full ${dotColor}`}></span>
                                  {packedLabel}
                                </span>
                              );
                            })()}
                            {isInTransit && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-800 border border-blue-200 whitespace-nowrap">
                                <span className="w-1.5 h-1.5 rounded-full bg-blue-500"></span>
                                {order.fulfillmentStatus === "OUT_FOR_DELIVERY" ? "Out for Delivery" : "In Transit"}
                              </span>
                            )}
                            {isDelivered && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200 whitespace-nowrap">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                                Delivered
                              </span>
                            )}
                            {isIssue && (() => {
                              const shSt = String(order.shipment?.status || "").toUpperCase();
                              const ordSt = String(order.orderStatus || "").toLowerCase();
                              const issueLabel =
                                shSt === "NDR"
                                  ? "NDR (Delivery Attempt Failed)"
                                  : shSt === "RTO_INITIATED"
                                  ? "RTO Initiated"
                                  : shSt === "RTO_IN_TRANSIT"
                                  ? "RTO In Transit"
                                  : shSt === "RTO_DELIVERED"
                                  ? "RTO Delivered"
                                  : ["FAILED", "LOST", "DAMAGED"].includes(shSt)
                                  ? `Shipment ${shSt.charAt(0) + shSt.slice(1).toLowerCase()}`
                                  : ordSt === "return_requested"
                                  ? "Exchange Requested"
                                  : ordSt === "return_approved"
                                  ? "Exchange Approved"
                                  : ordSt === "return_picked"
                                  ? "Exchange Picked Up"
                                  : ordSt
                                  ? ordSt.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
                                  : "Issue / NDR";
                              const issueDetail = order.shipment?.issueDetail;
                              const detailMessage = String(issueDetail?.message || "").trim();
                              const rawStatus = String(issueDetail?.providerState || order.shipment?.providerStatus || "").trim();
                              const displayReason =
                                detailMessage ||
                                (rawStatus && rawStatus.toUpperCase() !== shSt ? rawStatus : "");
                              const detailLocation = String(issueDetail?.location || "").trim();
                              const detailTime = issueDetail?.timestamp ? formatISTDayMonthTime(issueDetail.timestamp) : "";
                              const reasonTooltip = [
                                displayReason ? `Reason: ${displayReason}` : "",
                                detailLocation ? `Location: ${detailLocation}` : "",
                                detailTime ? `Time: ${detailTime}` : "",
                              ].filter(Boolean).join(" | ");
                              return (
                                <div className="flex flex-col gap-0.5 items-start">
                                  <span
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-800 border border-rose-200 whitespace-nowrap"
                                    title={`Order: ${ordSt || "unknown"}${shSt ? ` | Shipment: ${shSt}` : ""}${reasonTooltip ? ` | ${reasonTooltip}` : ""}`}
                                  >
                                    <span className="w-1.5 h-1.5 rounded-full bg-rose-500"></span>
                                    {issueLabel}
                                  </span>
                                  {displayReason && (
                                    <span
                                      className="text-[10px] font-medium text-rose-700/90 max-w-[200px] truncate"
                                      title={reasonTooltip || displayReason}
                                    >
                                      {displayReason}
                                    </span>
                                  )}
                                  {detailLocation && (
                                    <span
                                      className="text-[9px] text-slate-500 max-w-[200px] truncate"
                                      title={reasonTooltip || detailLocation}
                                    >
                                      {detailLocation}{detailTime ? ` · ${detailTime}` : ""}
                                    </span>
                                  )}
                                </div>
                              );
                            })()}

                            {isNew && String(order.shipment?.status || "").toUpperCase() === "CANCELLED" ? (
                              <div className="flex flex-col gap-1 mt-1">
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200 w-fit whitespace-nowrap">
                                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
                                  Prev. Shipment Cancelled
                                </span>
                                {order.shipment?.awb && (
                                  <span className="text-[10px] font-mono text-slate-400 line-through">
                                    AWB: {order.shipment.awb}
                                  </span>
                                )}
                              </div>
                            ) : order.shipment?.awb ? (() => {
                              const rawProvider = String(order.shipment.provider || "").trim();
                              const rawCourier = String(order.shipment.courierName || "").trim();
                              const courierLabel =
                                rawCourier && rawProvider && rawCourier.toLowerCase() !== rawProvider.toLowerCase()
                                  ? `${rawProvider.toUpperCase()} · ${rawCourier}`
                                  : (rawCourier || rawProvider || "Carrier").toUpperCase();
                              return (
                                <div className="flex flex-col gap-1 mt-1">
                                  <span className="text-[10px] font-bold text-slate-600 tracking-wide truncate max-w-[190px]">
                                    {courierLabel}
                                  </span>
                                  <div className="inline-flex items-center gap-1.5 w-fit bg-slate-50 border border-slate-200/90 rounded-md px-2 py-0.5">
                                    <span className="text-[10px] font-bold text-slate-400 uppercase">AWB:</span>
                                    <span className="font-mono text-[11px] font-semibold text-slate-900 select-all">
                                      {order.shipment.awb}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => handleCopyAwb(order.shipment?.awb)}
                                      className="text-slate-400 hover:text-slate-700 p-0.5 rounded transition-colors shrink-0"
                                      title="Copy AWB number"
                                    >
                                      <Copy className="w-3 h-3" />
                                    </button>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => setSelectedTrackingOrder(order)}
                                    className="text-[11px] font-semibold text-blue-600 hover:text-blue-700 inline-flex items-center gap-1 w-fit group"
                                    title="View live transit scans"
                                  >
                                    <Truck className="w-3 h-3 text-blue-500 group-hover:translate-x-0.5 transition-transform" />
                                    <span>Live Tracking</span>
                                  </button>
                                  {(order as any).edgistify?.fulfillmentMode === "mixed" && (
                                    <div className="flex flex-col gap-0.5 pt-1">
                                      <span
                                        className={`inline-flex items-center self-start gap-1 px-1.5 py-0.5 rounded border text-[10px] font-bold uppercase tracking-wider whitespace-nowrap ${
                                          (order as any).edgistify?.syncStatus === "synced"
                                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                            : (order as any).edgistify?.syncStatus === "failed"
                                              ? "bg-rose-50 text-rose-700 border-rose-200"
                                              : "bg-amber-50 text-amber-700 border-amber-200"
                                        }`}
                                        title={(order as any).edgistify?.lastError || "Mixed Order — Split Fulfillment"}
                                      >
                                        Mixed · Edgistify · {String((order as any).edgistify?.syncStatus || "pending").replace(/_/g, " ")}
                                      </span>
                                      {((order as any).edgistify?.awb || (order as any).edgistify?.externalStatus) && (
                                        <span className="text-[10px] font-semibold text-slate-600 leading-tight whitespace-nowrap">
                                          {(order as any).edgistify?.externalStatus
                                            ? String((order as any).edgistify.externalStatus).replace(/_/g, " ")
                                            : ""}
                                          {(order as any).edgistify?.externalStatus && (order as any).edgistify?.awb ? " · " : ""}
                                          {(order as any).edgistify?.awb ? `AWB: ${(order as any).edgistify.awb}` : ""}
                                        </span>
                                      )}
                                      {(order as any).edgistify?.syncStatus === "failed" && (order as any).edgistify?.lastError && (
                                        <span
                                          className="text-[10px] font-medium text-rose-700 leading-tight max-w-[260px] break-words"
                                          title={(order as any).edgistify.lastError}
                                        >
                                          {(order as any).edgistify.lastError}
                                        </span>
                                      )}
                                    </div>
                                  )}
                                </div>
                              );
                            })() : (() => {
                              const pendingShipmentId = order.shipment
                                ? String((order.shipment as any)._id || order.shipment.id || "")
                                : "";
                              const pendingProvider = order.shipment?.provider
                                ? String(order.shipment.provider).toUpperCase()
                                : "";
                              return (
                                <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                  {(order as any).edgistify?.fulfillmentMode === "edgistify" ? (
                                    <div className="flex flex-col gap-0.5">
                                      <span
                                        className={`inline-flex items-center self-start gap-1 px-1.5 py-0.5 rounded border text-[10px] font-bold uppercase tracking-wider whitespace-nowrap ${
                                          (order as any).edgistify?.syncStatus === "synced"
                                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                            : (order as any).edgistify?.syncStatus === "failed"
                                              ? "bg-rose-50 text-rose-700 border-rose-200"
                                              : "bg-orange-50 text-orange-700 border-orange-200"
                                        }`}
                                        title={(order as any).edgistify?.lastError || "Fulfilled by Edgistify (Rynox / Cramster)"}
                                      >
                                        Edgistify · {String((order as any).edgistify?.syncStatus || "pending").replace(/_/g, " ")}
                                      </span>
                                      {(order as any).edgistify?.syncStatus === "failed" && (order as any).edgistify?.lastError && (
                                        <span
                                          className="text-[10px] font-medium text-rose-700 leading-tight max-w-[260px] break-words"
                                          title={(order as any).edgistify.lastError}
                                        >
                                          {(order as any).edgistify.lastError}
                                        </span>
                                      )}
                                      {((order as any).edgistify?.awb || (order as any).edgistify?.externalStatus) && (
                                        <span className="text-[10px] font-semibold text-slate-600 leading-tight whitespace-nowrap">
                                          {(order as any).edgistify?.externalStatus
                                            ? String((order as any).edgistify.externalStatus).replace(/_/g, " ")
                                            : ""}
                                          {(order as any).edgistify?.externalStatus && (order as any).edgistify?.awb ? " · " : ""}
                                          {(order as any).edgistify?.awb ? `AWB: ${(order as any).edgistify.awb}` : ""}
                                        </span>
                                      )}
                                    </div>
                                  ) : (order as any).edgistify?.fulfillmentMode === "mixed" ? (
                                    <div className="flex flex-col gap-0.5">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <span className="inline-flex items-center gap-1 text-[10px] text-slate-500 font-semibold whitespace-nowrap">
                                          <span className="w-1.5 h-1.5 rounded-full bg-slate-400"></span>
                                          {pendingProvider ? `${pendingProvider} · No AWB` : "No AWB"}
                                        </span>
                                        <span
                                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-bold uppercase tracking-wider whitespace-nowrap ${
                                            (order as any).edgistify?.syncStatus === "synced"
                                              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                              : (order as any).edgistify?.syncStatus === "failed"
                                                ? "bg-rose-50 text-rose-700 border-rose-200"
                                                : "bg-amber-50 text-amber-700 border-amber-200"
                                          }`}
                                          title={(order as any).edgistify?.lastError || "Mixed Order — Split Fulfillment"}
                                        >
                                          Mixed · Edgistify · {String((order as any).edgistify?.syncStatus || "pending").replace(/_/g, " ")}
                                        </span>
                                      </div>
                                      {(order as any).edgistify?.syncStatus === "failed" && (order as any).edgistify?.lastError && (
                                        <span
                                          className="text-[10px] font-medium text-rose-700 leading-tight max-w-[260px] break-words"
                                          title={(order as any).edgistify.lastError}
                                        >
                                          {(order as any).edgistify.lastError}
                                        </span>
                                      )}
                                      {((order as any).edgistify?.awb || (order as any).edgistify?.externalStatus) && (
                                        <span className="text-[10px] font-semibold text-slate-600 leading-tight whitespace-nowrap">
                                          {(order as any).edgistify?.externalStatus
                                            ? String((order as any).edgistify.externalStatus).replace(/_/g, " ")
                                            : ""}
                                          {(order as any).edgistify?.externalStatus && (order as any).edgistify?.awb ? " · " : ""}
                                          {(order as any).edgistify?.awb ? `AWB: ${(order as any).edgistify.awb}` : ""}
                                        </span>
                                      )}
                                    </div>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 text-[10px] text-slate-500 font-semibold whitespace-nowrap">
                                      <span className="w-1.5 h-1.5 rounded-full bg-slate-400"></span>
                                      {pendingProvider ? `${pendingProvider} · No AWB` : "No AWB"}
                                    </span>
                                  )}
                                  {pendingShipmentId && (
                                    <button
                                      type="button"
                                      disabled={syncingShipmentId === pendingShipmentId}
                                      onClick={() => {
                                        setSyncingShipmentId(pendingShipmentId);
                                        syncTrackingMutation.mutate(pendingShipmentId, {
                                          onSuccess: (synced: any) => {
                                            const syncToastId = `shipment-live-${pendingShipmentId}`;
                                            if (String(synced?.status || "").toUpperCase() === "CANCELLED") {
                                              toast.info("Shipment was cancelled in courier dashboard. Order is ready to re-pack!", { id: syncToastId });
                                            } else if (synced?.awb) {
                                              toast.success(`AWB ${synced.awb} synced!`, { id: syncToastId });
                                            } else {
                                              toast.info(synced?.message || "AWB not assigned in courier dashboard yet.", { id: syncToastId });
                                            }
                                            refetch();
                                          },
                                          onError: (err: any) => {
                                            toast.error(err?.response?.data?.error || err?.response?.data?.message || err?.message || "Failed to sync AWB", {
                                              id: `shipment-live-${pendingShipmentId}`,
                                            });
                                          },
                                          onSettled: () => setSyncingShipmentId(null),
                                        });
                                      }}
                                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white hover:bg-blue-50 text-blue-600 border border-slate-200 hover:border-blue-200 text-[10px] font-semibold transition-all disabled:opacity-50 whitespace-nowrap shrink-0 shadow-xs"
                                      title="Sync AWB and tracking from courier dashboard"
                                    >
                                      <RefreshCw className={`w-2.5 h-2.5 ${syncingShipmentId === pendingShipmentId ? "animate-spin" : ""}`} />
                                      <span>Sync</span>
                                    </button>
                                  )}
                                </div>
                              );
                            })()}
                          </div>
                        </td>

                        {/* Quick Actions */}
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setSelectedQuickViewOrder(order)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-zinc-50 text-zinc-700 font-semibold text-xs border border-zinc-200 transition-colors"
                              title="View order details"
                            >
                              <Eye className="w-3 h-3 text-zinc-500" />
                              <span>View</span>
                            </button>

                            {isNew ? (
                              hasPendingCancelRequest ? (
                                <Link
                                  href={`/admin/orders/${order.id}`}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white font-semibold text-xs transition-colors"
                                  title="Do not pack! Customer cancellation request pending review"
                                >
                                  <AlertTriangle className="w-3 h-3" />
                                  <span>Hold · Review</span>
                                </Link>
                              ) : (order as any).edgistify?.fulfillmentMode === "edgistify" ? (
                                <button
                                  type="button"
                                  onClick={() => setFulfillOrderId(order.id)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-orange-600 hover:bg-orange-700 text-white font-semibold text-xs transition-colors"
                                  title="Fulfilled by Edgistify — click to view sync status or retry"
                                >
                                  <Package className="w-3 h-3" />
                                  <span>Edgistify</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setFulfillOrderId(order.id)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#4452F6] hover:bg-[#3745E5] text-white font-semibold text-xs transition-colors"
                                  title="Pack order and send to courier"
                                >
                                  <Package className="w-3 h-3" />
                                  <span>Pack</span>
                                </button>
                              )
                            ) : isUnsettled ? (
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-bold text-xs border cursor-not-allowed ${
                                  isCancelled
                                    ? "bg-red-50 text-red-600 border-red-200"
                                    : "bg-slate-100 text-slate-400 border-slate-200"
                                }`}
                                title={
                                  isCancelled
                                    ? "Order cancelled — do not pack or dispatch"
                                    : "Cannot pack unpaid or cancelled order"
                                }
                              >
                                <XCircle className={`w-3 h-3 ${isCancelled ? "text-red-500" : "text-slate-300"}`} />
                                <span>{isCancelled ? "Cancelled" : isRefunded ? "Refunded" : "Unpaid"}</span>
                              </span>
                            ) : order.shipment && String(order.shipment.status || "").toUpperCase() !== "CANCELLED" ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => setSelectedLabelOrder(order)}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs border border-slate-200 transition-colors"
                                  title="Print 4x6 Shipping Label"
                                >
                                  <Printer className="w-3 h-3 text-slate-500" />
                                  <span>Label</span>
                                </button>
                                {["PENDING", "SHIPMENT_CREATED", "AWB_ASSIGNED", "READY_TO_SHIP"].includes(
                                  String(order.shipment.status || "").toUpperCase()
                                ) && (() => {
                                  const shId = String((order.shipment as any)._id || order.shipment.id || "");
                                  if (!shId) return null;
                                  return (
                                    <button
                                      type="button"
                                      disabled={cancellingShipmentId === shId}
                                      onClick={() => {
                                        askConfirm({
                                          title: `Cancel Shipment for #${order.orderNumber}?`,
                                          message: "This will cancel the shipment with the courier and mark the order ready to re-pack from another warehouse.",
                                          confirmLabel: "Cancel Shipment",
                                          variant: "danger",
                                          onConfirm: async () => {
                                            setCancellingShipmentId(shId);
                                            try {
                                              await cancelShipmentMutation.mutateAsync({
                                                shipmentId: shId,
                                                reason: "Warehouse unavailable / re-routing",
                                              });
                                              toast.success("Shipment cancelled. You can now pack from another warehouse.");
                                              refetch();
                                            } catch (err: any) {
                                              const errMsg =
                                                err?.response?.data?.error ||
                                                err?.response?.data?.message ||
                                                err?.message ||
                                                "Failed to cancel shipment";
                                              toast.error(errMsg);
                                              askConfirm({
                                                title: `Force Re-route #${order.orderNumber} Locally?`,
                                                message: `Courier rejected cancellation (${errMsg}).\n\nIf you have instructed the old warehouse NOT to hand over ${order.shipment?.awb ? `AWB ${order.shipment.awb}` : "this parcel"}, click below to release this order to "To Pack" immediately so you can ship from another warehouse.\n\nNote: Order #${order.orderNumber} stays the same and the old AWB will be ignored once a new shipment is created.`,
                                                confirmLabel: "Force Re-route Locally",
                                                variant: "danger",
                                                onConfirm: async () => {
                                                  setCancellingShipmentId(shId);
                                                  try {
                                                    await cancelShipmentMutation.mutateAsync({
                                                      shipmentId: shId,
                                                      reason: "Force re-routed locally (courier Out for Pickup / rejected cancel)",
                                                      forceLocal: true,
                                                    });
                                                    toast.success(
                                                      "Order released to To Pack! Do NOT hand over the old parcel — pack from another warehouse now."
                                                    );
                                                    refetch();
                                                  } catch (forceErr: any) {
                                                    toast.error(
                                                      forceErr?.response?.data?.error ||
                                                        forceErr?.response?.data?.message ||
                                                        forceErr?.message ||
                                                        "Failed to force re-route shipment"
                                                    );
                                                  } finally {
                                                    setCancellingShipmentId(null);
                                                  }
                                                },
                                              });
                                            } finally {
                                              setCancellingShipmentId(null);
                                            }
                                          },
                                        });
                                      }}
                                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-xs border border-rose-200 transition-colors disabled:opacity-50"
                                      title="Cancel shipment and re-pack from another warehouse"
                                    >
                                      <XCircle className="w-3 h-3" />
                                      <span>{cancellingShipmentId === shId ? "..." : "Cancel"}</span>
                                    </button>
                                  );
                                })()}
                              </>
                            ) : (
                              <span
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-50 text-slate-400 font-semibold text-xs border border-slate-200 cursor-default"
                                title="No shipment created yet"
                              >
                                No AWB
                              </span>
                            )}
                          </div>
                        </td>

                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Stable Backend Pagination Bar */}
        <div className="p-4 border-t border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-600">
          <div className="flex items-center gap-3">
            <span>
              Showing{" "}
              <strong className="text-slate-900 font-bold">
                {pagination.totalCount > 0 ? (pagination.page - 1) * pagination.limit + 1 : 0}
              </strong>{" "}
              to{" "}
              <strong className="text-slate-900 font-bold">
                {Math.min(pagination.page * pagination.limit, pagination.totalCount)}
              </strong>{" "}
              of <strong className="text-slate-900 font-bold">{pagination.totalCount}</strong> orders
            </span>

            <div className="flex items-center gap-1.5 border-l border-slate-200 pl-3">
              <span className="text-slate-500">Rows:</span>
              <select
                value={limit}
                onChange={(e) => {
                  setLimit(Number(e.target.value));
                  setPage(1);
                }}
                className="bg-white border border-slate-300 rounded px-2 py-1 text-xs font-semibold focus:outline-none focus:border-brand"
              >
                <option value={15}>15</option>
                <option value={30}>30</option>
                <option value={50}>50</option>
              </select>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={pagination.page <= 1 || isFetching}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:pointer-events-none font-semibold text-slate-700 shadow-sm transition-colors"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Previous</span>
            </button>
            <span className="font-bold text-slate-800 px-2">
              Page {pagination.page} of {pagination.totalPages}
            </span>
            <button
              onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
              disabled={pagination.page >= pagination.totalPages || isFetching}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:pointer-events-none font-semibold text-slate-700 shadow-sm transition-colors"
            >
              <span>Next</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

      </div>

      {/* Quick View Modal */}
      {selectedQuickViewOrder && (
        <OrderQuickViewModal
          order={selectedQuickViewOrder}
          onClose={() => setSelectedQuickViewOrder(null)}
          hideFinancials={false}
        />
      )}

      {/* Fulfillment Drawer Modal */}
      {fulfillOrderId && (
        <OrderFulfillmentPanel
          orderId={fulfillOrderId}
          onClose={() => {
            setFulfillOrderId(null);
            refetch();
          }}
        />
      )}

      {/* 4x6 Direct Thermal Shipping Label Modal */}
      {selectedLabelOrder && (
        <ShippingLabelModal
          order={selectedLabelOrder}
          onClose={() => setSelectedLabelOrder(null)}
        />
      )}

      {/* Live Carrier Tracking Modal */}
      {selectedTrackingOrder && (
        <AdminTrackingModal
          order={selectedTrackingOrder}
          onClose={() => setSelectedTrackingOrder(null)}
        />
      )}

      <ConfirmModal
        state={confirmState}
        isLoading={isConfirmLoading}
        onClose={closeConfirm}
        onConfirm={handleConfirm}
      />

    </div>
  );
}
