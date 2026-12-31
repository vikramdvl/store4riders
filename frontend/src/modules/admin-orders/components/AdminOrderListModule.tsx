"use client";

import React, { useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { formatPrice, formatOrderStreetAddress, formatFullOrderAddress, formatIndianStateName } from "@store4riders/shared-utils";
import { useAdminOrders, useAdminOrderCounts, exportAdminSalesCsv, exportAdminCancelledFailedCsv, useImportSnapmintOrders } from "@/core/hooks/useAdminOrders";
import { format } from "date-fns";
import { formatISTDate, formatISTTime } from "@/core/utils/istDate";
import { 
  MagnifyingGlassIcon, 
  ArrowTopRightOnSquareIcon,
  PhoneIcon,
  ChatBubbleLeftRightIcon,
  DocumentDuplicateIcon,
  ArrowDownTrayIcon,
  ArrowUpTrayIcon,
  XMarkIcon,
  CalendarDaysIcon
} from "@heroicons/react/24/outline";
import { toast } from "sonner";
import { OrdersNavTabs } from "./OrdersNavTabs";
import { OrdersPaginationJump } from "./OrdersPaginationJump";
import { OrderQuickViewModal } from "./OrderQuickViewModal";

export const AdminOrderListModule = () => {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlSearch = searchParams.get("search") || "";
  const urlUserId = searchParams.get("userId") || "";
  const urlCustomer = searchParams.get("customer") || "";
  const urlStatus = searchParams.get("status") || "";

  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(15);
  const [search, setSearch] = useState(urlSearch);
  const [debouncedSearch, setDebouncedSearch] = useState(urlSearch.trim());
  const [userIdFilter, setUserIdFilter] = useState(urlUserId);
  const [customerLabel, setCustomerLabel] = useState(urlCustomer);
  const [statusFilter, setStatusFilter] = useState(urlStatus);
  const [paymentFilter, setPaymentFilter] = useState(""); // "", "prepaid", "cod"
  const [selectedQuickViewOrder, setSelectedQuickViewOrder] = useState<any | null>(null);
  const [showExportModal, setShowExportModal] = useState(false);
  const [exportFromDate, setExportFromDate] = useState("");
  const [exportToDate, setExportToDate] = useState("");
  const [exportStatus, setExportStatus] = useState<"delivered" | "active_sales" | "all_placed" | "cancelled" | "failed">("delivered");
  const [exportPaymentMethod, setExportPaymentMethod] = useState<"" | "prepaid" | "cod">("");
  const [exportFormat, setExportFormat] = useState<"xlsx" | "csv">("xlsx");
  const [exportDatePreset, setExportDatePreset] = useState<"1d" | "7d" | "15d" | "30d" | "prev_month" | "1y" | "all" | "custom">("1d");
  const [isExportingCsv, setIsExportingCsv] = useState(false);
  const [showSnapmintImportModal, setShowSnapmintImportModal] = useState(false);
  const [snapmintFile, setSnapmintFile] = useState<File | null>(null);
  const importSnapmintMutation = useImportSnapmintOrders();

  const { data: orderCounts } = useAdminOrderCounts();
  const earliestSaleDate = orderCounts?.earliestOrderDate || "";
  const todayStr = format(new Date(), "yyyy-MM-dd");

  const applyExportDatePreset = (preset: "1d" | "7d" | "15d" | "30d" | "prev_month" | "1y" | "all") => {
    setExportDatePreset(preset);
    const now = new Date();
    const toYmd = (d: Date) => format(d, "yyyy-MM-dd");
    const clampFrom = (dStr: string) => (earliestSaleDate && dStr < earliestSaleDate ? earliestSaleDate : dStr);

    if (preset === "all") {
      setExportFromDate(earliestSaleDate || "");
      setExportToDate(todayStr);
      return;
    }
    if (preset === "prev_month") {
      const firstOfPrev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const lastOfPrev = new Date(now.getFullYear(), now.getMonth(), 0);
      setExportFromDate(clampFrom(toYmd(firstOfPrev)));
      setExportToDate(toYmd(lastOfPrev));
      return;
    }
    const daysMap: Record<"1d" | "7d" | "15d" | "30d" | "1y", number> = {
      "1d": 1,
      "7d": 7,
      "15d": 15,
      "30d": 30,
      "1y": 365,
    };
    const from = new Date(now);
    from.setDate(from.getDate() - (daysMap[preset] - 1));
    setExportFromDate(clampFrom(toYmd(from)));
    setExportToDate(todayStr);
  };

  React.useEffect(() => {
    if (showExportModal) {
      if (!exportFromDate && !exportToDate) {
        applyExportDatePreset("1d");
      }
      if (statusFilter === "cancelled") {
        setExportStatus("cancelled");
        setExportFormat("csv");
      }
    }
  }, [showExportModal, earliestSaleDate, statusFilter]);

  React.useEffect(() => {
    setUserIdFilter(urlUserId);
    setCustomerLabel(urlCustomer);
    setSearch(urlSearch);
    setDebouncedSearch(urlSearch.trim());
    setStatusFilter(urlStatus);
    setPage(1);
  }, [urlUserId, urlCustomer, urlSearch, urlStatus]);

  React.useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(handler);
  }, [search]);

  const handleClearCustomerFilter = () => {
    setUserIdFilter("");
    setCustomerLabel("");
    setPage(1);
    const nextParams = new URLSearchParams(searchParams.toString());
    nextParams.delete("userId");
    nextParams.delete("customer");
    const qs = nextParams.toString();
    router.replace(qs ? `/admin/orders?${qs}` : "/admin/orders");
  };

  const { data, isLoading, isFetching } = useAdminOrders({
    page,
    limit,
    search: debouncedSearch || undefined,
    userId: userIdFilter || undefined,
    status: statusFilter || undefined,
    paymentMethod: paymentFilter || undefined,
  });

  const orders = data?.items || [];
  const totalCount = data?.totalCount || 0;
  const totalPages = Math.max(1, data?.totalPages || Math.ceil(totalCount / limit));

  const getStatusColor = (status: string) => {
    switch (status) {
      case "delivered": return "bg-green-100 text-green-800 border-green-200";
      case "cancelled": case "failed": case "refunded": return "bg-red-100 text-red-800 border-red-200";
      case "shipped": return "bg-blue-100 text-blue-800 border-blue-200";
      case "packed": return "bg-indigo-100 text-indigo-800 border-indigo-200";
      case "processing": return "bg-amber-100 text-amber-800 border-amber-200";
      case "return_requested": return "bg-orange-100 text-orange-800 border-orange-200";
      case "return_approved": return "bg-purple-100 text-purple-800 border-purple-200";
      default: return "bg-neutral-100 text-neutral-800 border-neutral-200";
    }
  };

  const getStatusLabel = (status: string) => {
    switch (status) {
      case "return_requested": return "Exchange Requested";
      case "return_approved": return "Exchange Approved";
      case "return_picked": return "Exchange Picked Up";
      case "returned": return "Exchange Completed";
      default: return status.replace(/_/g, " ");
    }
  };

  const getPaymentStatusDisplay = (order: any) => {
    const status = String(order.status || "").toLowerCase();
    const method = String(order.paymentMethod || "").toLowerCase();
    const isCod = method === "cod";

    if (status === "failed") {
      return {
        label: "FAILED (UNCAPTURED)",
        className: "text-red-700 font-black",
      };
    }
    if (status === "pending_payment") {
      return {
        label: "PENDING / DROPPED",
        className: "text-amber-700 font-bold",
      };
    }
    if (status === "refunded") {
      return {
        label: "REFUNDED",
        className: "text-purple-700 font-bold",
      };
    }
    if (status === "cancelled") {
      const hasOnlineFunds = !isCod || (order.pricing?.codPartialPaymentAmount || 0) > 0;
      return {
        label: hasOnlineFunds ? "CANCELLED (REVIEW REFUND)" : "CANCELLED",
        className: hasOnlineFunds ? "text-amber-700 font-bold" : "text-neutral-500 font-medium",
      };
    }
    if (isCod) {
      if (status === "delivered") {
        return {
          label: "COLLECTED (COD)",
          className: "text-emerald-700 font-bold",
        };
      }
      const hasAdvance = (order.pricing?.codPartialPaymentAmount || 0) > 0;
      return {
        label: hasAdvance ? "PARTIAL ADVANCE PAID" : "DUE ON DELIVERY",
        className: "text-amber-800 font-bold",
      };
    }
    return {
      label: `PAID (${(order.paymentMethod || "ONLINE").toUpperCase()})`,
      className: "text-emerald-700 font-bold",
    };
  };

  const handleWhatsAppShare = (order: any) => {
    const rawPhone = order.shippingAddress?.phone || "";
    const cleanPhone = rawPhone.replace(/[^0-9]/g, "");
    const formattedPhone = cleanPhone.startsWith("91") ? cleanPhone : `91${cleanPhone}`;
    const customerName = order.shippingAddress?.fullName || "Rider";
    const orderNum = order.orderNumber || order.id || order._id;
    const total = formatPrice(order.pricing?.total || 0);

    let msg = "";
    if (order.status === "failed" || order.status === "pending_payment") {
      msg = `*Store4Riders — Order Assistance*\n`;
      msg += `Hello *${customerName}*,\n`;
      msg += `We noticed you attempted to place order *#${orderNum}* for ${total}, but payment was not completed at the gateway.\n\n`;
      msg += `Would you like us to assist you with completing the payment? Let us know if you need any help!\n`;
      msg += `— Team Store4Riders`;
    } else {
      msg = `*Store4Riders — Order Update*\n`;
      msg += `Hello *${customerName}*,\n`;
      msg += `Your order *#${orderNum}* for ${total} is currently *${getStatusLabel(order.status).toUpperCase()}*.\n\n`;
      msg += `Thank you for shopping with Store4Riders! Let us know if you need any assistance.`;
    }

    const url = `https://wa.me/${formattedPhone}?text=${encodeURIComponent(msg)}`;
    window.open(url, "_blank");
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl font-black text-neutral-900 uppercase flex items-center gap-2">
            <span>Orders Management</span>
            <span className="text-xs bg-neutral-100 text-neutral-700 px-2.5 py-0.5 rounded-full font-mono font-bold">
              {totalCount} Total
            </span>
          </h1>
          <p className="text-sm text-neutral-500 mt-1">
            Manage placed customer orders (Prepaid via CCAvenue / PayU / Snapmint & Cash on Delivery)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowSnapmintImportModal(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-white border border-neutral-300 hover:border-brand hover:text-brand text-neutral-800 text-xs font-bold uppercase tracking-wider rounded-lg shadow-sm transition-colors"
          >
            <ArrowUpTrayIcon className="w-4 h-4" />
            <span>Upload Snapmint Orders</span>
          </button>

          <button
            type="button"
            onClick={() => setShowExportModal(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-neutral-900 hover:bg-brand text-white text-xs font-bold uppercase tracking-wider rounded-lg shadow-sm transition-colors"
          >
            <ArrowDownTrayIcon className="w-4 h-4" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Navigation Tabs */}
      <OrdersNavTabs />

      {/* Pending Cancellation Requests Alert */}
      {Boolean(orderCounts?.cancelRequestCount && orderCounts.cancelRequestCount > 0) &&
        statusFilter !== "cancel_requested" && (
        <div className="bg-red-50 border border-red-200 rounded-lg px-4 py-3 flex items-center justify-between gap-3">
          <div className="text-xs sm:text-sm text-red-900">
            <span className="font-black uppercase tracking-wide">Action Needed:</span>{" "}
            <span>
              {orderCounts?.cancelRequestCount} customer cancellation{" "}
              {orderCounts?.cancelRequestCount === 1 ? "request is" : "requests are"} awaiting approval or rejection.
            </span>
          </div>
          <Link
            href="/admin/orders?status=cancel_requested"
            className="shrink-0 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold uppercase tracking-wider transition-colors"
          >
            Review Now
          </Link>
        </div>
      )}

      {/* Active Customer Filter Banner */}
      {userIdFilter && (
        <div className="bg-brand/5 border border-brand/20 rounded-lg px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm text-neutral-800">
            <span className="font-semibold text-brand">Customer Filter:</span>
            <span>
              Showing orders for{" "}
              <strong className="font-bold text-neutral-900">
                {customerLabel || userIdFilter}
              </strong>
            </span>
          </div>
          <button
            type="button"
            onClick={handleClearCustomerFilter}
            className="inline-flex items-center gap-1 text-xs font-bold uppercase tracking-wider text-brand hover:text-neutral-900 px-2.5 py-1 rounded border border-brand/30 bg-white hover:bg-neutral-50 transition-colors shrink-0"
          >
            <XMarkIcon className="w-3.5 h-3.5" />
            <span>View All Orders</span>
          </button>
        </div>
      )}

      {/* Filters & Search */}
      <div className="bg-white p-4 border border-neutral-200 rounded-lg flex flex-col md:flex-row gap-4 items-stretch md:items-center justify-between">
        <div className="relative w-full md:w-80">
          <MagnifyingGlassIcon className="w-5 h-5 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
          <input
            type="text"
            placeholder="Search order #, customer, phone..."
            className="w-full pl-10 pr-8 py-2 border border-neutral-300 rounded text-sm focus:outline-none focus:border-brand"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
          {search && (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setPage(1);
              }}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700 text-xs font-bold"
            >
              ✕
            </button>
          )}
        </div>

        {/* Payment Mode Pills */}
        <div className="flex items-center gap-2 overflow-x-auto">
          {[
            { label: "All Payments", value: "" },
            { label: "Prepaid (Paid)", value: "prepaid" },
            { label: "Cash on Delivery (COD)", value: "cod" },
          ].map((pill) => (
            <button
              key={pill.value}
              onClick={() => {
                setPaymentFilter(pill.value);
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded-full text-xs font-bold uppercase tracking-wider whitespace-nowrap transition-colors ${
                paymentFilter === pill.value
                  ? "bg-neutral-900 text-white"
                  : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200"
              }`}
            >
              {pill.label}
            </button>
          ))}
        </div>
        
        {/* Status Dropdown */}
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="w-full md:w-auto px-4 py-2 border border-neutral-300 rounded text-sm focus:outline-none focus:border-brand font-bold uppercase text-neutral-700 bg-white"
        >
          <option value="">All Statuses</option>
          <option value="cancel_requested">Cancel Requests (Pending)</option>
          <option value="confirmed">Confirmed</option>
          <option value="processing">Processing (New)</option>
          <option value="packed">Packed</option>
          <option value="shipped">Shipped</option>
          <option value="delivered">Delivered</option>
          <option value="cancelled">Cancelled</option>
          <option value="refunded">Refunded</option>
        </select>
      </div>

      {/* Table */}
      <div className="bg-white border border-neutral-200 rounded-lg overflow-hidden shadow-sm min-h-[580px] flex flex-col justify-between">
        <div className={`overflow-x-auto transition-opacity duration-200 ${isFetching ? "opacity-60" : "opacity-100"}`}>
          <table className="w-full text-left text-sm table-auto">
            <thead className="bg-neutral-50 border-b border-neutral-200 text-neutral-500 uppercase tracking-wider text-xs font-bold">
              <tr>
                <th className="px-4 py-3.5 w-[18%]">Order ID</th>
                <th className="px-4 py-3.5 w-[12%]">Date</th>
                <th className="px-4 py-3.5 w-[25%]">Customer</th>
                <th className="px-4 py-3.5 w-[17%]">Payment</th>
                <th className="px-4 py-3.5 w-[10%]">Total</th>
                <th className="px-4 py-3.5 w-[10%]">Status</th>
                <th className="px-4 py-3.5 w-[8%] text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {isLoading && orders.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-neutral-500">
                    <div className="flex flex-col items-center gap-2">
                      <div className="w-6 h-6 border-2 border-brand border-t-transparent rounded-full animate-spin" />
                      Loading Orders...
                    </div>
                  </td>
                </tr>
              ) : orders.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-neutral-500 font-medium">
                    {debouncedSearch ? (
                      <div className="flex flex-col items-center gap-2">
                        <span>No orders found matching &ldquo;{debouncedSearch}&rdquo;.</span>
                        <button
                          type="button"
                          onClick={() => {
                            setSearch("");
                            setPage(1);
                          }}
                          className="text-xs font-bold text-brand hover:underline"
                        >
                          Clear search
                        </button>
                      </div>
                    ) : userIdFilter ? (
                      <div className="flex flex-col items-center gap-2">
                        <span>No orders found for customer &ldquo;{customerLabel || userIdFilter}&rdquo;.</span>
                        <button
                          type="button"
                          onClick={handleClearCustomerFilter}
                          className="text-xs font-bold text-brand hover:underline"
                        >
                          View all orders
                        </button>
                      </div>
                    ) : (
                      "No placed orders found matching your criteria."
                    )}
                  </td>
                </tr>
              ) : (
                orders.map((order: any) => {
                  const customerPhone = order.shippingAddress?.phone || "";
                  const cleanPhone = customerPhone.replace(/[^0-9]/g, "");

                  return (
                    <tr key={order.id || order._id} className="hover:bg-neutral-50 transition-colors">
                      <td className="px-4 py-3.5 font-mono font-bold text-neutral-900 truncate">
                        <div className="flex items-center gap-1.5">
                          <button 
                            type="button"
                            onClick={() => setSelectedQuickViewOrder(order)}
                            className="hover:text-brand transition-colors font-bold text-left truncate"
                            title="Click to Quick View Order"
                          >
                            <span className="truncate">#{order.orderNumber || order.id || order._id}</span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              const num = order.orderNumber || order.id || order._id;
                              if (num) {
                                navigator.clipboard.writeText(String(num));
                                toast.success(`Order #${num} copied!`);
                              }
                            }}
                            className="text-neutral-400 hover:text-neutral-800 p-0.5 rounded transition-colors shrink-0"
                            title="Copy order number"
                          >
                            <DocumentDuplicateIcon className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-neutral-600">
                        <div className="text-xs font-medium text-neutral-900">
                          {formatISTDate(order.createdAt)}
                        </div>
                        <div className="text-[10px] text-neutral-400 font-mono">
                          {formatISTTime(order.createdAt)}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <div className="font-bold text-neutral-900 truncate">{order.shippingAddress?.fullName}</div>
                        {(() => {
                          const streetLine = formatOrderStreetAddress(order.shippingAddress);
                          const displayState = formatIndianStateName(order.shippingAddress?.state);
                          const tooltipText = formatFullOrderAddress(order.shippingAddress);
                          return (
                            <>
                              {streetLine && (
                                <div 
                                  className="text-xs text-neutral-700 truncate font-medium max-w-[200px]"
                                  title={tooltipText}
                                >
                                  {streetLine}
                                </div>
                              )}
                              <div 
                                className="text-xs text-neutral-500 truncate max-w-[200px]"
                                title={tooltipText}
                              >
                                {[
                                  [order.shippingAddress?.city, displayState]
                                    .map((part) => String(part || "").trim())
                                    .filter(Boolean)
                                    .join(", "),
                                  order.shippingAddress?.pincode ? `(${String(order.shippingAddress.pincode).trim()})` : "",
                                ]
                                  .filter(Boolean)
                                  .join(" ")}
                              </div>
                            </>
                          );
                        })()}
                        {customerPhone && (
                          <div className="flex items-center gap-2 mt-0.5">
                            <span className="text-[11px] text-neutral-500 font-mono">{customerPhone}</span>
                            <button
                              type="button"
                              onClick={() => handleWhatsAppShare(order)}
                              title="Update customer via WhatsApp"
                              className="text-emerald-600 hover:text-emerald-700 p-0.5"
                            >
                              <ChatBubbleLeftRightIcon className="w-3.5 h-3.5" />
                            </button>
                            <a
                              href={`tel:${cleanPhone}`}
                              title="Call customer"
                              className="text-neutral-500 hover:text-neutral-800 p-0.5"
                            >
                              <PhoneIcon className="w-3.5 h-3.5" />
                            </a>
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <div className="flex flex-col">
                          <span className="font-bold text-neutral-900 uppercase text-xs">
                            {order.paymentMethod === 'cod' ? 'Cash on Delivery (COD)' : 'Prepaid'}
                          </span>
                          {(() => {
                            const paymentInfo = getPaymentStatusDisplay(order);
                            return (
                              <span className={`text-[10px] uppercase font-bold tracking-wider mt-0.5 ${paymentInfo.className}`}>
                                {paymentInfo.label}
                              </span>
                            );
                          })()}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 font-bold text-neutral-900 font-mono">
                        {formatPrice(order.pricing?.total || 0)}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap min-w-[165px]">
                        <div className="flex flex-col items-start gap-1">
                          <span className={`inline-block px-2.5 py-1 rounded-full text-xs font-bold uppercase border whitespace-nowrap ${getStatusColor(order.status)}`}>
                            {getStatusLabel(order.status)}
                          </span>
                          {order.cancellationRequest?.status === "pending" &&
                            !["cancelled", "refunded"].includes(String(order.status || "").toLowerCase()) && (
                            <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-red-100 text-red-800 border border-red-200 whitespace-nowrap">
                              Cancel Req Pending
                            </span>
                          )}
                          {(order as any).whatsappVerificationStatus === "confirmed" && (
                            <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-emerald-100 text-emerald-800 border border-emerald-200 whitespace-nowrap">
                              WA: Confirmed
                            </span>
                          )}
                          {(order as any).whatsappVerificationStatus === "cancelled" && (
                            <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-red-100 text-red-800 border border-red-200 whitespace-nowrap">
                              WA: Cancel Req
                            </span>
                          )}
                          {(order as any).whatsappVerificationStatus === "replied" && (
                            <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-blue-100 text-blue-800 border border-blue-200 whitespace-nowrap">
                              WA: Replied
                            </span>
                          )}
                          {((order as any).whatsappVerificationStatus === "sent" ||
                            (!(order as any).whatsappVerificationStatus && Boolean((order as any).confirmedWaSentAt))) && (
                            <span
                              className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-amber-100 text-amber-800 border border-amber-200 whitespace-nowrap"
                              title={
                                (order as any).confirmedWaSentAt
                                  ? `Sent on ${new Date((order as any).confirmedWaSentAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST`
                                  : undefined
                              }
                            >
                              WA: Sent
                            </span>
                          )}
                          {!(order as any).whatsappVerificationStatus &&
                            !(order as any).confirmedWaSentAt &&
                            (order as any).notificationIssues?.confirmed_wa?.reason && (
                              <span
                                className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border whitespace-nowrap cursor-help ${
                                  (order as any).notificationIssues.confirmed_wa.status === "skipped"
                                    ? "bg-amber-50 text-amber-700 border-amber-200"
                                    : "bg-red-50 text-red-700 border-red-200"
                                }`}
                                title={(order as any).notificationIssues.confirmed_wa.reason}
                              >
                                {(order as any).notificationIssues.confirmed_wa.status === "skipped"
                                  ? "WA: Skipped"
                                  : "WA: Failed"}
                              </span>
                            )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <button
                          type="button"
                          onClick={() => setSelectedQuickViewOrder(order)}
                          className="px-3.5 py-1.5 bg-neutral-900 text-white rounded text-xs font-bold uppercase hover:bg-brand transition-colors shadow-sm"
                        >
                          View
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Backend Pagination Bar */}
        <div className="p-4 border-t border-neutral-200 bg-neutral-50/70 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-neutral-600">
          <div className="flex items-center gap-3">
            <span>
              Showing{" "}
              <strong className="text-neutral-900 font-bold">
                {totalCount > 0 ? (page - 1) * limit + 1 : 0}
              </strong>{" "}
              to{" "}
              <strong className="text-neutral-900 font-bold">
                {Math.min(page * limit, totalCount)}
              </strong>{" "}
              of <strong className="text-neutral-900 font-bold">{totalCount}</strong> orders
            </span>

            <div className="flex items-center gap-1.5 border-l border-neutral-200 pl-3">
              <span className="text-neutral-500">Rows:</span>
              <select
                value={limit}
                onChange={(e) => {
                  setLimit(Number(e.target.value));
                  setPage(1);
                }}
                className="bg-white border border-neutral-300 rounded px-2 py-1 text-xs font-semibold focus:outline-none focus:border-brand"
              >
                <option value={15}>15</option>
                <option value={30}>30</option>
                <option value={50}>50</option>
              </select>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1 || isFetching}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1.5 border border-neutral-300 bg-white rounded-lg text-xs font-bold uppercase disabled:opacity-40 disabled:pointer-events-none hover:bg-neutral-50 text-neutral-700 shadow-xs transition-colors"
            >
              Previous
            </button>
            <OrdersPaginationJump
              page={page}
              totalPages={totalPages}
              disabled={isFetching}
              onPageChange={setPage}
            />
            <button
              type="button"
              disabled={page >= totalPages || isFetching}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-3 py-1.5 border border-neutral-300 bg-white rounded-lg text-xs font-bold uppercase disabled:opacity-40 disabled:pointer-events-none hover:bg-neutral-50 text-neutral-700 shadow-xs transition-colors"
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {/* Quick View Modal */}
      {selectedQuickViewOrder && (
        <OrderQuickViewModal
          order={selectedQuickViewOrder}
          onClose={() => setSelectedQuickViewOrder(null)}
        />
      )}

      {/* Tally Sales Invoice CSV Export Modal */}
      {showExportModal &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] bg-neutral-950/55 backdrop-blur-[2px] flex items-center justify-center p-4"
            onClick={() => !isExportingCsv && setShowExportModal(false)}
          >
            <div
              className="bg-white rounded-xl border border-neutral-200 shadow-2xl w-full max-w-lg overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Clean Enterprise Header */}
              <div className="px-6 py-4 border-b border-neutral-200 flex items-center justify-between bg-white">
                <div>
                  <h2 className="text-base font-bold text-neutral-900 tracking-tight">
                    Export Sales Invoices
                  </h2>
                  <p className="text-xs text-neutral-500 mt-0.5">
                    Download Tally-compatible sales register with GST split
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isExportingCsv}
                  onClick={() => setShowExportModal(false)}
                  className="p-1.5 text-neutral-400 hover:text-neutral-700 hover:bg-neutral-100 rounded-lg transition-colors"
                >
                  <XMarkIcon className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 space-y-5 text-xs">
                {/* Date Range Section */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <label className="font-semibold text-neutral-800 flex items-center gap-1.5">
                      <CalendarDaysIcon className="w-4 h-4 text-neutral-500" />
                      <span>Date Range</span>
                    </label>
                    <span className="text-[11px] text-neutral-500 font-mono">
                      {exportDatePreset === "all"
                        ? earliestSaleDate
                          ? `All (${format(new Date(earliestSaleDate), "dd MMM yyyy")} – Today)`
                          : "All available orders"
                        : `${exportFromDate ? format(new Date(exportFromDate), "dd MMM yyyy") : "Start"} – ${
                            exportToDate ? format(new Date(exportToDate), "dd MMM yyyy") : "Today"
                          }`}
                    </span>
                  </div>

                  {/* Single-row Compact Presets */}
                  <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
                    {[
                      { id: "1d", label: "1 Day" },
                      { id: "7d", label: "7 Days" },
                      { id: "15d", label: "15 Days" },
                      { id: "30d", label: "1 Month" },
                      { id: "prev_month", label: "Prev Month" },
                      { id: "1y", label: "1 Year" },
                      { id: "all", label: "All Time" },
                    ].map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => applyExportDatePreset(p.id as any)}
                        className={`px-2 py-1.5 rounded-md text-[11px] font-semibold transition-colors border text-center ${
                          exportDatePreset === p.id
                            ? "bg-brand text-white border-brand shadow-xs"
                            : "bg-white text-neutral-700 border-neutral-300 hover:bg-neutral-50"
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>

                  {/* From / To Inputs */}
                  <div className="grid grid-cols-2 gap-3 pt-0.5">
                    <div>
                      <label className="block font-medium text-neutral-600 text-[11px] mb-1">
                        From
                      </label>
                      <input
                        type="date"
                        min={earliestSaleDate || undefined}
                        max={exportToDate || todayStr}
                        value={exportFromDate}
                        onChange={(e) => {
                          setExportDatePreset("custom");
                          const val = e.target.value;
                          if (earliestSaleDate && val && val < earliestSaleDate) {
                            setExportFromDate(earliestSaleDate);
                          } else {
                            setExportFromDate(val);
                          }
                        }}
                        className="w-full px-3 py-2 border border-neutral-300 rounded-lg text-xs font-medium text-neutral-900 bg-white focus:outline-none focus:border-neutral-900"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-neutral-600 text-[11px] mb-1">
                        To
                      </label>
                      <input
                        type="date"
                        min={exportFromDate || earliestSaleDate || undefined}
                        max={todayStr}
                        value={exportToDate}
                        onChange={(e) => {
                          setExportDatePreset("custom");
                          setExportToDate(e.target.value);
                        }}
                        className="w-full px-3 py-2 border border-neutral-300 rounded-lg text-xs font-medium text-neutral-900 bg-white focus:outline-none focus:border-neutral-900"
                      />
                    </div>
                  </div>
                </div>

                {/* Sales Scope */}
                <div className="space-y-2">
                  <label className="block font-semibold text-neutral-800">
                    Sales Scope
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setExportStatus("delivered")}
                      className={`p-3 rounded-lg border text-left transition-all flex items-start gap-2.5 ${
                        exportStatus === "delivered"
                          ? "border-brand bg-red-50/40 ring-1 ring-brand"
                          : "border-neutral-200 hover:border-neutral-300 bg-white"
                      }`}
                    >
                      <span
                        className={`mt-0.5 w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                          exportStatus === "delivered"
                            ? "border-brand bg-brand"
                            : "border-neutral-300 bg-white"
                        }`}
                      >
                        {exportStatus === "delivered" && (
                          <span className="w-1.5 h-1.5 rounded-full bg-white" />
                        )}
                      </span>
                      <div>
                        <span className="block font-semibold text-neutral-900 text-xs">
                          Delivered &amp; Settled
                        </span>
                        <span className="block text-[11px] text-neutral-500 mt-0.5 leading-snug">
                          Delivered orders with full payment received (excludes RTO and cancelled).
                        </span>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setExportStatus("active_sales")}
                      className={`p-3 rounded-lg border text-left transition-all flex items-start gap-2.5 ${
                        exportStatus === "active_sales"
                          ? "border-brand bg-red-50/40 ring-1 ring-brand"
                          : "border-neutral-200 hover:border-neutral-300 bg-white"
                      }`}
                    >
                      <span
                        className={`mt-0.5 w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                          exportStatus === "active_sales"
                            ? "border-brand bg-brand"
                            : "border-neutral-300 bg-white"
                        }`}
                      >
                        {exportStatus === "active_sales" && (
                          <span className="w-1.5 h-1.5 rounded-full bg-white" />
                        )}
                      </span>
                      <div>
                        <span className="block font-semibold text-neutral-900 text-xs">
                          All Active Sales
                        </span>
                        <span className="block text-[11px] text-neutral-500 mt-0.5 leading-snug">
                          Confirmed, packed, shipped &amp; delivered orders (invoice-date GST basis).
                        </span>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setExportStatus("cancelled");
                        setExportFormat("csv");
                      }}
                      className={`p-3 rounded-lg border text-left transition-all flex items-start gap-2.5 ${
                        exportStatus === "cancelled"
                          ? "border-brand bg-red-50/40 ring-1 ring-brand"
                          : "border-neutral-200 hover:border-neutral-300 bg-white"
                      }`}
                    >
                      <span
                        className={`mt-0.5 w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                          exportStatus === "cancelled"
                            ? "border-brand bg-brand"
                            : "border-neutral-300 bg-white"
                        }`}
                      >
                        {exportStatus === "cancelled" && (
                          <span className="w-1.5 h-1.5 rounded-full bg-white" />
                        )}
                      </span>
                      <div>
                        <span className="block font-semibold text-neutral-900 text-xs">
                          Cancelled Orders
                        </span>
                        <span className="block text-[11px] text-neutral-500 mt-0.5 leading-snug">
                          Approved &amp; staff-cancelled orders with reason &amp; date (CSV).
                        </span>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setExportStatus("failed");
                        setExportFormat("csv");
                      }}
                      className={`p-3 rounded-lg border text-left transition-all flex items-start gap-2.5 ${
                        exportStatus === "failed"
                          ? "border-brand bg-red-50/40 ring-1 ring-brand"
                          : "border-neutral-200 hover:border-neutral-300 bg-white"
                      }`}
                    >
                      <span
                        className={`mt-0.5 w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                          exportStatus === "failed"
                            ? "border-brand bg-brand"
                            : "border-neutral-300 bg-white"
                        }`}
                      >
                        {exportStatus === "failed" && (
                          <span className="w-1.5 h-1.5 rounded-full bg-white" />
                        )}
                      </span>
                      <div>
                        <span className="block font-semibold text-neutral-900 text-xs">
                          Failed / Pending Payments
                        </span>
                        <span className="block text-[11px] text-neutral-500 mt-0.5 leading-snug">
                          Gateway declines, back-click drop-offs &amp; abandoned checkouts (CSV).
                        </span>
                      </div>
                    </button>
                  </div>
                </div>

                {/* Payment Method & File Format */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="block font-semibold text-neutral-800">
                      Payment Method
                    </label>
                    <div className="grid grid-cols-3 p-1 bg-neutral-100 rounded-lg border border-neutral-200 gap-1">
                      {[
                        { value: "", label: "All" },
                        { value: "prepaid", label: "Prepaid" },
                        { value: "cod", label: "COD" },
                      ].map((pm) => (
                        <button
                          key={pm.value || "all"}
                          type="button"
                          onClick={() => setExportPaymentMethod(pm.value as any)}
                          className={`py-1.5 px-2 rounded-md text-[11px] font-semibold transition-all ${
                            exportPaymentMethod === pm.value
                              ? "bg-neutral-900 text-white shadow-xs"
                              : "text-neutral-600 hover:text-neutral-900"
                          }`}
                        >
                          {pm.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block font-semibold text-neutral-800">
                      File Format
                    </label>
                    <div className="grid grid-cols-2 p-1 bg-neutral-100 rounded-lg border border-neutral-200 gap-1">
                      {[
                        { value: "xlsx", label: "Excel (.xlsx)" },
                        { value: "csv", label: "CSV (.csv)" },
                      ].map((fmt) => {
                        const isCancelledOrFailed =
                          exportStatus === "cancelled" || exportStatus === "failed";
                        const isDisabled = isCancelledOrFailed && fmt.value === "xlsx";
                        return (
                          <button
                            key={fmt.value}
                            type="button"
                            disabled={isDisabled}
                            onClick={() => setExportFormat(fmt.value as any)}
                            className={`py-1.5 px-2 rounded-md text-[11px] font-semibold transition-all disabled:opacity-40 disabled:cursor-not-allowed ${
                              exportFormat === fmt.value
                                ? "bg-neutral-900 text-white shadow-xs"
                                : "text-neutral-600 hover:text-neutral-900"
                            }`}
                          >
                            {fmt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>

              {/* Clean Footer */}
              <div className="px-6 py-3.5 border-t border-neutral-200 bg-neutral-50/80 flex items-center justify-between gap-3">
                <span className="text-[11px] text-neutral-500">
                  {exportStatus === "cancelled" || exportStatus === "failed"
                    ? "Simple UTF-8 CSV (.csv) format for Cancelled / Failed orders"
                    : exportFormat === "xlsx"
                    ? "Styled Tally Excel (.xlsx) with wrapped colored headers"
                    : "Plain Tally CSV (.csv) format"}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isExportingCsv}
                    onClick={() => setShowExportModal(false)}
                    className="px-3.5 py-2 border border-neutral-300 bg-white rounded-lg text-xs font-semibold text-neutral-700 hover:bg-neutral-50 disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={isExportingCsv}
                    onClick={async () => {
                      setIsExportingCsv(true);
                      try {
                        const fromDate = exportDatePreset === "all" ? undefined : (exportFromDate || undefined);
                        const toDate = exportDatePreset === "all" ? undefined : (exportToDate || undefined);
                        if (exportStatus === "cancelled" || exportStatus === "failed") {
                          await exportAdminCancelledFailedCsv({
                            status: exportStatus,
                            fromDate,
                            toDate,
                            paymentMethod: exportPaymentMethod || undefined,
                          });
                          toast.success(
                            `${exportStatus === "cancelled" ? "Cancelled" : "Failed / Pending"} orders CSV exported!`
                          );
                        } else {
                          await exportAdminSalesCsv({
                            fromDate,
                            toDate,
                            status: exportStatus,
                            paymentMethod: exportPaymentMethod || undefined,
                            format: exportFormat,
                          });
                          toast.success(`Sales ${exportFormat.toUpperCase()} exported successfully!`);
                        }
                        setShowExportModal(false);
                      } catch (err: any) {
                        toast.error(
                          err?.response?.data?.error ||
                            err?.response?.data?.message ||
                            err?.message ||
                            "Failed to export file"
                        );
                      } finally {
                        setIsExportingCsv(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-brand hover:bg-red-800 text-white rounded-lg text-xs font-semibold shadow-xs transition-colors disabled:opacity-50"
                  >
                    <ArrowDownTrayIcon className="w-4 h-4" />
                    <span>
                      {isExportingCsv
                        ? "Exporting..."
                        : exportFormat === "xlsx"
                        ? "Download Excel"
                        : "Download CSV"}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

      {showSnapmintImportModal &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4">
            <div className="bg-white rounded-xl border border-neutral-200 shadow-2xl w-full max-w-md overflow-hidden">
              <div className="px-6 py-4 border-b border-neutral-200 flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold text-neutral-900">Upload Snapmint Orders</h2>
                  <p className="text-xs text-neutral-500 mt-0.5">
                    Upload the raw CSV or Excel (.xlsx) exported from Snapmint portal.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (!importSnapmintMutation.isPending) {
                      setShowSnapmintImportModal(false);
                      setSnapmintFile(null);
                    }
                  }}
                  className="p-1.5 rounded-lg text-neutral-400 hover:text-neutral-700 hover:bg-neutral-100"
                >
                  <XMarkIcon className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 space-y-4">
                <label className="block">
                  <span className="text-xs font-semibold text-neutral-700 block mb-2">
                    Snapmint Export File (.csv / .xlsx)
                  </span>
                  <input
                    type="file"
                    accept=".csv,.xlsx,.xls"
                    onChange={(e) => setSnapmintFile(e.target.files?.[0] || null)}
                    className="block w-full text-xs text-neutral-700 file:mr-3 file:py-2 file:px-3.5 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-neutral-100 file:text-neutral-800 hover:file:bg-neutral-200 border border-neutral-300 rounded-lg p-1.5 cursor-pointer"
                  />
                </label>
                {snapmintFile && (
                  <p className="text-xs text-neutral-600 bg-neutral-50 border border-neutral-200 rounded-lg px-3 py-2">
                    Selected: <span className="font-semibold text-neutral-900">{snapmintFile.name}</span>
                  </p>
                )}
              </div>

              <div className="px-6 py-3.5 border-t border-neutral-200 bg-neutral-50/80 flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={importSnapmintMutation.isPending}
                  onClick={() => {
                    setShowSnapmintImportModal(false);
                    setSnapmintFile(null);
                  }}
                  className="px-3.5 py-2 border border-neutral-300 bg-white rounded-lg text-xs font-semibold text-neutral-700 hover:bg-neutral-50 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!snapmintFile || importSnapmintMutation.isPending}
                  onClick={async () => {
                    if (!snapmintFile) return;
                    await importSnapmintMutation.mutateAsync(snapmintFile);
                    setShowSnapmintImportModal(false);
                    setSnapmintFile(null);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-brand hover:bg-red-800 text-white rounded-lg text-xs font-semibold shadow-xs transition-colors disabled:opacity-50"
                >
                  <ArrowUpTrayIcon className="w-4 h-4" />
                  <span>{importSnapmintMutation.isPending ? "Importing..." : "Import Orders"}</span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
