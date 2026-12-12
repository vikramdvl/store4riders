/**
 * @file product.category-constants.ts
 * @description Single source of truth for category alias mappings, domain groups,
 * and search slug resolution. Eliminates the triplicated aliasMap that was previously
 * maintained independently in product.service.ts, product.validator.ts, and category.service.ts.
 *
 * IMPORTANT: When adding new categories or aliases, update ONLY this file.
 * All three consumers import from here.
 */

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
  "full-face-helmets": ["full-face-helmets", "full-face-helmet", "full-face", "premium-full-face-helmets"],
  "modular-helmets": ["modular-helmets-flip-up-helmets", "modular-flip-up", "modular-helmet", "smk-glide-modular-helmet"],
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
  "helmet-cleaners": ["helmet-cleaner", "motorcycle-care", "cleaner"],

  // ── Riding Jackets & Suits ──
  "riding-jacket": ["riding-jackets-bike-jackets", "riding-jackets-motorcycle-jackets", "riding-jackets", "motorcycle-jackets", "rynox-riding-jacket"],
  "riding-jackets": ["riding-jackets-bike-jackets", "riding-jackets-motorcycle-jackets", "riding-jacket", "motorcycle-jackets", "rynox-riding-jacket"],
  "riding-jackets-bike-jackets": ["riding-jackets", "riding-jacket", "riding-jackets-motorcycle-jackets", "motorcycle-jackets"],
  "riding-jackets-motorcycle-jackets": ["riding-jackets", "riding-jacket", "riding-jackets-bike-jackets", "motorcycle-jackets"],
  "protectors-armour": ["protectors-armour", "protectors", "armour", "armor"],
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
  "riding-pants": ["riding-pants", "riding-pant", "motorcycle-riding-pants", "biker-pants", "touring-pants", "touring-pant"],
  "riding-pant": ["riding-pants", "riding-pant", "motorcycle-riding-pants", "biker-pants", "touring-pants", "touring-pant"],
  "motorcycle-riding-pants": ["riding-pants", "riding-pant", "motorcycle-riding-pants", "biker-pants", "touring-pants", "touring-pant"],
  "biker-pants": ["riding-pants", "riding-pant", "motorcycle-riding-pants", "biker-pants", "touring-pants", "touring-pant"],
  "riding-jeans": ["riding-jeans", "motorcycle-riding-jeans", "riding-jean"],
  "motorcycle-riding-jeans": ["motorcycle-riding-jeans", "riding-jeans", "riding-jean"],
  "touring-pants": ["touring-pants", "touring-pant", "riding-pants"],
  "knee-guards": ["knee-guards-for-bikers", "knee-guard", "knee-guards"],
  "knee-guards-for-bikers": ["knee-guards", "knee-guard"],
  "knee-guards-bikers": ["knee-guards-for-bikers", "knee-guards", "knee-guard", "knee-guards-bikers"],

  // ── Riding Gloves ──
  "riding-gloves": ["riding-gloves-biker-gloves", "motorcycle-riding-gloves", "gloves", "biker-gloves"],
  "motorcycle-riding-gloves": ["riding-gloves", "riding-gloves-biker-gloves", "gloves", "biker-gloves"],
  "riding-gloves-biker-gloves": ["riding-gloves", "motorcycle-riding-gloves", "gloves", "biker-gloves"],
  "full-gauntlet-gloves": ["full-gauntlet-gloves", "premium-full-gauntlet-riding-gloves"],
  "premium-full-gauntlet-riding-gloves": ["full-gauntlet-gloves"],
  "semi-gauntlet-gloves": ["semi-gauntlet-bike-riding-gloves", "semi-gauntlet"],
  "semi-gauntlet-bike-riding-gloves": ["semi-gauntlet-gloves", "semi-gauntlet"],
  "short-motorbike-gloves": ["short-cuff-biker-gloves", "short-cuff-biker-glove"],
  "short-cuff-biker-gloves": ["short-motorbike-gloves", "short-cuff-biker-glove"],

  // ── Riding Boots ──
  "riding-boots": ["motorcycle-riding-boots", "premium-riding-boots", "short-biking-boots", "sports-riding-shoes"],
  "motorcycle-riding-boots": ["motorcycle-riding-boots", "premium-riding-boots", "riding-boots"],
  "short-biking-boots": ["short-city-riding-biking-boots", "short-biking-boots", "short-biking-boot", "short-riding-boots-city-riding-shoes"],
  "short-city-riding-biking-boots": ["short-biking-boots", "short-biking-boot", "short-riding-boots-city-riding-shoes"],
  "short-riding-boots-city-riding-shoes": ["short-biking-boots", "short-city-riding-biking-boots", "short-biking-boot", "sports-riding-shoes"],
  "sports-riding-shoes": ["sport-riding-shoes", "sports-riding-shoes", "sport-riding-shoe", "sports-riding-shoe", "short-riding-boots-city-riding-shoes"],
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
  "tank-bags": ["tank-bags-for-bike", "rynox-tank-bags", "tank-bags"],
  "tank-bags-bikes": ["tank-bags-for-bike", "tank-bags", "rynox-tank-bags", "tank-bags-bikes"],
  "tank-bags-for-bike": ["tank-bags", "rynox-tank-bags"],
  "saddle-bags": ["saddle-bags-for-bikes-panniers", "saddle-bags-bikes", "rynox-saddle-bags", "saddle-bags"],
  "saddle-bags-bikes": ["saddle-bags-for-bikes-panniers", "saddle-bags", "rynox-saddle-bags"],
  "saddle-bags-for-bikes-panniers": ["saddle-bags", "saddle-bags-bikes", "rynox-saddle-bags"],
  "motorcycle-tail-bags": ["motorcycle-tail-bags", "rynox-tail-bags", "tail-bags"],
  "tail-bags": ["motorcycle-tail-bags", "rynox-tail-bags"],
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
  "bike-auxiliary-lights-filters-flashers": ["bike-auxiliary-lights-filters-flashers", "bike-auxiliary-lights"],
  "auxiliary-lights": ["bike-auxiliary-lights", "bike-auxiliary-light", "bike-auxiliary-lights-filters-flashers"],
  "bike-auxiliary-lights": ["auxiliary-lights", "bike-auxiliary-lights", "bike-auxiliary-lights-filters-flashers"],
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
  "gadgets": ["gadgets", "bike-phone-holders", "bike-phone-holders-mobile-holder-for-bike", "communicators", "bluetooth-intercoms"],
  "bike-phone-holders": ["bike-phone-holders-mobile-holder-for-bike", "mobile-holder-for-bike", "bike-phone-holders"],
  "bike-phone-holders-mobile-holder-for-bike": ["bike-phone-holders", "mobile-holder-for-bike"],

  // ── Spares ──
  "spares": ["bike-spare-parts-online", "performance-parts", "spares", "bike-spares"],
  "bike-spares": ["bike-spare-parts-online", "performance-parts", "spares", "bike-spares"],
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
    cleanSlug === "riding-pants" ||
    cleanSlug === "riding-pant" ||
    cleanSlug === "motorcycle-riding-pants" ||
    cleanSlug === "biker-pants"
  ) {
    searchSlugs.push("motorcycle-riding-jeans", "riding-jeans", "riding-jean", "touring-pants", "touring-pant");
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
    cleanSlug === "motorcycle-riding-boots" ||
    cleanSlug === "riding-boots" ||
    cleanSlug === "riding-boot"
  ) {
    searchSlugs.push(...CATEGORY_DOMAIN_GROUPS.FOOTWEAR);
  }

  if (
    cleanSlug === "riding-gloves" ||
    cleanSlug === "riding-glove" ||
    cleanSlug === "motorcycle-riding-gloves" ||
    cleanSlug === "riding-gloves-biker-gloves" ||
    cleanSlug === "gloves" ||
    cleanSlug === "biker-gloves"
  ) {
    searchSlugs.push(...CATEGORY_DOMAIN_GROUPS.GLOVES);
  }

  if (cleanSlug === "motorcycle-helmets" || cleanSlug === "helmets") {
    searchSlugs.push(...CATEGORY_DOMAIN_GROUPS.HELMETS);
  }

  if (cleanSlug === "riding-gear") {
    searchSlugs.push(
      "riding-jackets",
      "riding-jackets-bike-jackets",
      "riding-jackets-motorcycle-jackets",
      "racing-suits",
      "riding-pants",
      "touring-pants",
      "motorcycle-riding-jeans",
      "riding-jeans",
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
    matchedSlugs.push("riding-jackets", "riding-jacket", ...(CATEGORY_ALIAS_MAP["riding-jackets"] || []));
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
  "touring-pant": "touring-pants",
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

  // Riding Gear
  "riding-jackets": "riding-gear",
  "protectors-armour": "riding-gear",
  "riding-pants": "riding-gear",
  "motorcycle-riding-jeans": "riding-gear",
  "touring-pants": "riding-gear",
  "knee-guards-bikers": "riding-gear",
  "riding-gloves": "riding-gear",
  "full-gauntlet-gloves": "riding-gear",
  "semi-gauntlet-gloves": "riding-gear",
  "short-motorbike-gloves": "riding-gear",
  "motorcycle-riding-boots": "riding-gear",
  "short-biking-boots": "riding-gear",
  "sports-riding-shoes": "riding-gear",
  "off-road-riding-boots": "riding-gear",
  "off-road-motocross-riding-gear": "riding-gear",
  "touring-gear": "riding-gear",
  "monsoon-gear": "riding-gear",
  "monsoon-gear-for-riders": "riding-gear",

  // Luggage
  "tank-bags-bikes": "motorcycle-bags-bike-luggage",
  "saddle-bags-bikes": "motorcycle-bags-bike-luggage",
  "motorcycle-tail-bags": "motorcycle-bags-bike-luggage",
  "bike-top-box": "motorcycle-bags-bike-luggage",
  "crash-bar-bags": "motorcycle-bags-bike-luggage",
  "thigh-bags": "motorcycle-bags-bike-luggage",
  "helmet-bags": "motorcycle-bags-bike-luggage",
  "hydration-bag": "motorcycle-bags-bike-luggage",
  "motorcycle-other-luggage": "motorcycle-bags-bike-luggage",

  // Accessories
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
    return MAGENTO_PATH_TO_NAVBAR_SLUG[clean] ||
      MAGENTO_PATH_TO_NAVBAR_SLUG[slug] ||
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
    excludeConditions.push({ name: { $not: /\b(modular|flip\s*up|open\s*face|half\s*face|jet\b|off\s*road|motocross|dirt\s*bike|bluetooth|intercom|headset|earphone|communicator|cleaner|spray|wash|backpack|bag)\b/i } });
  } else if (cleanSlug.includes("modular")) {
    excludeConditions.push({ name: { $not: /\b(open\s*face|half\s*face|jet\b|bluetooth|intercom|headset|earphone|communicator|cleaner|spray|wash|backpack|bag)\b/i } });
  } else if (cleanSlug.includes("open-face")) {
    excludeConditions.push({ name: { $not: /\b(modular|flip\s*up|full\s*face|bluetooth|intercom|headset|earphone|communicator|cleaner|spray|wash|backpack|bag)\b/i } });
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
    excludeConditions.push({ name: { $not: /\b(communicator|communicators|intercom|intercoms|bluetooth|headset|camera|action\s*cam|pinlock|spoiler|deflector|pad|pads|screw|lock|chin\s*curtain|ratchet|pivot|vent|vents|replacement|cleaner|spray|masks?|balaclavas?|neck\s*gaiters?|gaiters?|bandanas?|buffs?|face\s*coverings?|face\s*tubes?|neck\s*tubes?|neck\s*warmers?|headwraps?|lens|shield|glove|gloves|jacket|jackets|boots?|shoes?|pants?|backpacks?|bags?|luggage|hydration|tail\s*bag|tank\s*bag|saddle\s*bag|panniers?|goggle|goggles)\b/i } });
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
 * Builds the MongoDB effective-price range filter shared by query price params and SEO price categories.
 */
export function buildPriceRangeFilterCondition(
  minPrice?: number,
  maxPrice?: number,
  isAdmin = false
): Record<string, unknown> {
  const baseCond: Record<string, number> = {};
  const variantCond: Record<string, number> = {};
  if (minPrice !== undefined && Number.isFinite(minPrice)) {
    baseCond.$gte = minPrice;
    variantCond.$gte = minPrice;
  }
  if (maxPrice !== undefined && Number.isFinite(maxPrice)) {
    baseCond.$lte = maxPrice;
    variantCond.$lte = maxPrice;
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
    ],
  };

  const noVariantSpecialPrice = {
    $or: [
      { specialPrice: { $exists: false } },
      { specialPrice: null },
      { specialPrice: { $lte: 0 } },
    ],
  };

  const variantBranches: any[] = !isAdmin
    ? [
        {
          variants: {
            $elemMatch: {
              stock: { $gt: 0 },
              specialPrice: { ...variantCond, $gt: 0 },
            },
          },
        },
        {
          ...noActiveLowerSpecialPrice,
          variants: {
            $elemMatch: {
              stock: { $gt: 0 },
              price: variantCond,
              ...noVariantSpecialPrice,
            },
          },
        },
        {
          allowBackorders: true,
          variants: {
            $elemMatch: {
              specialPrice: { ...variantCond, $gt: 0 },
            },
          },
        },
        {
          allowBackorders: true,
          ...noActiveLowerSpecialPrice,
          variants: {
            $elemMatch: {
              price: variantCond,
              ...noVariantSpecialPrice,
            },
          },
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
      },
      { basePrice: { ...baseCond, $gt: 0 }, ...noActiveLowerSpecialPrice },
      ...variantBranches,
    ],
  };
}

/**
 * Matches products with a genuine active discount (specialPrice < basePrice)
 * on either the top-level product or at least one variant.
 */
export function buildOnSaleFilterCondition(): Record<string, unknown> {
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
