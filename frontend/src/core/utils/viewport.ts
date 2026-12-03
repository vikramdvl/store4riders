/**
 * Shared viewport helper matching Tailwind's desktop/landscape-tablet breakpoints:
 * - Portrait tablets (< 1280px) & mobile viewports -> mobile mode (false)
 * - Landscape tablets (>= 1024px) & desktop (>= 1280px) -> desktop mode (true)
 */
export const DESKTOP_MEDIA_QUERY =
  "(min-width: 1024px) and (orientation: landscape), (min-width: 1280px)";

export function isDesktopViewport(): boolean {
  if (typeof window === "undefined") return false;
  if (typeof window.matchMedia === "function") {
    const mq = window.matchMedia(DESKTOP_MEDIA_QUERY);
    if (mq.matches) return true;
    if (mq.media === DESKTOP_MEDIA_QUERY) return false;
  }
  const w = window.innerWidth;
  const h = window.innerHeight || 0;
  return w >= 1280 || (w >= 1024 && (h === 0 || w > h));
}
