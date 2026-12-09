import { buildSelectCategoryOptions, CategoryOption } from "@/components/ui/ModernCategorySelect";
import { areCategorySlugsEquivalent, getEquivalentCategorySlugs } from "@/core/utils/navCategories";

export type CategoryVisibilitySource = "primary" | "additional" | "parent";
export type CategoryVisibilityStatus = "visible" | "hidden_by_admin" | "auto_blocked";

export interface StorefrontCategoryVisibilityEntry {
  slug: string;
  name: string;
  linkUrl: string;
  source: CategoryVisibilitySource;
  status: CategoryVisibilityStatus;
  reason: string;
}

interface ParentRule {
  parentSlug: string;
  parentName: string;
  linkUrl: string;
  childSlugs: string[];
}

const PARENT_EXPANSION_RULES: ParentRule[] = [
  {
    parentSlug: "riding-gear",
    parentName: "Riding Gear",
    linkUrl: "/riding-gear",
    childSlugs: [
      "riding-jackets",
      "riding-jackets-bike-jackets",
      "riding-jackets-motorcycle-jackets",
      "racing-suits",
      "riding-pants",
      "touring-pants",
      "motorcycle-riding-jeans",
      "riding-jeans",
      "motorcycle-riding-boots",
      "short-biking-boots",
      "short-city-riding-biking-boots",
      "sports-riding-shoes",
      "sport-riding-shoes",
      "off-road-riding-boots",
      "off-road-boots",
      "off-road-riding-boots-motocross-boots",
      "riding-gloves",
      "motorcycle-riding-gloves",
      "riding-gloves-biker-gloves",
      "full-gauntlet-gloves",
      "premium-full-gauntlet-riding-gloves",
      "semi-gauntlet-gloves",
      "semi-gauntlet-bike-riding-gloves",
      "short-motorbike-gloves",
      "short-cuff-biker-gloves",
      "off-road-motocross",
      "off-road-motocross-riding-gear",
      "women-riding-gear",
      "riding-gear-for-women",
      "touring-gear",
      "monsoon-gear",
      "monsoon-gear-for-riders",
    ],
  },
  {
    parentSlug: "motorcycle-bags-bike-luggage",
    parentName: "Luggage",
    linkUrl: "/motorcycle-bags-bike-luggage",
    childSlugs: [
      "tank-bags-bikes",
      "tank-bags",
      "tank-bags-for-bike",
      "saddle-bags-bikes",
      "saddle-bags",
      "saddle-bags-for-bikes-panniers",
      "motorcycle-tail-bags",
      "tail-bags",
      "bike-top-box",
      "top-box",
      "crash-bar-bags",
      "crash-bar-bag",
      "frame-bags",
      "thigh-bags",
      "thigh-bag",
      "thigh-pouch",
      "helmet-bags",
      "helmet-bag",
      "hydration-bag",
      "hydration-bags",
      "motorcycle-other-luggage",
      "other-luggage",
    ],
  },
  {
    parentSlug: "motorcycle-helmets",
    parentName: "Helmets",
    linkUrl: "/motorcycle-helmets",
    childSlugs: [
      "full-face-helmets",
      "modular-helmets",
      "off-road-helmets",
      "open-face-helmets",
      "carbon-fibre-helmets",
    ],
  },
  {
    parentSlug: "riding-pants",
    parentName: "Riding Pants",
    linkUrl: "/riding-gear/riding-pants",
    childSlugs: ["motorcycle-riding-jeans", "riding-jeans", "touring-pants"],
  },
  {
    parentSlug: "motorcycle-riding-boots",
    parentName: "Riding Boots",
    linkUrl: "/riding-gear/motorcycle-riding-boots",
    childSlugs: ["short-biking-boots", "sports-riding-shoes", "off-road-riding-boots"],
  },
  {
    parentSlug: "riding-gloves",
    parentName: "Riding Gloves",
    linkUrl: "/riding-gear/riding-gloves",
    childSlugs: ["full-gauntlet-gloves", "semi-gauntlet-gloves", "short-motorbike-gloves"],
  },
  {
    parentSlug: "gadgets",
    parentName: "Gadgets",
    linkUrl: "/gadgets",
    childSlugs: ["bike-phone-holders", "communicators", "bluetooth-intercoms"],
  },
  {
    parentSlug: "bike-auxiliary-lights-filters-flashers",
    parentName: "Auxiliary Lights & Flashers",
    linkUrl: "/motorcycle-accessories-online/bike-auxiliary-lights-filters-flashers",
    childSlugs: [
      "bike-auxiliary-lights",
      "auxiliary-light-filters",
      "bike-auxiliary-light-clamps-mounts",
      "auxiliary-light-wiring-harness-switch",
    ],
  },
];

