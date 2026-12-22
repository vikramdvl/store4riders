import { ICategory, IProduct } from "@store4riders/shared-types";
import { buildSearchSlugs } from "../../modules/product/product.category-constants";

export interface HotCategoryRule {
  id: string;
  label: string;
  categorySlugs: string[];
  fallbackPattern?: RegExp;
  explicitAdminHot?: boolean;
}

export interface BrowseGearCategoryPool {
  id: string;
  label: string;
  candidates: IProduct[];
  explicitAdminHot?: boolean;
}

export type BrowseGearProduct = IProduct & {
  displayCategory?: string;
};

// Strict exclusion for helmets, gloves, jackets, and spare consumables in Browse Riding Gear.
const EXCLUDED_CATEGORY_TEXT_REGEX =
  /\b(helmets?|visors?|pinlocks?|balaclavas?|jackets?|gloves?|gauntlets?|exhausts?|silencers?|mufflers?|air\s*filters?|oil\s*filters?|spark\s*plugs?|iridium|brake\s*pads?|oils?\s*&\s*lubes?|spare\s*parts?)\b/i;

const EXCLUDED_SLUG_TOKEN_REGEX =
  /(?:^|[-_/])(helmets?|visors?|pinlocks?|balaclavas?|jackets?|gloves?|gauntlets?|exhausts?|air[-_]?filters?|spark[-_]?plugs?|brake[-_]?pads?)(?:$|[-_/])/i;

const EXCLUDED_SPARES_OR_APPAREL_REGEX =
  /spare\s*part|air\s*filter|spark\s*plug|brake\s*pad|oils?\s*&\s*lubes?|exhaust/i;

const EXCLUDED_SPARES_NAME_REGEX =
  /\b(air\s*filters?|oil\s*filters?|spark\s*plugs?|iridium|exhausts?|silencers?|mufflers?|brake\s*pads?|sprockets?)\b/i;

const HOT_BADGE_REGEX = /\bhot\b/i;

export const CORE_HOT_RIDING_GEAR_CATEGORIES: HotCategoryRule[] = [
  {
    id: "hot-riding-boots",
    label: "RIDING BOOTS",
    categorySlugs: ["motorcycle-riding-boots", "short-biking-boots", "off-road-riding-boots", "riding-boots"],
    fallbackPattern: /\bboots?\b/i,
  },
  {
    id: "hot-riding-pants",
    label: "RIDING PANTS",
    categorySlugs: ["riding-pants", "touring-pants", "motorcycle-riding-jeans", "riding-pant"],
    fallbackPattern: /\b(pants?|trousers?|jeans?)\b/i,
  },
  {
    id: "hot-tail-bags",
    label: "TAIL BAGS",
    categorySlugs: ["motorcycle-tail-bags", "tail-bags", "motorcycle-tail-bag"],
    fallbackPattern: /tail\s*bags?/i,
  },
  {
    id: "hot-armour-guards",
    label: "ARMOUR & GUARDS",
    categorySlugs: ["protectors-armour", "knee-guards-bikers", "knee-guards"],
    fallbackPattern: /\b(knee\s*guards?|armours?|armors?|chest\s*protectors?|back\s*protectors?|hip\s*protectors?)\b/i,
  },
  {
    id: "hot-riding-shoes",
    label: "RIDING SHOES",
    categorySlugs: ["sports-riding-shoes", "riding-shoes"],
    fallbackPattern: /\b(shoes?|sneakers?)\b/i,
  },
  {
    id: "hot-tank-saddle-bags",
    label: "TANK & SADDLE BAGS",
    categorySlugs: ["tank-bags-bikes", "saddle-bags-bikes", "crash-bar-bags", "thigh-bags", "motorcycle-bags-bike-luggage"],
    fallbackPattern: /\b(tank\s*bags?|saddle\s*bags?|panniers?|crash\s*bar\s*bags?|thigh\s*bags?)\b/i,
  },
  {
    id: "hot-hydration-topbox",
    label: "HYDRATION & TOP BOXES",
    categorySlugs: ["hydration-bag", "hydration-bags", "bike-top-box", "motorcycle-other-luggage"],
    fallbackPattern: /\b(hydration|bladders?|backpacks?|top\s*box(?:es)?|top\s*case)\b/i,
  },
  {
    id: "hot-rain-gear",
    label: "RAIN GEAR",
    categorySlugs: ["monsoon-gear-for-riders", "monsoon-gear", "rain-gear"],
    fallbackPattern: /\b(rain|monsoon|waterproof\s*suit|rain\s*suit|rain\s*cover)\b/i,
  },
  {
    id: "hot-riding-accessories",
    label: "ACCESSORIES",
    categorySlugs: ["bike-phone-holders", "communicators", "bluetooth-intercoms", "action-cameras", "bike-auxiliary-lights", "chain-care", "rally-tower"],
    fallbackPattern: /\b(phone\s*holders?|mobile\s*holders?|communicators?|intercoms?|auxiliary\s*lights?|fog\s*lights?|bungee|rally\s*towers?)\b/i,
  },
];

