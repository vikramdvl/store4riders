/**
 * @fileoverview Shared Storefront Homepage Link Normalizer
 *
 * Canonicalizes legacy or shorthand storefront category paths stored in database
 * homepage configurations so cards and promotional banners never route to 404 URLs.
 */

const LEGACY_HOMEPAGE_CATEGORY_LINKS: Record<string, string> = {
  // Helmets
  "/helmets": "/motorcycle-helmets",
  "/motorcycle-helmet": "/motorcycle-helmets",

  // Gloves
  "/gloves": "/riding-gear/riding-gloves",
  "/riding-gloves": "/riding-gear/riding-gloves",
  "/motorcycle-riding-gloves": "/riding-gear/riding-gloves",
  "/riding-gear/motorcycle-riding-gloves": "/riding-gear/riding-gloves",

  // Jackets & Armour
  "/jackets": "/riding-gear/riding-jackets",
  "/riding-jackets": "/riding-gear/riding-jackets",
  "/riding-jacket": "/riding-gear/riding-jackets",
  "/riding-gear/riding-jacket": "/riding-gear/riding-jackets",
  "/riding-gear/motorcycle-jackets": "/riding-gear/riding-jackets",
  "/protectors-armour": "/riding-gear/riding-jackets/protectors-armour",
  "/riding-gear/protectors-armour": "/riding-gear/riding-jackets/protectors-armour",

  // Riding Boots
  "/boots": "/riding-gear/motorcycle-riding-boots",
  "/riding-boot": "/riding-gear/motorcycle-riding-boots",
  "/riding-boots": "/riding-gear/motorcycle-riding-boots",
  "/riding-gear/riding-boots": "/riding-gear/motorcycle-riding-boots",
  "/motorcycle-riding-boots": "/riding-gear/motorcycle-riding-boots",

  // Riding Pants & Jeans
  "/pants": "/riding-gear/riding-pants",
  "/riding-pant": "/riding-gear/riding-pants",
  "/riding-pants": "/riding-gear/riding-pants",
  "/biker-pants": "/riding-gear/riding-pants",
  "/motorcycle-riding-pants": "/riding-gear/riding-pants",
  "/riding-gear/riding-pant": "/riding-gear/riding-pants",
  "/riding-gear/biker-pants": "/riding-gear/riding-pants",
  "/riding-gear/motorcycle-riding-pants": "/riding-gear/riding-pants",
  "/touring-pant": "/riding-gear/riding-pants/touring-pants",
  "/touring-pants": "/riding-gear/riding-pants/touring-pants",
  "/riding-jean": "/riding-gear/riding-pants/motorcycle-riding-jeans",
  "/riding-jeans": "/riding-gear/riding-pants/motorcycle-riding-jeans",
  "/motorcycle-riding-jeans": "/riding-gear/riding-pants/motorcycle-riding-jeans",
  "/knee-guard": "/riding-gear/riding-pants/knee-guards-bikers",
  "/knee-guards": "/riding-gear/riding-pants/knee-guards-bikers",
  "/knee-guards-for-bikers": "/riding-gear/riding-pants/knee-guards-bikers",
  "/knee-guards-bikers": "/riding-gear/riding-pants/knee-guards-bikers",

  // Motorcycle Luggage
  "/luggage": "/motorcycle-bags-bike-luggage",
  "/bike-luggage": "/motorcycle-bags-bike-luggage",
  "/motorcycle-bags": "/motorcycle-bags-bike-luggage",
  "/luggage-bags": "/motorcycle-bags-bike-luggage",
  "/luggage-and-bags": "/motorcycle-bags-bike-luggage",
  "/motorcycle-bags-and-bike-luggage": "/motorcycle-bags-bike-luggage",

  // Bike Accessories & Spares
  "/accessories": "/motorcycle-accessories-online",
  "/bike-accessories": "/motorcycle-accessories-online",
  "/motorcycle-accessories": "/motorcycle-accessories-online",
  "/motorcycle-accessories-bike-accessories": "/motorcycle-accessories-online",
  "/spares": "/bike-spares",
  "/bike-spare-parts-online": "/bike-spares",
};

