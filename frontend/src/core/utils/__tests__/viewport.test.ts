import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { isDesktopViewport, DESKTOP_MEDIA_QUERY } from "../viewport";

describe("isDesktopViewport", () => {
  const originalMatchMedia = window.matchMedia;
  const originalInnerWidth = window.innerWidth;
  const originalInnerHeight = window.innerHeight;

  const setViewport = (width: number, height: number) => {
    Object.defineProperty(window, "innerWidth", { writable: true, configurable: true, value: width });
    Object.defineProperty(window, "innerHeight", { writable: true, configurable: true, value: height });
  };

  beforeEach(() => {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: undefined,
    });
  });

  afterEach(() => {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: originalMatchMedia,
    });
    setViewport(originalInnerWidth, originalInnerHeight);
  });

  it("treats mobile portrait and mobile landscape as mobile", () => {
    setViewport(375, 812);
    expect(isDesktopViewport()).toBe(false);

    setViewport(844, 390);
    expect(isDesktopViewport()).toBe(false);
  });

  it("treats vertical (portrait) tablets including 1024x1366 as mobile", () => {
    setViewport(768, 1024);
    expect(isDesktopViewport()).toBe(false);

    setViewport(820, 1180);
    expect(isDesktopViewport()).toBe(false);

    setViewport(1024, 1366);
    expect(isDesktopViewport()).toBe(false);
  });

  it("treats horizontal (landscape) tablets 1024px+ and desktops 1280px+ as desktop", () => {
    setViewport(1024, 768);
    expect(isDesktopViewport()).toBe(true);

    setViewport(1180, 820);
    expect(isDesktopViewport()).toBe(true);

    setViewport(1280, 800);
    expect(isDesktopViewport()).toBe(true);

    setViewport(1440, 900);
    expect(isDesktopViewport()).toBe(true);
  });

  it("uses window.matchMedia with DESKTOP_MEDIA_QUERY when available", () => {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: (query: string) => ({
        matches: false,
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }),
    });
    setViewport(1024, 1366);
    expect(isDesktopViewport()).toBe(false);
    expect(DESKTOP_MEDIA_QUERY).toBe(
      "(min-width: 1024px) and (orientation: landscape), (min-width: 1280px)"
    );
  });
});