// Mirrors backend buildCategoryExclusionConditions guardrails for accurate preview labeling
const RIDING_GEAR_GUARD_NAME_RE =
  /\b(helmets?|tail\s*bags?|tank\s*bags?|saddle\s*bags?|thigh\s*bags?|crash\s*bar\s*bags?|frame\s*bags?|helmet\s*bags?|duff(?:le|el)\s*bags?|dry\s*bags?|waterproof\s*pouch(?:es)?|backpacks?|hydration|bladders?|bungees?|cargo\s*nets?|panniers?|side\s*cases?|top\s*box(?:es)?|top\s*cases?|chain\s*(?:lubes?|cleans?|cleaners?|pastes?|wax(?:es)?)|bike\s*cleaners?|mobile\s*(?:holders?|mounts?)|phone\s*(?:mounts?|holders?)|smartphone\s*(?:holders?|mounts?)|handlebar\s*mounts?|bike\s*mounts?|bluetooth|intercoms?|communicators?|smartxonnect|bike\s*cams?|action\s*cams?(?:eras?)?|gopro|insta360|auxiliary\s*lights?|fog\s*lights?|flashers?|bandanas?|buffs?|face\s*coverings?|balaclavas?|towers?|stands?|paddocks?|tyre\s*repairs?|exhausts?|bike\s*(?:rain\s*)?covers?|visor\s*inserts?|pinlocks?|2\s*in\s*1\s*seats?|gel\s*seats?|air\s*seats?|heel\s*plates?|handguards?|key\s*tags?|keychains?|t[-_\s]?shirts?|tees?|hoodies?|sweatshirts?)\b/i;

const NON_RIDING_GEAR_SLUG_SET = new Set([
  "modular-helmets-flip-up-helmets",
  "off-road-helmets-motocross-helmet",
  "full-face-helmet",
  "full-face-helmets",
  "modular-helmets",
  "off-road-helmets",
  "open-face-helmets",
  "half-face-helmets",
  "carbon-fibre-helmets",
  "balaclava",
  "bluetooth-intercoms",
  "communicators",
  "helmet-cleaners",
  "motorcycle-bags-bike-luggage",
  "luggage",
  "bike-luggage",
  "motorcycle-bags",
  "luggage-bags",
  "tank-bags-bikes",
  "tank-bags",
  "tank-bags-for-bike",
  "saddle-bags-bikes",
  "saddle-bags",
  "saddle-bags-for-bikes-panniers",
  "motorcycle-tail-bags",
  "tail-bags",
  "bike-top-box",
  "top-box",
  "crash-bar-bags",
  "crash-bar-bag",
  "frame-bags",
  "thigh-bags",
  "thigh-bag",
  "thigh-pouch",
  "helmet-bags",
  "helmet-bag",
  "hydration-bag",
  "hydration-bags",
  "gadgets",
  "bike-phone-holders",
  "bike-phone-holders-mobile-holder-for-bike",
  "mobile-holder-for-bike",
  "action-cameras",
  "camera-accessories",
  "motorcycle-smart-display",
  "bike-covers",
  "chain-care",
  "motorcycle-care",
  "spares",
  "bike-spares",
  "bike-spare-parts-online",
  "chain-sprocket-kits",
  "iridium-spark-plug",
  "performance-air-filter-bike",
  "brake-pads",
  "exhausts",
  "bike-exhausts",
]);

