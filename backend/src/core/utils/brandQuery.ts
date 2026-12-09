/**
 * @fileoverview Brand Query Matching Utility
 *
 * Normalizes brand slugs, aliases, and names so `/brands/<slug>` and `?brand=<slug>`
 * reliably match products whether `product.brand` stores a short brand code (e.g. "LS2")
 * or a full display name (e.g. "LS2 Helmets").
 *
 * @module core/utils/brandQuery
 */
import { BRANDS_METADATA, BrandMetadataRecord } from "../../modules/brand/data/brands-metadata";

const BRAND_URL_SUFFIX_REGEX =
  /-(?:riding-gears?|gears?|helmets?|adventure-boots-india|motorcycle-boots|boots|shoes|protectors?|chain-sprocket-kits|spark-plugs|bike-air-filter|air-filter|performance-parts|brake-pads|exhausts?|lights|for-bike|india)$/i;

const BRAND_NAME_SUFFIX_REGEX =
  /\s+(?:riding\s+gears?|gears?|helmets?|motorcycle\s+boots|boots|shoes|protectors?|chain\s+sprocket\s+kits|spark\s+plugs|bike\s+air\s+filter|air\s+filter|performance\s+parts|brake\s+pads|exhausts?)$/i;

// Generic 2-letter abbreviations that could collide with English words or model codes in product titles
const EXACT_BRAND_ONLY_ALIASES = new Set(["re"]);

const escapeRegExp = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function decodeBrandValue(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  let decoded = trimmed;
  if (/%[0-9a-f]{2}/i.test(trimmed)) {
    try {
      decoded = decodeURIComponent(trimmed);
    } catch {
      decoded = trimmed;
    }
  }
  return decoded.replace(/&amp;/gi, "&").trim();
}

function normalizeBrandLookupToken(value: string): string {
  return decodeBrandValue(value)
    .toLowerCase()
    .trim();
}

