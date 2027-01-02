"use client";

import React, { useState, useRef, useEffect, useMemo } from "react";
import {
  Users,
  ShoppingBag,
  Mail,
  Eye,
  Sliders,
  Clock,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
  Search,
  Check,
  X,
} from "lucide-react";
import Button from "@/components/ui/Button";
import type {
  INewsletterAudiencePreview,
  INewsletterGroup,
  INewsletterQueueStatus,
  INewsletterSegmentOptions,
  INewsletterSegmentRules,
  NewsletterAudienceType,
} from "@store4riders/shared-types";

export interface CategoryFilterOption {
  name: string;
  slug: string;
  depth: number;
  parentName?: string;
}

const BATCH_SIZE_PRESETS = [100, 250, 500, 1000];

export function extractNewsletterError(err: unknown, fallback: string): string {
  const anyErr = err as any;
  const apiError =
    anyErr?.response?.data?.error ||
    anyErr?.response?.data?.message ||
    (Array.isArray(anyErr?.response?.data?.errors) ? anyErr.response.data.errors[0]?.message : undefined);
  if (typeof apiError === "string" && apiError.trim()) {
    return apiError.trim();
  }
  const status = anyErr?.response?.status;
  if (status === 401) return "Your session expired. Please sign in again.";
  if (status === 403) return "You do not have admin permission for this newsletter action.";
  if (status === 429) return "Too many requests. Please wait a moment and try again.";
  if (anyErr?.code === "ECONNABORTED" || String(anyErr?.message || "").toLowerCase().includes("timeout")) {
    return "Request timed out. Please check your connection and try again.";
  }
  if (!anyErr?.response && anyErr?.message === "Network Error") {
    return "Unable to reach the backend server. Please check your connection and retry.";
  }
  const msg = String(anyErr?.message || "").trim();
  if (msg && !msg.startsWith("Request failed with status code")) {
    return msg;
  }
  return fallback;
}

export function parseEmailList(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[\s,;]+/)
        .map((e) => e.trim().toLowerCase())
        .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))
    )
  );
}

/**
 * Clean, self-contained searchable dropdown (no floating portal glitches inside modals,
 * capped scrollable height, clear button, and optional indented category hierarchy).
 */