const HELMET_PARENT_AND_ACC_SLUGS = new Set([
  "motorcycle-helmets",
  "helmets",
  "helmet-accessories",
  "helmet-visors",
  "helmet-accessories-helmet-visors",
]);

function isAutoBlockedOnCategory(
  targetSlug: string,
  productName: string,
  assignedSlugs: Set<string>
): boolean {
  const clean = targetSlug.toLowerCase().trim();
  if (
    clean === "riding-gear" ||
    clean.includes("off-road-motocross") ||
    clean.includes("monsoon-gear")
  ) {
    if (RIDING_GEAR_GUARD_NAME_RE.test(productName)) return true;
    const isMx = clean.includes("off-road-motocross");
    if (!isMx && /\bgoggles?\b/i.test(productName)) return true;
    for (const s of assignedSlugs) {
      if (NON_RIDING_GEAR_SLUG_SET.has(s)) return true;
      if (!isMx && HELMET_PARENT_AND_ACC_SLUGS.has(s)) return true;
    }
    return false;
  }

  if (clean === "motorcycle-bags-bike-luggage") {
    return /\b(helmets?|jackets?|boots?|shoes?|gloves?|pants?|jeans?|trousers?|chain\s*(?:lube|clean|cleaner)|t[-_\s]?shirts?|hoodies?)\b/i.test(
      productName
    );
  }
  if (clean.includes("saddle-bag")) {
    return /\b(tank\s*bag|tankbag|tail\s*bag|tailbag|top\s*case|top\s*box|hydration|bladder)\b/i.test(
      productName
    );
  }
  if (clean.includes("tank-bag")) {
    return /\b(saddle\s*bag|saddlebag|panniers?|tail\s*bag|tailbag|top\s*case|top\s*box|hydration|bladder)\b/i.test(
      productName
    );
  }
  if (clean.includes("tail-bag")) {
    return /\b(tank\s*bag|tankbag|saddle\s*bag|saddlebag|panniers?|top\s*case|top\s*box|hydration|bladder)\b/i.test(
      productName
    );
  }
  return false;
}

function isSlugHiddenByAdmin(targetSlug: string, hiddenSlugs: string[]): boolean {
  const cleanTarget = targetSlug.toLowerCase().trim();
  if (!cleanTarget || hiddenSlugs.length === 0) return false;
  return hiddenSlugs.some(
    (h) =>
      h.toLowerCase().trim() === cleanTarget || areCategorySlugsEquivalent(cleanTarget, h)
  );
}

/**
 * Computes an accurate storefront category visibility breakdown for the Admin product form
 * using primary/additional category assignments, parent category expansion, auto-guardrails,
 * and explicit admin hide overrides (`hiddenCategorySlugs`).
 */