export function isExcludedHotCategory(slug?: string, name?: string): boolean {
  const s = (slug || "").toLowerCase().trim();
  const n = (name || "").toLowerCase().trim();
  return (
    EXCLUDED_SLUG_TOKEN_REGEX.test(s) ||
    EXCLUDED_CATEGORY_TEXT_REGEX.test(s.replace(/-/g, " ")) ||
    EXCLUDED_CATEGORY_TEXT_REGEX.test(n)
  );
}

export function isExcludedBrowseProduct(product: {
  name?: string;
  slug?: string;
  magentoCategories?: string;
  categorySlugs?: string[];
  images?: Array<{ url?: string }>;
}): boolean {
  const imageUrl = product?.images?.[0]?.url;
  if (!imageUrl || !String(imageUrl).trim()) return true;

  const catStr = (product.magentoCategories || "").toLowerCase();
  const nameStr = (product.name || "").toLowerCase();
  const slugStr = (product.slug || "").toLowerCase();
  const slugs = Array.isArray(product.categorySlugs)
    ? product.categorySlugs.map((s) => String(s || "").toLowerCase())
    : [];

  if (
    EXCLUDED_SPARES_OR_APPAREL_REGEX.test(catStr) ||
    EXCLUDED_SPARES_NAME_REGEX.test(nameStr) ||
    EXCLUDED_SLUG_TOKEN_REGEX.test(slugStr)
  ) {
    return true;
  }

  if (
    EXCLUDED_CATEGORY_TEXT_REGEX.test(catStr) ||
    EXCLUDED_CATEGORY_TEXT_REGEX.test(nameStr) ||
    slugs.some((cs) => EXCLUDED_SLUG_TOKEN_REGEX.test(cs))
  ) {
    return true;
  }

  return false;
}

function collectDescendantIdsAndSlugs(
  rootCat: ICategory,
  allCategories: ICategory[],
  allowExcludedCategories: boolean = false
): string[] {
  const tokens = new Set<string>();
  const queue: ICategory[] = [rootCat];
  const visitedIds = new Set<string>();

  while (queue.length > 0) {
    const current = queue.shift()!;
    const currentId = String(current._id || "");
    const currentSlug = (current.slug || "").toLowerCase().trim();

    if (currentId && visitedIds.has(currentId)) continue;
    if (currentId) visitedIds.add(currentId);

    if (currentId) tokens.add(currentId);
    if (currentSlug) {
      tokens.add(currentSlug);
      for (const expanded of buildSearchSlugs(currentSlug)) {
        tokens.add(expanded);
      }
    }

    for (const child of allCategories) {
      if ((child as any).isDeleted || child.includeInMenu === false) continue;
      if (!allowExcludedCategories && isExcludedHotCategory(child.slug, child.name)) continue;
      const pid = (child.parentId || "").trim().toLowerCase();
      if (
        pid &&
        ((currentId && pid === currentId.toLowerCase()) ||
          (currentSlug && pid === currentSlug))
      ) {
        queue.push(child);
      }
    }
  }

  return Array.from(tokens).filter(Boolean);
}

