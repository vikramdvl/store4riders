import mongoose from "mongoose";
import { isProductInStock, meiliClient } from "../../core/search/meilisearch";
import { CategoryRepository } from "../category/category.repository";
import {
  resolveFuzzySearchTerms,
  getGearAccessoryExclusion,
  buildSearchAccessoryExclusionConditions,
  buildSearchTermConditions,
  buildSearchTermRegex,
  registerDynamicSearchVocabulary,
} from "../../core/utils/fuzzySearch";
import { resolveSearchTermCategorySlugs } from "../product/product.category-constants";
import { SearchRepository } from "./search.repository";
import { ISearchRedirect, ISearchRedirectCheckResult } from "@store4riders/shared-types";
import { NotFoundError } from "../../core/errors/AppError";
import { getCache, setCache } from "../../core/cache/redis";
import { logger } from "../../core/utils/logger";

import { resolveActiveSpecialPrice, slugify } from "@store4riders/shared-utils";

const TRENDING_SEARCH_CACHE_KEY = "search_trending_v1";
const TRENDING_SEARCH_TTL = 900; // 15 minutes
const SUGGEST_CACHE_TTL = 120; // 2 minutes
const VOCAB_CACHE_KEY = "catalog_search_vocab_v1";
const VOCAB_CACHE_TTL = 3600; // 1 hour
let lastVocabWarmAt = 0;
const PRODUCT_SUGGEST_SELECT =
  "name slug sku brand images image colorImages thumbnail basePrice specialPrice specialPriceFromDate specialPriceToDate variants stockStatus salesCount productType qty allowBackorders categorySlugs categoryId categoryHierarchy displayCategory";

function sanitizeSearchQuery(rawQuery: string): string {
  return (rawQuery || "")
    .replace(/[\0\$\{\}\[\]\<\>\\]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 100);
}

const STOREFRONT_CANONICAL_CATEGORIES = [
  { name: "Motorcycle Helmets", slug: "motorcycle-helmets", url: "/motorcycle-helmets", keywords: ["helmet", "helmets", "headgear", "motorcycle helmet"] },
  { name: "Full Face Helmets", slug: "full-face-helmets", url: "/motorcycle-helmets/full-face-helmets", keywords: ["full face"] },
  { name: "Modular Helmets", slug: "modular-helmets", url: "/motorcycle-helmets/modular-helmets", keywords: ["modular", "flip up"] },
  { name: "Off Road Helmets", slug: "off-road-helmets", url: "/motorcycle-helmets/off-road-helmets", keywords: ["off road helmet", "motocross"] },
  { name: "Open Face Helmets", slug: "open-face-helmets", url: "/motorcycle-helmets/open-face-helmets", keywords: ["open face", "half face"] },
  { name: "Helmet Accessories & Visors", slug: "helmet-accessories", url: "/motorcycle-helmets/helmet-accessories", keywords: ["visor", "visors", "pinlock", "helmet accessories"] },
  { name: "Bluetooth Intercoms", slug: "bluetooth-intercoms", url: "/motorcycle-helmets/bluetooth-intercoms", keywords: ["intercom", "bluetooth", "communicator", "cardo", "sena"] },
  { name: "Balaclava", slug: "balaclava", url: "/motorcycle-helmets/balaclava", keywords: ["balaclava", "buff", "face mask"] },
  { name: "Riding Gear", slug: "riding-gear", url: "/riding-gear", keywords: ["riding gear", "biker gear"] },
  { name: "Riding Jackets", slug: "riding-jackets", url: "/riding-gear/riding-jackets", keywords: ["jacket", "jackets", "riding jacket", "biker jacket"] },
  { name: "Protectors / Armour", slug: "protectors-armour", url: "/riding-gear/riding-jackets/protectors-armour", keywords: ["armour", "armor", "protector", "chest guard"] },
  { name: "Riding Pants", slug: "riding-pants", url: "/riding-gear/riding-pants", keywords: ["pant", "pants", "riding pant", "trouser"] },
  { name: "Riding Jeans", slug: "motorcycle-riding-jeans", url: "/riding-gear/riding-pants/motorcycle-riding-jeans", keywords: ["jeans", "riding jeans"] },
  { name: "Touring Pants", slug: "touring-pants", url: "/riding-gear/riding-pants/touring-pants", keywords: ["touring pant"] },
  { name: "Knee Guards", slug: "knee-guards-bikers", url: "/riding-gear/riding-pants/knee-guards-bikers", keywords: ["knee guard", "knee guards"] },
  { name: "Riding Gloves", slug: "riding-gloves", url: "/riding-gear/riding-gloves", keywords: ["glove", "gloves", "riding glove"] },
  { name: "Full Gauntlet Gloves", slug: "full-gauntlet-gloves", url: "/riding-gear/riding-gloves/full-gauntlet-gloves", keywords: ["full gauntlet"] },
  { name: "Semi Gauntlet Gloves", slug: "semi-gauntlet-gloves", url: "/riding-gear/riding-gloves/semi-gauntlet-gloves", keywords: ["semi gauntlet"] },
  { name: "Short Motorbike Gloves", slug: "short-motorbike-gloves", url: "/riding-gear/riding-gloves/short-motorbike-gloves", keywords: ["short glove"] },
  { name: "Motorcycle Riding Boots", slug: "motorcycle-riding-boots", url: "/riding-gear/motorcycle-riding-boots", keywords: ["boot", "boots", "riding boot", "shoe", "shoes"] },
  { name: "Sports Riding Shoes", slug: "sports-riding-shoes", url: "/riding-gear/motorcycle-riding-boots/sports-riding-shoes", keywords: ["sports shoe", "riding shoe"] },
  { name: "Short Biking Boots", slug: "short-biking-boots", url: "/riding-gear/motorcycle-riding-boots/short-biking-boots", keywords: ["short boot"] },
  { name: "Off Road Boots", slug: "off-road-riding-boots", url: "/riding-gear/motorcycle-riding-boots/off-road-riding-boots", keywords: ["off road boot"] },
  { name: "Luggage & Bags", slug: "motorcycle-bags-bike-luggage", url: "/motorcycle-bags-bike-luggage", keywords: ["luggage", "bag", "bags"] },
  { name: "Tank Bags", slug: "tank-bags-bikes", url: "/motorcycle-bags-bike-luggage/tank-bags-bikes", keywords: ["tank bag", "tankbag"] },
  { name: "Saddle Bags", slug: "saddle-bags-bikes", url: "/motorcycle-bags-bike-luggage/saddle-bags-bikes", keywords: ["saddle bag", "saddlebag", "pannier"] },
  { name: "Motorcycle Tail Bags", slug: "motorcycle-tail-bags", url: "/motorcycle-bags-bike-luggage/motorcycle-tail-bags", keywords: ["tail bag", "tailbag"] },
  { name: "Bike Accessories", slug: "motorcycle-accessories-online", url: "/motorcycle-accessories-online", keywords: ["accessory", "accessories"] },
  { name: "Spares & Parts", slug: "spares", url: "/spares", keywords: ["spare", "spares", "parts", "exhaust", "filter", "spark plug"] },
  { name: "Gadgets", slug: "gadgets", url: "/gadgets", keywords: ["gadget", "gadgets", "phone holder", "mobile mount"] },
];

