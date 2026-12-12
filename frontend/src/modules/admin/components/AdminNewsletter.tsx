"use client";

import React, { useState, useEffect } from "react";
import dynamic from "next/dynamic";
import Image from "next/image";
import { Mail, Send, Plus, Edit2, Trash2, Users, History, FileText, Eye, Upload, Clock, Monitor, Smartphone } from "lucide-react";
import { toast } from "sonner";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import Modal from "@/components/ui/Modal";
import { ConfirmModal, useConfirmDialog } from "@/components/ui/ConfirmModal";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { compressImageToWebP, uploadImageToS3 } from "@/core/utils/imageCompressor";

const RichTextEditor = dynamic(
  () => import("@/components/ui/RichTextEditor").then((m) => m.RichTextEditor),
  {
    ssr: false,
    loading: () => (
      <div className="h-[240px] w-full rounded-lg border border-slate-200 bg-slate-50 animate-pulse" />
    ),
  }
);
import {
  useNewsletterSubscribers,
  useNewsletterTemplates,
  useCreateNewsletterTemplate,
  useUpdateNewsletterTemplate,
  useDeleteNewsletterTemplate,
  useNewsletterCampaigns,
  useSendNewsletterCampaign,
  useCancelNewsletterCampaign,
} from "@/core/hooks/useNewsletter";
import type {
  INewsletterTemplate,
  NewsletterTemplateCategory,
} from "@store4riders/shared-types";

type TabType = "compose" | "templates" | "subscribers" | "history";

const ACCENT_PRESETS = [
  { label: "Brand Red", hex: "#AB1509" },
  { label: "Racing Orange", hex: "#EA580C" },
  { label: "Touring Blue", hex: "#1D4ED8" },
  { label: "Stealth Black", hex: "#0F172A" },
];

const QUICK_EMOJIS = ["🏍️", "🪖", "🧥", "🧤", "🥾", "🔥", "⚡", "🎉", "🛡️", "✅", "📦", "🚀", "🏁", "✨"];

function sanitizePreviewHtml(html: string): string {
  return String(html || "")
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "")
    .replace(/<iframe[\s\S]*?>[\s\S]*?<\/iframe>/gi, "")
    .replace(/\son\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/javascript:/gi, "");
}