function toBrandSlugCandidate(value: string): string {
  return normalizeBrandLookupToken(value)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function findBrandMetadata(rawBrand: string): BrandMetadataRecord | undefined {
  const lower = decodeBrandValue(rawBrand).toLowerCase();
  if (!lower) return undefined;
  return BRANDS_METADATA.find(
    (m) =>
      m.slug.toLowerCase() === lower ||
      m.name.toLowerCase() === lower ||
      m.aliases.some((a) => a.toLowerCase() === lower)
  );
}

/**
 * Returns deduplicated lowercase slug/name lookup terms for a brand string,
 * expanding across known canonical aliases in BRANDS_METADATA.
 */
export function getBrandLookupTerms(rawBrand: string): string[] {
  const cleanLower = normalizeBrandLookupToken(rawBrand);
  if (!cleanLower) return [];

  const terms = new Set<string>([cleanLower]);
  const slugCand = toBrandSlugCandidate(cleanLower);
  if (slugCand) terms.add(slugCand);

  const meta = findBrandMetadata(cleanLower) || (slugCand ? findBrandMetadata(slugCand) : undefined);
  if (meta) {
    terms.add(meta.slug.toLowerCase().trim());
    terms.add(meta.name.toLowerCase().trim());
    const metaNameSlug = toBrandSlugCandidate(meta.name);
    if (metaNameSlug) terms.add(metaNameSlug);
    for (const alias of meta.aliases) {
      const cleanAlias = alias.toLowerCase().trim();
      if (cleanAlias) terms.add(cleanAlias);
    }
  }

  return Array.from(terms);
}

export interface BrandMatchCandidate {
  _id?: unknown;
  name?: string;
  slug?: string;
  aliases?: string[];
  isDeleted?: boolean;
}

/**
 * Resolves a raw brand string or slug against DB brand records using:
 * 1) Exact active slug or name match
 * 2) Explicit active DB aliases match
 * 3) Static BRANDS_METADATA canonical alias bridge -> active DB record
 * Respects deleted tombstones (`isDeleted: true`) when no active record matches.
 */
export function resolveBrandAliasMatch<T extends BrandMatchCandidate>(
  rawBrand: string,
  brands: T[]
): { match: T | null; isDeleted: boolean } {
  const cleanLower = normalizeBrandLookupToken(rawBrand);
  const slugCand = toBrandSlugCandidate(rawBrand);
  if (!cleanLower && !slugCand) {
    return { match: null, isDeleted: false };
  }

  const activeBrands = brands.filter((b) => !b.isDeleted);
  const deletedBrands = brands.filter((b) => Boolean(b.isDeleted));

  const matchesExact = (b: T, tokenLower: string, tokenSlug: string) => {
    const bSlug = (b.slug || "").toLowerCase().trim();
    const bName = (b.name || "").toLowerCase().trim();
    return Boolean(
      (bSlug && (bSlug === tokenLower || bSlug === tokenSlug)) ||
        (bName && (bName === tokenLower || toBrandSlugCandidate(bName) === tokenSlug))
    );
  };

  const matchesDbAlias = (b: T, tokenLower: string, tokenSlug: string) =>
    Array.isArray(b.aliases) &&
    b.aliases.some((a) => {
      const clean = String(a || "").toLowerCase().trim();
      return Boolean(clean && (clean === tokenLower || clean === tokenSlug));
    });

  // 1. Active exact slug/name match
  const activeExact = activeBrands.find((b) => matchesExact(b, cleanLower, slugCand));
  if (activeExact) return { match: activeExact, isDeleted: false };

  // 2. Active explicit DB alias match
  const activeAlias = activeBrands.find((b) => matchesDbAlias(b, cleanLower, slugCand));
  if (activeAlias) return { match: activeAlias, isDeleted: false };

  // 3. Metadata bridge across active DB records
  const metaTerms = getBrandLookupTerms(rawBrand);
  const activeBridged = activeBrands.find((b) =>
    metaTerms.some((term) => {
      const termSlug = toBrandSlugCandidate(term);
      return matchesExact(b, term, termSlug) || matchesDbAlias(b, term, termSlug);
    })
  );
  if (activeBridged) return { match: activeBridged, isDeleted: false };

  // 4. Check deleted tombstones so deleted brands never resurrect
  const deletedMatched = deletedBrands.some((b) =>
    metaTerms.some((term) => {
      const termSlug = toBrandSlugCandidate(term);
      return matchesExact(b, term, termSlug) || matchesDbAlias(b, term, termSlug);
    })
  );
  if (deletedMatched) return { match: null, isDeleted: true };

  return { match: null, isDeleted: false };
}

function buildBrandRegex(rawBrand: string): RegExp {
  const clean = decodeBrandValue(rawBrand);
  const meta = findBrandMetadata(clean);
  const strippedUrl = clean.replace(BRAND_URL_SUFFIX_REGEX, "");
  const strippedStem = strippedUrl.length >= 2 ? strippedUrl : clean;

  const candidates = new Set<string>([clean, strippedStem]);
  if (meta) {
    candidates.add(meta.name);
    candidates.add(meta.slug);
    for (const alias of meta.aliases) {
      candidates.add(alias);
    }
    const strippedName = meta.name.replace(BRAND_NAME_SUFFIX_REGEX, "").trim();
    if (strippedName.length >= 2) {
      candidates.add(strippedName);
    }
  }

  const brandSourceParts: string[] = [];

  for (const term of candidates) {
    const t = term.trim();
    if (!t) continue;

    const lowerTerm = t.toLowerCase();
    const alnumLen = t.replace(/[^a-z0-9]/gi, "").length;
    const flexible = escapeRegExp(t)
      .replace(/s\b/gi, (m, offset, str) => {
        // Only make trailing plural 's' optional on multi-word/suffix-length terms, never on short codes like TVS
        return offset > 4 && str.slice(Math.max(0, offset - 3), offset) !== "tv" ? "s?" : m;
      })
      .replace(/-/g, "[\\s\\-]")
      .replace(/\s*&\s*/g, "\\s*(?:&|&amp;)\\s*");

    if (EXACT_BRAND_ONLY_ALIASES.has(lowerTerm) || alnumLen <= 1) {
      brandSourceParts.push(`^${flexible}$`);
      continue;
    }

    if (alnumLen <= 5) {
      brandSourceParts.push(`\\b${flexible}\\b`);
      continue;
    }

    brandSourceParts.push(flexible);
  }

  const brandSource = brandSourceParts.length > 0 ? brandSourceParts.join("|") : escapeRegExp(clean);
  return new RegExp(brandSource, "i");
}

/**
 * Builds the MongoDB `$or` condition matching a single brand query token
 * strictly against authoritative brand fields (`brand` and `attributes.brand`),
 * excluding product titles (`name`) so compatibility mentions (e.g. "for Royal Enfield")
 * never pull third-party products into a brand collection.
 */
export function buildBrandFilterCondition(rawBrand: string): Record<string, unknown> {
  const brandRegex = buildBrandRegex(rawBrand);
  return {
    $or: [
      { brand: brandRegex },
      { "attributes.brand": brandRegex },
    ],
  };
}

/**
 * Checks whether a product's authoritative brand field matches a brand filter token
 * (used by aggregations to stay aligned with ProductValidator).
 */
export function matchesBrandFilter(
  rawBrand: string,
  productBrand: string,
  _productName?: string
): boolean {
  if (!rawBrand || !rawBrand.trim()) return false;
  if (!productBrand) return false;
  const brandRegex = buildBrandRegex(rawBrand);
  return brandRegex.test(productBrand);
}