const DEDICATED_REDIRECT_PREFIXES = [
  "/brands",
  "/search",
  "/products",
  "/guides",
  "/blog",
  "/sale",
  "/cart",
  "/checkout",
  "/contact",
  "/about-us",
  "/terms",
  "/privacy",
  "/shipping",
  "/returns",
];

export class SearchService {
  /**
   * Validates that a SearchRedirect rule's target URL actually resolves to a live
   * storefront route, category, product, or active URL redirect — preventing dead
   * legacy Magento `.html` search redirects from sending shoppers to a 404 page.
   */
  private static async resolveValidatedRedirect(cleanQuery: string): Promise<ISearchRedirect | null> {
    const match = await SearchRepository.findMatchingRedirect(cleanQuery);
    if (!match || !match.redirectUrl) return null;

    const rawUrl = match.redirectUrl.trim();
    if (/^https?:\/\//i.test(rawUrl)) return match;

    const normalizedPath = `/${rawUrl.replace(/^\/+/, "")}`.split("?")[0].split("#")[0];
    const lowerPath = normalizedPath.toLowerCase();

    if (
      lowerPath === "/" ||
      DEDICATED_REDIRECT_PREFIXES.some(
        (prefix) => lowerPath === prefix || lowerPath.startsWith(`${prefix}/`)
      )
    ) {
      return match;
    }

    const cleanSlugPath = lowerPath.replace(/\.html$/i, "").replace(/\/+$/, "");
    const segments = cleanSlugPath.split("/").filter(Boolean);
    const targetSlug = segments[segments.length - 1];
    if (!targetSlug) return null;

    try {
      const mongoose = (await import("mongoose")).default;
      // Skip live DB target validation when running without an active MongoDB connection (e.g. mocked unit/E2E suites)
      if (mongoose.connection.readyState !== 1) {
        return match;
      }

      const [{ ProductModel }, { UrlRedirectService }, category] = await Promise.all([
        import("../product/product.model"),
        import("../url-redirect/url-redirect.service"),
        CategoryRepository.findBySlug(targetSlug).catch(() => null),
      ]);

      if (category && !(category as any).isDeleted) {
        return match;
      }

      const [productExists, urlRedirect] = await Promise.all([
        ProductModel.exists({
          slug: targetSlug,
          status: { $nin: ["draft", "archived"] },
          visibility: { $nin: ["1", "Not Visible Individually"] },
        }).catch(() => null),
        UrlRedirectService.resolvePath(normalizedPath).catch(() => ({ matched: false as const })),
      ]);

      if (productExists) {
        return match;
      }
      if (urlRedirect.matched && urlRedirect.toPath) {
        return { ...match, redirectUrl: urlRedirect.toPath };
      }

      logger.warn("Skipping dead search redirect target", {
        query: cleanQuery,
        redirectUrl: match.redirectUrl,
      });
      return null;
    } catch {
      return null;
    }
  }
  /**
   * Loads distinct brands, category names, and product title words into fuzzySearch once per hour
   * so MongoDB fallback typo tolerance works automatically for the entire live catalog.
   */
  static async ensureCatalogVocabularyWarm(): Promise<void> {
    if (process.env.VITEST) return;
    const now = Date.now();
    if (now - lastVocabWarmAt < VOCAB_CACHE_TTL * 1000) return;
    lastVocabWarmAt = now;

    try {
      const cachedWords = await getCache(VOCAB_CACHE_KEY);
      if (Array.isArray(cachedWords) && cachedWords.length > 0) {
        registerDynamicSearchVocabulary(cachedWords);
        return;
      }

      const [{ ProductModel }, categories] = await Promise.all([
        import("../product/product.model"),
        CategoryRepository.findAll().catch(() => []),
      ]);

      const products = await ProductModel.find({
        status: { $nin: ["draft", "archived"] },
        visibility: { $nin: ["1", "Not Visible Individually"] },
      })
        .select("name brand")
        .lean()
        .exec();

      const words = new Set<string>();
      const addTokens = (text?: string) => {
        if (!text) return;
        for (const token of text.toLowerCase().split(/[^a-z0-9]+/)) {
          if (token.length >= 4) words.add(token);
        }
      };

      for (const p of products as any[]) {
        addTokens(p.name);
        addTokens(p.brand);
      }
      for (const c of categories as any[]) {
        addTokens(c.name);
      }

      const wordList = Array.from(words);
      if (wordList.length > 0) {
        registerDynamicSearchVocabulary(wordList);
        setCache(VOCAB_CACHE_KEY, wordList, VOCAB_CACHE_TTL).catch(() => {});
      }
    } catch {
      // Non-blocking warm-up
    }
  }

  static async suggest(query: string) {
    await SearchService.ensureCatalogVocabularyWarm();
    const cleanQuery = sanitizeSearchQuery(query);
    if (!cleanQuery) {
      return {
        products: [],
        categories: [],
        brands: [],
        brandLinks: [],
        scopedSuggestions: [],
        redirect: null,
        isCorrected: false,
      };
    }
    const cacheKey = `search_suggest_v3_${cleanQuery.toLowerCase()}`;
    if (!process.env.VITEST && cleanQuery.length >= 2) {
      try {
        const cached = await getCache(cacheKey);
        if (cached) return cached;
      } catch {
        // Non-blocking cache read
      }
    }
    let productHits: any[] = [];
    const { terms, correctedTerms, isCorrected, correctedQuery } = resolveFuzzySearchTerms(cleanQuery);
    const effectiveTerms = correctedTerms.length > 0 ? correctedTerms : terms;
    const effectiveQuery = isCorrected ? correctedQuery : cleanQuery;
    const exclusionRegex = getGearAccessoryExclusion(effectiveTerms);
    const exclusionConditions = buildSearchAccessoryExclusionConditions(effectiveTerms);

    // 0. Check for Search Term Redirect (Magento-style, validated against live routes)
    let redirectMatch: { url: string; title: string; type: string } | null = null;
    try {
      const redirect = await SearchService.resolveValidatedRedirect(cleanQuery);
      if (redirect) {
        redirectMatch = {
          url: redirect.redirectUrl,
          title: redirect.targetTitle || redirect.searchTerm,
          type: redirect.targetType,
        };
      }
    } catch {
      // Non-blocking redirect check
    }

    const inStockCondition = {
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
    };

    // Helper to format product hit from MongoDB doc
    const mapProductHit = (p: any) => {
      let resolvedBasePrice = Number(p.basePrice) || 0;
      if (resolvedBasePrice <= 0 && Array.isArray(p.variants) && p.variants.length > 0) {
        const variantPrices = p.variants
          .map((v: any) => Number(v?.price) || 0)
          .filter((pr: number) => pr > 0);
        if (variantPrices.length > 0) {
          resolvedBasePrice = Math.min(...variantPrices);
        }
      }
      const activeSpecialPrice = resolveActiveSpecialPrice({
        basePrice: resolvedBasePrice > 0 ? resolvedBasePrice : undefined,
        specialPrice: p.specialPrice,
        specialPriceFromDate: p.specialPriceFromDate,
        specialPriceToDate: p.specialPriceToDate,
      });
      const effectivePrice = activeSpecialPrice ?? resolvedBasePrice;

      const pickValidImg = (raw: unknown): string => {
        if (typeof raw !== "string") return "";
        const trimmed = raw.trim();
        if (!trimmed || trimmed === "/no-image.svg") return "";
        return trimmed;
      };

      let imgUrl = pickValidImg(p.thumbnail) || pickValidImg(p.image);
      if (!imgUrl && Array.isArray(p.images) && p.images.length > 0) {
        for (const img of p.images) {
          const candidate = pickValidImg(typeof img === "string" ? img : img?.url);
          if (candidate) {
            imgUrl = candidate;
            break;
          }
        }
      }
      if (!imgUrl && p.colorImages && typeof p.colorImages === "object") {
        const colorVals =
          p.colorImages instanceof Map
            ? Array.from(p.colorImages.values())
            : Object.values(p.colorImages);
        for (const val of colorVals) {
          const candidate = pickValidImg(val);
          if (candidate) {
            imgUrl = candidate;
            break;
          }
        }
      }
      if (!imgUrl && Array.isArray(p.variants) && p.variants.length > 0) {
        for (const v of p.variants) {
          const candidate =
            pickValidImg(v?.imageUrl) ||
            pickValidImg(Array.isArray(v?.images) ? (typeof v.images[0] === "string" ? v.images[0] : v.images[0]?.url) : undefined);
          if (candidate) {
            imgUrl = candidate;
            break;
          }
        }
      }

      const hasStock = isProductInStock(p);
      const lowerQuery = cleanQuery.toLowerCase().trim();
      const matchedVariant = Array.isArray(p.variants)
        ? p.variants.find(
            (v: any) =>
              typeof v?.sku === "string" && v.sku.trim().toLowerCase().includes(lowerQuery)
          )
        : undefined;
      const matchedSku =
        matchedVariant?.sku?.trim() ||
        (typeof p.sku === "string" && p.sku.trim().toLowerCase().includes(lowerQuery)
          ? p.sku.trim()
          : undefined);

      return {
        id: (p._id || p.id).toString(),
        name: p.name,
        slug: p.slug,
        sku: p.sku || "",
        ...(matchedSku ? { matchedSku } : {}),
        brand: p.brand || "",
        thumbnail: imgUrl,
        basePrice: resolvedBasePrice || effectivePrice,
        specialPrice: activeSpecialPrice ?? (resolvedBasePrice || effectivePrice),
        inStock: Boolean(hasStock),
      };
    };

    // Helper to score products for maximum relevance & accuracy
    const scoreProduct = (p: any) => {
      let score = 10;
      const pName = (p.name || "").toLowerCase();
      const pBrand = (p.brand || "").toLowerCase();
      const pSku = (p.sku || "").trim().toLowerCase();
      const variantSkus: string[] = Array.isArray(p.variants)
        ? p.variants
            .map((v: any) => (typeof v?.sku === "string" ? v.sku.trim().toLowerCase() : ""))
            .filter(Boolean)
        : [];
      const lowerQuery = cleanQuery.toLowerCase().trim();
      const queryTokens = terms.map((t) => t.toLowerCase());

      // 1. Direct full query phrase matches
      if (pName.startsWith(lowerQuery)) {
        score += 100;
      } else if (pName.includes(lowerQuery)) {
        score += 60;
      }

      if (pBrand === lowerQuery) {
        score += 70;
      } else if (pBrand.includes(lowerQuery)) {
        score += 40;
      }

      if (pSku && pSku === lowerQuery) {
        score += 160;
      } else if (variantSkus.includes(lowerQuery)) {
        score += 150;
      } else if (
        (pSku && pSku.includes(lowerQuery)) ||
        variantSkus.some((s) => s.includes(lowerQuery))
      ) {
        score += 80;
      }

      // 2. Token-level matching across title, brand, and SKU
      let matchedTokenCount = 0;
      for (const token of queryTokens) {
        let tokenMatched = false;
        const escapedToken = token.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&");
        const exactTokenRegex = new RegExp(`\\b${escapedToken}\\b`, "i");
        const prefixTokenRegex = buildSearchTermRegex(token, false);

        // Check brand match using word-start boundary
        if (prefixTokenRegex.test(pBrand)) {
          score += 30;
          tokenMatched = true;
        }
        // Check title word match with word boundary
        if (exactTokenRegex.test(pName)) {
          score += 25;
          tokenMatched = true;
        } else if (prefixTokenRegex.test(pName)) {
          score += 15;
          tokenMatched = true;
        }
        // Check parent or variant SKU match
        if ((pSku && pSku.includes(token)) || variantSkus.some((s) => s.includes(token))) {
          score += 25;
          tokenMatched = true;
        }
        if (tokenMatched) matchedTokenCount++;
      }

      // Massive boost if ALL query words are matched across brand and title
      if (queryTokens.length > 1 && matchedTokenCount === queryTokens.length) {
        score += 80;
      }

      // Demote spare/compatible accessories ("X for Model Y") when user searched a model/brand without accessory keywords
      const isAccessoryQuery = effectiveTerms.some((t) =>
        /^(for|visor|visors|pinlock|spoiler|mount|mounts|clamp|cable|wire|battery|pad|pads|liner|cover|cleaner|spray|kit|guard|guards|lock|bag)$/i.test(t)
      );
      if (!isAccessoryQuery && /\b(?:visor|pinlock|spoiler|deflector|cheek\s*pads?|chin\s*mount|cable|charger|replacement|rain\s*cover|bungee|sticker|keychain)\b.*\bfor\b|\breplacement\s+(?:visor|liner|pad|clamp|mount|cable|spoiler)\b/i.test(pName)) {
        score -= 45;
      }

      // 3. Category alignment boost
      // If product belongs to the category implied by search terms (e.g. searching 'helmet' and product is in full-face-helmets)
      const pSlugs: string[] = Array.isArray(p.categorySlugs) ? [...p.categorySlugs] : [p.categoryId || ""];
      if (p.categoryHierarchy && Array.isArray(p.categoryHierarchy)) {
        for (const ch of p.categoryHierarchy) {
          if (ch?.slug) pSlugs.push(ch.slug);
        }
      }
      let hasCategoryAlignment = false;
      for (const t of queryTokens) {
        const catSlugs = resolveSearchTermCategorySlugs(t);
        if (catSlugs.some((s) => pSlugs.includes(s))) {
          hasCategoryAlignment = true;
          break;
        }
      }
      if (hasCategoryAlignment) {
        score += 50;
      }

      // 4. Core Gear vs Accessory Logic
      const isCoreSearch = effectiveTerms.some((t) =>
        /^(helmet|helmets|headgear|jacket|jackets|boot|boots|shoe|shoes|glove|gloves|pant|pants|jeans|bag|bags|luggage|light|lights|exhaust|exhausts)$/i.test(t)
      );
      if (isCoreSearch) {
        const isExcludedAccessory = Boolean(exclusionRegex && exclusionRegex.test(pName));
        const isSmallPart = /^(replacement|pinlock\s*\d+|spoiler|liner|deflector|air\s*vent|chin\s*curtain|ratchet|pivot|screw|pad|lock|cable|cleaner|spray|wash|deodorizer|strap|slider)\b|\b(cleaner|spray|visor|pinlock|cheeks?\s*pads?)\b/i.test(
          pName
        );

        if (isExcludedAccessory || (isSmallPart && !effectiveTerms.some((t) => /^(visor|cleaner|spray|lock|pinlock|cheeks?|pads?|screw|strap|slider)/i.test(t)))) {
          score -= 60;
        } else {
          // Boost only when product title is genuinely a primary item, not an accessory
          const coreWordRegex = /\b(helmet|helmets|jacket|jackets|boot|boots|shoe|shoes|glove|gloves|pant|pants|jeans|bag|bags|luggage)\b/i;
          if (coreWordRegex.test(pName)) {
            score += 35;
          }
        }
      }

      // 5. Prioritize in-stock items
      const hasStock = isProductInStock(p);
      if (hasStock) {
        score += 30;
      }

      // 6. Configurable / Parent products preferred over standalone orphan items
      if (p.productType === "configurable") {
        score += 20;
      }

      // 7. Sales count boost
      if (p.salesCount && p.salesCount > 0) {
        score += Math.min(p.salesCount, 15);
      }

      return score;
    };

    const rankAndMapProducts = (docs: any[], existingIds?: Set<string>) =>
      docs
        .filter((p: any) => !existingIds || !existingIds.has(p._id?.toString()))
        .map((p: any) => ({ product: p, score: scoreProduct(p) }))
        .sort((a, b) => b.score - a.score)
        .map((item) => mapProductHit(item.product))
        .filter((p) => p.inStock);

    const termConditions = terms.length > 0
      ? buildSearchTermConditions(terms, correctedTerms, {
          exactShortWords: false,
          includeVariationFields: false,
        })
      : [];

    // 1. Try Meilisearch first if available
    if (meiliClient) {
      try {
        const searchQuery = isCorrected ? `${cleanQuery} ${correctedQuery}` : cleanQuery;
        const meiliLimit = terms.length > 0 ? 60 : 25;
        let rawHits: Array<Record<string, unknown>> = [];
        try {
          const productSearch = await meiliClient.index("products").search(searchQuery, {
            limit: meiliLimit,
            filter: "inStock = true",
            sort: ["salesCount:desc"],
            matchingStrategy: "last",
            attributesToRetrieve: ["id", "name", "slug", "brand", "thumbnail", "basePrice", "specialPrice"],
          });
          rawHits = productSearch.hits || [];
        } catch {
          // Graceful fallback when live Meilisearch index has not been re-synced with inStock/salesCount yet
          const productSearch = await meiliClient.index("products").search(searchQuery, {
            limit: meiliLimit,
            matchingStrategy: "last",
            attributesToRetrieve: ["id", "name", "slug", "brand", "thumbnail", "basePrice", "specialPrice"],
          });
          rawHits = productSearch.hits || [];
        }

        if (rawHits.length > 0) {
          const ids = rawHits.map((p) => p.id).filter(Boolean);
          const { ProductModel } = await import("../product/product.model");

          const meiliHydrationFilter: Record<string, unknown> = {
            _id: { $in: ids },
            visibility: { $nin: ["1", "Not Visible Individually"] },
            status: { $nin: ["draft", "archived"] },
            ...inStockCondition,
          };
          if (exclusionConditions.length > 0) {
            // Apply anti-accessory exclusions while preserving Meilisearch's built-in typo tolerance
            meiliHydrationFilter.$and = exclusionConditions;
          }

          const dbProducts = await ProductModel.find(meiliHydrationFilter)
            .select(PRODUCT_SUGGEST_SELECT)
            .lean()
            .exec();

          if (dbProducts.length > 0) {
            productHits = rankAndMapProducts(dbProducts).slice(0, 8);
          }
        }
      } catch (error) {
        // Meilisearch offline/error - proceed to MongoDB Atlas
      }
    }

    // 2. MongoDB Atlas Direct Search (runs if Meilisearch offline or returned fewer than 4 items)
    if (productHits.length < 4) {
      try {
        const { ProductModel } = await import("../product/product.model");

        const existingIds = new Set(productHits.map((h) => h.id));
        const escapedFullQuery = cleanQuery.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const fullQueryRegex = new RegExp(escapedFullQuery, "i");
        const directSkuCondition = {
          $or: [
            { sku: fullQueryRegex },
            { "variants.sku": fullQueryRegex },
          ],
        };

        const mongoMatchCondition =
          terms.length > 0
            ? {
                $and: [
                  { $or: [directSkuCondition, { $and: termConditions }] },
                  ...exclusionConditions,
                  inStockCondition,
                  { visibility: { $nin: ["1", "Not Visible Individually"] } },
                  { status: { $nin: ["draft", "archived"] } },
                ],
              }
            : {
                $and: [
                  directSkuCondition,
                  inStockCondition,
                  { visibility: { $nin: ["1", "Not Visible Individually"] } },
                  { status: { $nin: ["draft", "archived"] } },
                ],
              };

        const mongoProducts = await ProductModel.find(mongoMatchCondition)
          .select(PRODUCT_SUGGEST_SELECT)
          .sort({ inStock: -1, salesCount: -1, isFeatured: -1, createdAt: -1 })
          .limit(50)
          .lean()
          .exec();

        const scoredMongo = rankAndMapProducts(mongoProducts, existingIds);

        productHits = [...productHits, ...scoredMongo].slice(0, 8);
      } catch (err) {
        logger.error("MongoDB suggest error", { error: (err as Error)?.message });
      }
    }

    // 2.5 Redirect Target Product Hydration: if query matched a SearchRedirect (e.g. "dada" -> "/spares/exhausts")
    // but no product title matched the literal keyword, surface top in-stock products from that redirect target.
    if (productHits.length === 0 && redirectMatch?.url) {
      try {
        const cleanRedirectPath = redirectMatch.url
          .split("?")[0]
          .split("#")[0]
          .replace(/\.html$/i, "")
          .replace(/\/+$/, "");
        const segments = cleanRedirectPath.split("/").filter(Boolean);
        const targetSlug = segments[segments.length - 1]?.toLowerCase();

        if (targetSlug) {
          const { ProductModel } = await import("../product/product.model");
          const isBrandRedirect =
            redirectMatch.type === "brand" || cleanRedirectPath.toLowerCase().startsWith("/brands/");

          let targetFilter: Record<string, unknown>;
          if (isBrandRedirect) {
            const escapedBrand = targetSlug.replace(/-/g, "[\\s-]+");
            targetFilter = { brand: { $regex: new RegExp(`^${escapedBrand}$`, "i") } };
          } else {
            const { buildSearchSlugs } = await import("../product/product.category-constants");
            const candidateSlugs = Array.from(
              new Set([targetSlug, ...buildSearchSlugs(targetSlug), ...resolveSearchTermCategorySlugs(targetSlug)])
            );
            targetFilter = {
              $or: [
                { slug: targetSlug },
                { categorySlugs: { $in: candidateSlugs } },
                { categoryId: { $in: candidateSlugs } },
                { "categoryHierarchy.slug": { $in: candidateSlugs } },
              ],
            };
          }

          const redirectProducts = await ProductModel.find({
            ...targetFilter,
            ...inStockCondition,
            visibility: { $nin: ["1", "Not Visible Individually"] },
            status: { $nin: ["draft", "archived"] },
          })
            .select(PRODUCT_SUGGEST_SELECT)
            .sort({ salesCount: -1, isFeatured: -1, createdAt: -1 })
            .limit(8)
            .lean()
            .exec();

          if (redirectProducts.length > 0) {
            productHits = rankAndMapProducts(redirectProducts).slice(0, 8);
          }
        }
      } catch (err) {
        logger.error("Redirect target product hydration error", { error: (err as Error)?.message });
      }
    }

    // 3. Match Storefront Canonical Categories (Ensures 100% accurate category URLs)
    let matchedCategories: Array<{ id: string; name: string; slug: string; url: string }> = [];
    try {
      const lowerQuery = cleanQuery.toLowerCase();
      const lowerCorrected = correctedQuery.toLowerCase().trim();

      matchedCategories = STOREFRONT_CANONICAL_CATEGORIES.filter((cat) => {
        const lowerCatName = cat.name.toLowerCase();
        const lowerCatSlug = cat.slug.replace(/-/g, " ").toLowerCase();
        const nameRegex = buildSearchTermRegex(lowerQuery, false);
        const correctedRegex = isCorrected ? buildSearchTermRegex(lowerCorrected, false) : null;

        const nameMatch =
          nameRegex.test(lowerCatName) ||
          nameRegex.test(lowerCatSlug) ||
          (correctedRegex ? correctedRegex.test(lowerCatName) || correctedRegex.test(lowerCatSlug) : false);

        const keywordMatch = cat.keywords.some((kw) => {
          const lkw = kw.toLowerCase();
          // Partial query typing prefix match (e.g. "hel" -> "helmet", "boot" -> "boots")
          if (lowerQuery.length >= 2 && lkw.startsWith(lowerQuery)) return true;
          if (isCorrected && lowerCorrected.length >= 2 && lkw.startsWith(lowerCorrected)) return true;
          // Word boundary match in multi-word query (e.g. "shoei helmet" matches kw "helmet", but NOT "shoe")
          const escapedKw = lkw.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&");
          const rx = new RegExp(`(^|\\s)${escapedKw}($|\\s)`, "i");
          return rx.test(lowerQuery) || (isCorrected && rx.test(lowerCorrected));
        });

        return nameMatch || keywordMatch;
      })
        .slice(0, 3)
        .map((c) => ({
          id: c.slug,
          name: c.name,
          slug: c.slug,
          url: c.url,
        }));
    } catch {
      // Ignore category search error
    }

    // 4. Discover matching brands (Direct brand match or Top brands with matching products)
    let matchedBrands: string[] = [];
    try {
      const { ProductModel } = await import("../product/product.model");
      const escapedOriginal = cleanQuery.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&");
      const escapedCorrected = correctedQuery.trim().replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&");

      const brandRegexes = [new RegExp(`^${escapedOriginal}`, "i")];
      if (isCorrected) {
        brandRegexes.push(new RegExp(`^${escapedCorrected}`, "i"));
      }
      // Also check if any individual search term matches a brand name (e.g. "axor" in "axor apex")
      for (const t of terms) {
        if (t.length >= 3) {
          const escapedToken = t.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&");
          brandRegexes.push(new RegExp(`^${escapedToken}$`, "i"));
        }
      }

      // Check for direct brand name matches (strictly in-stock products)
      let distinctBrands = await ProductModel.distinct("brand", {
        visibility: { $nin: ["1", "Not Visible Individually"] },
        status: { $nin: ["draft", "archived"] },
        ...inStockCondition,
        $or: brandRegexes.map((rx) => ({ brand: { $regex: rx } })),
      });

      // If no direct brand matches (e.g. user typed "helmet" or "axor helmet"), discover top brands selling the matching gear
      if (distinctBrands.filter(Boolean).length === 0 && terms.length > 0) {
        const gearBrandConditions: any[] = [
          ...termConditions,
          ...exclusionConditions,
          { brand: { $ne: null, $nin: ["", "Other", "Generic"] } },
          inStockCondition,
          { visibility: { $nin: ["1", "Not Visible Individually"] } },
          { status: { $nin: ["draft", "archived"] } },
        ];
        distinctBrands = await ProductModel.distinct("brand", { $and: gearBrandConditions });
      }

      // Prioritize brands present in the top-scored product hits and deduplicate case variants (e.g. "LS2 Helmets" vs "Ls2 Helmets")
      const brandFrequency = new Map<string, number>();
      for (const hit of productHits) {
        if (hit.brand) {
          const key = hit.brand.trim().toLowerCase();
          brandFrequency.set(key, (brandFrequency.get(key) || 0) + 1);
        }
      }
      const countUpper = (s: string) => (s.match(/[A-Z]/g) || []).length;
      const canonicalBrandMap = new Map<string, string>();
      for (const rawBrand of distinctBrands) {
        const trimmed = typeof rawBrand === "string" ? rawBrand.trim() : "";
        if (!trimmed) continue;
        const key = trimmed.toLowerCase();
        const existing = canonicalBrandMap.get(key);
        if (!existing || countUpper(trimmed) > countUpper(existing)) {
          canonicalBrandMap.set(key, trimmed);
        }
      }
      matchedBrands = Array.from(canonicalBrandMap.entries())
        .sort((a, b) => (brandFrequency.get(b[0]) || 0) - (brandFrequency.get(a[0]) || 0))
        .map(([, canonical]) => canonical)
        .slice(0, 4);
    } catch {
      // Ignore brand error
    }

    // 5. Generate Flipkart / Amazon Style Scoped Intent Suggestions
    const scopedSuggestions: Array<{
      type: "category" | "brand";
      label: string;
      query: string;
      categorySlug?: string;
      categoryName?: string;
      brand?: string;
    }> = [];

    // Contextual category intents (e.g. "helmet in Full Face Helmets")
    for (const cat of matchedCategories.slice(0, 2)) {
      scopedSuggestions.push({
        type: "category",
        label: `${cleanQuery} in ${cat.name}`,
        query: cleanQuery,
        categorySlug: cat.slug,
        categoryName: cat.name,
      });
    }

    // Contextual brand intents (e.g. "helmet by Axor", "helmet by SMK") — skip redundant "ls2 by LS2 Helmets"
    const lowerCleanQuery = cleanQuery.toLowerCase();
    for (const b of matchedBrands.slice(0, 3)) {
      const lowerBrand = b.toLowerCase();
      if (lowerBrand.includes(lowerCleanQuery) || lowerCleanQuery.includes(lowerBrand)) {
        continue;
      }
      scopedSuggestions.push({
        type: "brand",
        label: `${cleanQuery} by ${b}`,
        query: cleanQuery,
        brand: b,
      });
    }

    let brandLinks: Array<{ name: string; slug: string }> = matchedBrands.map((b) => ({
      name: b,
      slug: slugify(b),
    }));
    if (matchedBrands.length > 0 && mongoose.connection.readyState === 1) {
      try {
        const { BrandModel } = await import("../brand/brand.model");
        const candidateDocs = await BrandModel.find({
          isDeleted: { $ne: true },
          isActive: { $ne: false },
          $or: matchedBrands.map((b) => ({
            name: { $regex: new RegExp(`^${b.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&")}$`, "i") },
          })),
        })
          .select("name slug")
          .lean()
          .exec();
        const slugByName = new Map<string, string>();
        for (const doc of candidateDocs as any[]) {
          if (doc?.name && doc?.slug) {
            slugByName.set(String(doc.name).trim().toLowerCase(), String(doc.slug).trim().toLowerCase());
          }
        }
        brandLinks = matchedBrands.map((b) => ({
          name: b,
          slug: slugByName.get(b.trim().toLowerCase()) || slugify(b),
        }));
      } catch {
        // Fallback to slugified brand names when BrandModel lookup is unavailable
      }
    }

    const responsePayload = {
      products: productHits,
      categories: matchedCategories,
      brands: matchedBrands,
      brandLinks,
      scopedSuggestions,
      redirect: redirectMatch,
      isCorrected,
      correctedQuery: isCorrected ? correctedQuery : undefined,
    };

    if (!process.env.VITEST && cleanQuery.length >= 2) {
      setCache(cacheKey, responsePayload, SUGGEST_CACHE_TTL).catch(() => {});
    }

    return responsePayload;
  }

  /**
   * Resolves whether an active search redirect exists for the given user query.
   * Increments redirect counter non-blockingly upon resolution.
   */
  static async resolveRedirect(query: string): Promise<ISearchRedirectCheckResult> {
    const cleanQuery = sanitizeSearchQuery(query);
    if (!cleanQuery) {
      return { hasRedirect: false };
    }
    const match = await SearchService.resolveValidatedRedirect(cleanQuery);
    if (!match) {
      return { hasRedirect: false };
    }

    if (match._id) {
      SearchRepository.incrementRedirectCount(match._id).catch(() => {});
    }

    return {
      hasRedirect: true,
      redirectUrl: match.redirectUrl,
      targetTitle: match.targetTitle,
      targetType: match.targetType,
      searchTerm: match.searchTerm,
    };
  }

  static async listRedirects(page = 1, limit = 20, search?: string) {
    return await SearchRepository.listRedirects(page, limit, search);
  }

  static async getRedirectById(id: string) {
    const redirect = await SearchRepository.getById(id);
    if (!redirect) {
      throw new NotFoundError("Search redirect rule not found");
    }
    return redirect;
  }

  static async createRedirect(data: Partial<ISearchRedirect>) {
    return await SearchRepository.create(data);
  }

  static async updateRedirect(id: string, data: Partial<ISearchRedirect>) {
    const updated = await SearchRepository.update(id, data);
    if (!updated) {
      throw new NotFoundError("Search redirect rule not found");
    }
    return updated;
  }

  static async deleteRedirect(id: string) {
    const deleted = await SearchRepository.delete(id);
    if (!deleted) {
      throw new NotFoundError("Search redirect rule not found");
    }
    return true;
  }

  /**
   * Returns dynamic trending/popular searches and quick browse categories.
   * Priority:
   * 1. Admin-curated popularSearches from SettingModel (if set)
   * 2. Live database aggregation from top categories and active brands (Zero Mock)
   */
  static async getTrendingSearches() {
    const cached = await getCache(TRENDING_SEARCH_CACHE_KEY);
    if (cached) return cached;

    let trendingTerms: string[] = [];

    // 1. Check if Admin curated custom popularSearches in SettingModel
    try {
      const { SettingRepository } = await import("../settings/setting.repository");
      const settings: any = await SettingRepository.getSettings();
      if (settings?.popularSearches && Array.isArray(settings.popularSearches) && settings.popularSearches.length > 0) {
        trendingTerms = settings.popularSearches.filter(Boolean);
      }
    } catch {
      // Ignore settings fetch error
    }

    // Fetch active categories once and reuse for both trending fallback and quick categories
    let activeCategories: any[] = [];
    try {
      const categories = await CategoryRepository.findAll();
      activeCategories = categories.filter(
        (c: any) => c.status !== "inactive" && !c.name.toLowerCase().includes("default")
      );
    } catch {
      // Fallback
    }

    // 2. Dynamic catalog aggregation if not set or sparse
    if (trendingTerms.length < 5) {
      try {
        const { ProductModel } = await import("../product/product.model");

        const topCategoryNames = activeCategories.slice(0, 5).map((c: any) => c.name);

        // Fetch top brands with active in-stock products
        const topBrands = await ProductModel.distinct("brand", {
          brand: { $ne: null },
          stockStatus: { $ne: 0 },
        });
        const cleanBrands = topBrands.filter(Boolean).slice(0, 5);

        // Merge without duplicates
        const combined = Array.from(new Set([...trendingTerms, ...topCategoryNames, ...cleanBrands]));
        trendingTerms = combined.slice(0, 10);
      } catch (err: any) {
        logger.error("Dynamic trending fallback error", { error: err?.message });
      }
    }

    // 3. Quick Browse Categories (Top 4 active categories with name and slug)
    const quickCategories: { name: string; slug: string }[] = activeCategories
      .slice(0, 4)
      .map((c: any) => ({
        name: c.name,
        slug: c.slug,
      }));

    const result = {
      trending: trendingTerms,
      categories: quickCategories,
    };

    await setCache(TRENDING_SEARCH_CACHE_KEY, result, TRENDING_SEARCH_TTL);
    return result;
  }
}
