"use client";

import { useState, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { format } from "date-fns";
import { toast } from "sonner";
import { 
  IndianRupee, 
  ShoppingBag, 
  Users, 
  AlertCircle, 
  TrendingUp, 
  Package, 
  Truck, 
  ArrowRight, 
  Copy, 
  CreditCard, 
  Banknote,
  Eye
} from "lucide-react";
import { ResponsiveContainer, AreaChart, Area, CartesianGrid, XAxis, YAxis, Tooltip } from "recharts";
import { useAdminStats, useAdminRevenueChart, useAdminRecentOrders } from "@/core/hooks/useAdminDashboard";
import { formatPrice } from "@store4riders/shared-utils";
import { useAuthStore } from "@/stores/useAuthStore";
import { OrderQuickViewModal } from "@/modules/admin-orders/components/OrderQuickViewModal";
import { OrderFulfillmentPanel } from "@/modules/admin-shipping/components/OrderFulfillmentPanel";
import { AdminCustomerCareDashboard } from "./AdminCustomerCareDashboard";

export function AdminDashboard() {
  const router = useRouter();
  const { user } = useAuthStore();
  const [mounted, setMounted] = useState(false);
  const [selectedQuickViewOrder, setSelectedQuickViewOrder] = useState<any | null>(null);
  const [orderTab, setOrderTab] = useState<"to_pack" | "all">("to_pack");
  const [fulfillOrderId, setFulfillOrderId] = useState<string | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab");
  const isCustomerCareTab = tabParam === "inquiries" || tabParam === "orders";

  const isLogisticRole = user?.role === "logistic";
  const isCustomerCareRole = user?.role === "customer_care" || user?.role === "customer_support";

  // If user has pure logistic role, navigate directly to their dedicated shipping workspace
  useEffect(() => {
    if (mounted && isLogisticRole) {
      router.replace("/admin/shipping");
    }
  }, [mounted, isLogisticRole, router]);

  const { data: stats, isLoading: statsLoading } = useAdminStats({ enabled: !isCustomerCareRole && !isCustomerCareTab });
  const { data: chartData, isLoading: chartLoading } = useAdminRevenueChart({ enabled: !isCustomerCareRole && !isCustomerCareTab });
  const { data: recentOrders, isLoading: ordersLoading } = useAdminRecentOrders({ enabled: !isCustomerCareRole && !isCustomerCareTab });

  if (!mounted || isLogisticRole) {
    if (isLogisticRole) return null;
    return (
      <div className="space-y-6">
        <div className="h-24 bg-slate-100 rounded-2xl animate-pulse"></div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="h-28 bg-slate-100 rounded-xl animate-pulse"></div>
          <div className="h-28 bg-slate-100 rounded-xl animate-pulse"></div>
          <div className="h-28 bg-slate-100 rounded-xl animate-pulse"></div>
          <div className="h-28 bg-slate-100 rounded-xl animate-pulse"></div>
        </div>
        <div className="h-72 bg-slate-100 rounded-2xl animate-pulse"></div>
      </div>
    );
  }

  // Pure dedicated Customer Care console: shows only Contact Us issues and Order Search/Assistance
  if (isCustomerCareRole || isCustomerCareTab) {
    return <AdminCustomerCareDashboard />;
  }

  const handleCopy = (e: React.MouseEvent, text: string, label: string) => {
    e.stopPropagation();
    navigator.clipboard.writeText(text);
    toast.success(`${label} copied to clipboard!`);
  };

  const getStatusColor = (status?: string) => {
    switch (status?.toLowerCase()) {
      case "delivered": return "bg-emerald-50/90 text-emerald-700 border-emerald-200/80";
      case "shipped": return "bg-sky-50/90 text-sky-700 border-sky-200/80";
      case "packed": return "bg-indigo-50/90 text-indigo-700 border-indigo-200/80";
      case "processing": case "confirmed": return "bg-amber-50/90 text-amber-700 border-amber-200/80";
      case "cancelled": case "failed": return "bg-rose-50/90 text-rose-700 border-rose-200/80";
      default: return "bg-zinc-100 text-zinc-700 border-zinc-200/80";
    }
  };

  return (
    <div className="space-y-6">
      
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-bold text-zinc-950 tracking-[-0.025em]">
            Store Overview &amp; Analytics
          </h1>
          <p className="text-zinc-600 text-xs sm:text-sm font-medium mt-1">
            Real-time financial performance, recent orders, and customer activity.
          </p>
        </div>
        
        <div className="flex items-center gap-2.5">
          <Link
            href="/admin/shipping"
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-zinc-200/90 bg-white hover:bg-zinc-50 text-zinc-800 font-semibold text-xs sm:text-[13px] shadow-[0_2px_6px_-1px_rgba(15,23,42,0.04)] transition-colors"
          >
            <Truck className="w-4 h-4 text-[#4452F6]" />
            <span>Shipping &amp; Fulfillment</span>
          </Link>
          <Link
            href="/admin/orders"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#4452F6] hover:bg-[#3745E5] text-white font-semibold text-xs sm:text-[13px] shadow-[0_4px_12px_-2px_rgba(68,82,246,0.35)] transition-colors"
          >
            <ShoppingBag className="w-4 h-4" />
            <span>All Orders</span>
          </Link>
        </div>
      </div>

      {/* 4 Core Financial & Store KPI Cards — Silky Indigo-Violet Hero Revenue Card + Crisp White Bento Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          title="Total Store Revenue"
          value={statsLoading ? "..." : formatPrice(stats?.totalRevenue || 0)}
          icon={<IndianRupee className="w-4 h-4 text-[#7438F5]" />}
          badge="Revenue"
          isHero={true}
          badgeClass="bg-white/20 text-white border border-white/25"
        />
        <KpiCard
          title="Total Placed Orders"
          value={statsLoading ? "..." : (stats?.totalOrders || 0).toLocaleString()}
          icon={<ShoppingBag className="w-4 h-4 text-zinc-700" />}
          badge="Orders"
          badgeClass="bg-[#DCFCE7] text-[#15803D]"
        />
        <KpiCard
          title="Registered Customers"
          value={statsLoading ? "..." : (stats?.customers || 0).toLocaleString()}
          icon={<Users className="w-4 h-4 text-zinc-700" />}
          badge="Buyers"
          badgeClass="bg-[#EEF2FF] text-[#4338CA]"
        />
        <KpiCard
          title="Out of Stock Products"
          value={statsLoading ? "..." : (stats?.outOfStockCount ?? stats?.lowStockCount ?? 0).toLocaleString()}
          icon={<AlertCircle className={`w-4 h-4 ${(stats?.outOfStockCount ?? stats?.lowStockCount ?? 0) > 0 ? "text-rose-600" : "text-zinc-700"}`} />}
          badge={(stats?.outOfStockCount ?? stats?.lowStockCount ?? 0) > 0 ? "Restock" : "Healthy"}
          badgeClass={(stats?.outOfStockCount ?? stats?.lowStockCount ?? 0) > 0 ? "bg-[#FEE2E2] text-[#DC2626]" : "bg-[#DCFCE7] text-[#15803D]"}
        />
      </div>

      {/* Analytics & Operations Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        
        {/* Revenue Chart (30 Days) */}
        <div className="lg:col-span-2 bg-white border border-zinc-200/80 rounded-2xl p-5 sm:p-6 min-w-0 shadow-[0_4px_20px_-4px_rgba(15,23,42,0.05)]">
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-[#EEF2FF] text-[#4452F6]">
                <TrendingUp className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-[15px] font-bold text-zinc-950">
                  Revenue Trend
                </h2>
                <p className="text-xs font-medium text-zinc-500 mt-0.5">Daily settled sales over the last 30 days</p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1.5 text-[11px] text-[#4452F6] font-semibold px-2.5 py-1 rounded-lg bg-[#EEF2FF]">
              <span className="w-1.5 h-1.5 rounded-full bg-[#4452F6]" />
              Last 30 days
            </span>
          </div>

          {chartLoading ? (
            <div className="animate-pulse h-64 bg-zinc-100 rounded-lg" />
          ) : (
            <div className="h-64 w-full">
              {chartData && chartData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="adminRevenueGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#4452F6" stopOpacity={0.18} />
                        <stop offset="100%" stopColor="#4452F6" stopOpacity={0.0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F1F5F9" />
                    <XAxis 
                      dataKey="date" 
                      axisLine={false}
                      tickLine={false}
                      tick={{ fill: '#64748B', fontSize: 11, fontWeight: 500 }}
                      tickFormatter={(val: string) => {
                        const d = new Date(val);
                        return Number.isNaN(d.getTime()) ? val : format(d, "dd MMM");
                      }}
                      dy={8}
                    />
                    <YAxis 
                      width={52}
                      axisLine={false}
                      tickLine={false}
                      tick={{ fill: '#64748B', fontSize: 11, fontWeight: 500 }}
                      tickFormatter={(value: number) =>
                        value >= 100000
                          ? `₹${(value / 100000).toFixed(1)}L`
                          : value >= 1000
                            ? `₹${Math.round(value / 1000)}k`
                            : `₹${value}`
                      }
                      domain={[0, (dataMax: number) => Math.max(dataMax, 5000)]}
                    />
                    <Tooltip 
                      cursor={{ stroke: '#94A3B8', strokeWidth: 1, strokeDasharray: '3 3' }}
                      contentStyle={{
                        borderRadius: '12px',
                        border: '1px solid rgba(68, 82, 246, 0.16)',
                        boxShadow: '0 8px 24px -4px rgba(15, 23, 42, 0.12), inset 0 1px 0 rgba(255, 255, 255, 0.9)',
                        backgroundColor: 'rgba(255, 255, 255, 0.82)',
                        backdropFilter: 'blur(8px)',
                        WebkitBackdropFilter: 'blur(8px)',
                        color: '#0F172A',
                        fontSize: '12px',
                        padding: '8px 12px',
                      }}
                      itemStyle={{ color: '#4452F6', fontWeight: 700 }}
                      formatter={(value: number) => [formatPrice(value), "Revenue"]}
                      labelFormatter={(label: string) => {
                        const d = new Date(label);
                        return Number.isNaN(d.getTime()) ? label : format(d, "dd MMM yyyy");
                      }}
                      labelStyle={{ color: '#64748B', fontWeight: 600, marginBottom: '2px', fontSize: '11px' }}
                    />
                    <Area 
                      type="monotone"
                      dataKey="revenue" 
                      stroke="#4452F6" 
                      strokeWidth={2.25}
                      fillOpacity={1}
                      fill="url(#adminRevenueGradient)"
                      isAnimationActive={false}
                      activeDot={{ r: 4.5, fill: '#4452F6', stroke: '#FFFFFF', strokeWidth: 2 }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <div className="w-full h-full flex items-center justify-center text-zinc-400 text-sm">
                  No sales recorded in the last 30 days.
                </div>
              )}
            </div>
          )}
        </div>

        {/* Store Operations & Catalog Health */}
        <div className="bg-gradient-to-b from-white to-zinc-50/70 border border-zinc-200/90 rounded-2xl p-5 sm:p-6 flex flex-col justify-between shadow-[0_1px_3px_rgba(15,23,42,0.04),0_6px_16px_-6px_rgba(15,23,42,0.05)]">
          <div>
            <div className="flex items-center justify-between mb-5">
              <div>
                <h3 className="text-[15px] font-bold text-zinc-950">Operations &amp; Catalog</h3>
                <p className="text-xs font-medium text-zinc-500 mt-0.5">Live fulfillment &amp; inventory summary</p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200/70 px-2.5 py-0.5 rounded-full">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                Live
              </span>
            </div>

            <div className="divide-y divide-zinc-100">
              <Link
                href="/admin/shipping"
                className="py-3 flex items-center justify-between group hover:bg-zinc-100/60 -mx-2 px-2 rounded-lg transition-colors"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-7 h-7 rounded-lg bg-[#F4F5F8] flex items-center justify-center shrink-0">
                    <Package className="w-3.5 h-3.5 text-zinc-500 group-hover:text-zinc-800 transition-colors" />
                  </span>
                  <span className="text-xs font-medium text-zinc-700 group-hover:text-zinc-950 truncate">Orders Ready to Pack</span>
                </div>
                <span className="tabular-nums text-xs font-bold text-amber-700 bg-amber-50 border border-amber-200/70 px-2.5 py-0.5 rounded-md shrink-0">
                  {statsLoading ? "..." : `${stats?.pendingFulfillments ?? 0}`}
                </span>
              </Link>

              <Link
                href="/admin/shipping"
                className="py-3 flex items-center justify-between group hover:bg-zinc-100/60 -mx-2 px-2 rounded-lg transition-colors"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-7 h-7 rounded-lg bg-[#F4F5F8] flex items-center justify-center shrink-0">
                    <Truck className="w-3.5 h-3.5 text-zinc-500 group-hover:text-zinc-800 transition-colors" />
                  </span>
                  <span className="text-xs font-medium text-zinc-700 group-hover:text-zinc-950 truncate">Packages in Transit</span>
                </div>
                <span className="tabular-nums text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200/70 px-2.5 py-0.5 rounded-md shrink-0">
                  {statsLoading ? "..." : `${stats?.activeShipments ?? 0}`}
                </span>
              </Link>

              <Link
                href="/admin/products"
                className="py-3 flex items-center justify-between group hover:bg-zinc-100/60 -mx-2 px-2 rounded-lg transition-colors"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-7 h-7 rounded-lg bg-[#F4F5F8] flex items-center justify-center shrink-0">
                    <ShoppingBag className="w-3.5 h-3.5 text-zinc-500 group-hover:text-zinc-800 transition-colors" />
                  </span>
                  <span className="text-xs font-medium text-zinc-700 group-hover:text-zinc-950 truncate">Total Catalog Products</span>
                </div>
                <span className="tabular-nums text-xs font-bold text-blue-700 bg-blue-50 border border-blue-200/70 px-2.5 py-0.5 rounded-md shrink-0">
                  {statsLoading ? "..." : (stats?.products ?? 0).toLocaleString()}
                </span>
              </Link>

              <Link
                href="/admin/products?stock=out_of_stock"
                className="py-3 flex items-center justify-between group hover:bg-zinc-100/60 -mx-2 px-2 rounded-lg transition-colors"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-7 h-7 rounded-lg bg-[#F4F5F8] flex items-center justify-center shrink-0">
                    <AlertCircle className="w-3.5 h-3.5 text-zinc-500 group-hover:text-zinc-800 transition-colors" />
                  </span>
                  <span className="text-xs font-medium text-zinc-700 group-hover:text-zinc-950 truncate">Out of Stock Items</span>
                </div>
                <span className={`tabular-nums text-xs font-bold px-2.5 py-0.5 rounded-md border shrink-0 ${(stats?.outOfStockCount ?? stats?.lowStockCount ?? 0) > 0 ? "text-rose-700 bg-rose-50 border-rose-200/70" : "text-zinc-700 bg-zinc-100 border-zinc-200"}`}>
                  {statsLoading ? "..." : (stats?.outOfStockCount ?? stats?.lowStockCount ?? 0).toLocaleString()}
                </span>
              </Link>
            </div>
          </div>

          <div className="mt-5 pt-4 border-t border-zinc-100 grid grid-cols-2 gap-2.5">
            <Link
              href="/admin/shipping"
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white font-semibold text-xs transition-colors"
            >
              <Truck className="w-3.5 h-3.5" />
              <span>Shipping</span>
            </Link>
            <Link
              href="/admin/products/new"
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-800 font-semibold text-xs transition-colors"
            >
              <span>+ Add Product</span>
            </Link>
          </div>
        </div>

      </div>

      {/* Recent Orders Section */}
      <div className="bg-white border border-zinc-200/80 rounded-2xl overflow-hidden shadow-[0_4px_18px_-4px_rgba(15,23,42,0.06),0_1px_3px_rgba(15,23,42,0.03)]">
        
        {/* Table Header Bar */}
        <div className="px-5 py-3.5 border-b border-zinc-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-zinc-50/60">
          <div>
            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-zinc-200/60">
              <button
                type="button"
                onClick={() => setOrderTab("to_pack")}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                  orderTab === "to_pack"
                    ? "bg-white text-zinc-950 shadow-sm"
                    : "text-zinc-600 hover:text-zinc-900"
                }`}
              >
                <Package className="w-3.5 h-3.5 text-amber-500" />
                <span>Orders to Pack</span>
                <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono tabular-nums ${orderTab === "to_pack" ? "bg-amber-100 text-amber-800 font-semibold" : "bg-zinc-200 text-zinc-700"}`}>
                  {(recentOrders || []).filter((o: any) => ["confirmed", "processing", "paid"].includes(String(o.status || "").toLowerCase())).length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setOrderTab("all")}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                  orderTab === "all"
                    ? "bg-white text-zinc-950 shadow-sm"
                    : "text-zinc-600 hover:text-zinc-900"
                }`}
              >
                <ShoppingBag className="w-3.5 h-3.5 text-zinc-500" />
                <span>All Recent Orders</span>
              </button>
            </div>
          </div>
          
          <Link
            href="/admin/orders"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-700 hover:text-zinc-950 transition-colors"
          >
            <span>View All Orders</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        {/* Table Content */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-zinc-50/80 border-b border-zinc-200/80 text-[11px] font-semibold text-zinc-500 uppercase tracking-wider">
                <th className="py-3 px-4">Order #</th>
                <th className="py-3 px-4">Customer</th>
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Payment</th>
                <th className="py-3 px-4">Total Amount</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 text-xs text-zinc-700">
              {ordersLoading ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-zinc-400 font-medium">
                    Loading recent orders...
                  </td>
                </tr>
              ) : !recentOrders || recentOrders.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-zinc-400 font-medium">
                    No orders placed yet.
                  </td>
                </tr>
              ) : (
                (recentOrders || [])
                .filter((order: any) => orderTab === "all" || ["confirmed", "processing", "paid"].includes(String(order.status || "").toLowerCase()))
                .map((order: any) => {
                  const isCod = String(order.paymentMethod || "").toLowerCase() === "cod";
                  const orderNum = order.orderNumber || order.id || order._id;
                  const customerName = order.shippingAddress?.fullName || "Guest Rider";
                  const total = formatPrice(order.pricing?.total || 0);

                  return (
                    <tr key={order._id || order.id} className="hover:bg-zinc-50 transition-colors">
                      <td className="py-3.5 px-4 font-medium">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSelectedQuickViewOrder(order)}
                            className="font-semibold text-zinc-900 hover:text-teal-700 font-mono text-xs transition-colors"
                          >
                            #{orderNum}
                          </button>
                          <button
                            type="button"
                            onClick={(e) => handleCopy(e, orderNum, "Order number")}
                            className="text-zinc-400 hover:text-zinc-700 p-0.5 rounded transition-colors"
                            title="Copy Order #"
                          >
                            <Copy className="w-3 h-3" />
                          </button>
                        </div>
                      </td>

                      <td className="py-3.5 px-4 font-medium text-zinc-900">
                        {customerName}
                      </td>

                      <td className="py-3.5 px-4 text-zinc-500 whitespace-nowrap">
                        {order.createdAt ? format(new Date(order.createdAt), "dd MMM, hh:mm a") : "-"}
                      </td>

                      <td className="py-3.5 px-4">
                        {isCod ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold uppercase bg-amber-50 text-amber-800 border border-amber-200/80">
                            <Banknote className="w-3 h-3" />
                            COD
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold uppercase bg-emerald-50 text-emerald-800 border border-emerald-200/80">
                            <CreditCard className="w-3 h-3" />
                            Prepaid
                          </span>
                        )}
                      </td>

                      <td className="py-3.5 px-4 font-mono tabular-nums font-semibold text-zinc-900">
                        {total}
                      </td>

                      <td className="py-3.5 px-4">
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-semibold uppercase border whitespace-nowrap ${getStatusColor(order.status)}`}>
                          <span className="w-1.5 h-1.5 rounded-full bg-current opacity-75" />
                          {order.status?.replace(/_/g, " ") || "Pending"}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {["confirmed", "processing", "paid"].includes(String(order.status || "").toLowerCase()) && (
                            <button
                              type="button"
                              onClick={() => setFulfillOrderId(String(order._id || order.id))}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-zinc-900 hover:bg-zinc-800 text-white font-medium text-xs transition-colors"
                              title="Pack order & assign courier"
                            >
                              <Package className="w-3.5 h-3.5" />
                              <span>Pack Order</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setSelectedQuickViewOrder(order)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white hover:bg-zinc-100 text-zinc-800 border border-zinc-200 font-medium text-xs transition-colors"
                          >
                            <Eye className="w-3.5 h-3.5 text-zinc-500" />
                            <span>View</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

      </div>

      {/* Quick View Modal */}
      {fulfillOrderId && (
        <OrderFulfillmentPanel
          orderId={fulfillOrderId}
          onClose={() => setFulfillOrderId(null)}
        />
      )}

      {selectedQuickViewOrder && (
        <OrderQuickViewModal
          order={selectedQuickViewOrder}
          onClose={() => setSelectedQuickViewOrder(null)}
        />
      )}

    </div>
  );
}

function KpiCard({ 
  title, 
  value, 
  icon, 
  caption,
  badge,
  badgeClass,
  isHero = false,
}: { 
  title: string; 
  value: React.ReactNode; 
  icon: React.ReactNode; 
  caption?: string;
  badge: string;
  badgeClass: string;
  isHero?: boolean;
}) {
  return (
    <div
      className={`rounded-2xl p-5 transition-colors ${
        isHero
          ? "bg-gradient-to-br from-[#8247FF] via-[#7438F5] to-[#6326E8] border border-[#6326E8] shadow-[0_10px_24px_-6px_rgba(116,56,245,0.42)]"
          : "bg-white border border-zinc-200/80 hover:border-zinc-300 shadow-[0_4px_20px_-4px_rgba(15,23,42,0.05)]"
      }`}
    >
      <div className="flex items-center justify-between mb-5">
        <div
          className={`w-10 h-10 rounded-xl flex items-center justify-center ${
            isHero ? "bg-white shadow-sm" : "bg-[#F4F5F8]"
          }`}
        >
          {icon}
        </div>
        <span className={`inline-flex items-center text-[11px] font-semibold px-2.5 py-0.5 rounded-full ${badgeClass}`}>
          {badge}
        </span>
      </div>
      <div className={`text-[28px] sm:text-[32px] font-extrabold tracking-[-0.035em] leading-none tabular-nums ${isHero ? "text-white" : "text-zinc-950"}`}>
        {value}
      </div>
      <div className={`text-xs font-medium mt-2 ${isHero ? "text-white/75" : "text-zinc-500"}`}>{title}</div>
      {caption && (
        <div className={`text-[11px] font-medium mt-0.5 ${isHero ? "text-white/75" : "text-zinc-400"}`}>{caption}</div>
      )}
    </div>
  );
}