/**
 * Resolves ordered hot riding gear category rules:
 * 1) Active DB categories with an explicit Admin "HOT" badge (respected for any category)
 * 2) Core non-helmet/glove/jacket fallback hot categories not already covered
 */
export function buildBrowseGearCategoryDescriptors(allCategories: ICategory[]): HotCategoryRule[] {
  const descriptors: HotCategoryRule[] = [];
  const adminCoveredSlugs = new Set<string>();

  const hotDbCategories = (allCategories || []).filter((cat) => {
    if (!cat || (cat as any).isDeleted || cat.includeInMenu === false) return false;
    const badge = String(cat.badge || "").trim();
    return HOT_BADGE_REGEX.test(badge);
  });

  for (const cat of hotDbCategories) {
    const slugs = collectDescendantIdsAndSlugs(cat, allCategories, true);
    if (slugs.length === 0) continue;

    slugs.forEach((s) => adminCoveredSlugs.add(s));
    const displayLabel = (cat.menuLabel || cat.name || cat.slug || "RIDING GEAR")
      .trim()
      .toUpperCase();

    descriptors.push({
      id: `db-hot-${cat.slug || String(cat._id)}`,
      label: displayLabel,
      categorySlugs: slugs,
      explicitAdminHot: true,
    });
  }

  for (const coreRule of CORE_HOT_RIDING_GEAR_CATEGORIES) {
    const expandedSlugs = Array.from(
      new Set(coreRule.categorySlugs.flatMap((s) => [s, ...buildSearchSlugs(s)]))
    );
    const alreadyCovered = expandedSlugs.some((s) => adminCoveredSlugs.has(s));
    if (alreadyCovered) continue;

    descriptors.push({
      ...coreRule,
      categorySlugs: expandedSlugs,
      explicitAdminHot: false,
    });
  }

  return descriptors;
}

/**
 * Builds base MongoDB query requiring published, visible, priced, in-stock, imaged products.
 * When `excludeDefaultGear` is true (non-Admin-HOT fallback buckets), excludes helmets, gloves, jackets, and spares.
 */
export function buildEligibleBrowseGearFilter(excludeDefaultGear: boolean = true): Record<string, unknown> {
  const andConditions: Record<string, unknown>[] = [
    {
      $or: [
        { basePrice: { $gt: 0 } },
        { specialPrice: { $gt: 0 } },
        { "variants.price": { $gt: 0 } },
      ],
    },
    {
      $or: [
        { allowBackorders: true },
        { "variants.stock": { $gt: 0 } },
        {
          $and: [
            { "variants.0": { $exists: false } },
            { stockStatus: { $ne: 0 } },
            { qty: { $gt: 0 } },
          ],
        },
      ],
    },
    {
      images: { $elemMatch: { url: { $exists: true, $nin: ["", null] } } },
    },
  ];

  if (excludeDefaultGear) {
    andConditions.push(
      { name: { $not: EXCLUDED_CATEGORY_TEXT_REGEX } },
      { magentoCategories: { $not: EXCLUDED_CATEGORY_TEXT_REGEX } },
      { slug: { $not: EXCLUDED_SLUG_TOKEN_REGEX } }
    );
  }

  return {
    status: { $nin: ["draft", "archived"] },
    visibility: { $nin: ["1", "Not Visible Individually"] },
    $and: andConditions,
  };
}

/**
 * Builds the MongoDB query for a single hot riding-gear category bucket.
 */
