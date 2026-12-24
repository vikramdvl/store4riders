import { ProductModel } from "../product/product.model";
import { CategoryModel } from "../category/category.model";
import { getCache, setCache } from "../../core/cache/redis";
import { isProductInStock } from "../../core/search/meilisearch";
import { resolveActiveSpecialPrice, normalizeLegacyMediaUrl } from "@store4riders/shared-utils";

const FEED_CACHE_KEY = "google_merchant_feed_v2";
const FACEBOOK_FEED_CACHE_KEY = "facebook_catalog_feed_v2";
const FEED_CACHE_TTL_SECONDS = 1800; // 30 minutes fresh
const FEED_STALE_TTL_SECONDS = 86400; // 24 hours stale-while-revalidate safety window

interface FeedCacheEntry {
  value: string;
  freshUntil: number;
  staleUntil: number;
}

const memoryFeedCache = new Map<string, FeedCacheEntry>();
const inFlightFeedJobs = new Map<string, Promise<string>>();
const inFlightFeedItems = new Map<string, Promise<NormalizedFeedItem[]>>();

const DEFAULT_GOOGLE_TAXONOMY_RULES: Array<{ match: RegExp; category: string }> = [
  {
    match: /helmet|headgear|visor|pinlock|balaclava/i,
    category:
      "Vehicles & Parts > Vehicle Parts & Accessories > Motor Vehicle Parts > Protective Gear > Motorcycle Helmets",
  },
  {
    match: /jacket|suit/i,
    category: "Apparel & Accessories > Clothing > Outerwear > Coats & Jackets",
  },
  {
    match: /pant|trouser|jean/i,
    category: "Apparel & Accessories > Clothing > Pants",
  },
  {
    match: /glove/i,
    category: "Apparel & Accessories > Clothing Accessories > Gloves & Mittens",
  },
  {
    match: /boot|shoe|footwear/i,
    category: "Apparel & Accessories > Shoes",
  },
  {
    match: /bag|luggage|pannier|backpack|top-box|topbox|duffel/i,
    category: "Luggage & Bags > Backpacks",
  },
  {
    match: /armour|armor|protector|guard/i,
    category:
      "Vehicles & Parts > Vehicle Parts & Accessories > Motor Vehicle Parts > Protective Gear",
  },
  {
    match: /intercom|bluetooth|communicator|gadget|mount|holder|charger/i,
    category: "Electronics > Communications > Telephony",
  },
];

const FALLBACK_GOOGLE_TAXONOMY =
  "Vehicles & Parts > Vehicle Parts & Accessories > Motor Vehicle Parts > Protective Gear";