export function CleanSearchDropdown({
  value,
  onChange,
  options,
  placeholder = "Select...",
  searchPlaceholder = "Search...",
  emptyLabel = "No matches found",
}: {
  value: string;
  onChange: (val: string) => void;
  options: Array<{ label: string; value: string; depth?: number; hint?: string }>;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        opt.value.toLowerCase().includes(q) ||
        (opt.hint && opt.hint.toLowerCase().includes(q))
    );
  }, [options, query]);

  const selected = options.find((o) => o.value === value);

  return (
    <div ref={containerRef} className="relative w-full min-w-0">
      <div
        role="button"
        tabIndex={0}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setOpen((v) => !v);
          }
        }}
        className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border text-xs bg-white cursor-pointer transition-colors ${
          open
            ? "border-brand ring-1 ring-brand/30"
            : "border-slate-300 hover:border-slate-400"
        }`}
      >
        <span className={`truncate ${selected ? "text-slate-900 font-medium" : "text-slate-400"}`}>
          {selected ? selected.label : placeholder}
        </span>
        <div className="flex items-center gap-1 shrink-0">
          {value && (
            <button
              type="button"
              aria-label="Clear selection"
              onClick={(e) => {
                e.stopPropagation();
                onChange("");
                setQuery("");
              }}
              className="p-0.5 rounded hover:bg-slate-100 text-slate-400 hover:text-slate-700"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <ChevronDown
            className={`w-3.5 h-3.5 text-slate-400 transition-transform ${open ? "rotate-180" : ""}`}
          />
        </div>
      </div>

      {open && (
        <div className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white shadow-lg overflow-hidden z-30">
          <div className="p-2 border-b border-slate-100 bg-slate-50 flex items-center gap-2">
            <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={searchPlaceholder}
              className="w-full bg-transparent text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none"
              autoFocus
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <div className="max-h-56 overflow-y-auto divide-y divide-slate-50 p-1">
            {filtered.length === 0 ? (
              <p className="py-4 text-center text-[11px] text-slate-400">{emptyLabel}</p>
            ) : (
              filtered.map((opt) => {
                const isSelected = value === opt.value;
                const depth = query.trim() ? 0 : Math.min(opt.depth || 0, 3);
                const isTopCategory = depth === 0 && opt.value !== "";
                return (
                  <button
                    key={opt.value || "__all__"}
                    type="button"
                    onClick={() => {
                      onChange(opt.value);
                      setOpen(false);
                      setQuery("");
                    }}
                    style={{ paddingLeft: `${10 + depth * 14}px` }}
                    className={`w-full pr-2.5 py-2 rounded-md text-left text-xs flex items-center justify-between gap-2 transition-colors ${
                      isSelected
                        ? "bg-red-50 text-brand font-semibold"
                        : "text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    <div className="min-w-0 flex items-center gap-1.5">
                      {depth > 0 && <span className="text-slate-300 shrink-0">&mdash;</span>}
                      <span
                        className={`truncate ${
                          isTopCategory && options.some((o) => (o.depth || 0) > 0)
                            ? "font-bold text-slate-900"
                            : ""
                        }`}
                      >
                        {opt.label}
                      </span>
                      {query.trim() && opt.hint && (
                        <span className="text-[10px] text-slate-400 truncate">({opt.hint})</span>
                      )}
                    </div>
                    {isSelected && <Check className="w-3.5 h-3.5 text-brand shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

interface AdminNewsletterAudienceControlsProps {
  audienceType: NewsletterAudienceType;
  setAudienceType: (type: NewsletterAudienceType) => void;
  targetGroupIds: string[];
  setTargetGroupIds: (ids: string[]) => void;
  segmentRules: INewsletterSegmentRules;
  setSegmentRules: (rules: INewsletterSegmentRules) => void;
  targetEmailsText: string;
  setTargetEmailsText: (text: string) => void;
  batchSize: number;
  setBatchSize: (size: number) => void;
  batchIntervalMinutes: number;
  setBatchIntervalMinutes: (mins: number) => void;
  cooldownHours: number;
  setCooldownHours: (hours: number) => void;
  sendWindowEnabled: boolean;
  setSendWindowEnabled: (enabled: boolean) => void;
  sendWindowStartHour: number;
  setSendWindowStartHour: (hour: number) => void;
  sendWindowEndHour: number;
  setSendWindowEndHour: (hour: number) => void;
  groups: INewsletterGroup[];
  categories: CategoryFilterOption[];
  segmentOptions?: INewsletterSegmentOptions;
  queueStatus?: INewsletterQueueStatus;
  preview: INewsletterAudiencePreview | null;
  isPreviewLoading: boolean;
  onPreview: () => void;
  activeSubscriberCount: number;
}

export function AdminNewsletterAudienceControls(props: AdminNewsletterAudienceControlsProps) {
  const {
    audienceType,
    setAudienceType,
    targetGroupIds,
    setTargetGroupIds,
    segmentRules,
    setSegmentRules,
    targetEmailsText,
    setTargetEmailsText,
    batchSize,
    setBatchSize,
    batchIntervalMinutes,
    setBatchIntervalMinutes,
    cooldownHours,
    setCooldownHours,
    sendWindowEnabled,
    setSendWindowEnabled,
    sendWindowStartHour,
    setSendWindowStartHour,
    sendWindowEndHour,
    setSendWindowEndHour,
    groups,
    categories,
    segmentOptions,
    queueStatus,
    preview,
    isPreviewLoading,
    onPreview,
    activeSubscriberCount,
  } = props;

  const [showAdvancedOrder, setShowAdvancedOrder] = useState(false);
  const [showAdvancedDelivery, setShowAdvancedDelivery] = useState(false);

  const toggleGroup = (id: string) => {
    setTargetGroupIds(
      targetGroupIds.includes(id)
        ? targetGroupIds.filter((g) => g !== id)
        : [...targetGroupIds, id]
    );
  };

  const toggleArrayRule = (
    key: "purchasedCategorySlugs" | "purchasedBrands" | "orderStatuses" | "sources",
    value: string
  ) => {
    const current = segmentRules[key] || [];
    const next = current.includes(value)
      ? current.filter((v) => v !== value)
      : [...current, value];
    setSegmentRules({ ...segmentRules, [key]: next.length > 0 ? next : undefined });
  };

  const parsedEmailsCount = parseEmailList(targetEmailsText).length;

  const categoryDropdownOptions = useMemo(
    () => [
      { label: "Any category", value: "", depth: 0 },
      ...categories.map((c) => ({
        label: c.name,
        value: c.slug,
        depth: c.depth,
        hint: c.parentName,
      })),
    ],
    [categories]
  );

  const brandDropdownOptions = useMemo(
    () => [
      { label: "Any brand", value: "" },
      ...(segmentOptions?.brands || []).map((b) => ({ label: b, value: b })),
    ],
    [segmentOptions?.brands]
  );

  return (
    <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-4">
      {/* Step 1: Who should get this email? */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5 text-brand" />
            1. Who should get this email?
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onPreview}
            disabled={isPreviewLoading}
            className="!py-1 !px-2.5 !text-[11px]"
          >
            <Eye className="w-3 h-3 mr-1" />
            {isPreviewLoading ? "Counting..." : "Check Count"}
          </Button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
          {[
            { id: "all" as NewsletterAudienceType, label: `Everyone (${activeSubscriberCount})`, icon: Users },
            { id: "groups" as NewsletterAudienceType, label: "Saved List", icon: Users },
            { id: "segment" as NewsletterAudienceType, label: "By Orders", icon: ShoppingBag },
            { id: "emails" as NewsletterAudienceType, label: "1 Email / Few", icon: Mail },
          ].map((mode) => {
            const Icon = mode.icon;
            const active = audienceType === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                onClick={() => setAudienceType(mode.id)}
                className={`inline-flex items-center justify-center gap-1 py-2 px-2 rounded-md text-[11px] font-semibold border transition-colors ${
                  active
                    ? "bg-white text-brand border-brand/60 shadow-xs"
                    : "bg-slate-100/80 text-slate-600 border-transparent hover:bg-white hover:text-slate-900"
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{mode.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Mode 2: Saved Lists */}
      {audienceType === "groups" && (
        <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-2">
          <p className="text-[11px] font-semibold text-slate-700">Tick the list(s) you want to email:</p>
          {groups.length === 0 ? (
            <p className="text-[11px] text-slate-500">
              No saved lists yet. Go to the <strong>Groups &amp; Segments</strong> tab to create one first.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {groups.map((g) => {
                const gid = String(g._id || g.id);
                const checked = targetGroupIds.includes(gid);
                return (
                  <label
                    key={gid}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                      checked
                        ? "bg-red-50 border-brand text-brand"
                        : "bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-300"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleGroup(gid)}
                      className="rounded border-slate-300 text-brand focus:ring-brand"
                    />
                    <span>{g.name}</span>
                    <span className="text-[10px] text-slate-400">
                      {g.type === "segment" ? "auto" : `${g.memberCount ?? 0}`}
                    </span>
                  </label>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Mode 3: Simple Order Buyers Filter */}
      {audienceType === "segment" && (
        <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-3 text-xs">
          <p className="text-[11px] text-slate-600">
            Example: Pick <strong>Helmets</strong> + <strong>From 5</strong> to <strong>To 15</strong> days ago &rarr; auto-emails recent helmet buyers.
          </p>

          <div>
            <label className="block text-[10px] font-semibold text-slate-700 mb-1">
              Bought Category ({categories.length} visible)
            </label>
            <CleanSearchDropdown
              value={segmentRules.purchasedCategorySlugs?.[0] || ""}
              onChange={(val) =>
                setSegmentRules({
                  ...segmentRules,
                  purchasedCategorySlugs: val ? [val] : undefined,
                })
              }
              options={categoryDropdownOptions}
              placeholder="Any category"
              searchPlaceholder="Search category (e.g. helmet, jacket, boots)..."
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] font-semibold text-slate-700 mb-0.5">
                From (days ago)
              </label>
              <input
                type="number"
                min={0}
                max={3650}
                value={segmentRules.orderedMinDaysAgo ?? ""}
                onChange={(e) =>
                  setSegmentRules({
                    ...segmentRules,
                    orderedMinDaysAgo: e.target.value === "" ? undefined : Number(e.target.value),
                  })
                }
                placeholder="e.g. 5"
                className="w-full px-2.5 py-2 border border-slate-300 rounded-lg text-xs"
              />
            </div>
            <div>
              <label className="block text-[10px] font-semibold text-slate-700 mb-0.5">
                To (days ago)
              </label>
              <input
                type="number"
                min={0}
                max={3650}
                value={segmentRules.orderedMaxDaysAgo ?? ""}
                onChange={(e) =>
                  setSegmentRules({
                    ...segmentRules,
                    orderedMaxDaysAgo: e.target.value === "" ? undefined : Number(e.target.value),
                  })
                }
                placeholder="e.g. 15"
                className="w-full px-2.5 py-2 border border-slate-300 rounded-lg text-xs"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowAdvancedOrder((v) => !v)}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-slate-900"
          >
            {showAdvancedOrder ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            {showAdvancedOrder ? "Hide extra filters" : "More filters (Brand, City, Order Value, Source)"}
          </button>

          {showAdvancedOrder && (
            <div className="border-t border-slate-100 pt-2.5 space-y-2.5">
              <div>
                <label className="block text-[10px] font-semibold text-slate-600 mb-1">
                  Brand
                </label>
                <CleanSearchDropdown
                  value={segmentRules.purchasedBrands?.[0] || ""}
                  onChange={(val) =>
                    setSegmentRules({
                      ...segmentRules,
                      purchasedBrands: val ? [val] : undefined,
                    })
                  }
                  options={brandDropdownOptions}
                  placeholder="Any brand"
                  searchPlaceholder="Search brand..."
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                    City
                  </label>
                  <input
                    type="text"
                    value={segmentRules.city || ""}
                    onChange={(e) =>
                      setSegmentRules({ ...segmentRules, city: e.target.value || undefined })
                    }
                    placeholder="e.g. Pune"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                    State
                  </label>
                  <input
                    type="text"
                    value={segmentRules.state || ""}
                    onChange={(e) =>
                      setSegmentRules({ ...segmentRules, state: e.target.value || undefined })
                    }
                    placeholder="e.g. Maharashtra"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                    Min Order Value (&#8377;)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={segmentRules.minOrderValue ?? ""}
                    onChange={(e) =>
                      setSegmentRules({
                        ...segmentRules,
                        minOrderValue: e.target.value === "" ? undefined : Number(e.target.value),
                      })
                    }
                    placeholder="e.g. 3000"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                    Repeat Buyers (Min Orders)
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={segmentRules.minOrdersCount ?? ""}
                    onChange={(e) =>
                      setSegmentRules({
                        ...segmentRules,
                        minOrdersCount: e.target.value === "" ? undefined : Number(e.target.value),
                      })
                    }
                    placeholder="e.g. 2"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-semibold text-slate-600 mb-1">
                  Order Status (defaults to paid orders)
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {(segmentOptions?.orderStatuses || ["confirmed", "shipped", "delivered"]).map((st) => {
                    const selected = (segmentRules.orderStatuses || []).includes(st);
                    return (
                      <button
                        key={st}
                        type="button"
                        onClick={() => toggleArrayRule("orderStatuses", st)}
                        className={`px-2 py-0.5 rounded border text-[10px] font-semibold capitalize ${
                          selected
                            ? "bg-slate-900 text-white border-slate-900"
                            : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                        }`}
                      >
                        {st.replace("_", " ")}
                      </button>
                    );
                  })}
                </div>
              </div>

              {(segmentOptions?.sources || []).length > 0 && (
                <div>
                  <label className="block text-[10px] font-semibold text-slate-600 mb-1">
                    Signup Source
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {(segmentOptions?.sources || []).map((src) => {
                      const selected = (segmentRules.sources || []).includes(src);
                      return (
                        <button
                          key={src}
                          type="button"
                          onClick={() => toggleArrayRule("sources", src)}
                          className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${
                            selected
                              ? "bg-blue-600 text-white border-blue-600"
                              : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                          }`}
                        >
                          {src}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Mode 4: Specific Email(s) */}
      {audienceType === "emails" && (
        <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="text-[11px] font-semibold text-slate-700">
              Type 1 email (or paste multiple):
            </label>
            <span className="text-[10px] font-semibold text-slate-500">
              {parsedEmailsCount} valid email(s)
            </span>
          </div>
          <textarea
            value={targetEmailsText}
            onChange={(e) => setTargetEmailsText(e.target.value)}
            rows={2}
            placeholder="rider@gmail.com"
            className="w-full px-2.5 py-2 border border-slate-300 rounded-md text-xs focus:outline-none focus:ring-2 focus:ring-brand"
          />
        </div>
      )}

      {/* Step 2: How fast should we send? */}
      <div className="border-t border-slate-200 pt-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
            <Sliders className="w-3.5 h-3.5 text-brand" />
            2. How many emails per batch?
          </span>
          <div className="flex items-center gap-1">
            {BATCH_SIZE_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setBatchSize(preset)}
                className={`px-2 py-0.5 rounded text-[10px] font-bold border transition-colors ${
                  batchSize === preset
                    ? "bg-slate-900 text-white border-slate-900"
                    : "bg-white text-slate-600 border-slate-300 hover:bg-slate-100"
                }`}
              >
                {preset}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
              Emails per batch
            </label>
            <input
              type="number"
              min={1}
              max={2000}
              value={batchSize}
              onChange={(e) =>
                setBatchSize(Math.max(1, Math.min(2000, Number(e.target.value) || 1)))
              }
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md text-xs bg-white"
            />
          </div>
          <div>
            <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
              Gap between batches (min)
            </label>
            <input
              type="number"
              min={0}
              max={1440}
              value={batchIntervalMinutes}
              onChange={(e) =>
                setBatchIntervalMinutes(Math.max(0, Math.min(1440, Number(e.target.value) || 0)))
              }
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md text-xs bg-white"
            />
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowAdvancedDelivery((v) => !v)}
          className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-slate-900"
        >
          {showAdvancedDelivery ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          {showAdvancedDelivery ? "Hide extra delivery rules" : "More rules (Cooldown skip, IST daytime window)"}
        </button>

        {showAdvancedDelivery && (
          <div className="bg-white border border-slate-200 rounded-md p-2.5 space-y-2.5">
            <div>
              <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                Cooldown: Skip anyone emailed in last (hours)
              </label>
              <input
                type="number"
                min={0}
                max={720}
                value={cooldownHours}
                onChange={(e) =>
                  setCooldownHours(Math.max(0, Math.min(720, Number(e.target.value) || 0)))
                }
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md text-xs bg-white"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={sendWindowEnabled}
                  onChange={(e) => setSendWindowEnabled(e.target.checked)}
                  className="rounded border-slate-300 text-brand focus:ring-brand"
                />
                <Clock className="w-3 h-3 text-slate-500" />
                Only send during daytime (IST)
              </label>
              {sendWindowEnabled && (
                <div className="flex items-center gap-1.5 text-[11px]">
                  <input
                    type="number"
                    min={0}
                    max={23}
                    value={sendWindowStartHour}
                    onChange={(e) => setSendWindowStartHour(Math.max(0, Math.min(23, Number(e.target.value) || 0)))}
                    className="w-14 px-2 py-1 border border-slate-300 rounded bg-white text-xs"
                  />
                  <span className="text-slate-500">to</span>
                  <input
                    type="number"
                    min={1}
                    max={24}
                    value={sendWindowEndHour}
                    onChange={(e) => setSendWindowEndHour(Math.max(1, Math.min(24, Number(e.target.value) || 21)))}
                    className="w-14 px-2 py-1 border border-slate-300 rounded bg-white text-xs"
                  />
                  <span className="text-slate-500">IST</span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Dedicated SES Rate Limit & Headroom Notice */}
        <div className="bg-blue-50 border border-blue-200 rounded-md px-3 py-2 flex items-start gap-2 text-[11px] text-blue-900">
          <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
          <div className="space-y-0.5 leading-snug">
            <p className="font-semibold">
              OTP &amp; Order Emails Protected &bull; Speed:{" "}
              {queueStatus?.maxPerSec
                ? `${queueStatus.maxPerSec} email(s)/sec`
                : "4 email(s)/sec (default)"}
            </p>
            <p className="text-blue-800/90">
              No setup needed — newsletters are auto-capped so OTP, order &amp; shipping emails always send instantly. (Only if your AWS SES limit is under 5/sec, add <code className="px-1 py-0.5 rounded bg-blue-100 font-mono text-[10px]">NEWSLETTER_MAX_PER_SEC=2</code> in <code className="px-1 py-0.5 rounded bg-blue-100 font-mono text-[10px]">backend/.env</code>.)
            </p>
          </div>
        </div>
      </div>

      {/* Live Dry-Run Preview Result */}
      {preview && (
        <div className="bg-white border border-emerald-200 rounded-lg p-3 text-xs space-y-1.5">
          <div className="flex flex-wrap items-center gap-3 font-semibold text-slate-800">
            <span className="text-emerald-700">Ready to send: {preview.eligibleCount}</span>
            <span className="text-slate-500">Matched: {preview.totalMatched}</span>
            {preview.suppressedCount > 0 && (
              <span className="text-amber-700">Unsubscribed: {preview.suppressedCount}</span>
            )}
            {preview.cooldownSkippedCount > 0 && (
              <span className="text-blue-700">Cooldown skipped: {preview.cooldownSkippedCount}</span>
            )}
          </div>
          <p className="text-[11px] text-slate-600">
            Will send in <strong>{preview.estimatedBatches} batch(es)</strong> of up to{" "}
            <strong>{batchSize}</strong>
            {preview.estimatedBatches > 1
              ? ` (~${preview.estimatedDurationMinutes} min total, every ${batchIntervalMinutes} min)`
              : " (single batch)"}
            . OTPs &amp; order emails run separately.
          </p>
          {preview.sampleEmails.length > 0 && (
            <p className="text-[10px] text-slate-500 truncate">
              Sample: {preview.sampleEmails.join(", ")}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
