"use client";

import React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { cleanRichContent, handleRichTextClick } from "@/core/utils/cleanRichContent";
import {
  ArrowLeftRight,
  ShieldCheck,
  FileText,
  Lock,
  Scale,
  Truck,
  BookOpen,
  Info,
  PhoneCall,
  Mail,
  MessageSquare,
  Sparkles,
  HelpCircle,
  ExternalLink,
  Clock,
  CheckCircle2,
  AlertTriangle,
  HeartHandshake,
  Compass,
  Wrench,
  ChevronDown,
  Smartphone,
  Cookie
} from "lucide-react";
import { usePublicSettings } from "@/core/hooks/usePaymentSettings";
import { Breadcrumb, type BreadcrumbItem } from "@/components/ui/Breadcrumb";
import { TopBanner } from "@/modules/homepage/components/TopBanner";
import { Navbar } from "@/modules/homepage/components/Navbar";
import { Footer } from "@/modules/homepage/components/Footer";

export interface PolicyNavGroup {
  groupTitle: string;
  items: {
    label: string;
    href: string;
    badge?: string;
    icon: React.ComponentType<{ className?: string; size?: number }>;
  }[];
}

export const POLICY_NAV_GROUPS: PolicyNavGroup[] = [
  {
    groupTitle: "Orders & Exchanges",
    items: [
      {
        label: "Exchange & Replacements",
        href: "/returns-replacements-store4riders",
        icon: ArrowLeftRight,
      },
      {
        label: "Shipping & Delivery",
        href: "/shipping-policies-store4riders",
        icon: Truck,
      },
      {
        label: "Cash on Delivery (COD)",
        href: "/cash-on-delivery",
        icon: Clock,
      },
      {
        label: "Store4Riders Gpay/PhonePay",
        href: "/googlepay-phonepay",
        icon: Smartphone,
      },
      {
        label: "Warranty & Claims",
        href: "/warranty",
        icon: ShieldCheck,
      },
    ],
  },
  {
    groupTitle: "Legal & Store Policies",
    items: [
      {
        label: "Conditions of Sale & Use",
        href: "/store4riders-conditions-of-use-and-sale",
        icon: FileText,
      },
      {
        label: "Privacy & Cookie Policy",
        href: "/privacy-policy-cookie-restriction-mode",
        icon: Lock,
      },
      {
        label: "Enable Cookies Guide",
        href: "/enable-cookies",
        icon: Cookie,
      },
      {
        label: "Legal Information",
        href: "/legal-stuff",
        icon: Scale,
      },
      {
        label: "Store Policies",
        href: "/store4riders-store-policies",
        icon: BookOpen,
      },
    ],
  },
  {
    groupTitle: "Support & Services",
    items: [
      {
        label: "Rider Assist & Sizing",
        href: "/rider-assist",
        badge: "Expert",
        icon: Compass,
      },
      {
        label: "Gear Care Guide",
        href: "/care",
        icon: Wrench,
      },
      {
        label: "Collaboration & Partners",
        href: "/collaboration",
        icon: HeartHandshake,
      },
    ],
  },
  {
    groupTitle: "About Us",
    items: [
      {
        label: "About Store4Riders",
        href: "/about-us-store4riders",
        icon: Info,
      },
      {
        label: "Contact & Support",
        href: "/contact-store4riders",
        icon: PhoneCall,
      },
    ],
  },
];

export interface PolicyPageLayoutProps {
  title: string;
  subtitle?: string;
  badge?: string;
  badgeIcon?: React.ReactNode;
  lastUpdated?: string;
  currentSlug: string;
  summaryAlert?: {
    type?: "info" | "warning" | "success" | "brand";
    title?: string;
    text: React.ReactNode;
  };
  children: React.ReactNode;
}

