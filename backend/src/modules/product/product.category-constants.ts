/**
 * @file product.category-constants.ts
 * @description Single source of truth for category alias mappings, domain groups,
 * and search slug resolution. Eliminates the triplicated aliasMap that was previously
 * maintained independently in product.service.ts, product.validator.ts, and category.service.ts.
 *
 * IMPORTANT: When adding new categories or aliases, update ONLY this file.
 * All three consumers import from here.
 */

import { getIstTodayUtcMidnight } from "@store4riders/shared-utils";

// ──────────────────────────────────────────────────────────────
// CATEGORY ALIAS MAP — Maps every known category slug variant
// to an array of alternative slugs that should also match.
// Used by product queries to find products regardless of which
// slug variant was stored in the DB's categorySlugs array.
// ──────────────────────────────────────────────────────────────
export const CATEGORY_ALIAS_MAP: Record<string, string[]> = {
  // ── Helmets ──
  "motorcycle-helmets": ["motorcycle-helmets", "helmets"],
  "helmets": ["motorcycle-helmets", "helmets"],
  "full-face-helmets": ["full-face-helmets", "full-face-helmet", "full-face"],
  "modular-helmets": ["modular-helmets-flip-up-helmets", "modular-flip-up", "modular-helmet"],
  "modular-helmets-flip-up-helmets": ["modular-helmets", "modular-flip-up", "modular-helmet"],
  "off-road-helmets": ["off-road-helmets-motocross-helmet", "motocross-helmet", "off-road-helmet", "motocross-helmets"],
  "off-road-helmets-motocross-helmet": ["off-road-helmets", "motocross-helmet", "off-road-helmet", "motocross-helmets"],
  "open-face-helmets": ["open-face-helmets", "half-face-helmets", "open-face", "open-face-helmet", "half-face-helmet"],
  "half-face-helmets": ["open-face-helmets", "half-face-helmets", "open-face", "open-face-helmet", "half-face-helmet"],
  "carbon-fibre-helmets": ["carbon-fibre-helmets", "carbon-fibre-helmet", "carbon-fiber-helmets", "carbon-fiber-helmet"],
  "helmet-accessories": ["helmet-accessories-helmet-visors", "helmet-visors", "helmet-accessories", "visors", "visor"],
  "helmet-visors": ["helmet-accessories-helmet-visors", "helmet-accessories", "helmet-visors", "visors", "visor"],
  "helmet-accessories-helmet-visors": ["helmet-accessories", "helmet-visors", "visors", "visor"],
  "balaclava": ["balaclava", "balaclavas", "face-mask", "head-mask", "motorcycle-balaclavas", "motorcycle-balaclava"],
  "bluetooth-intercoms": ["bluetooth-intercoms", "communicators", "communicator", "intercom", "bluetooth", "motorcycle-intercoms"],
  "communicators": ["bluetooth-intercoms", "communicators", "communicator", "intercom", "bluetooth", "motorcycle-intercoms"],
  "helmet-cleaners": ["helmet-cleaners", "helmet-cleaner", "cleaner"],

  // ── Riding Jackets & Suits ──
  "riding-jacket": ["riding-jackets-bike-jackets", "riding-jackets", "motorcycle-jackets"],
  "riding-jackets": ["riding-jackets-bike-jackets", "riding-jacket", "motorcycle-jackets"],
  "riding-jackets-bike-jackets": ["riding-jackets", "riding-jacket", "motorcycle-jackets"],
  "motorcycle-riding-jackets": ["riding-jackets", "riding-jacket", "riding-jackets-bike-jackets", "motorcycle-jackets"],
  "protectors-armour": ["protectors-armour", "armour", "armor"],
  "racing-suits": ["racing-suits", "racing-suit"],
  "women-riding-gear": ["women-riding-gear", "riding-gear-for-women"],
  "riding-gear-for-women": ["riding-gear-for-women", "women-riding-gear"],
  "off-road-motocross": ["off-road-motocross-riding-gear", "off-road-motocross"],
  "off-road-motocross-riding-gear": ["off-road-motocross", "off-road-motocross-riding-gear"],
  "touring-gear": ["touring-gear", "touring-gears", "motorcycle-touring-gear", "motorcycle-touring-gears"],
  "motorcycle-touring-gear": ["touring-gear", "touring-gears", "motorcycle-touring-gear"],
  "monsoon-gear": ["monsoon-gear-for-riders", "monsoon-gear", "monsoon-gear-for-rider", "motorcycle-rain-gear-for-bikers", "rain-gear", "rain-wear", "motorcycle-rain-wear"],
  "monsoon-gear-for-riders": ["monsoon-gear-for-riders", "monsoon-gear", "monsoon-gear-for-rider", "motorcycle-rain-gear-for-bikers", "rain-gear", "rain-wear", "motorcycle-rain-wear"],
  "motorcycle-rain-gear-for-bikers": ["monsoon-gear-for-riders", "monsoon-gear", "rain-gear", "rain-wear"],

  // ── Riding Pants ──
  "riding-pants": ["riding-pants", "riding-pant", "motorcycle-riding-pants", "biker-pants"],
  "riding-pant": ["riding-pants", "riding-pant", "motorcycle-riding-pants", "biker-pants"],
  "motorcycle-riding-pants": ["riding-pants", "riding-pant", "motorcycle-riding-pants", "biker-pants"],
  "biker-pants": ["riding-pants", "riding-pant", "motorcycle-riding-pants", "biker-pants"],
  "riding-jeans": ["riding-jeans", "motorcycle-riding-jeans", "riding-jean"],
  "motorcycle-riding-jeans": ["motorcycle-riding-jeans", "riding-jeans", "riding-jean"],
  "touring-pants": ["touring-pants", "touring-pant"],
  "knee-guards": ["knee-guards-for-bikers", "knee-guard", "knee-guards"],
  "knee-guards-for-bikers": ["knee-guards", "knee-guard"],
  "knee-guards-bikers": ["knee-guards-for-bikers", "knee-guards", "knee-guard", "knee-guards-bikers"],

  // ── Riding Gloves ──
  "riding-gloves": ["riding-gloves-biker-gloves", "motorcycle-riding-gloves", "gloves", "biker-gloves"],
  "motorcycle-riding-gloves": ["riding-gloves", "riding-gloves-biker-gloves", "gloves", "biker-gloves"],
  "riding-gloves-biker-gloves": ["riding-gloves", "motorcycle-riding-gloves", "gloves", "biker-gloves"],
  "bike-gloves": ["riding-gloves", "riding-gloves-biker-gloves", "motorcycle-riding-gloves", "gloves", "biker-gloves"],
  "biker-gloves": ["riding-gloves", "riding-gloves-biker-gloves", "motorcycle-riding-gloves", "gloves", "biker-gloves"],
  "full-gauntlet-gloves": ["full-gauntlet-gloves", "full-gauntlet-riding-gloves"],
  "full-gauntlet-riding-gloves": ["full-gauntlet-gloves", "full-gauntlet-riding-gloves"],
  "semi-gauntlet-gloves": ["semi-gauntlet-bike-riding-gloves", "semi-gauntlet"],
  "semi-gauntlet-bike-riding-gloves": ["semi-gauntlet-gloves", "semi-gauntlet"],
  "short-motorbike-gloves": ["short-cuff-biker-gloves", "short-cuff-biker-glove"],
  "short-cuff-biker-gloves": ["short-motorbike-gloves", "short-cuff-biker-glove"],
  "short-biker-gloves": ["short-motorbike-gloves", "short-cuff-biker-gloves", "short-cuff-biker-glove"],
  "short-biking-gloves": ["short-motorbike-gloves", "short-cuff-biker-gloves", "short-cuff-biker-glove"],

  // ── Riding Boots ──
  "riding-boots": ["motorcycle-riding-boots", "riding-boots"],
  "motorcycle-riding-boots": ["motorcycle-riding-boots", "riding-boots"],
  "short-biking-boots": ["short-city-riding-biking-boots", "short-biking-boots", "short-biking-boot", "short-riding-boots-city-riding-shoes"],
  "short-city-riding-biking-boots": ["short-biking-boots", "short-biking-boot", "short-riding-boots-city-riding-shoes"],
  "short-riding-boots-city-riding-shoes": ["short-biking-boots", "short-city-riding-biking-boots", "short-biking-boot"],
  "sports-riding-shoes": ["sport-riding-shoes", "sports-riding-shoes", "sport-riding-shoe", "sports-riding-shoe"],
  "sport-riding-shoes": ["sports-riding-shoes", "sport-riding-shoes", "sport-riding-shoe"],
  "off-road-boots": ["off-road-riding-boots-motocross-boots", "off-road-riding-boots", "motocross-boots", "adventure-off-road-riding-boots"],
  "off-road-riding-boots": ["off-road-boots", "off-road-riding-boots", "motocross-boots", "adventure-off-road-riding-boots"],
  "off-road-riding-boots-motocross-boots": ["off-road-boots", "off-road-riding-boots", "motocross-boots", "adventure-off-road-riding-boots"],
  "adventure-off-road-riding-boots": ["off-road-riding-boots", "off-road-boots", "off-road-riding-boots-motocross-boots", "motocross-boots"],

  // ── Luggage ──
  "motorcycle-bags-bike-luggage": ["motorcycle-bags-bike-luggage", "luggage", "bike-luggage", "motorcycle-bags", "luggage-bags"],
  "luggage": ["motorcycle-bags-bike-luggage", "luggage", "bike-luggage", "motorcycle-bags", "luggage-bags"],
  "bike-luggage": ["motorcycle-bags-bike-luggage", "luggage", "bike-luggage", "motorcycle-bags", "luggage-bags"],
  "motorcycle-bags": ["motorcycle-bags-bike-luggage", "luggage", "bike-luggage", "motorcycle-bags", "luggage-bags"],
  "luggage-bags": ["motorcycle-bags-bike-luggage", "luggage", "bike-luggage", "motorcycle-bags", "luggage-bags"],
  "tank-bags": ["tank-bags-for-bike", "tank-bags"],
  "tank-bags-bikes": ["tank-bags-for-bike", "tank-bags", "tank-bags-bikes"],
  "tank-bags-for-bike": ["tank-bags", "tank-bags-bikes"],
  "saddle-bags": ["saddle-bags-for-bikes-panniers", "saddle-bags-bikes", "saddle-bags"],
  "saddle-bags-bikes": ["saddle-bags-for-bikes-panniers", "saddle-bags", "saddle-bags-bikes"],
  "saddle-bags-for-bikes-panniers": ["saddle-bags", "saddle-bags-bikes"],
  "motorcycle-tail-bags": ["motorcycle-tail-bags", "tail-bags"],
  "tail-bags": ["motorcycle-tail-bags", "tail-bags"],
  "top-box": ["top-box", "top-case", "bike-top-box", "bike-top-boxes-aluminium-top-box", "bike-top-box-cases"],
  "bike-top-box": ["top-box", "top-boxes", "bike-top-box", "bike-top-boxes-aluminium-top-box", "bike-top-box-cases", "top-case"],
  "bike-top-boxes-aluminium-top-box": ["bike-top-box", "top-box", "top-boxes", "bike-top-box-cases"],
  "bike-top-box-cases": ["bike-top-box", "top-box", "bike-top-boxes-aluminium-top-box"],
  "hydration-bag": ["hydration-bag", "hydration-bags"],
  "hydration-bags": ["hydration-bag", "hydration-bags"],
  "crash-bar-bags": ["crash-bar-bags", "crash-bar-bag", "frame-bags", "crash-bar-bags-for-motorcycles"],
  "crash-bar-bag": ["crash-bar-bags", "crash-bar-bag", "frame-bags", "crash-bar-bags-for-motorcycles"],
  "crash-bar-bags-for-motorcycles": ["crash-bar-bags", "crash-bar-bag", "frame-bags"],
  "thigh-bags": ["thigh-bags", "thigh-bag", "thigh-pouch", "thigh-bags-for-motorcycle-riders"],
  "thigh-bag": ["thigh-bags", "thigh-bag", "thigh-pouch", "thigh-bags-for-motorcycle-riders"],
  "thigh-bags-for-motorcycle-riders": ["thigh-bags", "thigh-bag", "thigh-pouch"],
  "helmet-bags": ["helmet-bags", "helmet-bag", "helmet-bags-for-bike-riders"],
  "helmet-bag": ["helmet-bags", "helmet-bag", "helmet-bags-for-bike-riders"],
  "helmet-bags-for-bike-riders": ["helmet-bags", "helmet-bag", "helmet-bags-for-bike-riders"],
  "other-luggage": ["other-luggage"],
  "motorcycle-other-luggage": ["other-luggage", "other-luggages", "motorcycle-other-luggage"],

  // ── Sale & Merchandise ──
  "sale": ["sale"],
  "merchandise": ["merchandise"],

  // ── Accessories ──
  "motorcycle-accessories-online": ["motorcycle-accessories-bike-accessories", "motorcycle-accessories-online", "bike-accessories"],
  "motorcycle-accessories-bike-accessories": ["motorcycle-accessories-online", "motorcycle-accessories-bike-accessories", "bike-accessories"],
  "bike-accessories": ["motorcycle-accessories-bike-accessories", "motorcycle-accessories-online", "bike-accessories"],
  "bike-auxiliary-lights-filters-flashers": ["bike-auxiliary-lights-filters-flashers"],
  "auxiliary-lights": ["bike-auxiliary-lights", "bike-auxiliary-light", "auxiliary-lights"],
  "bike-auxiliary-lights": ["auxiliary-lights", "bike-auxiliary-lights", "bike-auxiliary-light"],
  "auxiliary-light-filter": ["auxiliary-light-filters", "auxiliary-light-filter"],
  "auxiliary-light-filters": ["auxiliary-light-filter", "auxiliary-light-filters"],
  "clamps-and-mounts-for-lights": ["bike-auxiliary-light-clamps-and-mounts", "bike-auxiliary-light-clamps-and-mount"],
  "bike-auxiliary-light-clamps-mounts": ["bike-auxiliary-light-clamps-and-mounts", "clamps-and-mounts-for-lights", "bike-auxiliary-light-clamps-mounts"],
  "bike-auxiliary-light-clamps-and-mounts": ["clamps-and-mounts-for-lights", "bike-auxiliary-light-clamps-and-mounts"],
  "auxiliary-light-wiring-harness-and-switch": ["auxiliary-light-wiring-harness-and-switch", "auxiliary-light-wiring-harness-and-switchs"],
  "auxiliary-light-wiring-harness-switch": ["auxiliary-light-wiring-harness-and-switch", "auxiliary-light-wiring-harness-switch"],
  "off-beat-accessories": ["off-beat-bike-accessories-online", "off-beat-bike-accessories-onlines"],
  "off-beat-motorcycle-accessories": ["off-beat-bike-accessories-online", "off-beat-accessories", "off-beat-motorcycle-accessories"],
  "off-beat-bike-accessories-online": ["off-beat-accessories", "off-beat-bike-accessories-online"],
  "performance-parts": ["performance-parts"],
  "rally-tower": ["rally-tower", "rally-tower-navigation-tower", "rally-towers-navigation-tower", "navigation-tower"],
  "rally-tower-navigation-tower": ["rally-tower", "rally-tower-navigation-tower", "rally-towers-navigation-tower"],
  "rally-towers-navigation-tower": ["rally-tower", "rally-tower-navigation-tower", "rally-towers-navigation-tower"],
  "bike-covers": ["bike-covers"],
  "chain-care": ["chain-care", "chain-cares", "motorcycle-care"],
  "motorcycle-care": ["chain-care", "motorcycle-care"],

  // ── Gadgets ──
  "gadgets": ["gadgets"],
  "bike-phone-holders": ["bike-phone-holders-mobile-holder-for-bike", "mobile-holder-for-bike", "bike-phone-holders"],
  "bike-phone-holders-mobile-holder-for-bike": ["bike-phone-holders", "mobile-holder-for-bike"],

  // ── Spares ──
  "spares": ["bike-spare-parts-online", "spares", "bike-spares"],
  "bike-spares": ["bike-spare-parts-online", "spares", "bike-spares"],
  "bike-spare-parts-online": ["spares", "bike-spare-parts-online", "bike-spares"],
  "chain-sprocket-kits": ["chain-sprocket-kits", "chain-sprocket-kit"],
  "iridium-spark-plugs": ["iridium-spark-plug", "iridium-spark-plugs"],
  "iridium-spark-plug": ["iridium-spark-plugs", "iridium-spark-plug"],
  "performance-air-filters": ["performance-air-filters-for-bikes", "performance-air-filters-for-bike", "performance-air-filter-bike"],
  "performance-air-filter-bike": ["performance-air-filters-for-bikes", "performance-air-filters", "performance-air-filter-bike", "air-filter", "air-filters"],
  "performance-air-filters-for-bikes": ["performance-air-filters", "performance-air-filters-for-bike", "performance-air-filter-bike"],
  "brake-pads": ["brake-pads", "brake-pad"],

  // ── Exhausts ──
  "bike-exhausts": ["bike-exhausts", "bike-exhaust", "exhausts", "exhaust"],
  "bike-exhaust": ["bike-exhausts", "bike-exhaust", "exhausts", "exhaust"],
  "exhausts": ["bike-exhausts", "bike-exhaust", "exhausts", "exhaust"],
  "exhaust": ["bike-exhausts", "bike-exhaust", "exhausts", "exhaust"],
  "exauts": ["exhausts", "exhaust", "bike-exhausts"],
  "exaut": ["exhausts", "exhaust", "bike-exhausts"],
};

// ──────────────────────────────────────────────────────────────
// CATEGORY DOMAIN GROUPS — Classifies category slugs into
// product type domains for cross-contamination prevention.
// A query for a HELMET category should NEVER return LUGGAGE, etc.
// ──────────────────────────────────────────────────────────────
export const CATEGORY_DOMAIN_GROUPS = {
  HELMETS: [
    "full-face-helmets", "modular-helmets", "off-road-helmets",
    "open-face-helmets", "half-face-helmets", "carbon-fibre-helmets",
  ],
  HELMET_ACCESSORIES: [
    "helmet-accessories", "helmet-visors", "helmet-accessories-helmet-visors",
    "balaclava", "bluetooth-intercoms", "communicators", "helmet-cleaners",
  ],
  LUGGAGE: [
    "tank-bags-bikes", "tank-bags", "tank-bags-for-bike",
    "saddle-bags-bikes", "saddle-bags", "saddle-bags-for-bikes-panniers",
    "motorcycle-tail-bags", "tail-bags",
    "bike-top-box", "top-box",
    "crash-bar-bags", "crash-bar-bag", "frame-bags",
    "thigh-bags", "thigh-bag", "thigh-pouch",
    "helmet-bags", "helmet-bag",
    "hydration-bag", "hydration-bags",
    "motorcycle-other-luggage", "other-luggage",
  ],
  APPAREL: [
    "riding-jackets", "riding-jacket", "riding-jackets-bike-jackets", "riding-jackets-motorcycle-jackets",
    "riding-pants", "touring-pants",
    "motorcycle-riding-jeans", "riding-jeans",
    "racing-suits",
    "protectors-armour",
  ],
  FOOTWEAR: [
    "motorcycle-riding-boots",
    "short-biking-boots", "short-city-riding-biking-boots",
    "sports-riding-shoes", "sport-riding-shoes",
    "off-road-riding-boots", "off-road-boots", "off-road-riding-boots-motocross-boots",
  ],
  GLOVES: [
    "riding-gloves", "motorcycle-riding-gloves", "riding-gloves-biker-gloves",
    "full-gauntlet-gloves", "premium-full-gauntlet-riding-gloves",
    "semi-gauntlet-gloves", "semi-gauntlet-bike-riding-gloves",
    "short-motorbike-gloves", "short-cuff-biker-gloves",
  ],
  ACCESSORIES: [
    "motorcycle-accessories-online", "motorcycle-accessories-bike-accessories", "bike-accessories",
    "bike-auxiliary-lights-filters-flashers", "bike-auxiliary-lights", "auxiliary-lights",
    "auxiliary-light-filter", "auxiliary-light-filters",
    "bike-auxiliary-light-clamps-mounts", "bike-auxiliary-light-clamps-and-mounts", "clamps-and-mounts-for-lights",
    "auxiliary-light-wiring-harness-switch", "auxiliary-light-wiring-harness-and-switch",
    "off-beat-motorcycle-accessories", "off-beat-accessories", "off-beat-bike-accessories-online",
    "performance-parts",
    "rally-tower", "rally-towers-navigation-tower",
    "bike-covers",
    "chain-care", "motorcycle-care",
    "bike-phone-holders", "bike-phone-holders-mobile-holder-for-bike",
  ],
  SPARES: [
    "spares", "bike-spares", "bike-spare-parts-online",
    "chain-sprocket-kits",
    "iridium-spark-plugs", "iridium-spark-plug",
    "performance-air-filters", "performance-air-filter-bike", "performance-air-filters-for-bikes",
    "brake-pads",
  ],
  EXHAUSTS: [
    "bike-exhausts", "bike-exhaust", "exhausts", "exhaust",
  ],
  GUARDS: [
    "knee-guards", "knee-guards-for-bikers", "knee-guards-bikers",
  ],
  DISCIPLINE: [
    "off-road-motocross", "off-road-motocross-riding-gear",
    "women-riding-gear", "riding-gear-for-women",
    "touring-gear", "monsoon-gear", "monsoon-gear-for-riders",
  ],
} as const;