export function escapeXml(value: unknown): string {
  return String(value ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function escapeCsv(value: unknown): string {
  const str = String(value ?? "");
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function stripHtmlToText(input?: string | null): string {
  if (!input) return "";
  return input
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, " ")
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeGoogleProductCategory(raw: string): string {
  const trimmed = raw.trim();
  if (/^\d+$/.test(trimmed)) return trimmed;
  const withoutIdPrefix = trimmed.replace(/^\d+\s*(?:>|[-–—:])\s*/, "");
  return withoutIdPrefix.replace(/\s*>\s*/g, " > ").trim();
}

export function resolveGoogleProductCategory(
  product: any,
  categoryMap: Map<string, any>
): string {
  if (typeof product?.googleProductCategory === "string" && product.googleProductCategory.trim()) {
    return normalizeGoogleProductCategory(product.googleProductCategory);
  }

  const candidateKeys: string[] = [];
  if (product?.categoryId) candidateKeys.push(String(product.categoryId));
  if (Array.isArray(product?.categorySlugs)) {
    for (const slug of product.categorySlugs) {
      if (slug) candidateKeys.push(String(slug));
    }
  }

  for (const key of candidateKeys) {
    const cat = categoryMap.get(key);
    if (cat?.googleProductCategory && String(cat.googleProductCategory).trim()) {
      return normalizeGoogleProductCategory(String(cat.googleProductCategory));
    }
  }

  const hintText = [
    ...(Array.isArray(product?.categorySlugs) ? product.categorySlugs : []),
    product?.magentoCategories || "",
    product?.name || "",
  ].join(" ");

  for (const rule of DEFAULT_GOOGLE_TAXONOMY_RULES) {
    if (rule.match.test(hintText)) {
      return rule.category;
    }
  }

  return FALLBACK_GOOGLE_TAXONOMY;
}

function formatInrPrice(amount: number): string {
  const num = Number(amount);
  const safe = Number.isFinite(num) && num > 0 ? num : 0;
  return `${safe.toFixed(2)} INR`;
}

function getAttrValue(attrs: any, keys: string[]): string {
  if (!attrs) return "";
  const obj = attrs instanceof Map ? Object.fromEntries(attrs) : attrs;
  for (const k of keys) {
    const val = obj?.[k];
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return "";
}

interface NormalizedFeedItem {
  id: string;
  itemGroupId?: string;
  title: string;
  description: string;
  link: string;
  imageLink: string;
  additionalImageLinks: string[];
  inStock: boolean;
  basePrice: number;
  specialPrice: number | null;
  brand: string;
  mpn: string;
  gtin?: string;
  identifierExists: boolean;
  googleProductCategory: string;
  gender?: "male" | "female" | "unisex";
  ageGroup?: "adult";
  color?: string;
  size?: string;
}

function resolveFeedGender(rawGender?: string | null): "male" | "female" | "unisex" {
  const normalized = String(rawGender ?? "").trim().toLowerCase();
  if (!normalized || normalized.includes("unisex")) return "unisex";
  const hasFemale = /\b(female|women|woman|ladies|girl)\b/.test(normalized);
  const hasMale = /\b(male|men|man|boys)\b/.test(normalized);
  if (hasFemale && !hasMale) return "female";
  if (hasMale && !hasFemale) return "male";
  return "unisex";
}

function isApparelCategory(googleProductCategory: string): boolean {
  return googleProductCategory.startsWith("Apparel & Accessories");
}

function resolveBaseUrl(siteOrigin?: string): string {
  return (
    siteOrigin ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    "https://www.store4riders.com"
  ).replace(/\/+$/, "");
}

export class FeedService {
  private static async buildFeedItems(baseUrl: string): Promise<NormalizedFeedItem[]> {
    const [categories, products] = await Promise.all([
      CategoryModel.find({ isDeleted: { $ne: true } })
        .select("_id slug name googleProductCategory")
        .lean()
        .exec(),
      ProductModel.find({
        status: { $nin: ["draft", "archived"] },
        visibility: { $nin: ["1", "Not Visible Individually"] },
      })
        .select(
          "name slug sku description shortDescription basePrice specialPrice specialPriceFromDate specialPriceToDate stockStatus qty allowBackorders brand gender images variants categoryId categorySlugs magentoCategories googleProductCategory"
        )
        .lean()
        .exec(),
    ]);

    const categoryMap = new Map<string, any>();
    for (const cat of categories as any[]) {
      if (cat._id) categoryMap.set(String(cat._id), cat);
      if (cat.slug) categoryMap.set(String(cat.slug), cat);
    }

    const items: NormalizedFeedItem[] = [];

    for (const product of products as any[]) {
      if (!product?.slug || !product?.name) continue;
      const productUrl = `${baseUrl}/${String(product.slug).replace(/^\/+/, "")}`;
      const rawDesc = stripHtmlToText(product.shortDescription || product.description || product.name);
      const description = rawDesc.slice(0, 4900) || product.name;
      const rawBrand =
        typeof product.brand === "object" && product.brand !== null
          ? product.brand.name
          : product.brand;
      const brand = String(rawBrand || "Store4Riders").trim();
      const googleProductCategory = resolveGoogleProductCategory(product, categoryMap);
      const isApparel = isApparelCategory(googleProductCategory);
      const hasExplicitGender = typeof product.gender === "string" && product.gender.trim().length > 0;
      const resolvedGender = isApparel || hasExplicitGender ? resolveFeedGender(product.gender) : undefined;
      const resolvedAgeGroup = isApparel ? ("adult" as const) : undefined;
      const productGtin = String(product.gtin || product.ean || product.upc || "").trim() || undefined;

      const productImages = Array.isArray(product.images)
        ? product.images
            .map((img: any) =>
              normalizeLegacyMediaUrl(typeof img === "string" ? img : img?.url)
            )
            .filter(Boolean)
        : [];
      const primaryImage = productImages[0] || "";
      if (!primaryImage) continue;

      const enabledVariants = Array.isArray(product.variants)
        ? product.variants
            .filter(
              (v: any) =>
                v &&
                v.sku &&
                (v.status !== "disabled" || Number(v.stock) > 0 || product.allowBackorders === true)
            )
            // Always emit in-stock variants first so Meta Commerce Manager defaults the
            // collapsed product row to an Eligible in-stock variant (matching OG tags).
            .sort((a: any, b: any) => {
              const aIn = product.allowBackorders === true || Number(a.stock) > 0 ? 1 : 0;
              const bIn = product.allowBackorders === true || Number(b.stock) > 0 ? 1 : 0;
              return bIn - aIn;
            })
        : [];

      if (enabledVariants.length > 0) {
        const groupId = String(product.sku || product._id);
        for (const variant of enabledVariants) {
          const basePrice = Number(variant.price) || Number(product.basePrice) || 0;
          if (basePrice <= 0) continue;

          const parentDates = {
            specialPriceFromDate: product.specialPriceFromDate,
            specialPriceToDate: product.specialPriceToDate,
          };
          const activeVariantSpecial = resolveActiveSpecialPrice(
            {
              basePrice,
              specialPrice: variant.specialPrice,
              specialPriceFromDate: variant.specialPriceFromDate,
              specialPriceToDate: variant.specialPriceToDate,
            },
            undefined,
            parentDates
          );
          const activeRootSpecial = resolveActiveSpecialPrice({
            basePrice,
            specialPrice: product.specialPrice,
            ...parentDates,
          });
          const specialPrice = activeVariantSpecial ?? activeRootSpecial ?? null;

          const inStock = product.allowBackorders === true || Number(variant.stock) > 0;
          const color = getAttrValue(variant.attributes, ["color", "colour"]);
          const size = getAttrValue(variant.attributes, ["size"]);
          const variantImage = normalizeLegacyMediaUrl(variant.imageUrl) || primaryImage;
          const variantTitleParts = [product.name, color, size].filter(Boolean);

          items.push({
            id: String(variant.sku),
            itemGroupId: groupId,
            title: variantTitleParts.join(" - "),
            description,
            link: productUrl,
            imageLink: variantImage,
            additionalImageLinks: productImages.filter((url: string) => url !== variantImage).slice(0, 9),
            inStock,
            basePrice,
            specialPrice,
            brand,
            mpn: String(variant.sku),
            gtin: productGtin,
            identifierExists: Boolean(productGtin),
            googleProductCategory,
            gender: resolvedGender,
            ageGroup: resolvedAgeGroup,
            color: color || undefined,
            size: size || undefined,
          });
        }
      } else {
        const basePrice = Number(product.basePrice) || 0;
        if (basePrice <= 0) continue;
        const specialPrice =
          resolveActiveSpecialPrice({
            basePrice,
            specialPrice: product.specialPrice,
            specialPriceFromDate: product.specialPriceFromDate,
            specialPriceToDate: product.specialPriceToDate,
          }) ?? null;
        const inStock = isProductInStock(product);
        const sku = String(product.sku || product._id);

        items.push({
          id: sku,
          title: String(product.name),
          description,
          link: productUrl,
          imageLink: primaryImage,
          additionalImageLinks: productImages.slice(1, 10),
          inStock,
          basePrice,
          specialPrice,
          brand,
          mpn: sku,
          gtin: productGtin,
          identifierExists: Boolean(productGtin),
          googleProductCategory,
          gender: resolvedGender,
          ageGroup: resolvedAgeGroup,
        });
      }
    }

    return items;
  }

  private static async getSharedFeedItems(baseUrl: string): Promise<NormalizedFeedItem[]> {
    if (process.env.VITEST) {
      return this.buildFeedItems(baseUrl);
    }
    const existing = inFlightFeedItems.get(baseUrl);
    if (existing) return existing;
    const job = this.buildFeedItems(baseUrl).finally(() => {
      inFlightFeedItems.delete(baseUrl);
    });
    inFlightFeedItems.set(baseUrl, job);
    return job;
  }

  private static async resolveCachedFeed(
    cacheKey: string,
    validator: (value: unknown) => value is string,
    builder: () => Promise<string>
  ): Promise<string> {
    if (process.env.VITEST) {
      return builder();
    }

    const now = Date.now();
    const mem = memoryFeedCache.get(cacheKey);
    if (mem && validator(mem.value)) {
      if (now < mem.freshUntil) {
        return mem.value;
      }
      if (now < mem.staleUntil) {
        // Stale-while-revalidate: serve immediately and refresh once in background
        if (!inFlightFeedJobs.has(cacheKey)) {
          const refresh = this.runSingleFlightFeedBuild(cacheKey, builder).catch(() => mem.value);
          void refresh;
        }
        return mem.value;
      }
    }

    try {
      const cached = await getCache(cacheKey);
      if (validator(cached)) {
        memoryFeedCache.set(cacheKey, {
          value: cached,
          freshUntil: now + FEED_CACHE_TTL_SECONDS * 1000,
          staleUntil: now + FEED_STALE_TTL_SECONDS * 1000,
        });
        return cached;
      }
    } catch {
      // Non-blocking cache read
    }

    return this.runSingleFlightFeedBuild(cacheKey, builder);
  }

  private static async runSingleFlightFeedBuild(
    cacheKey: string,
    builder: () => Promise<string>
  ): Promise<string> {
    const existing = inFlightFeedJobs.get(cacheKey);
    if (existing) return existing;

    const job = builder()
      .then((value) => {
        const now = Date.now();
        memoryFeedCache.set(cacheKey, {
          value,
          freshUntil: now + FEED_CACHE_TTL_SECONDS * 1000,
          staleUntil: now + FEED_STALE_TTL_SECONDS * 1000,
        });
        setCache(cacheKey, value, FEED_CACHE_TTL_SECONDS).catch(() => {});
        return value;
      })
      .finally(() => {
        inFlightFeedJobs.delete(cacheKey);
      });

    inFlightFeedJobs.set(cacheKey, job);
    return job;
  }

  static async generateGoogleMerchantFeed(siteOrigin?: string): Promise<string> {
    const baseUrl = resolveBaseUrl(siteOrigin);
    const cacheKey = `${FEED_CACHE_KEY}_${baseUrl}`;

    return this.resolveCachedFeed(
      cacheKey,
      (v): v is string => typeof v === "string" && v.startsWith("<?xml"),
      async () => {
        const items = await this.getSharedFeedItems(baseUrl);
        const itemsXml = items.map((item) =>
          [
            "    <item>",
            `      <g:id>${escapeXml(item.id)}</g:id>`,
            ...(item.itemGroupId ? [`      <g:item_group_id>${escapeXml(item.itemGroupId)}</g:item_group_id>`] : []),
            `      <g:title>${escapeXml(item.title.slice(0, 150))}</g:title>`,
            `      <g:description>${escapeXml(item.description)}</g:description>`,
            `      <g:link>${escapeXml(item.link)}</g:link>`,
            `      <g:image_link>${escapeXml(item.imageLink)}</g:image_link>`,
            ...item.additionalImageLinks.map(
              (url) => `      <g:additional_image_link>${escapeXml(url)}</g:additional_image_link>`
            ),
            `      <g:availability>${item.inStock ? "in_stock" : "out_of_stock"}</g:availability>`,
            `      <g:price>${escapeXml(formatInrPrice(item.basePrice))}</g:price>`,
            ...(item.specialPrice
              ? [`      <g:sale_price>${escapeXml(formatInrPrice(item.specialPrice))}</g:sale_price>`]
              : []),
            `      <g:brand>${escapeXml(item.brand)}</g:brand>`,
            `      <g:mpn>${escapeXml(item.mpn)}</g:mpn>`,
            ...(item.gtin ? [`      <g:gtin>${escapeXml(item.gtin)}</g:gtin>`] : []),
            `      <g:identifier_exists>${item.identifierExists ? "true" : "false"}</g:identifier_exists>`,
            `      <g:condition>new</g:condition>`,
            `      <g:google_product_category>${escapeXml(item.googleProductCategory)}</g:google_product_category>`,
            ...(item.gender ? [`      <g:gender>${escapeXml(item.gender)}</g:gender>`] : []),
            ...(item.ageGroup ? [`      <g:age_group>${escapeXml(item.ageGroup)}</g:age_group>`] : []),
            ...(item.color ? [`      <g:color>${escapeXml(item.color)}</g:color>`] : []),
            ...(item.size ? [`      <g:size>${escapeXml(item.size)}</g:size>`] : []),
            "    </item>",
          ].join("\n")
        );

        return [
          '<?xml version="1.0" encoding="UTF-8"?>',
          '<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">',
          "  <channel>",
          "    <title>Store4Riders Product Feed</title>",
          `    <link>${escapeXml(baseUrl)}</link>`,
          "    <description>Certified motorcycle riding gear, helmets, jackets, boots, gloves &amp; accessories.</description>",
          ...itemsXml,
          "  </channel>",
          "</rss>",
        ].join("\n");
      }
    );
  }

  static async generateFacebookCatalogCsv(siteOrigin?: string): Promise<string> {
    const baseUrl = resolveBaseUrl(siteOrigin);
    const cacheKey = `${FACEBOOK_FEED_CACHE_KEY}_${baseUrl}`;

    return this.resolveCachedFeed(
      cacheKey,
      (v): v is string => typeof v === "string" && v.startsWith("id,item_group_id,"),
      async () => {
        const items = await this.getSharedFeedItems(baseUrl);
        const header = [
          "id",
          "item_group_id",
          "title",
          "description",
          "availability",
          "condition",
          "price",
          "sale_price",
          "link",
          "image_link",
          "additional_image_link",
          "brand",
          "mpn",
          "google_product_category",
          "gender",
          "age_group",
          "color",
          "size",
        ].join(",");

        const rows = items.map((item) =>
          [
            item.id,
            item.itemGroupId || "",
            item.title.slice(0, 200),
            item.description,
            item.inStock ? "in stock" : "out of stock",
            "new",
            formatInrPrice(item.basePrice),
            item.specialPrice ? formatInrPrice(item.specialPrice) : "",
            item.link,
            item.imageLink,
            item.additionalImageLinks.join(","),
            item.brand,
            item.mpn,
            item.googleProductCategory,
            item.gender || "",
            item.ageGroup || "",
            item.color || "",
            item.size || "",
          ]
            .map(escapeCsv)
            .join(",")
        );

        return [header, ...rows].join("\n");
      }
    );
  }
}
