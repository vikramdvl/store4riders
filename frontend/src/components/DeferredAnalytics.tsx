"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { usePublicSettings } from "@/core/hooks/usePaymentSettings";
import { generateMetaEventId, trackPageView } from "@/core/utils/analytics";
import { scheduleAfterLoadAndIdle } from "@/core/utils/scheduleIdle";

interface DeferredAnalyticsProps {
  gtmId?: string;
  gaMeasurementId?: string;
  fbPixelId?: string;
  clarityId?: string;
}

const VALID_CLARITY_ID_REGEX = /^[a-z0-9]+$/i;

/**
 * Initializes and loads third-party analytics scripts (GTM, GA4, Meta Pixel)
 * asynchronously right after mount (industry-standard non-blocking `async` load)
 * so GTM Tag Assistant, GA4, and Meta Pixel always detect tags and capture
 * short visits without blocking initial SSR rendering or hydration.
 *
 * Also falls back to client-fetched publicSettings if SSR layout props were
 * stale/unavailable, and tracks Next.js App Router client-side navigations.
 */
export function DeferredAnalytics({
  gtmId,
  gaMeasurementId,
  fbPixelId,
  clarityId,
}: DeferredAnalyticsProps) {
  const pathname = usePathname();
  const isAdminRoute = Boolean(pathname?.startsWith("/admin"));
  const { data: publicSettings } = usePublicSettings({
    includePolicyPages: false,
    staleTime: 5 * 60 * 1000,
  });

  const effectiveGtmId = (gtmId || publicSettings?.gtmId || "").trim() || undefined;
  const effectiveGaId = (gaMeasurementId || publicSettings?.gaMeasurementId || "").trim() || undefined;
  const effectiveFbPixelId = (fbPixelId || publicSettings?.fbPixelId || "").trim() || undefined;
  const rawClarityId = (clarityId || "").trim();
  const effectiveClarityId =
    !isAdminRoute && rawClarityId && VALID_CLARITY_ID_REGEX.test(rawClarityId)
      ? rawClarityId
      : undefined;

  const initializedRef = useRef({ gtm: "", ga: "", fb: "", clarity: "" });
  const injectedScriptsRef = useRef<Set<string>>(new Set());
  const lastTrackedPathRef = useRef<string | null>(null);

  useEffect(() => {
    if (!effectiveGtmId && !effectiveGaId && !effectiveFbPixelId && !effectiveClarityId) return;
    const win = window as any;

    // 1. Initialize lightweight queues immediately so early events are never dropped
    if (effectiveGtmId || effectiveGaId) {
      win.dataLayer = win.dataLayer || [];
      if (effectiveGtmId && initializedRef.current.gtm !== effectiveGtmId) {
        initializedRef.current.gtm = effectiveGtmId;
        win.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
      }
      if (effectiveGaId && initializedRef.current.ga !== effectiveGaId) {
        initializedRef.current.ga = effectiveGaId;
        const gtag = function (..._args: any[]) {
          // gtag.js requires the standard Arguments object in dataLayer, not a plain Array
          // eslint-disable-next-line prefer-rest-params
          win.dataLayer.push(arguments);
        };
        win.gtag = win.gtag || gtag;
        win.gtag("js", new Date());
        win.gtag("config", effectiveGaId, {
          page_path: window.location.pathname,
        });
      }
    }

    if (effectiveFbPixelId && initializedRef.current.fb !== effectiveFbPixelId) {
      initializedRef.current.fb = effectiveFbPixelId;
      if (!win.fbq) {
        const fbqStub: any = function (...args: any[]) {
          if (fbqStub.callMethod) {
            fbqStub.callMethod.apply(fbqStub, args);
          } else {
            fbqStub.queue.push(args);
          }
        };
        fbqStub.push = fbqStub;
        fbqStub.loaded = true;
        fbqStub.version = "2.0";
        fbqStub.queue = [];
        win.fbq = fbqStub;
        if (!win._fbq) win._fbq = fbqStub;
      }
      win.fbq("init", effectiveFbPixelId);
      win.fbq("track", "PageView", undefined, { eventID: generateMetaEventId("pv") });
    }

    if (effectiveClarityId && initializedRef.current.clarity !== effectiveClarityId) {
      initializedRef.current.clarity = effectiveClarityId;
      if (typeof win.clarity !== "function") {
        const clarityStub: any = function (...args: any[]) {
          (clarityStub.q = clarityStub.q || []).push(args);
        };
        win.clarity = clarityStub;
      }
    }

    // 2. Inject GTM / GA4 / Meta Pixel / Clarity scripts automatically after window load + idle
    // (zero scroll/click gating so Tag Assistant, DebugView, and short visits always capture).
    const injectScript = (src: string, id: string) => {
      if (injectedScriptsRef.current.has(id) || document.getElementById(id)) return;
      injectedScriptsRef.current.add(id);
      const s = document.createElement("script");
      s.id = id;
      s.async = true;
      s.src = src;
      document.head.appendChild(s);
    };

    const injectAllScripts = () => {
      if (effectiveGtmId) {
        injectScript(
          `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(effectiveGtmId)}`,
          "gtm-container-script"
        );
      }
      if (effectiveGaId) {
        injectScript(
          `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(effectiveGaId)}`,
          "ga4-gtag-script"
        );
      }
      if (effectiveFbPixelId) {
        injectScript("https://connect.facebook.net/en_US/fbevents.js", "fb-pixel-script");
      }
      if (effectiveClarityId) {
        injectScript(
          `https://www.clarity.ms/tag/${encodeURIComponent(effectiveClarityId)}`,
          "ms-clarity-script"
        );
      }
    };

    return scheduleAfterLoadAndIdle(injectAllScripts, {
      loadFallbackMs: 1200,
      idleTimeoutMs: 1500,
      fallbackDelayMs: 600,
    });
  }, [effectiveGtmId, effectiveGaId, effectiveFbPixelId, effectiveClarityId]);

  // Track subsequent Next.js App Router client-side navigations without double-counting initial load
  useEffect(() => {
    if (!pathname) return;
    if (lastTrackedPathRef.current === null) {
      lastTrackedPathRef.current = pathname;
      return;
    }
    if (lastTrackedPathRef.current === pathname) return;
    lastTrackedPathRef.current = pathname;

    if (!effectiveGtmId && !effectiveGaId && !effectiveFbPixelId) return;
    trackPageView(window.location.href, document.title);
  }, [pathname, effectiveGtmId, effectiveGaId, effectiveFbPixelId]);

  return null;
}
