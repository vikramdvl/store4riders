import { useEffect } from "react";

/**
 * Locks document body scrolling while `locked` is true and restores
 * the previous inline overflow value when unlocked or unmounted.
 */
export function useBodyScrollLock(locked: boolean): void {
  useEffect(() => {
    if (!locked || typeof document === "undefined") return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [locked]);
}
