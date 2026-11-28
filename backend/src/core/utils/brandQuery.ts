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

function findBrandMetadata(rawBrand: string): BrandMetadataRecord | undefined {
  const lower = decodeBrandValue(rawBrand).toLowerCase();
  if (!lower) return undefined;
  return BRANDS_METADATA.find(
    (m) =>
      m.slug.toLowerCase() === lower ||
      m.name.toLowerCase() === lower ||
      m.aliases.some((a) => a.toLowerCase() === lower)
  );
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
