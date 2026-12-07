"use client";

import { useEffect, useRef } from "react";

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
 */
export function DeferredAnalytics({
  gtmId,
  gaMeasurementId,
  fbPixelId,
}: DeferredAnalyticsProps) {
  const loadedRef = useRef(false);

  useEffect(() => {
    if (!gtmId && !gaMeasurementId && !fbPixelId) return;
    const win = window as any;

    // 1. Initialize lightweight queues immediately so early events are never dropped
    if (gtmId || gaMeasurementId) {
      win.dataLayer = win.dataLayer || [];
      if (gtmId) {
        win.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
      }
      if (gaMeasurementId) {
        const gtag = function (..._args: any[]) {
          // gtag.js requires the standard Arguments object in dataLayer, not a plain Array
          // eslint-disable-next-line prefer-rest-params
          win.dataLayer.push(arguments);
        };
        win.gtag = win.gtag || gtag;
        win.gtag("js", new Date());
        win.gtag("config", gaMeasurementId, {
          page_path: window.location.pathname,
        });
      }
    }

    if (fbPixelId && !win.fbq) {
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
      win.fbq("init", fbPixelId);
      win.fbq("track", "PageView");
    }

    const injectScript = (src: string, id: string) => {
      if (document.getElementById(id)) return;
      const s = document.createElement("script");
      s.id = id;
      s.async = true;
      s.src = src;
      document.head.appendChild(s);
    };

    const loadThirdPartyScripts = () => {
      if (loadedRef.current) return;
      loadedRef.current = true;
      cleanup();

      if (gtmId) {
        injectScript(
          `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(gtmId)}`,
          "gtm-container-script"
        );
      }
      if (gaMeasurementId) {
        injectScript(
          `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(gaMeasurementId)}`,
          "ga4-gtag-script"
        );
      }
      if (fbPixelId) {
        injectScript("https://connect.facebook.net/en_US/fbevents.js", "fb-pixel-script");
      }
    };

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
  }, [gtmId, gaMeasurementId, fbPixelId]);

  return null;
}
