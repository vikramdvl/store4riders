"use client";

import React, { useState, useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/core/api/client";
import { revalidateStorefrontPaths } from "@/core/utils/revalidateStorefront";
import { toast } from "sonner";
import Button from "@/components/ui/Button";
import { ConfirmModal, useConfirmDialog } from "@/components/ui/ConfirmModal";
import {
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  RotateCcw,
  Save,
  ExternalLink,
  Layers,
  FileText,
  Mail,
  Shield,
  Eye,
  CheckCircle2,
} from "lucide-react";
import { IFooterConfig, IFooterLink } from "@store4riders/shared-types";

export const STORE_ROUTE_PRESETS = [
  { label: "Exchange & Returns", url: "/returns-replacements-store4riders" },
  { label: "Exchange & Returns (Short)", url: "/returns" },
  { label: "Warranty", url: "/warranty" },
  { label: "Conditions of Sale & Use", url: "/store4riders-conditions-of-use-and-sale" },
  { label: "Conditions of Sale & Use (Short)", url: "/terms" },
  { label: "Privacy and Cookie Policy", url: "/privacy-policy-cookie-restriction-mode" },
  { label: "Privacy Policy (Short)", url: "/privacy" },
  { label: "Legal Information", url: "/legal-stuff" },
  { label: "Legal Information (Short)", url: "/legal" },
  { label: "Shipping Policies", url: "/shipping-policies-store4riders" },
  { label: "Shipping Policies (Short)", url: "/shipping" },
  { label: "Store Policies", url: "/store4riders-store-policies" },
  { label: "Store Policies (Short)", url: "/store-policies" },
  { label: "About us", url: "/about-us-store4riders" },
  { label: "About us (Short)", url: "/about-us" },
  { label: "Contact Us", url: "/contact-store4riders" },
  { label: "Contact Us (Short)", url: "/contact-us" },
  { label: "Your Account", url: "/account" },
  { label: "Wish List", url: "/account/wishlist" },
  { label: "Rider Assist", url: "/rider-assist" },
  { label: "Cash on Delivery", url: "/cash-on-delivery" },
  { label: "Store4Riders Gpay/PhonePay", url: "/googlepay-phonepay" },
  { label: "Collaboration", url: "/collaboration" },
  { label: "Gear Care Guide", url: "/care" },
  { label: "Sale & Offers", url: "/sale" },
];

const INITIAL_DEFAULTS: IFooterConfig = {
  aboutText: "",
  showContact: true,
  contactPhone: "",
  contactEmail: "",
  contactAddress: "",
  showSocialLinks: true,
  column1Title: "EXCHANGE & REPLACEMENTS",
  column1Links: [
    { label: "Exchange & Replacements", url: "/returns-replacements-store4riders", openInNewTab: false },
    { label: "Warranty", url: "/warranty", openInNewTab: false },
    { label: "Shipping Policies", url: "/shipping-policies-store4riders", openInNewTab: false },
  ],
  column2Title: "SUPPORT AND SERVICES",
  column2Links: [
    { label: "Your Account", url: "/account", openInNewTab: false },
    { label: "Wish List", url: "/account/wishlist", openInNewTab: false },
    { label: "Rider Assist", url: "/rider-assist", openInNewTab: false },
    { label: "Cash on Delivery", url: "/cash-on-delivery", openInNewTab: false },
    { label: "Store4Riders Gpay/PhonePay", url: "/googlepay-phonepay", openInNewTab: false },
    { label: "Collaboration", url: "/collaboration", openInNewTab: false },
  ],
  column3Title: "POLICIES & LEGAL",
  column3Links: [
    { label: "Conditions of Sale & Use", url: "/store4riders-conditions-of-use-and-sale", openInNewTab: false },
    { label: "Privacy and Cookie Policy", url: "/privacy-policy-cookie-restriction-mode", openInNewTab: false },
    { label: "Legal", url: "/legal-stuff", openInNewTab: false },
    { label: "Store Policies", url: "/store4riders-store-policies", openInNewTab: false },
  ],
  column4Title: "ABOUT US",
  column4Links: [
    { label: "About us", url: "/about-us-store4riders", openInNewTab: false },
    { label: "Contact Us", url: "/contact-store4riders", openInNewTab: false },
  ],
  newsletterTitle: "SUBSCRIBE US",
  newsletterSubtitle: "Get updates on new riding gear arrivals, exclusive discount coupons, and offers.",
  newsletterPlaceholder: "Enter your email address",
  copyrightText: "© {year} MotoHive Media Pvt. Ltd. (Store4Riders). All rights reserved.",
  bottomLinks: [
    { label: "Privacy Policy", url: "/privacy-policy-cookie-restriction-mode", openInNewTab: false },
    { label: "Terms of Service", url: "/store4riders-conditions-of-use-and-sale", openInNewTab: false },
    { label: "Exchange Policy", url: "/returns-replacements-store4riders", openInNewTab: false },
  ],
};

export function AdminFooterSettings() {
  const queryClient = useQueryClient();
  const [config, setConfig] = useState<IFooterConfig>(INITIAL_DEFAULTS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showPreview, setShowPreview] = useState(false);

  useEffect(() => {
    fetchSettings();
  }, []);

  const fetchSettings = async () => {
    try {
      const res = await apiClient.get("/admin/settings");
      if (res.data?.data) {
        const fetchedFooter = res.data.data.footerConfig || {};
        const policyUrls = new Set([
          "/terms",
          "/privacy",
          "/legal",
          "/store-policies",
          "/store4riders-store-policies",
          "/store4riders-conditions-of-use-and-sale",
        ]);
        const aboutUrls = new Set(["/about-us", "/contact-us"]);

        let c1Links = Array.isArray(fetchedFooter.column1Links)
          ? fetchedFooter.column1Links
          : INITIAL_DEFAULTS.column1Links;
        let c2Links = Array.isArray(fetchedFooter.column2Links)
          ? fetchedFooter.column2Links
          : INITIAL_DEFAULTS.column2Links;
        let c3Links = Array.isArray(fetchedFooter.column3Links)
          ? fetchedFooter.column3Links
          : undefined;
        let c4Links = Array.isArray(fetchedFooter.column4Links)
          ? fetchedFooter.column4Links
          : undefined;

        // Auto-extract policies from column1 if legacy
        if (c3Links === undefined && Array.isArray(c1Links)) {
          const policies = c1Links.filter((l: any) => policyUrls.has(l.url));
          if (policies.length > 0) {
            c3Links = policies;
            c1Links = c1Links.filter((l: any) => !policyUrls.has(l.url));
          }
        }
        // Auto-extract about from column2 if legacy
        if (c4Links === undefined && Array.isArray(c2Links)) {
          const about = c2Links.filter((l: any) => aboutUrls.has(l.url));
          if (about.length > 0) {
            c4Links = about;
            c2Links = c2Links.filter((l: any) => !aboutUrls.has(l.url));
          }
        }

        setConfig({
          aboutText: fetchedFooter.aboutText ?? "",
          showContact: fetchedFooter.showContact ?? true,
          contactPhone: fetchedFooter.contactPhone ?? "",
          contactEmail: fetchedFooter.contactEmail ?? "",
          contactAddress: fetchedFooter.contactAddress ?? "",
          showSocialLinks: fetchedFooter.showSocialLinks ?? true,
          column1Title: fetchedFooter.column1Title || INITIAL_DEFAULTS.column1Title,
          column1Links: c1Links,
          column2Title: fetchedFooter.column2Title || INITIAL_DEFAULTS.column2Title,
          column2Links: c2Links,
          column3Title: fetchedFooter.column3Title || INITIAL_DEFAULTS.column3Title,
          column3Links: c3Links ?? INITIAL_DEFAULTS.column3Links,
          column4Title: fetchedFooter.column4Title || INITIAL_DEFAULTS.column4Title,
          column4Links: c4Links ?? INITIAL_DEFAULTS.column4Links,
          newsletterTitle: fetchedFooter.newsletterTitle || INITIAL_DEFAULTS.newsletterTitle,
          newsletterSubtitle: fetchedFooter.newsletterSubtitle ?? INITIAL_DEFAULTS.newsletterSubtitle,
          newsletterPlaceholder: fetchedFooter.newsletterPlaceholder || INITIAL_DEFAULTS.newsletterPlaceholder,
          copyrightText: fetchedFooter.copyrightText || INITIAL_DEFAULTS.copyrightText,
          bottomLinks: Array.isArray(fetchedFooter.bottomLinks)
            ? fetchedFooter.bottomLinks
            : INITIAL_DEFAULTS.bottomLinks,
        });
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to load footer settings");
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setSaving(true);
    try {
      await apiClient.put("/admin/settings", {
        footerConfig: config,
      });
      await queryClient.invalidateQueries({ queryKey: ["publicSettings"] });
      await queryClient.invalidateQueries({ queryKey: ["admin-settings"] });
      await queryClient.invalidateQueries({ queryKey: ["settings"] });
      revalidateStorefrontPaths([
        "/",
        "/products",
        "/brands",
        "/guides",
        "/about-us-store4riders",
        "/contact-store4riders",
      ]);
      toast.success("Footer settings and navigation links saved successfully!");
    } catch (err: any) {
      toast.error(err.response?.data?.error || err.response?.data?.message || err.message || "Failed to save footer settings");
    } finally {
      setSaving(false);
    }
  };

  const {
    confirmState,
    isConfirmLoading,
    askConfirm,
    closeConfirm,
    handleConfirm,
  } = useConfirmDialog();

  const handleResetDefaults = () => {
    askConfirm({
      title: "Reset Footer Defaults",
      message: "Are you sure you want to reset all footer menus and text to the Store4Riders defaults?",
      confirmLabel: "Reset",
      variant: "warning",
      onConfirm: () => {
        setConfig({ ...INITIAL_DEFAULTS });
        toast.info("Reset to default footer configuration. Click Save to persist.");
      },
    });
  };

  // Helper functions for link management
  const addLink = (columnKey: "column1Links" | "column2Links" | "column3Links" | "column4Links" | "bottomLinks") => {
    setConfig((prev) => ({
      ...prev,
      [columnKey]: [
        ...(prev[columnKey] || []),
        { label: "New Link", url: "/", openInNewTab: false },
      ],
    }));
  };

  const updateLink = (
    columnKey: "column1Links" | "column2Links" | "column3Links" | "column4Links" | "bottomLinks",
    index: number,
    field: keyof IFooterLink,
    value: any
  ) => {
    setConfig((prev) => {
      const list = [...(prev[columnKey] || [])];
      list[index] = { ...list[index], [field]: value };
      return { ...prev, [columnKey]: list };
    });
  };

  const removeLink = (
    columnKey: "column1Links" | "column2Links" | "column3Links" | "column4Links" | "bottomLinks",
    index: number
  ) => {
    setConfig((prev) => {
      const list = [...(prev[columnKey] || [])];
      list.splice(index, 1);
      return { ...prev, [columnKey]: list };
    });
  };

  const moveLink = (
    columnKey: "column1Links" | "column2Links" | "column3Links" | "column4Links" | "bottomLinks",
    index: number,
    direction: "up" | "down"
  ) => {
    setConfig((prev) => {
      const list = [...(prev[columnKey] || [])];
      const targetIndex = direction === "up" ? index - 1 : index + 1;
      if (targetIndex < 0 || targetIndex >= list.length) return prev;
      const temp = list[index];
      list[index] = list[targetIndex];
      list[targetIndex] = temp;
      return { ...prev, [columnKey]: list };
    });
  };

  if (loading) {
    return (
      <div className="bg-white rounded-xl border border-neutral-200 p-12 flex items-center justify-center min-h-[350px]">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-3 border-brand border-t-transparent rounded-full animate-spin" />
          <p className="text-sm text-neutral-500 font-medium">Loading footer settings...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Top Header & Action Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-6 rounded-xl border border-neutral-200 shadow-xs">
        <div>
          <h2 className="text-lg font-bold text-neutral-900 flex items-center gap-2">
            <Layers className="w-5 h-5 text-brand" />
            <span>Footer Navigation & Content Settings</span>
          </h2>
          <p className="text-xs text-neutral-500 mt-1">
            Edit every link, column title, contact details, and newsletter copy in the store footer.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setShowPreview(!showPreview)}
            className="px-4 py-2 text-xs font-semibold rounded-lg border border-neutral-300 text-neutral-700 hover:bg-neutral-50 flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Eye className="w-4 h-4" />
            <span>{showPreview ? "Hide Preview" : "Live Preview"}</span>
          </button>

          <button
            type="button"
            onClick={handleResetDefaults}
            className="px-4 py-2 text-xs font-semibold rounded-lg border border-neutral-300 text-neutral-600 hover:text-red-600 hover:border-red-300 transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Defaults</span>
          </button>

          <Button
            onClick={() => handleSave()}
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
                <span>Save Footer</span>
              </>
            )}
          </Button>
        </div>
      </div>

      {/* Live Preview Bar (Collapsible) */}
      {showPreview && (
        <div className="bg-neutral-950 text-white rounded-xl p-6 border border-neutral-800 shadow-md animate-in fade-in duration-300">
          <div className="flex items-center justify-between pb-4 mb-4 border-b border-neutral-800 text-xs text-neutral-400">
            <span className="font-bold uppercase tracking-wider text-white">Live Storefront Preview</span>
            <span className="text-[11px] bg-neutral-800 px-2 py-0.5 rounded text-neutral-300">Desktop View</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-6 gap-6 text-xs">
            {/* Col 1 Preview */}
            <div className="space-y-2">
              <span className="font-bold text-white block">STORE LOGO</span>
              {config.aboutText && <p className="text-neutral-400 text-[11px]">{config.aboutText}</p>}
              {config.showContact && (
                <div className="text-neutral-400 space-y-1 text-[11px]">
                  <p>Contact Us: {config.contactPhone || "+91 7263007788"}</p>
                  <p>Email: {config.contactEmail || "contact@store4riders.com"}</p>
                  {config.contactAddress && <p>Address: {config.contactAddress}</p>}
                </div>
              )}
            </div>

            {/* Col 2 Preview: ABOUT US */}
            <div className="space-y-2">
              <span className="font-bold text-white block uppercase tracking-wider">{config.column4Title || "ABOUT US"}</span>
              <ul className="text-neutral-400 space-y-1.5 text-[11px]">
                {config.column4Links?.map((l, i) => (
                  <li key={i}>{l.label}</li>
                ))}
              </ul>
            </div>

            {/* Col 3 Preview: EXCHANGE & REPLACEMENTS */}
            <div className="space-y-2">
              <span className="font-bold text-white block uppercase tracking-wider">{config.column1Title || "EXCHANGE & REPLACEMENTS"}</span>
              <ul className="text-neutral-400 space-y-1.5 text-[11px]">
                {config.column1Links?.map((l, i) => (
                  <li key={i}>{l.label}</li>
                ))}
              </ul>
            </div>

            {/* Col 4 Preview: POLICIES & LEGAL */}
            <div className="space-y-2">
              <span className="font-bold text-white block uppercase tracking-wider">{config.column3Title || "POLICIES & LEGAL"}</span>
              <ul className="text-neutral-400 space-y-1.5 text-[11px]">
                {config.column3Links?.map((l, i) => (
                  <li key={i}>{l.label}</li>
                ))}
              </ul>
            </div>

            {/* Col 5 Preview: SUPPORT AND SERVICES */}
            <div className="space-y-2">
              <span className="font-bold text-white block uppercase tracking-wider">{config.column2Title || "SUPPORT AND SERVICES"}</span>
              <ul className="text-neutral-400 space-y-1.5 text-[11px]">
                {config.column2Links?.map((l, i) => (
                  <li key={i}>{l.label}</li>
                ))}
              </ul>
            </div>

            {/* Col 6 Preview: Newsletter */}
            <div className="space-y-2">
              <span className="font-bold text-white block uppercase tracking-wider">{config.newsletterTitle || "SUBSCRIBE US"}</span>
              <p className="text-neutral-400 text-[11px]">{config.newsletterSubtitle}</p>
              <div className="bg-[#4E5866] text-neutral-300 p-2 rounded text-[11px]">
                {config.newsletterPlaceholder || "Enter your email address"}
              </div>
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-neutral-800 text-[11px] text-neutral-500 flex justify-between">
            <span>{(config.copyrightText || "").replace(/\{year\}/g, new Date().getFullYear().toString())}</span>
            <div className="flex gap-4">
              {config.bottomLinks?.map((l, i) => (
                <span key={i}>{l.label}</span>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SECTION 1: COLUMN 1 BRAND, ABOUT & CONTACT OVERRIDES */}
      <div className="bg-white rounded-xl border border-neutral-200 p-6 shadow-xs space-y-6">
        <div className="border-b border-neutral-100 pb-4">
          <h3 className="text-sm font-bold text-neutral-900 uppercase tracking-wider flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-brand" />
            Column 1: Brand & Contact Info
          </h3>
          <p className="text-xs text-neutral-500 mt-1">
            Configure logo tagline, contact details display, and social media icons in the left column.
          </p>
        </div>

        <div className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-neutral-700 mb-1">
              Store Tagline / Short About Description (Optional)
            </label>
            <textarea
              rows={2}
              value={config.aboutText || ""}
              onChange={(e) => setConfig({ ...config, aboutText: e.target.value })}
              placeholder="e.g. Store4Riders is a one stop shop solution for your riding needs. Here the riders can get top quality riding gears."
              className="w-full text-xs p-3 border border-neutral-200 rounded-lg focus:outline-none focus:border-brand"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
            <div className="flex items-center justify-between p-3.5 bg-neutral-50 rounded-lg border border-neutral-200">
              <div>
                <span className="text-xs font-bold text-neutral-800 block">Show Contact Details</span>
                <span className="text-[11px] text-neutral-500">Display phone and email in footer</span>
              </div>
              <input
                type="checkbox"
                checked={config.showContact !== false}
                onChange={(e) => setConfig({ ...config, showContact: e.target.checked })}
                className="w-4 h-4 text-brand rounded focus:ring-brand cursor-pointer"
              />
            </div>

            <div className="flex items-center justify-between p-3.5 bg-neutral-50 rounded-lg border border-neutral-200">
              <div>
                <span className="text-xs font-bold text-neutral-800 block">Show Social Media Icons</span>
                <span className="text-[11px] text-neutral-500">Display Instagram, Facebook, and YouTube icons</span>
              </div>
              <input
                type="checkbox"
                checked={config.showSocialLinks !== false}
                onChange={(e) => setConfig({ ...config, showSocialLinks: e.target.checked })}
                className="w-4 h-4 text-brand rounded focus:ring-brand cursor-pointer"
              />
            </div>
          </div>

          {config.showContact && (
            <div className="p-4 bg-neutral-50 rounded-lg border border-neutral-200 space-y-3">
              <span className="text-xs font-bold text-neutral-800 block">Contact Overrides (Optional)</span>
              <p className="text-[11px] text-neutral-500 -mt-2">
                Leave empty to automatically use your global details from the Store Contact & SEO tab.
              </p>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
                <div>
                  <label className="block text-[11px] font-semibold text-neutral-600 mb-1">Custom Phone</label>
                  <input
                    type="text"
                    value={config.contactPhone || ""}
                    onChange={(e) => setConfig({ ...config, contactPhone: e.target.value })}
                    placeholder="+91 7263007788"
                    className="w-full text-xs p-2.5 bg-white border border-neutral-200 rounded-lg focus:outline-none focus:border-brand"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-neutral-600 mb-1">Custom Email</label>
                  <input
                    type="email"
                    value={config.contactEmail || ""}
                    onChange={(e) => setConfig({ ...config, contactEmail: e.target.value })}
                    placeholder="contact@store4riders.com"
                    className="w-full text-xs p-2.5 bg-white border border-neutral-200 rounded-lg focus:outline-none focus:border-brand"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-neutral-600 mb-1">Custom Address</label>
                  <input
                    type="text"
                    value={config.contactAddress || ""}
                    onChange={(e) => setConfig({ ...config, contactAddress: e.target.value })}
                    placeholder="Store4Riders, Pune, Maharashtra - 411001"
                    className="w-full text-xs p-2.5 bg-white border border-neutral-200 rounded-lg focus:outline-none focus:border-brand"
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* SECTION 2: COLUMN 2 NAVIGATION LINKS (Default: EXCHANGE & REPLACEMENTS) */}
      <div className="bg-white rounded-xl border border-neutral-200 p-6 shadow-xs space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-neutral-100 pb-4">
          <div>
            <h3 className="text-sm font-bold text-neutral-900 uppercase tracking-wider flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-blue-600" />
              Column 2: Navigation Links
            </h3>
            <p className="text-xs text-neutral-500 mt-1">
              Add, edit, reorder, or remove links in Column 2.
            </p>
          </div>

          <button
            type="button"
            onClick={() => addLink("column1Links")}
            className="px-3 py-1.5 text-xs font-bold bg-blue-50 text-blue-700 hover:bg-blue-100 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer w-fit"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Link</span>
          </button>
        </div>

        <div>
          <label className="block text-xs font-semibold text-neutral-700 mb-1">Column Title</label>
          <input
            type="text"
            value={config.column1Title || ""}
            onChange={(e) => setConfig({ ...config, column1Title: e.target.value })}
            placeholder="EXCHANGE & REPLACEMENTS"
            className="w-full max-w-md text-xs p-2.5 border border-neutral-200 rounded-lg font-bold focus:outline-none focus:border-brand"
          />
        </div>

        {/* Links Table */}
        <div className="border border-neutral-200 rounded-lg overflow-hidden">
          <div className="bg-neutral-50 px-4 py-2.5 text-[11px] font-bold text-neutral-600 grid grid-cols-[80px_1fr_1fr_100px_50px] gap-3 items-center">
            <span>Order</span>
            <span>Link Label</span>
            <span>Destination URL</span>
            <span className="text-center">New Tab</span>
            <span className="text-center">Action</span>
          </div>

          <div className="divide-y divide-neutral-100">
            {config.column1Links?.map((link, idx) => (
              <div key={idx} className="p-3 grid grid-cols-[80px_1fr_1fr_100px_50px] gap-3 items-center hover:bg-neutral-50/60 transition-colors">
                {/* Reorder Buttons */}
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveLink("column1Links", idx, "up")}
                    className="p-1 rounded text-neutral-400 hover:text-neutral-800 disabled:opacity-30 cursor-pointer"
                    title="Move Up"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === (config.column1Links?.length || 0) - 1}
                    onClick={() => moveLink("column1Links", idx, "down")}
                    className="p-1 rounded text-neutral-400 hover:text-neutral-800 disabled:opacity-30 cursor-pointer"
                    title="Move Down"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <span className="text-[11px] text-neutral-400 font-mono ml-1">{idx + 1}</span>
                </div>

                {/* Label Input */}
                <input
                  type="text"
                  value={link.label}
                  onChange={(e) => updateLink("column1Links", idx, "label", e.target.value)}
                  placeholder="e.g. Warranty"
                  className="w-full text-xs p-2 bg-white border border-neutral-200 rounded focus:outline-none focus:border-brand"
                />

                {/* URL Input with Safe Preset Selector */}
                <div className="space-y-1">
                  <div className="flex gap-1.5 items-center">
                    <select
                      value={STORE_ROUTE_PRESETS.some((p) => p.url === link.url) ? link.url : "custom"}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val !== "custom") {
                          updateLink("column1Links", idx, "url", val);
                          const matched = STORE_ROUTE_PRESETS.find((p) => p.url === val);
                          if (matched && (!link.label || link.label === "New Link" || STORE_ROUTE_PRESETS.some((p) => p.label === link.label))) {
                            updateLink("column1Links", idx, "label", matched.label);
                          }
                        }
                      }}
                      className="text-[10px] py-1 px-1.5 bg-neutral-100 hover:bg-neutral-200 border border-neutral-200 rounded font-medium text-neutral-700 focus:outline-none focus:border-brand cursor-pointer shrink-0 max-w-[125px] truncate"
                    >
                      <option value="custom">Preset Page ▾</option>
                      {STORE_ROUTE_PRESETS.map((p) => (
                        <option key={p.url} value={p.url}>
                          {p.label}
                        </option>
                      ))}
                    </select>

                    <input
                      type="text"
                      value={link.url}
                      onChange={(e) => updateLink("column1Links", idx, "url", e.target.value)}
                      placeholder="e.g. /warranty"
                      className="w-full text-xs p-1.5 bg-white border border-neutral-200 rounded font-mono focus:outline-none focus:border-brand"
                    />
                  </div>
                  {link.url && !link.url.startsWith("http") && !STORE_ROUTE_PRESETS.some((p) => p.url === link.url) && (
                    <span className="text-[10px] text-amber-600 block pl-0.5 font-medium">
                      ⚠️ Custom path (verify page exists)
                    </span>
                  )}
                </div>

                {/* Open In New Tab */}
                <div className="flex justify-center">
                  <input
                    type="checkbox"
                    checked={!!link.openInNewTab}
                    onChange={(e) => updateLink("column1Links", idx, "openInNewTab", e.target.checked)}
                    className="w-4 h-4 text-brand rounded focus:ring-brand cursor-pointer"
                  />
                </div>

                {/* Delete */}
                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={() => removeLink("column1Links", idx)}
                    className="p-1.5 text-neutral-400 hover:text-red-600 transition-colors cursor-pointer"
                    title="Remove Link"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* SECTION 3: COLUMN 3 NAVIGATION LINKS (Default: SUPPORT AND SERVICES) */}
      <div className="bg-white rounded-xl border border-neutral-200 p-6 shadow-xs space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-neutral-100 pb-4">
          <div>
            <h3 className="text-sm font-bold text-neutral-900 uppercase tracking-wider flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-600" />
              Column 3: Navigation Links
            </h3>
            <p className="text-xs text-neutral-500 mt-1">
              Add, edit, reorder, or remove links in Column 3.
            </p>
          </div>

          <button
            type="button"
            onClick={() => addLink("column2Links")}
            className="px-3 py-1.5 text-xs font-bold bg-emerald-50 text-emerald-700 hover:bg-emerald-100 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer w-fit"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Link</span>
          </button>
        </div>

        <div>
          <label className="block text-xs font-semibold text-neutral-700 mb-1">Column Title</label>
          <input
            type="text"
            value={config.column2Title || ""}
            onChange={(e) => setConfig({ ...config, column2Title: e.target.value })}
            placeholder="SUPPORT AND SERVICES"
            className="w-full max-w-md text-xs p-2.5 border border-neutral-200 rounded-lg font-bold focus:outline-none focus:border-brand"
          />
        </div>

        {/* Links Table */}
        <div className="border border-neutral-200 rounded-lg overflow-hidden">
          <div className="bg-neutral-50 px-4 py-2.5 text-[11px] font-bold text-neutral-600 grid grid-cols-[80px_1fr_1fr_100px_50px] gap-3 items-center">
            <span>Order</span>
            <span>Link Label</span>
            <span>Destination URL</span>
            <span className="text-center">New Tab</span>
            <span className="text-center">Action</span>
          </div>

          <div className="divide-y divide-neutral-100">
            {config.column2Links?.map((link, idx) => (
              <div key={idx} className="p-3 grid grid-cols-[80px_1fr_1fr_100px_50px] gap-3 items-center hover:bg-neutral-50/60 transition-colors">
                {/* Reorder Buttons */}
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveLink("column2Links", idx, "up")}
                    className="p-1 rounded text-neutral-400 hover:text-neutral-800 disabled:opacity-30 cursor-pointer"
                    title="Move Up"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === (config.column2Links?.length || 0) - 1}
                    onClick={() => moveLink("column2Links", idx, "down")}
                    className="p-1 rounded text-neutral-400 hover:text-neutral-800 disabled:opacity-30 cursor-pointer"
                    title="Move Down"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <span className="text-[11px] text-neutral-400 font-mono ml-1">{idx + 1}</span>
                </div>

                {/* Label Input */}
                <input
                  type="text"
                  value={link.label}
                  onChange={(e) => updateLink("column2Links", idx, "label", e.target.value)}
                  placeholder="e.g. About us"
                  className="w-full text-xs p-2 bg-white border border-neutral-200 rounded focus:outline-none focus:border-brand"
                />

                {/* URL Input with Safe Preset Selector */}
                <div className="space-y-1">
                  <div className="flex gap-1.5 items-center">
                    <select
                      value={STORE_ROUTE_PRESETS.some((p) => p.url === link.url) ? link.url : "custom"}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val !== "custom") {
                          updateLink("column2Links", idx, "url", val);
                          const matched = STORE_ROUTE_PRESETS.find((p) => p.url === val);
                          if (matched && (!link.label || link.label === "New Link" || STORE_ROUTE_PRESETS.some((p) => p.label === link.label))) {
                            updateLink("column2Links", idx, "label", matched.label);
                          }
                        }
                      }}
                      className="text-[10px] py-1 px-1.5 bg-neutral-100 hover:bg-neutral-200 border border-neutral-200 rounded font-medium text-neutral-700 focus:outline-none focus:border-brand cursor-pointer shrink-0 max-w-[125px] truncate"
                    >
                      <option value="custom">Preset Page ▾</option>
                      {STORE_ROUTE_PRESETS.map((p) => (
                        <option key={p.url} value={p.url}>
                          {p.label}
                        </option>
                      ))}
                    </select>

                    <input
                      type="text"
                      value={link.url}
                      onChange={(e) => updateLink("column2Links", idx, "url", e.target.value)}
                      placeholder="e.g. /about-us"
                      className="w-full text-xs p-1.5 bg-white border border-neutral-200 rounded font-mono focus:outline-none focus:border-brand"
                    />
                  </div>
                  {link.url && !link.url.startsWith("http") && !STORE_ROUTE_PRESETS.some((p) => p.url === link.url) && (
                    <span className="text-[10px] text-amber-600 block pl-0.5 font-medium">
                      ⚠️ Custom path (verify page exists)
                    </span>
                  )}
                </div>

                {/* Open In New Tab */}
                <div className="flex justify-center">
                  <input
                    type="checkbox"
                    checked={!!link.openInNewTab}
                    onChange={(e) => updateLink("column2Links", idx, "openInNewTab", e.target.checked)}
                    className="w-4 h-4 text-brand rounded focus:ring-brand cursor-pointer"
                  />
                </div>

                {/* Delete */}
                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={() => removeLink("column2Links", idx)}
                    className="p-1.5 text-neutral-400 hover:text-red-600 transition-colors cursor-pointer"
                    title="Remove Link"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* SECTION 4: COLUMN 4 NAVIGATION LINKS (Default: POLICIES & LEGAL) */}
      <div className="bg-white rounded-xl border border-neutral-200 p-6 shadow-xs space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-neutral-100 pb-4">
          <div>
            <h3 className="text-sm font-bold text-neutral-900 uppercase tracking-wider flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-purple-600" />
              Column 4: Policies &amp; Legal
            </h3>
            <p className="text-xs text-neutral-500 mt-1">
              Add, edit, reorder, or remove links in the Policies &amp; Legal column (Conditions of Sale &amp; Use, Privacy, Legal, Store Policies).
            </p>
          </div>

          <button
            type="button"
            onClick={() => addLink("column3Links")}
            className="px-3 py-1.5 text-xs font-bold bg-purple-50 text-purple-700 hover:bg-purple-100 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer w-fit"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Link</span>
          </button>
        </div>

        <div>
          <label className="block text-xs font-semibold text-neutral-700 mb-1">Column Title</label>
          <input
            type="text"
            value={config.column3Title || ""}
            onChange={(e) => setConfig({ ...config, column3Title: e.target.value })}
            placeholder="POLICIES & LEGAL"
            className="w-full max-w-md text-xs p-2.5 border border-neutral-200 rounded-lg font-bold focus:outline-none focus:border-brand"
          />
        </div>

        {/* Links Table */}
        <div className="border border-neutral-200 rounded-lg overflow-hidden">
          <div className="bg-neutral-50 px-4 py-2.5 text-[11px] font-bold text-neutral-600 grid grid-cols-[80px_1fr_1fr_100px_50px] gap-3 items-center">
            <span>Order</span>
            <span>Link Label</span>
            <span>Destination URL</span>
            <span className="text-center">New Tab</span>
            <span className="text-center">Action</span>
          </div>

          <div className="divide-y divide-neutral-100">
            {config.column3Links?.map((link, idx) => (
              <div key={idx} className="p-3 grid grid-cols-[80px_1fr_1fr_100px_50px] gap-3 items-center hover:bg-neutral-50/60 transition-colors">
                {/* Reorder Buttons */}
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveLink("column3Links", idx, "up")}
                    className="p-1 rounded text-neutral-400 hover:text-neutral-800 disabled:opacity-30 cursor-pointer"
                    title="Move Up"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === (config.column3Links?.length || 0) - 1}
                    onClick={() => moveLink("column3Links", idx, "down")}
                    className="p-1 rounded text-neutral-400 hover:text-neutral-800 disabled:opacity-30 cursor-pointer"
                    title="Move Down"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <span className="text-[11px] text-neutral-400 font-mono ml-1">{idx + 1}</span>
                </div>

                {/* Label Input */}
                <input
                  type="text"
                  value={link.label}
                  onChange={(e) => updateLink("column3Links", idx, "label", e.target.value)}
                  placeholder="e.g. Conditions of Sale & Use"
                  className="w-full text-xs p-2 bg-white border border-neutral-200 rounded focus:outline-none focus:border-brand"
                />

                {/* URL Input with Safe Preset Selector */}
                <div className="space-y-1">
                  <div className="flex gap-1.5 items-center">
                    <select
                      value={STORE_ROUTE_PRESETS.some((p) => p.url === link.url) ? link.url : "custom"}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val !== "custom") {
                          updateLink("column3Links", idx, "url", val);
                          const matched = STORE_ROUTE_PRESETS.find((p) => p.url === val);
                          if (matched && (!link.label || link.label === "New Link" || STORE_ROUTE_PRESETS.some((p) => p.label === link.label))) {
                            updateLink("column3Links", idx, "label", matched.label);
                          }
                        }
                      }}
                      className="text-[10px] py-1 px-1.5 bg-neutral-100 hover:bg-neutral-200 border border-neutral-200 rounded font-medium text-neutral-700 focus:outline-none focus:border-brand cursor-pointer shrink-0 max-w-[125px] truncate"
                    >
                      <option value="custom">Preset Page ▾</option>
                      {STORE_ROUTE_PRESETS.map((p) => (
                        <option key={p.url} value={p.url}>
                          {p.label}
                        </option>
                      ))}
                    </select>

                    <input
                      type="text"
                      value={link.url}
                      onChange={(e) => updateLink("column3Links", idx, "url", e.target.value)}
                      placeholder="e.g. /terms"
                      className="w-full text-xs p-2 bg-white border border-neutral-200 rounded font-mono focus:outline-none focus:border-brand"
                    />
                  </div>
                </div>

                {/* Open in New Tab */}
                <div className="flex justify-center items-center">
                  <input
                    type="checkbox"
                    checked={!!link.openInNewTab}
                    onChange={(e) => updateLink("column3Links", idx, "openInNewTab", e.target.checked)}
                    className="w-4 h-4 text-brand rounded focus:ring-brand cursor-pointer"
                  />
                </div>

                {/* Delete */}
                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={() => removeLink("column3Links", idx)}
                    className="p-1.5 text-neutral-400 hover:text-red-600 transition-colors cursor-pointer"
                    title="Remove Link"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* SECTION 5: COLUMN 5 NAVIGATION LINKS (Default: ABOUT US) */}
      <div className="bg-white rounded-xl border border-neutral-200 p-6 shadow-xs space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-neutral-100 pb-4">
          <div>
            <h3 className="text-sm font-bold text-neutral-900 uppercase tracking-wider flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-cyan-600" />
              Column 5: About Us &amp; Contact
            </h3>
            <p className="text-xs text-neutral-500 mt-1">
              Add, edit, reorder, or remove links in the About Us column (About Us, Contact Us).
            </p>
          </div>

          <button
            type="button"
            onClick={() => addLink("column4Links")}
            className="px-3 py-1.5 text-xs font-bold bg-cyan-50 text-cyan-700 hover:bg-cyan-100 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer w-fit"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Link</span>
          </button>
        </div>

        <div>
          <label className="block text-xs font-semibold text-neutral-700 mb-1">Column Title</label>
          <input
            type="text"
            value={config.column4Title || ""}
            onChange={(e) => setConfig({ ...config, column4Title: e.target.value })}
            placeholder="ABOUT US"
            className="w-full max-w-md text-xs p-2.5 border border-neutral-200 rounded-lg font-bold focus:outline-none focus:border-brand"
          />
        </div>

        {/* Links Table */}
        <div className="border border-neutral-200 rounded-lg overflow-hidden">
          <div className="bg-neutral-50 px-4 py-2.5 text-[11px] font-bold text-neutral-600 grid grid-cols-[80px_1fr_1fr_100px_50px] gap-3 items-center">
            <span>Order</span>
            <span>Link Label</span>
            <span>Destination URL</span>
            <span className="text-center">New Tab</span>
            <span className="text-center">Action</span>
          </div>

          <div className="divide-y divide-neutral-100">
            {config.column4Links?.map((link, idx) => (
              <div key={idx} className="p-3 grid grid-cols-[80px_1fr_1fr_100px_50px] gap-3 items-center hover:bg-neutral-50/60 transition-colors">
                {/* Reorder Buttons */}
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveLink("column4Links", idx, "up")}
                    className="p-1 rounded text-neutral-400 hover:text-neutral-800 disabled:opacity-30 cursor-pointer"
                    title="Move Up"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === (config.column4Links?.length || 0) - 1}
                    onClick={() => moveLink("column4Links", idx, "down")}
                    className="p-1 rounded text-neutral-400 hover:text-neutral-800 disabled:opacity-30 cursor-pointer"
                    title="Move Down"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <span className="text-[11px] text-neutral-400 font-mono ml-1">{idx + 1}</span>
                </div>

                {/* Label Input */}
                <input
                  type="text"
                  value={link.label}
                  onChange={(e) => updateLink("column4Links", idx, "label", e.target.value)}
                  placeholder="e.g. About us"
                  className="w-full text-xs p-2 bg-white border border-neutral-200 rounded focus:outline-none focus:border-brand"
                />

                {/* URL Input with Safe Preset Selector */}
                <div className="space-y-1">
                  <div className="flex gap-1.5 items-center">
                    <select
                      value={STORE_ROUTE_PRESETS.some((p) => p.url === link.url) ? link.url : "custom"}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val !== "custom") {
                          updateLink("column4Links", idx, "url", val);
                          const matched = STORE_ROUTE_PRESETS.find((p) => p.url === val);
                          if (matched && (!link.label || link.label === "New Link" || STORE_ROUTE_PRESETS.some((p) => p.label === link.label))) {
                            updateLink("column4Links", idx, "label", matched.label);
                          }
                        }
                      }}
                      className="text-[10px] py-1 px-1.5 bg-neutral-100 hover:bg-neutral-200 border border-neutral-200 rounded font-medium text-neutral-700 focus:outline-none focus:border-brand cursor-pointer shrink-0 max-w-[125px] truncate"
                    >
                      <option value="custom">Preset Page ▾</option>
                      {STORE_ROUTE_PRESETS.map((p) => (
                        <option key={p.url} value={p.url}>
                          {p.label}
                        </option>
                      ))}
                    </select>

                    <input
                      type="text"
                      value={link.url}
                      onChange={(e) => updateLink("column4Links", idx, "url", e.target.value)}
                      placeholder="e.g. /about-us"
                      className="w-full text-xs p-2 bg-white border border-neutral-200 rounded font-mono focus:outline-none focus:border-brand"
                    />
                  </div>
                </div>

                {/* Open in New Tab */}
                <div className="flex justify-center items-center">
                  <input
                    type="checkbox"
                    checked={!!link.openInNewTab}
                    onChange={(e) => updateLink("column4Links", idx, "openInNewTab", e.target.checked)}
                    className="w-4 h-4 text-brand rounded focus:ring-brand cursor-pointer"
                  />
                </div>

                {/* Delete */}
                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={() => removeLink("column4Links", idx)}
                    className="p-1.5 text-neutral-400 hover:text-red-600 transition-colors cursor-pointer"
                    title="Remove Link"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* SECTION 6: COLUMN 6 NEWSLETTER (SUBSCRIBE US) */}
      <div className="bg-white rounded-xl border border-neutral-200 p-6 shadow-xs space-y-4">
        <div className="border-b border-neutral-100 pb-4">
          <h3 className="text-sm font-bold text-neutral-900 uppercase tracking-wider flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-amber-500" />
            Column 6: Newsletter Subscription
          </h3>
          <p className="text-xs text-neutral-500 mt-1">
            Configure the newsletter signup title, promotional subtitle, and input placeholder.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-neutral-700 mb-1">Section Title</label>
            <input
              type="text"
              value={config.newsletterTitle || ""}
              onChange={(e) => setConfig({ ...config, newsletterTitle: e.target.value })}
              placeholder="SUBSCRIBE US"
              className="w-full text-xs p-2.5 border border-neutral-200 rounded-lg font-bold focus:outline-none focus:border-brand"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-neutral-700 mb-1">Input Placeholder</label>
            <input
              type="text"
              value={config.newsletterPlaceholder || ""}
              onChange={(e) => setConfig({ ...config, newsletterPlaceholder: e.target.value })}
              placeholder="Enter your email address"
              className="w-full text-xs p-2.5 border border-neutral-200 rounded-lg focus:outline-none focus:border-brand"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-neutral-700 mb-1">Helper / Promo Subtitle</label>
            <input
              type="text"
              value={config.newsletterSubtitle || ""}
              onChange={(e) => setConfig({ ...config, newsletterSubtitle: e.target.value })}
              placeholder="Get updates on new riding gear arrivals..."
              className="w-full text-xs p-2.5 border border-neutral-200 rounded-lg focus:outline-none focus:border-brand"
            />
          </div>
        </div>
      </div>

      {/* SECTION 7: SUB-FOOTER COPYRIGHT & LEGAL LINKS */}
      <div className="bg-white rounded-xl border border-neutral-200 p-6 shadow-xs space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-neutral-100 pb-4">
          <div>
            <h3 className="text-sm font-bold text-neutral-900 uppercase tracking-wider flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-purple-600" />
              Sub-Footer Bar: Copyright & Legal Policies
            </h3>
            <p className="text-xs text-neutral-500 mt-1">
              Customize the copyright line and legal policy links displayed at the bottom of every page.
            </p>
          </div>

          <button
            type="button"
            onClick={() => addLink("bottomLinks")}
            className="px-3 py-1.5 text-xs font-bold bg-purple-50 text-purple-700 hover:bg-purple-100 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer w-fit"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Legal Link</span>
          </button>
        </div>

        <div>
          <label className="block text-xs font-semibold text-neutral-700 mb-1">
            Copyright Line Text (Use <code className="bg-neutral-100 text-brand px-1 py-0.5 rounded">{"{year}"}</code> to automatically display the current year)
          </label>
          <input
            type="text"
            value={config.copyrightText || ""}
            onChange={(e) => setConfig({ ...config, copyrightText: e.target.value })}
            placeholder="© {year} MotoHive Media Pvt. Ltd. (Store4Riders). All rights reserved."
            className="w-full text-xs p-2.5 border border-neutral-200 rounded-lg font-mono focus:outline-none focus:border-brand"
          />
        </div>

        {/* Bottom Links Table */}
        <div className="border border-neutral-200 rounded-lg overflow-hidden">
          <div className="bg-neutral-50 px-4 py-2.5 text-[11px] font-bold text-neutral-600 grid grid-cols-[80px_1fr_1fr_100px_50px] gap-3 items-center">
            <span>Order</span>
            <span>Link Label</span>
            <span>Destination URL</span>
            <span className="text-center">New Tab</span>
            <span className="text-center">Action</span>
          </div>

          <div className="divide-y divide-neutral-100">
            {config.bottomLinks?.map((link, idx) => (
              <div key={idx} className="p-3 grid grid-cols-[80px_1fr_1fr_100px_50px] gap-3 items-center hover:bg-neutral-50/60 transition-colors">
                {/* Reorder Buttons */}
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveLink("bottomLinks", idx, "up")}
                    className="p-1 rounded text-neutral-400 hover:text-neutral-800 disabled:opacity-30 cursor-pointer"
                    title="Move Up"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === (config.bottomLinks?.length || 0) - 1}
                    onClick={() => moveLink("bottomLinks", idx, "down")}
                    className="p-1 rounded text-neutral-400 hover:text-neutral-800 disabled:opacity-30 cursor-pointer"
                    title="Move Down"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <span className="text-[11px] text-neutral-400 font-mono ml-1">{idx + 1}</span>
                </div>

                {/* Label Input */}
                <input
                  type="text"
                  value={link.label}
                  onChange={(e) => updateLink("bottomLinks", idx, "label", e.target.value)}
                  placeholder="e.g. Privacy Policy"
                  className="w-full text-xs p-2 bg-white border border-neutral-200 rounded focus:outline-none focus:border-brand"
                />

                {/* URL Input with Safe Preset Selector */}
                <div className="space-y-1">
                  <div className="flex gap-1.5 items-center">
                    <select
                      value={STORE_ROUTE_PRESETS.some((p) => p.url === link.url) ? link.url : "custom"}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val !== "custom") {
                          updateLink("bottomLinks", idx, "url", val);
                          const matched = STORE_ROUTE_PRESETS.find((p) => p.url === val);
                          if (matched && (!link.label || link.label === "New Link" || STORE_ROUTE_PRESETS.some((p) => p.label === link.label))) {
                            updateLink("bottomLinks", idx, "label", matched.label);
                          }
                        }
                      }}
                      className="text-[10px] py-1 px-1.5 bg-neutral-100 hover:bg-neutral-200 border border-neutral-200 rounded font-medium text-neutral-700 focus:outline-none focus:border-brand cursor-pointer shrink-0 max-w-[125px] truncate"
                    >
                      <option value="custom">Preset Page ▾</option>
                      {STORE_ROUTE_PRESETS.map((p) => (
                        <option key={p.url} value={p.url}>
                          {p.label}
                        </option>
                      ))}
                    </select>

                    <input
                      type="text"
                      value={link.url}
                      onChange={(e) => updateLink("bottomLinks", idx, "url", e.target.value)}
                      placeholder="e.g. /privacy"
                      className="w-full text-xs p-1.5 bg-white border border-neutral-200 rounded font-mono focus:outline-none focus:border-brand"
                    />
                  </div>
                  {link.url && !link.url.startsWith("http") && !STORE_ROUTE_PRESETS.some((p) => p.url === link.url) && (
                    <span className="text-[10px] text-amber-600 block pl-0.5 font-medium">
                      ⚠️ Custom path (verify page exists)
                    </span>
                  )}
                </div>

                {/* Open In New Tab */}
                <div className="flex justify-center">
                  <input
                    type="checkbox"
                    checked={!!link.openInNewTab}
                    onChange={(e) => updateLink("bottomLinks", idx, "openInNewTab", e.target.checked)}
                    className="w-4 h-4 text-brand rounded focus:ring-brand cursor-pointer"
                  />
                </div>

                {/* Delete */}
                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={() => removeLink("bottomLinks", idx)}
                    className="p-1.5 text-neutral-400 hover:text-red-600 transition-colors cursor-pointer"
                    title="Remove Link"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Bottom Floating Save Button Bar */}
      <div className="sticky bottom-6 z-20 bg-white/95 backdrop-blur-md p-4 rounded-xl border border-neutral-200 shadow-lg flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs text-neutral-500">
          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          <span>Changes are validated and update the live storefront footer immediately on save.</span>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleResetDefaults}
            className="px-4 py-2 text-xs font-semibold rounded-lg border border-neutral-300 text-neutral-600 hover:text-red-600 transition-colors cursor-pointer"
          >
            Reset Defaults
          </button>

          <Button
            onClick={() => handleSave()}
            disabled={saving}
            className="bg-brand hover:bg-brand/90 text-white text-xs px-6 py-2.5 rounded-lg font-bold flex items-center gap-2 shadow-sm"
          >
            {saving ? (
              <>
                <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                <span>Saving Changes...</span>
              </>
            ) : (
              <>
                <Save className="w-4 h-4" />
                <span>Save All Footer Changes</span>
              </>
            )}
          </Button>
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

export default AdminFooterSettings;