export function buildCategoryPoolFilter(rule: HotCategoryRule): Record<string, unknown> {
  const base = buildEligibleBrowseGearFilter(!rule.explicitAdminHot);
  const baseAnd = Array.isArray(base.$and) ? [...base.$and] : [];

  const categoryOr: Record<string, unknown>[] = [];
  if (rule.categorySlugs.length > 0) {
    categoryOr.push({ categorySlugs: { $in: rule.categorySlugs } });
    categoryOr.push({ categoryId: { $in: rule.categorySlugs } });
  }
  if (rule.fallbackPattern) {
    categoryOr.push({ magentoCategories: rule.fallbackPattern });
    categoryOr.push({ name: rule.fallbackPattern });
  }

  if (categoryOr.length > 0) {
    baseAnd.push({ $or: categoryOr });
  }

  return {
    ...base,
    $and: baseAnd,
  };
}

export function hasValidBrowseProductImage(product: { images?: Array<{ url?: string }> }): boolean {
  const imageUrl = product?.images?.[0]?.url;
  return Boolean(imageUrl && String(imageUrl).trim());
}

/**
 * Picks 1 random eligible product from each hot category pool without repeats.
 * Fills remaining slots randomly from populated pools if fewer than `limit` categories match.
 */
export function pickRandomPerCategory(
  pools: BrowseGearCategoryPool[],
  limit: number = 8,
  excludeIds: string[] = [],
  excludeSlugs: string[] = [],
  rng: () => number = Math.random
): BrowseGearProduct[] {
  const excludedIdSet = new Set(excludeIds.map((id) => String(id).trim()).filter(Boolean));
  const excludedSlugSet = new Set(excludeSlugs.map((s) => s.toLowerCase().trim()).filter(Boolean));
  const usedKeys = new Set<string>();
  const picked: BrowseGearProduct[] = [];

  const isAvailable = (p: IProduct, explicitAdminHot?: boolean): boolean => {
    const idStr = p._id ? String(p._id).trim() : "";
    const slugStr = p.slug ? String(p.slug).toLowerCase().trim() : "";
    if (idStr && (excludedIdSet.has(idStr) || usedKeys.has(`id:${idStr}`))) return false;
    if (slugStr && (excludedSlugSet.has(slugStr) || usedKeys.has(`slug:${slugStr}`))) return false;
    return explicitAdminHot ? hasValidBrowseProductImage(p) : !isExcludedBrowseProduct(p);
  };

  const markUsed = (p: IProduct) => {
    if (p._id) usedKeys.add(`id:${String(p._id).trim()}`);
    if (p.slug) usedKeys.add(`slug:${String(p.slug).toLowerCase().trim()}`);
  };

  // Pass 1: 1 random product from each distinct hot category
  for (const pool of pools) {
    if (picked.length >= limit) break;
    const available = (pool.candidates || []).filter((c) => isAvailable(c, pool.explicitAdminHot));
    if (available.length === 0) continue;

    const randIdx = Math.min(available.length - 1, Math.floor(rng() * available.length));
    const chosen = available[randIdx];
    markUsed(chosen);
    picked.push({
      ...chosen,
      displayCategory: pool.label,
    });
  }

  // Pass 2: if fewer than `limit` unique categories had stock, backfill randomly without duplicates
  if (picked.length < limit) {
    const remaining: Array<{ candidate: IProduct; label: string; explicitAdminHot?: boolean }> = [];
    for (const pool of pools) {
      for (const candidate of pool.candidates || []) {
        if (isAvailable(candidate, pool.explicitAdminHot)) {
          remaining.push({ candidate, label: pool.label, explicitAdminHot: pool.explicitAdminHot });
        }
      }
    }

    while (picked.length < limit && remaining.length > 0) {
      const randIdx = Math.min(remaining.length - 1, Math.floor(rng() * remaining.length));
      const { candidate, label, explicitAdminHot } = remaining.splice(randIdx, 1)[0];
      if (!isAvailable(candidate, explicitAdminHot)) continue;
      markUsed(candidate);
      picked.push({
        ...candidate,
        displayCategory: label,
      });
    }
  }

  return picked;
}
