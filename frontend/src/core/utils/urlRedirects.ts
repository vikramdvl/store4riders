import { permanentRedirect, redirect } from "next/navigation";
import { IUrlRedirectResolveResult } from "@store4riders/shared-types";

export function getApiBaseUrl(): string {
  const rawApiBase = (
    process.env.API_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    "http://localhost:4000/api/v1"
  ).replace(/\/+$/, "");

  if (rawApiBase.includes("/v1")) return rawApiBase;
  if (rawApiBase.endsWith("/api")) return `${rawApiBase}/v1`;
  return `${rawApiBase}/api/v1`;
}

export function normalizeUrlRedirectPath(pathname: string): string {
  const clean = (pathname || "")
    .split("?")[0]
    .split("#")[0]
    .replace(/\.html$/i, "")
    .replace(/^\/+|\/+$/g, "")
    .replace(/\/{2,}/g, "/")
    .toLowerCase();
  return clean ? `/${clean}` : "/";
}

export interface CachedRedirectRule {
  fromPath: string;
  toPath: string;
  statusCode: 301 | 302;
}

const REDIRECT_MAP_TTL_MS = 300_000;
let cachedMap: Map<string, CachedRedirectRule> | null = null;
let cachedMapExpiresAt = 0;

/**
 * Lightweight in-memory TTL cache for Edge/Middleware URL redirect lookups.
 * Keeps normal storefront page loads at 0ms overhead while syncing admin changes within 5 minutes.
 */
export async function getCachedUrlRedirectMap(): Promise<Map<string, CachedRedirectRule>> {
  const now = Date.now();
  if (cachedMap && now < cachedMapExpiresAt) {
    return cachedMap;
  }

  try {
    const res = await fetch(`${getApiBaseUrl()}/url-redirects/active-map`, {
      cache: "no-store",
      signal: AbortSignal.timeout(600),
    });
    if (res.ok) {
      const json = await res.json();
      const items: CachedRedirectRule[] = Array.isArray(json?.data) ? json.data : [];
      const nextMap = new Map<string, CachedRedirectRule>();
      for (const item of items) {
        if (item?.fromPath && item?.toPath) {
          nextMap.set(normalizeUrlRedirectPath(item.fromPath), item);
        }
      }
      cachedMap = nextMap;
      cachedMapExpiresAt = now + REDIRECT_MAP_TTL_MS;
      return nextMap;
    }
  } catch {
    // Non-blocking: return stale cache or empty map if API is unreachable
  }

  return cachedMap || new Map();
}

export async function resolveServerUrlRedirect(
  pathname: string
): Promise<IUrlRedirectResolveResult> {
  const normalized = normalizeUrlRedirectPath(pathname);
  if (!normalized || normalized === "/") {
    return { matched: false };
  }

  try {
    const res = await fetch(
      `${getApiBaseUrl()}/url-redirects/resolve?path=${encodeURIComponent(normalized)}`,
      {
        cache: "no-store",
        signal: AbortSignal.timeout(1500),
      }
    );
    if (!res.ok) return { matched: false };
    const json = await res.json();
    const data = json?.data;
    if (data?.matched && data?.toPath) {
      return {
        matched: true,
        toPath: data.toPath,
        statusCode: data.statusCode === 302 ? 302 : 301,
      };
    }
  } catch {
    // Graceful fallback when backend is unreachable
  }

  return { matched: false };
}

/**
 * Safe 301 fallback map for discontinued or skipped legacy Magento URLs referenced
 * in historical product descriptions and external links.
 * Runs ONLY after live DB lookups (product/category/policy) AND admin UrlRedirect rules miss.
 */
