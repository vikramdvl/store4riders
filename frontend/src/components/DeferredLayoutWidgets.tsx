"use client";

import React, { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { useCartStore } from "@/stores/useCartStore";

const CartDrawer = dynamic(() => import("@/components/ui/CartDrawer"));
const FloatingWhatsApp = dynamic(() =>
  import("@/components/ui/FloatingWhatsApp").then((mod) => mod.FloatingWhatsApp)
);

/**
 * Defers heavy global interactive overlays (CartDrawer & FloatingWhatsApp) off the
 * initial render/hydration critical path while preserving full functionality on interaction.
 */
export function DeferredLayoutWidgets() {
  const isDrawerOpen = useCartStore((state) => state.isDrawerOpen);
  const [hasOpenedCartDrawer, setHasOpenedCartDrawer] = useState(false);
  const [showFloatingWhatsApp, setShowFloatingWhatsApp] = useState(false);

  useEffect(() => {
    if (isDrawerOpen && !hasOpenedCartDrawer) {
      setHasOpenedCartDrawer(true);
    }
  }, [isDrawerOpen, hasOpenedCartDrawer]);

  useEffect(() => {
    if (showFloatingWhatsApp) return;

    const triggerMount = () => setShowFloatingWhatsApp(true);
    const events: Array<keyof WindowEventMap> = ["pointerdown", "keydown", "touchstart", "scroll"];
    events.forEach((evt) => window.addEventListener(evt, triggerMount, { once: true, passive: true }));
    const timer = window.setTimeout(triggerMount, 4500);

    return () => {
      window.clearTimeout(timer);
      events.forEach((evt) => window.removeEventListener(evt, triggerMount));
    };
  }, [showFloatingWhatsApp]);

  return (
    <>
      {hasOpenedCartDrawer ? <CartDrawer /> : null}
      {showFloatingWhatsApp ? <FloatingWhatsApp /> : null}
    </>
  );
}