/**
 * Returns the domain group name a category slug belongs to.
 * Returns null for unknown slugs.
 */
export function getCategoryDomain(slug: string): string | null {
  const normalized = slug.toLowerCase().trim();
  for (const [domain, slugs] of Object.entries(CATEGORY_DOMAIN_GROUPS)) {
    if ((slugs as readonly string[]).includes(normalized)) {
      return domain;
    }
  }
  return null;
}

/**
 * Builds the full array of search slugs for a given category slug.
 * Includes the original slug, singular/plural variants, hyphen-stripped variants,
 * and all aliases from CATEGORY_ALIAS_MAP.
 *
 * This replaces the duplicated slug-expansion logic that was previously
 * maintained independently in product.service.ts and product.validator.ts.
 */
export function buildSearchSlugs(cleanSlug: string): string[] {
  const isPlural = cleanSlug.endsWith('s');
  const singularSlug = isPlural ? cleanSlug.slice(0, -1) : cleanSlug;
  const pluralSlug = isPlural ? cleanSlug : cleanSlug + 's';

  const searchSlugs = [
    cleanSlug,
    singularSlug,
    pluralSlug,
    cleanSlug.replace(/-/g, ''),
    singularSlug.replace(/-/g, ''),
    pluralSlug.replace(/-/g, ''),
  ];

  if (CATEGORY_ALIAS_MAP[cleanSlug]) searchSlugs.push(...CATEGORY_ALIAS_MAP[cleanSlug]);
  if (CATEGORY_ALIAS_MAP[singularSlug]) searchSlugs.push(...CATEGORY_ALIAS_MAP[singularSlug]);
  if (CATEGORY_ALIAS_MAP[pluralSlug]) searchSlugs.push(...CATEGORY_ALIAS_MAP[pluralSlug]);

  // Expand parent curated groups to include all child subcategories when querying products,
  // while keeping CATEGORY_ALIAS_MAP parent-only so CategoryRepository bidirectional lookups never conflate leaf categories.
  if (
    cleanSlug === "modular-helmets" ||
    cleanSlug === "modular-helmets-flip-up-helmets" ||
    cleanSlug === "modular-flip-up" ||
    cleanSlug === "modular-helmet"
  ) {
    searchSlugs.push("smk-glide-modular-helmet");
  }

  if (
    cleanSlug === "riding-pants" ||
    cleanSlug === "riding-pant" ||
    cleanSlug === "motorcycle-riding-pants" ||
    cleanSlug === "biker-pants"
  ) {
    searchSlugs.push(
      "motorcycle-riding-jeans",
      "riding-jeans",
      "riding-jean",
      "touring-pants",
      "touring-pant",
      "premium-riding-pants",
      "sports-pants"
    );
  }

  if (
    cleanSlug === "motorcycle-bags-bike-luggage" ||
    cleanSlug === "luggage" ||
    cleanSlug === "bike-luggage" ||
    cleanSlug === "motorcycle-bags" ||
    cleanSlug === "luggage-bags"
  ) {
    searchSlugs.push(...CATEGORY_DOMAIN_GROUPS.LUGGAGE);
  }

  if (
    cleanSlug === "full-face-helmets" ||
    cleanSlug === "full-face-helmet" ||
    cleanSlug === "full-face"
  ) {
    searchSlugs.push("premium-full-face-helmets");
  }

  if (
    cleanSlug === "full-gauntlet-gloves" ||
    cleanSlug === "full-gauntlet-riding-gloves"
  ) {
    searchSlugs.push("premium-full-gauntlet-riding-gloves");
  }

  if (
    cleanSlug === "riding-jackets" ||
    cleanSlug === "riding-jacket" ||
    cleanSlug === "riding-jackets-bike-jackets" ||
    cleanSlug === "motorcycle-jackets" ||
    cleanSlug === "motorcycle-riding-jackets"
  ) {
    searchSlugs.push(
      "riding-jackets-motorcycle-jackets",
      "rynox-riding-jacket",
      "touring-jackets",
      "ls2-riding-jackets",
      "premium-mesh-riding-jackets"
    );
  }

  if (
    cleanSlug === "tank-bags" ||
    cleanSlug === "tank-bags-bikes" ||
    cleanSlug === "tank-bags-for-bike"
  ) {
    searchSlugs.push("rynox-tank-bags");
  }

  if (
    cleanSlug === "saddle-bags" ||
    cleanSlug === "saddle-bags-bikes" ||
    cleanSlug === "saddle-bags-for-bikes-panniers"
  ) {
    searchSlugs.push("rynox-saddle-bags");
  }

  if (
    cleanSlug === "motorcycle-tail-bags" ||
    cleanSlug === "tail-bags"
  ) {
    searchSlugs.push("rynox-tail-bags");
  }

  if (cleanSlug === "gadgets") {
    searchSlugs.push(
      "bike-phone-holders",
      "bike-phone-holders-mobile-holder-for-bike",
      "communicators",
      "bluetooth-intercoms"
    );
  }

  if (cleanSlug === "bike-auxiliary-lights-filters-flashers") {
    searchSlugs.push("bike-auxiliary-lights", "auxiliary-lights", "auxiliary-light");
  }

  if (
    cleanSlug === "spares" ||
    cleanSlug === "bike-spares" ||
    cleanSlug === "bike-spare-parts-online"
  ) {
    searchSlugs.push("performance-parts");
  }

  if (
    cleanSlug === "motorcycle-riding-boots" ||
    cleanSlug === "riding-boots" ||
    cleanSlug === "riding-boot"
  ) {
    searchSlugs.push(...CATEGORY_DOMAIN_GROUPS.FOOTWEAR, "premium-riding-boots", "touring-boots");
  }

  if (
    cleanSlug === "riding-gloves" ||
    cleanSlug === "riding-glove" ||
    cleanSlug === "motorcycle-riding-gloves" ||
    cleanSlug === "riding-gloves-biker-gloves" ||
    cleanSlug === "gloves" ||
    cleanSlug === "biker-gloves"
  ) {
    searchSlugs.push(
      ...CATEGORY_DOMAIN_GROUPS.GLOVES,
      "touring-gloves",
      "rynox-gloves",
      "royal-enfield-gloves",
      "premium-short-gloves"
    );
  }

  if (
    cleanSlug === "short-motorbike-gloves" ||
    cleanSlug === "short-cuff-biker-gloves"
  ) {
    searchSlugs.push("premium-short-gloves");
  }

  if (cleanSlug === "motorcycle-helmets" || cleanSlug === "helmets") {
    searchSlugs.push(...CATEGORY_DOMAIN_GROUPS.HELMETS, "premium-full-face-helmets");
  }

  if (cleanSlug === "riding-gear") {
    searchSlugs.push(
      "riding-jackets",
      "riding-jackets-bike-jackets",
      "riding-jackets-motorcycle-jackets",
      "rynox-riding-jacket",
      "touring-jackets",
      "ls2-riding-jackets",
      "premium-mesh-riding-jackets",
      "racing-suits",
      "riding-pants",
      "touring-pants",
      "premium-riding-pants",
      "sports-pants",
      "motorcycle-riding-jeans",
      "riding-jeans",
      "premium-riding-boots",
      "touring-boots",
      "premium-full-gauntlet-riding-gloves",
      "touring-gloves",
      "rynox-gloves",
      "royal-enfield-gloves",
      "premium-short-gloves",
      ...CATEGORY_DOMAIN_GROUPS.FOOTWEAR,
      ...CATEGORY_DOMAIN_GROUPS.GLOVES,
      ...CATEGORY_DOMAIN_GROUPS.DISCIPLINE
    );
  }

  // Deduplicate while preserving order
  return [...new Set(searchSlugs)];
}

/**
 * Resolves all category slugs that match a search term (e.g. 'helmet' -> all helmet slugs,
 * 'pants' -> all pants & riding jeans slugs, 'boots' -> all footwear slugs, 'luggage' -> all luggage slugs).
 */
export function resolveSearchTermCategorySlugs(term: string): string[] {
  const clean = term.toLowerCase().trim();
  const matchedSlugs: string[] = [];

  if (/^(helmet|helmets|headgear)$/i.test(clean)) {
    matchedSlugs.push("motorcycle-helmets", "helmets", ...CATEGORY_DOMAIN_GROUPS.HELMETS);
  } else if (/^(jacket|jackets|suit|suits)$/i.test(clean)) {
    matchedSlugs.push(
      "riding-jackets",
      "riding-jacket",
      "riding-jackets-motorcycle-jackets",
      "rynox-riding-jacket",
      ...(CATEGORY_ALIAS_MAP["riding-jackets"] || [])
    );
  } else if (/^(pant|pants|trouser|trousers|jeans?)$/i.test(clean)) {
    matchedSlugs.push("riding-pants", "riding-pant", "motorcycle-riding-pants", "touring-pants", "motorcycle-riding-jeans", "riding-jeans");
  } else if (/^(boot|boots|shoes?|footwear)$/i.test(clean)) {
    matchedSlugs.push(...CATEGORY_DOMAIN_GROUPS.FOOTWEAR);
  } else if (/^(glove|gloves)$/i.test(clean)) {
    matchedSlugs.push(...CATEGORY_DOMAIN_GROUPS.GLOVES);
  } else if (/^(tankbag|tankbags)$/i.test(clean)) {
    matchedSlugs.push(...buildSearchSlugs("tank-bags-bikes"));
  } else if (/^(saddlebag|saddlebags|pannier|panniers)$/i.test(clean)) {
    matchedSlugs.push(...buildSearchSlugs("saddle-bags-bikes"));
  } else if (/^(tailbag|tailbags)$/i.test(clean)) {
    matchedSlugs.push(...buildSearchSlugs("motorcycle-tail-bags"));
  } else if (/^(topbox|topcase)$/i.test(clean)) {
    matchedSlugs.push(...buildSearchSlugs("bike-top-box"));
  } else if (/^(luggage|bags?|backpacks?)$/i.test(clean)) {
    matchedSlugs.push(...CATEGORY_DOMAIN_GROUPS.LUGGAGE);
  } else if (/^(visor|visors)$/i.test(clean)) {
    matchedSlugs.push(...buildSearchSlugs("helmet-visors"));
  } else if (/^(intercoms?|bluetooth|communicators?|headsets?|earphones?)$/i.test(clean)) {
    matchedSlugs.push(...buildSearchSlugs("bluetooth-intercoms"));
  } else if (/^(balaclavas?|bandanas?)$/i.test(clean)) {
    matchedSlugs.push(...buildSearchSlugs("balaclava"));
  } else if (/^(armour|armor|protectors?)$/i.test(clean)) {
    matchedSlugs.push(...buildSearchSlugs("protectors-armour"));
  } else if (/^(kneeguards?|kneepads?)$/i.test(clean)) {
    matchedSlugs.push(...buildSearchSlugs("knee-guards-bikers"));
  } else if (/^(monsoon|rainwear|raincoat)$/i.test(clean)) {
    matchedSlugs.push(...buildSearchSlugs("monsoon-gear-for-riders"));
  } else if (/^(exhausts?|silencers?|mufflers?)$/i.test(clean)) {
    matchedSlugs.push(...CATEGORY_DOMAIN_GROUPS.EXHAUSTS);
  } else if (/^(cleaners?|lubricants?|lube)$/i.test(clean)) {
    matchedSlugs.push("helmet-cleaners", "chain-care", "motorcycle-care");
  } else if (/^(modular|flip)$/i.test(clean)) {
    matchedSlugs.push(...buildSearchSlugs("modular-helmets"));
  } else if (/^gauntlet$/i.test(clean)) {
    matchedSlugs.push(...buildSearchSlugs("full-gauntlet-gloves"), ...buildSearchSlugs("semi-gauntlet-gloves"));
  } else if (/^full$/i.test(clean)) {
    matchedSlugs.push(...buildSearchSlugs("full-face-helmets"), ...buildSearchSlugs("full-gauntlet-gloves"));
  } else if (/^face$/i.test(clean)) {
    matchedSlugs.push(...buildSearchSlugs("full-face-helmets"), ...buildSearchSlugs("open-face-helmets"));
  } else if (/^(open|half)$/i.test(clean)) {
    matchedSlugs.push(...buildSearchSlugs("open-face-helmets"));
  } else if (/^(offroad|motocross)$/i.test(clean)) {
    matchedSlugs.push(
      ...buildSearchSlugs("off-road-helmets"),
      ...buildSearchSlugs("off-road-riding-boots"),
      ...buildSearchSlugs("off-road-motocross-riding-gear")
    );
  } else if (/^touring$/i.test(clean)) {
    matchedSlugs.push(...buildSearchSlugs("touring-gear"), ...buildSearchSlugs("touring-pants"));
  } else if (CATEGORY_ALIAS_MAP[clean]) {
    matchedSlugs.push(...buildSearchSlugs(clean));
  }

  return [...new Set(matchedSlugs)];
}

// ──────────────────────────────────────────────────────────────
// NAVBAR-TO-DB SLUG MAP — Maps navbar/frontend slugs to the
// actual slug values stored in DB's categorySlugs arrays.
// Used by getCategoryRegexRule() in product.utils.ts to
// normalize incoming slugs before building regex queries.
//
// Purpose: When navbar sends "full-face-helmets" but the DB
// categorySlugs have "full-face", this map bridges them.
// ──────────────────────────────────────────────────────────────
export const NAVBAR_TO_DB_SLUG_MAP: Record<string, string> = {
  "full-face-helmets": "full-face",
  "modular-helmets": "modular-flip-up",
  "modular-helmets-flip-up-helmets": "modular-flip-up",
  "open-face-helmets": "open-face",
  "half-face-helmets": "open-face",
  "off-road-helmets": "off-road-helmets",
  "off-road-motocross": "off-road-motocross-riding-gear",
  "off-road-motocross-riding-gear": "off-road-motocross-riding-gear",
  "off-road-riding-boots": "off-road-riding-boots",
  "off-road-boots": "off-road-riding-boots",
  "riding-jacket": "riding-jackets",
  "riding-jackets": "riding-jackets",
  "protectors-armour": "protectors-armour",
  "riding-jean": "riding-jeans",
  "riding-jeans": "riding-jeans",
  "motorcycle-riding-jeans": "riding-jeans",
  "riding-pants": "riding-pants",
  "touring-pant": "touring-pants",
  "touring-pants": "touring-pants",
  "knee-guard": "knee-guards",
  "knee-guards-for-bikers": "knee-guards",
  "knee-guards-bikers": "knee-guards",
  "motorcycle-riding-gloves": "riding-gloves",
  "riding-gloves": "riding-gloves",
  "semi-gauntlet-gloves": "semi-gauntlet",
  "short-motorbike-gloves": "short-cuff-biker-gloves",
  "short-biking-boots": "short-city-riding-biking-boots",
  "sports-riding-shoes": "sport-riding-shoes",
  "tank-bags-bikes": "tank-bags",
  "saddle-bags": "saddle-bags-bikes",
  "saddle-bags-bikes": "saddle-bags-bikes",
  "motorcycle-tail-bags": "motorcycle-tail-bags",
  "tail-bags": "motorcycle-tail-bags",
  "bike-top-box": "bike-top-box",
  "crash-bar-bags": "crash-bar-bags",
  "thigh-bags": "thigh-bags",
  "helmet-bags": "helmet-bags",
  "hydration-bag": "hydration-bag",
  "motorcycle-other-luggage": "other-luggage",
  "women-riding-gear": "riding-gear-for-women",
  "riding-gear-for-women": "riding-gear-for-women",
  "touring-gear": "touring-gear",
  "monsoon-gear": "monsoon-gear-for-riders",
  "monsoon-gear-for-riders": "monsoon-gear-for-riders",
  "helmet-accessories": "helmet-accessories",
  "helmet-visors": "helmet-accessories",
  "bluetooth-intercoms": "communicators",
  "communicators": "communicators",
  "bike-phone-holders": "bike-phone-holders-mobile-holder-for-bike",
  "bike-auxiliary-light-clamps-mounts": "clamps-and-mounts-for-lights",
  "auxiliary-light-wiring-harness-switch": "auxiliary-light-wiring-harness-and-switch",
  "off-beat-motorcycle-accessories": "off-beat-accessories",
  "rally-tower": "rally-tower",
  "bike-spares": "spares",
  "iridium-spark-plugs": "iridium-spark-plug",
  "performance-air-filters": "performance-air-filters-for-bikes",
  "performance-air-filter-bike": "performance-air-filters-for-bikes",
  "brake-pads": "brake-pads",
  "bike-exhausts": "exhausts",
  "exhausts": "exhausts",
  "exauts": "exhausts",
  "exaut": "exhausts",
};