export function AdminNewsletter() {
  const [activeTab, setActiveTab] = useState<TabType>("compose");
  const [subPage, setSubPage] = useState(1);
  const [campPage, setCampPage] = useState(1);

  const { data: subsData, isLoading: subsLoading } = useNewsletterSubscribers(subPage, 20);
  const { data: templates = [], isLoading: templatesLoading } = useNewsletterTemplates();
  const { data: campaignsData, isLoading: campaignsLoading } = useNewsletterCampaigns(campPage, 15);

  const createTemplate = useCreateNewsletterTemplate();
  const updateTemplate = useUpdateNewsletterTemplate();
  const deleteTemplate = useDeleteNewsletterTemplate();
  const sendCampaign = useSendNewsletterCampaign();
  const cancelCampaign = useCancelNewsletterCampaign();

  const { confirmState, isConfirmLoading, askConfirm, closeConfirm, handleConfirm } = useConfirmDialog();

  // Compose state
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>("");
  const [category, setCategory] = useState<NewsletterTemplateCategory>("announcement");
  const [subject, setSubject] = useState("");
  const [headline, setHeadline] = useState("");
  const [bodyHtml, setBodyHtml] = useState("<p>Hey Rider,</p><p>Write your newsletter message here...</p>");
  const [ctaText, setCtaText] = useState("Explore Riding Gear");
  const [ctaUrl, setCtaUrl] = useState("/products");
  const [badgeText, setBadgeText] = useState("");
  const [accentColor, setAccentColor] = useState("#AB1509");
  const [heroImageUrl, setHeroImageUrl] = useState("");
  const [heroImageError, setHeroImageError] = useState(false);
  const [isUploadingHero, setIsUploadingHero] = useState(false);
  const [promoCode, setPromoCode] = useState("");
  const [testEmail, setTestEmail] = useState("");
  const [sendMode, setSendMode] = useState<"now" | "schedule">("now");
  const [scheduledAt, setScheduledAt] = useState("");
  const [showPreview, setShowPreview] = useState(true);
  const [previewDevice, setPreviewDevice] = useState<"desktop" | "mobile">("desktop");
  const [templateFilter, setTemplateFilter] = useState<"all" | NewsletterTemplateCategory>("all");
  const [hasInitializedComposer, setHasInitializedComposer] = useState(false);

  // Template Modal state
  const [isTemplateModalOpen, setIsTemplateModalOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<INewsletterTemplate | null>(null);
  const [tplName, setTplName] = useState("");
  const [tplCategory, setTplCategory] = useState<NewsletterTemplateCategory>("announcement");
  const [tplSubject, setTplSubject] = useState("");
  const [tplHeadline, setTplHeadline] = useState("");
  const [tplBodyHtml, setTplBodyHtml] = useState("");
  const [tplCtaText, setTplCtaText] = useState("");
  const [tplCtaUrl, setTplCtaUrl] = useState("");
  const [tplBadgeText, setTplBadgeText] = useState("");
  const [tplAccentColor, setTplAccentColor] = useState("#AB1509");
  const [tplHeroImageUrl, setTplHeroImageUrl] = useState("");
  const [tplPromoCode, setTplPromoCode] = useState("");

  const activeSubscriberCount = subsData?.totalCount ?? 0;

  // Preload first starter template once on initial load so preview looks crisp immediately
  useEffect(() => {
    if (!hasInitializedComposer && !selectedTemplateId && !subject && !headline && templates.length > 0) {
      const first = templates[0];
      setHasInitializedComposer(true);
      setSelectedTemplateId(String(first._id || first.id || ""));
      setCategory(first.category || "announcement");
      setSubject(first.subject || "");
      setHeadline(first.headline || "");
      setBodyHtml(first.bodyHtml || "");
      setCtaText(first.ctaText || "");
      setCtaUrl(first.ctaUrl || "");
      setBadgeText(first.badgeText || "");
      setAccentColor(first.accentColor || "#AB1509");
      setHeroImageUrl(first.heroImageUrl || "");
      setPromoCode(first.promoCode || "");
    }
  }, [templates, hasInitializedComposer, selectedTemplateId, subject, headline]);

  const resetComposerBlank = () => {
    setHasInitializedComposer(true);
    setSelectedTemplateId("");
    setCategory("announcement");
    setSubject("");
    setHeadline("");
    setBodyHtml("<p>Hey Rider,</p><p></p>");
    setCtaText("Shop Now");
    setCtaUrl("/products");
    setBadgeText("");
    setAccentColor("#AB1509");
    setHeroImageUrl("");
    setPromoCode("");
  };

  const applyTemplateToComposer = (tpl: INewsletterTemplate) => {
    setHasInitializedComposer(true);
    setSelectedTemplateId(String(tpl._id || tpl.id || ""));
    setCategory(tpl.category || "announcement");
    setSubject(tpl.subject || "");
    setHeadline(tpl.headline || "");
    setBodyHtml(tpl.bodyHtml || "");
    setCtaText(tpl.ctaText || "");
    setCtaUrl(tpl.ctaUrl || "");
    setBadgeText(tpl.badgeText || "");
    setAccentColor(tpl.accentColor || "#AB1509");
    setHeroImageUrl(tpl.heroImageUrl || "");
    setPromoCode(tpl.promoCode || "");
    setActiveTab("compose");
    toast.success(`Loaded template "${tpl.name}"`);
  };

  const handleHeroFileUpload = async (
    file: File | undefined,
    onUrl: (url: string) => void
  ) => {
    if (!file) return;
    setIsUploadingHero(true);
    try {
      const { file: webpFile } = await compressImageToWebP(file, 1600, 0.85);
      const cdnUrl = await uploadImageToS3(webpFile);
      onUrl(cdnUrl);
      setHeroImageError(false);
      toast.success("Banner uploaded to S3 & CloudFront!");
    } catch (err: any) {
      toast.error(err?.message || "Failed to upload banner image");
    } finally {
      setIsUploadingHero(false);
    }
  };

  const openSaveCurrentAsTemplateModal = () => {
    setEditingTemplate(null);
    setTplName("");
    setTplCategory(category);
    setTplSubject(subject);
    setTplHeadline(headline);
    setTplBodyHtml(bodyHtml);
    setTplCtaText(ctaText);
    setTplCtaUrl(ctaUrl);
    setTplBadgeText(badgeText);
    setTplAccentColor(accentColor);
    setTplHeroImageUrl(heroImageUrl);
    setTplPromoCode(promoCode);
    setIsTemplateModalOpen(true);
  };

  const openNewTemplateModal = () => {
    setEditingTemplate(null);
    setTplName("");
    setTplCategory("announcement");
    setTplSubject("");
    setTplHeadline("");
    setTplBodyHtml("<p>Hey Rider,</p><p></p>");
    setTplCtaText("Shop Now");
    setTplCtaUrl("/products");
    setTplBadgeText("");
    setTplAccentColor("#AB1509");
    setTplHeroImageUrl("");
    setTplPromoCode("");
    setIsTemplateModalOpen(true);
  };

  const openEditTemplateModal = (tpl: INewsletterTemplate) => {
    setEditingTemplate(tpl);
    setTplName(tpl.name);
    setTplCategory(tpl.category || "announcement");
    setTplSubject(tpl.subject);
    setTplHeadline(tpl.headline);
    setTplBodyHtml(tpl.bodyHtml);
    setTplCtaText(tpl.ctaText || "");
    setTplCtaUrl(tpl.ctaUrl || "");
    setTplBadgeText(tpl.badgeText || "");
    setTplAccentColor(tpl.accentColor || "#AB1509");
    setTplHeroImageUrl(tpl.heroImageUrl || "");
    setTplPromoCode(tpl.promoCode || "");
    setIsTemplateModalOpen(true);
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      name: tplName.trim(),
      category: tplCategory,
      subject: tplSubject.trim(),
      headline: tplHeadline.trim(),
      bodyHtml: tplBodyHtml.trim(),
      ctaText: tplCtaText.trim(),
      ctaUrl: tplCtaUrl.trim(),
      badgeText: tplBadgeText.trim(),
      accentColor: /^#[0-9a-fA-F]{6}$/.test(tplAccentColor.trim()) ? tplAccentColor.trim() : "#AB1509",
      heroImageUrl: tplHeroImageUrl.trim(),
      promoCode: tplPromoCode.trim(),
    };
    try {
      const editId = editingTemplate?._id || editingTemplate?.id;
      if (editId) {
        await updateTemplate.mutateAsync({ id: String(editId), data: payload });
        toast.success("Template updated");
      } else {
        await createTemplate.mutateAsync(payload);
        toast.success("Template created");
      }
      setIsTemplateModalOpen(false);
    } catch (err: any) {
      toast.error(err?.response?.data?.error || err?.message || "Failed to save template");
    }
  };

  const handleDeleteTemplate = (tpl: INewsletterTemplate) => {
    const id = String(tpl._id || tpl.id || "");
    askConfirm({
      title: "Delete Template",
      message: `Are you sure you want to delete "${tpl.name}"?`,
      confirmLabel: "Delete",
      variant: "danger",
      onConfirm: async () => {
        try {
          await deleteTemplate.mutateAsync(id);
          toast.success("Template deleted");
        } catch (err: any) {
          toast.error(err?.response?.data?.error || "Failed to delete template");
        }
      },
    });
  };

  const handleSendTest = async () => {
    if (!testEmail.trim()) {
      toast.error("Please enter a test email address");
      return;
    }
    if (!subject.trim() || !headline.trim() || !bodyHtml.trim()) {
      toast.error("Subject, headline, and body are required");
      return;
    }
    try {
      await sendCampaign.mutateAsync({
        templateId: selectedTemplateId || undefined,
        category,
        subject: subject.trim(),
        headline: headline.trim(),
        bodyHtml: bodyHtml.trim(),
        ctaText: ctaText.trim(),
        ctaUrl: ctaUrl.trim(),
        badgeText: badgeText.trim(),
        accentColor,
        heroImageUrl: heroImageUrl.trim(),
        promoCode: promoCode.trim(),
        testEmail: testEmail.trim(),
      });
      toast.success(`Test email sent to ${testEmail.trim()}`);
    } catch (err: any) {
      toast.error(err?.response?.data?.error || err?.message || "Failed to send test email");
    }
  };

  const handleBroadcast = () => {
    if (!subject.trim() || !headline.trim() || !bodyHtml.trim()) {
      toast.error("Subject, headline, and body are required");
      return;
    }
    if (activeSubscriberCount === 0) {
      toast.error("No active subscribers available to send to.");
      return;
    }
    let isoScheduledAt: string | undefined;
    if (sendMode === "schedule") {
      if (!scheduledAt) {
        toast.error("Please select a future date & time to schedule.");
        return;
      }
      const dt = new Date(scheduledAt);
      if (Number.isNaN(dt.getTime()) || dt.getTime() <= Date.now()) {
        toast.error("Scheduled date & time must be in the future.");
        return;
      }
      isoScheduledAt = dt.toISOString();
    }

    askConfirm({
      title: sendMode === "schedule" ? "Schedule Newsletter Broadcast" : "Send Newsletter Broadcast",
      message:
        sendMode === "schedule"
          ? `Schedule "${subject.trim()}" for ${new Date(scheduledAt).toLocaleString("en-IN")} to ${activeSubscriberCount} active subscriber(s)?`
          : `Send "${subject.trim()}" immediately to ${activeSubscriberCount} active subscriber(s)?`,
      confirmLabel: sendMode === "schedule" ? "Schedule Broadcast" : "Send Broadcast",
      variant: "warning",
      onConfirm: async () => {
        try {
          const res = await sendCampaign.mutateAsync({
            templateId: selectedTemplateId || undefined,
            category,
            subject: subject.trim(),
            headline: headline.trim(),
            bodyHtml: bodyHtml.trim(),
            ctaText: ctaText.trim(),
            ctaUrl: ctaUrl.trim(),
            badgeText: badgeText.trim(),
            accentColor,
            heroImageUrl: heroImageUrl.trim(),
            promoCode: promoCode.trim(),
            ...(isoScheduledAt ? { scheduledAt: isoScheduledAt } : {}),
          });
          if (res.status === "scheduled") {
            toast.success(`Campaign scheduled for ${new Date(scheduledAt).toLocaleString("en-IN")}`);
            setScheduledAt("");
            setSendMode("now");
          } else {
            toast.success(`Campaign sent! (${res.sentCount} delivered, ${res.failedCount} failed)`);
          }
          setActiveTab("history");
        } catch (err: any) {
          toast.error(err?.response?.data?.error || err?.message || "Failed to process campaign");
        }
      },
    });
  };

  const handleCancelScheduled = (id: string, campSubject: string) => {
    askConfirm({
      title: "Cancel Scheduled Campaign",
      message: `Cancel scheduled broadcast "${campSubject}"? It will not be sent.`,
      confirmLabel: "Cancel Campaign",
      variant: "danger",
      onConfirm: async () => {
        try {
          await cancelCampaign.mutateAsync(id);
          toast.success("Scheduled campaign cancelled");
        } catch (err: any) {
          toast.error(err?.response?.data?.error || "Failed to cancel campaign");
        }
      },
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <Mail className="w-6 h-6 text-brand" />
            Newsletter &amp; Email Campaigns
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Manage reusable templates, preview emails, and broadcast to {activeSubscriberCount} active subscriber(s).
          </p>
        </div>
        <Button onClick={openNewTemplateModal} size="sm">
          <Plus className="w-4 h-4 mr-1.5" />
          New Template
        </Button>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {[
          { id: "compose" as TabType, label: "Compose & Send", icon: Send },
          { id: "templates" as TabType, label: `Templates (${templates.length})`, icon: FileText },
          { id: "subscribers" as TabType, label: `Subscribers (${activeSubscriberCount})`, icon: Users },
          { id: "history" as TabType, label: "Sent History", icon: History },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
                active
                  ? "bg-brand text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* 1. Compose & Send Tab */}
      {activeTab === "compose" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-slate-900">Campaign Composer</h2>
              <button
                type="button"
                onClick={() => setShowPreview((p) => !p)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-brand hover:underline lg:hidden"
              >
                <Eye className="w-3.5 h-3.5" />
                {showPreview ? "Hide Preview" : "Show Preview"}
              </button>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-semibold text-slate-700">
                  Template Preset (or customize your own)
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={resetComposerBlank}
                    className="text-[11px] font-semibold text-slate-600 hover:text-slate-900 underline"
                  >
                    Start Blank
                  </button>
                  <button
                    type="button"
                    onClick={openSaveCurrentAsTemplateModal}
                    className="text-[11px] font-semibold text-brand hover:underline"
                  >
                    Save as Template
                  </button>
                </div>
              </div>
              <SearchableSelect
                value={selectedTemplateId}
                onChange={(val) => {
                  if (!val) {
                    resetComposerBlank();
                    return;
                  }
                  const found = templates.find(
                    (t) => String(t._id || t.id) === val
                  );
                  if (found) applyTemplateToComposer(found);
                }}
                ariaLabel="Select Newsletter Template"
                buttonClassName="!px-3 !py-2 !border-slate-300 !text-xs"
                options={[
                  { label: "-- Blank / Custom Newsletter --", value: "" },
                  ...templates.map((tpl) => ({
                    label: `${tpl.name} (${tpl.category})`,
                    value: String(tpl._id || tpl.id),
                  })),
                ]}
              />
            </div>

            {/* Design & Customization Controls */}
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  Design &amp; Branding Customization
                </span>
                <div className="flex items-center gap-1.5">
                  {ACCENT_PRESETS.map((preset) => (
                    <button
                      key={preset.hex}
                      type="button"
                      title={preset.label}
                      onClick={() => setAccentColor(preset.hex)}
                      className={`w-5 h-5 rounded-full border-2 transition-transform ${
                        accentColor.toUpperCase() === preset.hex
                          ? "border-slate-900 scale-110"
                          : "border-white shadow-xs"
                      }`}
                      style={{ backgroundColor: preset.hex }}
                    />
                  ))}
                  <input
                    type="color"
                    value={accentColor}
                    onChange={(e) => setAccentColor(e.target.value)}
                    title="Custom Accent Color"
                    className="w-6 h-6 p-0 border-0 bg-transparent cursor-pointer"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <Input
                  label="Custom Badge Pill"
                  value={badgeText}
                  onChange={(e) => setBadgeText(e.target.value)}
                  placeholder="e.g. MONSOON DROP"
                />
                <Input
                  label="Promo Code Box"
                  value={promoCode}
                  onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                  placeholder="e.g. RIDE10"
                />
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Hero Banner Image URL (or Upload)
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={heroImageUrl}
                      onChange={(e) => {
                        setHeroImageUrl(e.target.value);
                        setHeroImageError(false);
                      }}
                      placeholder="https://... or upload"
                      className="w-full min-w-0 px-2.5 py-2 border border-slate-300 rounded-lg text-xs bg-white focus:outline-none focus:ring-2 focus:ring-brand"
                    />
                    <label className="shrink-0 inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-700 cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      {isUploadingHero ? "..." : "Upload"}
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        disabled={isUploadingHero}
                        onChange={(e) => {
                          handleHeroFileUpload(e.target.files?.[0], setHeroImageUrl);
                          e.target.value = "";
                        }}
                      />
                    </label>
                  </div>
                  <p className="text-[10px] text-slate-500 mt-1">
                    Recommended: <strong>1200 &times; 400 px</strong> (3:1) or <strong>1080 &times; 540 px</strong> (2:1) &bull; Max 500 KB (auto-converts to WebP)
                  </p>
                </div>
              </div>
            </div>

            <Input
              label="Email Subject *"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="e.g. Weekend Rider Deals: Flat 15% Off Jackets"
            />

            <Input
              label="Email Headline *"
              value={headline}
              onChange={(e) => setHeadline(e.target.value)}
              placeholder="e.g. Limited-Time Rider Deals Are Live"
            />

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                <label className="block text-xs font-semibold text-slate-700">
                  Email Body *
                </label>
                <div className="flex flex-wrap items-center gap-1" title="Click to insert icon/emoji">
                  {QUICK_EMOJIS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => setBodyHtml((prev) => `${prev} ${emoji}`)}
                      className="px-1.5 py-0.5 text-xs rounded hover:bg-slate-100 border border-transparent hover:border-slate-200 transition-colors"
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </div>
              <RichTextEditor
                value={bodyHtml}
                onChange={setBodyHtml}
                placeholder="Write your newsletter content, headings, lists, links, or paste from Word/Docs..."
                minHeight="240px"
                showSeoTip={false}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="CTA Button Text"
                value={ctaText}
                onChange={(e) => setCtaText(e.target.value)}
                placeholder="e.g. Shop Now"
              />
              <Input
                label="CTA Button URL"
                value={ctaUrl}
                onChange={(e) => setCtaUrl(e.target.value)}
                placeholder="e.g. /products or https://..."
              />
            </div>

            <div className="border-t border-slate-200 pt-4 space-y-3">
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="email"
                  value={testEmail}
                  onChange={(e) => setTestEmail(e.target.value)}
                  placeholder="Test email address (e.g. you@store4riders.com)"
                  className="flex-1 px-3 py-2 border border-slate-300 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-brand"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleSendTest}
                  disabled={sendCampaign.isPending}
                >
                  Send Test
                </Button>
              </div>

              {/* Send Immediately vs Schedule Later */}
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2.5">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSendMode("now")}
                    className={`flex-1 py-1.5 px-3 rounded-md text-xs font-semibold transition-colors ${
                      sendMode === "now"
                        ? "bg-white text-slate-900 shadow-xs border border-slate-300"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    Send Immediately
                  </button>
                  <button
                    type="button"
                    onClick={() => setSendMode("schedule")}
                    className={`flex-1 py-1.5 px-3 rounded-md text-xs font-semibold inline-flex items-center justify-center gap-1 transition-colors ${
                      sendMode === "schedule"
                        ? "bg-white text-brand shadow-xs border border-brand/40"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    <Clock className="w-3.5 h-3.5" />
                    Schedule for Later
                  </button>
                </div>
                {sendMode === "schedule" && (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Schedule Date &amp; Time (IST)
                    </label>
                    <input
                      type="datetime-local"
                      value={scheduledAt}
                      onChange={(e) => setScheduledAt(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white focus:outline-none focus:ring-2 focus:ring-brand"
                    />
                    <p className="text-[10px] text-slate-500 mt-1">
                      Best times: Thu/Fri 5:30–8:00 PM or Sat 9:30–11:00 AM. BullMQ worker dispatches automatically.
                    </p>
                  </div>
                )}
              </div>

              <Button
                type="button"
                className="w-full"
                onClick={handleBroadcast}
                disabled={sendCampaign.isPending || activeSubscriberCount === 0}
              >
                {sendMode === "schedule" ? (
                  <Clock className="w-4 h-4 mr-1.5" />
                ) : (
                  <Send className="w-4 h-4 mr-1.5" />
                )}
                {sendCampaign.isPending
                  ? "Processing..."
                  : sendMode === "schedule"
                    ? `Schedule for ${activeSubscriberCount} Active Subscribers`
                    : `Broadcast to ${activeSubscriberCount} Active Subscribers`}
              </Button>
            </div>
          </div>

          {/* Live Email Preview */}
          <div className={`${showPreview ? "block" : "hidden lg:block"} bg-slate-100 border border-slate-200 rounded-xl p-5`}>
            <div className="flex items-center justify-between mb-3">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Live Email Preview
              </p>
              <div className="inline-flex items-center bg-white border border-slate-200 rounded-lg p-0.5">
                <button
                  type="button"
                  onClick={() => setPreviewDevice("desktop")}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold ${
                    previewDevice === "desktop" ? "bg-slate-900 text-white" : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Monitor className="w-3 h-3" />
                  Desktop
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewDevice("mobile")}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold ${
                    previewDevice === "mobile" ? "bg-slate-900 text-white" : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Smartphone className="w-3 h-3" />
                  Mobile
                </button>
              </div>
            </div>
            <div
              className={`bg-white border border-slate-200 rounded-lg overflow-hidden shadow-xs mx-auto transition-all ${
                previewDevice === "mobile" ? "max-w-[375px]" : "w-full"
              }`}
            >
              <div className="bg-[#161616] px-5 py-4 text-center border-b-[3px] border-brand">
                <Image
                  src="/Store4riders-Logo.webp"
                  alt="Store4Riders"
                  width={160}
                  height={44}
                  className="mx-auto h-auto object-contain"
                  priority
                />
                <p className="text-[10px] uppercase tracking-[2px] text-slate-400 font-semibold mt-1.5">
                  Motorcycle Riding Gear &amp; Accessories
                </p>
              </div>
              <div className="border-b border-slate-200 py-2.5 px-3 text-center text-[10px] font-bold uppercase tracking-wider text-slate-700 flex flex-wrap justify-center gap-2">
                <span>Helmets</span>
                <span className="text-slate-300">|</span>
                <span>Jackets</span>
                <span className="text-slate-300">|</span>
                <span>Gloves</span>
                <span className="text-slate-300">|</span>
                <span>Boots</span>
                <span className="text-slate-300">|</span>
                <span style={{ color: accentColor }}>Sale</span>
              </div>
              <div className="p-6 space-y-4">
                <p className="text-[11px] text-slate-400">
                  <strong>Subject:</strong> {subject || "(No subject)"}
                </p>
                {heroImageUrl.trim() && (
                  <div className="rounded-lg overflow-hidden border border-slate-200 bg-slate-50">
                    {heroImageError ? (
                      <div className="p-3 text-center text-[11px] font-medium text-amber-700 bg-amber-50">
                        External image URL could not load (hotlinking blocked or invalid image URL). Use the <strong>Upload</strong> button to host it on S3/CloudFront.
                      </div>
                    ) : (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={heroImageUrl.trim()}
                        alt={headline || "Newsletter banner"}
                        referrerPolicy="no-referrer"
                        onError={() => setHeroImageError(true)}
                        className="w-full h-auto object-cover max-h-48"
                      />
                    )}
                  </div>
                )}
                <div>
                  <span
                    className="inline-block bg-red-50 border border-red-200 text-[10px] font-extrabold tracking-widest uppercase px-2.5 py-1 rounded-full"
                    style={{ color: accentColor }}
                  >
                    {badgeText.trim() ||
                      (category === "new_arrival"
                        ? "NEW ARRIVALS"
                        : category === "promo"
                          ? "EXCLUSIVE OFFER"
                          : category === "guide"
                            ? "RIDER GUIDE"
                            : "STORE4RIDERS DISPATCH")}
                  </span>
                </div>
                <h3 className="text-xl font-extrabold text-slate-900 tracking-tight">
                  {headline || "(Email Headline)"}
                </h3>
                <div className="w-11 h-0.5 rounded" style={{ backgroundColor: accentColor }} />
                <div
                  className="prose prose-sm max-w-none text-slate-700"
                  dangerouslySetInnerHTML={{
                    __html: sanitizePreviewHtml(bodyHtml),
                  }}
                />
                {promoCode.trim() && (
                  <div
                    className="bg-red-50/70 rounded-lg p-3.5 text-center border border-dashed"
                    style={{ borderColor: accentColor }}
                  >
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Use Promo Code at Checkout
                    </p>
                    <p
                      className="text-lg font-extrabold tracking-widest mt-0.5"
                      style={{ color: accentColor }}
                    >
                      {promoCode.trim()}
                    </p>
                  </div>
                )}
                {ctaText && ctaUrl && (
                  <div className="pt-2 text-center">
                    <span
                      className="inline-block text-white text-xs font-bold px-6 py-3 rounded-lg"
                      style={{ backgroundColor: accentColor }}
                    >
                      {ctaText} &rarr;
                    </span>
                  </div>
                )}
                <div className="grid grid-cols-3 bg-slate-50 border border-slate-200 rounded-lg text-center text-[10px] font-bold text-slate-700 divide-x divide-slate-200">
                  <div className="py-2.5 px-1">100% Genuine Gear</div>
                  <div className="py-2.5 px-1">COD &amp; EMI Available</div>
                  <div className="py-2.5 px-1">Pan-India Dispatch</div>
                </div>
                <p className="text-[10px] text-slate-500 text-center">
                  Follow Store4Riders:{" "}
                  <span className="font-semibold text-slate-700">Instagram</span> &bull;{" "}
                  <span className="font-semibold text-slate-700">Facebook</span>
                </p>
                <p className="text-[11px] text-slate-400 text-center pt-3 border-t border-slate-100">
                  You received this email because you subscribed at Store4Riders.{" "}
                  <span className="underline">Unsubscribe</span>
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 2. Templates Tab */}
      {activeTab === "templates" && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap gap-2">
            {(["all", "new_arrival", "promo", "guide", "announcement"] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setTemplateFilter(cat)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                  templateFilter === cat
                    ? "bg-slate-900 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {cat === "all" ? "All Templates" : cat.replace("_", " ").toUpperCase()}
              </button>
            ))}
          </div>
          {templatesLoading ? (
            <div className="py-10 flex justify-center">
              <div className="w-8 h-8 border-4 border-brand border-t-transparent rounded-full animate-spin" />
            </div>
          ) : templates.length === 0 ? (
            <p className="text-sm text-slate-500 text-center py-8">No templates yet.</p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {templates
                .filter((t) => templateFilter === "all" || t.category === templateFilter)
                .map((tpl) => {
                const id = String(tpl._id || tpl.id);
                return (
                  <div
                    key={id}
                    className="border border-slate-200 rounded-xl p-4 flex flex-col justify-between gap-3 bg-slate-50/40"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-slate-200 text-slate-700">
                          {tpl.category}
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditTemplateModal(tpl)}
                            className="p-1 text-slate-500 hover:text-slate-900"
                            title="Edit Template"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteTemplate(tpl)}
                            className="p-1 text-slate-500 hover:text-red-600"
                            title="Delete Template"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <h3 className="text-sm font-bold text-slate-900">{tpl.name}</h3>
                      <p className="text-xs text-slate-500 mt-1 line-clamp-2">{tpl.subject}</p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => applyTemplateToComposer(tpl)}
                    >
                      Use in Composer
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 3. Subscribers Tab */}
      {activeTab === "subscribers" && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {subsLoading ? (
            <div className="py-10 flex justify-center">
              <div className="w-8 h-8 border-4 border-brand border-t-transparent rounded-full animate-spin" />
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase">
                    <tr>
                      <th className="px-4 py-3">Email</th>
                      <th className="px-4 py-3">Source</th>
                      <th className="px-4 py-3">Subscribed At</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(subsData?.items || []).map((sub, i) => (
                      <tr key={String(sub._id || sub.id || i)}>
                        <td className="px-4 py-3 font-medium text-slate-900">{sub.email}</td>
                        <td className="px-4 py-3 text-slate-600">{sub.source || "footer"}</td>
                        <td className="px-4 py-3 text-slate-500">
                          {sub.subscribedAt ? new Date(sub.subscribedAt).toLocaleDateString("en-IN") : "-"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {subsData && subsData.totalPages > 1 && (
                <div className="flex items-center justify-between px-4 py-3 border-t border-slate-200 text-xs">
                  <span>
                    Page {subsData.page} of {subsData.totalPages}
                  </span>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={subPage <= 1}
                      onClick={() => setSubPage((p) => p - 1)}
                    >
                      Prev
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={subPage >= subsData.totalPages}
                      onClick={() => setSubPage((p) => p + 1)}
                    >
                      Next
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* 4. Sent History Tab */}
      {activeTab === "history" && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {campaignsLoading ? (
            <div className="py-10 flex justify-center">
              <div className="w-8 h-8 border-4 border-brand border-t-transparent rounded-full animate-spin" />
            </div>
          ) : (campaignsData?.items || []).length === 0 ? (
            <p className="text-sm text-slate-500 text-center py-8">No campaigns sent yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase">
                  <tr>
                    <th className="px-4 py-3">Subject</th>
                    <th className="px-4 py-3">Recipients</th>
                    <th className="px-4 py-3">Sent / Failed</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Sent / Scheduled For</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(campaignsData?.items || []).map((c, i) => {
                    const campId = String(c._id || c.id || i);
                    return (
                      <tr key={campId}>
                        <td className="px-4 py-3 font-medium text-slate-900">{c.subject}</td>
                        <td className="px-4 py-3 text-slate-600">{c.recipientCount}</td>
                        <td className="px-4 py-3 text-slate-600">
                          {c.status === "scheduled" || c.status === "cancelled"
                            ? "-"
                            : `${c.sentCount} / ${c.failedCount}`}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              c.status === "completed"
                                ? "bg-emerald-50 text-emerald-700"
                                : c.status === "scheduled"
                                  ? "bg-blue-50 text-blue-700"
                                  : c.status === "cancelled"
                                    ? "bg-slate-100 text-slate-600"
                                    : c.status === "failed"
                                      ? "bg-red-50 text-red-700"
                                      : "bg-amber-50 text-amber-700"
                            }`}
                          >
                            {c.status}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-slate-500">
                          {c.status === "scheduled" && c.scheduledAt
                            ? `Scheduled: ${new Date(c.scheduledAt).toLocaleString("en-IN")}`
                            : c.sentAt
                              ? new Date(c.sentAt).toLocaleString("en-IN")
                              : c.scheduledAt
                                ? new Date(c.scheduledAt).toLocaleString("en-IN")
                                : "-"}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {c.status === "scheduled" && (c._id || c.id) ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={cancelCampaign.isPending}
                              onClick={() =>
                                handleCancelScheduled(String(c._id || c.id), c.subject)
                              }
                            >
                              Cancel
                            </Button>
                          ) : (
                            <span className="text-slate-300">-</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Template Create/Edit Modal */}
      <Modal
        isOpen={isTemplateModalOpen}
        onClose={() => setIsTemplateModalOpen(false)}
        title={editingTemplate ? "Edit Newsletter Template" : "New Newsletter Template"}
      >
        <form onSubmit={handleSaveTemplate} className="space-y-4">
          <Input
            label="Template Name *"
            value={tplName}
            onChange={(e) => setTplName(e.target.value)}
            required
          />
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Category</label>
            <SearchableSelect
              value={tplCategory}
              onChange={(val) => setTplCategory(val as NewsletterTemplateCategory)}
              searchable={false}
              ariaLabel="Template Category"
              buttonClassName="!px-3 !py-2 !border-slate-300 !text-xs"
              options={[
                { label: "Announcement", value: "announcement" },
                { label: "New Arrival", value: "new_arrival" },
                { label: "Promo / Sale", value: "promo" },
                { label: "Rider Guide", value: "guide" },
              ]}
            />
          </div>
          <Input
            label="Subject *"
            value={tplSubject}
            onChange={(e) => setTplSubject(e.target.value)}
            required
          />
          <Input
            label="Headline *"
            value={tplHeadline}
            onChange={(e) => setTplHeadline(e.target.value)}
            required
          />
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Email Body *</label>
            <RichTextEditor
              value={tplBodyHtml}
              onChange={setTplBodyHtml}
              placeholder="Write reusable template content..."
              minHeight="180px"
              showSeoTip={false}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Custom Badge Pill"
              value={tplBadgeText}
              onChange={(e) => setTplBadgeText(e.target.value)}
              placeholder="e.g. WEEKEND DROP"
            />
            <Input
              label="Promo Code (Optional)"
              value={tplPromoCode}
              onChange={(e) => setTplPromoCode(e.target.value.toUpperCase())}
              placeholder="e.g. RIDE10"
            />
          </div>
          <div className="grid grid-cols-2 gap-3 items-end">
            <div>
              <Input
                label="Hero Banner Image URL"
                value={tplHeroImageUrl}
                onChange={(e) => setTplHeroImageUrl(e.target.value)}
                placeholder="https://... (optional)"
              />
              <p className="text-[10px] text-slate-500 mt-1">
                Recommended: <strong>1200 &times; 400 px</strong> (3:1) or <strong>1080 &times; 540 px</strong> (2:1)
              </p>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Accent Color</label>
              <div className="flex items-center gap-2 py-1.5">
                {ACCENT_PRESETS.map((p) => (
                  <button
                    key={p.hex}
                    type="button"
                    onClick={() => setTplAccentColor(p.hex)}
                    className={`w-6 h-6 rounded-full border-2 ${
                      tplAccentColor.toUpperCase() === p.hex ? "border-slate-900" : "border-slate-200"
                    }`}
                    style={{ backgroundColor: p.hex }}
                  />
                ))}
                <input
                  type="color"
                  value={tplAccentColor}
                  onChange={(e) => setTplAccentColor(e.target.value)}
                  className="w-7 h-7 p-0 border-0 bg-transparent cursor-pointer"
                />
              </div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="CTA Text"
              value={tplCtaText}
              onChange={(e) => setTplCtaText(e.target.value)}
            />
            <Input
              label="CTA URL"
              value={tplCtaUrl}
              onChange={(e) => setTplCtaUrl(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setIsTemplateModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={createTemplate.isPending || updateTemplate.isPending}>
              Save Template
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        state={confirmState}
        isLoading={isConfirmLoading}
        onClose={closeConfirm}
        onConfirm={handleConfirm}
      />
    </div>
  );
}
