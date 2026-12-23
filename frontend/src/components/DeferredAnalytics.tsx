"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { usePublicSettings } from "@/core/hooks/usePaymentSettings";
import { generateMetaEventId, trackPageView } from "@/core/utils/analytics";

interface DeferredAnalyticsProps {
  gtmId?: string;
  gaMeasurementId?: string;
  fbPixelId?: string;
}

/**
 * Defers loading heavy third-party analytics scripts (GTM, GA4, Meta Pixel)
 * until the first user interaction or a generous idle fallback so they never
 * block FCP/LCP/TBT during initial page render, while queuing any early
 * dataLayer / fbq events from t=0.
 *
 * Also falls back to client-fetched publicSettings if SSR layout props were
 * stale/unavailable, and tracks Next.js App Router client-side navigations.
 */
export function DeferredAnalytics({
  gtmId,
  gaMeasurementId,
  fbPixelId,
}: DeferredAnalyticsProps) {
  const pathname = usePathname();
  const { data: publicSettings } = usePublicSettings({
    includePolicyPages: false,
    staleTime: 5 * 60 * 1000,
  });

  const effectiveGtmId = (gtmId || publicSettings?.gtmId || "").trim() || undefined;
  const effectiveGaId = (gaMeasurementId || publicSettings?.gaMeasurementId || "").trim() || undefined;
  const effectiveFbPixelId = (fbPixelId || publicSettings?.fbPixelId || "").trim() || undefined;

  const initializedRef = useRef({ gtm: "", ga: "", fb: "" });
  const injectedScriptsRef = useRef<Set<string>>(new Set());
  const interactedOrTimedOutRef = useRef(false);
  const lastTrackedPathRef = useRef<string | null>(null);

  useEffect(() => {
    if (!effectiveGtmId && !effectiveGaId && !effectiveFbPixelId) return;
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

    const injectScript = (src: string, id: string) => {
      if (injectedScriptsRef.current.has(id) || document.getElementById(id)) return;
      injectedScriptsRef.current.add(id);
      const s = document.createElement("script");
      s.id = id;
      s.async = true;
      s.src = src;
      document.head.appendChild(s);
    };

    const loadThirdPartyScripts = () => {
      interactedOrTimedOutRef.current = true;
      cleanup();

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
    };

    // If user already interacted or fallback timer already fired (e.g. client fallback ID arrived later), inject immediately
    if (interactedOrTimedOutRef.current) {
      loadThirdPartyScripts();
      return;
    }

    const events: Array<keyof WindowEventMap> = [
      "pointerdown",
      "keydown",
      "touchstart",
      "scroll",
    ];

    const cleanup = () => {
      events.forEach((ev) => window.removeEventListener(ev, loadThirdPartyScripts));
      clearTimeout(fallbackTimer);
    };

    events.forEach((ev) =>
      window.addEventListener(ev, loadThirdPartyScripts, { once: true, passive: true })
    );
    const fallbackTimer = setTimeout(loadThirdPartyScripts, 8500);

    return cleanup;
  }, [effectiveGtmId, effectiveGaId, effectiveFbPixelId]);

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