export function PolicyPageLayout({
  title,
  subtitle,
  badge = "Official Store Policy",
  badgeIcon,
  lastUpdated = "October 2026",
  currentSlug,
  summaryAlert,
  children,
}: PolicyPageLayoutProps) {
  const pathname = usePathname();
  const router = useRouter();
  const activePath = currentSlug || pathname;
  const { data: settings, isLoading: isSettingsLoading } = usePublicSettings();

  // Check if admin has customized this page in database settings
  const cleanSlug = (currentSlug || pathname || "").replace(/^\/+/, "").replace(/\/+$/, "");
  const slugAliases: Record<string, string> = {
    "store4riders-conditions-of-use-and-sale": "terms",
    "terms": "store4riders-conditions-of-use-and-sale",
    "store4riders-store-policies": "store-policies",
    "store-policies": "store4riders-store-policies",
    "returns-replacements-store4riders": "returns",
    "returns": "returns-replacements-store4riders",
    "shipping-policies-store4riders": "shipping",
    "shipping": "shipping-policies-store4riders",
    "legal-stuff": "legal",
    "legal": "legal-stuff",
    "privacy-policy-cookie-restriction-mode": "privacy",
    "privacy": "privacy-policy-cookie-restriction-mode",
    "about-us-store4riders": "about-us",
    "about-us": "about-us-store4riders",
    "contact-store4riders": "contact-us",
    "contact-us": "contact-store4riders",
    "contact": "contact-store4riders",
    "gpay": "googlepay-phonepay",
    "google-pay": "googlepay-phonepay",
  };
  const targetSlug = slugAliases[cleanSlug] || cleanSlug;
  const customPage = settings?.policyPages?.find(
    (p) => (p.slug === cleanSlug || p.slug === targetSlug) && p.isActive !== false
  );

  const displayTitle = customPage?.title || title;
  const displaySubtitle =
    customPage?.subtitle !== undefined && customPage?.subtitle !== ""
      ? customPage.subtitle
      : subtitle;
  const displayBadge = customPage?.badge || badge;
  const displayLastUpdated = customPage?.lastUpdated || lastUpdated;

  const displaySummaryAlert = customPage?.summaryAlertText
    ? {
        type: (customPage.summaryAlertType || "info") as "info" | "warning" | "success" | "brand",
        title: customPage.summaryAlertTitle,
        text: customPage.summaryAlertText,
      }
    : summaryAlert;

  const hasCustomContent =
    targetSlug !== "googlepay-phonepay" &&
    Boolean(customPage?.contentHtml && customPage.contentHtml.trim().length > 0);

  const subPolicySlugs = new Set([
    "returns-replacements-store4riders",
    "returns",
    "shipping-policies-store4riders",
    "shipping",
    "warranty",
    "cash-on-delivery",
    "store4riders-conditions-of-use-and-sale",
    "terms",
    "privacy-policy-cookie-restriction-mode",
    "privacy",
    "legal-stuff",
    "legal",
    "enable-cookies",
  ]);
  const isSubPolicyPage = subPolicySlugs.has(cleanSlug) || subPolicySlugs.has(targetSlug);

  const breadcrumbItems: BreadcrumbItem[] = [
    { label: "Home", href: "/" },
    ...(isSubPolicyPage
      ? [{ label: "Store Policies", href: "/store4riders-store-policies" }]
      : []),
    { label: displayTitle },
  ];

  const supportPhone = settings?.supportPhone || "+91 - 7263007788";
  const supportEmail = settings?.supportEmail || "contact@store4riders.com";
  const rawWhatsapp = settings?.whatsappNumber || settings?.supportPhone || "7263007788";
  const digits = rawWhatsapp.replace(/\D/g, "");
  const whatsappNumber = digits.length === 10 ? `91${digits}` : digits;

  const isItemActive = (href: string) => {
    if (activePath === href) return true;
    if (
      (href === "/returns" || href === "/returns-replacements-store4riders") &&
      (activePath === "/returns" || activePath === "/returns-replacements-store4riders")
    ) return true;
    if (
      (href === "/terms" || href === "/store4riders-conditions-of-use-and-sale") &&
      (activePath === "/terms" || activePath === "/store4riders-conditions-of-use-and-sale")
    ) return true;
    if (
      (href === "/store-policies" || href === "/store4riders-store-policies") &&
      (activePath === "/store-policies" || activePath === "/store4riders-store-policies")
    ) return true;
    if (
      (href === "/shipping" || href === "/shipping-policies-store4riders") &&
      (activePath === "/shipping" || activePath === "/shipping-policies-store4riders")
    ) return true;
    if (
      (href === "/legal" || href === "/legal-stuff") &&
      (activePath === "/legal" || activePath === "/legal-stuff")
    ) return true;
    if (
      (href === "/privacy" || href === "/privacy-policy-cookie-restriction-mode") &&
      (activePath === "/privacy" || activePath === "/privacy-policy-cookie-restriction-mode")
    ) return true;
    if (
      (href === "/about-us" || href === "/about-us-store4riders") &&
      (activePath === "/about-us" || activePath === "/about-us-store4riders")
    ) return true;
    if (
      (href === "/contact-us" || href === "/contact" || href === "/contact-store4riders") &&
      (activePath === "/contact-us" || activePath === "/contact" || activePath === "/contact-store4riders")
    ) return true;
    if (
      (href === "/googlepay-phonepay" || href === "/gpay" || href === "/google-pay") &&
      (activePath === "/gpay" || activePath === "/googlepay-phonepay" || activePath === "/google-pay")
    ) return true;
    return false;
  };

  return (
    <div className="w-full min-h-screen flex flex-col font-sans bg-slate-50 text-slate-900 selection:bg-brand selection:text-white">
      {/* Top Announcement Bar */}
      <header className="w-full">
        <TopBanner />
        <div className="w-full bg-[#161616] relative z-40 border-b border-[#2a2a2a] shadow-2xs sticky top-0">
          <Navbar logoText="Store4Riders" theme="dark-solid" />
        </div>
      </header>

      {/* Breadcrumb Navigation */}
      {isSettingsLoading && !settings ? (
        <nav
          aria-label="Breadcrumb"
          className="w-full bg-white border-b border-neutral-100"
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2.5 flex items-center gap-1.5 text-xs font-medium text-neutral-500">
            <Link href="/" className="hover:text-brand transition-colors text-neutral-500 font-medium">
              Home
            </Link>
            <span aria-hidden="true" className="mx-1.5 text-neutral-300 font-normal select-none">
              /
            </span>
            {isSubPolicyPage && (
              <>
                <Link
                  href="/store4riders-store-policies"
                  className="hover:text-brand transition-colors text-neutral-500 font-medium"
                >
                  Store Policies
                </Link>
                <span aria-hidden="true" className="mx-1.5 text-neutral-300 font-normal select-none">
                  /
                </span>
              </>
            )}
            <span className="inline-block h-3.5 w-36 bg-slate-200 rounded animate-pulse align-middle" />
          </div>
        </nav>
      ) : (
        <Breadcrumb items={breadcrumbItems} containerClassName="max-w-7xl" />
      )}

      {/* Main Content Body */}
      <div className="flex-1 w-full py-6 sm:py-8 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto space-y-6 sm:space-y-8">

          {/* Page Hero Banner Card */}
          <div className="bg-white rounded-2xl p-6 sm:p-10 shadow-xs border border-slate-200/80">
            {isSettingsLoading && !settings ? (
              <div className="animate-pulse space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="h-7 w-40 bg-slate-200 rounded-full" />
                  <div className="h-6 w-36 bg-slate-100 rounded-full" />
                </div>
                <div className="h-9 w-2/3 bg-slate-200 rounded-lg" />
                <div className="h-4 w-full max-w-2xl bg-slate-100 rounded" />
                <div className="h-4 w-3/4 max-w-xl bg-slate-100 rounded" />
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                  <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-brand/10 text-brand text-xs font-bold tracking-wide uppercase">
                    {badgeIcon || <Sparkles size={14} className="text-brand shrink-0" />}
                    <span>{displayBadge}</span>
                  </div>
                  <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 bg-slate-100 px-3 py-1 rounded-full">
                    <Clock size={12} className="text-slate-400" />
                    <span>Last Updated: {displayLastUpdated}</span>
                  </div>
                </div>

                <h1 className="text-2xl sm:text-4xl font-black tracking-tight text-slate-900 mb-3">
                  {displayTitle}
                </h1>

                {displaySubtitle && (
                  <p className="text-slate-600 text-sm sm:text-base leading-relaxed max-w-4xl">
                    {displaySubtitle}
                  </p>
                )}

                {/* Optional Summary Alert Note */}
                {displaySummaryAlert && (
                  <div
                    className={`mt-6 p-4 sm:p-5 rounded-xl border flex items-start gap-3.5 text-xs sm:text-sm ${
                      displaySummaryAlert.type === "warning"
                        ? "bg-amber-50 border-amber-200 text-amber-900"
                        : displaySummaryAlert.type === "brand"
                        ? "bg-brand/5 border-brand/20 text-brand-dark"
                        : displaySummaryAlert.type === "success"
                        ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                        : "bg-blue-50 border-blue-200 text-blue-900"
                    }`}
                  >
                    {displaySummaryAlert.type === "warning" ? (
                      <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                    ) : displaySummaryAlert.type === "success" ? (
                      <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                    ) : (
                      <Info className="w-5 h-5 text-brand shrink-0 mt-0.5" />
                    )}
                    <div className="space-y-1">
                      {displaySummaryAlert.title && (
                        <div className="font-bold tracking-tight">
                          {displaySummaryAlert.title}
                        </div>
                      )}
                      <div className="leading-relaxed">{displaySummaryAlert.text}</div>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Mobile Horizontal Quick-Nav Bar */}
          <div className="lg:hidden bg-white rounded-xl p-3 border border-slate-200/80 shadow-xs">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2 flex items-center gap-1.5">
              <Compass size={13} className="text-brand" />
              <span>Jump to Policy or Guide</span>
            </div>
            <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-none snap-x">
              {POLICY_NAV_GROUPS.flatMap((g) => g.items).map((item) => {
                const isActive = isItemActive(item.href);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`snap-start shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                      isActive
                        ? "bg-brand text-white shadow-xs"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200/80"
                    }`}
                  >
                    <Icon size={13} />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>

          {/* 2-Column Responsive Layout */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Desktop Sticky Sidebar */}
            <aside className="hidden lg:block lg:col-span-4 xl:col-span-3 space-y-6 sticky top-28 self-start">
              {/* Policy Directory Nav */}
              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5">
                <div className="flex items-center justify-between pb-3 mb-3 border-b border-slate-100">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                    <BookOpen size={14} className="text-brand" />
                    <span>Store Policies</span>
                  </h3>
                  <span className="text-[10px] font-bold bg-slate-100 text-slate-600 px-2 py-0.5 rounded-full">
                    Directory
                  </span>
                </div>

                <div className="space-y-5">
                  {POLICY_NAV_GROUPS.map((group) => (
                    <div key={group.groupTitle} className="space-y-1">
                      <div className="text-[11px] font-bold text-slate-600 uppercase tracking-wider px-2 py-1">
                        {group.groupTitle}
                      </div>
                      <div className="space-y-0.5">
                        {group.items.map((item) => {
                          const isActive = isItemActive(item.href);
                          const Icon = item.icon;
                          return (
                            <Link
                              key={item.href}
                              href={item.href}
                              className={`group flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium transition-all ${
                                isActive
                                  ? "bg-brand/10 text-brand font-bold border-l-4 border-brand pl-2.5 shadow-2xs"
                                  : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <Icon
                                  size={15}
                                  className={`shrink-0 transition-colors ${
                                    isActive
                                      ? "text-brand"
                                      : "text-slate-400 group-hover:text-slate-700"
                                  }`}
                                />
                                <span className="truncate">{item.label}</span>
                              </div>
                              {item.badge && (
                                <span
                                  className={`text-[10px] px-1.5 py-0.2 rounded font-bold uppercase tracking-wider shrink-0 ${
                                    isActive
                                      ? "bg-brand text-white"
                                      : "bg-slate-100 text-slate-600"
                                  }`}
                                >
                                  {item.badge}
                                </span>
                              )}
                            </Link>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Rider Support Desk Widget */}
              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5 space-y-4">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-brand/10 text-brand flex items-center justify-center shrink-0">
                    <PhoneCall size={16} />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">
                      Rider Support Desk
                    </h4>
                    <p className="text-[11px] text-slate-500">
                      Have questions about this policy?
                    </p>
                  </div>
                </div>

                <p className="text-xs text-slate-600 leading-relaxed">
                  Our certified moto gear advisors are available to assist with
                  sizing, order exchanges, and warranty inquiries.
                </p>

                <div className="space-y-2 pt-1 text-xs">
                  <a
                    href={`https://wa.me/${whatsappNumber}?text=Hi%20Store4Riders%2C%20I%20have%20a%20query%20about%20your%20policies`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full min-h-[40px] flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold py-2 px-3 rounded-xl transition-colors shadow-2xs"
                  >
                    <MessageSquare size={14} />
                    <span>Chat on WhatsApp</span>
                  </a>

                  <a
                    href={`tel:${supportPhone}`}
                    className="w-full min-h-[40px] flex items-center justify-center gap-2 bg-slate-50 hover:bg-slate-100 border border-slate-200/80 text-slate-800 font-semibold py-2 px-3 rounded-xl transition-colors"
                  >
                    <PhoneCall size={14} className="text-slate-500" />
                    <span>{supportPhone}</span>
                  </a>

                  <a
                    href={`mailto:${supportEmail}`}
                    className="w-full min-h-[38px] flex items-center justify-center gap-2 bg-slate-50 hover:bg-slate-100 border border-slate-200/80 text-slate-600 hover:text-slate-900 py-1.5 px-3 rounded-xl transition-colors text-[11px] truncate"
                  >
                    <Mail size={13} className="text-slate-400 shrink-0" />
                    <span className="truncate">{supportEmail}</span>
                  </a>
                </div>

                <div className="pt-2.5 border-t border-slate-100 text-[11px] text-slate-500 flex items-center justify-between">
                  <span>Support Hours</span>
                  <span className="font-semibold text-slate-700">
                    Mon - Sat: 10AM - 7PM IST
                  </span>
                </div>
              </div>
            </aside>

            {/* Main Content Area */}
            <main className="lg:col-span-8 xl:col-span-9 space-y-8 min-w-0 max-w-full overflow-hidden">
              {/* Robust Content Card (Never breaks or overflows) */}
              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-6 sm:p-10 min-w-0 max-w-full overflow-hidden">
                <article
                  onClick={(e) => handleRichTextClick(e, router)}
                  className="policy-prose s4r-rich-content text-left break-words max-w-none text-slate-700 leading-relaxed text-sm sm:text-base space-y-6 prose-a:text-blue-600 hover:prose-a:text-blue-800 prose-a:underline"
                >
                  {isSettingsLoading && !settings ? (
                    <div className="space-y-4 py-2 animate-pulse" aria-label="Loading policy content">
                      <div className="h-5 bg-slate-200 rounded w-1/3" />
                      <div className="h-4 bg-slate-100 rounded w-full" />
                      <div className="h-4 bg-slate-100 rounded w-5/6" />
                      <div className="h-4 bg-slate-100 rounded w-4/5" />
                      <div className="h-5 bg-slate-200 rounded w-1/4 mt-6" />
                      <div className="h-4 bg-slate-100 rounded w-full" />
                      <div className="h-4 bg-slate-100 rounded w-3/4" />
                    </div>
                  ) : hasCustomContent ? (
                    <div dangerouslySetInnerHTML={{ __html: cleanRichContent(customPage!.contentHtml) }} />
                  ) : (
                    children
                  )}
                </article>

                {/* Bottom Assistance Banner */}
                <div className="mt-8 pt-6 border-t border-slate-100">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 sm:p-5 rounded-xl bg-slate-50 border border-slate-200/90">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-brand/10 text-brand flex items-center justify-center shrink-0">
                        <Mail size={18} />
                      </div>
                      <div className="min-w-0">
                        <h4 className="text-sm sm:text-base font-bold text-slate-900">
                          Need clarification on this policy?
                        </h4>
                        <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                          Our rider support team is always ready to assist you.
                        </p>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 sm:flex items-center gap-2.5 w-full sm:w-auto shrink-0">
                      <Link
                        href="/contact-store4riders"
                        className="min-h-[42px] inline-flex items-center justify-center gap-1.5 bg-white hover:bg-slate-100 text-slate-900 border border-slate-300 text-xs font-semibold px-4 py-2 rounded-lg transition-colors shadow-2xs"
                      >
                        <Mail size={14} className="text-slate-600 shrink-0" />
                        <span>Contact Support</span>
                      </Link>
                      <a
                        href={`https://wa.me/${whatsappNumber}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[42px] inline-flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold px-4 py-2 rounded-lg transition-colors shadow-2xs"
                      >
                        <MessageSquare size={14} className="shrink-0" />
                        <span>WhatsApp</span>
                      </a>
                    </div>
                  </div>
                </div>
              </div>
            </main>
          </div>
        </div>
      </div>

      {/* Global Store Footer */}
      <div className="bg-neutral-950 pb-32 lg:pb-0 w-full mt-auto">
        <Footer />
      </div>
    </div>
  );
}
