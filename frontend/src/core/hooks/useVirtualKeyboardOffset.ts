"use client";

import { useEffect, useState } from "react";

const MOBILE_TABLET_MAX_WIDTH = 1023;
const KEYBOARD_OPEN_THRESHOLD_PX = 100;
const NON_KEYBOARD_INPUT_TYPES = new Set([
  "checkbox",
  "radio",
  "button",
  "submit",
  "reset",
  "file",
  "hidden",
  "image",
  "range",
  "color",
]);

function isTextEntryElement(el: EventTarget | null): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") {
    const type = (el as HTMLInputElement).type?.toLowerCase() || "text";
    return !NON_KEYBOARD_INPUT_TYPES.has(type);
  }
  return el.isContentEditable;
}

/**
 * Tracks the virtual keyboard bottom offset on mobile/tablet (< 1024px) via
 * `window.visualViewport` so `fixed bottom-0` action bars stay above the
 * on-screen keyboard on iOS Safari as well as Android Chrome.
 *
 * Also ensures focused text inputs scroll cleanly into view above the
 * keyboard and bottom action bar.
 */
export function useVirtualKeyboardOffset(enabled = true): number {
  const [bottomOffset, setBottomOffset] = useState(0);

  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;

    const vv = window.visualViewport;
    let scrollTimer: ReturnType<typeof setTimeout> | null = null;
    let focusOutTimer: ReturnType<typeof setTimeout> | null = null;

    const updateOffset = () => {
      if (!vv || window.innerWidth > MOBILE_TABLET_MAX_WIDTH) {
        setBottomOffset(0);
        return;
      }

      const layoutHeight = document.documentElement.clientHeight;
      const heightDiff = layoutHeight - vv.height;

      if (heightDiff > KEYBOARD_OPEN_THRESHOLD_PX) {
        const offset = Math.max(0, Math.round(layoutHeight - (vv.height + vv.offsetTop)));
        setBottomOffset(offset);
      } else {
        setBottomOffset(0);
      }
    };

    const handleFocusIn = (e: FocusEvent) => {
      if (window.innerWidth > MOBILE_TABLET_MAX_WIDTH) return;
      if (!isTextEntryElement(e.target)) return;

      const target = e.target;
      if (scrollTimer) clearTimeout(scrollTimer);
      scrollTimer = setTimeout(() => {
        if (document.activeElement !== target) return;
        const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
        const rect = target.getBoundingClientRect();
        // Keep a 110px buffer above the bottom for the sticky Continue/Pay bar
        if (rect.bottom > viewportHeight - 110 || rect.top < 16) {
          target.scrollIntoView({ block: "center", behavior: "smooth" });
        }
      }, 220);
    };

    const handleFocusOut = () => {
      // Re-evaluate after keyboard dismissal transition
      if (focusOutTimer) clearTimeout(focusOutTimer);
      focusOutTimer = setTimeout(updateOffset, 100);
    };

    updateOffset();
    vv?.addEventListener("resize", updateOffset);
    vv?.addEventListener("scroll", updateOffset);
    window.addEventListener("resize", updateOffset);
    document.addEventListener("focusin", handleFocusIn);
    document.addEventListener("focusout", handleFocusOut);

    return () => {
      if (scrollTimer) clearTimeout(scrollTimer);
      if (focusOutTimer) clearTimeout(focusOutTimer);
      vv?.removeEventListener("resize", updateOffset);
      vv?.removeEventListener("scroll", updateOffset);
      window.removeEventListener("resize", updateOffset);
      document.removeEventListener("focusin", handleFocusIn);
      document.removeEventListener("focusout", handleFocusOut);
    };
  }, [enabled]);

  return bottomOffset;
}
