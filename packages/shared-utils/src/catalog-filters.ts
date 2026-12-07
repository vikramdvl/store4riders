export interface CatalogPriceRange {
  id: string;
  label: string;
  short: string;
  min: number | undefined;
  max: number | undefined;
}

export const CATALOG_PRICE_RANGES: readonly CatalogPriceRange[] = [
  { label: "< ₹3,000", short: "₹0.00 - ₹2,999.99", id: "under-3k", min: undefined, max: 3000 },
  { label: "₹3k – ₹6k", short: "₹3,000.00 - ₹5,999.99", id: "3k-6k", min: 3000, max: 6000 },
  { label: "₹6k – ₹10k", short: "₹6,000.00 - ₹9,999.99", id: "6k-10k", min: 6000, max: 10000 },
  { label: "> ₹10,000", short: "₹10,000.00 and above", id: "above-10k", min: 10000, max: undefined },
];

const JUNK_VARIANT_VALUES = new Set(["standard", "default", "none", "n/a", "na", "-", "--"]);

/**
 * Returns true if a variant attribute value is empty or a known placeholder.
 */
export function isJunkVariantValue(val?: unknown): boolean {
  if (val === null || val === undefined) return true;
  const cleaned = String(val).trim().toLowerCase();
  return !cleaned || JUNK_VARIANT_VALUES.has(cleaned);
}

/**
 * Returns true if a color attribute value is empty, a placeholder, or a pure
 * numeric option ID (e.g. unmapped legacy Magento option IDs like "5588").
 * Pure numbers remain valid for size attributes, so this check is color-specific.
 */
export function isJunkColorValue(val?: unknown): boolean {
  if (isJunkVariantValue(val)) return true;
  const cleaned = String(val).trim();
  return /^\d+$/.test(cleaned);
}

/**
 * Splits Magento/CSV multi-select attribute strings (e.g. `Male"|"Unisex`, `"Touring"|"City"`, `A, B`)
 * into clean, deduplicated tokens without quotes or junk placeholders.
 */