export const LEGACY_DISCONTINUED_SLUG_REDIRECTS: Record<string, string> = {
  "/rynox-expedition-trail-bag-v2": "/motorcycle-bags-bike-luggage/motorcycle-tail-bags",
  "/rynox-h2go-rain-jacket": "/riding-gear/monsoon-gear-for-riders",
  "/rynox-cerros-chest-protector-inserts": "/riding-gear/riding-jackets/protectors-armour",
  "/maddog-wiring-harness-pro":
    "/motorcycle-accessories-online/bike-auxiliary-lights-filters-flashers/auxiliary-light-wiring-harness-switch",
  "/smk-retro-jet-solid-matt-helmet": "/motorcycle-helmets/open-face-helmets",
  "/rynox-gloves": "/riding-gear/riding-gloves",
  "/brands/rynox-gears": "/brands/rynox-gear",
  "/brands/red-rooster-performance-exhaust": "/brands/red-rooster",
  // V3 audit: BluArmor -2 slug variants
  "/bluarmor-c10-bluetooth-communicator": "/bluarmor-c10-bluetooth-communicator-2",
  "/bluarmor-c20-bluetooth-communicator": "/bluarmor-c20-bluetooth-communicator-2",
  "/bluarmor-c40-bluetooth-communicator": "/bluarmor-c40-bluetooth-communicator-2",
  "/bluarmor-c60-bluetooth-communicator": "/bluarmor-c60-bluetooth-communicator-2",
  "/bluarmor-c60plus-bluetooth-communicator": "/bluarmor-c60plus-bluetooth-communicator-2",
  "/bluarmor-c60pro-bluetooth-communicator": "/bluarmor-c60pro-bluetooth-communicator-2",
  // V3 audit: Rynox Stacker & Raida -2 slug variants
  "/rynox-stacker-modulayer-stormproof-luggage-5l": "/rynox-stacker-modulayer-stormproof-luggage-5l-2",
  "/rynox-stacker-modulayer-stormproof-luggage-10l": "/rynox-stacker-modulayer-stormproof-luggage-10l-2",
  "/rynox-stacker-modulayer-stormproof-luggage-20l": "/rynox-stacker-modulayer-stormproof-luggage-20l-2",
  "/rynox-stacker-modulayer-stormproof-luggage-30l": "/rynox-stacker-modulayer-stormproof-luggage-30l-2",
  "/raida-crash-bar-bag-6l": "/raida-crash-bar-bag-6l-2",
  "/raida-crash-bar-bag-10l": "/raida-crash-bar-bag-10l-2",
  // V3 audit: discontinued/renamed product & guide links
  "/action-camera-accessory-chest-head-strap-mount": "/motorcycle-accessories-online",
  "/basic-accessories-kit-for-action-camera": "/motorcycle-accessories-online",
  "/helmet-chin-mount-action-camera": "/motorcycle-accessories-online",
  "/thieye-i60-action-camera": "/motorcycle-accessories-online",
  "/axor-agera-helmets": "/motorcycle-helmets/axor-agera-full-face-helmets",
  "/axor-apex-carbon-fiber-helmet-gloss": "/motorcycle-helmets/full-face-helmets/axor-apex-dual-visor-full-face-helmets",
  "/axxis-draken-s-cougar-motorcycle-helmet": "/motorcycle-helmets/full-face-helmets",
  "/bbg-motocross-gloves": "/bbg-motocross-gloves-2",
  "/dirtsack-llama-motorcycle-panniers": "/motorcycle-bags-bike-luggage/saddle-bags-bikes",
  "/invictus-detachable-saddle-bags": "/motorcycle-bags-bike-luggage/saddle-bags-bikes",
  "/rynox-advento-riding-pants": "/riding-gear/riding-pants",
  "/rynox-camera-insert-bag": "/luggage",
  "/rynox-pod-thigh-bag-5l": "/luggage",
  "/rynox-reload-hydration-bladder-2ltr": "/luggage",
  "/rynox-tornado-4-riding-jacket": "/rynox-tornado-pro-4-ce-certified-class-a-riding-jacket",
  "/sash-gears-m8-smart-riding-display": "/motorcycle-accessories-online",
  "/sash-gears-s2-smart-riding-display": "/motorcycle-accessories-online",
  "/sash-gears-s3-quick-detachable-smart-riding-display": "/motorcycle-accessories-online",
  "/sash-gears-s5-smart-riding-display": "/motorcycle-accessories-online",
  "/sash-gears-s7-quick-detachable-smart-riding-display": "/motorcycle-accessories-online",
  "/sash-gears-s8-smart-riding-display": "/motorcycle-accessories-online",
  "/sash-gears-s10-quick-detachable-smart-riding-display": "/motorcycle-accessories-online",
  "/shima-strato-riding-boots": "/riding-gear/motorcycle-riding-boots",
  "/smk-gullwing-kresto-matt-modular-helmet": "/motorcycle-helmets/modular-helmets",
  "/smk-gullwing-kresto-gloss-modular-helmet": "/motorcycle-helmets/modular-helmets",
  "/smk-stellar-helmet": "/motorcycle-helmets/full-face-helmets/buy-smk-stellar-helmets-online",
  "/smk-titan-carbon-fibre-helmets": "/motorcycle-helmets/smk-titan-helmets",
  "/smk-typhoon-helmets": "/motorcycle-helmets/smk-typhoon-full-face-touring-helmets",
  "/zeus-dark-rider-flex-biker-jeans": "/riding-gear/riding-pants",
  // V3 audit: category, nav, and sitemap redirects
  "/accessories/oils-lubricants": "/motorcycle-accessories-online",
  "/gear": "/riding-gear",
  "/helmet-cleaners": "/motorcycle-helmets/helmet-cleaners",
  "/merchandise/biker-t-shirts": "/merchandise/biker-t-shirts-motorcycle-t-shirts",
  "/motorcycle-accessories-online/bike-auxiliary-lights-india":
    "/motorcycle-accessories-online/bike-auxiliary-lights-filters-flashers",
  "/motorcycle-bags-bike-luggage/crash-guards-leg-guards-saddle-stays": "/motorcycle-accessories-online",
  "/motorcycle-helmets/full-face-helmets/axor-apex-helmets":
    "/motorcycle-helmets/full-face-helmets/axor-apex-dual-visor-full-face-helmets",
  "/motorcycle-helmets/full-face-helmets/helmets-below-rs-4000": "/motorcycle-helmets/full-face-helmets",
  "/motorcycle-helmets/full-face-helmets/premium-helmets":
    "/motorcycle-helmets/full-face-helmets/premium-full-face-helmets",
  "/motorcycle-helmets/full-face-helmets/smk-typhoon-helmets":
    "/motorcycle-helmets/smk-typhoon-full-face-touring-helmets",
  "/motorcycle-luggage": "/luggage",
  "/motorcycle-luggage/motorcycle-saddle-bags": "/motorcycle-bags-bike-luggage/saddle-bags-bikes",
  "/motorcycle-luggage/motorcycle-tank-bags": "/motorcycle-bags-bike-luggage/tank-bags-bikes",
  "/motorcycle-luggage/motorcycle-tail-bags": "/motorcycle-bags-bike-luggage/motorcycle-tail-bags",
  "/motorcycle-tyres": "/products",
  "/riding-gear/motorcycle-racing-suit": "/riding-gear",
  "/riding-gear/motorcycle-riding-boots/short-motorcycle-boots":
    "/riding-gear/motorcycle-riding-boots/short-biking-boots",
  "/riding-gear/motorcycle-riding-boots/touring-riding-boots":
    "/riding-gear/motorcycle-riding-boots/touring-boots",
};

export async function redirectIfMatchedOrNotFound(pathname: string): Promise<void> {
  const match = await resolveServerUrlRedirect(pathname);
  if (match.matched && match.toPath) {
    if (match.statusCode === 302) {
      redirect(match.toPath);
    }
    permanentRedirect(match.toPath);
  }

  const normalized = normalizeUrlRedirectPath(pathname);
  const legacyDestination = LEGACY_DISCONTINUED_SLUG_REDIRECTS[normalized];
  if (legacyDestination && legacyDestination !== normalized) {
    permanentRedirect(legacyDestination);
  }
}