// ──────────────────────────────────────────────────────────────
// MAGENTO CSV PATH TO CANONICAL NAVBAR SLUG MAP
// Used for automatic categorization whenever a fresh CSV is imported
// or a product with magentoCategories is created/updated.
// ──────────────────────────────────────────────────────────────
export const MAGENTO_PATH_TO_NAVBAR_SLUG: Record<string, string> = {
  // Helmets
  "full face helmets": "full-face-helmets",
  "full face helmet": "full-face-helmets",
  "premium full face helmets": "full-face-helmets",
  "modular helmets": "modular-helmets",
  "modular helmet": "modular-helmets",
  "modular helmets (flip-up helmets)": "modular-helmets",
  "flip-up helmets": "modular-helmets",
  "off-road helmets": "off-road-helmets",
  "off-road helmet": "off-road-helmets",
  "off-road helmets (motocross helmet)": "off-road-helmets",
  "motocross helmet": "off-road-helmets",
  "open face helmets": "open-face-helmets",
  "open face helmet": "open-face-helmets",
  "half face helmets": "open-face-helmets",
  "half face helmet": "open-face-helmets",
  "carbon fibre helmets": "carbon-fibre-helmets",
  "carbon fibre helmet": "carbon-fibre-helmets",
  "carbon fiber helmets": "carbon-fibre-helmets",
  "carbon fiber helmet": "carbon-fibre-helmets",
  "helmet accessories": "helmet-accessories",
  "helmet accessories & helmet visors": "helmet-accessories",
  "helmet accessories &amp; helmet visors": "helmet-accessories",
  "helmet accessories/helmet visors": "helmet-accessories",
  "helmet visors": "helmet-accessories",
  "balaclava": "balaclava",
  "bluetooth intercoms": "bluetooth-intercoms",
  "communicators": "bluetooth-intercoms",
  "helmet cleaners": "helmet-cleaners",

  // Brand-specific Magento categories -> Parent Product Type
  "smk twister helmet": "full-face-helmets",
  "smk stellar helmet": "full-face-helmets",
  "smk typhoon helmet": "full-face-helmets",
  "smk glide helmet": "modular-helmets",
  "smk glide modular helmet": "modular-helmets",
  "smk titan helmet": "open-face-helmets",
  "smk hybrid evo": "off-road-helmets",
  "axor agera full face helmets": "full-face-helmets",
  "axor agera helmets": "full-face-helmets",
  "axor agera helmet": "full-face-helmets",
  "axor agera": "full-face-helmets",
  "axor apex helmet": "full-face-helmets",
  "axor apex helmets": "full-face-helmets",
  "axor brutale helmet": "full-face-helmets",
  "axor brutale helmets": "full-face-helmets",

  // Jackets
  "riding jackets": "riding-jackets",
  "riding jackets / bike jackets": "riding-jackets",
  "riding jackets | bike jackets": "riding-jackets",
  "riding jackets / motorcycle jackets": "riding-jackets",
  "bike jackets": "riding-jackets",
  "motorcycle jackets": "riding-jackets",
  "protectors / armour": "protectors-armour",
  "protectors": "protectors-armour",
  "armour": "protectors-armour",
  "armor": "protectors-armour",
  "racing suits": "racing-suits",
  "riding shirts": "riding-jackets",

  // Pants & Jeans
  "riding pants": "riding-pants",
  "riding jeans": "motorcycle-riding-jeans",
  "motorcycle riding jeans": "motorcycle-riding-jeans",
  "touring pants": "touring-pants",
  "knee guards": "knee-guards-bikers",
  "knee guards for bikers": "knee-guards-bikers",

  // Gloves
  "riding gloves": "riding-gloves",
  "motorcycle riding gloves": "riding-gloves",
  "riding gloves / biker gloves": "riding-gloves",
  "riding gloves | biker gloves": "riding-gloves",
  "biker gloves": "riding-gloves",
  "full gauntlet gloves": "full-gauntlet-gloves",
  "premium full gauntlet riding gloves": "full-gauntlet-gloves",
  "semi gauntlet gloves": "semi-gauntlet-gloves",
  "semi gauntlet bike riding gloves": "semi-gauntlet-gloves",
  "short motorbike gloves": "short-motorbike-gloves",
  "short cuff biker gloves": "short-motorbike-gloves",

  // Boots
  "motorcycle riding boots": "motorcycle-riding-boots",
  "premium riding boots": "motorcycle-riding-boots",
  "short biking boots": "short-biking-boots",
  "short city riding biking boots": "short-biking-boots",
  "sports riding shoes": "sports-riding-shoes",
  "sport riding shoes": "sports-riding-shoes",
  "off-road riding boots": "off-road-riding-boots",
  "off-road riding boots / motocross boots": "off-road-riding-boots",
  "motocross boots": "off-road-riding-boots",

  // Specialized Gear
  "women riding gear": "riding-gear-for-women",
  "riding gear for women": "riding-gear-for-women",
  "off-road motocross riding gear": "off-road-motocross-riding-gear",
  "off-road / motocross": "off-road-motocross-riding-gear",
  "touring gear": "touring-gear",
  "monsoon gear": "monsoon-gear-for-riders",
  "monsoon gear for riders": "monsoon-gear-for-riders",

  // Luggage
  "tank bags": "tank-bags-bikes",
  "tank bags for bike": "tank-bags-bikes",
  "saddle bags": "saddle-bags-bikes",
  "saddle bags for bikes": "saddle-bags-bikes",
  "saddle bags for bikes (panniers)": "saddle-bags-bikes",
  "saddle bags for bikes / panniers": "saddle-bags-bikes",
  "saddle bags (panniers)": "saddle-bags-bikes",
  "panniers": "saddle-bags-bikes",
  "motorcycle tail bags": "motorcycle-tail-bags",
  "tail bags": "motorcycle-tail-bags",
  "top box": "bike-top-box",
  "bike top box": "bike-top-box",
  "hydration bag": "hydration-bag",
  "hydration bags": "hydration-bag",
  "other luggage": "motorcycle-other-luggage",
  "motorcycle other luggage": "motorcycle-other-luggage",

  // Accessories
  "motorcycle accessories / bike accessories": "motorcycle-accessories-online",
  "motorcycle accessories | bike accessories": "motorcycle-accessories-online",
  "motorcycle accessories online": "motorcycle-accessories-online",
  "bike accessories": "motorcycle-accessories-online",
  "bike auxiliary lights / filters / flashers": "bike-auxiliary-lights-filters-flashers",
  "bike auxiliary lights / filters/ flashers": "bike-auxiliary-lights-filters-flashers",
  "bike auxiliary lights": "bike-auxiliary-lights",
  "auxiliary lights": "bike-auxiliary-lights",
  "flashers": "bike-auxiliary-lights-filters-flashers",
  "auxiliary light filter": "auxiliary-light-filters",
  "auxiliary light filters": "auxiliary-light-filters",
  "clamps and mounts for lights": "bike-auxiliary-light-clamps-mounts",
  "bike auxiliary light clamps and mounts": "bike-auxiliary-light-clamps-mounts",
  "bike auxiliary light clamps mounts": "bike-auxiliary-light-clamps-mounts",
  "auxiliary light wiring harness and switch": "auxiliary-light-wiring-harness-switch",
  "auxiliary light wiring harness switch": "auxiliary-light-wiring-harness-switch",
  "off-beat accessories": "off-beat-motorcycle-accessories",
  "off-beat bike accessories online": "off-beat-motorcycle-accessories",
  "performance parts": "performance-parts",
  "bike exhausts": "exhausts",
  "exhaust": "exhausts",
  "exhausts": "exhausts",
  "rally tower": "rally-tower",
  "rally tower / navigation tower": "rally-tower",
  "rally towers / navigation tower": "rally-tower",
  "bike covers": "bike-covers",
  "chain care": "chain-care",
  "motorcycle care": "chain-care",
  "bike phone holders": "bike-phone-holders",
  "mobile holder for bike": "bike-phone-holders",
  "gadgets": "gadgets",
  "action cameras": "action-cameras",
  "camera accessories": "camera-accessories",
  "motorcycle smart display": "motorcycle-smart-display",

  // Spares
  "spares": "spares",
  "bike spare parts online": "spares",
  "bike spares": "spares",
  "chain sprocket kits": "chain-sprocket-kits",
  "chain/sprocket kits": "chain-sprocket-kits",
  "chain / sprocket kits": "chain-sprocket-kits",
  "chain-sprocket kits": "chain-sprocket-kits",
  "iridium spark plugs": "iridium-spark-plugs",
  "iridium spark plug": "iridium-spark-plugs",
  "performance air filters": "performance-air-filters",
  "performance air filters for bikes": "performance-air-filters",
  "brake pads": "brake-pads",
  "oils & lubes": "spares",
  "oils lubes": "spares",

  // Generic parent categories & additional CSV mappings
  "sale": "sale",
  "merchandise": "merchandise",
  "off road helmets / motocross helmet": "off-road-helmets",
  "modular helmets / flip up helmets": "modular-helmets",
  "helmets": "motorcycle-helmets",
  "motorcycle helmets": "motorcycle-helmets",
  "motorcycle-helmets": "motorcycle-helmets",
  "riding gear": "riding-gear",
  "riding-gear": "riding-gear",
  "luggage": "motorcycle-bags-bike-luggage",
  "motorcycle bags": "motorcycle-bags-bike-luggage",
  "bike luggage": "motorcycle-bags-bike-luggage",
  "motorcycle bags / bike luggage": "motorcycle-bags-bike-luggage",
  "motorcycle bags bike luggage": "motorcycle-bags-bike-luggage",
  "motorcycle-bags-bike-luggage": "motorcycle-bags-bike-luggage",
  "motorcycle rain gear for bikers": "monsoon-gear-for-riders",
  "rain gear": "monsoon-gear-for-riders",
  "off-road / motocross riding gear": "off-road-motocross-riding-gear",
  "off-road-motocross": "off-road-motocross-riding-gear",
  "motorcycle touring gear": "touring-gear",
  "motorcycle balaclavas": "balaclava",
  "thigh bags for motorcycle riders": "thigh-bags",
  "thigh bags": "thigh-bags",
  "thigh pouch": "thigh-bags",
  "crash bar bags for motorcycles": "crash-bar-bags",
  "crash bar bags": "crash-bar-bags",
  "frame bags for re himalayan": "crash-bar-bags",
  "rynox saddle bags": "saddle-bags-bikes",
  "rynox tail bags": "motorcycle-tail-bags",
  "rynox tank bags": "tank-bags-bikes",
  "bike top boxes / aluminium top box": "bike-top-box",
  "bike top boxes aluminium top box": "bike-top-box",
  "bike top boxes | aluminium top box": "bike-top-box",
  "top case": "bike-top-box",
  "biker t-shirts | motorcycle t shirts": "merchandise",
  "biker t-shirts motorcycle t shirts": "merchandise",
  "biker t-shirts": "merchandise",
  "biker t shirts": "merchandise",
  "keychains for bike": "merchandise",
  "keychains": "merchandise",
  "bandana / buff / face covering": "balaclava",
  "bandana buff face covering": "balaclava",
  "motorcycle base layers": "riding-gear",
  "base layers": "riding-gear",
  "royal enfield full face helmet": "full-face-helmets",
  "royal enfield open face helmet": "open-face-helmets",
  "royal enfield flip up helmets / re modular helmet": "modular-helmets",
  "royal enfield flip up helmets re modular helmet": "modular-helmets",
  "royal enfield helmets": "motorcycle-helmets",
  "axor retro helmets": "motorcycle-helmets",
  "axor street helmets": "full-face-helmets",
  "axor rage helmets": "full-face-helmets",
  "axor stealth motorcycle helmet": "full-face-helmets",
  "smk retro helmet": "motorcycle-helmets",
  "smk hybrid evo helmet": "off-road-helmets",
  "tvs xpod helmets": "motorcycle-helmets",
  "mt stinger helmet": "full-face-helmets",
  "mt revenge 2 helmet": "full-face-helmets",
  "mt mugello helmets": "full-face-helmets",
  "mt blade 2 helmets": "full-face-helmets",
  "mt thunder 3 helmets": "full-face-helmets",
  "mt targo helmet": "full-face-helmets",
  "mt rapide helmet": "full-face-helmets",
  "mt hummer helmets": "full-face-helmets",
  "helmet bags for bike riders": "helmet-bags",
  "helmet bags": "helmet-bags",
  "biker hoodies": "merchandise",
  "royal enfield himalayan accessories": "motorcycle-accessories-online",
};

/**
 * Parent slug lookup for each leaf category
 */
export const LEAF_TO_PARENT_MAP: Record<string, string> = {
  // Helmets
  "full-face-helmets": "motorcycle-helmets",
  "modular-helmets": "motorcycle-helmets",
  "modular-helmets-flip-up-helmets": "motorcycle-helmets",
  "off-road-helmets": "motorcycle-helmets",
  "open-face-helmets": "motorcycle-helmets",
  "carbon-fibre-helmets": "motorcycle-helmets",
  "helmet-accessories": "motorcycle-helmets",
  "balaclava": "motorcycle-helmets",
  "bluetooth-intercoms": "motorcycle-helmets",
  "helmet-cleaners": "motorcycle-helmets",
  "axor-apex-dual-visor-full-face-helmets": "full-face-helmets",
  "axor-apex-helmets": "full-face-helmets",
  "axor-agera-full-face-helmets": "full-face-helmets",
  "axor-brutale-dual-spoiler-helmet": "full-face-helmets",
  "axor-street-helmets": "full-face-helmets",
  "axor-rage-helmets": "full-face-helmets",
  "axor-stealth-motorcycle-helmet": "full-face-helmets",
  "axor-retro-helmets": "motorcycle-helmets",
  "axor-open-face-helmets": "open-face-helmets",
  "axor-x-cross-off-road-motocross-helmets": "off-road-helmets",
  "smk-retro-helmet": "motorcycle-helmets",
  "smk-hybrid-evo-helmet": "off-road-helmets",
  "tvs-xpod-helmets": "motorcycle-helmets",
  "royal-enfield-helmets": "motorcycle-helmets",
  "royal-enfield-full-face-helmet": "full-face-helmets",
  "royal-enfield-drifter-helmet": "full-face-helmets",
  "royal-enfield-escapade-helmet": "full-face-helmets",
  "royal-enfield-open-face-helmet": "open-face-helmets",
  "royal-enfield-1901-mlg-helmet": "open-face-helmets",
  "royal-enfield-flip-up-helmets-re-modular-helmet": "modular-helmets",
  "buy-smk-stellar-helmets-online": "full-face-helmets",
  "smk-typhoon-full-face-touring-helmets": "full-face-helmets",
  "smk-titan-helmets": "full-face-helmets",
  "smk-nova-helmets": "full-face-helmets",
  "smk-agnar-full-face-helmet": "full-face-helmets",
  "smk-gullwing-helmets": "modular-helmets",
  "smk-allterra-helmets": "off-road-helmets",
  "smk-open-face-helmets": "open-face-helmets",
  "smk-gtj-helmets": "open-face-helmets",
  "ls2-ff320-stream-ii-daily-rider-range": "full-face-helmets",
  "ls2-ff800-storm-ii-helmets-touring-range": "full-face-helmets",
  "premium-full-face-helmets": "full-face-helmets",

  // Riding Gear
  "riding-jackets": "riding-gear",
  "riding-jackets-motorcycle-jackets": "riding-gear",
  "rynox-riding-jacket": "riding-gear",
  "touring-jackets": "riding-gear",
  "ls2-riding-jackets": "riding-gear",
  "premium-mesh-riding-jackets": "riding-gear",
  "protectors-armour": "riding-gear",
  "riding-pants": "riding-gear",
  "motorcycle-riding-jeans": "riding-gear",
  "touring-pants": "riding-gear",
  "premium-riding-pants": "riding-gear",
  "sports-pants": "riding-gear",
  "knee-guards-bikers": "riding-gear",
  "riding-gloves": "riding-gear",
  "full-gauntlet-gloves": "riding-gear",
  "premium-full-gauntlet-riding-gloves": "riding-gear",
  "semi-gauntlet-gloves": "riding-gear",
  "short-motorbike-gloves": "riding-gear",
  "premium-short-gloves": "riding-gear",
  "touring-gloves": "riding-gear",
  "rynox-gloves": "riding-gear",
  "royal-enfield-gloves": "riding-gear",
  "motorcycle-riding-boots": "riding-gear",
  "short-biking-boots": "riding-gear",
  "sports-riding-shoes": "riding-gear",
  "off-road-riding-boots": "riding-gear",
  "touring-boots": "riding-gear",
  "premium-riding-boots": "riding-gear",
  "off-road-motocross-riding-gear": "riding-gear",
  "touring-gear": "riding-gear",
  "monsoon-gear": "riding-gear",
  "monsoon-gear-for-riders": "riding-gear",

  // Luggage
  "tank-bags-bikes": "motorcycle-bags-bike-luggage",
  "rynox-tank-bags": "motorcycle-bags-bike-luggage",
  "saddle-bags-bikes": "motorcycle-bags-bike-luggage",
  "rynox-saddle-bags": "motorcycle-bags-bike-luggage",
  "motorcycle-tail-bags": "motorcycle-bags-bike-luggage",
  "rynox-tail-bags": "motorcycle-bags-bike-luggage",
  "bike-top-box": "motorcycle-bags-bike-luggage",
  "crash-bar-bags": "motorcycle-bags-bike-luggage",
  "thigh-bags": "motorcycle-bags-bike-luggage",
  "helmet-bags": "motorcycle-bags-bike-luggage",
  "hydration-bag": "motorcycle-bags-bike-luggage",
  "motorcycle-other-luggage": "motorcycle-bags-bike-luggage",

  // Accessories
  "protectors": "motorcycle-accessories-online",
  "bike-auxiliary-lights-filters-flashers": "motorcycle-accessories-online",
  "bike-auxiliary-lights": "motorcycle-accessories-online",
  "auxiliary-light-filters": "motorcycle-accessories-online",
  "bike-auxiliary-light-clamps-mounts": "motorcycle-accessories-online",
  "auxiliary-light-wiring-harness-switch": "motorcycle-accessories-online",
  "off-beat-motorcycle-accessories": "motorcycle-accessories-online",
  "performance-parts": "motorcycle-accessories-online",
  "rally-tower": "motorcycle-accessories-online",
  "bike-covers": "motorcycle-accessories-online",
  "chain-care": "motorcycle-accessories-online",
  "royal-enfield-himalayan-accessories": "motorcycle-accessories-online",
  "bike-phone-holders": "gadgets",
  "communicators": "gadgets",
  "action-cameras": "gadgets",
  "camera-accessories": "gadgets",
  "motorcycle-smart-display": "gadgets",
  "merchandise": "merchandise",
  "sale": "sale",

  // Spares
  "chain-sprocket-kits": "spares",
  "iridium-spark-plugs": "spares",
  "performance-air-filters": "spares",
  "brake-pads": "spares",
  "bike-exhausts": "exhausts",
  "exhausts": "exhausts",
  "exauts": "exhausts",
  "exaut": "exhausts",
};

/**
 * Automatically resolves and enriches product categories to match client navbar slugs.
 * Called automatically whenever a product is created, updated, or imported from CSV.
 * 
 * Guarantees:
 * 1. Output slugs strictly match canonical navbar URLs (nav.constants.ts).
 * 2. Leaves are automatically bundled with their parent category slug.
 * 3. Never produces cross-contamination (e.g. hydration backpacks in off-road-helmets).
 */
