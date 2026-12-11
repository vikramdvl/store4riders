"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import Image from "next/image";
import { Mail, Phone, MapPin, ArrowRight, Instagram, Facebook, Youtube, ChevronDown } from "lucide-react";
import { toast } from "sonner";
import { usePublicSettings } from "@/core/hooks/usePaymentSettings";
import { useAuthStore } from "@/stores/useAuthStore";
import { apiClient } from "@/core/api/client";
import { extractApiErrorInfo } from "@/core/utils/apiError";
import { IFooterLink } from "@store4riders/shared-types";

const DEFAULT_ABOUT_LINKS: IFooterLink[] = [
  { label: "About us", url: "/about-us-store4riders", openInNewTab: false },
  { label: "Contact Us", url: "/contact-store4riders", openInNewTab: false },
];

const DEFAULT_EXCHANGE_LINKS: IFooterLink[] = [
  { label: "Exchange & Replacements", url: "/returns-replacements-store4riders", openInNewTab: false },
  { label: "Warranty", url: "/warranty", openInNewTab: false },
  { label: "Shipping Policies", url: "/shipping-policies-store4riders", openInNewTab: false },
];

const DEFAULT_POLICIES_LINKS: IFooterLink[] = [
  { label: "Conditions of Sale & Use", url: "/store4riders-conditions-of-use-and-sale", openInNewTab: false },
  { label: "Privacy and Cookie Policy", url: "/privacy-policy-cookie-restriction-mode", openInNewTab: false },
  { label: "Legal", url: "/legal-stuff", openInNewTab: false },
  { label: "Store Policies", url: "/store4riders-store-policies", openInNewTab: false },
];

const DEFAULT_SUPPORT_LINKS: IFooterLink[] = [
  { label: "Your Account", url: "/account", openInNewTab: false },
  { label: "Wish List", url: "/account/wishlist", openInNewTab: false },
  { label: "Rider Assist", url: "/rider-assist", openInNewTab: false },
  { label: "Cash on Delivery", url: "/cash-on-delivery", openInNewTab: false },
  { label: "Store4Riders Gpay/PhonePay", url: "/googlepay-phonepay", openInNewTab: false },
  { label: "Collaboration", url: "/collaboration", openInNewTab: false },
];

const DEFAULT_BOTTOM_LINKS: IFooterLink[] = [
  { label: "Privacy Policy", url: "/privacy-policy-cookie-restriction-mode", openInNewTab: false },
  { label: "Terms of Service", url: "/store4riders-conditions-of-use-and-sale", openInNewTab: false },
  { label: "Exchange Policy", url: "/returns-replacements-store4riders", openInNewTab: false },
];

/**
 * Footer Component
 * 
 * Fully dynamic footer powered by Admin Settings:
 * - Column 1: Store Logo, custom Tagline/About, Contact details & Social Media icons
 * - Column 2: Editable Column Title & dynamic links (Collapsible accordion on mobile)
 * - Column 3: Editable Column Title & dynamic links (Collapsible accordion on mobile)
 * - Column 4: Newsletter Subscription with editable title, subtitle, and placeholder
 * - Bottom Bar: Dynamic Copyright text (with {year} token) & editable policy links
 */
const CANONICAL_POLICY_URL_MAP: Record<string, string> = {
  "/privacy": "/privacy-policy-cookie-restriction-mode",
  "/returns": "/returns-replacements-store4riders",
  "/shipping": "/shipping-policies-store4riders",
  "/terms": "/store4riders-conditions-of-use-and-sale",
  "/legal": "/legal-stuff",
  "/store-policies": "/store4riders-store-policies",
  "/about-us": "/about-us-store4riders",
  "/contact-us": "/contact-store4riders",
  "/contact": "/contact-store4riders",
  "/gpay": "/googlepay-phonepay",
  "/google-pay": "/googlepay-phonepay",
};