export function splitMultiValueAttribute(raw: unknown): string[] {
  if (raw === null || raw === undefined) return [];
  const rawList = Array.isArray(raw) ? raw : [raw];
  const seen = new Set<string>();
  const result: string[] = [];

  for (const entry of rawList) {
    if (entry === null || entry === undefined) continue;
    const normalized = String(entry)
      .replace(/&quot;/gi, '"')
      .replace(/\\?"\s*\|\s*\\?"/g, "|")
      .replace(/[|;]/g, ",");

    for (const part of normalized.split(",")) {
      const cleaned = part
        .replace(/^[\s"']+|[\s"']+$/g, "")
        .replace(/\s+/g, " ")
        .trim();
      if (!cleaned || isJunkVariantValue(cleaned)) continue;
      const key = cleaned.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        result.push(cleaned);
      }
    }
  }

  return result;
}

const GENDER_CANONICAL_MAP: Record<string, string> = {
  male: "Men",
  man: "Men",
  men: "Men",
  mens: "Men",
  "men's": "Men",
  gent: "Men",
  gents: "Men",
  female: "Women",
  woman: "Women",
  women: "Women",
  womens: "Women",
  "women's": "Women",
  lady: "Women",
  ladies: "Women",
  unisex: "Unisex",
  "uni-sex": "Unisex",
  "uni sex": "Unisex",
  kids: "Kids",
  kid: "Kids",
  child: "Kids",
  children: "Kids",
  youth: "Kids",
  junior: "Kids",
};

const GENDER_QUERY_SYNONYMS: Record<string, readonly string[]> = {
  Men: ["men", "men's", "mens", "male", "man", "gents"],
  Women: ["women", "women's", "womens", "woman", "female", "lady", "ladies"],
  Unisex: ["unisex", "uni-sex", "uni sex"],
  Kids: ["kids", "kid", "child", "children", "youth", "junior"],
};

/**
 * Canonicalizes a single gender token (e.g. "Male" -> "Men", "Female" -> "Women").
 */
export function canonicalizeGenderToken(token: string): string {
  const cleaned = token.replace(/^[\s"']+|[\s"']+$/g, "").trim();
  if (!cleaned) return "";
  return GENDER_CANONICAL_MAP[cleaned.toLowerCase()] || cleaned;
}

/**
 * Extracts clean, canonical, deduplicated gender values from raw DB/CSV values
 * (e.g. `Male"|"Unisex` -> `["Men", "Unisex"]`).
 */
export function extractNormalizedGenders(raw: unknown): string[] {
  const tokens = splitMultiValueAttribute(raw).flatMap((t) => t.split("/"));
  const seen = new Set<string>();
  const result: string[] = [];

  for (const token of tokens) {
    const canonical = canonicalizeGenderToken(token);
    if (!canonical || isJunkVariantValue(canonical)) continue;
    const key = canonical.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(canonical);
    }
  }

  return result;
}

/**
 * Returns all synonymous terms that should match a requested gender filter value in DB queries.
 */
export function getGenderQueryTerms(value: string): string[] {
  const canonical = canonicalizeGenderToken(value);
  if (!canonical) return [];
  const synonyms = GENDER_QUERY_SYNONYMS[canonical];
  if (synonyms) return [...synonyms];
  return [canonical];
}

/**
 * Normalizes a color string for case-insensitive and separator-tolerant matching.
 */
export function normalizeColorCompareKey(color?: unknown): string {
  if (!color) return "";
  return String(color)
    .toLowerCase()
    .replace(/\./g, " ")
    .replace(/\s*\/\s*/g, "/")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Converts a Map or plain attribute object into a plain object safely.
 */
export function toPlainAttributes(attrs: any): Record<string, any> {
  if (!attrs || typeof attrs !== "object") return {};
  return attrs instanceof Map ? Object.fromEntries(attrs) : attrs;
}

/**
 * Extracts the first matching dynamic attribute value from a Map or plain object.
 */
export function extractVariantAttrValue(
  attrs: any,
  keywords: string[],
  excludeKeywords: string[] = ["sizechart", "size_chart"]
): string | undefined {
  const plain = toPlainAttributes(attrs);
  const keys = Object.keys(plain);
  if (keys.length === 0) return undefined;

  const cleanExcludes = excludeKeywords.map((ex) => ex.toLowerCase().replace(/[\s\-_]/g, ""));
  const cleanKeywords = keywords.map((kw) => kw.toLowerCase().replace(/[\s\-_]/g, ""));
  const eligibleKeys = keys.filter((k) => {
    const lowerK = k.toLowerCase().replace(/[\s\-_]/g, "");
    return !cleanExcludes.some((ex) => lowerK.includes(ex));
  });

  // 1. Exact normalized keyword match first (e.g. "color" over "color_code", "size" over "size_unit")
  let matchedKey: string | undefined;
  for (const kw of cleanKeywords) {
    matchedKey = eligibleKeys.find((k) => k.toLowerCase().replace(/[\s\-_]/g, "") === kw);
    if (matchedKey) break;
  }

  // 2. Fallback to substring keyword match
  if (!matchedKey) {
    matchedKey = eligibleKeys.find((k) => {
      const lowerK = k.toLowerCase().replace(/[\s\-_]/g, "");
      return cleanKeywords.some((kw) => lowerK.includes(kw));
    });
  }

  if (!matchedKey) return undefined;
  const raw = plain[matchedKey];
  if (raw === null || raw === undefined) return undefined;
  const str = String(raw).trim();
  return str || undefined;
}

/**
 * Returns true if a variant is purchasable on the storefront.
 */
export function isVariantInStock(product: any, variant: any): boolean {
  if (!variant) return false;
  if (variant.status === "disabled") return false;
  if (product?.allowBackorders) return true;
  return (Number(variant.stock) || 0) > 0;
}

export interface ResolvedProductPricing {
  basePrice: number;
  specialPrice: number | undefined;
  effectivePrice: number;
  hasDiscount: boolean;
  discountPercent: number;
}

/**
 * Single source of truth for resolving product base/special/effective selling price
 * across catalog cards, aggregations, and PDP.
 */
export function resolveProductPricingSummary(product: any): ResolvedProductPricing {
  if (!product) {
    return { basePrice: 0, specialPrice: undefined, effectivePrice: 0, hasDiscount: false, discountPercent: 0 };
  }

  let basePrice = Number(product.basePrice) || 0;
  let specialPrice = Number(product.specialPrice) > 0 ? Number(product.specialPrice) : undefined;

  const variants = Array.isArray(product.variants)
    ? product.variants
    : Array.isArray(product.rawVariants)
      ? product.rawVariants
      : [];

  if (variants.length > 0 && (!basePrice || !specialPrice)) {
    const inStockVariants = variants.filter((v: any) => isVariantInStock(product, v));
    const priceSourceVariants = inStockVariants.length > 0 ? inStockVariants : variants;

    if (!basePrice) {
      const vPrices = priceSourceVariants
        .map((v: any) => (typeof v === "object" ? Number(v.price) || 0 : 0))
        .filter((pr: number) => pr > 0);
      if (vPrices.length > 0) {
        basePrice = Math.min(...vPrices);
      }
    }

    if (!specialPrice) {
      const vSpecials = priceSourceVariants
        .map((v: any) => (typeof v === "object" ? Number(v.specialPrice) || 0 : 0))
        .filter((pr: number) => pr > 0);
      if (vSpecials.length > 0) {
        specialPrice = Math.min(...vSpecials);
      }
    }
  }

  if (!basePrice && product.metaTitle && typeof product.metaTitle === "string") {
    const match = product.metaTitle.match(/(?:rs\.?|inr|₹)\s*([0-9,]+)/i);
    if (match && match[1]) {
      const parsed = parseFloat(match[1].replace(/,/g, ""));
      if (parsed > 0) {
        basePrice = parsed;
      }
    }
  }

  if (!basePrice && specialPrice && specialPrice > 0) {
    basePrice = specialPrice;
    specialPrice = undefined;
  }

  const hasDiscount = Boolean(specialPrice && specialPrice > 0 && basePrice > 0 && specialPrice < basePrice);
  const effectivePrice = hasDiscount ? specialPrice! : basePrice;
  const discountPercent = hasDiscount
    ? Math.round(((basePrice - effectivePrice) / basePrice) * 100)
    : 0;

  return {
    basePrice,
    specialPrice: hasDiscount ? specialPrice : undefined,
    effectivePrice,
    hasDiscount,
    discountPercent,
  };
}

/**
 * Returns all valid selling price candidates for a product (root effective price
 * plus any in-stock variant effective prices).
 */
export function getProductInStockPriceCandidates(product: any): number[] {
  const candidates = new Set<number>();
  const summary = resolveProductPricingSummary(product);
  if (summary.effectivePrice > 0) {
    candidates.add(summary.effectivePrice);
  }

  const rootBase = Number(product?.basePrice) || 0;
  const rootSpecial = Number(product?.specialPrice) > 0 ? Number(product.specialPrice) : 0;
  const hasRootDiscount = rootSpecial > 0 && (rootBase <= 0 || rootSpecial < rootBase);

  const variants = Array.isArray(product?.variants) ? product.variants : [];
  for (const v of variants) {
    if (!v || typeof v !== "object" || !isVariantInStock(product, v)) continue;
    const vBase = Number(v.price) || 0;
    const vSpec = Number(v.specialPrice) || 0;
    let vEff: number;
    if (vSpec > 0 && (vBase <= 0 || vSpec < vBase)) {
      vEff = vSpec;
    } else if (hasRootDiscount && (vBase <= 0 || rootSpecial < vBase)) {
      vEff = rootSpecial;
    } else {
      vEff = vBase;
    }
    if (vEff > 0) {
      candidates.add(vEff);
    }
  }

  return Array.from(candidates);
}

/**
 * Checks whether a product's effective selling price (or an in-stock variant's selling price)
 * matches the given minPrice/maxPrice bounds.
 */
export function doesProductMatchPriceRange(
  product: any,
  minPrice?: number,
  maxPrice?: number
): boolean {
  const hasMin = typeof minPrice === "number" && Number.isFinite(minPrice);
  const hasMax = typeof maxPrice === "number" && Number.isFinite(maxPrice);
  if (!hasMin && !hasMax) return true;

  const prices = getProductInStockPriceCandidates(product);
  if (prices.length === 0) return false;

  return prices.some((price) => {
    if (hasMin && price < minPrice!) return false;
    if (hasMax && price > maxPrice!) return false;
    return true;
  });
}

export interface InStockColorExtraction {
  colors: string[];
  outOfStockVariantColors: Set<string>;
  hasVariantColorData: boolean;
}

/**
 * Extracts strictly in-stock colors for a product across structured variants,
 * configurableVariations, colorImages, and top-level attributes.
 */
export function getInStockProductColors(
  product: any,
  options: { includeOutOfStockFallback?: boolean } = {}
): InStockColorExtraction {
  const result = new Map<string, string>();
  const outOfStockVariantColors = new Set<string>();
  const inStockVariantColors = new Set<string>();
  const allVariantColors = new Set<string>();

  if (!product) {
    return { colors: [], outOfStockVariantColors, hasVariantColorData: false };
  }

  const isProductInStock = product.stockStatus !== 0 || Boolean(product.allowBackorders);
  const variants = Array.isArray(product.variants) ? product.variants : [];
  const hasStructuredVariants = variants.length > 0;

  const addDisplayColor = (rawColor?: string) => {
    if (!rawColor || isJunkColorValue(rawColor)) return;
    const clean = rawColor.trim();
    const key = normalizeColorCompareKey(clean);
    if (key && !result.has(key)) {
      result.set(key, clean);
    }
  };

  if (hasStructuredVariants) {
    for (const v of variants) {
      if (!v || typeof v !== "object") continue;
      const vCol = extractVariantAttrValue(v.attributes, ["color", "colour"]);
      if (!vCol || isJunkColorValue(vCol)) continue;
      const normCol = normalizeColorCompareKey(vCol);
      allVariantColors.add(normCol);
      if (isVariantInStock(product, v)) {
        inStockVariantColors.add(normCol);
        addDisplayColor(vCol);
      }
    }
    for (const normCol of allVariantColors) {
      if (!inStockVariantColors.has(normCol)) {
        outOfStockVariantColors.add(normCol);
      }
    }
  } else if (product.configurableVariations && isProductInStock) {
    const vars = String(product.configurableVariations).split("|");
    for (const variantStr of vars) {
      let varColor = "";
      let varStock: number | null = null;
      for (const attr of variantStr.split(",")) {
        const [k, v] = attr.split("=");
        if (!k || !v) continue;
        const kl = k.trim().toLowerCase();
        const vl = v.trim();
        if (kl === "color" || kl === "colour") varColor = vl;
        else if (kl === "qty" || kl === "quantity" || kl === "stock") {
          const parsed = Number(vl);
          if (Number.isFinite(parsed)) varStock = parsed;
        }
      }
      if (varColor && !isJunkColorValue(varColor)) {
        const normCol = normalizeColorCompareKey(varColor);
        allVariantColors.add(normCol);
        if (product.allowBackorders || varStock === null || varStock > 0) {
          inStockVariantColors.add(normCol);
          addDisplayColor(varColor);
        }
      }
    }
    for (const normCol of allVariantColors) {
      if (!inStockVariantColors.has(normCol)) {
        outOfStockVariantColors.add(normCol);
      }
    }
  }

  // Fallback to colorImages if product is in stock and the color is not explicitly OOS in variants
  if (result.size === 0 && product.colorImages && isProductInStock) {
    const cMap = product.colorImages instanceof Map
      ? Object.fromEntries(product.colorImages)
      : product.colorImages;
    for (const color of Object.keys(cMap || {})) {
      const normCol = normalizeColorCompareKey(color);
      if (normCol && !outOfStockVariantColors.has(normCol)) {
        addDisplayColor(color);
      }
    }
  }

  // Fallback to top-level attributes.color if still empty and in stock
  if (result.size === 0 && product.attributes && isProductInStock) {
    const topCol = extractVariantAttrValue(product.attributes, ["color", "colour"]);
    if (topCol) {
      const normCol = normalizeColorCompareKey(topCol);
      if (normCol && !outOfStockVariantColors.has(normCol)) {
        addDisplayColor(topCol);
      }
    }
  }

  // Optional fallback for completely sold-out cards when caller explicitly requests it
  if (result.size === 0 && options.includeOutOfStockFallback && allVariantColors.size > 0) {
    for (const v of variants) {
      const vCol = extractVariantAttrValue(v?.attributes, ["color", "colour"]);
      if (vCol) addDisplayColor(vCol);
    }
  }

  return {
    colors: Array.from(result.values()),
    outOfStockVariantColors,
    hasVariantColorData: allVariantColors.size > 0,
  };
}

/**
 * Matches a requested filter color (or comma-separated list) against a product's
 * available color options using exact, substring, and token matching.
 */
export function resolveMatchingColorOption(
  candidates: string[],
  requestedColors?: string | string[] | null
): string | undefined {
  if (!candidates || candidates.length === 0 || !requestedColors) return undefined;
  const reqList = Array.isArray(requestedColors)
    ? requestedColors
    : String(requestedColors).split(",").map((c) => c.trim()).filter(Boolean);

  // Check most recently selected filter colors first so newly toggled colors
  // (e.g. "Black/Red,Black/Blue") update multi-color product thumbnails immediately.
  for (const req of [...reqList].reverse()) {
    const normReq = normalizeColorCompareKey(req);
    if (!normReq) continue;

    const exact = candidates.find((c) => normalizeColorCompareKey(c) === normReq);
    if (exact) return exact;

    const partial = candidates.find((c) => {
      const normC = normalizeColorCompareKey(c);
      return normC.includes(normReq) || normReq.includes(normC);
    });
    if (partial) return partial;

    const tokens = normReq.split(/[\/\s-]+/).filter((t) => t.length > 2);
    if (tokens.length > 0) {
      const allTokens = candidates.find((c) => {
        const normC = normalizeColorCompareKey(c);
        return tokens.every((t) => normC.includes(t));
      });
      if (allTokens) return allTokens;
    }
  }

  return undefined;
}

/**
 * Resolves all distinct candidate colors that match any color in a comma-separated
 * or array filter list, preserving filter order and deduplicating by normalized key.
 */
export function resolveAllMatchingColorOptions(
  candidates: string[],
  requestedColors?: string | string[] | null
): string[] {
  if (!candidates || candidates.length === 0 || !requestedColors) return [];
  const reqList = Array.isArray(requestedColors)
    ? requestedColors
    : String(requestedColors).split(",").map((c) => c.trim()).filter(Boolean);

  const matched: string[] = [];
  const seenKeys = new Set<string>();

  for (const req of reqList) {
    const match = resolveMatchingColorOption(candidates, req);
    if (!match) continue;
    const key = normalizeColorCompareKey(match);
    if (key && !seenKeys.has(key)) {
      seenKeys.add(key);
      matched.push(match);
    }
  }

  return matched;
}

/**
 * Builds a canonical PDP URL preserving any active color and/or single size selection.
 */
export function buildProductVariantHref(
  baseSlugOrUrl: string,
  options: { color?: string | null; size?: string | null } = {}
): string {
  const cleanBase = baseSlugOrUrl.startsWith("/") ? baseSlugOrUrl : `/${baseSlugOrUrl}`;
  const [rawPath, rawQuery = ""] = cleanBase.split("?");
  const params = new URLSearchParams(rawQuery);

  if (options.color && options.color.trim()) {
    params.set("color", options.color.trim());
  }
  if (options.size && options.size.trim()) {
    params.set("size", options.size.trim());
  }

  const qs = params.toString();
  return qs ? `${rawPath}?${qs}` : rawPath;
}