export function resolveCanonicalCategorySlugs(product: {
  name?: string;
  magentoCategories?: string;
  categorySlugs?: string[];
}): string[] {
  const resolved = new Set<string>();
  const n = (product.name || '').toLowerCase();
  const mc = (product.magentoCategories || '');

  // Flags for specific product nature
  const isHelmetAccessory =
    /\b(pinlock|pin-lock|visor\s*insert|lens\s*insert|antifog\s*insert)\b/i.test(n) ||
    /\b(pivot\s*kit|side\s*pivot|ratchet|visor\s*mechanism)\b/i.test(n) ||
    /\b(cheek\s*pad|cheek\s*padding|inner\s*liner|full\s*padding)\b/i.test(n) ||
    /\b(air\s*vent|chin\s*vent|breath\s*deflector|nose\s*deflector|chin\s*curtain|nose\s*guard)\b/i.test(n) ||
    /\b(spare\s*visor|replacement\s*visor)\b/i.test(n) ||
    /\bhelmet\s*visor\b/i.test(n) ||
    (/\bvisor\b/i.test(n) && !/\b(helmet|helmets)\b/i.test(n)) ||
    (/\bvisor\b/i.test(n) && /\b(for\s+\w+\s+helmets?|for\s+kre|for\s+sirius|for\s+titan|for\s+stellar|v12|v14|v09|v12\s*b)\b/i.test(n));

  const isCasualMerchandise =
    (/\b(t[-_\s]?shirts?|tees?|hoodies?|sweatshirts?)\b/i.test(n) ||
      /\b(biker\s*t[-_\s]?shirts?|motorcycle\s*t\s*shirts?|biker\s*hoodies?)\b/i.test(mc)) &&
    !/\b(jacket|jerseys?|motocross|off[-_\s]?road|mx|helmet|glove|boot|shoe|pant|jean|suit|armour|armor|protector|camera|mount|holder|intercom|communicator|exhaust|base\s*layer|thermal|balaclava|liner)\b/i.test(n);
  const isPhoneHolder =
    /(phone\s*holder|mobile\s*holder|mobile\s*mount|phone\s*mount|jaw-grip|claw)/i.test(n) &&
    !/(bluetooth|intercom|communicator|headset|earphone)/i.test(n) &&
    !isCasualMerchandise;
  const isCommunicator =
    (/\b(bluetooth|intercom|communicator|headset|earphone)\b/i.test(n) || /\bcommunicators?\b/i.test(mc)) &&
    !isPhoneHolder &&
    !/smart\s*bluetooth\s*helmet|smart\s*helmet/i.test(n) &&
    !isCasualMerchandise;
  const isActionCamera =
    (/\b(action\s*cams?|action\s*cameras?|bike\s*cams?|dash\s*cams?|gopro|insta360|osmo|sjcam)\b/i.test(n) ||
      /\b(action\s*cameras?|camera\s*accessories?)\b/i.test(mc)) &&
    !isPhoneHolder &&
    !isCommunicator &&
    !isCasualMerchandise;
  const isHelmetBag = /(helmet\s*bag)/i.test(n) || /helmet bags/i.test(mc);
  const isActualHelmet =
    /\b(helmet|helmets)\b/i.test(n) &&
    !isHelmetAccessory &&
    !isCommunicator &&
    !isHelmetBag &&
    !isPhoneHolder &&
    !isActionCamera &&
    !isCasualMerchandise;
  const isGoggles = /goggle/i.test(n);
  const isBalaclava = /balaclava/i.test(n);
  const isBikeGuard = /(headlight\s*protector|radiator\s*guard|engine\s*guard|crash\s*guard|heel\s*plate|handguard|bash\s*plate|sump\s*guard|brake\s*reservoir\s*guard|fork\s*guard|chain\s*guard|disc\s*guard|exhaust\s*guard|sensor\s*guard)/i.test(n);
  const isExhaust =
    (/\b(exhausts?|silencers?|mufflers?|db\s*killers?|slip[-_\s]?on)\b/i.test(n) ||
      /\bbike\s*exhausts?\b/i.test(mc)) &&
    !isBikeGuard &&
    !isCasualMerchandise &&
    !/\b(exhaust\s*(guard|slider|protector|shield|wrap|clamp|mount))\b/i.test(n);
  // Helmets must never be classified as rider armour (e.g. Axor XBHP Bionic Helmet)
  const isRiderArmour = /(chest\s*guard|chest\s*protector|back\s*protector|spine\s*protector|armour\s*insert|armor\s*insert|elbow\s*guard|bionic|protective\s*base\s*layer|hip\s*protector|shoulder\s*protector|knee\s*protector|armour\s*vest)/i.test(n) && !isBikeGuard && !/helmet/i.test(n);
  const isSocks = /socks?/i.test(n);
  const isTopBox = /(top\s*box|top\s*case)/i.test(n) || /bike top boxes/i.test(mc);
  const isSprocket = /sprocket/i.test(n) || /sprocket/i.test(mc);
  const isChainCare = /(chain\s*(lube|clean|cleaner|spray|brush|paste|wax)|(lube|clean|cleaner|spray|wax)\s*chain|bike\s*cleaner)/i.test(n);
  const isBungee = /(bungee|cargo\s*net|tie-down)/i.test(n);
  const isRallyTower = /rally\s*tower|navigation\s*tower/i.test(n);
  const isCrashBarBag = /(crash\s*bar\s*bag|frame\s*bag)/i.test(n) || /crash bar bags|frame bags/i.test(mc);
  const isThighBag = /(thigh\s*bag|thigh\s*pouch)/i.test(n) || /thigh bags/i.test(mc);

  // Helmet Subtype Flags
  const isModularHelmet = isActualHelmet && /(modular|flip\s*up)/i.test(n);
  const isOpenFaceHelmet = isActualHelmet && /(open\s*face|half\s*face|jet\b)/i.test(n);
  const isOffRoadHelmet = isActualHelmet && (/(off[-_\s]?road|motocross|dirt[-_\s]?bike|allterra|x[-_\s]?cross|dual[-_\s]?sport|moto[-_\s]?x|enduro)/i.test(n) || /off[-_\s]?road.*helmet|motocross.*helmet/i.test(mc) || (Array.isArray(product.categorySlugs) && product.categorySlugs.includes('off-road-helmets')));
  const isFullFaceHelmet = isActualHelmet && (/full\s*face/i.test(n) || (!isModularHelmet && !isOpenFaceHelmet && !isOffRoadHelmet)) && !isBalaclava && !isGoggles;

  // Luggage Subtype Flags
  const isPureTankBag = /(tank\s*bag|tankbag)/i.test(n) && !/(tail\s*bag|hybrid)/i.test(n);
  const isPureTailBag = /(tail\s*bag|tailbag)/i.test(n) && !/(tank\s*bag|hybrid)/i.test(n);
  const isPureSaddleBag = /(saddle\s*bag|saddlebag|panniers?)/i.test(n) && !/(tail\s*bag|tank\s*bag)/i.test(n);
  const isHydration = /hydration/i.test(n);
  const isLuggageItem = isPureTankBag || isPureTailBag || isPureSaddleBag || isTopBox || isCrashBarBag || isThighBag || isHelmetBag || isHydration || isBungee || /(luggage|backpack|duffle|waist\s*pack|dry\s*bag)/i.test(n);

  const matchSegment = (seg: string): string | null => {
    if (!seg) return null;
    const clean = seg.toLowerCase().trim().replace(/\s+/g, ' ');
    const slug = clean.replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
    const spacedFromHyphen = clean.replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
    return MAGENTO_PATH_TO_NAVBAR_SLUG[clean] ||
      MAGENTO_PATH_TO_NAVBAR_SLUG[slug] ||
      MAGENTO_PATH_TO_NAVBAR_SLUG[spacedFromHyphen] ||
      (NAVBAR_TO_DB_SLUG_MAP[clean] ? clean : null) ||
      (NAVBAR_TO_DB_SLUG_MAP[slug] ? slug : null);
  };

  const processCategoryPath = (rawPath: string) => {
    if (!rawPath) return;
    const protectedPath = rawPath.replace(/\\+\//g, '##ESCAPED_SLASH##');
    const segments = protectedPath
      .split('/')
      .map(s => s.replace(/##ESCAPED_SLASH##/g, ' / ').replace(/\s+/g, ' ').trim())
      .filter(Boolean);

    const isPathBikeAccessories = segments.some(s => /motorcycle accessories|bike accessories/i.test(s));

    for (let i = segments.length - 1; i >= 0; i--) {
      const seg = segments[i].toLowerCase();
      if (/^(root|default category)/i.test(seg)) continue;

      // Handle Protectors ambiguity: bike protector vs rider protector
      if (seg === 'protectors') {
        if (isPathBikeAccessories || isBikeGuard) {
          resolved.add('motorcycle-accessories-online');
          break;
        } else if (isRiderArmour) {
          resolved.add('protectors-armour');
          resolved.add('riding-gear');
          break;
        }
      }

      // Handle Gadgets: route based on validated product type and skip casual merchandise
      if (seg === 'gadgets') {
        if (isCasualMerchandise) {
          break;
        }
        resolved.add('gadgets');
        if (isCommunicator) {
          resolved.add('communicators');
          resolved.add('bluetooth-intercoms');
          resolved.delete('motorcycle-helmets');
        } else if (isPhoneHolder) {
          resolved.add('bike-phone-holders');
          resolved.add('motorcycle-accessories-online');
        } else if (isActionCamera) {
          resolved.add('action-cameras');
        }
        break;
      }

      // Handle Top Box segment
      if (seg.includes('top box') || seg.includes('top case') || seg.includes('top boxes')) {
        resolved.add('bike-top-box');
        resolved.add('motorcycle-bags-bike-luggage');
        break;
      }

      // Handle Sprocket segment
      if (seg.includes('sprocket')) {
        resolved.add('chain-sprocket-kits');
        resolved.add('spares');
        break;
      }

      const mapped = matchSegment(seg);
      if (mapped) {
        if ((isHelmetAccessory || isGoggles) && (mapped === 'full-face-helmets' || mapped === 'modular-helmets' || mapped === 'off-road-helmets' || mapped === 'open-face-helmets')) {
          resolved.add('helmet-accessories');
          resolved.add('motorcycle-helmets');
          break;
        }

        if (isSocks && (mapped === 'motorcycle-riding-boots' || mapped === 'short-biking-boots' || mapped === 'sports-riding-shoes' || mapped === 'off-road-riding-boots')) {
          resolved.add('monsoon-gear-for-riders');
          resolved.add('riding-gear');
          break;
        }

        if (isBikeGuard && (mapped === 'protectors-armour' || mapped === 'riding-gear')) {
          resolved.add('motorcycle-accessories-online');
          break;
        }

        // Do not add generic "saddle-bags-bikes" from "rynox saddle bags" if product is a tail bag or tank bag
        if (mapped === 'saddle-bags-bikes' && (isPureTankBag || isPureTailBag)) {
          break;
        }

        resolved.add(mapped);
        const parent = LEAF_TO_PARENT_MAP[mapped];
        if (parent) resolved.add(parent);
        break;
      }
    }
  };

  // 1. From raw magentoCategories CSV column
  if (product.magentoCategories && typeof product.magentoCategories === 'string') {
    const paths = product.magentoCategories.split(',').map(p => p.trim()).filter(Boolean);
    for (const catPath of paths) {
      processCategoryPath(catPath);
    }
  }

  // 2. Explicit safeguards based on validated product nature
  if (isHelmetAccessory) {
    resolved.add('helmet-accessories');
    resolved.delete('motorcycle-helmets');
    resolved.delete('full-face-helmets');
    resolved.delete('modular-helmets');
    resolved.delete('off-road-helmets');
    resolved.delete('open-face-helmets');
    resolved.delete('riding-gear');
    resolved.delete('touring-gear');
    resolved.delete('off-road-motocross-riding-gear');
    resolved.delete('off-road-motocross');
  }

  if (isActualHelmet) {
    resolved.add('motorcycle-helmets');
    resolved.delete('helmet-accessories');
    resolved.delete('riding-gear');
    resolved.delete('touring-gear');
    resolved.delete('off-road-motocross-riding-gear');
    resolved.delete('off-road-motocross');
  }

  if (isGoggles) {
    resolved.add('helmet-accessories');
    resolved.add('motorcycle-helmets');
    resolved.add('off-road-motocross-riding-gear');
    resolved.add('riding-gear');
    resolved.delete('off-road-helmets');
    resolved.delete('full-face-helmets');
  }

  if (isBalaclava) {
    resolved.add('balaclava');
    resolved.add('motorcycle-helmets');
  }

  if (isCommunicator) {
    resolved.add('communicators');
    resolved.add('bluetooth-intercoms');
    resolved.add('gadgets');
    resolved.delete('motorcycle-helmets');
    resolved.delete('full-face-helmets');
    resolved.delete('modular-helmets');
    resolved.delete('open-face-helmets');
    resolved.delete('off-road-helmets');
    resolved.delete('bike-phone-holders');
    resolved.delete('bike-phone-holders-mobile-holder-for-bike');
    resolved.delete('mobile-holder-for-bike');
    resolved.delete('action-cameras');
    resolved.delete('camera-accessories');
    resolved.delete('riding-gear');
    resolved.delete('touring-gear');
    resolved.delete('off-road-motocross-riding-gear');
    resolved.delete('off-road-motocross');
    resolved.delete('motorcycle-accessories-online');
    resolved.delete('motorcycle-accessories-bike-accessories');
    resolved.delete('bike-accessories');
    resolved.delete('spares');
    resolved.delete('bike-spare-parts-online');
    resolved.delete('performance-parts');
  }

  if (isPhoneHolder) {
    resolved.add('bike-phone-holders');
    resolved.add('gadgets');
    resolved.add('motorcycle-accessories-online');
    resolved.delete('communicators');
    resolved.delete('bluetooth-intercoms');
    resolved.delete('action-cameras');
    resolved.delete('camera-accessories');
    resolved.delete('riding-gear');
    resolved.delete('touring-gear');
    resolved.delete('off-road-motocross-riding-gear');
    resolved.delete('off-road-motocross');
  }

  if (isActionCamera) {
    resolved.add('gadgets');
    if (!resolved.has('camera-accessories')) {
      resolved.add('action-cameras');
    }
    resolved.delete('bike-phone-holders');
    resolved.delete('bike-phone-holders-mobile-holder-for-bike');
    resolved.delete('mobile-holder-for-bike');
    resolved.delete('communicators');
    resolved.delete('bluetooth-intercoms');
    resolved.delete('motorcycle-helmets');
    resolved.delete('full-face-helmets');
    resolved.delete('modular-helmets');
    resolved.delete('open-face-helmets');
    resolved.delete('off-road-helmets');
    resolved.delete('touring-gear');
    resolved.delete('riding-gear');
  }

  if (isExhaust) {
    resolved.add('exhausts');
    resolved.delete('performance-parts');
    resolved.delete('spares');
    resolved.delete('bike-spares');
    resolved.delete('bike-spare-parts-online');
    resolved.delete('motorcycle-accessories-online');
  }

  if (isCasualMerchandise) {
    resolved.add('merchandise');
    resolved.delete('gadgets');
    resolved.delete('action-cameras');
    resolved.delete('camera-accessories');
    resolved.delete('bike-phone-holders');
    resolved.delete('bike-phone-holders-mobile-holder-for-bike');
    resolved.delete('mobile-holder-for-bike');
    resolved.delete('communicators');
    resolved.delete('bluetooth-intercoms');
    resolved.delete('motorcycle-accessories-online');
    resolved.delete('performance-parts');
    resolved.delete('exhausts');
    resolved.delete('spares');
    resolved.delete('bike-spares');
    resolved.delete('bike-spare-parts-online');
    resolved.delete('riding-gear');
    resolved.delete('touring-gear');
    resolved.delete('motorcycle-helmets');
  }

  if (isTopBox) {
    resolved.add('bike-top-box');
    resolved.add('motorcycle-bags-bike-luggage');
    resolved.delete('motorcycle-tail-bags');
    resolved.delete('saddle-bags-bikes');
    resolved.delete('tank-bags-bikes');
  }

  if (isSprocket) {
    resolved.add('chain-sprocket-kits');
    resolved.add('spares');
  }

  if (isBikeGuard) {
    resolved.add('motorcycle-accessories-online');
    resolved.delete('protectors-armour');
    resolved.delete('riding-gear');
    resolved.delete('touring-gear');
    resolved.delete('off-road-motocross-riding-gear');
    resolved.delete('off-road-motocross');
  }

  if (isRiderArmour) {
    resolved.add('protectors-armour');
    resolved.add('riding-gear');
    resolved.delete('motorcycle-accessories-online');
    if (!/\bjackets?\b/i.test(n)) resolved.delete('riding-jackets');
    if (!/\bsuits?\b/i.test(n)) resolved.delete('racing-suits');
  }

  if (isSocks) {
    resolved.add('monsoon-gear-for-riders');
    resolved.add('riding-gear');
    resolved.delete('motorcycle-riding-boots');
    resolved.delete('short-biking-boots');
    resolved.delete('sports-riding-shoes');
    resolved.delete('off-road-riding-boots');
  }

  if (isBungee) {
    resolved.delete('chain-care');
    resolved.add('motorcycle-other-luggage');
    resolved.add('motorcycle-bags-bike-luggage');
    resolved.delete('riding-gear');
    resolved.delete('touring-gear');
    resolved.delete('off-road-motocross-riding-gear');
    resolved.delete('off-road-motocross');
  }

  if (isChainCare) {
    resolved.add('chain-care');
    resolved.add('motorcycle-accessories-online');
    resolved.delete('riding-gear');
    resolved.delete('touring-gear');
    resolved.delete('off-road-motocross-riding-gear');
    resolved.delete('off-road-motocross');
    resolved.delete('spares');
  }

  if (isRallyTower) {
    resolved.add('rally-tower');
    resolved.add('motorcycle-accessories-online');
    resolved.delete('riding-gear');
    resolved.delete('touring-gear');
    resolved.delete('off-road-motocross-riding-gear');
    resolved.delete('off-road-motocross');
  }

  if (isCrashBarBag) {
    resolved.add('crash-bar-bags');
    resolved.add('motorcycle-bags-bike-luggage');
    resolved.delete('motorcycle-other-luggage');
  }

  if (isThighBag) {
    resolved.add('thigh-bags');
    resolved.add('motorcycle-bags-bike-luggage');
    resolved.delete('motorcycle-other-luggage');
    resolved.delete('merchandise');
    resolved.delete('saddle-bags-bikes');
  }

  if (isHelmetBag) {
    resolved.add('helmet-bags');
    resolved.add('motorcycle-bags-bike-luggage');
    resolved.delete('motorcycle-other-luggage');
    resolved.delete('motorcycle-helmets');
    resolved.delete('full-face-helmets');
    resolved.delete('modular-helmets');
    resolved.delete('open-face-helmets');
    resolved.delete('off-road-helmets');
    resolved.delete('riding-gear');
    resolved.delete('touring-gear');
    resolved.delete('off-road-motocross-riding-gear');
    resolved.delete('off-road-motocross');
  }

  // 3. Strict Helmet Subtype Resolution
  if (isModularHelmet) {
    resolved.add('modular-helmets');
    resolved.add('motorcycle-helmets');
    resolved.delete('full-face-helmets');
    resolved.delete('open-face-helmets');
    resolved.delete('off-road-helmets');
    resolved.delete('riding-gear');
    resolved.delete('touring-gear');
    resolved.delete('off-road-motocross-riding-gear');
    resolved.delete('off-road-motocross');
  } else if (isOpenFaceHelmet) {
    resolved.add('open-face-helmets');
    resolved.add('motorcycle-helmets');
    resolved.delete('full-face-helmets');
    resolved.delete('modular-helmets');
    resolved.delete('off-road-helmets');
    resolved.delete('riding-gear');
    resolved.delete('touring-gear');
    resolved.delete('off-road-motocross-riding-gear');
    resolved.delete('off-road-motocross');
  } else if (isOffRoadHelmet) {
    resolved.add('off-road-helmets');
    resolved.add('motorcycle-helmets');
    resolved.delete('full-face-helmets');
    resolved.delete('modular-helmets');
    resolved.delete('open-face-helmets');
    resolved.delete('riding-gear');
    resolved.delete('touring-gear');
    resolved.delete('off-road-motocross-riding-gear');
    resolved.delete('off-road-motocross');
  } else if (isFullFaceHelmet) {
    resolved.add('full-face-helmets');
    resolved.add('motorcycle-helmets');
    resolved.delete('modular-helmets');
    resolved.delete('open-face-helmets');
    resolved.delete('off-road-helmets');
    resolved.delete('riding-gear');
    resolved.delete('touring-gear');
    resolved.delete('off-road-motocross-riding-gear');
    resolved.delete('off-road-motocross');
  }

  // 4. Strict Luggage Subtype Resolution
  if (isPureTankBag) {
    resolved.add('tank-bags-bikes');
    resolved.add('motorcycle-bags-bike-luggage');
    resolved.delete('saddle-bags-bikes');
    resolved.delete('motorcycle-tail-bags');
  }
  if (isPureTailBag) {
    resolved.add('motorcycle-tail-bags');
    resolved.add('motorcycle-bags-bike-luggage');
    resolved.delete('saddle-bags-bikes');
    resolved.delete('tank-bags-bikes');
  }
  if (isPureSaddleBag) {
    resolved.add('saddle-bags-bikes');
    resolved.add('motorcycle-bags-bike-luggage');
    resolved.delete('tank-bags-bikes');
    resolved.delete('motorcycle-tail-bags');
  }

  if (isHydration) {
    resolved.add('hydration-bag');
    resolved.add('motorcycle-bags-bike-luggage');
    resolved.delete('riding-gear');
    resolved.delete('touring-gear');
    resolved.delete('off-road-motocross-riding-gear');
    resolved.delete('off-road-motocross');
    resolved.delete('saddle-bags-bikes');
    resolved.delete('motorcycle-tail-bags');
    resolved.delete('tank-bags-bikes');
  }

  // Stacker / Modulayer / Dry bags / Duffles are universal/tail bag, never saddle bag
  if (/\b(stacker|modulayer|dry\s*bag|duffle|duffel)\b/i.test(n) && !/\bsaddle\b/i.test(n)) {
    resolved.delete('saddle-bags-bikes');
  }

  // Armour Inserts (Chest/Back/Shoulder/Elbow/Hip inserts and standalone elbow/knee protector inserts) vs Jackets/Pants
  const isNotGarment = !/\b(jacket|jacket-pair|pant|pants|jean|jeans|cargo|trouser|trousers|suit)\b/i.test(n);
  const isArmourInsert =
    (/\b(back\s*protector|chest\s*protector|armour\s*insert|armor\s*insert|armour\s*pair|shoulder\s*armour|elbow\s*armour|hip\s*armour|hip\s*protector)\b/i.test(n) &&
      !/\b(jacket|jacket-pair)\b/i.test(n)) ||
    (isNotGarment && /\b(?:elbow\s*\/\s*)?knee\s*protector\b|\belbow\s*protector\b/i.test(n));
  if (isArmourInsert) {
    resolved.delete('riding-jackets');
    resolved.delete('riding-jackets-bike-jackets');
    resolved.delete('riding-pants');
    resolved.delete('touring-pants');
    resolved.add('protectors-armour');
    resolved.add('riding-gear');
  }

  // Knee Guards vs Riding Pants
  const isKneeGuard =
    /\b(knee\s*guard|shin\s*guard|bionic\s*action\s*knee)\b/i.test(n) ||
    (isNotGarment && /\bknee\s*pads?\b|\bkneepads?\b/i.test(n));
  if (isKneeGuard) {
    resolved.delete('riding-pants');
    resolved.delete('motorcycle-riding-jeans');
    resolved.delete('touring-pants');
    resolved.add('knee-guards-bikers');
    resolved.add('riding-gear');
  }

  // Riding Pants / Jeans vs Knee Guards
  const isRidingPant = /\b(riding\s*pants?|touring\s*pants?|riding\s*jeans?|motorcycle\s*jeans?)\b/i.test(n) && !isKneeGuard && !isArmourInsert;
  if (isRidingPant) {
    resolved.delete('knee-guards-bikers');
  }

  // 5. Luggage items must NEVER be in Riding Gear
  if (isLuggageItem) {
    resolved.delete('riding-gear');
    resolved.delete('touring-gear');
    resolved.delete('off-road-motocross-riding-gear');
    resolved.delete('off-road-motocross');
    resolved.delete('riding-jackets');
    resolved.delete('riding-jackets-bike-jackets');
    resolved.delete('riding-gloves');
    resolved.delete('riding-gloves-biker-gloves');
    resolved.delete('motorcycle-riding-boots');
    resolved.delete('riding-pants');
    resolved.delete('protectors-armour');
  }

  // 6. Jackets / Vests must NEVER be in Luggage
  if (/(vest|jacket)/i.test(n) && !/(bag|backpack)/i.test(n)) {
    resolved.delete('motorcycle-bags-bike-luggage');
    resolved.delete('motorcycle-other-luggage');
  }

  // 7. Helmets must NEVER be in Riding Gear
  if (/helmet/i.test(n) && !isHelmetAccessory && !isBalaclava) {
    resolved.delete('riding-gear');
    resolved.delete('touring-gear');
    resolved.delete('off-road-motocross-riding-gear');
    resolved.delete('off-road-motocross');
  }

  // 8. Bandanas / Buffs / Face coverings must NEVER be in Riding Gear
  if (/\b(bandana|buff|face\s*covering)\b/i.test(n)) {
    resolved.delete('riding-gear');
    resolved.delete('touring-gear');
    resolved.delete('off-road-motocross-riding-gear');
    resolved.delete('off-road-motocross');
  }

  // Boot sub-classification for products with motorcycle-riding-boots
  if (resolved.has('motorcycle-riding-boots')) {
    if (n.includes('short') || n.includes('sneaker') || n.includes('urban') || n.includes('city') || n.includes('ankle')) {
      resolved.add('short-biking-boots');
    }
    if (n.includes('off-road') || n.includes('off road') || n.includes('motocross') || n.includes('mx') || n.includes('enduro') || n.includes('terrain') || n.includes('adventure')) {
      resolved.add('off-road-riding-boots');
    }
    if (n.includes('sport') || n.includes('racing') || n.includes('track') || n.includes('gp') || n.includes('speed')) {
      resolved.add('sports-riding-shoes');
    }
  }

  // Name-based category resolution fallback if no category matched
  if (resolved.size === 0) {
    if (isCasualMerchandise) {
      resolved.add('merchandise');
    } else if (isExhaust) {
      resolved.add('exhausts');
    } else if (isActionCamera) {
      resolved.add('action-cameras');
      resolved.add('gadgets');
    } else if (n.includes('glove')) {
      resolved.add('riding-gloves');
      resolved.add('riding-gear');
    } else if (n.includes('boot') || n.includes('shoe')) {
      resolved.add('motorcycle-riding-boots');
      resolved.add('riding-gear');
    } else if (n.includes('pant') || n.includes('jean')) {
      resolved.add('riding-pants');
      resolved.add('riding-gear');
    } else if (n.includes('jacket') || n.includes('suit')) {
      resolved.add('riding-jackets');
      resolved.add('riding-gear');
    } else if (n.includes('helmet')) {
      resolved.add('motorcycle-helmets');
      resolved.add('full-face-helmets');
    } else if (n.includes('shad') || n.includes('bag') || n.includes('pannier') || n.includes('luggage')) {
      resolved.add('motorcycle-bags-bike-luggage');
    } else if (n.includes('mount') || n.includes('kit') || n.includes('guard')) {
      resolved.add('motorcycle-accessories-online');
    }
  }

  return [...resolved];
}

const NON_RIDING_GEAR_BASE_SLUGS: string[] = Array.from(
  new Set([
    "modular-helmets-flip-up-helmets",
    "off-road-helmets-motocross-helmet",
    "full-face-helmet",
    ...CATEGORY_DOMAIN_GROUPS.HELMETS,
    "balaclava",
    "bluetooth-intercoms",
    "communicators",
    "helmet-cleaners",
    "motorcycle-bags-bike-luggage",
    "luggage",
    "bike-luggage",
    "motorcycle-bags",
    "luggage-bags",
    ...CATEGORY_DOMAIN_GROUPS.LUGGAGE.filter(
      (s) => s !== "motorcycle-other-luggage" && s !== "other-luggage"
    ),
    "gadgets",
    "bike-phone-holders-mobile-holder-for-bike",
    "mobile-holder-for-bike",
    "action-cameras",
    "camera-accessories",
    "motorcycle-smart-display",
    ...CATEGORY_DOMAIN_GROUPS.ACCESSORIES.filter(
      (s) =>
        s !== "motorcycle-accessories-online" &&
        s !== "motorcycle-accessories-bike-accessories" &&
        s !== "bike-accessories" &&
        s !== "off-beat-motorcycle-accessories" &&
        s !== "off-beat-accessories" &&
        s !== "off-beat-bike-accessories-online"
    ),
    ...CATEGORY_DOMAIN_GROUPS.SPARES,
    ...CATEGORY_DOMAIN_GROUPS.EXHAUSTS,
  ])
);

const NON_RIDING_GEAR_WITH_HELMET_ACC_SLUGS: string[] = Array.from(
  new Set([
    ...NON_RIDING_GEAR_BASE_SLUGS,
    "motorcycle-helmets",
    "helmets",
    ...CATEGORY_DOMAIN_GROUPS.HELMET_ACCESSORIES,
  ])
);

const HIDDEN_CATEGORY_CROSS_EXCLUSIONS: Record<string, Set<string>> = {
  gadgets: new Set([
    "bike-phone-holders",
    "bike-phone-holders-mobile-holder-for-bike",
    "mobile-holder-for-bike",
    "communicators",
    "bluetooth-intercoms",
  ]),
  "riding-boots": new Set(["short-biking-boots", "sports-riding-shoes"]),
  "riding-pants": new Set(["touring-pants", "touring-pant"]),
  "riding-pant": new Set(["touring-pants", "touring-pant"]),
  "motorcycle-riding-pants": new Set(["touring-pants", "touring-pant"]),
  "biker-pants": new Set(["touring-pants", "touring-pant"]),
  "touring-pants": new Set(["riding-pants", "riding-pant"]),
  "bike-auxiliary-lights": new Set(["bike-auxiliary-lights-filters-flashers"]),
  "auxiliary-lights": new Set(["bike-auxiliary-lights-filters-flashers"]),
  "helmet-cleaners": new Set(["motorcycle-care", "cleaner"]),
  spares: new Set(["performance-parts"]),
  "bike-spares": new Set(["performance-parts"]),
  "bike-spare-parts-online": new Set(["performance-parts"]),
};

/**
 * Resolves exact category + synonym slug variants for per-category visibility hiding
 * without bleeding between parent categories and child categories.
 */
export function buildHiddenCategoryCheckSlugs(cleanSlug: string): string[] {
  const normalized = cleanSlug.replace(/\.html$/i, "").toLowerCase().trim();
  if (!normalized) return [];

  const isPlural = normalized.endsWith("s");
  const singularSlug = isPlural ? normalized.slice(0, -1) : normalized;
  const pluralSlug = isPlural ? normalized : `${normalized}s`;
  const blockedCross = HIDDEN_CATEGORY_CROSS_EXCLUSIONS[normalized];

  const candidates = new Set<string>([
    normalized,
    singularSlug,
    pluralSlug,
    normalized.replace(/-/g, ""),
    singularSlug.replace(/-/g, ""),
    pluralSlug.replace(/-/g, ""),
  ]);

  for (const key of [normalized, singularSlug, pluralSlug]) {
    const aliases = CATEGORY_ALIAS_MAP[key];
    if (!aliases) continue;
    for (const alias of aliases) {
      const cleanAlias = alias.toLowerCase().trim();
      if (!cleanAlias || blockedCross?.has(cleanAlias)) continue;
      candidates.add(cleanAlias);
    }
  }

  return Array.from(candidates).filter(Boolean);
}

/**
 * Builds the MongoDB query condition to honor per-product admin category hide overrides
 * (`hiddenCategorySlugs`) on storefront category pages and facet aggregations.
 */
export function buildHiddenCategoryCondition(cleanSlug: string): Record<string, unknown> | null {
  const checkSlugs = buildHiddenCategoryCheckSlugs(cleanSlug);
  if (checkSlugs.length === 0) return null;
  return { hiddenCategorySlugs: { $nin: checkSlugs } };
}

/**
 * Builds shared defensive MongoDB query exclusion conditions for a category slug
 * so listing queries and filter aggregations never leak cross-category items.
 */
export function buildCategoryExclusionConditions(cleanSlug: string): Record<string, unknown>[] {
  const excludeConditions: Record<string, unknown>[] = [];
  const exhaustNamePattern = /\b(exhausts?|silencers?|mufflers?|db\s*killers?|slip[-_\s]?on)\b(?!\s*(?:guard|protector|slider|shield|heat\s*shield))/i;
  const casualApparelPattern = /\b(t[-_\s]?shirts?|tees?|hoodies?|sweatshirts?)\b/i;

  if (cleanSlug === "riding-gear" || cleanSlug.includes("off-road-motocross") || cleanSlug.includes("monsoon-gear")) {
    const isOffRoadMotocross = cleanSlug.includes("off-road-motocross");
    const excludedCategorySlugs = isOffRoadMotocross
      ? NON_RIDING_GEAR_BASE_SLUGS
      : NON_RIDING_GEAR_WITH_HELMET_ACC_SLUGS;

    excludeConditions.push({
      name: {
        $not: /\b(helmets?|tail\s*bags?|tank\s*bags?|saddle\s*bags?|thigh\s*bags?|crash\s*bar\s*bags?|frame\s*bags?|helmet\s*bags?|duff(?:le|el)\s*bags?|dry\s*bags?|waterproof\s*pouch(?:es)?|backpacks?|hydration|bladders?|bungees?|cargo\s*nets?|panniers?|side\s*cases?|top\s*box(?:es)?|top\s*cases?|chain\s*(?:lubes?|cleans?|cleaners?|pastes?|wax(?:es)?)|bike\s*cleaners?|mobile\s*(?:holders?|mounts?)|phone\s*(?:mounts?|holders?)|smartphone\s*(?:holders?|mounts?)|handlebar\s*mounts?|bike\s*mounts?|bluetooth|intercoms?|communicators?|smartxonnect|bike\s*cams?|action\s*cams?(?:eras?)?|gopro|insta360|auxiliary\s*lights?|fog\s*lights?|flashers?|bandanas?|buffs?|face\s*coverings?|balaclavas?|towers?|stands?|paddocks?|tyre\s*repairs?|exhausts?|bike\s*(?:rain\s*)?covers?|visor\s*inserts?|pinlocks?|2\s*in\s*1\s*seats?|gel\s*seats?|air\s*seats?|heel\s*plates?|handguards?|key\s*tags?|keychains?|t[-_\s]?shirts?|tees?|hoodies?|sweatshirts?)\b/i,
      },
    });
    if (!isOffRoadMotocross) {
      excludeConditions.push({ name: { $not: /\bgoggles?\b/i } });
    }
    excludeConditions.push({ categorySlugs: { $nin: excludedCategorySlugs } });
    excludeConditions.push({ categoryId: { $nin: excludedCategorySlugs } });
  } else if (cleanSlug === "motorcycle-bags-bike-luggage") {
    excludeConditions.push({ name: { $not: /\b(helmets?|jackets?|boots?|shoes?|gloves?|pants?|jeans?|trousers?|chain\s*(lube|clean|cleaner)|t[-_\s]?shirts?|hoodies?)\b/i } });
  } else if (cleanSlug === "performance-parts" || cleanSlug === "spares" || cleanSlug === "bike-spares" || cleanSlug === "bike-spare-parts-online") {
    excludeConditions.push({ name: { $not: exhaustNamePattern } });
    excludeConditions.push({ name: { $not: casualApparelPattern } });
    excludeConditions.push({ magentoCategories: { $not: /bike\s*exhausts/i } });
  } else if (cleanSlug.includes("bike-phone-holders") || cleanSlug.includes("mobile-holder-for-bike")) {
    excludeConditions.push({
      name: {
        $not: /\b(communicators?|intercoms?|bluetooth|headsets?|earphones?|action\s*cams?|action\s*cameras?|cameras?|gopro|insta360|osmo|sjcam|t[-_\s]?shirts?|tees?|hoodies?|sweatshirts?)\b/i,
      },
    });
    excludeConditions.push({ magentoCategories: { $not: /\b(communicators?|bluetooth\s*intercoms?|biker\s*t[-_\s]?shirts?)\b/i } });
  } else if (cleanSlug.includes("action-camera") || cleanSlug.includes("camera-accessor")) {
    excludeConditions.push({
      name: {
        $not: /\b(t[-_\s]?shirts?|tees?|hoodies?|sweatshirts?|jackets?|pants?|jeans?|gloves?|boots?|shoes?|communicators?|intercoms?)\b/i,
      },
    });
    excludeConditions.push({ magentoCategories: { $not: /\bbiker\s*t[-_\s]?shirts?\b/i } });
  } else if (cleanSlug === "gadgets") {
    excludeConditions.push({ name: { $not: casualApparelPattern } });
  } else if (cleanSlug === "motorcycle-accessories-online" || cleanSlug === "motorcycle-accessories-bike-accessories" || cleanSlug === "bike-accessories") {
    excludeConditions.push({ name: { $not: casualApparelPattern } });
    excludeConditions.push({ name: { $not: exhaustNamePattern } });
    excludeConditions.push({
      name: {
        $not: /\b(communicators?|communication\s*systems?|intercoms?|headsets?|earphones?|bluetooth)\b/i,
      },
    });
    excludeConditions.push({ magentoCategories: { $not: /\b(bike\s*exhausts|communicators?|bluetooth\s*intercoms?)\b/i } });
  } else if (cleanSlug.includes("full-face")) {
    excludeConditions.push({ name: { $not: /\b(modular|flip\s*up|open\s*face|half\s*face|jet\b|off\s*road|motocross|dirt\s*bike|bluetooth(?!\s*(?:smart\s*)?helmets?)|intercom|headset|earphone|communicator|cleaner|spray|wash|backpack|bag)\b/i } });
  } else if (cleanSlug.includes("modular")) {
    excludeConditions.push({ name: { $not: /\b(open\s*face|half\s*face|jet\b|bluetooth(?!\s*(?:smart\s*)?helmets?)|intercom|headset|earphone|communicator|cleaner|spray|wash|backpack|bag)\b/i } });
  } else if (cleanSlug.includes("open-face")) {
    excludeConditions.push({ name: { $not: /\b(modular|flip\s*up|full\s*face|bluetooth(?!\s*(?:smart\s*)?helmets?)|intercom|headset|earphone|communicator|cleaner|spray|wash|backpack|bag)\b/i } });
  } else if (cleanSlug.includes("saddle-bag")) {
    excludeConditions.push({ name: { $not: /\b(tank\s*bag|tankbag|tail\s*bag|tailbag|top\s*case|top\s*box|hydration|bladder)\b/i } });
  } else if (cleanSlug.includes("tank-bag")) {
    excludeConditions.push({ name: { $not: /\b(saddle\s*bag|saddlebag|panniers?|tail\s*bag|tailbag|top\s*case|top\s*box|hydration|bladder)\b/i } });
  } else if (cleanSlug.includes("tail-bag")) {
    excludeConditions.push({ name: { $not: /\b(tank\s*bag|tankbag|saddle\s*bag|saddlebag|panniers?|top\s*case|top\s*box|hydration|bladder)\b/i } });
  } else if (cleanSlug.includes("top-box") || cleanSlug.includes("top-case")) {
    excludeConditions.push({ name: { $not: /\b(tank\s*bag|tankbag|saddle\s*bag|saddlebag|tail\s*bag|tailbag)\b/i } });
  } else if (cleanSlug.includes("hydration")) {
    excludeConditions.push({ name: { $not: /\b(saddle\s*bag|saddlebag|tank\s*bag|tankbag|tail\s*bag|tailbag|top\s*case|top\s*box)\b/i } });
  } else if (cleanSlug === "helmet-accessories" || cleanSlug.includes("helmet-accessories")) {
    excludeConditions.push({ name: { $not: /\b(dual\s*visor\s*helmet|dual\s*spoiler\s*helmet|open\s*face\s*helmet|full\s*face\s*helmet|modular\s*helmet|double\s*visor\s*helmet)\b/i } });
  } else if ((cleanSlug.includes("boot") || cleanSlug.includes("shoe")) && !cleanSlug.includes("sock") && !cleanSlug.includes("lace") && !cleanSlug.includes("insole") && !cleanSlug.includes("cover") && !cleanSlug.includes("slider")) {
    excludeConditions.push({ name: { $not: /\b(socks?|laces?|insole|covers?|toe\s*slider)\b/i } });
  } else if (cleanSlug.includes("helmet") && !cleanSlug.includes("bag") && !cleanSlug.includes("visor") && !cleanSlug.includes("cleaner") && !cleanSlug.includes("balaclava") && !cleanSlug.includes("intercom") && !cleanSlug.includes("communicator") && !cleanSlug.includes("spoiler") && !cleanSlug.includes("pinlock") && !cleanSlug.includes("lens") && !cleanSlug.includes("shield") && !cleanSlug.includes("accessories")) {
    excludeConditions.push({ name: { $not: /\b(communicator|communicators|intercom|intercoms|bluetooth(?!\s*(?:smart\s*)?helmets?)|headset|camera|action\s*cam|pinlock|spoiler|deflector|pad|pads|screw|lock|chin\s*curtain|ratchet|pivot|vent|vents|replacement|cleaner|spray|masks?|balaclavas?|neck\s*gaiters?|gaiters?|bandanas?|buffs?|face\s*coverings?|face\s*tubes?|neck\s*tubes?|neck\s*warmers?|headwraps?|lens|shield|glove|gloves|jacket|jackets|boots?|shoes?|pants?|backpacks?|bags?|luggage|hydration|tail\s*bag|tank\s*bag|saddle\s*bag|panniers?|goggle|goggles)\b/i } });
    excludeConditions.push({ magentoCategories: { $not: /\b(balaclavas?|neck\s*gaiters?|face\s*masks?|helmet\s*cleaners?|helmet\s*bags?)\b/i } });
    // Strictly exclude standalone replacement visors, but preserve genuine Dual Visor / Double Visor helmets
    excludeConditions.push({
      $or: [
        { name: /\b(dual|double)\s+visor/i },
        { name: { $not: /\bvisors?\b/i } },
      ],
    });
  } else if ((cleanSlug.includes("jacket") || cleanSlug.includes("suit")) && !cleanSlug.includes("armor") && !cleanSlug.includes("armour") && !cleanSlug.includes("protector") && !cleanSlug.includes("guard") && !cleanSlug.includes("pad") && !cleanSlug.includes("insert") && !cleanSlug.includes("layer") && !cleanSlug.includes("liner")) {
    excludeConditions.push({ name: { $not: /\b((hip|knee|elbow|back|shoulder|chest)\s*(protector|armor|armour|insert|pad|pads)|armour\s*insert|armor\s*insert|knee\s*guard|base\s*layer|liner)\b/i } });
  } else if ((cleanSlug.includes("pant") || cleanSlug.includes("jeans")) && !cleanSlug.includes("armor") && !cleanSlug.includes("armour") && !cleanSlug.includes("protector") && !cleanSlug.includes("guard") && !cleanSlug.includes("pad") && !cleanSlug.includes("insert")) {
    excludeConditions.push({ name: { $not: /\b(knee\s*guards?|shin\s*guards?|knee\s*pads?|kneepads?|(hip|knee)\s*(protector|armor|armour|insert|pad|pads)|armour\s*insert|armor\s*insert)\b/i } });
  } else if ((cleanSlug.includes("communicator") || cleanSlug.includes("intercom")) && !cleanSlug.includes("mount") && !cleanSlug.includes("cable") && !cleanSlug.includes("wire") && !cleanSlug.includes("battery") && !cleanSlug.includes("clamp") && !cleanSlug.includes("pad")) {
    excludeConditions.push({ name: { $not: /\b(cable|wire|battery|clamp|mount|pad|t[-_\s]?shirts?|hoodies?)\b/i } });
  } else if (cleanSlug.includes("knee-guard") || cleanSlug.includes("knee-guards")) {
    excludeConditions.push({ name: { $not: /\b(hip|elbow|shoulder|back|chest|tailbone|riding\s*pants?|touring\s*pants?|riding\s*jeans?)\b/i } });
  }

  return excludeConditions;
}

export interface ParsedPriceSeoCategory {
  parentSlug: string;
  minPrice?: number;
  maxPrice?: number;
}

/**
 * Parses price-based SEO category slugs such as:
 * - riding-boots-below-rs-8000 -> { parentSlug: "riding-boots", maxPrice: 8000 }
 * - best-helmets-under-rs-5000 -> { parentSlug: "helmets", maxPrice: 5000 }
 * - helmets-between-rs-5000-6000 -> { parentSlug: "helmets", minPrice: 5000, maxPrice: 6000 }
 * - bike-riding-jackets-below-6000 -> { parentSlug: "riding-jackets", maxPrice: 6000 }
 */
export function parsePriceSeoCategory(slug?: string): ParsedPriceSeoCategory | null {
  if (!slug) return null;
  const clean = slug.toLowerCase().trim();
  if (!clean) return null;

  let rawParent = "";
  let minPrice: number | undefined;
  let maxPrice: number | undefined;

  const betweenMatch = clean.match(/^(.+?)-between-(?:rs-?)?(\d+)-(\d+)$/);
  if (betweenMatch) {
    rawParent = betweenMatch[1];
    minPrice = Number(betweenMatch[2]);
    maxPrice = Number(betweenMatch[3]);
  } else {
    const belowMatch = clean.match(/^(.+?)-(?:below|under)-(?:rs-?)?(\d+)$/);
    if (belowMatch) {
      rawParent = belowMatch[1];
      maxPrice = Number(belowMatch[2]);
    } else {
      const aboveMatch = clean.match(/^(.+?)-above-(?:rs-?)?(\d+)$/);
      if (aboveMatch) {
        rawParent = aboveMatch[1];
        minPrice = Number(aboveMatch[2]);
      }
    }
  }

  if (!rawParent) return null;

  let parentSlug = rawParent
    .replace(/^(?:best|budget|mid-range|top|cheap|affordable|premium)-/, "")
    .trim();
  if (parentSlug === "bike-riding-jackets" || parentSlug === "bike-jackets") {
    parentSlug = "riding-jackets";
  }

  if (!parentSlug) return null;
  return {
    parentSlug,
    ...(minPrice !== undefined && Number.isFinite(minPrice) ? { minPrice } : {}),
    ...(maxPrice !== undefined && Number.isFinite(maxPrice) ? { maxPrice } : {}),
  };
}

/**
 * Extracts unique price-SEO leaf category slugs from a raw (possibly comma-separated
 * or slash-delimited) `category` query parameter.
 */
export function extractPriceSeoCategorySlugs(categoryParam?: string): string[] {
  if (!categoryParam || typeof categoryParam !== "string") return [];
  const slugs = new Set<string>();
  for (const raw of categoryParam.split(",")) {
    let clean = raw.replace(/\.html$/i, "").toLowerCase().trim();
    if (!clean) continue;
    if (clean.includes("/")) {
      clean = clean.split("/").filter(Boolean).pop() || clean;
    }
    if (parsePriceSeoCategory(clean)) {
      slugs.add(clean);
    }
  }
  return Array.from(slugs);
}

/**
 * Resolves a category's actual direct parent slug from the live category tree
 * so price-SEO L2 categories (e.g. `best-helmets-under-rs-5000` under `full-face-helmets`)
 * auto-filter strictly within their real direct parent instead of guessing from the slug string.
 * Returns null if the tree is empty, the category is soft-deleted, top-level, or not found.
 */
export function resolveDirectParentSlugInTree(tree: any[], targetSlug?: string): string | null {
  if (!Array.isArray(tree) || tree.length === 0 || !targetSlug) return null;
  const cleanTarget = targetSlug.replace(/\.html$/i, "").toLowerCase().trim();
  if (!cleanTarget) return null;

  let explicitlySoftDeleted = false;
  let exactParentSlug: string | null = null;
  let exactFallbackParentIdSlug: string | null = null;
  let singularPluralParentSlug: string | null = null;
  const targetSingular = cleanTarget.replace(/s$/, "");
  const isObjectId = (val: string) => /^[0-9a-fA-F]{24}$/.test(val);

  const walk = (nodes: any[], parentSlug: string | null) => {
    for (const node of nodes) {
      if (!node || typeof node !== "object") continue;
      const nSlug = String(node.slug || "").replace(/\.html$/i, "").toLowerCase().trim();
      if (node.isDeleted) {
        if (nSlug === cleanTarget) {
          explicitlySoftDeleted = true;
        }
        continue;
      }
      if (nSlug) {
        const rawPid =
          typeof node.parentId === "string"
            ? node.parentId.replace(/\.html$/i, "").toLowerCase().trim()
            : "";
        if (nSlug === cleanTarget) {
          if (exactParentSlug === null && parentSlug) {
            exactParentSlug = parentSlug;
          } else if (
            exactFallbackParentIdSlug === null &&
            rawPid &&
            rawPid !== "null" &&
            !isObjectId(rawPid)
          ) {
            exactFallbackParentIdSlug = rawPid;
          }
        } else if (
          nSlug.replace(/s$/, "") === targetSingular &&
          singularPluralParentSlug === null &&
          parentSlug
        ) {
          singularPluralParentSlug = parentSlug;
        }
      }
      if (Array.isArray(node.children) && node.children.length > 0) {
        walk(node.children, nSlug || parentSlug);
      }
    }
  };

  walk(tree, null);

  if (explicitlySoftDeleted) return null;
  return exactParentSlug || exactFallbackParentIdSlug || singularPluralParentSlug || null;
}

const L0_ROOT_CATEGORY_SLUGS = new Set([
  "motorcycle-helmets",
  "helmets",
  "riding-gear",
  "motorcycle-bags-bike-luggage",
  "luggage",
  "bike-luggage",
  "motorcycle-bags",
  "motorcycle-accessories-online",
  "motorcycle-accessories-bike-accessories",
  "bike-accessories",
  "accessories",
  "spares",
  "bike-spares",
  "bike-spare-parts-online",
  "exhausts",
  "bike-exhausts",
  "gadgets",
]);

/**
 * Returns true if the given slug is a top-level L0 department root.
 */
export function isL0RootCategorySlug(slug?: string): boolean {
  if (!slug) return false;
  return L0_ROOT_CATEGORY_SLUGS.has(slug.replace(/\.html$/i, "").toLowerCase().trim());
}

/**
 * Extracts unique non-ObjectId leaf category slugs from a raw (possibly
 * comma-separated or slash-delimited) `category` query parameter.
 */
export function extractCategoryLeafSlugs(categoryParam?: string): string[] {
  if (!categoryParam || typeof categoryParam !== "string") return [];
  const slugs = new Set<string>();
  for (const raw of categoryParam.split(",")) {
    let clean = raw.replace(/\.html$/i, "").toLowerCase().trim();
    if (!clean || /^[0-9a-fA-F]{24}$/.test(clean)) continue;
    if (clean.includes("/")) {
      clean = clean.split("/").filter(Boolean).pop() || clean;
    }
    if (clean && !L0_ROOT_CATEGORY_SLUGS.has(clean)) {
      slugs.add(clean);
    }
  }
  return Array.from(slugs);
}

/**
 * Resolves the direct non-root parent (L1 or deeper) slug for any L2+ category
 * in the live category tree — covering BOTH price-SEO L2s (e.g.
 * `best-helmets-under-rs-5000` -> `full-face-helmets`) AND model/custom L2s
 * (e.g. `buy-smk-stellar-helmets-online` -> `full-face-helmets`,
 * `smk-allterra-helmets` -> `off-road-helmets`, `smk-gullwing-helmets` -> `modular-helmets`).
 *
 * Returns null for L0 roots, L1 categories directly under an L0 root, soft-deleted
 * categories, or when the tree is empty.
 */
export function resolveDirectL1ParentSlugInTree(tree: any[], targetSlug?: string): string | null {
  if (!Array.isArray(tree) || tree.length === 0 || !targetSlug) return null;
  const cleanTarget = targetSlug.replace(/\.html$/i, "").toLowerCase().trim();
  if (!cleanTarget || L0_ROOT_CATEGORY_SLUGS.has(cleanTarget)) return null;

  let explicitlySoftDeleted = false;
  let exactParentSlug: string | null = null;
  let exactFallbackParentIdSlug: string | null = null;
  let singularPluralParentSlug: string | null = null;
  const targetSingular = cleanTarget.replace(/s$/, "");
  const isObjectId = (val: string) => /^[0-9a-fA-F]{24}$/.test(val);

  const walk = (nodes: any[], ancestorSlugs: string[]) => {
    for (const node of nodes) {
      if (!node || typeof node !== "object") continue;
      const nSlug = String(node.slug || "").replace(/\.html$/i, "").toLowerCase().trim();
      if (node.isDeleted) {
        if (nSlug === cleanTarget) {
          explicitlySoftDeleted = true;
        }
        continue;
      }

      const directParent = ancestorSlugs.length > 0 ? ancestorSlugs[ancestorSlugs.length - 1] : null;
      const isNonRootParent =
        Boolean(directParent) &&
        ancestorSlugs.length >= 2 &&
        !L0_ROOT_CATEGORY_SLUGS.has(directParent!);

      if (nSlug) {
        const rawPid =
          typeof node.parentId === "string"
            ? node.parentId.replace(/\.html$/i, "").toLowerCase().trim()
            : "";
        if (nSlug === cleanTarget) {
          if (exactParentSlug === null && isNonRootParent && directParent) {
            exactParentSlug = directParent;
          } else if (
            exactFallbackParentIdSlug === null &&
            ancestorSlugs.length === 0 &&
            rawPid &&
            rawPid !== "null" &&
            !isObjectId(rawPid) &&
            !L0_ROOT_CATEGORY_SLUGS.has(rawPid)
          ) {
            exactFallbackParentIdSlug = rawPid;
          }
        } else if (
          nSlug.replace(/s$/, "") === targetSingular &&
          singularPluralParentSlug === null &&
          isNonRootParent &&
          directParent
        ) {
          singularPluralParentSlug = directParent;
        }
      }

      if (Array.isArray(node.children) && node.children.length > 0) {
        walk(node.children, nSlug ? [...ancestorSlugs, nSlug] : ancestorSlugs);
      }
    }
  };

  walk(tree, []);

  if (explicitlySoftDeleted) return null;
  return exactParentSlug || exactFallbackParentIdSlug || singularPluralParentSlug || null;
}

function buildRootSpecialPriceDateAnd(todayUtcMidnight: Date): Record<string, unknown>[] {
  return [
    {
      $or: [
        { specialPriceFromDate: null },
        { specialPriceFromDate: { $exists: false } },
        { specialPriceFromDate: { $lte: todayUtcMidnight } },
      ],
    },
    {
      $or: [
        { specialPriceToDate: null },
        { specialPriceToDate: { $exists: false } },
        { specialPriceToDate: { $gte: todayUtcMidnight } },
      ],
    },
    {
      $or: [
        { specialPriceFromDate: null },
        { specialPriceFromDate: { $exists: false } },
        { specialPriceToDate: null },
        { specialPriceToDate: { $exists: false } },
        { $expr: { $lte: ["$specialPriceFromDate", "$specialPriceToDate"] } },
      ],
    },
  ];
}

function buildVariantActiveDatesExpr(todayUtcMidnight: Date): Record<string, unknown> {
  const effFrom = {
    $ifNull: ["$$v.specialPriceFromDate", { $ifNull: ["$specialPriceFromDate", null] }],
  };
  const effTo = {
    $ifNull: ["$$v.specialPriceToDate", { $ifNull: ["$specialPriceToDate", null] }],
  };

  return {
    $and: [
      { $or: [{ $eq: [effFrom, null] }, { $lte: [effFrom, todayUtcMidnight] }] },
      { $or: [{ $eq: [effTo, null] }, { $gte: [effTo, todayUtcMidnight] }] },
      {
        $or: [
          { $eq: [effFrom, null] },
          { $eq: [effTo, null] },
          { $lte: [effFrom, effTo] },
        ],
      },
    ],
  };
}

/**
 * Builds the MongoDB effective-price range filter shared by query price params and SEO price categories.
 */
export function buildPriceRangeFilterCondition(
  minPrice?: number,
  maxPrice?: number,
  isAdmin = false
): Record<string, unknown> {
  const todayUtcMidnight = getIstTodayUtcMidnight();
  const baseCond: Record<string, number> = {};
  const variantCond: Record<string, number> = {};
  const variantExprPriceBounds: Record<string, unknown>[] = [];
  if (minPrice !== undefined && Number.isFinite(minPrice)) {
    baseCond.$gte = minPrice;
    variantCond.$gte = minPrice;
    variantExprPriceBounds.push({ $gte: ["$$v.price", minPrice] });
  }
  if (maxPrice !== undefined && Number.isFinite(maxPrice)) {
    baseCond.$lte = maxPrice;
    variantCond.$lte = maxPrice;
    variantExprPriceBounds.push({ $lte: ["$$v.price", maxPrice] });
  }

  const variantExprSpecialBounds: Record<string, unknown>[] = [
    { $gt: [{ $ifNull: ["$$v.specialPrice", 0] }, 0] },
    {
      $or: [
        { $lte: [{ $ifNull: ["$$v.price", 0] }, 0] },
        { $lt: ["$$v.specialPrice", "$$v.price"] },
      ],
    },
  ];
  if (minPrice !== undefined && Number.isFinite(minPrice)) {
    variantExprSpecialBounds.push({ $gte: ["$$v.specialPrice", minPrice] });
  }
  if (maxPrice !== undefined && Number.isFinite(maxPrice)) {
    variantExprSpecialBounds.push({ $lte: ["$$v.specialPrice", maxPrice] });
  }

  const noActiveLowerSpecialPrice = {
    $or: [
      { specialPrice: { $exists: false } },
      { specialPrice: null },
      { specialPrice: { $lte: 0 } },
      {
        $and: [
          { basePrice: { $gt: 0 } },
          { $expr: { $gte: ["$specialPrice", "$basePrice"] } },
        ],
      },
      { specialPriceFromDate: { $gt: todayUtcMidnight } },
      { specialPriceToDate: { $lt: todayUtcMidnight } },
      {
        $and: [
          { specialPriceFromDate: { $ne: null } },
          { specialPriceToDate: { $ne: null } },
          { $expr: { $gt: ["$specialPriceFromDate", "$specialPriceToDate"] } },
        ],
      },
    ],
  };

  const variantHasActiveSpecialExpr = {
    $and: [
      { $gt: [{ $ifNull: ["$$v.specialPrice", 0] }, 0] },
      {
        $or: [
          { $lte: [{ $ifNull: ["$$v.price", 0] }, 0] },
          { $lt: ["$$v.specialPrice", "$$v.price"] },
        ],
      },
      buildVariantActiveDatesExpr(todayUtcMidnight),
    ],
  };

  const buildVariantSpecialMatchGuard = (requireInStock: boolean) => ({
    $expr: {
      $gt: [
        {
          $size: {
            $filter: {
              input: { $ifNull: ["$variants", []] },
              as: "v",
              cond: {
                $and: [
                  ...(requireInStock ? [{ $gt: [{ $ifNull: ["$$v.stock", 0] }, 0] }] : []),
                  ...variantExprSpecialBounds,
                  buildVariantActiveDatesExpr(todayUtcMidnight),
                ],
              },
            },
          },
        },
        0,
      ],
    },
  });

  const buildVariantPriceWithoutActiveSpecialGuard = (requireInStock: boolean) => ({
    $expr: {
      $gt: [
        {
          $size: {
            $filter: {
              input: { $ifNull: ["$variants", []] },
              as: "v",
              cond: {
                $and: [
                  ...(requireInStock ? [{ $gt: [{ $ifNull: ["$$v.stock", 0] }, 0] }] : []),
                  ...variantExprPriceBounds,
                  { $not: [variantHasActiveSpecialExpr] },
                ],
              },
            },
          },
        },
        0,
      ],
    },
  });

  const variantBranches: any[] = !isAdmin
    ? [
        {
          variants: {
            $elemMatch: {
              stock: { $gt: 0 },
              specialPrice: { ...variantCond, $gt: 0 },
            },
          },
          ...buildVariantSpecialMatchGuard(true),
        },
        {
          ...noActiveLowerSpecialPrice,
          variants: {
            $elemMatch: {
              stock: { $gt: 0 },
              price: variantCond,
            },
          },
          ...buildVariantPriceWithoutActiveSpecialGuard(true),
        },
        {
          allowBackorders: true,
          variants: {
            $elemMatch: {
              specialPrice: { ...variantCond, $gt: 0 },
            },
          },
          ...buildVariantSpecialMatchGuard(false),
        },
        {
          allowBackorders: true,
          ...noActiveLowerSpecialPrice,
          variants: {
            $elemMatch: {
              price: variantCond,
            },
          },
          ...buildVariantPriceWithoutActiveSpecialGuard(false),
        },
      ]
    : [
        { "variants.price": variantCond },
        { "variants.specialPrice": { ...variantCond, $gt: 0 } },
      ];

  return {
    $or: [
      {
        specialPrice: { ...baseCond, $gt: 0 },
        $or: [
          { basePrice: { $exists: false } },
          { basePrice: null },
          { basePrice: { $lte: 0 } },
          { $expr: { $lt: ["$specialPrice", "$basePrice"] } },
        ],
        $and: buildRootSpecialPriceDateAnd(todayUtcMidnight),
      },
      { basePrice: { ...baseCond, $gt: 0 }, ...noActiveLowerSpecialPrice },
      ...variantBranches,
    ],
  };
}

/**
 * Matches products with a genuine active discount (specialPrice < basePrice)
 * within active date bounds on either the top-level product or at least one variant.
 */
export function buildOnSaleFilterCondition(): Record<string, unknown> {
  const todayUtcMidnight = getIstTodayUtcMidnight();

  return {
    $or: [
      {
        specialPrice: { $gt: 0 },
        $or: [
          { basePrice: { $exists: false } },
          { basePrice: null },
          { basePrice: { $lte: 0 } },
          { $expr: { $lt: ["$specialPrice", "$basePrice"] } },
        ],
        $and: buildRootSpecialPriceDateAnd(todayUtcMidnight),
      },
      {
        $expr: {
          $gt: [
            {
              $size: {
                $filter: {
                  input: { $ifNull: ["$variants", []] },
                  as: "v",
                  cond: {
                    $and: [
                      { $gt: [{ $ifNull: ["$$v.specialPrice", 0] }, 0] },
                      {
                        $or: [
                          { $lte: [{ $ifNull: ["$$v.price", 0] }, 0] },
                          { $lt: ["$$v.specialPrice", "$$v.price"] },
                        ],
                      },
                      buildVariantActiveDatesExpr(todayUtcMidnight),
                    ],
                  },
                },
              },
            },
            0,
          ],
        },
      },
    ],
  };
}

function matchesSingleCondition(
  product: {
    name?: string;
    magentoCategories?: string;
    categoryId?: unknown;
    categorySlugs?: unknown[];
  },
  cond: Record<string, unknown>
): boolean {
  if (Array.isArray(cond.$or)) {
    return (cond.$or as Record<string, unknown>[]).some((branch) =>
      matchesSingleCondition(product, branch)
    );
  }

  for (const [field, rule] of Object.entries(cond)) {
    if (field === "name" || field === "magentoCategories") {
      const text = String((product as Record<string, unknown>)[field] || "");
      if (rule instanceof RegExp) {
        if (!rule.test(text)) return false;
      } else if (rule && typeof rule === "object" && "$not" in rule) {
        const notRx = (rule as { $not: RegExp }).$not;
        if (notRx instanceof RegExp && notRx.test(text)) return false;
      }
    } else if (field === "categorySlugs") {
      const slugs = Array.isArray(product.categorySlugs)
        ? product.categorySlugs.map((s) => String(s).toLowerCase().trim())
        : [];
      if (rule && typeof rule === "object" && "$nin" in rule) {
        const nin = ((rule as { $nin: string[] }).$nin || []).map((s) => String(s).toLowerCase().trim());
        if (slugs.some((s) => nin.includes(s))) return false;
      }
    } else if (field === "categoryId") {
      const catId = product.categoryId ? String(product.categoryId).toLowerCase().trim() : "";
      if (rule && typeof rule === "object" && "$nin" in rule) {
        const nin = ((rule as { $nin: string[] }).$nin || []).map((s) => String(s).toLowerCase().trim());
        if (catId && nin.includes(catId)) return false;
      }
    }
  }

  return true;
}

/**
 * Verifies whether a product would actually be returned by ProductValidator's
 * category query for `catSlug` (`categorySlugs`/`categoryId`, `hiddenCategorySlugs`,
 * and `buildCategoryExclusionConditions`), preventing phantom category facet counts.
 */
export function doesProductMatchCategoryFacet(
  product: {
    name?: string;
    magentoCategories?: string;
    categoryId?: unknown;
    categorySlugs?: unknown[];
    hiddenCategorySlugs?: unknown[];
  },
  catSlug: string
): boolean {
  const cleanSlug = catSlug.toLowerCase().trim();
  if (!cleanSlug) return false;

  const searchSlugs = buildSearchSlugs(cleanSlug);
  const productCatSlugs = Array.isArray(product.categorySlugs)
    ? product.categorySlugs.map((s) => String(s).toLowerCase().trim())
    : [];
  const productCatId = product.categoryId ? String(product.categoryId).toLowerCase().trim() : "";
  const matchesSlug = searchSlugs.some(
    (s) => productCatSlugs.includes(s) || (productCatId !== "" && productCatId === s)
  );
  if (!matchesSlug) return false;

  const hiddenSlugs = Array.isArray(product.hiddenCategorySlugs)
    ? product.hiddenCategorySlugs.map((s) => String(s).toLowerCase().trim())
    : [];
  if (hiddenSlugs.length > 0) {
    const hiddenCheckSlugs = buildHiddenCategoryCheckSlugs(cleanSlug);
    if (hiddenCheckSlugs.some((s) => hiddenSlugs.includes(s))) {
      return false;
    }
  }

  const excludeConditions = buildCategoryExclusionConditions(cleanSlug);
  for (const cond of excludeConditions) {
    if (!matchesSingleCondition(product, cond)) {
      return false;
    }
  }

  return true;
}

export interface CategoryDocLike {
  _id?: unknown;
  name?: string;
  slug?: string;
  parentId?: unknown;
  isDeleted?: boolean;
}

const PRICE_SEO_RANGE_REGEX =
  /(?:^|-)(?:below|under|above|between)-rs?-?\d+|-(?:below|under|above|between)-\d+(?:-\d+)?$|\b(?:between|under|below|above)\s*(?:rs\.?|₹)?\s*\d/i;

/**
 * Returns true for dynamic price-range SEO category names or slugs
 * (e.g. "helmets-between-rs-5000-6000", "Best helmets under Rs.5000").
 */
export function isPriceSeoCategorySlug(input?: string): boolean {
  if (!input) return false;
  const clean = input.toLowerCase().trim();
  if (!clean) return false;
  return Boolean(parsePriceSeoCategory(clean)) || PRICE_SEO_RANGE_REGEX.test(clean);
}

/**
 * Returns true for Magento root/wrapper segments that should be skipped
 * (continue, NOT break) when walking category paths.
 */
export function isRootWrapperSegment(segment?: string): boolean {
  if (!segment) return true;
  const clean = segment.toLowerCase().trim().replace(/\s+/g, " ");
  return (
    !clean ||
    clean === "default category" ||
    clean === "root catalog" ||
    /^(?:root|root\s*test(?:\s*\d+)?|root[-_]test(?:[-_]\d+)?|test[-_\s]*category)$/i.test(clean)
  );
}

function toCategorySlugLocal(input: string): string {
  return String(input || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function normalizeCategoryNameKey(input: string): string {
  return String(input || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeCategoryPathCompareString(raw?: string): string {
  if (!raw || typeof raw !== "string") return "";
  return raw
    .split(",")
    .map((p) => p.replace(/\\\//g, "/").replace(/\s+/g, " ").trim().toLowerCase())
    .filter(Boolean)
    .sort()
    .join(",");
}

export function normalizeCategorySlugList(raw?: string | string[]): string[] {
  const arr = Array.isArray(raw)
    ? raw
    : typeof raw === "string"
      ? raw.split(/[,|]/)
      : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of arr) {
    const clean = String(item || "")
      .replace(/\.html$/i, "")
      .trim()
      .toLowerCase();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

interface DbCategoryIndex {
  activeById: Map<string, CategoryDocLike>;
  activeBySlug: Map<string, CategoryDocLike[]>;
  activeByNormName: Map<string, CategoryDocLike[]>;
  deletedSlugs: Set<string>;
}

function buildDbCategoryIndex(dbCategories: CategoryDocLike[] = []): DbCategoryIndex {
  const activeById = new Map<string, CategoryDocLike>();
  const activeBySlug = new Map<string, CategoryDocLike[]>();
  const activeByNormName = new Map<string, CategoryDocLike[]>();
  const deletedSlugs = new Set<string>();

  for (const cat of dbCategories) {
    if (!cat) continue;
    const slug = typeof cat.slug === "string" ? cat.slug.replace(/\.html$/i, "").toLowerCase().trim() : "";
    if (cat.isDeleted) {
      if (slug) deletedSlugs.add(slug);
      continue;
    }
    const idStr = cat._id ? String(cat._id) : "";
    if (idStr) activeById.set(idStr, cat);
    if (slug) {
      const list = activeBySlug.get(slug) || [];
      list.push(cat);
      activeBySlug.set(slug, list);
    }
    const normName = typeof cat.name === "string" ? normalizeCategoryNameKey(cat.name) : "";
    if (normName) {
      const list = activeByNormName.get(normName) || [];
      list.push(cat);
      activeByNormName.set(normName, list);
    }
  }

  return { activeById, activeBySlug, activeByNormName, deletedSlugs };
}

function pickBestCategoryCandidate(
  candidates: CategoryDocLike[] | undefined,
  parentKeys: Set<string>,
  idx: DbCategoryIndex
): CategoryDocLike | null {
  if (!candidates || candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0];
  if (parentKeys.size > 0) {
    const byParent = candidates.find((c) => {
      const pid = c.parentId ? String(c.parentId).trim() : "";
      if (!pid) return false;
      if (parentKeys.has(pid) || parentKeys.has(pid.toLowerCase())) return true;
      const pDoc = idx.activeById.get(pid);
      const pSlug = pDoc?.slug ? pDoc.slug.toLowerCase().trim() : "";
      return Boolean(pSlug && parentKeys.has(pSlug));
    });
    if (byParent) return byParent;
  }
  return candidates[0];
}

function getAncestorSlugsFromDb(cat: CategoryDocLike, idx: DbCategoryIndex): string[] {
  const ancestors: string[] = [];
  const visited = new Set<string>();
  let curParentId = cat.parentId ? String(cat.parentId).trim() : "";
  while (curParentId && !visited.has(curParentId)) {
    visited.add(curParentId);
    const parentDoc =
      idx.activeById.get(curParentId) ||
      idx.activeBySlug.get(curParentId.toLowerCase())?.[0];
    if (!parentDoc) {
      const pidLower = curParentId.toLowerCase();
      if (!/^[0-9a-f]{24}$/i.test(pidLower) && !idx.deletedSlugs.has(pidLower)) {
        ancestors.push(pidLower);
      }
      break;
    }
    const pSlug = typeof parentDoc.slug === "string" ? parentDoc.slug.toLowerCase().trim() : "";
    if (pSlug && !idx.deletedSlugs.has(pSlug)) {
      ancestors.push(pSlug);
    }
    curParentId = parentDoc.parentId ? String(parentDoc.parentId).trim() : "";
  }
  return ancestors;
}

function isDomainCompatibleLeafCategory(params: {
  slug: string;
  name: string;
  ancestorSlugs: string[];
  canonicalSet: Set<string>;
  productName: string;
}): boolean {
  const { slug, name, ancestorSlugs, canonicalSet, productName } = params;
  const s = slug.toLowerCase().trim();
  const n = name.toLowerCase().trim();
  const pName = productName.toLowerCase();

  if (canonicalSet.has(s)) return true;
  if (isPriceSeoCategorySlug(s) || isPriceSeoCategorySlug(n)) return false;

  const hasCanonical = (...slugs: string[]) => slugs.some((cand) => canonicalSet.has(cand));
  const combined = `${s} ${n}`;
  const isBluetoothHelmet = /\b(?:smart\s*)?bluetooth\s*helmets?\b/i.test(pName) && !/\b(intercom|communicator|headset|earphone)\b/i.test(pName);

  // Helmet accessory / visor / cleaner / bag categories vs actual helmets
  // Preserve legitimate Dual Visor / Double Visor helmet categories (e.g. Axor Apex Dual Visor Full Face Helmets)
  const isDualVisorHelmetCat = /\b(dual|double)[-_\s]*visor\b/i.test(combined) && /\bhelmets?\b/i.test(combined);
  const isAccCat =
    !isDualVisorHelmetCat &&
    /\b(visor|pinlock|helmet[-_\s]?accessor|helmet[-_\s]?cleaner|helmet[-_\s]?bag|balaclava|intercom|communicator)\b/i.test(
      combined
    );
  const isHelmetCat =
    !isAccCat &&
    (/\bhelmets?\b/i.test(combined) ||
      ancestorSlugs.some((a) =>
        [
          "motorcycle-helmets",
          "full-face-helmets",
          "modular-helmets",
          "off-road-helmets",
          "open-face-helmets",
          "carbon-fibre-helmets",
        ].includes(a)
      ));

  if (isHelmetCat) {
    if (!hasCanonical("motorcycle-helmets", ...CATEGORY_DOMAIN_GROUPS.HELMETS)) return false;
    // Prevent cross-type pollution (e.g. off-road/hybrid helmet in modular-helmets model bucket)
    if (ancestorSlugs.includes("full-face-helmets") && !hasCanonical("full-face-helmets") && !isBluetoothHelmet) {
      return false;
    }
    if (ancestorSlugs.includes("modular-helmets") && !hasCanonical("modular-helmets")) return false;
    if (ancestorSlugs.includes("open-face-helmets") && !hasCanonical("open-face-helmets")) return false;
    if (ancestorSlugs.includes("off-road-helmets") && !hasCanonical("off-road-helmets")) return false;
    return true;
  }

  if (isAccCat) {
    if (/\bhelmet[-_\s]?bag\b/i.test(combined)) return hasCanonical("helmet-bags");
    if (/\bbalaclava\b/i.test(combined)) return hasCanonical("balaclava");
    if (/\b(intercom|communicator)\b/i.test(combined)) {
      return hasCanonical("communicators", "bluetooth-intercoms");
    }
    if (/\bhelmet[-_\s]?cleaner\b/i.test(combined)) return hasCanonical("helmet-cleaners", "chain-care");
    return hasCanonical("helmet-accessories");
  }

  // Gadgets / Action Cameras / Camera Accessories / Phone Holders
  const isCameraOrGadgetCat =
    s === "gadgets" ||
    /\b(action[-_\s]?camera|camera[-_\s]?accessor|phone[-_\s]?holder|mobile[-_\s]?holder|smart[-_\s]?display)\b/i.test(
      combined
    ) || ancestorSlugs.includes("gadgets");
  if (isCameraOrGadgetCat) {
    if (hasCanonical("merchandise") && !hasCanonical("gadgets", "action-cameras", "camera-accessories", "bike-phone-holders")) {
      return false;
    }
    return hasCanonical("gadgets", "action-cameras", "camera-accessories", "bike-phone-holders", "communicators", "bluetooth-intercoms");
  }

  // Apparel / Gear categories (never let luggage, helmets, or casual T-shirts leak in)
  const isGearCat =
    s === "riding-gear" ||
    /\b(riding[-_\s]?jacket|touring[-_\s]?jacket|racing[-_\s]?suit|riding[-_\s]?pant|touring[-_\s]?pant|sports[-_\s]?pant|riding[-_\s]?jean|riding[-_\s]?boot|touring[-_\s]?boot|riding[-_\s]?shoe|riding[-_\s]?glove|touring[-_\s]?glove|gauntlet|short[-_\s]?glove|base[-_\s]?layer|knee[-_\s]?guard|protector[-_\s]?armour|motocross|touring[-_\s]?gear|monsoon[-_\s]?gear|rain[-_\s]?gear)\b/i.test(
      combined
    ) || ancestorSlugs.includes("riding-gear");
  if (isGearCat) {
    if (/\b(rynox|ls2|touring)?[-_\s]*gloves?\b/i.test(combined)) {
      return hasCanonical("riding-gloves", "full-gauntlet-gloves", "semi-gauntlet-gloves", "short-motorbike-gloves");
    }
    if (/\b(boot|shoe)s?\b/i.test(combined)) {
      return hasCanonical("motorcycle-riding-boots", "short-biking-boots", "sports-riding-shoes", "off-road-riding-boots");
    }
    if (/\b(jacket|suit)s?\b/i.test(combined)) {
      const isArmourProduct =
        /\b(chest\s*guards?|chest\s*protectors?|back\s*protectors?|spine\s*protectors?|armour\s*inserts?|armor\s*inserts?|elbow\s*guards?|bionic|knee\s*guards?|knee\s*protectors?|hip\s*protectors?|shoulder\s*protectors?)\b/i.test(
          pName
        ) && !/\b(jackets?|suits?)\b/i.test(pName);
      if (isArmourProduct) return false;
      return /\bjackets?\b/i.test(combined)
        ? hasCanonical("riding-jackets")
        : hasCanonical("racing-suits");
    }
    if (/\b(pant|jean)s?\b/i.test(combined)) {
      return hasCanonical("riding-pants", "touring-pants", "motorcycle-riding-jeans");
    }
    if (/\bknee[-_\s]?guards?\b/i.test(combined)) {
      return hasCanonical("knee-guards-bikers");
    }
    return hasCanonical("riding-gear", "touring-gear", "off-road-motocross-riding-gear", "monsoon-gear-for-riders", "riding-gear-for-women");
  }

  // Luggage subcategories (protect pure tank/tail/saddle bags from cross-leaking)
  const isLuggageCat =
    /\b(saddle[-_\s]?bags?|tail[-_\s]?bags?|tank[-_\s]?bags?|top[-_\s]?box(?:es)?|crash[-_\s]?bar[-_\s]?bags?|thigh[-_\s]?bags?|hydration[-_\s]?bags?|other[-_\s]?luggage)\b/i.test(
      combined
    ) || ancestorSlugs.includes("motorcycle-bags-bike-luggage");
  if (isLuggageCat) {
    if (!hasCanonical("motorcycle-bags-bike-luggage", ...CATEGORY_DOMAIN_GROUPS.LUGGAGE)) return false;
    const isComboContainer = /\bsaddle[-_\s]?bags?.*tank[-_\s]?bags?.*tail[-_\s]?bags?/i.test(combined);
    if (!isComboContainer) {
      if (/\btail[-_\s]?bags?\b/i.test(combined) && !hasCanonical("motorcycle-tail-bags")) return false;
      if (/\btank[-_\s]?bags?\b/i.test(combined) && !hasCanonical("tank-bags-bikes")) return false;
      if (/\bsaddle[-_\s]?bags?\b/i.test(combined) && !hasCanonical("saddle-bags-bikes")) return false;
    }
    return true;
  }

  // Merchandise categories (t-shirts, hoodies, keychains)
  if (/\b(t[-_\s]?shirt|hoodie|key[-_\s]?chain|merchandise)\b/i.test(combined)) {
    return hasCanonical("merchandise");
  }

  // Exhausts / Spares
  if (/\b(exhaust|sprocket|spark[-_\s]?plug|air[-_\s]?filter|brake[-_\s]?pad)\b/i.test(combined)) {
    return hasCanonical("exhausts", "spares", "chain-sprocket-kits", "iridium-spark-plugs", "performance-air-filters", "brake-pads");
  }

  // Brand-new Admin custom categories or accessories sub-categories (e.g. paddocks, seating, custom collections)
  if (ancestorSlugs.length > 0) {
    const hasMatchingAncestor = ancestorSlugs.some((a) => {
      if (canonicalSet.has(a)) return true;
      const aliases = CATEGORY_ALIAS_MAP[a] || [];
      return aliases.some((al) => canonicalSet.has(al));
    });
    if (hasMatchingAncestor) return true;
    // Allow standalone accessories subcategories only when product is an accessory
    if (ancestorSlugs.includes("motorcycle-accessories-online")) {
      return hasCanonical("motorcycle-accessories-online", "crash-bar-bags", "bike-covers", "rally-tower", "performance-parts");
    }
    return false;
  }

  return true;
}

/**
 * Resolves `categoryIds` (stringified MongoDB CategoryModel._id values) for a list of category slugs.
 */
export function buildCategoryIdsForSlugs(
  slugs: string[],
  dbCategories: CategoryDocLike[] = []
): string[] {
  if (!Array.isArray(slugs) || slugs.length === 0 || dbCategories.length === 0) return [];
  const idx = buildDbCategoryIndex(dbCategories);
  const idSet = new Set<string>();
  for (const raw of slugs) {
    const clean = String(raw || "").replace(/\.html$/i, "").toLowerCase().trim();
    if (!clean) continue;
    if (/^[0-9a-f]{24}$/i.test(clean) && idx.activeById.has(String(raw).trim())) {
      idSet.add(String(raw).trim());
      continue;
    }
    const direct = idx.activeBySlug.get(clean)?.[0];
    if (direct?._id) {
      idSet.add(String(direct._id));
      continue;
    }
    const aliases = CATEGORY_ALIAS_MAP[clean] || [];
    for (const al of aliases) {
      const match = idx.activeBySlug.get(al.toLowerCase())?.[0];
      if (match?._id) {
        idSet.add(String(match._id));
        break;
      }
    }
  }
  return Array.from(idSet);
}

/**
 * Single source of truth for resolving product categories against live MongoDB `CategoryModel`
 * documents while preserving domain anti-corruption guards.
 *
 * - Keeps canonical parent/root slugs first so existing card/PDP ordering stays stable.
 * - Preserves matched active leaf subcategories (e.g. `axor-apex-dual-visor-full-face-helmets`).
 * - Skips root wrapper segments (`Root Test 01`, `Default Category`), price-SEO slugs, and `isDeleted` categories.
 * - When `requireParentAlreadyPresent` is true (additive backfill mode), only appends missing leaf
 *   categories whose parent is already present in `existingCategorySlugs` (protecting manual Admin moves).
 */
export function resolveCategoriesWithDb(params: {
  name?: string;
  magentoCategories?: string;
  explicitCategorySlugs?: string[];
  existingCategorySlugs?: string[];
  dbCategories?: CategoryDocLike[];
  requireParentAlreadyPresent?: boolean;
}): {
  categorySlugs: string[];
  categoryIds: string[];
  addedLeafSlugs: string[];
  skippedDeletedSlugs: string[];
  skippedConflictSlugs: string[];
} {
  const dbCategories = Array.isArray(params.dbCategories) ? params.dbCategories : [];
  const idx = buildDbCategoryIndex(dbCategories);
  const skippedDeletedSlugs: string[] = [];
  const skippedConflictSlugs: string[] = [];
  const addedLeafSlugs: string[] = [];

  // 1. Explicit slug selection (Admin UI or CSV `category_slugs` column) is honored directly
  if (Array.isArray(params.explicitCategorySlugs) && params.explicitCategorySlugs.length > 0) {
    const resolvedSlugs: string[] = [];
    const seen = new Set<string>();
    const resolvedIds = new Set<string>();

    for (const rawEntry of params.explicitCategorySlugs) {
      const trimmed = String(rawEntry || "").trim();
      if (!trimmed) continue;
      if (/^[0-9a-f]{24}$/i.test(trimmed) && idx.activeById.has(trimmed)) {
        const doc = idx.activeById.get(trimmed)!;
        const slug = typeof doc.slug === "string" ? doc.slug.toLowerCase().trim() : "";
        resolvedIds.add(String(doc._id));
        if (slug && !seen.has(slug)) {
          seen.add(slug);
          resolvedSlugs.push(slug);
        }
        continue;
      }
      const clean = trimmed.replace(/\.html$/i, "").toLowerCase();
      if (!seen.has(clean)) {
        seen.add(clean);
        resolvedSlugs.push(clean);
      }
      const doc = idx.activeBySlug.get(clean)?.[0];
      if (doc?._id) {
        resolvedIds.add(String(doc._id));
      }
    }

    for (const id of buildCategoryIdsForSlugs(resolvedSlugs, dbCategories)) {
      resolvedIds.add(id);
    }

    return {
      categorySlugs: resolvedSlugs,
      categoryIds: Array.from(resolvedIds),
      addedLeafSlugs,
      skippedDeletedSlugs,
      skippedConflictSlugs,
    };
  }

  // 2. Compute authoritative canonical domain slugs (anti-corruption baseline)
  const canonicalSlugs = resolveCanonicalCategorySlugs({
    name: params.name || "",
    magentoCategories: params.magentoCategories || "",
  }).filter((slug) => {
    const clean = slug.toLowerCase().trim();
    if (idx.deletedSlugs.has(clean)) {
      if (!skippedDeletedSlugs.includes(clean)) skippedDeletedSlugs.push(clean);
      return false;
    }
    return true;
  });
  const canonicalSet = new Set(canonicalSlugs.map((s) => s.toLowerCase().trim()));
  const existingSet = new Set(
    (params.existingCategorySlugs || []).map((s) => String(s || "").toLowerCase().trim()).filter(Boolean)
  );

  const hasExistingEquivalent = (candidate: string): boolean => {
    const c = candidate.toLowerCase().trim();
    if (!c) return false;
    if (existingSet.has(c)) return true;
    const aliases = CATEGORY_ALIAS_MAP[c] || [];
    if (aliases.some((a) => existingSet.has(a.toLowerCase()))) return true;
    for (const existing of existingSet) {
      if ((CATEGORY_ALIAS_MAP[existing] || []).some((a) => a.toLowerCase() === c)) {
        return true;
      }
    }
    return false;
  };

  const finalSlugs: string[] = params.requireParentAlreadyPresent
    ? [...new Set((params.existingCategorySlugs || []).map((s) => String(s || "").trim()).filter(Boolean))]
    : [...canonicalSlugs];
  const finalSlugSet = new Set(finalSlugs.map((s) => s.toLowerCase()));

  // 3. Walk Magento category paths against live CategoryModel to preserve valid leaf subcategories
  const mc = typeof params.magentoCategories === "string" ? params.magentoCategories : "";
  if (mc && dbCategories.length > 0) {
    const paths = mc.split(",").map((p) => p.trim()).filter(Boolean);
    for (const rawPath of paths) {
      const protectedPath = rawPath.replace(/\\+\//g, "##ESCAPED_SLASH##");
      const segments = protectedPath
        .split("/")
        .map((s) => s.replace(/##ESCAPED_SLASH##/g, " / ").replace(/\s+/g, " ").trim())
        .filter(Boolean);

      const parentKeys = new Set<string>();
      const pathMatchedSlugs: string[] = [];

      for (const seg of segments) {
        if (isRootWrapperSegment(seg)) continue;
        const segSlug = toCategorySlugLocal(seg);
        const segNorm = normalizeCategoryNameKey(seg);
        if (!segSlug || isPriceSeoCategorySlug(segSlug) || isPriceSeoCategorySlug(seg)) continue;

        if (idx.deletedSlugs.has(segSlug)) {
          if (!skippedDeletedSlugs.includes(segSlug)) skippedDeletedSlugs.push(segSlug);
          continue;
        }

        // Try direct DB match (exact slug -> normalized name -> singular/plural -> legacy alias lookup)
        let matchedDoc =
          pickBestCategoryCandidate(idx.activeBySlug.get(segSlug), parentKeys, idx) ||
          pickBestCategoryCandidate(idx.activeByNormName.get(segNorm), parentKeys, idx);

        if (!matchedDoc) {
          const altSlug = segSlug.endsWith("s") && !segSlug.endsWith("ss")
            ? segSlug.slice(0, -1)
            : `${segSlug}s`;
          matchedDoc = pickBestCategoryCandidate(idx.activeBySlug.get(altSlug), parentKeys, idx);
        }

        if (!matchedDoc) {
          const mappedSlug =
            MAGENTO_PATH_TO_NAVBAR_SLUG[seg.toLowerCase()] ||
            MAGENTO_PATH_TO_NAVBAR_SLUG[segSlug] ||
            (NAVBAR_TO_DB_SLUG_MAP[segSlug] ? segSlug : null);
          if (mappedSlug) {
            matchedDoc = pickBestCategoryCandidate(idx.activeBySlug.get(mappedSlug), parentKeys, idx);
            if (!matchedDoc) {
              parentKeys.add(mappedSlug);
              pathMatchedSlugs.push(mappedSlug);
            }
          }
        }

        if (!matchedDoc || !matchedDoc.slug) continue;

        const docSlug = matchedDoc.slug.replace(/\.html$/i, "").toLowerCase().trim();
        if (!docSlug || isPriceSeoCategorySlug(docSlug)) continue;
        if (idx.deletedSlugs.has(docSlug)) {
          if (!skippedDeletedSlugs.includes(docSlug)) skippedDeletedSlugs.push(docSlug);
          continue;
        }

        const dbAncestors = getAncestorSlugsFromDb(matchedDoc, idx);
        const mappedParent = LEAF_TO_PARENT_MAP[docSlug];
        const allAncestors = Array.from(
          new Set([
            ...dbAncestors,
            ...pathMatchedSlugs,
            ...(mappedParent ? [mappedParent] : []),
          ])
        ).filter((a) => a !== docSlug);

        // Domain consistency check against authoritative product nature
        const allowed = isDomainCompatibleLeafCategory({
          slug: docSlug,
          name: matchedDoc.name || seg,
          ancestorSlugs: allAncestors,
          canonicalSet,
          productName: params.name || "",
        });

        // Update path parent chain even when checking deeper segments
        if (matchedDoc._id) parentKeys.add(String(matchedDoc._id));
        parentKeys.add(docSlug);
        pathMatchedSlugs.push(docSlug);

        if (!allowed) continue;

        // Avoid polluting categorySlugs with redundant alias duplicates of a canonical slug already present
        // (e.g. don't append "full-face-helmet" when "full-face-helmets" is already in finalSlugSet),
        // ONLY when querying `docSlug` itself via buildSearchSlugs(docSlug) maps back to that existing slug.
        // Distinct subcategories (e.g. "premium-full-face-helmets", "rynox-riding-jacket") must be kept!
        const docAliases = (CATEGORY_ALIAS_MAP[docSlug] || []).map((a) => a.toLowerCase());
        const docSingular =
          docSlug.endsWith("s") && !docSlug.endsWith("ss") ? docSlug.slice(0, -1) : docSlug;
        const docPlural = docSlug.endsWith("s") ? docSlug : `${docSlug}s`;
        const hasCanonicalPeer =
          !finalSlugSet.has(docSlug) &&
          (finalSlugSet.has(docSingular) ||
            finalSlugSet.has(docPlural) ||
            docAliases.some((a) => finalSlugSet.has(a)));
        if (hasCanonicalPeer) {
          continue;
        }

        if (params.requireParentAlreadyPresent && !finalSlugSet.has(docSlug)) {
          // Strict safety guard for additive backfill: only append missing leaf slug
          // when at least one of its parent/ancestor slugs is ALREADY on the product.
          const hasMatchingParent =
            allAncestors.length > 0 && allAncestors.some((anc) => hasExistingEquivalent(anc));
          if (!hasMatchingParent) {
            if (!skippedConflictSlugs.includes(docSlug)) skippedConflictSlugs.push(docSlug);
            continue;
          }
        }

        if (!finalSlugSet.has(docSlug)) {
          finalSlugSet.add(docSlug);
          finalSlugs.push(docSlug);
          addedLeafSlugs.push(docSlug);
        }

        if (!params.requireParentAlreadyPresent) {
          for (const anc of dbAncestors) {
            if (
              anc &&
              !idx.deletedSlugs.has(anc) &&
              !isPriceSeoCategorySlug(anc) &&
              !finalSlugSet.has(anc) &&
              isDomainCompatibleLeafCategory({
                slug: anc,
                name: idx.activeBySlug.get(anc)?.[0]?.name || anc,
                ancestorSlugs: [],
                canonicalSet,
                productName: params.name || "",
              })
            ) {
              finalSlugSet.add(anc);
              finalSlugs.push(anc);
            }
          }
        }
      }
    }
  }

  return {
    categorySlugs: finalSlugs,
    categoryIds: buildCategoryIdsForSlugs(finalSlugs, dbCategories),
    addedLeafSlugs,
    skippedDeletedSlugs,
    skippedConflictSlugs,
  };
}

/**
 * Formats human-readable category paths from real DB `categorySlugs` + `CategoryModel`
 * (used by CSV export & storefront facets so they never lie with stale `magentoCategories`).
 */
export function formatCategoryPathsFromSlugs(
  categorySlugs: string[] | undefined,
  dbCategories: CategoryDocLike[] = []
): string[] {
  if (!Array.isArray(categorySlugs) || categorySlugs.length === 0) return [];
  const idx = buildDbCategoryIndex(dbCategories);
  const paths: string[] = [];
  const seen = new Set<string>();

  for (const rawSlug of categorySlugs) {
    const clean = String(rawSlug || "").replace(/\.html$/i, "").toLowerCase().trim();
    if (!clean || isPriceSeoCategorySlug(clean)) continue;
    const doc = idx.activeBySlug.get(clean)?.[0];
    if (!doc) {
      const fallback = clean.replace(/-/g, " ").replace(/\b\w/g, (l) => l.toUpperCase());
      if (!seen.has(fallback)) {
        seen.add(fallback);
        paths.push(fallback);
      }
      continue;
    }

    const parts: string[] = [];
    const visited = new Set<string>();
    let cur: CategoryDocLike | undefined = doc;
    while (cur && cur.name && !visited.has(String(cur._id || cur.slug))) {
      visited.add(String(cur._id || cur.slug));
      parts.unshift(String(cur.name).trim());
      const pid: string = cur.parentId ? String(cur.parentId).trim() : "";
      if (!pid) break;
      cur = idx.activeById.get(pid) || idx.activeBySlug.get(pid.toLowerCase())?.[0];
    }

    const formatted = parts.join("/");
    if (formatted && !seen.has(formatted)) {
      seen.add(formatted);
      paths.push(formatted);
    }
  }

  return paths;
}

/**
 * Smart diff helper for CSV updates: returns true when the incoming CSV category cells
 * are unchanged relative to the existing product (so editing price/qty in an exported CSV
 * never accidentally overwrites Admin UI category curation, while genuinely edited CSV
 * `category_slugs` OR `categories` values DO apply).
 */
export function shouldSkipUnchangedCsvCategories(params: {
  incomingCategorySlugs?: string[];
  incomingCategories?: string;
  existing?: {
    categorySlugs?: string[];
    magentoCategories?: string;
  } | null;
  dbCategories?: CategoryDocLike[];
}): boolean {
  const { existing } = params;
  if (!existing) return false;
  const existingSlugs = normalizeCategorySlugList(existing.categorySlugs);
  if (existingSlugs.length === 0) return false;

  const dbCategories = Array.isArray(params.dbCategories) ? params.dbCategories : [];
  const hasSlugs = Array.isArray(params.incomingCategorySlugs) && params.incomingCategorySlugs.length > 0;
  if (hasSlugs) {
    const incomingSet = new Set(normalizeCategorySlugList(params.incomingCategorySlugs));
    const existingSet = new Set(existingSlugs);
    const slugsMatch =
      incomingSet.size === existingSet.size && [...incomingSet].every((s) => existingSet.has(s));
    if (!slugsMatch) return false;
    // Only category_slugs was provided and it matches DB -> unchanged
    if (!params.incomingCategories) return true;
  }

  if (params.incomingCategories) {
    const normIncoming = normalizeCategoryPathCompareString(params.incomingCategories);
    if (!normIncoming) return hasSlugs;

    const baselines: string[] = [];
    if (existing.magentoCategories) {
      baselines.push(normalizeCategoryPathCompareString(existing.magentoCategories));
    }
    baselines.push(normalizeCategoryPathCompareString(existingSlugs.join(",")));
    if (dbCategories.length > 0 || !existing.magentoCategories) {
      baselines.push(
        normalizeCategoryPathCompareString(
          formatCategoryPathsFromSlugs(existingSlugs, dbCategories).join(",")
        )
      );
    }
    return baselines.some((b) => Boolean(b) && b === normIncoming);
  }

  return false;
}

/**
 * Shared CSV category-update resolver used by both `bulkUpdateFromCsv` and `csvMigrationHelper`:
 * - Protects Admin UI edits when incoming CSV category cells are unchanged.
 * - Applies edits cleanly whether Admin edited `category_slugs`, edited ONLY `categories`
 *   in an exported CSV (leaving `category_slugs` untouched), or used a legacy Magento CSV.
 */
export function resolveCsvExistingCategoryUpdate(params: {
  name?: string;
  rawCategories?: string;
  explicitCategorySlugs?: string[];
  existing?: {
    categorySlugs?: string[];
    magentoCategories?: string;
  } | null;
  dbCategories?: CategoryDocLike[];
}): {
  categoryId?: string;
  categorySlugs: string[];
  categoryIds: string[];
  magentoCategories?: string;
} | null {
  const explicitSlugs = Array.isArray(params.explicitCategorySlugs)
    ? normalizeCategorySlugList(params.explicitCategorySlugs)
    : [];
  const rawCats = typeof params.rawCategories === "string" ? params.rawCategories.trim() : "";
  if (explicitSlugs.length === 0 && !rawCats) return null;

  const dbCategories = Array.isArray(params.dbCategories) ? params.dbCategories : [];
  const skip = shouldSkipUnchangedCsvCategories({
    incomingCategorySlugs: explicitSlugs.length > 0 ? explicitSlugs : undefined,
    incomingCategories: rawCats || undefined,
    existing: params.existing,
    dbCategories,
  });
  if (skip) return null;

  const slugsDiffer =
    explicitSlugs.length > 0 &&
    !shouldSkipUnchangedCsvCategories({
      incomingCategorySlugs: explicitSlugs,
      existing: params.existing,
      dbCategories,
    });

  const effectiveName = params.name || "";
  if (slugsDiffer) {
    const resolvedExplicit = resolveCategoriesWithDb({
      name: effectiveName,
      explicitCategorySlugs: explicitSlugs,
      dbCategories,
    });
    if (resolvedExplicit.categorySlugs.length === 0) return null;
    return {
      categoryId: resolvedExplicit.categorySlugs[0],
      categorySlugs: resolvedExplicit.categorySlugs,
      categoryIds: resolvedExplicit.categoryIds,
      ...(rawCats ? { magentoCategories: rawCats } : {}),
    };
  }

  if (!rawCats) return null;

  if (dbCategories.length > 0) {
    const resolvedDb = resolveCategoriesWithDb({
      name: effectiveName,
      magentoCategories: rawCats,
      dbCategories,
    });
    if (resolvedDb.categorySlugs.length === 0) return null;
    return {
      categoryId: resolvedDb.categorySlugs[0],
      categorySlugs: resolvedDb.categorySlugs,
      categoryIds: resolvedDb.categoryIds,
      magentoCategories: rawCats,
    };
  }

  const canonical = resolveCanonicalCategorySlugs({
    name: effectiveName,
    magentoCategories: rawCats,
  });
  if (canonical.length === 0) return null;
  return {
    categoryId: canonical[0],
    categorySlugs: canonical,
    categoryIds: [],
    magentoCategories: rawCats,
  };
}
