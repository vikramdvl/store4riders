"use client";

import React, { useState, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { ConfirmModal, useConfirmDialog } from "@/components/ui/ConfirmModal";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { RichTextEditor } from "@/components/ui/RichTextEditor";
import { revalidateStorefrontPaths } from "@/core/utils/revalidateStorefront";
import { cleanRichContent } from "@/core/utils/cleanRichContent";
import {
  FileText,
  Save,
  RotateCcw,
  Eye,
  Edit3,
  AlertTriangle,
  Info,
  ExternalLink,
  Code2,
} from "lucide-react";
import Button from "@/components/ui/Button";
import { apiClient } from "@/core/api/client";
import { IPolicyPageConfig } from "@store4riders/shared-types";
import { useQueryClient } from "@tanstack/react-query";
import { ImageUploadWebP } from "./ImageUploadWebP";
import { OFFICIAL_PAGE_DEFINITIONS } from "./AdminPolicyPagesSettings.defaults";

const DEFAULT_GPAY_PAYMENT_DETAILS = {
  phone: "9834999284",
  vpa: "9834999284@okbizaxis",
  accountName: "Motohive Media Pvt. Ltd.",
  accountType: "Current account",
  accountNumber: "916020025974548",
  bank: "Axis Bank - APPA BALWANT CH PUNE MH",
  ifsc: "UTIB0002840",
  qrImageUrl: "/images/payment/Store4Riders-UPI-details.webp",
};

const POLICY_SLUG_ALIASES: Record<string, string> = {
  returns: "returns-replacements-store4riders",
  shipping: "shipping-policies-store4riders",
  terms: "store4riders-conditions-of-use-and-sale",
  privacy: "privacy-policy-cookie-restriction-mode",
  legal: "legal-stuff",
  "store-policies": "store4riders-store-policies",
  "about-us": "about-us-store4riders",
  "contact-us": "contact-store4riders",
  contact: "contact-store4riders",
};

function resolvePolicySlug(rawSlug?: string | null): string {
  const normalized = (rawSlug || "").trim().toLowerCase();
  const mapped = POLICY_SLUG_ALIASES[normalized] || normalized;
  if (mapped && OFFICIAL_PAGE_DEFINITIONS.some((d) => d.slug === mapped)) {
    return mapped;
  }
  return OFFICIAL_PAGE_DEFINITIONS[0]?.slug || "returns-replacements-store4riders";
}

export function AdminPolicyPagesSettings() {
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();
  const pageParam = searchParams.get("page");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const {
    confirmState,
    isConfirmLoading,
    askConfirm,
    closeConfirm,
    handleConfirm,
  } = useConfirmDialog();
  const [activeSlug, setActiveSlug] = useState<string>(() => resolvePolicySlug(pageParam));
  const [editorMode, setEditorMode] = useState<"visual" | "html" | "preview">("visual");

  useEffect(() => {
    if (pageParam) {
      setActiveSlug(resolvePolicySlug(pageParam));
    }
  }, [pageParam]);

  // State holding all policy pages
  const [pagesMap, setPagesMap] = useState<Record<string, IPolicyPageConfig>>({});

  useEffect(() => {
    fetchSettings();
  }, []);

  const fetchSettings = async () => {
    try {
      setLoading(true);
      const res = await apiClient.get<{ data: any }>("/settings");
      const existingPages: IPolicyPageConfig[] = res.data?.data?.policyPages || [];

      const initialMap: Record<string, IPolicyPageConfig> = {};

      OFFICIAL_PAGE_DEFINITIONS.forEach((def) => {
        const found = existingPages.find(
          (p) =>
            p?.slug === def.slug ||
            (typeof p?.slug === "string" && POLICY_SLUG_ALIASES[p.slug] === def.slug)
        );
        if (found) {
          initialMap[def.slug] = { ...found, slug: def.slug };
        } else {
          // Initialize with default template values
          initialMap[def.slug] = {
            slug: def.slug,
            title: def.defaultTitle,
            subtitle: def.defaultSubtitle,
            badge: def.defaultBadge,
            lastUpdated: "October 2026",
            summaryAlertTitle: def.defaultAlert?.title || "",
            summaryAlertText: def.defaultAlert?.text || "",
            summaryAlertType: def.defaultAlert?.type || "info",
            contentHtml: def.defaultHtml,
            isActive: true,
          };
        }
      });

      setPagesMap(initialMap);
    } catch (err: any) {
      toast.error("Failed to load page content settings");
    } finally {
      setLoading(false);
    }
  };

  const currentDef =
    OFFICIAL_PAGE_DEFINITIONS.find((d) => d.slug === activeSlug) ??
    OFFICIAL_PAGE_DEFINITIONS[0];
  const currentPage = pagesMap[currentDef.slug] || pagesMap[activeSlug] || {
    slug: currentDef.slug,
    title: currentDef.defaultTitle,
    subtitle: currentDef.defaultSubtitle,
    badge: currentDef.defaultBadge,
    lastUpdated: "October 2026",
    summaryAlertTitle: currentDef.defaultAlert?.title || "",
    summaryAlertText: currentDef.defaultAlert?.text || "",
    summaryAlertType: currentDef.defaultAlert?.type || "info",
    contentHtml: currentDef.defaultHtml,
    isActive: true,
  };

  const updateCurrentPage = (field: keyof IPolicyPageConfig, value: any) => {
    setPagesMap((prev) => ({
      ...prev,
      [activeSlug]: {
        ...currentPage,
        [field]: value,
      },
    }));
  };

  const handleResetToDefault = () => {
    askConfirm({
      title: "Reset Policy Page",
      message: `Reset "${currentDef.name}" to the official Store4Riders default content? Any unsaved edits will be replaced with official copy.`,
      confirmLabel: "Reset",
      variant: "warning",
      onConfirm: () => {
        setPagesMap((prev) => ({
          ...prev,
          [activeSlug]: {
            slug: currentDef.slug,
            title: currentDef.defaultTitle,
            subtitle: currentDef.defaultSubtitle,
            badge: currentDef.defaultBadge,
            lastUpdated: "October 2026",
            summaryAlertTitle: currentDef.defaultAlert?.title || "",
            summaryAlertText: currentDef.defaultAlert?.text || "",
            summaryAlertType: currentDef.defaultAlert?.type || "info",
            contentHtml: currentDef.defaultHtml,
            isActive: true,
          },
        }));
        toast.info(`Loaded default template for ${currentDef.name}`);
      },
    });
  };

  const handleSave = async () => {
    try {
      setSaving(true);
      const policyPagesArray = Object.values(pagesMap);

      await apiClient.put("/settings", {
        policyPages: policyPagesArray,
      });

      queryClient.invalidateQueries({ queryKey: ["publicSettings"] });
      queryClient.invalidateQueries({ queryKey: ["settings"] });
      const aliasPaths = Object.keys(POLICY_SLUG_ALIASES).map((a) => `/${a}`);
      revalidateStorefrontPaths([
        ...policyPagesArray.map((p) =>
          p?.slug ? (p.slug.startsWith("/") ? p.slug : `/${p.slug}`) : undefined
        ),
        ...aliasPaths,
      ]);

      toast.success("Policy & page contents saved successfully! Live website updated.");
    } catch (err: any) {
      toast.error(err?.response?.data?.error || err?.response?.data?.message || err?.message || "Failed to save page contents");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-white rounded-xl border border-neutral-200 p-12 flex items-center justify-center min-h-[350px]">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-3 border-brand border-t-transparent rounded-full animate-spin" />
          <p className="text-sm text-neutral-500 font-medium">Loading policy pages...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Header Card */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-6 rounded-xl border border-neutral-200 shadow-xs">
        <div>
          <h2 className="text-lg font-bold text-neutral-900 flex items-center gap-2">
            <FileText className="w-5 h-5 text-brand" />
            <span>Policy &amp; Page Content Editor</span>
          </h2>
          <p className="text-xs text-neutral-500 mt-1">
            Easily update text, headings, clauses, and alert banners for all 12 store policy pages using the Visual Rich Editor or HTML mode.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleResetToDefault}
            className="px-4 py-2 text-xs font-semibold rounded-lg border border-neutral-300 text-neutral-600 hover:text-red-600 hover:border-red-300 transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset to Official Default</span>
          </button>

          <Button
            onClick={handleSave}
            disabled={saving}
            className="bg-brand hover:bg-brand/90 text-white text-xs px-5 py-2 rounded-lg font-bold flex items-center gap-1.5 shadow-sm"
          >
            {saving ? (
              <>
                <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                <span>Saving...</span>
              </>
            ) : (
              <>
                <Save className="w-4 h-4" />
                <span>Save All Pages</span>
              </>
            )}
          </Button>
        </div>
      </div>

      {/* Page Selector Tabs */}
      <div className="bg-white rounded-xl border border-neutral-200 p-4 shadow-xs space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-neutral-100 pb-2">
          <div className="text-xs font-bold text-neutral-800 uppercase tracking-wider flex items-center gap-2">
            <span>Select Page to Edit ({OFFICIAL_PAGE_DEFINITIONS.length} Pages Available)</span>
            <span className="text-[10px] bg-slate-100 text-slate-600 px-2 py-0.5 rounded font-normal normal-case">
              Includes About Us, Contact Us, Returns, Shipping, Policies &amp; Guides
            </span>
          </div>
          <span className="text-xs text-neutral-500 font-medium">
            Active: <strong className="text-brand font-bold">{currentDef.name}</strong> (<code className="text-xs font-mono">/{currentDef.slug}</code>)
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          {OFFICIAL_PAGE_DEFINITIONS.map((def) => {
            const isActive = activeSlug === def.slug;
            const Icon = def.icon;
            return (
              <button
                key={def.slug}
                type="button"
                onClick={() => setActiveSlug(def.slug)}
                className={`px-3 py-2 rounded-lg text-xs font-bold flex items-center gap-2 transition-all cursor-pointer ${
                  isActive
                    ? "bg-brand text-white shadow-xs ring-2 ring-brand/30"
                    : "bg-neutral-100 text-neutral-700 hover:bg-neutral-200 hover:text-neutral-900 border border-neutral-200/60"
                }`}
              >
                <Icon size={14} className={isActive ? "text-white" : "text-neutral-500"} />
                <span>{def.name}</span>
                <span className={`text-[10px] px-1.5 py-0.2 rounded font-mono ${
                  isActive ? "bg-white/20 text-white" : "bg-neutral-200 text-neutral-600"
                }`}>
                  /{def.slug}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Editor & Preview Split Panel */}
      <div className="bg-white rounded-xl border border-neutral-200 shadow-xs overflow-hidden">
        {/* Sub-Header Toolbar with 3 Modes */}
        <div className="p-4 bg-neutral-50 border-b border-neutral-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-neutral-800">
              Editing: <span className="text-brand">/{currentPage.slug || currentDef.slug}</span> ({currentDef.name})
            </span>
            <a
              href={`/${currentPage.slug || currentDef.slug}`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[11px] text-blue-600 hover:underline flex items-center gap-1 font-medium ml-2"
            >
              <span>View Live Page</span>
              <ExternalLink size={11} />
            </a>
          </div>

          {/* 3-Mode Switcher */}
          <div className="flex items-center bg-neutral-200/80 p-0.5 rounded-lg text-xs">
            <button
              type="button"
              onClick={() => setEditorMode("visual")}
              className={`px-3 py-1.5 rounded-md font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                editorMode === "visual" ? "bg-white text-neutral-900 shadow-2xs" : "text-neutral-600 hover:text-neutral-900"
              }`}
            >
              <Edit3 size={13} className="text-brand" />
              <span>Visual Rich Editor</span>
            </button>
            <button
              type="button"
              onClick={() => setEditorMode("html")}
              className={`px-3 py-1.5 rounded-md font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                editorMode === "html" ? "bg-white text-neutral-900 shadow-2xs" : "text-neutral-600 hover:text-neutral-900"
              }`}
            >
              <Code2 size={13} className="text-blue-600" />
              <span>HTML Source</span>
            </button>
            <button
              type="button"
              onClick={() => setEditorMode("preview")}
              className={`px-3 py-1.5 rounded-md font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                editorMode === "preview" ? "bg-white text-neutral-900 shadow-2xs" : "text-neutral-600 hover:text-neutral-900"
              }`}
            >
              <Eye size={13} className="text-emerald-600" />
              <span>Storefront Preview</span>
            </button>
          </div>
        </div>

        {/* Content Body Based on Selected Mode */}
        <div className="p-6 space-y-6">
          {/* Metadata Controls Grid */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-semibold text-neutral-700 mb-1">Page Title (H1)</label>
              <input
                type="text"
                value={currentPage.title}
                onChange={(e) => updateCurrentPage("title", e.target.value)}
                placeholder="Page Title"
                className="w-full text-xs p-2.5 bg-white border border-neutral-200 rounded-lg font-bold focus:outline-none focus:border-brand"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-neutral-700 mb-1">
                Canonical URL Path (Fixed)
              </label>
              <div className="flex items-center">
                <span className="text-xs text-neutral-400 font-mono px-2 py-2.5 bg-neutral-100 border border-r-0 border-neutral-200 rounded-l-lg select-none">/</span>
                <input
                  type="text"
                  value={currentDef.slug}
                  readOnly
                  aria-label="Canonical URL Path"
                  title="Canonical URL is fixed for SEO and footer link integrity. Use Page Redirects (301/302) to redirect another URL here."
                  className="w-full text-xs p-2.5 bg-neutral-100 text-neutral-600 border border-neutral-200 rounded-r-lg font-mono cursor-not-allowed focus:outline-none"
                />
              </div>
              <p className="text-[10px] text-neutral-400 mt-1">
                Fixed for SEO. To redirect an old URL here, use Page Redirects.
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-neutral-700 mb-1">Badge Pill Text</label>
              <input
                type="text"
                value={currentPage.badge || ""}
                onChange={(e) => updateCurrentPage("badge", e.target.value)}
                placeholder="e.g. Size & Fit Guarantee"
                className="w-full text-xs p-2.5 bg-white border border-neutral-200 rounded-lg focus:outline-none focus:border-brand"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-neutral-700 mb-1">Last Updated Tag</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={currentPage.lastUpdated || ""}
                  onChange={(e) => updateCurrentPage("lastUpdated", e.target.value)}
                  placeholder="e.g. October 2026"
                  className="w-full text-xs p-2.5 bg-white border border-neutral-200 rounded-lg focus:outline-none focus:border-brand"
                />
                <button
                  type="button"
                  onClick={() => {
                    const today = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" }).format(new Date());
                    updateCurrentPage("lastUpdated", today);
                  }}
                  className="shrink-0 px-2.5 py-1 text-[11px] bg-neutral-100 hover:bg-neutral-200 rounded-lg font-medium text-neutral-700 cursor-pointer"
                >
                  Today
                </button>
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-neutral-700 mb-1">Page Subtitle (Overview)</label>
            <textarea
              rows={2}
              value={currentPage.subtitle || ""}
              onChange={(e) => updateCurrentPage("subtitle", e.target.value)}
              placeholder="Brief summary sentence explaining the policy..."
              className="w-full text-xs p-2.5 bg-white border border-neutral-200 rounded-lg focus:outline-none focus:border-brand leading-relaxed"
            />
          </div>

          {/* Highlight Alert Box Config */}
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
            <span className="text-xs font-bold text-neutral-800 flex items-center gap-1.5">
              <AlertTriangle size={14} className="text-amber-600" />
              <span>Highlight Alert Card (Displayed prominently inside Page Hero)</span>
            </span>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-neutral-600 mb-1">Alert Style</label>
                <SearchableSelect
                  value={currentPage.summaryAlertType || "info"}
                  onChange={(val) => updateCurrentPage("summaryAlertType", val)}
                  searchable={false}
                  ariaLabel="Alert Style"
                  buttonClassName="!text-xs !p-2 !border-neutral-200"
                  options={[
                    { label: "Info (Blue)", value: "info" },
                    { label: "Warning (Amber)", value: "warning" },
                    { label: "Success (Emerald)", value: "success" },
                    { label: "Brand Accent (Red)", value: "brand" },
                  ]}
                />
              </div>

              <div className="md:col-span-3">
                <label className="block text-[11px] font-semibold text-neutral-600 mb-1">Alert Headline</label>
                <input
                  type="text"
                  value={currentPage.summaryAlertTitle || ""}
                  onChange={(e) => updateCurrentPage("summaryAlertTitle", e.target.value)}
                  placeholder="e.g. Strict Exchange-Only Policy"
                  className="w-full text-xs p-2 bg-white border border-neutral-200 rounded-lg font-bold focus:outline-none focus:border-brand"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-neutral-600 mb-1">Alert Message</label>
              <textarea
                rows={2}
                value={currentPage.summaryAlertText || ""}
                onChange={(e) => updateCurrentPage("summaryAlertText", e.target.value)}
                placeholder="Key notice or summary text displayed prominently in the alert card..."
                className="w-full text-xs p-2 bg-white border border-neutral-200 rounded-lg focus:outline-none focus:border-brand"
              />
            </div>
          </div>

          {/* Payment & QR Details (only for Gpay / PhonePay page) */}
          {activeSlug === "googlepay-phonepay" && (() => {
            const pd = {
              ...DEFAULT_GPAY_PAYMENT_DETAILS,
              ...((currentPage as any).paymentDetails || {}),
            };
            const updatePaymentDetail = (field: string, val: string) => {
              updateCurrentPage("paymentDetails" as any, { ...pd, [field]: val });
            };
            return (
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-800">
                    UPI, Bank &amp; QR Code Details
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Displayed in the interactive payment cards above the rich editor content
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-neutral-600 mb-1">GooglePay / PhonePay Number</label>
                    <input
                      type="text"
                      value={pd.phone}
                      onChange={(e) => updatePaymentDetail("phone", e.target.value)}
                      className="w-full text-xs p-2 bg-white border border-neutral-200 rounded-lg font-medium focus:outline-none focus:border-brand"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-neutral-600 mb-1">Official UPI ID / VPA</label>
                    <input
                      type="text"
                      value={pd.vpa}
                      onChange={(e) => updatePaymentDetail("vpa", e.target.value)}
                      className="w-full text-xs p-2 bg-white border border-neutral-200 rounded-lg font-medium focus:outline-none focus:border-brand"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-neutral-600 mb-1">Account Name</label>
                    <input
                      type="text"
                      value={pd.accountName}
                      onChange={(e) => updatePaymentDetail("accountName", e.target.value)}
                      className="w-full text-xs p-2 bg-white border border-neutral-200 rounded-lg font-medium focus:outline-none focus:border-brand"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-neutral-600 mb-1">Account Type</label>
                    <input
                      type="text"
                      value={pd.accountType}
                      onChange={(e) => updatePaymentDetail("accountType", e.target.value)}
                      className="w-full text-xs p-2 bg-white border border-neutral-200 rounded-lg font-medium focus:outline-none focus:border-brand"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-neutral-600 mb-1">Account Number</label>
                    <input
                      type="text"
                      value={pd.accountNumber}
                      onChange={(e) => updatePaymentDetail("accountNumber", e.target.value)}
                      className="w-full text-xs p-2 bg-white border border-neutral-200 rounded-lg font-medium focus:outline-none focus:border-brand"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-neutral-600 mb-1">IFSC Code</label>
                    <input
                      type="text"
                      value={pd.ifsc}
                      onChange={(e) => updatePaymentDetail("ifsc", e.target.value)}
                      className="w-full text-xs p-2 bg-white border border-neutral-200 rounded-lg font-medium focus:outline-none focus:border-brand"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-[11px] font-semibold text-neutral-600 mb-1">Bank Name &amp; Branch</label>
                    <input
                      type="text"
                      value={pd.bank}
                      onChange={(e) => updatePaymentDetail("bank", e.target.value)}
                      className="w-full text-xs p-2 bg-white border border-neutral-200 rounded-lg font-medium focus:outline-none focus:border-brand"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-neutral-600 mb-1">QR Code Standee Image</label>
                  <ImageUploadWebP
                    value={pd.qrImageUrl || ""}
                    onChange={(url) => updatePaymentDetail("qrImageUrl", url)}
                    label="Upload QR Code Image"
                  />
                </div>
              </div>
            );
          })()}

          {/* Editor Area based on editorMode */}
          {editorMode === "visual" && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-bold text-neutral-800 flex items-center gap-1.5">
                  <Edit3 size={14} className="text-brand" />
                  <span>Visual Rich Text Editor (Type normally, select text &amp; format)</span>
                </label>
                <button
                  type="button"
                  onClick={() => setEditorMode("html")}
                  className="text-xs text-blue-600 hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <Code2 size={12} />
                  <span>Switch to Raw HTML Mode</span>
                </button>
              </div>

              <RichTextEditor
                key={currentPage.slug}
                value={currentPage.contentHtml || ""}
                onChange={(newHtml) => updateCurrentPage("contentHtml", newHtml)}
                placeholder="Write or paste formatted policy content, tables, images, or YouTube videos..."
                minHeight="420px"
                showSeoTip={false}
              />

              <p className="text-[11px] text-neutral-500">
                💡 Tip: Paste formatted content from ChatGPT/Word/Docs, click <strong>Video</strong> / <strong>Image</strong>, or use <strong>+ Templates</strong> (including 2-column Image + Explanation).
              </p>
            </div>
          )}

          {editorMode === "html" && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-bold text-neutral-800 flex items-center gap-1.5">
                  <Code2 size={14} className="text-blue-600" />
                  <span>HTML Source Code Mode (Direct code editing)</span>
                </label>
                <button
                  type="button"
                  onClick={() => setEditorMode("visual")}
                  className="text-xs text-brand hover:underline flex items-center gap-1 cursor-pointer font-bold"
                >
                  <Edit3 size={12} />
                  <span>Switch Back to Visual Rich Editor</span>
                </button>
              </div>

              <textarea
                rows={18}
                value={currentPage.contentHtml || ""}
                onChange={(e) => updateCurrentPage("contentHtml", e.target.value)}
                placeholder="<h2>1. Section Title</h2><p>Content text...</p>"
                className="w-full text-xs font-mono p-4 bg-slate-900 text-emerald-400 border border-neutral-700 rounded-xl focus:outline-none focus:border-brand leading-relaxed"
              />
            </div>
          )}

          {editorMode === "preview" && (
            <div className="p-8 bg-slate-50 min-h-[500px] rounded-xl border border-neutral-200">
              <div className="max-w-4xl mx-auto bg-white rounded-2xl border border-slate-200 p-8 shadow-xs space-y-6">
                <div>
                  <div className="flex items-center gap-2 mb-3">
                    <span className="px-3 py-1 rounded-full bg-brand/10 text-brand text-xs font-bold uppercase">
                      {currentPage.badge || "Official Policy"}
                    </span>
                    <span className="text-xs text-slate-500 bg-slate-100 px-2.5 py-0.5 rounded-full">
                      Last Updated: {currentPage.lastUpdated || "October 2026"}
                    </span>
                  </div>
                  <h1 className="text-3xl font-black text-slate-900">{currentPage.title}</h1>
                  {currentPage.subtitle && (
                    <p className="text-slate-600 text-sm mt-2">{currentPage.subtitle}</p>
                  )}
                </div>

                {currentPage.summaryAlertText && (
                  <div className={`p-4 rounded-xl border flex items-start gap-3 text-xs sm:text-sm ${
                    currentPage.summaryAlertType === "warning"
                      ? "bg-amber-50 border-amber-200 text-amber-900"
                      : currentPage.summaryAlertType === "brand"
                      ? "bg-brand/5 border-brand/20 text-brand-dark"
                      : currentPage.summaryAlertType === "success"
                      ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                      : "bg-blue-50 border-blue-200 text-blue-900"
                  }`}>
                    <Info className="w-5 h-5 text-brand shrink-0 mt-0.5" />
                    <div>
                      {currentPage.summaryAlertTitle && (
                        <div className="font-bold mb-0.5">{currentPage.summaryAlertTitle}</div>
                      )}
                      <div>{currentPage.summaryAlertText}</div>
                    </div>
                  </div>
                )}

                <div
                  className="policy-prose s4r-rich-content break-words max-w-none text-slate-700 text-sm leading-relaxed border-t border-slate-100 pt-6"
                  dangerouslySetInnerHTML={{
                    __html: currentPage.contentHtml
                      ? cleanRichContent(currentPage.contentHtml, { preserveFaqs: true })
                      : "<p class='italic text-slate-400'>No content written yet.</p>",
                  }}
                />
              </div>
            </div>
          )}
        </div>
      </div>

      <ConfirmModal
        state={confirmState}
        isLoading={isConfirmLoading}
        onClose={closeConfirm}
        onConfirm={handleConfirm}
      />
    </div>
  );
}