export function computeStorefrontCategoryVisibility({
  productName,
  categoryId,
  categorySlugs,
  hiddenCategorySlugs,
  dbCategories,
}: {
  productName: string;
  categoryId: string;
  categorySlugs: string[];
  hiddenCategorySlugs: string[];
  dbCategories: any[];
}): StorefrontCategoryVisibilityEntry[] {
  const options = buildSelectCategoryOptions(dbCategories);
  const byId = new Map<string, CategoryOption>();
  const bySlug = new Map<string, CategoryOption>();

  for (const opt of options) {
    if (opt.id && !byId.has(opt.id)) byId.set(opt.id, opt);
    const s = opt.slug.toLowerCase().trim();
    if (s && !bySlug.has(s)) bySlug.set(s, opt);
    for (const eq of getEquivalentCategorySlugs(s)) {
      if (!bySlug.has(eq)) bySlug.set(eq, opt);
    }
  }

  const resolveOption = (raw?: string): CategoryOption | undefined => {
    const val = (raw || "").trim();
    if (!val) return undefined;
    return byId.get(val) || bySlug.get(val.toLowerCase());
  };

  const primaryOpt = resolveOption(categoryId);
  const assignedSlugsNormalized = new Set<string>();
  const entriesBySlug = new Map<string, StorefrontCategoryVisibilityEntry>();

  const registerRawSlug = (rawVal: string, source: CategoryVisibilitySource) => {
    const clean = rawVal.trim();
    if (!clean) return;
    const opt = resolveOption(clean);
    const slug = (opt?.slug || clean).toLowerCase().trim();
    if (!slug) return;

    assignedSlugsNormalized.add(slug);
    for (const eq of getEquivalentCategorySlugs(slug)) {
      assignedSlugsNormalized.add(eq);
    }

    const existing = entriesBySlug.get(slug);
    const rank: Record<CategoryVisibilitySource, number> = {
      primary: 3,
      additional: 2,
      parent: 1,
    };
    if (existing && rank[existing.source] >= rank[source]) {
      return;
    }

    entriesBySlug.set(slug, {
      slug,
      name: opt?.name || clean,
      linkUrl: opt?.linkUrl || `/${slug}`,
      source,
      status: "visible",
      reason: "",
    });
  };

  if (categoryId) {
    registerRawSlug(categoryId, "primary");
  }
  for (const slug of categorySlugs) {
    if (!slug) continue;
    const matchesPrimary =
      primaryOpt &&
      (slug.trim() === categoryId.trim() ||
        resolveOption(slug)?.slug === primaryOpt.slug ||
        areCategorySlugsEquivalent(slug, primaryOpt.slug));
    registerRawSlug(slug, matchesPrimary ? "primary" : "additional");
  }

  // Detect parent category pages that also surface this product via backend buildSearchSlugs()
  for (const rule of PARENT_EXPANSION_RULES) {
    const hasMatchingChild = rule.childSlugs.some(
      (child) =>
        assignedSlugsNormalized.has(child) ||
        Array.from(assignedSlugsNormalized).some((a) => areCategorySlugsEquivalent(a, child))
    );
    if (!hasMatchingChild) continue;
    registerRawSlug(rule.parentSlug, "parent");
  }

  // Evaluate final storefront status per reachable category page
  const result: StorefrontCategoryVisibilityEntry[] = [];
  for (const entry of entriesBySlug.values()) {
    const hidden = isSlugHiddenByAdmin(entry.slug, hiddenCategorySlugs);
    const autoBlocked = isAutoBlockedOnCategory(
      entry.slug,
      productName || "",
      assignedSlugsNormalized
    );

    let status: CategoryVisibilityStatus = "visible";
    let reason =
      entry.source === "primary"
        ? "Primary category assignment"
        : entry.source === "additional"
          ? "Attached in Additional Categories"
          : "Included automatically via parent category expansion";

    if (hidden) {
      status = "hidden_by_admin";
      reason = "Hidden on storefront by Admin override";
    } else if (autoBlocked) {
      status = "auto_blocked";
      reason = "Blocked automatically by category guardrail rule";
    }

    result.push({
      ...entry,
      status,
      reason,
    });
  }

  // Sort: visible first, then auto_blocked, then hidden_by_admin (primary -> additional -> parent inside each)
  const statusWeight: Record<CategoryVisibilityStatus, number> = {
    visible: 0,
    hidden_by_admin: 1,
    auto_blocked: 2,
  };
  const sourceWeight: Record<CategoryVisibilitySource, number> = {
    primary: 0,
    additional: 1,
    parent: 2,
  };

  result.sort(
    (a, b) =>
      statusWeight[a.status] - statusWeight[b.status] ||
      sourceWeight[a.source] - sourceWeight[b.source] ||
      a.name.localeCompare(b.name)
  );

  return result;
}
