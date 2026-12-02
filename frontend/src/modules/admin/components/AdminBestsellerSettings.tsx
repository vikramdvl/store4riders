"use client";

import React, { useState, useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/core/api/client";
import { toast } from "sonner";
import Button from "@/components/ui/Button";
import { Flame, CheckCircle2, Info } from "lucide-react";

export function AdminBestsellerSettings() {
  const queryClient = useQueryClient();
  const [enabled, setEnabled] = useState(false);
  const [minOrders, setMinOrders] = useState(10);
  const [topN, setTopN] = useState(3);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetchSettings();
  }, []);

  const fetchSettings = async () => {
    try {
      setLoading(true);
      const res = await apiClient.get("/admin/settings");
      const data = res.data?.data;
      if (data) {
        setEnabled(Boolean(data.autoBestsellerEnabled));
        setMinOrders(Number(data.autoBestsellerMinOrders || 10));
        setTopN(Number(data.autoBestsellerTopN || 3));
      }
    } catch (err: any) {
      toast.error(
        err?.response?.data?.error ||
          err?.response?.data?.message ||
          err?.message ||
          "Failed to load bestseller settings"
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanMin = Math.max(1, Math.min(10000, Math.floor(Number(minOrders) || 10)));
    const cleanTopN = Math.max(1, Math.min(20, Math.floor(Number(topN) || 3)));

    try {
      setSaving(true);
      await apiClient.put("/admin/settings", {
        autoBestsellerEnabled: enabled,
        autoBestsellerMinOrders: cleanMin,
        autoBestsellerTopN: cleanTopN,
      });
      setMinOrders(cleanMin);
      setTopN(cleanTopN);
      await queryClient.invalidateQueries({ queryKey: ["products"] });
      toast.success("Automatic Bestseller rules saved and applied!");
    } catch (err: any) {
      toast.error(
        err?.response?.data?.error ||
          err?.response?.data?.message ||
          err?.message ||
          "Failed to save bestseller settings"
      );
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-neutral-200 p-8 flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-brand border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSave}
      className="bg-white rounded-2xl border border-neutral-200 shadow-xs p-6 sm:p-8 space-y-6 max-w-3xl"
    >
      <div className="flex items-start justify-between gap-4 border-b border-neutral-100 pb-5">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-600 flex items-center justify-center shrink-0">
            <Flame className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-neutral-900">
              Automatic Bestseller Rules
            </h2>
            <p className="text-xs sm:text-sm text-neutral-500 mt-0.5">
              Automatically show the <strong>BESTSELLER</strong> badge on top-performing products per category based strictly on <strong>Delivered</strong> orders.
            </p>
          </div>
        </div>
      </div>

      {/* Enable Toggle */}
      <label className="flex items-start gap-3 p-4 rounded-xl border border-neutral-200 bg-neutral-50/70 cursor-pointer hover:border-neutral-300 transition-colors">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => setEnabled(e.target.checked)}
          className="mt-1 h-4 w-4 rounded text-brand focus:ring-brand"
        />
        <div>
          <span className="text-sm font-bold text-neutral-900 block">
            Enable Automatic Bestsellers (Delivered Orders Only)
          </span>
          <span className="text-xs text-neutral-500 block mt-0.5">
            Pending, Processing, Confirmed, and Cancelled orders are excluded. Manual <strong>Mark as Bestseller</strong> toggles on individual products always remain active.
          </span>
        </div>
      </label>

      {/* Threshold Inputs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
        <div>
          <label
            htmlFor="bestseller-min-orders"
            className="block text-xs font-bold uppercase tracking-wider text-neutral-700 mb-1.5"
          >
            Minimum Delivered Units
          </label>
          <input
            id="bestseller-min-orders"
            type="number"
            min={1}
            max={10000}
            value={minOrders}
            onChange={(e) => setMinOrders(Number(e.target.value))}
            disabled={!enabled}
            className="w-full px-4 py-2.5 text-sm bg-white border border-neutral-300 rounded-xl focus:outline-none focus:border-brand disabled:bg-neutral-100 disabled:text-neutral-400"
          />
          <p className="text-[11px] text-neutral-500 mt-1">
            Product must have at least this many delivered units (e.g. 10).
          </p>
        </div>

        <div>
          <label
            htmlFor="bestseller-top-n"
            className="block text-xs font-bold uppercase tracking-wider text-neutral-700 mb-1.5"
          >
            Max Bestsellers Per Category
          </label>
          <input
            id="bestseller-top-n"
            type="number"
            min={1}
            max={20}
            value={topN}
            onChange={(e) => setTopN(Number(e.target.value))}
            disabled={!enabled}
            className="w-full px-4 py-2.5 text-sm bg-white border border-neutral-300 rounded-xl focus:outline-none focus:border-brand disabled:bg-neutral-100 disabled:text-neutral-400"
          />
          <p className="text-[11px] text-neutral-500 mt-1">
            Only Top N products in each category get the badge (recommended: 1–3).
          </p>
        </div>
      </div>

      {/* Info Callout */}
      <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-blue-50/70 border border-blue-200/80 text-xs text-blue-900">
        <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          Saving updates clears product list caches immediately so qualifying products display the <strong>BESTSELLER</strong> badge on catalog &amp; category pages right away.
        </p>
      </div>

      <div className="flex justify-end pt-2">
        <Button type="submit" disabled={saving} className="inline-flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" />
          <span>{saving ? "Saving..." : "Save Bestseller Settings"}</span>
        </Button>
      </div>
    </form>
  );
}