const STOREFRONT_INTERNAL_ORIGIN_REGEX =
  /^(?:https?:)?\/\/(?:(?!api\.|cdn\.|server\.)(?:[a-z0-9-]+\.)*store4riders\.com|(?:[a-z0-9-]+\.)*(?:sslip|nip)\.io|(?:localhost|127\.0\.0\.1))(?::\d+)?(?=\/|$|\?|#)/i;

/**
 * Normalizes a configured homepage destination link to a valid canonical storefront path.
 * Preserves external links and query/hash parameters while resolving internal/staging origins
 * and legacy category paths.
 */
export function normalizeHomepageLinkUrl(rawUrl?: string | null, fallbackUrl?: string): string {
  const trimmed = typeof rawUrl === "string" ? rawUrl.trim() : "";
  if (!trimmed || trimmed === "#") {
    return fallbackUrl || "";
  }

  // Strip own domain or staging/local origin if admin pasted an absolute Store4Riders URL
  const isInternalOrigin = STOREFRONT_INTERNAL_ORIGIN_REGEX.test(trimmed);
  let normalized = trimmed.replace(STOREFRONT_INTERNAL_ORIGIN_REGEX, "");
  if (isInternalOrigin && (!normalized || normalized.startsWith("?") || normalized.startsWith("#"))) {
    normalized = `/${normalized}`;
  }

  // Keep external URLs (Instagram, YouTube, etc.) untouched
  if (/^https?:\/\//i.test(normalized) || /^\/\/[^/]/i.test(normalized) || /^mailto:/i.test(normalized) || /^tel:/i.test(normalized)) {
    return normalized;
  }

  // Separate pathname from query/hash suffix
  const suffixStart = normalized.search(/[?#]/);
  const rawPathname = suffixStart >= 0 ? normalized.slice(0, suffixStart) : normalized;
  const suffix = suffixStart >= 0 ? normalized.slice(suffixStart) : "";

  let cleanPath = rawPathname.replace(/\/{2,}/g, "/").replace(/\/+$/, "");
  if (!cleanPath.startsWith("/")) {
    cleanPath = `/${cleanPath}`;
  }
  cleanPath = cleanPath.replace(/\.html$/i, "") || "/";

  // Strip accidental /category prefix for lookup
  const lookupPath = cleanPath
    .replace(/^\/category(?=\/)/i, "")
    .toLowerCase();

  const mapped = LEGACY_HOMEPAGE_CATEGORY_LINKS[lookupPath];
  if (mapped) {
    return `${mapped}${suffix}`;
  }

  return `${cleanPath}${suffix}`;
}

/**
 * Resolves the canonical default category URL for a Rider's Essential Gear showcase card
 * based on its id or title.
 */
export function resolveCategoryShowcaseDefaultUrl(card?: {
  id?: string | null;
  title?: string | null;
} | null): string | undefined {
  const id = (card?.id || "").toLowerCase().trim();
  const title = (card?.title || "").toLowerCase().trim();

  if (id === "boots" || title.includes("boot")) {
    return "/riding-gear/motorcycle-riding-boots";
  }
  if (id === "pants" || title.includes("pant") || title.includes("jean")) {
    return "/riding-gear/riding-pants";
  }
  if (id === "luggage" || title.includes("luggage") || title.includes("saddle") || title.includes("tank bag") || title.includes("tail bag")) {
    return "/motorcycle-bags-bike-luggage";
  }
  if (id === "accessories-spares" || title.includes("accessor")) {
    return "/motorcycle-accessories-online";
  }
  if (id === "spares" || title.includes("spare")) {
    return "/bike-spares";
  }
  if (id === "helmets" || title.includes("helmet")) {
    return "/motorcycle-helmets";
  }
  if (id === "gloves" || title.includes("glove")) {
    return "/riding-gear/riding-gloves";
  }
  if (id === "jackets" || title.includes("jacket")) {
    return "/riding-gear/riding-jackets";
  }
  if (title.includes("exhaust")) {
    return "/exhausts";
  }
  if (title.includes("gadget") || title.includes("intercom") || title.includes("communicator")) {
    return "/gadgets";
  }
  if (title.includes("women")) {
    return "/riding-gear-for-women";
  }
  if (title.includes("rain") || title.includes("monsoon")) {
    return "/riding-gear/monsoon-gear-for-riders";
  }
  if (title.includes("touring")) {
    return "/riding-gear/touring-gear";
  }
  return undefined;
}