const normalizePolicyLinks = (links: IFooterLink[]): IFooterLink[] =>
  links.map((link) => {
    const clean = (link.url || "").trim().replace(/\/+$/, "");
    const mapped = CANONICAL_POLICY_URL_MAP[clean];
    return mapped ? { ...link, url: mapped } : link;
  });

const NEWSLETTER_STORAGE_KEY = "s4r_newsletter_subscribed_email";

export const Footer: React.FC = () => {
  const { data: settings } = usePublicSettings({ includePolicyPages: false });
  const { isAuthenticated } = useAuthStore();
  const [email, setEmail] = useState("");
  const [isSubscribing, setIsSubscribing] = useState(false);
  const [subscribedEmail, setSubscribedEmail] = useState<string | null>(null);
  const [isUnsubscribing, setIsUnsubscribing] = useState(false);
  const [openSection, setOpenSection] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    try {
      const saved = window.localStorage.getItem(NEWSLETTER_STORAGE_KEY);
      if (saved && saved.includes("@")) {
        setSubscribedEmail(saved);
      }
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const toggleSection = (section: string) => {
    setOpenSection((prev) => (prev === section ? null : section));
  };

  const resolveLinkHref = (url: string) => {
    if (!isAuthenticated && (url === "/account" || url.startsWith("/account/"))) {
      return `/login?redirect=${encodeURIComponent(url)}`;
    }
    return url;
  };

  const footer = mounted ? settings?.footerConfig : undefined;

  // Column 1 Contact & About Data
  const aboutText = footer?.aboutText?.trim() || "";
  const showContact = footer?.showContact !== false;
  const showSocialLinks = footer?.showSocialLinks !== false;

  const phone = footer?.contactPhone?.trim() || settings?.whatsappNumber || settings?.supportPhone || "+91 - 7263007788";
  const emailAddress = footer?.contactEmail?.trim() || settings?.supportEmail || "support@store4riders.com";
  const address = footer?.contactAddress?.trim() || "";

  const instagramUrl = settings?.instagramUrl || "https://www.instagram.com/store4riders/";
  const facebookUrl = settings?.facebookUrl || "https://www.facebook.com/store4riders/";
  const youtubeUrl = settings?.youtubeUrl || "https://www.youtube.com/channel/UCfXjs09-TOC1WJnutHUjphg";

  // Strict URL sets to guarantee About Us and Policies are separated from Support and Exchange
  const policyUrls = new Set([
    "/terms",
    "/privacy",
    "/legal",
    "/store-policies",
    "/store4riders-conditions-of-use-and-sale",
    "/store4riders-store-policies",
    "/legal-stuff",
    "/privacy-policy-cookie-restriction-mode",
  ]);
  const aboutUrls = new Set([
    "/about-us",
    "/contact-us",
    "/about-us-store4riders",
    "/contact-store4riders",
    "/contact",
  ]);

  // Tab 1: ABOUT US
  const aboutTitle = footer?.column4Title?.trim() || "ABOUT US";
  let rawAboutLinks: IFooterLink[] | null = Array.isArray(footer?.column4Links)
    ? footer.column4Links
    : null;
  if (rawAboutLinks === null && Array.isArray(footer?.column2Links)) {
    const extracted = footer.column2Links.filter((l) => aboutUrls.has(l.url));
    if (extracted.length > 0) rawAboutLinks = extracted;
  }
  const aboutLinks = normalizePolicyLinks(rawAboutLinks !== null ? rawAboutLinks : DEFAULT_ABOUT_LINKS);

  // Tab 2: EXCHANGE & REPLACEMENTS
  const exchangeTitle = footer?.column1Title?.trim() || "EXCHANGE & REPLACEMENTS";
  const hasExplicitCol1 = Array.isArray(footer?.column1Links);
  const exchangeLinks = normalizePolicyLinks(
    hasExplicitCol1
      ? (Array.isArray(footer?.column3Links)
          ? footer!.column1Links!
          : footer!.column1Links!.filter((link) => !policyUrls.has(link.url)))
      : DEFAULT_EXCHANGE_LINKS
  );

  // Tab 3: POLICIES & LEGAL
  const policiesTitle = footer?.column3Title?.trim() || "POLICIES & LEGAL";
  let rawPoliciesLinks: IFooterLink[] | null = Array.isArray(footer?.column3Links)
    ? footer.column3Links
    : null;
  if (rawPoliciesLinks === null && Array.isArray(footer?.column1Links)) {
    const extracted = footer.column1Links.filter((l) => policyUrls.has(l.url));
    if (extracted.length > 0) rawPoliciesLinks = extracted;
  }
  const policiesLinks = normalizePolicyLinks(rawPoliciesLinks !== null ? rawPoliciesLinks : DEFAULT_POLICIES_LINKS);

  // Tab 4: SUPPORT AND SERVICES
  const supportTitle = footer?.column2Title?.trim() || "SUPPORT AND SERVICES";
  const hasExplicitCol2 = Array.isArray(footer?.column2Links);
  const supportLinks = normalizePolicyLinks(
    hasExplicitCol2
      ? (Array.isArray(footer?.column4Links)
          ? footer!.column2Links!
          : footer!.column2Links!.filter((link) => !aboutUrls.has(link.url)))
      : DEFAULT_SUPPORT_LINKS
  );

  // Newsletter
  const newsletterTitle = footer?.newsletterTitle?.trim() || "SUBSCRIBE US";
  const newsletterSubtitle = footer?.newsletterSubtitle?.trim() || "Get updates on new riding gear arrivals, exclusive discount coupons, and offers.";
  let rawPlaceholder = footer?.newsletterPlaceholder?.trim() || "";
  if (!rawPlaceholder || rawPlaceholder.toLowerCase() === "enter your email address") {
    rawPlaceholder = "Enter your email";
  }
  const newsletterPlaceholder = rawPlaceholder;

  // Sub-Footer Copyright & Bottom Links
  const currentYear = new Date().getFullYear().toString();
  const rawCopyright = footer?.copyrightText?.trim() || "© {year} MotoHive Media Pvt. Ltd. (Store4Riders). All rights reserved.";
  const copyrightText = rawCopyright.replace(/\{year\}/g, currentYear);

  const bottomLinks = normalizePolicyLinks(
    Array.isArray(footer?.bottomLinks)
      ? footer.bottomLinks
      : DEFAULT_BOTTOM_LINKS
  );

  const handleSubscribe = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = email.trim();
    if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      toast.error("Please enter a valid email address.");
      return;
    }
    setIsSubscribing(true);
    try {
      const response = await apiClient.post("/newsletter/subscribe", { email: trimmed });
      const normalized = trimmed.toLowerCase();
      setSubscribedEmail(normalized);
      try {
        window.localStorage.setItem(NEWSLETTER_STORAGE_KEY, normalized);
      } catch {
        // Ignore storage errors
      }
      toast.success(response.data?.message || "Thank you for subscribing to Store4Riders updates!");
      setEmail("");
    } catch (err: any) {
      toast.error(
        extractApiErrorInfo(err, "Subscription failed. Please try again.").message
      );
    } finally {
      setIsSubscribing(false);
    }
  };

  const handleUnsubscribe = async () => {
    if (!subscribedEmail || isUnsubscribing) return;
    setIsUnsubscribing(true);
    try {
      const response = await apiClient.post("/newsletter/unsubscribe", {
        email: subscribedEmail,
      });
      setSubscribedEmail(null);
      try {
        window.localStorage.removeItem(NEWSLETTER_STORAGE_KEY);
      } catch {
        // Ignore storage errors
      }
      toast.success(
        response.data?.message || "You have been unsubscribed from Store4Riders updates."
      );
    } catch (err: any) {
      toast.error(
        extractApiErrorInfo(err, "Could not unsubscribe right now. Please try again.").message
      );
    } finally {
      setIsUnsubscribing(false);
    }
  };

  return (
    <footer className="w-full bg-black text-white pt-10 md:pt-16 pb-12 border-t border-neutral-900">
      <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 xl:px-12">
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-[minmax(220px,1.4fr)_1fr_1fr_1fr_1fr_minmax(210px,1.3fr)] xl:grid-cols-[minmax(280px,1.5fr)_1fr_1.1fr_1.1fr_1.1fr_minmax(240px,1.4fr)] gap-6 lg:gap-4 xl:gap-8">
          
          {/* Column 1: Brand Logo, About, Contact info & Social Media */}
          <div className="flex flex-col gap-4 sm:gap-6 sm:col-span-2 md:col-span-3 lg:col-span-1 pb-4 border-b border-neutral-900 lg:border-none lg:pb-0">
            <div className="relative h-[46px] w-[184px] md:h-12 md:w-48 -ml-1 sm:-ml-2 mb-1 overflow-hidden rounded-sm">
              <Image 
                src="/Store4riders-Logo.webp" 
                alt="Store4Riders Logo" 
                fill 
                sizes="(max-width: 768px) 184px, 192px"
                className="object-contain object-left mix-blend-screen" 
              />
            </div>

            {aboutText && (
              <p className="text-xs sm:text-[13px] text-neutral-300 leading-relaxed font-sans -mt-2">
                {aboutText}
              </p>
            )}
            
            {showContact && (
              <div 
                className="flex flex-col gap-2.5 text-xs sm:text-sm font-sans text-neutral-300"
                suppressHydrationWarning
              >
                {phone && (
                  <a
                    href={`tel:${phone.replace(/[^\d+]/g, "")}`}
                    className="inline-flex items-center gap-2 whitespace-nowrap text-neutral-300 hover:text-white transition-colors group"
                    title={`Call Store4Riders at ${phone}`}
                    suppressHydrationWarning
                  >
                    <Phone className="w-3.5 h-3.5 text-banner shrink-0" />
                    <span className="font-medium text-white group-hover:text-banner transition-colors shrink-0">
                      Contact Us:
                    </span>
                    <span className="group-hover:underline" suppressHydrationWarning>
                      {phone}
                    </span>
                  </a>
                )}
                {emailAddress && (
                  <a
                    href={`mailto:${emailAddress}`}
                    className="inline-flex items-center gap-2 whitespace-nowrap text-neutral-300 hover:text-white transition-colors group"
                    title={`Email Store4Riders at ${emailAddress}`}
                    suppressHydrationWarning
                  >
                    <Mail className="w-3.5 h-3.5 text-banner shrink-0" />
                    <span className="font-medium text-white group-hover:text-banner transition-colors shrink-0">
                      Email:
                    </span>
                    <span className="group-hover:underline" suppressHydrationWarning>
                      {emailAddress}
                    </span>
                  </a>
                )}
                {address && (
                  <div className="flex items-start gap-2 text-neutral-300" suppressHydrationWarning>
                    <MapPin className="w-3.5 h-3.5 text-banner shrink-0 mt-0.5" />
                    <div className="flex flex-col">
                      <span className="font-medium text-white">
                        Address:
                      </span>
                      <span className="leading-relaxed" suppressHydrationWarning>
                        {address}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Social Media Icons */}
            {showSocialLinks && (
              <div className="flex flex-col gap-2 pt-1">
                <span className="text-[11px] sm:text-xs font-semibold tracking-wider uppercase text-neutral-400">
                  Connect With Us
                </span>
                <div className="flex items-center gap-2.5 sm:gap-3">
                  {instagramUrl && (
                    <a
                      href={instagramUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="Follow Store4Riders on Instagram"
                      className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-neutral-900 border border-neutral-800 hover:bg-banner hover:border-banner text-neutral-400 hover:text-white flex items-center justify-center transition-all duration-300 hover:scale-110 shadow-xs"
                    >
                      <Instagram className="w-4 h-4" />
                    </a>
                  )}
                  {facebookUrl && (
                    <a
                      href={facebookUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="Follow Store4Riders on Facebook"
                      className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-neutral-900 border border-neutral-800 hover:bg-banner hover:border-banner text-neutral-400 hover:text-white flex items-center justify-center transition-all duration-300 hover:scale-110 shadow-xs"
                    >
                      <Facebook className="w-4 h-4" />
                    </a>
                  )}
                  {youtubeUrl && (
                    <a
                      href={youtubeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="Subscribe to Store4Riders on YouTube"
                      className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-neutral-900 border border-neutral-800 hover:bg-banner hover:border-banner text-neutral-400 hover:text-white flex items-center justify-center transition-all duration-300 hover:scale-110 shadow-xs"
                    >
                      <Youtube className="w-4 h-4" />
                    </a>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Column 2: ABOUT US (Collapsible accordion on mobile) */}
          <div className="flex flex-col border-b border-neutral-900 pb-4 lg:border-none lg:pb-0">
            <button
              type="button"
              suppressHydrationWarning
              onClick={() => toggleSection("about")}
              className="w-full flex items-center justify-between py-2 lg:py-0 text-left cursor-pointer group"
            >
              <h3 className="text-xs sm:text-sm font-semibold tracking-wider text-white uppercase lg:mb-6" suppressHydrationWarning>
                {aboutTitle}
              </h3>
              <ChevronDown 
                className={`w-4 h-4 text-neutral-400 group-hover:text-white transition-transform duration-300 lg:hidden ${
                  openSection === "about" ? "rotate-180 text-white" : ""
                }`} 
              />
            </button>
            <ul suppressHydrationWarning className={`flex flex-col gap-2.5 sm:gap-3 text-xs sm:text-sm text-neutral-400 pt-3 lg:pt-0 ${
              openSection === "about" ? "flex" : "hidden lg:flex"
            }`}>
              {aboutLinks.map((link, idx) => (
                <li key={`about-link-${idx}`}>
                  <Link 
                    suppressHydrationWarning
                    href={resolveLinkHref(link.url)}
                    prefetch={false}
                    target={link.openInNewTab ? "_blank" : undefined}
                    rel={link.openInNewTab ? "noopener noreferrer" : undefined}
                    className="hover:text-white transition-colors"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Column 3: EXCHANGE & REPLACEMENTS (Collapsible accordion on mobile) */}
          <div className="flex flex-col border-b border-neutral-900 pb-4 lg:border-none lg:pb-0">
            <button
              type="button"
              suppressHydrationWarning
              onClick={() => toggleSection("exchange")}
              className="w-full flex items-center justify-between py-2 lg:py-0 text-left cursor-pointer group"
            >
              <h3 className="text-xs sm:text-sm font-semibold tracking-wider text-white uppercase lg:mb-6" suppressHydrationWarning>
                {exchangeTitle}
              </h3>
              <ChevronDown 
                className={`w-4 h-4 text-neutral-400 group-hover:text-white transition-transform duration-300 lg:hidden ${
                  openSection === "exchange" ? "rotate-180 text-white" : ""
                }`} 
              />
            </button>
            <ul suppressHydrationWarning className={`flex flex-col gap-2.5 sm:gap-3 text-xs sm:text-sm text-neutral-400 pt-3 lg:pt-0 ${
              openSection === "exchange" ? "flex" : "hidden lg:flex"
            }`}>
              {exchangeLinks.map((link, idx) => (
                <li key={`exchange-link-${idx}`}>
                  <Link 
                    suppressHydrationWarning
                    href={resolveLinkHref(link.url)}
                    prefetch={false}
                    target={link.openInNewTab ? "_blank" : undefined}
                    rel={link.openInNewTab ? "noopener noreferrer" : undefined}
                    className="hover:text-white transition-colors"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Column 4: POLICIES & LEGAL (Collapsible accordion on mobile) */}
          <div className="flex flex-col border-b border-neutral-900 pb-4 lg:border-none lg:pb-0">
            <button
              type="button"
              suppressHydrationWarning
              onClick={() => toggleSection("policies")}
              className="w-full flex items-center justify-between py-2 lg:py-0 text-left cursor-pointer group"
            >
              <h3 className="text-xs sm:text-sm font-semibold tracking-wider text-white uppercase lg:mb-6" suppressHydrationWarning>
                {policiesTitle}
              </h3>
              <ChevronDown 
                className={`w-4 h-4 text-neutral-400 group-hover:text-white transition-transform duration-300 lg:hidden ${
                  openSection === "policies" ? "rotate-180 text-white" : ""
                }`} 
              />
            </button>
            <ul suppressHydrationWarning className={`flex flex-col gap-2.5 sm:gap-3 text-xs sm:text-sm text-neutral-400 pt-3 lg:pt-0 ${
              openSection === "policies" ? "flex" : "hidden lg:flex"
            }`}>
              {policiesLinks.map((link, idx) => (
                <li key={`policies-link-${idx}`}>
                  <Link 
                    suppressHydrationWarning
                    href={resolveLinkHref(link.url)}
                    prefetch={false}
                    target={link.openInNewTab ? "_blank" : undefined}
                    rel={link.openInNewTab ? "noopener noreferrer" : undefined}
                    className="hover:text-white transition-colors"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Column 5: SUPPORT AND SERVICES (Collapsible accordion on mobile) */}
          <div className="flex flex-col border-b border-neutral-900 pb-4 lg:border-none lg:pb-0">
            <button
              type="button"
              suppressHydrationWarning
              onClick={() => toggleSection("support")}
              className="w-full flex items-center justify-between py-2 lg:py-0 text-left cursor-pointer group"
            >
              <h3 className="text-xs sm:text-sm font-semibold tracking-wider text-white uppercase lg:mb-6" suppressHydrationWarning>
                {supportTitle}
              </h3>
              <ChevronDown 
                className={`w-4 h-4 text-neutral-400 group-hover:text-white transition-transform duration-300 lg:hidden ${
                  openSection === "support" ? "rotate-180 text-white" : ""
                }`} 
              />
            </button>
            <ul suppressHydrationWarning className={`flex flex-col gap-2.5 sm:gap-3 text-xs sm:text-sm text-neutral-400 pt-3 lg:pt-0 ${
              openSection === "support" ? "flex" : "hidden lg:flex"
            }`}>
              {supportLinks.map((link, idx) => (
                <li key={`support-link-${idx}`}>
                  <Link 
                    suppressHydrationWarning
                    href={resolveLinkHref(link.url)}
                    prefetch={false}
                    target={link.openInNewTab ? "_blank" : undefined}
                    rel={link.openInNewTab ? "noopener noreferrer" : undefined}
                    className="hover:text-white transition-colors"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Column 6: Subscribe Us / Unsubscribe */}
          <div className="flex flex-col sm:col-span-2 md:col-span-3 lg:col-span-1 pt-2 lg:pt-0">
            <h3 className="text-xs sm:text-sm font-semibold tracking-wider text-white uppercase mb-4 sm:mb-6">
              {subscribedEmail ? "UNSUBSCRIBE" : newsletterTitle}
            </h3>
            {subscribedEmail ? (
              <div className="space-y-3 w-full max-w-md">
                <p className="text-xs text-neutral-300 leading-relaxed break-all">
                  Subscribed with <span className="font-semibold text-white">{subscribedEmail}</span>
                </p>
                <button
                  type="button"
                  onClick={handleUnsubscribe}
                  disabled={isUnsubscribing}
                  className="inline-flex items-center justify-center gap-2 bg-[#4E5866] hover:bg-[#5b6676] text-white text-xs sm:text-sm font-medium px-4 py-2.5 rounded-xs transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {isUnsubscribing ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>Unsubscribing...</span>
                    </>
                  ) : (
                    <span>Unsubscribe</span>
                  )}
                </button>
              </div>
            ) : (
              <>
                {newsletterSubtitle && (
                  <p className="text-xs text-neutral-400 mb-3">
                    {newsletterSubtitle}
                  </p>
                )}
                <form noValidate onSubmit={handleSubscribe} className="relative flex items-center w-full max-w-md bg-[#4E5866] rounded-xs px-3 py-2.5 shadow-xs">
                  <Mail className="w-4 h-4 text-neutral-200 shrink-0 mr-2" />
                  <input
                    type="email"
                    aria-label="Email address for newsletter"
                    suppressHydrationWarning
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={newsletterPlaceholder || "Enter your email"}
                    className="w-full bg-transparent text-white placeholder-neutral-300 text-xs sm:text-sm outline-none pr-8 font-sans caret-white [&:-webkit-autofill]:shadow-[inset_0_0_0px_1000px_#4E5866] [&:-webkit-autofill]:[-webkit-text-fill-color:#ffffff] [&:-webkit-autofill:hover]:shadow-[inset_0_0_0px_1000px_#4E5866] [&:-webkit-autofill:focus]:shadow-[inset_0_0_0px_1000px_#4E5866]"
                    required
                  />
                  <button
                    type="submit"
                    disabled={isSubscribing}
                    suppressHydrationWarning
                    aria-label="Subscribe to newsletter"
                    className="absolute right-3 text-neutral-200 hover:text-white disabled:opacity-50 transition-colors flex items-center justify-center p-1 cursor-pointer"
                  >
                    {isSubscribing ? (
                      <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <ArrowRight className="w-4 h-4" />
                    )}
                  </button>
                </form>
              </>
            )}
          </div>
        </div>

        {/* Bottom Sub-Footer Bar */}
        <div className="mt-10 md:mt-16 pt-8 border-t border-neutral-900 flex flex-col items-center justify-center gap-6 text-xs text-neutral-400">
          {/* Official Payment Methods & GPay/PhonePe Banner: Larger, Centered & Side-by-Side */}
          <div className="flex flex-wrap items-center justify-center gap-4 sm:gap-6">
            <Link 
              href="/googlepay-phonepay"
              prefetch={false}
              className="block bg-white rounded-xs p-1.5 sm:p-2 hover:opacity-95 transition-opacity shadow-xs"
              title="Store4Riders Gpay / PhonePe"
            >
              <Image 
                src="/images/payment/QR_Code_1_.svg" 
                alt="Store4Riders Gpay/PhonePe" 
                width={400} 
                height={100} 
                className="h-14 sm:h-16 md:h-20 w-auto object-contain"
                unoptimized
                loading="lazy"
              />
            </Link>

            <div className="bg-white rounded-xs p-1.5 sm:p-2 shadow-xs">
              <Image 
                src="/images/payment/100_Secure_Payment.webp" 
                alt="100% Secure Payment - Visa, MasterCard, Bajaj Finserv, Maestro, RuPay" 
                width={400} 
                height={100} 
                className="h-14 sm:h-16 md:h-20 w-auto object-contain"
                unoptimized
                loading="lazy"
              />
            </div>
          </div>

          {bottomLinks.length > 0 && (
            <nav aria-label="Footer legal links" className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2">
              {bottomLinks.map((link, idx) => (
                <Link
                  key={`bottom-link-${idx}`}
                  suppressHydrationWarning
                  href={resolveLinkHref(link.url)}
                  prefetch={false}
                  target={link.openInNewTab ? "_blank" : undefined}
                  rel={link.openInNewTab ? "noopener noreferrer" : undefined}
                  className="text-xs text-neutral-400 hover:text-white transition-colors"
                >
                  {link.label}
                </Link>
              ))}
            </nav>
          )}

          <p className="text-center text-xs text-neutral-400" suppressHydrationWarning>{copyrightText}</p>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
