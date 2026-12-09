import { ProductModel } from "../product/product.model";
import { CategoryModel } from "../category/category.model";
import { getCache, setCache } from "../../core/cache/redis";
import { isProductInStock } from "../../core/search/meilisearch";

const FEED_CACHE_KEY = "google_merchant_feed_v1";
const FACEBOOK_FEED_CACHE_KEY = "facebook_catalog_feed_v1";
const FEED_CACHE_TTL_SECONDS = 1800; // 30 minutes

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

export function resolveGoogleProductCategory(
  product: any,
  categoryMap: Map<string, any>
): string {
  if (typeof product?.googleProductCategory === "string" && product.googleProductCategory.trim()) {
    return product.googleProductCategory.trim();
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
      return String(cat.googleProductCategory).trim();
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
  googleProductCategory: string;
  color?: string;
  size?: string;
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
          "name slug sku description shortDescription basePrice specialPrice stockStatus qty allowBackorders brand images variants categoryId categorySlugs magentoCategories googleProductCategory"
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
      const brand = (product.brand || "Store4Riders").trim();
      const googleProductCategory = resolveGoogleProductCategory(product, categoryMap);

      const productImages = Array.isArray(product.images)
        ? product.images.map((img: any) => (typeof img === "string" ? img : img?.url)).filter(Boolean)
        : [];
      const primaryImage = productImages[0] || "";
      if (!primaryImage) continue;

      const enabledVariants = Array.isArray(product.variants)
        ? product.variants.filter(
            (v: any) =>
              v &&
              v.sku &&
              (v.status !== "disabled" || Number(v.stock) > 0 || product.allowBackorders === true)
          )
        : [];

      if (enabledVariants.length > 0) {
        const groupId = String(product.sku || product._id);
        for (const variant of enabledVariants) {
          const basePrice = Number(variant.price) || Number(product.basePrice) || 0;
          if (basePrice <= 0) continue;

          const specialPrice =
            variant.specialPrice && Number(variant.specialPrice) > 0 && Number(variant.specialPrice) < basePrice
              ? Number(variant.specialPrice)
              : product.specialPrice && Number(product.specialPrice) > 0 && Number(product.specialPrice) < basePrice
              ? Number(product.specialPrice)
              : null;

          const inStock = product.allowBackorders === true || Number(variant.stock) > 0;
          const color = getAttrValue(variant.attributes, ["color", "colour"]);
          const size = getAttrValue(variant.attributes, ["size"]);
          const variantImage = variant.imageUrl || primaryImage;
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
            googleProductCategory,
            color: color || undefined,
            size: size || undefined,
          });
        }
      } else {
        const basePrice = Number(product.basePrice) || 0;
        if (basePrice <= 0) continue;
        const specialPrice =
          product.specialPrice && Number(product.specialPrice) > 0 && Number(product.specialPrice) < basePrice
            ? Number(product.specialPrice)
            : null;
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
          googleProductCategory,
        });
      }
    }

    return items;
  }

  static async generateGoogleMerchantFeed(siteOrigin?: string): Promise<string> {
    const baseUrl = resolveBaseUrl(siteOrigin);

    const cacheKey = `${FEED_CACHE_KEY}_${baseUrl}`;
    if (!process.env.VITEST) {
      try {
        const cached = await getCache(cacheKey);
        if (typeof cached === "string" && cached.startsWith("<?xml")) {
          return cached;
        }
      } catch {
        // Non-blocking cache read
      }
    }

    const items = await this.buildFeedItems(baseUrl);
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
        `      <g:condition>new</g:condition>`,
        `      <g:google_product_category>${escapeXml(item.googleProductCategory)}</g:google_product_category>`,
        ...(item.color ? [`      <g:color>${escapeXml(item.color)}</g:color>`] : []),
        ...(item.size ? [`      <g:size>${escapeXml(item.size)}</g:size>`] : []),
        "    </item>",
      ].join("\n")
    );

    const xml = [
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

    if (!process.env.VITEST) {
      setCache(cacheKey, xml, FEED_CACHE_TTL_SECONDS).catch(() => {});
    }

    return xml;
  }

  static async generateFacebookCatalogCsv(siteOrigin?: string): Promise<string> {
    const baseUrl = resolveBaseUrl(siteOrigin);
    const cacheKey = `${FACEBOOK_FEED_CACHE_KEY}_${baseUrl}`;

    if (!process.env.VITEST) {
      try {
        const cached = await getCache(cacheKey);
        if (typeof cached === "string" && cached.startsWith("id,item_group_id,")) {
          return cached;
        }
      } catch {
        // Non-blocking cache read
      }
    }

    const items = await this.buildFeedItems(baseUrl);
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
        item.color || "",
        item.size || "",
      ]
        .map(escapeCsv)
        .join(",")
    );

    const csv = [header, ...rows].join("\n");

    if (!process.env.VITEST) {
      setCache(cacheKey, csv, FEED_CACHE_TTL_SECONDS).catch(() => {});
    }

    return csv;
  }
}
