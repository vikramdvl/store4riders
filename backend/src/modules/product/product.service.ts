import { ProductRepository } from "./product.repository";
import { IProduct, ISpecFieldDefinition } from "@store4riders/shared-types";
import { NotFoundError, ConflictError } from "../../core/errors/AppError";
import { indexProduct, removeProductFromIndex } from "../../core/search/meilisearch";
import {
  collectProductRevalidatePaths,
  triggerStorefrontRevalidation,
} from "../../core/utils/storefrontRevalidate";
import { MetaConversionService } from "../../core/services/MetaConversionService";
import {
  slugify,
  extractProductDimensions,
  extractProductWeight,
  resolveCategorySpecDefinitions,
  buildSpecificationsFromTemplate,
  sortSizeEntities,
  CATALOG_PRICE_RANGES,
  doesProductMatchPriceRange,
  getProductInStockPriceCandidates,
  extractVariantAttrValue,
  extractNormalizedGenders,
  splitMultiValueAttribute,
  isVariantInStock,
  isJunkVariantValue,
  isJunkColorValue,
  normalizeColorCompareKey,
  maskExpiredProductPricing,
  resolveActiveSpecialPrice,
  isSpecialPriceDateRangeActive,
  getIstTodayUtcMidnight,
  stripSpecialPriceFromConfigurableVariations,
} from "@store4riders/shared-utils";
import {
  resolveFuzzySearchTerms,
  buildSearchAccessoryExclusionConditions,
  buildSearchTermConditions,
} from "../../core/utils/fuzzySearch";
import {
  getCache,
  setCache,
  deleteCache,
  clearProductCaches,
  getOrSetSWR,
  applyTtlJitter,
  bumpCacheVersion,
  markCacheDirty,
} from "../../core/cache/redis";
import {
  applyForcedCategoryGuardOverride,
  buildCategoryExclusionConditions,
  buildHiddenCategoryCondition,
  buildParentHiddenCategoryCondition,
  buildOnSaleFilterCondition,
  buildPriceRangeFilterCondition,
  buildSearchSlugs,
  CategoryDocLike,
  doesProductMatchCategoryFacet,
  extractCategoryLeafSlugs,
  formatCategoryPathsFromSlugs,
  isL0RootCategorySlug,
  isPriceSeoCategorySlug,
  normalizeCategorySlugList,
  parsePriceSeoCategory,
  resolveCategoriesWithDb,
  resolveCanonicalCategorySlugs,
  resolveCsvExistingCategoryUpdate,
  resolveDirectL1ParentSlugInTree,
  resolveDirectParentSlugInTree,
} from "./product.category-constants";
import { supportsTransactions } from "../../core/database/transaction";
import {
  getCsvColumnValue,
  parseCsvDate,
  parseCsvInt,
  parseCsvNumber,
  parseCsvStockStatus,
} from "../../core/utils/csvMigrationHelper";
import {
  createMirrorContext,
  MediaMirrorWarning,
  mirrorExternalImageUrl,
  mirrorProductMediaUrls,
} from "../../core/utils/externalMediaMirror";
import { logger } from "../../core/utils/logger";
import { getBrandLookupTerms, matchesBrandFilter, resolveBrandAliasMatch } from "../../core/utils/brandQuery";
import {
  BrowseGearCategoryPool,
  BrowseGearProduct,
  buildBrowseGearCategoryDescriptors,
  buildCategoryPoolFilter,
  hasValidBrowseProductImage,
  isExcludedBrowseProduct,
  pickRandomPerCategory,
} from "../../core/utils/browseRidingGear";

const PRODUCT_LIST_TTL = 300; // 5 minutes (invalidated immediately on admin mutations)
const PRODUCT_DETAIL_TTL = 900; // 15 minutes (invalidated immediately on admin mutations)

/**
 * @class ProductService
 * @description Core business logic for Products with Redis caching.
 * Highlights:
 * - High-speed Redis caching for product listings, slug lookups, and SKU sets (5-15ms vs 250ms+ DB latency).
 * - Auto-generates SEO-friendly slugs on creation/update.
 * - Automatically syncs all DB changes instantly to the Meilisearch index.
 * - Auto-invalidates Redis cache on product creation, updates, and deletions.
 */
function parseDateOrNull(val: any): Date | null | undefined {
  if (val === null) return null;
  if (val === undefined || val === "") return undefined;
  if (val instanceof Date) return isNaN(val.getTime()) ? undefined : val;
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (!trimmed) return null;
    const ddmmyyyyMatch = trimmed.match(/^(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})/);
    if (ddmmyyyyMatch) {
      const [, day, month, year] = ddmmyyyyMatch;
      const d = new Date(`${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}T00:00:00.000Z`);
      if (!isNaN(d.getTime())) return d;
    }
    const d = new Date(trimmed);
    if (!isNaN(d.getTime())) return d;
  }
  return undefined;
}

export class ProductService {
  
  /**
   * Computes automatic bestseller product IDs per category based strictly on
   * DELIVERED orders meeting the Admin-configured minimum order threshold.
   */
  static async getAutoBestsellerProductIds(): Promise<Set<string>> {
    try {
      const { SettingRepository } = await import("../settings/setting.repository");
      const settings = await SettingRepository.getSettings();
      if (!settings?.autoBestsellerEnabled) return new Set<string>();

      const minOrders = Math.max(1, Number(settings.autoBestsellerMinOrders || 10));
      const topN = Math.max(1, Number(settings.autoBestsellerTopN || 3));
      const cacheKey = `auto_bestseller_ids_v1_${minOrders}_${topN}`;

      const cached = await getCache<string[]>(cacheKey);
      if (Array.isArray(cached)) return new Set(cached);

      const { OrderModel } = await import("../order/order.model");
      const { ProductModel } = await import("./product.model");

      const deliveredAgg = await OrderModel.aggregate([
        { $match: { status: "delivered" } },
        { $unwind: "$items" },
        {
          $group: {
            _id: "$items.productId",
            deliveredQty: { $sum: "$items.quantity" },
          },
        },
        { $match: { deliveredQty: { $gte: minOrders } } },
        { $sort: { deliveredQty: -1 } },
      ]);

      if (!deliveredAgg.length) {
        await setCache(cacheKey, [], 300);
        return new Set<string>();
      }

      const qtyById = new Map<string, number>();
      const candidateIds: any[] = [];
      for (const row of deliveredAgg) {
        if (!row?._id) continue;
        const idStr = String(row._id);
        qtyById.set(idStr, Number(row.deliveredQty || 0));
        candidateIds.push(row._id);
      }

      const qualifyingProducts = await ProductModel.find({
        _id: { $in: candidateIds },
        $or: [{ status: "published" }, { status: { $exists: false } }],
        visibility: { $ne: "Not Visible Individually" },
      })
        .select("_id categorySlug categorySlugs")
        .lean()
        .exec();

      // Group by primary category and pick Top N per category by deliveredQty
      const byCategory = new Map<string, Array<{ id: string; qty: number }>>();
      for (const prod of qualifyingProducts as any[]) {
        const idStr = String(prod._id);
        const catKey =
          prod.categorySlug ||
          (Array.isArray(prod.categorySlugs) && prod.categorySlugs[0]) ||
          "general";
        const list = byCategory.get(catKey) || [];
        list.push({ id: idStr, qty: qtyById.get(idStr) || 0 });
        byCategory.set(catKey, list);
      }

      const selectedIds: string[] = [];
      for (const list of byCategory.values()) {
        list.sort((a, b) => b.qty - a.qty);
        for (const item of list.slice(0, topN)) {
          selectedIds.push(item.id);
        }
      }

      await setCache(cacheKey, selectedIds, 300);
      return new Set(selectedIds);
    } catch {
      return new Set<string>();
    }
  }

  static async applyBestSellerFlags<T extends { _id?: any; isBestSeller?: boolean }>(
    items: T[]
  ): Promise<T[]> {
    if (!items || items.length === 0) return items;
    const autoIds = await this.getAutoBestsellerProductIds();
    if (autoIds.size === 0) return items;
    return items.map((item) => ({
      ...item,
      isBestSeller: Boolean(item.isBestSeller) || autoIds.has(String(item._id)),
    }));
  }

  /**
   * Finds legacy configurable parent product IDs whose embedded `variants` array is empty,
   * `allowBackorders` is false, and all child SKUs (or inline variation stocks) are out of stock.
   * Mirrors `getProductBySlug` child-stock hydration so out-of-stock configurable parents
   * never leak into storefront listings or aggregations.
   */
  static async getOutOfStockLegacyConfigurableIds(forceQuery = false): Promise<string[]> {
    const cacheKey = "products_out_of_stock_legacy_cfg_ids_v1";
    const cached = await getCache<string[]>(cacheKey);
    if (Array.isArray(cached)) return cached;

    try {
      const mongoose = await import("mongoose");
      const { ProductModel } = await import("./product.model");
      const isConnected = mongoose.default.connection?.readyState === 1;
      if ((!isConnected && !forceQuery) || typeof ProductModel?.find !== "function") {
        return [];
      }

      const legacyParents = (await ProductModel.find({
        status: { $nin: ["draft", "archived"] },
        visibility: { $nin: ["1", "Not Visible Individually"] },
        allowBackorders: { $ne: true },
        "variants.0": { $exists: false },
        configurableVariations: { $exists: true, $ne: "" },
        stockStatus: { $ne: 0 },
        qty: { $gt: 0 },
      })
        .select("_id sku configurableVariations")
        .lean()
        .exec()) as Array<{ _id?: unknown; sku?: string; configurableVariations?: string }>;

      if (!Array.isArray(legacyParents) || legacyParents.length === 0) {
        await setCache(cacheKey, [], PRODUCT_LIST_TTL);
        return [];
      }

      const parentParsed = legacyParents.map((parent) => {
        const entries = String(parent.configurableVariations || "")
          .split("|")
          .map((raw) => raw.trim())
          .filter(Boolean);
        const childSkus: string[] = [];
        let hasInlineStock = false;
        let anyInlineInStock = false;

        for (const entry of entries) {
          let sku = "";
          let varStock: number | null = null;
          for (const attr of entry.split(",")) {
            const [k, v] = attr.split("=");
            if (!k || v === undefined) continue;
            const kl = k.trim().toLowerCase();
            const vl = v.trim();
            if (kl === "sku" && vl) sku = vl;
            else if (kl === "qty" || kl === "quantity" || kl === "stock") {
              const parsed = Number(vl);
              if (Number.isFinite(parsed)) varStock = parsed;
            }
          }
          if (sku) childSkus.push(sku);
          if (varStock !== null) {
            hasInlineStock = true;
            if (varStock > 0) anyInlineInStock = true;
          }
        }

        return {
          id: String(parent._id),
          childSkus,
          hasInlineStock,
          anyInlineInStock,
        };
      });

      const allChildSkus = Array.from(
        new Set(parentParsed.flatMap((p) => p.childSkus))
      );

      const childInStockMap = new Map<string, boolean>();
      if (allChildSkus.length > 0) {
        const childDocs = (await ProductModel.find({ sku: { $in: allChildSkus } })
          .select("sku stockStatus qty status")
          .lean()
          .exec()) as Array<{ sku?: string; stockStatus?: number; qty?: number; status?: string }>;

        for (const c of childDocs || []) {
          if (!c?.sku) continue;
          const isChildInStock =
            c.status !== "archived" &&
            c.stockStatus !== 0 &&
            (typeof c.qty !== "number" || c.qty > 0);
          childInStockMap.set(c.sku.toLowerCase(), isChildInStock);
        }
      }

      const outOfStockIds: string[] = [];
      for (const p of parentParsed) {
        if (p.hasInlineStock && !p.anyInlineInStock) {
          outOfStockIds.push(p.id);
          continue;
        }
        const resolvedChildren = p.childSkus.filter((s) => childInStockMap.has(s.toLowerCase()));
        if (resolvedChildren.length > 0) {
          const anyChildInStock = resolvedChildren.some((s) => childInStockMap.get(s.toLowerCase()) === true);
          if (!anyChildInStock) {
            outOfStockIds.push(p.id);
          }
        }
      }

      await setCache(cacheKey, outOfStockIds, PRODUCT_LIST_TTL);
      return outOfStockIds;
    } catch {
      return [];
    }
  }

  /**
   * Resolves direct non-root parent (L1+) slugs from the cached category tree for
   * ALL L2+ categories present in a storefront query — covering both price-SEO L2s
   * (`best-helmets-under-rs-5000` -> `full-face-helmets`) AND model/custom L2s
   * (`buy-smk-stellar-helmets-online` -> `full-face-helmets`, `smk-allterra-helmets`
   * -> `off-road-helmets`, `smk-gullwing-helmets` -> `modular-helmets`).
   *
   * Returns `{}` cleanly for L0/L1 categories or when the tree is unavailable.
   */
  static async resolveCategoryParentOverrides(
    categoryParam?: string
  ): Promise<Record<string, string>> {
    const leafSlugs = extractCategoryLeafSlugs(categoryParam);
    if (leafSlugs.length === 0) return {};

    try {
      const { CategoryService } = await import("../category/category.service");
      const tree = await CategoryService.getCategoryTree("nav");
      if (!Array.isArray(tree) || tree.length === 0) return {};

      const overrides: Record<string, string> = {};
      for (const slug of leafSlugs) {
        const isPriceSeo = Boolean(parsePriceSeoCategory(slug));
        const directParent = isPriceSeo
          ? resolveDirectParentSlugInTree(tree, slug)
          : resolveDirectL1ParentSlugInTree(tree, slug);
        if (directParent) {
          overrides[slug] = directParent;
        }
      }
      return overrides;
    } catch {
      return {};
    }
  }

  /**
   * Backwards-compatible alias for `resolveCategoryParentOverrides`.
   */
  static async resolvePriceSeoParentOverrides(
    categoryParam?: string
  ): Promise<Record<string, string>> {
    return this.resolveCategoryParentOverrides(categoryParam);
  }

  static async getProducts(
    filters: Record<string, unknown>, 
    page: number, 
    limit: number,
    sort: Record<string, 1 | -1> = { createdAt: -1, _id: -1 },
    options: {
      bypassCache?: boolean;
      seoPrioritySlug?: string;
      searchQuery?: string;
      buildSearchFilters?: (relaxedQuery: string) => Record<string, unknown>;
    } = {}
  ): Promise<{ items: IProduct[]; totalCount: number }> {
    // When user selects "Sort by: Bestselling", filter to only Bestsellers (manual + delivered auto-bestsellers)
    let effectiveFilters = filters;
    if (sort && sort.isBestSeller === -1) {
      const autoIds = await this.getAutoBestsellerProductIds();
      const bestsellerOr: Record<string, unknown>[] = [{ isBestSeller: true }];
      if (autoIds.size > 0) {
        bestsellerOr.push({ _id: { $in: Array.from(autoIds) } });
      }
      const existingAnd = Array.isArray((filters as any).$and) ? (filters as any).$and : [];
      effectiveFilters = {
        ...filters,
        $and: [...existingAnd, { $or: bestsellerOr }],
      };
    }

    const bypassCache = Boolean(options?.bypassCache);
    if (bypassCache) {
      const skip = (page - 1) * limit;
      const [rawItems, totalCount] = await Promise.all([
        ProductRepository.findAll(effectiveFilters, skip, limit, sort),
        ProductRepository.count(effectiveFilters),
      ]);
      const items = await this.applyBestSellerFlags(rawItems);
      return { items, totalCount };
    }

    const outOfStockLegacyIds = await this.getOutOfStockLegacyConfigurableIds();
    if (outOfStockLegacyIds.length > 0) {
      const existingAnd = Array.isArray((effectiveFilters as any).$and) ? (effectiveFilters as any).$and : [];
      effectiveFilters = {
        ...effectiveFilters,
        $and: [...existingAnd, { _id: { $nin: outOfStockLegacyIds } }],
      };
    }

    // Deterministic serialization helper for cache key that preserves RegExp and nested objects
    const serializeFilter = (obj: any): string => {
      if (!obj || typeof obj !== "object") return String(obj);
      if (obj instanceof RegExp) return obj.toString();
      if (Array.isArray(obj)) return `[${obj.map(serializeFilter).join(",")}]`;
      return Object.entries(obj)
        .map(([k, v]) => `${k}:${serializeFilter(v)}`)
        .sort()
        .join(";");
    };

    const filterKey = serializeFilter(effectiveFilters);
    const seoPrioritySlug = options.seoPrioritySlug;
    const isDefaultFeaturedSort = sort && sort.createdAt === -1 && Object.keys(sort).length <= 2;
    const useSeoAdminPriority = Boolean(seoPrioritySlug && isDefaultFeaturedSort);
    const hasPriceSort = sort && (sort.basePrice === 1 || sort.basePrice === -1);
    const priceSortDayKey = hasPriceSort
      ? getIstTodayUtcMidnight().toISOString().slice(0, 10)
      : "";
    const cacheKey = `products_v28_${page}_${limit}_${filterKey}_${serializeFilter(sort)}_${useSeoAdminPriority ? seoPrioritySlug : ""}_${priceSortDayKey}`;
    const isCanonicalSwrListing = page <= 3 && !options.searchQuery && filterKey.length <= 240;

    const loadProductsPage = async (): Promise<{ items: IProduct[]; totalCount: number }> => {
      const skip = (page - 1) * limit;
      const countCacheKey = `products_count_v7_${filterKey}`;
      const cachedCount = await getCache(countCacheKey);

      let items: IProduct[];
      let totalCount: number;

      if (useSeoAdminPriority && seoPrioritySlug) {
        const { ProductModel } = await import("./product.model");
        const aggRes = await ProductModel.aggregate([
          { $match: effectiveFilters },
          {
            $addFields: {
              __seoAdminAssigned: {
                $cond: [
                  {
                    $or: [
                      { $in: [seoPrioritySlug, { $ifNull: ["$categorySlugs", []] }] },
                      { $eq: ["$categoryId", seoPrioritySlug] },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
          },
          { $sort: { __seoAdminAssigned: -1, ...sort } },
          {
            $facet: {
              items: [{ $skip: skip }, { $limit: limit }, { $project: { __seoAdminAssigned: 0 } }],
              total: [{ $count: "count" }],
            },
          },
        ]).exec();
        items = (aggRes?.[0]?.items || []) as IProduct[];
        totalCount = Number(aggRes?.[0]?.total?.[0]?.count || 0);
        await setCache(countCacheKey, totalCount, applyTtlJitter(PRODUCT_LIST_TTL));
      } else if (typeof cachedCount === "number") {
        totalCount = cachedCount;
        items =
          totalCount === 0 || skip >= totalCount
            ? []
            : await ProductRepository.findAll(effectiveFilters, skip, limit, sort);
      } else {
        [items, totalCount] = await Promise.all([
          ProductRepository.findAll(effectiveFilters, skip, limit, sort),
          ProductRepository.count(effectiveFilters),
        ]);
        await setCache(countCacheKey, totalCount, applyTtlJitter(PRODUCT_LIST_TTL));
      }

      const enrichedItems = await this.applyBestSellerFlags(items);
      return { items: enrichedItems, totalCount };
    };

    if (isCanonicalSwrListing) {
      const result = await getOrSetSWR<{ items: IProduct[]; totalCount: number }>(
        cacheKey,
        loadProductsPage,
        {
          softTtlSeconds: PRODUCT_LIST_TTL, // 5 min soft TTL
          hardTtlSeconds: 7200, // 2 hr hard TTL
          fetchTimeoutMs: 10000,
          lockTtlMs: 15000,
          namespace: "products",
          validate: (val) => Boolean(val && Array.isArray(val.items) && typeof val.totalCount === "number"),
        }
      );
      const flaggedItems = await this.applyBestSellerFlags(result.items || []);
      return {
        ...result,
        items: flaggedItems.map((item) => maskExpiredProductPricing(item)),
      };
    }

    const cached = await getCache<{ items: IProduct[]; totalCount: number }>(cacheKey);
    if (cached) {
      const flaggedItems = await this.applyBestSellerFlags(cached.items || []);
      return {
        ...cached,
        items: flaggedItems.map((item) => maskExpiredProductPricing(item)),
      };
    }

    const result = await loadProductsPage();
    const { items: enrichedItems, totalCount } = result;

    if (totalCount === 0 && options.searchQuery && options.buildSearchFilters) {
      const words = options.searchQuery.trim().split(/\s+/).filter(Boolean);
      if (words.length >= 2) {
        const candidates = Array.from(
          new Set(
            [
              words.length > 2 ? `${words[0]} ${words[words.length - 1]}` : "",
              words.slice(0, -1).join(" "),
              words[0],
              words[words.length - 1],
            ].filter((c) => c && c.toLowerCase() !== options.searchQuery!.trim().toLowerCase())
          )
        );

        for (const candidate of candidates) {
          const relaxedResult = await this.getProducts(
            options.buildSearchFilters(candidate),
            page,
            limit,
            sort,
            { bypassCache: false }
          );
          if (relaxedResult.totalCount > 0) {
            await setCache(cacheKey, relaxedResult, applyTtlJitter(PRODUCT_LIST_TTL));
            return relaxedResult;
          }
        }
      }
    }

    await setCache(cacheKey, result, applyTtlJitter(PRODUCT_LIST_TTL));
    return {
      ...result,
      items: enrichedItems.map((item) => maskExpiredProductPricing(item)),
    };
  }

  static async getProductBySlug(slug: string, options: { isAdmin?: boolean } = {}): Promise<IProduct> {
    const isAdmin = Boolean(options.isAdmin);
    const cacheKey = `product_slug_v7_${slug}`;

    const resolveProduct = async (): Promise<IProduct | null> => {
      let product = await ProductRepository.findBySlug(slug);
      if (!product) {
        product = await ProductRepository.findById(slug);
      }
      if (!product) return null;

    // DYNAMIC ORPHAN VARIANT RECOVERY:
    // If no variants are attached, we search the database for child variants 
    // using the explicit SKUs from configurableVariations (accurate mapping) 
    // or fallback to SKU prefix matching.
    if (!product.variants || product.variants.length === 0) {
      const { ProductModel } = await import("./product.model");
      let childSkus: string[] = [];
      const skuToAttributes: Record<string, any> = {};

      if (product.configurableVariations) {
        const variants = product.configurableVariations.split("|");
        for (const variant of variants) {
          const attrs = variant.split(",");
          let sku = "";
          const attributes: Record<string, string> = {};
          for (const attr of attrs) {
            const [key, value] = attr.split("=");
            if (!key || !value) continue;
            const k = key.trim().toLowerCase();
            const v = value.trim();
            if (k === "sku") {
              sku = v;
            } else if (k.includes("color") || k.includes("colour")) {
              attributes["color"] = v;
            } else {
              attributes[k] = v;
            }
          }
          if (sku) {
            childSkus.push(sku);
            skuToAttributes[sku] = attributes;
          }
        }
      }

      let children: any[] = [];
      if (childSkus.length > 0) {
        // Fast direct indexed B-Tree match first (<1ms)
        children = await ProductModel.find({ sku: { $in: childSkus } }).lean().exec();
        if (!children || children.length === 0) {
          const skuRegexes = childSkus.map(s => new RegExp(`^${s.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&')}$`, "i"));
          children = await ProductModel.find({ sku: { $in: skuRegexes } }).lean().exec();
        }
      } else if (product.productType === 'configurable' && product.sku) {
        const escapedSku = product.sku.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        children = await ProductModel.find({
          sku: { $regex: new RegExp(`^${escapedSku}[-_]`, "i") },
          productType: { $ne: "configurable" },
        }).lean().exec();
        children.forEach(c => {
          if (!skuToAttributes[c.sku]) {
            const parts = c.sku.replace(new RegExp(`^${escapedSku}[-_]`, "i"), "").split(/[-_]/).filter(Boolean);
            const attrs: Record<string, string> = {};
            if (parts[0]) attrs.color = parts[0];
            if (parts[1]) attrs.size = parts[1];
            skuToAttributes[c.sku] = attrs;
          }
        });
      }

      if (children && children.length > 0) {
        product.variants = children.map(c => ({
          id: c._id ? c._id.toString() : c.sku,
          sku: c.sku,
          price: c.basePrice || c.specialPrice || 0,
          specialPrice: c.specialPrice,
          specialPriceFromDate: c.specialPriceFromDate,
          specialPriceToDate: c.specialPriceToDate,
          stock: c.stockStatus === 0 ? 0 : (typeof c.qty === 'number' ? c.qty : 10),
          attributes: skuToAttributes[c.sku] || {},
          imageUrl: c.images?.[0]?.url
        }));

        if (!product.basePrice || product.basePrice === 0) {
          const validPrices = children.map(c => c.basePrice || resolveActiveSpecialPrice(c)).filter(p => p && p > 0);
          if (validPrices.length > 0) {
            product.basePrice = Math.min(...(validPrices as number[]));
          }
        }
      }
    }

    // SKU COLOR CODE → IMAGE URL LINKER
    // Problem: Some variants have imageUrl missing because the import script only
    // linked images for child product rows that existed separately in the CSV.
    // Variants parsed from the parent's configurableVariations string got no imageUrl.
    //
    // Fix: Extract the manufacturer color code from the variant SKU (e.g. "GL186" from
    // "GL186-XS-Green"), then find the matching image in product.images whose URL
    // contains that code (e.g. "_gl186_" in the filename). Works for ALL brands.
    if (product.variants && product.variants.length > 0 && product.images && product.images.length > 0) {
      const KNOWN_SIZES = new Set(['xs', 's', 'm', 'l', 'xl', 'xxl', 'xxxl', 'xxxxl', '2xl', '3xl', '4xl']);

      // Cache per color code so all sizes of the same color share the same imageUrl
      const colorCodeToImageUrl = new Map<string, string>();

      (product as any).variants.forEach((variant: any) => {
        if (variant.imageUrl || !variant.sku) return; // Already has image, skip

        const skuParts = variant.sku.split(/[-_]/);

        for (const part of skuParts) {
          const partLower = part.toLowerCase();

          if (KNOWN_SIZES.has(partLower)) continue;  // Skip known sizes (XS, S, M, L...)
          if (part.length < 3) continue;              // Skip very short tokens
          if (/^[a-z]+$/i.test(part)) continue;       // Skip pure color words like "Green", "Orange"

          // This looks like a manufacturer color code (letters + digits, e.g. GL186, MA216)
          if (colorCodeToImageUrl.has(partLower)) {
            variant.imageUrl = colorCodeToImageUrl.get(partLower);
            break;
          }

          const matchedImage = (product.images as any[]).find((img: any) =>
            img.url && img.url.toLowerCase().includes(partLower)
          );

          if (matchedImage) {
            variant.imageUrl = matchedImage.url;
            colorCodeToImageUrl.set(partLower, matchedImage.url);
            break;
          }
        }
      });
    }

    // LINK VARIANT IMAGES FROM colorImages & SYNC COLOR IMAGES TO PRODUCT GALLERY
    if (product.colorImages) {
      const cMap: Record<string, string> = product.colorImages instanceof Map
        ? Object.fromEntries(product.colorImages)
        : (product.colorImages as Record<string, string>);
      (product as any).colorImages = cMap;

      // 1. Assign imageUrl to variants lacking one if their color matches colorImages
      if (product.variants && product.variants.length > 0) {
        (product as any).variants.forEach((variant: any) => {
          if (variant.imageUrl) return;
          const vColor = variant.attributes instanceof Map
            ? (variant.attributes.get('color') || variant.attributes.get('colour'))
            : (variant.attributes?.color || variant.attributes?.colour);
          if (vColor) {
            const vColorStr = String(vColor).trim().toLowerCase();
            const matchedKey = Object.keys(cMap).find(k => k.trim().toLowerCase() === vColorStr);
            if (matchedKey && cMap[matchedKey]) {
              variant.imageUrl = cMap[matchedKey];
            }
          }
        });
      }

      // 2. Ensure each colorImage exists in product.images with descriptive altText
      if (product.images && Array.isArray(product.images)) {
        const existingUrls = new Set(
          (product.images as any[])
            .map((img: any) => (img.url ? img.url.split('?')[0].replace('http://', 'https://').trim().toLowerCase() : ''))
        );

        // Normalize color matching to avoid adding duplicates if an image for that color already exists in product.images
        const existingColors = new Set(
          (product.images as any[])
            .map((img: any) => {
              const alt = (img.altText || '').toLowerCase();
              const match = alt.match(/-(?:\s*)(.+)$/);
              return match ? match[1].trim().toLowerCase() : '';
            })
            .filter(Boolean)
        );

        Object.entries(cMap).forEach(([colorName, colorUrl]) => {
          if (typeof colorUrl === 'string' && colorUrl) {
            const cleanUrl = colorUrl.split('?')[0].replace('http://', 'https://').trim().toLowerCase();
            const colorLower = colorName.trim().toLowerCase();
            if (!existingUrls.has(cleanUrl) && !existingColors.has(colorLower)) {
              (product.images as any[]).push({
                id: `color-${colorName.toLowerCase().replace(/[^a-z0-9]/g, '-')}`,
                url: colorUrl,
                altText: `${product.name} - ${colorName}`,
              });
              existingUrls.add(cleanUrl);
              existingColors.add(colorLower);
            }
          }
        });
      }
    }

    // DYNAMIC BRAND + CATEGORY RESOLUTION IN PARALLEL (Eliminates sequential DB waterfalls)
    let brandName = product.brand || (product.attributes && ((product.attributes as any).brand || (product.attributes as any).Brand)) || "";
    let brandSlug = product.brandSlug;
    let brandLogo = product.brandLogo;

    const resolveBrandTask = async () => {
      if (!brandSlug && (product.brandId || brandName)) {
        try {
          const { BrandService } = await import("../brand/brand.service");
          const allBrands = (await BrandService.getAllBrands(true)) as any[];
          let brandDoc: any = null;

          if (product.brandId && allBrands.length > 0) {
            brandDoc = allBrands.find((b) => String(b._id) === String(product.brandId));
          }
          if (!brandDoc && brandName && allBrands.length > 0) {
            brandDoc = resolveBrandAliasMatch(String(brandName), allBrands).match;
          }

          if (!brandDoc) {
            const { BrandModel } = await import("../brand/brand.model");
            const mongoose = await import("mongoose");
            if (product.brandId && mongoose.default.isValidObjectId(product.brandId)) {
              const byIdDoc: any = await BrandModel.findById(product.brandId).lean().exec();
              if (byIdDoc && !byIdDoc.isDeleted) {
                brandDoc = byIdDoc;
              }
            }
            if (!brandDoc && brandName) {
              const cleanBrand = String(brandName).trim();
              const escapeRegex = (s: string) => s.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&");
              const lookupTerms = getBrandLookupTerms(cleanBrand);
              const matchedDocs: any[] = await BrandModel.find({
                isDeleted: { $ne: true },
                $or: [
                  { slug: { $in: lookupTerms } },
                  { aliases: { $in: lookupTerms } },
                  { name: new RegExp(`^${escapeRegex(cleanBrand)}$`, "i") },
                ],
              }).lean().exec();
              brandDoc = resolveBrandAliasMatch(cleanBrand, matchedDocs).match || matchedDocs[0] || null;
            }
          }

          if (brandDoc) {
            brandName = brandDoc.name || brandName;
            brandSlug = brandDoc.slug;
            brandLogo = brandDoc.logo;
          } else if (brandName) {
            brandSlug = slugify(String(brandName).trim());
          }
        } catch {
          if (brandName && !brandSlug) {
            brandSlug = slugify(String(brandName).trim());
          }
        }
      }
    };

    // DYNAMIC CATEGORY & SUBCATEGORY RESOLUTION
    let categoryName = (product as any).category || "";
    let categorySlug = (product as any).categorySlug || "";
    let subCategoryName = (product as any).subCategory || "";
    let subCategorySlug = (product as any).subCategorySlug || "";
    const categoryHierarchy: Array<{ name: string; slug: string }> = [];
    let resolvedSpecTemplate: ISpecFieldDefinition[] = [];

    const resolveCategoryTask = async () => {
      try {
        const { CategoryModel } = await import("../category/category.model");
        const { CategoryRepository } = await import("../category/category.repository");
        const { LEAF_TO_PARENT_MAP } = await import("./product.category-constants");
        const mongoose = await import("mongoose");
        const candidateSlugs = [
          product.categoryId,
          ...(Array.isArray(product.categorySlugs) ? product.categorySlugs : []),
        ].filter((s): s is string => typeof s === "string" && s.trim().length > 0);

    // Split on non-escaped slashes only so Magento escaped slashes like "Bags \/ Luggage" stay whole
    const resolvedCategoryParts = (rawCats: string): string[] =>
      rawCats
        .replace(/\\\/|\\\//g, " ")
        .split("/")
        .map((p: string) => slugify(p.trim()))
        .filter((p: string) => p && !p.includes("root") && !p.includes("default"));

    const explicitOrConditions: any[] = [];
    if (candidateSlugs.length > 0) {
      explicitOrConditions.push({ slug: { $in: candidateSlugs } });
    }
    const candidateObjectIds = new Set<string>();
    if (product.categoryId && mongoose.default.isValidObjectId(product.categoryId)) {
      candidateObjectIds.add(String(product.categoryId));
    }
    if (Array.isArray((product as any).categoryIds)) {
      for (const cid of (product as any).categoryIds) {
        if (typeof cid === "string" && mongoose.default.isValidObjectId(cid)) {
          candidateObjectIds.add(cid);
        }
      }
    }
    if (candidateObjectIds.size > 0) {
      explicitOrConditions.push({ _id: { $in: Array.from(candidateObjectIds) } });
    }

        let matchedCats: any[] = [];
        let primaryCat: any = null;
        let subCat: any = null;
        let parentCat: any = null;
        let directCat: any = null;
        if (explicitOrConditions.length > 0) {
          matchedCats = await CategoryModel.find({ $or: explicitOrConditions }).lean().exec();
        }
        // Only fall back to legacy magentoCategories when no explicit DB categories matched,
        // preventing stale Magento paths from hijacking the product's assigned template.
        if (matchedCats.length === 0 && product.magentoCategories) {
          const legacySlugs = product.magentoCategories.split(",").flatMap(resolvedCategoryParts);
          const uniqueLegacy = Array.from(new Set(legacySlugs.filter(Boolean)));
          if (uniqueLegacy.length > 0) {
            matchedCats = await CategoryModel.find({ slug: { $in: uniqueLegacy } }).lean().exec();
          }
        }

        if (product.categoryId) {
          const catIdStr = String(product.categoryId).trim().toLowerCase();
          primaryCat = matchedCats.find(
            (c) =>
              String(c._id) === String(product.categoryId) ||
              (c.slug && String(c.slug).toLowerCase() === catIdStr)
          );
          if (!primaryCat) {
            primaryCat = await CategoryRepository.findById(String(product.categoryId)).catch(() => null);
          }
        }

        if (matchedCats.length > 0) {
          // Find if any matched category has a parentId (meaning it's a subcategory)
          subCat = matchedCats.find((c) => c.parentId && String(c.parentId).trim() !== "");
          if (subCat) {
            subCategoryName = subCat.name;
            subCategorySlug = subCat.slug;

            // Find its parent category (either already in matchedCats or by parentId / slug)
            parentCat = matchedCats.find(
              (c) =>
                c._id?.toString() === subCat.parentId ||
                c.slug === subCat.parentId ||
                (LEAF_TO_PARENT_MAP[subCat.slug] && c.slug === LEAF_TO_PARENT_MAP[subCat.slug])
            );

            if (!parentCat && subCat.parentId) {
              parentCat = await CategoryModel.findOne({
                $or: [
                  ...(mongoose.default.isValidObjectId(subCat.parentId) ? [{ _id: subCat.parentId }] : []),
                  { slug: subCat.parentId }
                ]
              }).lean().exec();
            }
            if (!parentCat && LEAF_TO_PARENT_MAP[subCat.slug]) {
              parentCat = await CategoryModel.findOne({ slug: LEAF_TO_PARENT_MAP[subCat.slug] }).lean().exec();
            }

            if (parentCat) {
              if (LEAF_TO_PARENT_MAP[parentCat.slug]) {
                const topSlug = LEAF_TO_PARENT_MAP[parentCat.slug];
                const topCat: any = await CategoryModel.findOne({ slug: topSlug }).lean().exec();
                categoryName = topCat ? topCat.name : topSlug.replace(/[-_]/g, " ").replace(/\b\w/g, (l) => l.toUpperCase());
                categorySlug = topSlug;
                subCategoryName = parentCat.name;
                subCategorySlug = `${topSlug}/${parentCat.slug}`;
              } else {
                categoryName = parentCat.name;
                categorySlug = parentCat.slug;
                subCategorySlug = `${parentCat.slug}/${subCat.slug}`;
              }
            } else if (LEAF_TO_PARENT_MAP[subCat.slug]) {
              const pSlug = LEAF_TO_PARENT_MAP[subCat.slug];
              categorySlug = pSlug;
              categoryName = pSlug.replace(/[-_]/g, " ").replace(/\b\w/g, (l) => l.toUpperCase());
              subCategorySlug = `${pSlug}/${subCat.slug}`;
            }
          } else {
            // All matched are top-level or primary
            const fallbackPrimary = primaryCat || matchedCats[0];
            categoryName = fallbackPrimary.name;
            categorySlug = fallbackPrimary.slug;
          }
        }

        // If not resolved from DB categories, check LEAF_TO_PARENT_MAP
        if (!categoryName && product.categoryId && LEAF_TO_PARENT_MAP[product.categoryId]) {
          const parentSlugCandidate = LEAF_TO_PARENT_MAP[product.categoryId];
          categorySlug = parentSlugCandidate;
          categoryName = parentSlugCandidate.replace(/[-_]/g, " ").replace(/\b\w/g, (l) => l.toUpperCase());
          subCategorySlug = `${parentSlugCandidate}/${product.categoryId}`;
          subCategoryName = product.categoryId.replace(/[-_]/g, " ").replace(/\b\w/g, (l) => l.toUpperCase());
        }

        // If still not resolved, check legacy magentoCategories
        if (!categoryName && product.magentoCategories) {
          const firstCat = product.magentoCategories.split(",")[0];
          const token = "__ESC_SLASH__";
          const parts = firstCat
            .replace(/\\\/|\\\//g, token)
            .split("/")
            .map((p) => p.replace(new RegExp(token, "g"), "/").trim())
            .filter((p) => p && !p.toLowerCase().includes("root") && !p.toLowerCase().includes("default"));

          if (parts.length >= 2) {
            const firstSlug = slugify(parts[0]);
            const lastSlug = slugify(parts[parts.length - 1]);
            if (LEAF_TO_PARENT_MAP[firstSlug]) {
              const topSlug = LEAF_TO_PARENT_MAP[firstSlug];
              categorySlug = topSlug;
              categoryName = topSlug.replace(/[-_]/g, " ").replace(/\b\w/g, (l) => l.toUpperCase());
              subCategoryName = parts[0];
              subCategorySlug = `${topSlug}/${firstSlug}`;
            } else {
              categoryName = parts[0];
              categorySlug = firstSlug;
              subCategoryName = parts[parts.length - 1];
              subCategorySlug = `${categorySlug}/${lastSlug}`;
            }
          } else if (parts.length === 1) {
            const s = slugify(parts[0]);
            if (LEAF_TO_PARENT_MAP[s]) {
              const topSlug = LEAF_TO_PARENT_MAP[s];
              categorySlug = topSlug;
              categoryName = topSlug.replace(/[-_]/g, " ").replace(/\b\w/g, (l) => l.toUpperCase());
              subCategoryName = parts[0];
              subCategorySlug = `${topSlug}/${s}`;
            } else {
              categoryName = parts[0];
              categorySlug = s;
            }
          }
        }

        if (categoryName) {
          categoryHierarchy.push({ name: categoryName, slug: categorySlug });
        }
        if (subCategoryName) {
          categoryHierarchy.push({ name: subCategoryName, slug: subCategorySlug });
        }

        // Ensure direct/parent category record is resolved when alias slugs or parentId differ from matchedCats
        if (!parentCat && primaryCat?.parentId) {
          parentCat = await CategoryRepository.findById(String(primaryCat.parentId)).catch(() => null);
        }
        let directSubCat: any = null;
        if (categorySlug && (!primaryCat || primaryCat.slug !== categorySlug)) {
          directCat = await CategoryRepository.findBySlug(categorySlug).catch(() => null);
        }
        if (subCategorySlug) {
          const leafSubSlug = subCategorySlug.split("/").filter(Boolean).pop();
          if (
            leafSubSlug &&
            !matchedCats.some((c) => c.slug && String(c.slug).toLowerCase() === leafSubSlug.toLowerCase())
          ) {
            directSubCat = await CategoryRepository.findBySlug(leafSubSlug).catch(() => null);
          }
        }
        if (!directCat && directSubCat) {
          directCat = directSubCat;
        }

        // DYNAMIC SIZE CHART RESOLUTION:
        // 1. If product has no explicit sizeChart, check legacy Magento attributes (e.g. size_chart_01, sizechart)
        if (!product.sizeChart && !product.size_chart) {
          if (product.attributes && typeof product.attributes === "object") {
            for (const [k, v] of Object.entries(product.attributes)) {
              const lowerK = k.toLowerCase();
              if (lowerK.startsWith("size_chart") || lowerK.startsWith("sizechart")) {
                if (v && typeof v === "string" && v.trim()) {
                  product.sizeChart = v.trim();
                  break;
                }
              }
            }
          }
        }

        // 2. If still empty, automatically inherit from its subcategory or parent category.
        if (!product.sizeChart && !product.size_chart) {
          const getCatChart = (c: any) => (c ? (c.sizeChart || c.size_chart) : undefined);
          const inheritedChart =
            getCatChart(primaryCat) ||
            getCatChart(subCat) ||
            getCatChart(parentCat) ||
            (matchedCats.find((c) => getCatChart(c)) ? getCatChart(matchedCats.find((c) => getCatChart(c))) : undefined) ||
            getCatChart(directCat);

          if (inheritedChart) {
            product.sizeChart = inheritedChart;
          }
        }

        // CATEGORY SPECIFICATIONS & ATTRIBUTES TEMPLATE RESOLUTION:
        // Resolve strictly from the product's category template (specDefinitions / blueprint),
        // ordered from most specific (subcategory / primary) to parent category.
        // Order matched categories from deepest leaf to shallowest ancestor so child templates take precedence
        const matchedParentIds = new Set(
          matchedCats.map((c) => (c.parentId ? String(c.parentId).trim() : "")).filter(Boolean)
        );
        const orderedMatchedCats = [...matchedCats].sort((a, b) => {
          const aIsLeaf = !matchedParentIds.has(String(a._id)) && !matchedParentIds.has(String(a.slug));
          const bIsLeaf = !matchedParentIds.has(String(b._id)) && !matchedParentIds.has(String(b.slug));
          if (aIsLeaf !== bIsLeaf) return aIsLeaf ? -1 : 1;
          const aHasParent = Boolean(a.parentId && String(a.parentId).trim() !== "");
          const bHasParent = Boolean(b.parentId && String(b.parentId).trim() !== "");
          if (aHasParent !== bHasParent) return aHasParent ? -1 : 1;
          const aHasSpecs = Array.isArray(a.specDefinitions) && a.specDefinitions.length > 0 ? 1 : 0;
          const bHasSpecs = Array.isArray(b.specDefinitions) && b.specDefinitions.length > 0 ? 1 : 0;
          return bHasSpecs - aHasSpecs;
        });

        const isSubCatChildOfPrimary = Boolean(
          subCat &&
            primaryCat &&
            String(subCat._id) !== String(primaryCat._id) &&
            (String(subCat.parentId || "").trim() === String(primaryCat._id) ||
              (primaryCat.slug &&
                String(subCat.parentId || "").trim().toLowerCase() === String(primaryCat.slug).toLowerCase()) ||
              (subCat.slug && primaryCat.slug && LEAF_TO_PARENT_MAP[subCat.slug] === primaryCat.slug))
        );
        const isPrimaryAncestorOfMatched = Boolean(
          primaryCat &&
            (matchedParentIds.has(String(primaryCat._id)) ||
              (primaryCat.slug && matchedParentIds.has(String(primaryCat.slug))))
        );
        const rawChain =
          isSubCatChildOfPrimary || isPrimaryAncestorOfMatched
            ? [...orderedMatchedCats, directSubCat, subCat, primaryCat, parentCat, directCat]
            : primaryCat
            ? [primaryCat, directSubCat, subCat, parentCat, ...orderedMatchedCats, directCat]
            : [directSubCat, subCat, parentCat, ...orderedMatchedCats, directCat];
        const categoryChain: any[] = [];
        const seenCatKeys = new Set<string>();
        for (const cat of rawChain) {
          if (!cat) continue;
          const key = String(cat._id || cat.slug || cat.name || "");
          if (key && !seenCatKeys.has(key)) {
            seenCatKeys.add(key);
            categoryChain.push(cat);
          }
        }

        resolvedSpecTemplate = resolveCategorySpecDefinitions({
          categories: categoryChain,
          productAttributeSetCode: product.attributeSetCode || (product.attributes as any)?.attribute_set_code,
          fallbackHints: [
            subCategorySlug,
            categorySlug,
            product.categoryId,
            subCategoryName,
            categoryName,
          ],
        });
      } catch {
        // Non-blocking fallback to blueprint detection from product hints
        resolvedSpecTemplate = resolveCategorySpecDefinitions({
          categories: [],
          productAttributeSetCode: product.attributeSetCode || (product.attributes as any)?.attribute_set_code,
          fallbackHints: [
            subCategorySlug,
            categorySlug,
            product.categoryId,
            subCategoryName,
            categoryName,
          ],
        });
      }
    };

    await Promise.all([resolveBrandTask(), resolveCategoryTask()]);

    if (brandName) product.brand = String(brandName).trim();
    if (brandSlug) product.brandSlug = brandSlug;
    if (brandLogo) product.brandLogo = brandLogo;

    if (categoryName) (product as any).category = categoryName;
    if (categorySlug) (product as any).categorySlug = categorySlug;
    if (subCategoryName) (product as any).subCategory = subCategoryName;
    if (subCategorySlug) (product as any).subCategorySlug = subCategorySlug;
    if (categoryHierarchy.length > 0) (product as any).categoryHierarchy = categoryHierarchy;
    product.categorySpecTemplate = resolvedSpecTemplate;
    product.specifications = buildSpecificationsFromTemplate(resolvedSpecTemplate, product.attributes, {
      extractionMode: "suggest",
      categoryHint: [subCategoryName, categoryName, subCategorySlug, categorySlug]
        .filter(Boolean)
        .join(" "),
      name: product.name,
      shortDescription: product.shortDescription || (product as any).short_description,
      description: product.description,
      brand: brandName || product.brand,
      gender: product.gender,
      countryOfManufacture: product.countryOfManufacture,
      weight: product.weight,
      weightUnit: (product as any).weightUnit,
      length: (product as any).length,
      breadth: (product as any).breadth,
      height: (product as any).height,
      dimensionUnit: (product as any).dimensionUnit,
      variants: product.variants as any[],
      customSpecs: (product as any).customSpecs,
    });

      return product;
    };

    if (isAdmin) {
      const product = await resolveProduct();
      if (!product) throw new NotFoundError("Product");
      return product;
    }

    const product = await getOrSetSWR<IProduct | null>(cacheKey, resolveProduct, {
      softTtlSeconds: 600, // 10 min soft TTL
      hardTtlSeconds: 7200, // 2 hr hard TTL (top 50 stay continuously warm; cold products expire sooner to protect 256MB Redis)
      fetchTimeoutMs: 10000,
      lockTtlMs: 15000,
      namespace: "product",
      negativeTtlSeconds: 90, // Cache non-existent product slugs for 90s against bot scans
      validate: (val) => Boolean(val && ((val as any)._id || (val as any).id || val.slug)),
    });
    if (!product) throw new NotFoundError("Product");
    return maskExpiredProductPricing(product);
  }

  static async getProductsBySkus(skus: string[], inStockOnly = true): Promise<IProduct[]> {
    if (!skus || skus.length === 0) return [];

    const cleanSkus = skus
      .join(",")
      .split(",")
      .map(s => s.trim())
      .filter(Boolean);

    const docs = await ProductRepository.findBySkus(cleanSkus, inStockOnly);
    return docs.map((doc) => maskExpiredProductPricing(doc));
  }

  /**
   * Kit Recommendation Engine — accuracy first, no fallback.
   * Only returns relatedSkus products if they exist in DB.
   * If relatedSkus not configured or not found in DB → returns empty array.
   * No smart matching, no upsellSkus fallback.
   */
  static async getKitRecommendations(slugOrId: string): Promise<IProduct[]> {
    const cacheKey = `product_kit_v5_${slugOrId}`;
    const cached = await getCache(cacheKey);
    if (cached) return (cached as IProduct[]).map((doc) => maskExpiredProductPricing(doc));

    let product: IProduct | null = (await getCache(`product_slug_v7_${slugOrId}`)) as IProduct | null;
    if (!product && slugOrId.match(/^[0-9a-fA-F]{24}$/)) {
      product = await ProductRepository.findById(slugOrId);
    }
    if (!product) {
      product = await ProductRepository.findBySlug(slugOrId);
    }
    if (!product) return [];

    let kitProducts: IProduct[] = [];

    // Strictly Admin DB Truth: Only return in-stock products explicitly configured in relatedSkus
    if (product.relatedSkus && product.relatedSkus.length > 0) {
      const cleanSkus = product.relatedSkus
        .join(",")
        .split(",")
        .map(s => s.trim())
        .filter(Boolean);
      if (cleanSkus.length > 0) {
        kitProducts = await ProductRepository.findBySkus(cleanSkus, true);
      }
    }

    await setCache(cacheKey, kitProducts, PRODUCT_DETAIL_TTL);
    return kitProducts.map((doc) => maskExpiredProductPricing(doc));
  }

  /**
   * Picks 1 random in-stock non-helmet riding gear product per hot category.
   * Uses a cached per-category candidate pool in Redis to stay fast while rotating on every request.
   */
  static async getBrowseRidingGear(options: {
    limit?: number;
    excludeIds?: string[];
    excludeSlugs?: string[];
  } = {}): Promise<BrowseGearProduct[]> {
    const limit = Math.min(16, Math.max(1, options.limit ?? 8));
    const excludeIds = options.excludeIds || [];
    const excludeSlugs = options.excludeSlugs || [];
    const poolCacheKey = "products_browse_gear_pool_v4";

    let pools = (await getCache(poolCacheKey)) as BrowseGearCategoryPool[] | null;

    if (!Array.isArray(pools) || pools.length === 0) {
      let categories: any[] = [];
      try {
        const { CategoryRepository } = await import("../category/category.repository");
        categories = await CategoryRepository.findAll();
      } catch {
        categories = [];
      }

      const descriptors = buildBrowseGearCategoryDescriptors(categories);
      const rawPools = await Promise.all(
        descriptors.map(async (rule) => {
          try {
            const filter = buildCategoryPoolFilter(rule);
            const docs = await ProductRepository.findAll(filter, 0, 24, {
              salesCount: -1,
              isFeatured: -1,
              createdAt: -1,
            });
            const candidates = (docs || []).filter((doc) =>
              rule.explicitAdminHot ? hasValidBrowseProductImage(doc) : !isExcludedBrowseProduct(doc)
            );
            return {
              id: rule.id,
              label: rule.label,
              candidates,
              explicitAdminHot: rule.explicitAdminHot,
            };
          } catch (err: any) {
            logger.warn("Failed fetching Browse Riding Gear pool for category", {
              category: rule.label,
              error: err?.message,
            });
            return {
              id: rule.id,
              label: rule.label,
              candidates: [],
              explicitAdminHot: rule.explicitAdminHot,
            };
          }
        })
      );

      pools = rawPools.filter((p) => p.candidates.length > 0);
      if (pools.length > 0) {
        await setCache(poolCacheKey, pools, 900);
      }
    }

    return pickRandomPerCategory(pools || [], limit, excludeIds, excludeSlugs).map((item) =>
      maskExpiredProductPricing(item)
    );
  }

  /**
   * Upsell Recommendation Engine — "You May Also Like".
   * 1. Returns upsellSkus products if configured.
   * 2. If fewer than 6 items, recommends alternative products from the same category or brand.
   */
  static async getUpsellRecommendations(slugOrId: string): Promise<IProduct[]> {
    const cacheKey = `product_upsell_v5_${slugOrId}`;
    const cached = await getCache(cacheKey);
    if (cached) return (cached as IProduct[]).map((doc) => maskExpiredProductPricing(doc));

    let product: IProduct | null = (await getCache(`product_slug_v7_${slugOrId}`)) as IProduct | null;
    if (!product && slugOrId.match(/^[0-9a-fA-F]{24}$/)) {
      product = await ProductRepository.findById(slugOrId);
    }
    if (!product) {
      product = await ProductRepository.findBySlug(slugOrId);
    }
    if (!product) return [];

    let upsellProducts: IProduct[] = [];

    // Strictly Admin DB Truth: Only return in-stock products explicitly configured in upsellSkus
    if (product.upsellSkus && product.upsellSkus.length > 0) {
      const cleanSkus = product.upsellSkus
        .join(",")
        .split(",")
        .map(s => s.trim())
        .filter(Boolean);
      if (cleanSkus.length > 0) {
        upsellProducts = await ProductRepository.findBySkus(cleanSkus, true);
      }
    }

    await setCache(cacheKey, upsellProducts, PRODUCT_DETAIL_TTL);
    return upsellProducts.map((doc) => maskExpiredProductPricing(doc));
  }

  /**
   * Cross-Sell Recommendation Engine — "Frequently Bought Together".
   * 1. Returns crosssellSkus products if configured.
   * 2. If fewer than 6 items, recommends essential rider accessories & maintenance care products.
   */
  static async getCrossSellRecommendations(slugOrId: string): Promise<IProduct[]> {
    const cacheKey = `product_crosssell_v4_${slugOrId}`;
    const cached = await getCache(cacheKey);
    if (cached) return (cached as IProduct[]).map((doc) => maskExpiredProductPricing(doc));

    let product: IProduct | null = (await getCache(`product_slug_v7_${slugOrId}`)) as IProduct | null;
    if (!product && slugOrId.match(/^[0-9a-fA-F]{24}$/)) {
      product = await ProductRepository.findById(slugOrId);
    }
    if (!product) {
      product = await ProductRepository.findBySlug(slugOrId);
    }
    if (!product) return [];

    let crossSellProducts: IProduct[] = [];

    // Strictly Admin DB Truth: Only return in-stock products explicitly configured in crosssellSkus
    if (product.crosssellSkus && product.crosssellSkus.length > 0) {
      const cleanSkus = product.crosssellSkus
        .join(",")
        .split(",")
        .map(s => s.trim())
        .filter(Boolean);
      if (cleanSkus.length > 0) {
        crossSellProducts = await ProductRepository.findBySkus(cleanSkus, true);
      }
    }

    await setCache(cacheKey, crossSellProducts, PRODUCT_DETAIL_TTL);
    return crossSellProducts.map((doc) => maskExpiredProductPricing(doc));
  }

  static async getAggregations(filters: Record<string, unknown> = {}, categorySlug?: string, rawActiveFilters?: any): Promise<any> {
    const serializeFilter = (obj: any): string => {
      if (!obj || typeof obj !== "object") return String(obj);
      if (obj instanceof RegExp) return obj.toString();
      if (Array.isArray(obj)) return `[${obj.map(serializeFilter).join(",")}]`;
      return Object.entries(obj).map(([k, v]) => `${k}:${serializeFilter(v)}`).sort().join(";");
    };

    const priceSeoParentOverrides = await this.resolveCategoryParentOverrides(
      rawActiveFilters?.category || categorySlug
    );
    const cacheKey = `aggs_v53_${categorySlug || 'all'}_${serializeFilter(rawActiveFilters || {})}_${serializeFilter(priceSeoParentOverrides)}`;
    const cached = await getCache(cacheKey);
    if (cached) return cached;

    const { ProductModel } = await import("./product.model");
    const outOfStockLegacyIds = await this.getOutOfStockLegacyConfigurableIds();
    
    const baseFilters: any = {
      status: { $nin: ["draft", "archived"] },
      visibility: { $nin: ["1", "Not Visible Individually"] },
      ...(outOfStockLegacyIds.length > 0 ? { _id: { $nin: outOfStockLegacyIds } } : {}),
      $and: [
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
                { qty: { $gt: 0 } }
              ]
            }
          ]
        }
      ]
    };
    
    if (rawActiveFilters?.category) {
      const rawSlugs = String(rawActiveFilters.category).split(",").map((s: string) => s.trim()).filter(Boolean);
      const buildLeafAggCondition = (slugStr: string, includeParentScope = false) => {
        const searchSlugs = buildSearchSlugs(slugStr);
        const categoryMatchCondition = { categorySlugs: { $in: searchSlugs } };
        const excludeConditions = applyForcedCategoryGuardOverride(
          slugStr,
          buildCategoryExclusionConditions(slugStr)
        );
        const hiddenCategoryCondition = buildHiddenCategoryCondition(slugStr);
        const parts: any[] = [categoryMatchCondition, ...excludeConditions];
        if (hiddenCategoryCondition) parts.push(hiddenCategoryCondition);
        const parentOverride = includeParentScope ? priceSeoParentOverrides[slugStr] : undefined;
        if (parentOverride && parentOverride !== slugStr) {
          parts.push(
            ...applyForcedCategoryGuardOverride(
              parentOverride,
              buildCategoryExclusionConditions(parentOverride),
              [slugStr]
            )
          );
          const parentHiddenCond = buildParentHiddenCategoryCondition(slugStr, parentOverride);
          if (parentHiddenCond) parts.push(parentHiddenCond);
        }
        return parts.length === 1 ? parts[0] : { $and: parts };
      };
      const buildAggCatCondition = (rawCat: string) => {
        let cleanSlug = rawCat.toLowerCase().trim();
        if (cleanSlug.includes('/')) {
          cleanSlug = cleanSlug.split('/').pop() || cleanSlug;
        }
        const priceSeo = parsePriceSeoCategory(cleanSlug);
        if (!priceSeo) {
          return buildLeafAggCondition(cleanSlug, true);
        }
        const effectiveParentSlug = priceSeoParentOverrides[cleanSlug] || priceSeo.parentSlug;
        const parentCond = buildLeafAggCondition(effectiveParentSlug);
        const priceCond = buildPriceRangeFilterCondition(priceSeo.minPrice, priceSeo.maxPrice, false);
        const priceSeoOr = {
          $or: [
            { categorySlugs: cleanSlug },
            { categoryId: cleanSlug },
            { $and: [parentCond, priceCond] },
          ],
        };
        const priceSeoHiddenCond = buildHiddenCategoryCondition(cleanSlug);
        const priceSeoParts: any[] = [priceSeoOr];
        if (priceSeoHiddenCond) priceSeoParts.push(priceSeoHiddenCond);
        if (priceSeoParentOverrides[cleanSlug] && !isL0RootCategorySlug(effectiveParentSlug)) {
          priceSeoParts.push(
            ...applyForcedCategoryGuardOverride(
              effectiveParentSlug,
              buildCategoryExclusionConditions(effectiveParentSlug),
              [cleanSlug]
            )
          );
          const parentHiddenCond = buildParentHiddenCategoryCondition(cleanSlug, effectiveParentSlug);
          if (parentHiddenCond) priceSeoParts.push(parentHiddenCond);
        }
        return priceSeoParts.length === 1 ? priceSeoParts[0] : { $and: priceSeoParts };
      };
      if (rawSlugs.length === 1) {
        let cleanSlug = rawSlugs[0].toLowerCase().trim();
        if (cleanSlug.includes('/')) {
          cleanSlug = cleanSlug.split('/').pop() || cleanSlug;
        }
        const priceSeo = parsePriceSeoCategory(cleanSlug);
        if (priceSeo) {
          const effectiveParentSlug = priceSeoParentOverrides[cleanSlug] || priceSeo.parentSlug;
          const parentCond = buildLeafAggCondition(effectiveParentSlug);
          const priceCond = buildPriceRangeFilterCondition(priceSeo.minPrice, priceSeo.maxPrice, false);
          const priceSeoOr = {
            $or: [
              { categorySlugs: cleanSlug },
              { categoryId: cleanSlug },
              { $and: [parentCond, priceCond] },
            ],
          };
          const priceSeoHiddenCond = buildHiddenCategoryCondition(cleanSlug);
          baseFilters.$and.push(priceSeoOr);
          if (priceSeoHiddenCond) {
            baseFilters.$and.push(priceSeoHiddenCond);
          }
          if (priceSeoParentOverrides[cleanSlug] && !isL0RootCategorySlug(effectiveParentSlug)) {
            const parentExcludes = applyForcedCategoryGuardOverride(
              effectiveParentSlug,
              buildCategoryExclusionConditions(effectiveParentSlug),
              [cleanSlug]
            );
            if (parentExcludes.length > 0) {
              baseFilters.$and.push(...parentExcludes);
            }
            const parentHiddenCond = buildParentHiddenCategoryCondition(cleanSlug, effectiveParentSlug);
            if (parentHiddenCond) {
              baseFilters.$and.push(parentHiddenCond);
            }
          }
        } else {
          const searchSlugs = buildSearchSlugs(cleanSlug);
          const categoryMatchCondition = { categorySlugs: { $in: searchSlugs } };
          const excludeConditions = applyForcedCategoryGuardOverride(
            cleanSlug,
            buildCategoryExclusionConditions(cleanSlug)
          );
          const hiddenCategoryCondition = buildHiddenCategoryCondition(cleanSlug);
          baseFilters.$and.push(categoryMatchCondition);
          if (excludeConditions.length > 0) {
            baseFilters.$and.push(...excludeConditions);
          }
          if (hiddenCategoryCondition) {
            baseFilters.$and.push(hiddenCategoryCondition);
          }
          const directL1Parent = priceSeoParentOverrides[cleanSlug];
          if (directL1Parent && directL1Parent !== cleanSlug) {
            const parentExcludes = applyForcedCategoryGuardOverride(
              directL1Parent,
              buildCategoryExclusionConditions(directL1Parent),
              [cleanSlug]
            );
            if (parentExcludes.length > 0) {
              baseFilters.$and.push(...parentExcludes);
            }
            const parentHiddenCond = buildParentHiddenCategoryCondition(cleanSlug, directL1Parent);
            if (parentHiddenCond) {
              baseFilters.$and.push(parentHiddenCond);
            }
          }
        }
      } else if (rawSlugs.length > 1) {
        baseFilters.$and.push({ $or: rawSlugs.map(buildAggCatCondition) });
      }
    }

    if (rawActiveFilters?.onSale) {
      baseFilters.$and.push(buildOnSaleFilterCondition());
    }
    if (rawActiveFilters?.featured) {
      baseFilters.$and.push({ isFeatured: true });
    }
    
    if (rawActiveFilters?.search && typeof rawActiveFilters.search === "string") {
      const sanitized = rawActiveFilters.search.replace(/[\0\$\{\}\[\]\<\>\\]/g, "").trim().slice(0, 100);
      if (sanitized) {
        const escapedFullSearch = sanitized.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const fullSearchRegex = new RegExp(escapedFullSearch, "i");
        const directSkuCondition = {
          $or: [
            { sku: fullSearchRegex },
            { "variants.sku": fullSearchRegex },
          ],
        };
        const { terms, correctedTerms } = resolveFuzzySearchTerms(sanitized);
        if (terms.length > 0) {
          const effectiveTerms = correctedTerms.length > 0 ? correctedTerms : terms;
          const exclusionConditions = buildSearchAccessoryExclusionConditions(
            effectiveTerms,
            rawActiveFilters?.category || categorySlug || undefined
          );
          const searchConditions = buildSearchTermConditions(terms, correctedTerms, {
            exactShortWords: true,
            includeVariationFields: exclusionConditions.length === 0,
          });
          baseFilters.$and.push({
            $or: [directSkuCondition, { $and: searchConditions }],
          });
          if (exclusionConditions.length > 0) {
            baseFilters.$and.push(...exclusionConditions);
          }
        } else {
          baseFilters.$and.push(directSkuCondition);
        }
      }
    }

    const products = await ProductModel.find(baseFilters)
      .select("name brand brandId brandSlug gender categoryId categorySlugs categoryIds hiddenCategorySlugs forcedCategorySlugs magentoCategories variants.attributes variants.stock variants.price variants.specialPrice variants.specialPriceFromDate variants.specialPriceToDate configurableVariations colorImages stockStatus allowBackorders attributes basePrice specialPrice specialPriceFromDate specialPriceToDate")
      .lean()
      .exec();

    // Load active DB categories once for truthful sidebar category facet paths (non-blocking in unit tests)
    let activeDbCategoriesForAggs: CategoryDocLike[] = [];
    try {
      const mongoose = await import("mongoose");
      const { CategoryModel } = await import("../category/category.model");
      if (mongoose.default.connection?.readyState === 1 && typeof CategoryModel?.find === "function") {
        const docs = await CategoryModel.find({ isDeleted: { $ne: true } })
          .select("_id name slug parentId isDeleted")
          .lean()
          .exec();
        if (Array.isArray(docs)) activeDbCategoriesForAggs = docs as CategoryDocLike[];
      }
    } catch {
      activeDbCategoriesForAggs = [];
    }

    // Resolve canonical brand display names (as saved on Brand pages, e.g. "SMK Helmets")
    const brandNameByKey = new Map<string, string>();
    const brandNameById = new Map<string, string>();
    try {
      const { BrandService } = await import("../brand/brand.service");
      const allBrands = (await BrandService.getAllBrands(true)) as any[];
      for (const b of allBrands || []) {
        if (!b?.name || b.isDeleted) continue;
        const canonical = String(b.name).trim();
        if (b._id) brandNameById.set(String(b._id), canonical);
        brandNameByKey.set(canonical.toLowerCase(), canonical);
        if (b.slug) brandNameByKey.set(String(b.slug).trim().toLowerCase(), canonical);
        if (Array.isArray(b.aliases)) {
          for (const alias of b.aliases) {
            const cleanAlias = String(alias || "").trim().toLowerCase();
            if (cleanAlias && !brandNameByKey.has(cleanAlias)) {
              brandNameByKey.set(cleanAlias, canonical);
            }
          }
        }
      }
    } catch {
      // Fallback gracefully to product's original brand casing if BrandService lookup fails
    }

    const brandsMap = new Map<string, number>();
    const categoriesMap = new Map<string, Set<string>>();
    const colorsMap = new Map<string, { name: string; ids: Set<string> }>();
    const sizesMap = new Map<string, { name: string; ids: Set<string> }>();
    const priceCounts: Record<string, number> = {};
    for (const range of CATALOG_PRICE_RANGES) {
      priceCounts[range.id] = 0;
    }
    
    const dynamicAttrsMap = new Map<string, Map<string, { name: string; ids: Set<string> }>>();
    const TRACKED_ATTRS = ['material', 'riding_style', 'gender', 'motorcycle_model', 'suitable_for_tank', 'convertible_in_backpack', 'luggage_suitable_for_upswept_e', 'magnetic_non_magnetic'];
    const FILTERABLE_DYNAMIC_ATTRS = ['helmet_type', 'material', 'riding_style', 'gender', 'suitable_for_tank', 'convertible_in_backpack', 'luggage_suitable_for_upswept_e', 'magnetic_non_magnetic'] as const;
    const MODEL_KEYWORDS = ['motorcycle_model', 'bike_compatibility', 'compatible_models', 'bike_model'];

    const activeBrands = (rawActiveFilters?.brand || []).map((b: string) => b.toLowerCase()).filter(Boolean);
    const activeColors = (rawActiveFilters?.colour || []).map((c: string) => normalizeColorCompareKey(c)).filter(Boolean);
    const activeSizes = (rawActiveFilters?.size || []).map((s: string) => s.toLowerCase()).filter(Boolean);
    const activeModels = (rawActiveFilters?.motorcycle_model || []).map((m: string) => m.toLowerCase()).filter(Boolean);
    const activeMinPrice = typeof rawActiveFilters?.minPrice === "number" && Number.isFinite(rawActiveFilters.minPrice) ? rawActiveFilters.minPrice : undefined;
    const activeMaxPrice = typeof rawActiveFilters?.maxPrice === "number" && Number.isFinite(rawActiveFilters.maxPrice) ? rawActiveFilters.maxPrice : undefined;
    const activeDynamicFilters: Record<string, string[]> = {};
    for (const attr of FILTERABLE_DYNAMIC_ATTRS) {
      const vals = rawActiveFilters?.[attr];
      if (Array.isArray(vals) && vals.length > 0) {
        activeDynamicFilters[attr] = vals.map((v: string) => String(v).trim().toLowerCase()).filter(Boolean);
      }
    }

    const addBucketItem = (
      bucket: Map<string, { name: string; ids: Set<string> }>,
      rawDisplay: string,
      key: string,
      productId: string
    ) => {
      if (!key || !rawDisplay) return;
      const existing = bucket.get(key);
      if (!existing) {
        bucket.set(key, { name: rawDisplay, ids: new Set([productId]) });
      } else {
        // Prefer mixed/title-cased display label over all-lowercase legacy values
        if (existing.name === existing.name.toLowerCase() && rawDisplay !== rawDisplay.toLowerCase()) {
          existing.name = rawDisplay;
        }
        existing.ids.add(productId);
      }
    };

    let overallMinPrice = Infinity;
    let overallMaxPrice = 0;

    products.forEach((p: any, idx: number) => {
      const productIdStr = String(p._id ?? p.slug ?? p.name ?? idx);
      const pName = (p.name || "").toLowerCase();
      const rawBrand = String(p.brand || (p.attributes && (p.attributes.brand || p.attributes.Brand)) || "").trim();
      const pBrand = rawBrand.toLowerCase();
      const displayBrand =
        (p.brandId && brandNameById.get(String(p.brandId))) ||
        (p.brandSlug && brandNameByKey.get(String(p.brandSlug).trim().toLowerCase())) ||
        (pBrand && brandNameByKey.get(pBrand)) ||
        rawBrand;

      const matchesBrand = activeBrands.length === 0 || activeBrands.some((b: string) => matchesBrandFilter(b, pBrand, pName));
      let matchesColor = true;
      let matchesSize = true;
      let matchesModel = true;

      // Dynamic attribute matching (helmet_type, material, riding_style, gender)
      const dynamicMatchStatus: Record<string, boolean> = {};
      for (const attr of FILTERABLE_DYNAMIC_ATTRS) {
        const wanted = activeDynamicFilters[attr];
        if (!wanted || wanted.length === 0) {
          dynamicMatchStatus[attr] = true;
          continue;
        }
        if (attr === "gender") {
          const rawGenderSources = [
            p.gender ? String(p.gender) : "",
            p.attributes && typeof p.attributes === "object"
              ? extractVariantAttrValue(p.attributes, ["gender"]) || ""
              : "",
          ].filter(Boolean);
          const productGenders = extractNormalizedGenders(rawGenderSources).map((g) => g.toLowerCase());
          const wantedGenders = extractNormalizedGenders(wanted).map((g) => g.toLowerCase());
          dynamicMatchStatus[attr] = wantedGenders.some((w) => productGenders.includes(w));
        } else {
          const rawAttrVal =
            p.attributes && typeof p.attributes === "object"
              ? extractVariantAttrValue(p.attributes, [attr]) || ""
              : "";
          const productVals = splitMultiValueAttribute(rawAttrVal).map((s) => s.toLowerCase());
          dynamicMatchStatus[attr] = wanted.some((w) =>
            productVals.some((pv) => pv === w)
          );
        }
      }
      const matchesAllDynamic = Object.values(dynamicMatchStatus).every(Boolean);
      const matchesOtherDynamic = (excludeAttr: string) =>
        Object.entries(dynamicMatchStatus).every(([k, ok]) => k === excludeAttr || ok);
      
      const availableColors = new Set<string>();
      const availableSizes = new Set<string>();
      const availableModels = new Set<string>();

      const hasStructuredVariants = Array.isArray(p.variants) && p.variants.length > 0;
      let isProductInStock = p.stockStatus !== 0 || Boolean(p.allowBackorders);
      const inStockVariantColors = new Set<string>();
      const allVariantColors = new Set<string>();
      const inStockVariantSizes = new Set<string>();
      const allVariantSizes = new Set<string>();

      if (hasStructuredVariants) {
        let hasAnyPurchasableVariant = false;
        p.variants.forEach((v: any) => {
          const vCol = extractVariantAttrValue(v.attributes, ['color', 'colour']);
          const vColLower = vCol ? normalizeColorCompareKey(vCol) : undefined;
          const vSiz = extractVariantAttrValue(v.attributes, ['size', 'eu_size', 'eu_size_for_boots']);
          const vSizLower = vSiz ? vSiz.toLowerCase() : undefined;

          if (vColLower && !isJunkColorValue(vCol)) allVariantColors.add(vColLower);
          if (vSizLower && !isJunkVariantValue(vSiz)) allVariantSizes.add(vSizLower);

          if (isVariantInStock(p, v)) {
            hasAnyPurchasableVariant = true;
            if (vColLower && !isJunkColorValue(vCol)) {
              availableColors.add(vColLower);
              inStockVariantColors.add(vColLower);
            }
            if (vSizLower && !isJunkVariantValue(vSiz)) {
              availableSizes.add(vSizLower);
              inStockVariantSizes.add(vSizLower);
            }
            const vMod = extractVariantAttrValue(v.attributes, MODEL_KEYWORDS);
            if (vMod) {
              vMod.split(',').forEach((s: string) => availableModels.add(s.trim().toLowerCase()));
            }
          }
        });
        if (!hasAnyPurchasableVariant) return;
        isProductInStock = true;
      } else if (p.configurableVariations && isProductInStock) {
        const vars = p.configurableVariations.split("|");
        let hasInlineStockInfo = false;
        let hasAnyInStockVariation = false;
        for (const variant of vars) {
          let varColor: string | undefined;
          let varSize: string | undefined;
          let varModels: string | undefined;
          let varStock: number | null = null;
          for (const attr of variant.split(",")) {
            const [k, v] = attr.split("=");
            if (!k || !v) continue;
            const kl = k.trim().toLowerCase();
            const vl = v.trim();
            if (kl === 'color' || kl === 'colour') varColor = vl;
            else if (kl === 'size' || kl === 'eu_size' || kl === 'eu_size_for_boots' || (kl.includes('size') && !kl.includes('chart'))) varSize = vl;
            else if (kl === 'motorcycle_model' || kl === 'bike_compatibility' || kl === 'compatible_models' || kl === 'bike_model') varModels = vl;
            else if (kl === 'qty' || kl === 'quantity' || kl === 'stock') {
              const parsed = Number(vl);
              if (Number.isFinite(parsed)) varStock = parsed;
            }
          }
          if (varStock !== null) {
            hasInlineStockInfo = true;
            if (varStock > 0) hasAnyInStockVariation = true;
          }
          if (!p.allowBackorders && varStock !== null && varStock <= 0) continue;
          if (varColor && !isJunkColorValue(varColor)) availableColors.add(normalizeColorCompareKey(varColor));
          if (varSize && !isJunkVariantValue(varSize)) availableSizes.add(varSize.toLowerCase());
          if (varModels) varModels.split(',').forEach((s: string) => availableModels.add(s.trim().toLowerCase()));
        }
        if (!p.allowBackorders && hasInlineStockInfo && !hasAnyInStockVariation) return;
      }

      // A color explicitly present in variants with 0 stock across all its variants is out of stock
      const isColorOutOfStockInVariants = (colorLower: string) =>
        hasStructuredVariants && allVariantColors.has(colorLower) && !inStockVariantColors.has(colorLower);
      const isSizeOutOfStockInVariants = (sizeLower: string) =>
        hasStructuredVariants && allVariantSizes.has(sizeLower) && !inStockVariantSizes.has(sizeLower);

      if (p.colorImages && typeof p.colorImages === 'object' && isProductInStock) {
        Object.keys(p.colorImages).forEach(c => {
          if (isJunkColorValue(c)) return;
          const cLower = normalizeColorCompareKey(c);
          if (cLower && !isColorOutOfStockInVariants(cLower)) {
            if (allVariantColors.size > 0 && !p.allowBackorders && !inStockVariantColors.has(cLower)) {
              return;
            }
            availableColors.add(cLower);
          }
        });
      }

      if (p.attributes && typeof p.attributes === 'object') {
        const topMod = extractVariantAttrValue(p.attributes, MODEL_KEYWORDS);
        if (topMod) {
          topMod.split(',').forEach((s: string) => availableModels.add(s.trim().toLowerCase()));
        }
        if (isProductInStock) {
          if (allVariantColors.size === 0) {
            const rawTopCol = extractVariantAttrValue(p.attributes, ['color', 'colour']);
            const topColKey = rawTopCol ? normalizeColorCompareKey(rawTopCol) : '';
            if (topColKey && !isJunkColorValue(rawTopCol) && !isColorOutOfStockInVariants(topColKey)) {
              availableColors.add(topColKey);
            }
          }
          if (allVariantSizes.size === 0) {
            const rawTopSiz = extractVariantAttrValue(p.attributes, ['size', 'eu_size', 'eu_size_for_boots']);
            const topSizKey = rawTopSiz ? rawTopSiz.trim().toLowerCase() : '';
            if (topSizKey && !isJunkVariantValue(rawTopSiz) && !isSizeOutOfStockInVariants(topSizKey)) {
              availableSizes.add(topSizKey);
            }
          }
        }
      }

      if (activeColors.length > 0) {
        matchesColor = activeColors.some((c: string) => availableColors.has(c));
      }
      if (activeSizes.length > 0) {
        matchesSize = activeSizes.some((s: string) => availableSizes.has(s));
      }
      if (activeModels.length > 0) {
        matchesModel = activeModels.some((m: string) => availableModels.has(m));
      }

      // Price matching (uses product effective price + in-stock variant selling prices)
      const matchesPrice = doesProductMatchPriceRange(p, activeMinPrice, activeMaxPrice);

      const extractedVariants: any[] = [];

      if (hasStructuredVariants) {
        const rawTopColor = extractVariantAttrValue(p.attributes, ['color', 'colour']);
        const topDefaultColor = rawTopColor && !isJunkColorValue(rawTopColor) ? rawTopColor : undefined;
        p.variants.forEach((v: any) => {
          if (isVariantInStock(p, v)) {
            const vCol = extractVariantAttrValue(v.attributes, ['color', 'colour']);
            const vSiz = extractVariantAttrValue(v.attributes, ['size', 'eu_size', 'eu_size_for_boots']);
            extractedVariants.push({ 
              color: (vCol && !isJunkColorValue(vCol)) ? vCol : topDefaultColor, 
              size: (vSiz && !isJunkVariantValue(vSiz)) ? vSiz : undefined,
            });
          }
        });
      } else if (p.configurableVariations && isProductInStock) {
        const rawTopColor = extractVariantAttrValue(p.attributes, ['color', 'colour']);
        const topDefaultColor = rawTopColor && !isJunkColorValue(rawTopColor) ? rawTopColor : undefined;
        const vars = p.configurableVariations.split("|");
        for (const variant of vars) {
          const vObj: any = {};
          let varStock: number | null = null;
          variant.split(",").forEach((attr: string) => {
            const [k, v] = attr.split("=");
            if (k && v) {
              const kl = k.trim().toLowerCase();
              const vl = v.trim();
              vObj[kl] = vl;
              if (kl === 'qty' || kl === 'quantity' || kl === 'stock') {
                const parsed = Number(vl);
                if (Number.isFinite(parsed)) varStock = parsed;
              }
            }
          });
          if (!p.allowBackorders && varStock !== null && varStock <= 0) continue;
          const vCol = extractVariantAttrValue(vObj, ['color', 'colour']);
          const vSiz = extractVariantAttrValue(vObj, ['size', 'eu_size', 'eu_size_for_boots']);
          extractedVariants.push({ 
            color: (vCol && !isJunkColorValue(vCol)) ? vCol : topDefaultColor, 
            size: (vSiz && !isJunkVariantValue(vSiz)) ? vSiz : undefined,
          });
        }
      }
      
      if (p.colorImages && typeof p.colorImages === 'object' && isProductInStock) {
        Object.keys(p.colorImages).forEach(c => {
          if (isJunkColorValue(c)) return;
          const cLower = normalizeColorCompareKey(c);
          if (cLower && !isColorOutOfStockInVariants(cLower)) {
            if (allVariantColors.size > 0 && !p.allowBackorders && !inStockVariantColors.has(cLower)) {
              return;
            }
            // Only push sizeless colorImages entries to extractedVariants when variants lack color data
            // (otherwise p.variants already emitted the exact (color, size) pairs and a sizeless entry
            // would falsely match active size filters like size=S for a color only available in size=L).
            if (allVariantColors.size === 0 || (p.allowBackorders && !allVariantColors.has(cLower))) {
              extractedVariants.push({ color: c, size: undefined });
            }
          }
        });
      }

      if (p.attributes && typeof p.attributes === 'object' && isProductInStock) {
        const rawTopColor = extractVariantAttrValue(p.attributes, ['color', 'colour']);
        const rawTopSize = extractVariantAttrValue(p.attributes, ['size', 'eu_size', 'eu_size_for_boots']);
        const topColor =
          allVariantColors.size === 0 &&
          rawTopColor &&
          !isJunkColorValue(rawTopColor) &&
          !isColorOutOfStockInVariants(normalizeColorCompareKey(rawTopColor))
            ? rawTopColor
            : undefined;
        const topSize =
          allVariantSizes.size === 0 &&
          rawTopSize &&
          !isJunkVariantValue(rawTopSize) &&
          !isSizeOutOfStockInVariants(rawTopSize.toLowerCase())
            ? rawTopSize
            : undefined;
        if (topColor || topSize) {
          extractedVariants.push({ color: topColor, size: topSize });
        }
      }

      let matchesColorAndSize = matchesColor && matchesSize;
      if (matchesColorAndSize && activeColors.length > 0 && activeSizes.length > 0) {
        const pairedVariants = extractedVariants.filter((v: any) => v.color && v.size);
        if (pairedVariants.length > 0) {
          matchesColorAndSize = pairedVariants.some(
            (v: any) =>
              activeColors.includes(normalizeColorCompareKey(v.color)) &&
              activeSizes.includes(String(v.size).trim().toLowerCase())
          );
        }
      }

      if (displayBrand && matchesColorAndSize && matchesModel && matchesPrice && matchesAllDynamic) {
        brandsMap.set(displayBrand, (brandsMap.get(displayBrand) || 0) + 1);
      }

      if (matchesBrand && matchesColorAndSize && matchesModel && matchesPrice && matchesAllDynamic) {
        const dbCatSlugs: string[] = Array.isArray(p.categorySlugs) ? p.categorySlugs : [];
        if (dbCatSlugs.length > 0 && activeDbCategoriesForAggs.length > 0) {
          for (const rawSlug of dbCatSlugs) {
            const catSlug = String(rawSlug || "").replace(/\.html$/i, "").toLowerCase().trim();
            if (!catSlug || isPriceSeoCategorySlug(catSlug)) continue;
            if (!doesProductMatchCategoryFacet(p, catSlug)) continue;
            const formatted = formatCategoryPathsFromSlugs([catSlug], activeDbCategoriesForAggs)[0];
            if (!formatted) continue;
            const cleanPath = formatted.split("/").map((part) => part.trim()).filter(Boolean).join(" > ");
            if (!cleanPath) continue;
            let idSet = categoriesMap.get(cleanPath);
            if (!idSet) {
              idSet = new Set<string>();
              categoriesMap.set(cleanPath, idSet);
            }
            idSet.add(productIdStr);
          }
        } else if (p.magentoCategories) {
          const paths = p.magentoCategories.split(",");
          for (const path of paths) {
            const pathLower = path.toLowerCase();
            if (pathLower.includes("between") || pathLower.includes("under ") || pathLower.includes("price") || pathLower.includes("rs.") || pathLower.includes("₹")) continue;
            
            const escToken = "__ESC_SLASH__";
            const parts = path
              .replace(/\\\//g, escToken)
              .split("/")
              .map((part: string) => part.replace(new RegExp(escToken, "g"), "/").trim())
              .filter((part: string) => part && !part.toLowerCase().includes("root"));
            if (parts.length > 0) {
              const leafName = parts[parts.length - 1];
              const catSlug = slugify(leafName.replace(/\//g, " "));
              if (!doesProductMatchCategoryFacet(p, catSlug)) continue;
              const cleanPath = parts.join(" > ");
              let idSet = categoriesMap.get(cleanPath);
              if (!idSet) {
                idSet = new Set<string>();
                categoriesMap.set(cleanPath, idSet);
              }
              idSet.add(productIdStr);
            }
          }
        }
      }

      extractedVariants.forEach((v: any) => {
        const vColor = v.color;
        const vSize = v.size;
        
        let vMatchesSize = true;
        if (activeSizes.length > 0) {
          if (vSize) vMatchesSize = activeSizes.includes(vSize.toLowerCase());
          else vMatchesSize = matchesSize;
        }
        
        if (matchesBrand && vMatchesSize && matchesModel && matchesPrice && matchesAllDynamic && vColor && !isJunkColorValue(vColor)) {
          addBucketItem(colorsMap, vColor.trim(), normalizeColorCompareKey(vColor), productIdStr);
        }

        let vMatchesColor = true;
        if (activeColors.length > 0) {
          if (vColor) vMatchesColor = activeColors.includes(normalizeColorCompareKey(vColor));
          else vMatchesColor = matchesColor;
        }
        
        if (matchesBrand && vMatchesColor && matchesModel && matchesPrice && matchesAllDynamic && vSize) {
          addBucketItem(sizesMap, vSize.trim(), vSize.trim().toLowerCase(), productIdStr);
        }
      });

      TRACKED_ATTRS.forEach(attrName => {
        const isEligible = attrName === 'motorcycle_model'
          ? matchesBrand && matchesColorAndSize && matchesPrice && matchesAllDynamic
          : matchesBrand && matchesColorAndSize && matchesModel && matchesPrice && matchesOtherDynamic(attrName);

        if (isEligible) {
          const cleanVals: string[] = [];

          if (attrName === 'motorcycle_model') {
            if (p.attributes && typeof p.attributes === 'object') {
              const topMod = extractVariantAttrValue(p.attributes, MODEL_KEYWORDS);
              if (topMod) {
                splitMultiValueAttribute(topMod).forEach((s) => cleanVals.push(s));
              }
            }
            if (p.variants && p.variants.length > 0) {
              p.variants.forEach((v: any) => {
                if (isVariantInStock(p, v)) {
                  const vMod = extractVariantAttrValue(v.attributes, MODEL_KEYWORDS);
                  if (vMod) {
                    splitMultiValueAttribute(vMod).forEach((s) => cleanVals.push(s));
                  }
                }
              });
            } else if (p.configurableVariations) {
              const vars = p.configurableVariations.split("|");
              for (const variant of vars) {
                for (const attr of variant.split(",")) {
                  const [k, v] = attr.split("=");
                  if (k && v) {
                    const kl = k.trim().toLowerCase();
                    if (kl === 'motorcycle_model' || kl === 'bike_compatibility' || kl === 'compatible_models' || kl === 'bike_model') {
                      splitMultiValueAttribute(v).forEach((s) => cleanVals.push(s));
                    }
                  }
                }
              }
            }
          } else if (attrName === 'gender') {
            const rawGenderSources = [
              p.gender ? String(p.gender) : '',
              p.attributes && typeof p.attributes === 'object'
                ? extractVariantAttrValue(p.attributes, ['gender']) || ''
                : '',
            ].filter(Boolean);
            extractNormalizedGenders(rawGenderSources).forEach((g) => cleanVals.push(g));
          } else {
            const attrValue =
              p.attributes && typeof p.attributes === 'object'
                ? extractVariantAttrValue(p.attributes, [attrName]) || ''
                : '';
            if (attrValue) {
              splitMultiValueAttribute(attrValue).forEach((v) => cleanVals.push(v));
            }
          }

          if (cleanVals.length > 0) {
            if (!dynamicAttrsMap.has(attrName)) dynamicAttrsMap.set(attrName, new Map());
            const valMap = dynamicAttrsMap.get(attrName)!;
            cleanVals.forEach((cleanVal) => {
              addBucketItem(valMap, cleanVal, cleanVal.toLowerCase(), productIdStr);
            });
          }
        }
      });

      if (matchesBrand && matchesColorAndSize && matchesModel && matchesAllDynamic) {
        const priceCandidates = getProductInStockPriceCandidates(p);
        for (const price of priceCandidates) {
          if (price < overallMinPrice) overallMinPrice = price;
          if (price > overallMaxPrice) overallMaxPrice = price;
        }
        for (const range of CATALOG_PRICE_RANGES) {
          const inBucket = priceCandidates.some((price) => {
            if (range.min !== undefined && price < range.min) return false;
            if (range.max !== undefined && price > range.max) return false;
            return true;
          });
          if (inBucket) {
            priceCounts[range.id] = (priceCounts[range.id] || 0) + 1;
          }
        }
      }
    });

    const dynamicAttributesResponse: Record<string, any[]> = {};

    // ───────────────────────────────────────────────────────────────────
    // CATEGORY FAMILY FILTER SYSTEM
    // Determines which filters (size, color, dynamic attrs) are valid
    // for the current category. Products outside wearable/apparel
    // categories should NEVER show clothing Size, Gender, etc.
    // ───────────────────────────────────────────────────────────────────
    const rawAggCat = (rawActiveFilters?.category || '').toLowerCase();
    const rawAggLeaf = rawAggCat.includes('/') ? rawAggCat.split('/').filter(Boolean).pop() || rawAggCat : rawAggCat;
    const parsedSeoAggCat = parsePriceSeoCategory(rawAggLeaf);
    const aggParentOverride = priceSeoParentOverrides[rawAggLeaf];
    const cat = parsedSeoAggCat
      ? (aggParentOverride || parsedSeoAggCat.parentSlug)
      : aggParentOverride
      ? `${rawAggLeaf} ${aggParentOverride}`
      : rawAggCat;

    // Category Family Detection
    const isProtection = ['protector', 'armour', 'armor', 'guard', 'knee'].some(kw => cat.includes(kw));
    const isWomenOnly = ['women', 'lady', 'ladies'].some(kw => cat.includes(kw));
    const isApparel = !isProtection && ['jacket', 'pant', 'jean', 'suit', 'riding-gear', 'innerwear', 'base-layer', 'riding-shirt'].some(kw => cat.includes(kw));
    const isFootwear = ['boot', 'shoe', 'sneaker'].some(kw => cat.includes(kw));
    const isGlove = cat.includes('glove');
    const isHelmet = ['helmet', 'full-face', 'modular', 'half-face', 'open-face', 'off-road-motocross'].some(kw => cat.includes(kw));
    const isHelmetAccessory = ['visor', 'pinlock', 'spoiler', 'balaclava', 'communicator', 'intercom', 'helmet-cleaner', 'helmet-accessor'].some(kw => cat.includes(kw));
    const isLuggage = ['luggage', 'bag', 'tank-bag', 'saddle-bag', 'tail-bag', 'top-box', 'hydration', 'backpack', 'pannier'].some(kw => cat.includes(kw));
    const isConsumable = ['chain-care', 'chain-lube', 'oils-lube', 'motorcycle-care', 'cleaner', 'spray', 'polish'].some(kw => cat.includes(kw));
    const isExhaust = cat.includes('exhaust');
    const isSpare = !isExhaust && ['spare', 'sprocket', 'radiator', 'brake', 'performance-part', 'air-filter', 'spark-plug', 'chain-sprocket'].some(kw => cat.includes(kw));
    const isElectronics = ['gadget', 'phone-holder', 'mobile-holder', 'camera', 'gopro', 'usb', 'charger'].some(kw => cat.includes(kw));
    const isLightAccessory = ['auxiliary', 'light', 'filter', 'clamp', 'mount', 'harness', 'switch', 'flasher'].some(kw => cat.includes(kw));
    const isBikeCover = cat.includes('cover');
    const isOffBeat = cat.includes('off-beat');

    // Accessories & Spares detection (including all subcategories)
    const isAccessory = ['accessor', 'auxiliary', 'light', 'filter', 'clamp', 'mount', 'harness', 'switch', 'flasher', 'cover', 'off-beat', 'rally-tower', 'performance-part', 'chain-care'].some(kw => cat.includes(kw));
    const isSpareCategory = ['spare', 'sprocket', 'radiator', 'brake', 'air-filter', 'spark-plug', 'chain-sprocket'].some(kw => cat.includes(kw));
    const isBikeModelEligible = isExhaust || isAccessory || isSpareCategory || isSpare || isLightAccessory || isBikeCover || isOffBeat;

    // Wearable items: Size is valid for clothing, footwear, gloves (NEVER protection/guards)
    const isClothingWearable = (isApparel || isFootwear || isGlove) && !isProtection;
    // Helmet: Size + Color valid, but NOT Gender
    const isHeadgear = isHelmet && !isHelmetAccessory;
    // Items where ONLY Price + Brand are valid (no size, no color, no gender)
    const isPriceAndBrandOnly = isConsumable || isSpare || isElectronics || isLightAccessory || isBikeCover || isOffBeat;

    // Determine allowed filter facets for this category
    const allowSize = (isClothingWearable || isHeadgear) && !isProtection;
    const allowColor = (isClothingWearable || isHeadgear || isLuggage || isHelmetAccessory || isProtection || isExhaust) && !isPriceAndBrandOnly;
    // Gender is strictly ONLY allowed for clothing/apparel, footwear, and gloves, and NEVER for protection/guards, headgear, luggage, spares, or women-only category
    const allowGender = isClothingWearable && !isWomenOnly && !isProtection;
    const allowMaterial = (isApparel || isGlove) && !isProtection;
    const allowRidingStyle = (isApparel || isHeadgear) && !isProtection;
    const allowHelmetType = isHeadgear;

    const hasMatchedCategoryFamily =
      isProtection ||
      isWomenOnly ||
      isApparel ||
      isFootwear ||
      isGlove ||
      isHelmet ||
      isHelmetAccessory ||
      isLuggage ||
      isConsumable ||
      isExhaust ||
      isSpare ||
      isElectronics ||
      isLightAccessory ||
      isBikeCover ||
      isOffBeat ||
      isAccessory ||
      isSpareCategory;

    // Only enforce category-family facet suppression when the category matches a known family
    const hasCategoryContext = cat.length > 0 && hasMatchedCategoryFamily;

    for (const [attrName, valMap] of dynamicAttrsMap.entries()) {
      // Allow motorcycle_model for exhausts, motorcycle accessories & spares categories and their subcategories
      if (attrName === 'motorcycle_model') {
        if (hasCategoryContext && !isBikeModelEligible) continue;
        const { MotorcycleModelService } = await import("../motorcycle-model/motorcycle-model.service");
        const hiddenModels = await MotorcycleModelService.getHiddenModelNamesSet();
        dynamicAttributesResponse[attrName] = Array.from(valMap.values())
          .filter((entry) => !hiddenModels.has(entry.name.trim().toLowerCase()))
          .map((entry) => ({ name: entry.name, count: entry.ids.size }))
          .sort((a, b) =>
            a.name.trim().localeCompare(b.name.trim(), undefined, {
              sensitivity: "base",
              numeric: true,
            })
          );
        continue;
      }

      // Skip all other dynamic attributes for categories that are price and brand only (except exhausts)
      if (hasCategoryContext && isPriceAndBrandOnly && !isExhaust) {
        continue;
      }

      // Skip helmet_type for non-helmet categories
      if (attrName === 'helmet_type') {
        if (hasCategoryContext && !allowHelmetType) continue;
      }

      // Skip gender for non-wearable categories
      if (attrName === 'gender') {
        if (hasCategoryContext && !allowGender) continue;
      }

      // Skip material for non-apparel categories
      if (attrName === 'material') {
        if (hasCategoryContext && !allowMaterial) continue;
      }

      // Skip riding_style for non-gear categories
      if (attrName === 'riding_style') {
        if (hasCategoryContext && !allowRidingStyle) continue;
      }
      
      dynamicAttributesResponse[attrName] = Array.from(valMap.values())
        .map((entry) => ({ name: entry.name, count: entry.ids.size }))
        .sort((a, b) => b.count - a.count);
    }

    const hasSingleSeoPriceBounds =
      !rawAggCat.includes(",") &&
      Boolean(
        parsedSeoAggCat &&
          (parsedSeoAggCat.minPrice !== undefined || parsedSeoAggCat.maxPrice !== undefined)
      );
    const seoPriceBounds = hasSingleSeoPriceBounds
      ? {
          ...(parsedSeoAggCat!.minPrice !== undefined ? { minPrice: parsedSeoAggCat!.minPrice } : {}),
          ...(parsedSeoAggCat!.maxPrice !== undefined ? { maxPrice: parsedSeoAggCat!.maxPrice } : {}),
        }
      : undefined;

    const result: any = {
      brands: Array.from(brandsMap.entries())
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) =>
          a.name.trim().localeCompare(b.name.trim(), undefined, {
            sensitivity: "base",
            numeric: true,
          })
        ),
      categories: Array.from(categoriesMap.entries()).map(([name, ids]) => ({ name, count: ids.size })).sort((a, b) => b.count - a.count),
      colors: Array.from(colorsMap.values()).map((entry) => ({ name: entry.name, count: entry.ids.size })).sort((a, b) => b.count - a.count),
      sizes: sortSizeEntities(
        Array.from(sizesMap.values()).map((entry) => ({ name: entry.name, count: entry.ids.size })),
        (s) => s.name
      ),
      dynamicAttributes: dynamicAttributesResponse,
      priceStats: { 
        min: overallMinPrice === Infinity ? 0 : overallMinPrice, 
        max: overallMaxPrice 
      },
      priceCounts,
      seoPriceBounds,
      filterConfig: undefined,
    };

    // Suppress sizes if this category family doesn't use them
    if (hasCategoryContext && (!allowSize || isPriceAndBrandOnly)) {
      result.sizes = [];
    }

    // Suppress colors if this category family doesn't use them
    if (hasCategoryContext && (!allowColor || (isPriceAndBrandOnly && !isExhaust))) {
      result.colors = [];
    }

    if (categorySlug && !categorySlug.includes(",")) {
      const { CategoryModel } = await import("../category/category.model");
      const categoryDoc = await CategoryModel.findOne({ slug: categorySlug }).lean().exec() as any;
      if (categoryDoc && Array.isArray(categoryDoc.filterConfig) && categoryDoc.filterConfig.length > 0) {
        result.filterConfig = [...categoryDoc.filterConfig];
        if (isBikeModelEligible && !result.filterConfig.some((c: any) => c.code === 'motorcycle_model')) {
          const priceIdx = result.filterConfig.findIndex((c: any) => c.code === 'price');
          const insertIdx = priceIdx >= 0 ? priceIdx + 1 : 0;
          result.filterConfig.splice(insertIdx, 0, { code: 'motorcycle_model', label: 'Motorcycle Model' });
        }
      }
    }

    await setCache(cacheKey, result, 3600);
    return result;
  }

  static async checkSkuAvailability(
    sku: string,
    excludeId?: string
  ): Promise<{ available: boolean; existingProduct?: { name: string; sku: string } }> {
    const cleanSku = sku.trim();
    if (!cleanSku) return { available: true };

    const escaped = cleanSku.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&");
    const query: any = {
      $or: [
        { sku: new RegExp(`^${escaped}$`, "i") },
        { "variants.sku": new RegExp(`^${escaped}$`, "i") },
      ],
    };

    if (excludeId) {
      const mongoose = await import("mongoose");
      if (mongoose.default.Types.ObjectId.isValid(excludeId)) {
        query._id = { $ne: excludeId };
      } else {
        query.slug = { $ne: excludeId };
      }
    }

    const { ProductModel } = await import("./product.model");
    const existing = await ProductModel.findOne(query).select("name sku").lean().exec();

    if (existing) {
      return {
        available: false,
        existingProduct: {
          name: (existing as any).name,
          sku: (existing as any).sku,
        },
      };
    }

    return { available: true };
  }

  static async checkSlugAvailability(
    slug: string,
    excludeId?: string
  ): Promise<{ available: boolean; existingProduct?: { name: string; slug: string } }> {
    const cleanSlug = slug.toLowerCase().trim();
    if (!cleanSlug) return { available: true };

    const escaped = cleanSlug.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&");
    const query: any = {
      slug: new RegExp(`^${escaped}$`, "i"),
    };

    if (excludeId) {
      const mongoose = await import("mongoose");
      if (mongoose.default.Types.ObjectId.isValid(excludeId)) {
        query._id = { $ne: excludeId };
      } else {
        query.slug = { $ne: excludeId };
      }
    }

    const { ProductModel } = await import("./product.model");
    const existing = await ProductModel.findOne(query).select("name slug").lean().exec();

    if (existing) {
      return {
        available: false,
        existingProduct: {
          name: (existing as any).name,
          slug: (existing as any).slug,
        },
      };
    }

    return { available: true };
  }

  private static resolveEffectiveStockStatus(params: {
    stockStatus?: number;
    qty?: number;
    variants?: any[];
    allowBackorders?: boolean;
    prevQty?: number;
    prevHasInStockVariant?: boolean;
    prevStockStatus?: number;
  }): number | undefined {
    if (params.allowBackorders) return params.stockStatus;
    const variants = Array.isArray(params.variants) ? params.variants : [];
    if (variants.length > 0) {
      const hasAnyAvailableVariant = variants.some((v: any) => (Number(v?.stock) || 0) > 0);
      if (!hasAnyAvailableVariant) return 0;
      if (params.prevHasInStockVariant === false && params.prevStockStatus === 0) {
        return 1;
      }
      return params.stockStatus;
    }
    if (
      params.qty !== undefined &&
      params.qty !== null &&
      Number.isFinite(Number(params.qty))
    ) {
      if (Number(params.qty) <= 0) {
        return 0;
      }
      const wasOutOfStockByQty =
        typeof params.prevQty === "number" &&
        Number.isFinite(params.prevQty) &&
        params.prevQty <= 0;
      if (wasOutOfStockByQty && params.prevStockStatus === 0) {
        return 1;
      }
    }
    return params.stockStatus;
  }

  static async createProduct(
    data: Partial<IProduct>,
    options?: { onMediaWarnings?: (warnings: MediaMirrorWarning[]) => void }
  ): Promise<IProduct> {
    if (data.specialPriceFromDate !== undefined) {
      data.specialPriceFromDate = parseDateOrNull(data.specialPriceFromDate) as any;
    }
    if (data.specialPriceToDate !== undefined) {
      data.specialPriceToDate = parseDateOrNull(data.specialPriceToDate) as any;
    }
    if (!data.countryOfManufacture) {
      data.countryOfManufacture = "India";
    }
    if (!data.weightUnit) {
      data.weightUnit = "kg";
    }
    if (typeof data.gender === "string") {
      data.gender = extractNormalizedGenders(data.gender).join(", ");
    }
    if (data.attributes && typeof data.attributes === "object" && !(data.attributes instanceof Map)) {
      const attrs = data.attributes as Record<string, any>;
      if (typeof attrs.gender === "string") {
        const normAttrGender = extractNormalizedGenders(attrs.gender).join(", ");
        if (normAttrGender) attrs.gender = normAttrGender;
        else delete attrs.gender;
      }
    }
    if (data.sku) {
      const check = await this.checkSkuAvailability(data.sku);
      if (!check.available && check.existingProduct) {
        throw new ConflictError(
          `A product with SKU "${data.sku}" already exists ("${check.existingProduct.name}"). SKU must be unique across the catalog.`
        );
      }
    }
    const slug = data.slug ? slugify(data.slug) : slugify(data.name || "");
    if (slug) {
      const slugCheck = await this.checkSlugAvailability(slug);
      if (!slugCheck.available && slugCheck.existingProduct) {
        throw new ConflictError(
          `A product with URL Slug "${slug}" already exists ("${slugCheck.existingProduct.name}"). URL slug must be unique.`
        );
      }
    }
    const { categoryId, categorySlugs, categoryIds } = await this.resolveAndEnrichCategoryAssignment(data);
    if (data.hiddenCategorySlugs !== undefined) {
      data.hiddenCategorySlugs = await this.resolveHiddenCategorySlugs(data.hiddenCategorySlugs);
    }
    if (data.forcedCategorySlugs !== undefined) {
      data.forcedCategorySlugs = await this.resolveHiddenCategorySlugs(data.forcedCategorySlugs);
    }

    // Sanitize colorImages keys: MongoDB BSON keys cannot contain dots (.)
    if (data.colorImages && typeof data.colorImages === "object") {
      const sanitizedColorImages: Record<string, string> = {};
      const entries = data.colorImages instanceof Map
        ? Array.from(data.colorImages.entries())
        : Object.entries(data.colorImages);
      for (const [key, val] of entries) {
        if (typeof val === "string") {
          const safeKey = key.replace(/\./g, " ").replace(/\s+/g, " ").trim();
          sanitizedColorImages[safeKey] = val;
        }
      }
      data.colorImages = sanitizedColorImages;
    }
    // Sanitize colorSwatches keys: MongoDB BSON keys cannot contain dots (.)
    if (data.colorSwatches && typeof data.colorSwatches === "object") {
      const sanitizedColorSwatches: Record<string, string> = {};
      const entries = data.colorSwatches instanceof Map
        ? Array.from(data.colorSwatches.entries())
        : Object.entries(data.colorSwatches);
      for (const [key, val] of entries) {
        if (typeof val === "string") {
          const safeKey = key.replace(/\./g, " ").replace(/\s+/g, " ").trim();
          sanitizedColorSwatches[safeKey] = val;
        }
      }
      data.colorSwatches = sanitizedColorSwatches;
    }

    if (Array.isArray(data.variants)) {
      data.variants.forEach((v: any) => {
        if (v.color && typeof v.color === "string" && v.color.includes(".")) {
          v.color = v.color.replace(/\./g, " ").replace(/\s+/g, " ").trim();
        }
        if (v.attributes && typeof v.attributes === "object") {
          const col = v.attributes.color || v.attributes.colour;
          if (typeof col === "string" && col.includes(".")) {
            const cleanCol = col.replace(/\./g, " ").replace(/\s+/g, " ").trim();
            if (v.attributes.color) v.attributes.color = cleanCol;
            if (v.attributes.colour) v.attributes.colour = cleanCol;
          }
        }
        if (v.specialPriceFromDate !== undefined) {
          v.specialPriceFromDate = parseDateOrNull(v.specialPriceFromDate) as any;
        }
        if (v.specialPriceToDate !== undefined) {
          v.specialPriceToDate = parseDateOrNull(v.specialPriceToDate) as any;
        }
      });
    }

    const effectiveStockStatus = this.resolveEffectiveStockStatus({
      stockStatus: data.stockStatus,
      qty: data.qty,
      variants: data.variants,
      allowBackorders: data.allowBackorders,
    });

    const productData = {
      ...data,
      ...(effectiveStockStatus !== undefined ? { stockStatus: effectiveStockStatus } : {}),
      slug,
      categorySlugs,
      ...(categoryIds.length > 0 ? { categoryIds } : {}),
      ...(categoryId ? { categoryId } : {}),
    };

    let product;
    try {
      const mirrorCtx = createMirrorContext({ context: "ProductService.createProduct" });
      const mirroredProductData = await mirrorProductMediaUrls(productData, mirrorCtx);
      if (mirrorCtx.warnings.length > 0) {
        options?.onMediaWarnings?.(mirrorCtx.warnings);
      }
      product = await ProductRepository.create(mirroredProductData);
    } catch (err: any) {
      if (err.code === 11000) {
        if (err.keyPattern?.sku) {
          throw new ConflictError(`A product with SKU "${data.sku}" already exists. SKU must be unique.`);
        }
        if (err.keyPattern?.slug) {
          throw new ConflictError(`Slug "${slug}" already exists. Please choose a unique URL slug.`);
        }
      }
      throw err;
    }
    
    // Sync to search index & invalidate cache
    await indexProduct(product);
    await this.invalidateProductCache(slug, (product as any)?._id ? String((product as any)._id) : undefined);
    triggerStorefrontRevalidation(collectProductRevalidatePaths(product));
    this.triggerMetaOgScrape(product);
    
    return product;
  }

  private static async resolveHiddenCategorySlugs(rawSlugs?: unknown): Promise<string[]> {
    if (!Array.isArray(rawSlugs) || rawSlugs.length === 0) {
      return [];
    }
    const isHexId = (val: string) => /^[0-9a-fA-F]{24}$/.test(val);
    const cleaned = rawSlugs
      .filter((s): s is string => typeof s === "string" && s.trim().length > 0)
      .map((s) => s.trim());
    if (cleaned.length === 0) return [];

    const hexIds = cleaned.filter(isHexId);
    const idToSlug = new Map<string, string>();
    if (hexIds.length > 0) {
      try {
        const { CategoryModel } = await import("../category/category.model");
        const matched = await CategoryModel.find({ _id: { $in: hexIds } })
          .select("_id slug")
          .lean()
          .exec();
        for (const doc of matched as Array<{ _id?: unknown; slug?: string }>) {
          const curId = doc?._id ? String(doc._id) : "";
          const catSlug = typeof doc?.slug === "string" ? doc.slug.trim().toLowerCase() : "";
          if (curId && catSlug) idToSlug.set(curId, catSlug);
        }
      } catch {
        // Non-blocking fallback when Category lookup is unavailable (e.g. unit tests)
      }
    }

    const normalized = new Set<string>();
    for (const entry of cleaned) {
      const resolved = idToSlug.get(entry) || entry;
      const slugVal = resolved.replace(/\.html$/i, "").toLowerCase().trim();
      if (slugVal) normalized.add(slugVal);
    }
    return Array.from(normalized);
  }

  /**
   * Preserves exact admin-assigned categories without auto-mapping into parent or
   * name-guessed categories. Resolves a category ObjectId to its own slug so storefront
   * slug queries still work if an ID was submitted, and retains legacy Magento CSV
   * canonical resolution only when raw magentoCategories are provided without explicit slugs.
   */
  private static async resolveAndEnrichCategoryAssignment(data: {
    name?: string;
    magentoCategories?: string;
    categoryId?: string;
    categorySlugs?: string[];
  }): Promise<{
    categoryId?: string;
    categorySlugs: string[];
    categoryIds: string[];
    categoryLookupSucceeded: boolean;
  }> {
    const isHexId = (val: string) => /^[0-9a-fA-F]{24}$/.test(val);
    const normalizeEntry = (val: string) => {
      const trimmed = val.trim();
      if (!trimmed) return "";
      if (isHexId(trimmed)) return trimmed;
      return trimmed.replace(/\.html$/i, "").replace(/^\/+/, "").toLowerCase().trim();
    };
    const seedSlugs = new Set<string>(
      Array.isArray(data.categorySlugs)
        ? data.categorySlugs
            .filter((s): s is string => typeof s === "string" && s.trim().length > 0)
            .map(normalizeEntry)
            .filter(Boolean)
        : []
    );

    const rawCategoryId = typeof data.categoryId === "string" ? data.categoryId.trim() : "";
    const normalizedPrimary = rawCategoryId ? normalizeEntry(rawCategoryId) : "";
    if (normalizedPrimary && !isHexId(normalizedPrimary)) {
      seedSlugs.add(normalizedPrimary);
    }

    // Legacy Magento CSV imports pass magentoCategories without admin-chosen categorySlugs/categoryId.
    const hasExplicitAdminSelection = seedSlugs.size > 0 || Boolean(normalizedPrimary);
    if (!hasExplicitAdminSelection && data.magentoCategories) {
      const canonicalSlugs = resolveCanonicalCategorySlugs({
        name: data.name,
        magentoCategories: data.magentoCategories,
        categorySlugs: [],
      });
      for (const slug of canonicalSlugs) {
        const cleanSlug = typeof slug === "string" ? normalizeEntry(slug) : "";
        if (cleanSlug) seedSlugs.add(cleanSlug);
      }
    }

    let resolvedCategoryId =
      normalizedPrimary && !isHexId(normalizedPrimary) ? normalizedPrimary : data.categoryId;
    const resolvedCategoryIds = new Set<string>();

    const hexIds = new Set<string>();
    if (rawCategoryId && isHexId(rawCategoryId)) {
      hexIds.add(rawCategoryId);
    }
    const slugCandidates = new Set<string>();
    for (const entry of seedSlugs) {
      if (isHexId(entry)) {
        hexIds.add(entry);
      } else {
        slugCandidates.add(entry);
      }
    }

    let categoryLookupSucceeded = hexIds.size === 0 && slugCandidates.size === 0;
    if (hexIds.size > 0 || slugCandidates.size > 0) {
      try {
        const { CategoryModel } = await import("../category/category.model");
        const orClauses: Record<string, unknown>[] = [];
        if (hexIds.size > 0) {
          orClauses.push({ _id: { $in: Array.from(hexIds) } });
        }
        if (slugCandidates.size > 0) {
          orClauses.push({ slug: { $in: Array.from(slugCandidates) } });
        }

        const matchedCats = await CategoryModel.find({ $or: orClauses })
          .select("_id slug")
          .lean()
          .exec();
        categoryLookupSucceeded = true;

        if (!resolvedCategoryId && matchedCats.length > 0) {
          resolvedCategoryId = String((matchedCats[0] as any)._id);
        }

        const rawCategoryIdLower = rawCategoryId.toLowerCase();
        for (const catDoc of matchedCats as Array<{ _id?: unknown; slug?: string }>) {
          const curId = catDoc._id ? String(catDoc._id) : "";
          const curIdLower = curId.toLowerCase();
          const catSlug =
            typeof catDoc.slug === "string" ? catDoc.slug.trim().toLowerCase() : "";
          if (curId) resolvedCategoryIds.add(curId);
          if (!catSlug) continue;

          // Replace raw ObjectIds with that exact category's own slug (without adding parents).
          let replacedSeedId = false;
          for (const existing of Array.from(seedSlugs)) {
            if (isHexId(existing) && existing.toLowerCase() === curIdLower) {
              seedSlugs.delete(existing);
              replacedSeedId = true;
            }
          }
          if (
            replacedSeedId ||
            (curId && isHexId(rawCategoryId) && curIdLower === rawCategoryIdLower)
          ) {
            seedSlugs.add(catSlug);
          }
        }
      } catch {
        // Non-blocking fallback when Category lookup is unavailable (e.g. disconnected unit tests)
      }
    }

    return {
      categoryId: resolvedCategoryId,
      categorySlugs: Array.from(seedSlugs),
      categoryIds: Array.from(resolvedCategoryIds),
      categoryLookupSucceeded,
    };
  }

  static async updateProduct(
    id: string,
    data: Partial<IProduct>,
    options?: { onMediaWarnings?: (warnings: MediaMirrorWarning[]) => void }
  ): Promise<IProduct> {
    if (data.specialPriceFromDate !== undefined) {
      data.specialPriceFromDate = parseDateOrNull(data.specialPriceFromDate) as any;
    }
    if (data.specialPriceToDate !== undefined) {
      data.specialPriceToDate = parseDateOrNull(data.specialPriceToDate) as any;
    }
    if (typeof data.gender === "string") {
      data.gender = extractNormalizedGenders(data.gender).join(", ");
    }
    if (data.attributes && typeof data.attributes === "object" && !(data.attributes instanceof Map)) {
      const attrs = data.attributes as Record<string, any>;
      if (typeof attrs.gender === "string") {
        const normAttrGender = extractNormalizedGenders(attrs.gender).join(", ");
        if (normAttrGender) attrs.gender = normAttrGender;
        else delete attrs.gender;
      }
    }
    // Resolve real document if id is slug, SKU, or ObjectId
    let existingDoc = await ProductRepository.findById(id);
    if (!existingDoc) {
      existingDoc = await ProductRepository.findBySlug(id);
    }
    if (!existingDoc) {
      throw new NotFoundError("Product");
    }
    const realId = String((existingDoc as any)._id);

    if (data.sku) {
      const check = await this.checkSkuAvailability(data.sku, realId);
      if (!check.available && check.existingProduct) {
        throw new ConflictError(
          `A product with SKU "${data.sku}" already exists ("${check.existingProduct.name}"). SKU must be unique across the catalog.`
        );
      }
    }
    if (data.slug) {
      data.slug = slugify(data.slug);
      const slugCheck = await this.checkSlugAvailability(data.slug, realId);
      if (!slugCheck.available && slugCheck.existingProduct) {
        throw new ConflictError(
          `A product with URL Slug "${data.slug}" already exists ("${slugCheck.existingProduct.name}"). URL slug must be unique.`
        );
      }
    }
    if (!data.slug && data.name) {
      data.slug = slugify(data.name);
    }

    const hasExistingSlugs = Array.isArray(existingDoc.categorySlugs) && existingDoc.categorySlugs.length > 0;
    if (
      data.categorySlugs !== undefined ||
      data.categoryId !== undefined ||
      (data.magentoCategories && !hasExistingSlugs)
    ) {
      const enriched = await this.resolveAndEnrichCategoryAssignment({
        name: data.name ?? existingDoc.name,
        magentoCategories: data.magentoCategories,
        categoryId: data.categoryId,
        categorySlugs: data.categorySlugs,
      });
      if (
        data.categorySlugs !== undefined ||
        data.categoryId !== undefined ||
        enriched.categorySlugs.length > 0
      ) {
        data.categorySlugs = enriched.categorySlugs;
        if (enriched.categoryIds.length > 0) {
          data.categoryIds = enriched.categoryIds;
        } else if (enriched.categorySlugs.length === 0 || enriched.categoryLookupSucceeded) {
          data.categoryIds = [];
        }
      }
      if (data.categoryId === undefined) {
        if (enriched.categoryId && (data.categorySlugs !== undefined || !existingDoc.categoryId)) {
          data.categoryId = enriched.categoryId;
        } else if (
          data.categorySlugs !== undefined &&
          enriched.categorySlugs.length === 0 &&
          existingDoc.categoryId
        ) {
          data.categoryId = "";
        }
      }
    }

    if (data.hiddenCategorySlugs !== undefined) {
      data.hiddenCategorySlugs = await this.resolveHiddenCategorySlugs(data.hiddenCategorySlugs);
    }
    if (data.forcedCategorySlugs !== undefined) {
      data.forcedCategorySlugs = await this.resolveHiddenCategorySlugs(data.forcedCategorySlugs);
    }

    let product;
    try {
    // Sanitize colorImages keys: MongoDB BSON keys cannot contain dots (.)
    if (data.colorImages && typeof data.colorImages === "object") {
      const sanitizedColorImages: Record<string, string> = {};
      const entries = data.colorImages instanceof Map
        ? Array.from(data.colorImages.entries())
        : Object.entries(data.colorImages);
      for (const [key, val] of entries) {
        if (typeof val === "string") {
          const safeKey = key.replace(/\./g, " ").replace(/\s+/g, " ").trim();
          sanitizedColorImages[safeKey] = val;
        }
      }
      data.colorImages = sanitizedColorImages;
    }
    // Sanitize colorSwatches keys: MongoDB BSON keys cannot contain dots (.)
    if (data.colorSwatches && typeof data.colorSwatches === "object") {
      const sanitizedColorSwatches: Record<string, string> = {};
      const entries = data.colorSwatches instanceof Map
        ? Array.from(data.colorSwatches.entries())
        : Object.entries(data.colorSwatches);
      for (const [key, val] of entries) {
        if (typeof val === "string") {
          const safeKey = key.replace(/\./g, " ").replace(/\s+/g, " ").trim();
          sanitizedColorSwatches[safeKey] = val;
        }
      }
      data.colorSwatches = sanitizedColorSwatches;
    }

    if (Array.isArray(data.variants)) {
      const existingVariants: any[] = Array.isArray(existingDoc.variants) ? existingDoc.variants : [];
      const existingVarById = new Map<string, any>();
      const existingVarBySku = new Map<string, any>();
      for (const ev of existingVariants) {
        if (ev?.id) existingVarById.set(String(ev.id).trim(), ev);
        if (ev?.sku) existingVarBySku.set(String(ev.sku).trim().toLowerCase(), ev);
      }

      const prevParentFrom = existingDoc.specialPriceFromDate;
      const prevParentTo = existingDoc.specialPriceToDate;
      const wasParentWindowExpired =
        Boolean(prevParentTo) && !isSpecialPriceDateRangeActive(prevParentFrom, prevParentTo, new Date());
      const isClearingParentToDate = data.specialPriceToDate === null;

      const clearedVariantSkusLower = new Set<string>();
      data.variants.forEach((v: any) => {
        if (v.color && typeof v.color === "string" && v.color.includes(".")) {
          v.color = v.color.replace(/\./g, " ").replace(/\s+/g, " ").trim();
        }
        if (v.attributes && typeof v.attributes === "object") {
          const col = v.attributes.color || v.attributes.colour;
          if (typeof col === "string" && col.includes(".")) {
            const cleanCol = col.replace(/\./g, " ").replace(/\s+/g, " ").trim();
            if (v.attributes.color) v.attributes.color = cleanCol;
            if (v.attributes.colour) v.attributes.colour = cleanCol;
          }
        }

        const matchedExisting =
          (v.id ? existingVarById.get(String(v.id).trim()) : undefined) ||
          (v.sku ? existingVarBySku.get(String(v.sku).trim().toLowerCase()) : undefined);

        if (v.specialPriceFromDate !== undefined) {
          v.specialPriceFromDate = parseDateOrNull(v.specialPriceFromDate) as any;
        } else if (matchedExisting?.specialPriceFromDate !== undefined && Number(v.specialPrice) > 0) {
          v.specialPriceFromDate = matchedExisting.specialPriceFromDate;
        }

        if (v.specialPriceToDate !== undefined) {
          v.specialPriceToDate = parseDateOrNull(v.specialPriceToDate) as any;
        } else if (matchedExisting?.specialPriceToDate !== undefined && Number(v.specialPrice) > 0) {
          v.specialPriceToDate = matchedExisting.specialPriceToDate;
        }

        const nextVarSp = Number(v.specialPrice) || 0;
        const prevVarSp = Number(matchedExisting?.specialPrice) || 0;
        if (nextVarSp > 0) {
          // Guard against the admin edit trap without stamping hidden variant dates:
          // when clearing an already-expired parent window, clear unchanged stale undated
          // variant specialPrices so they never resurrect as permanent sales or block future sales.
          if (
            wasParentWindowExpired &&
            isClearingParentToDate &&
            !v.specialPriceToDate &&
            matchedExisting &&
            prevVarSp === nextVarSp
          ) {
            v.specialPrice = null;
            if (v.sku) {
              clearedVariantSkusLower.add(String(v.sku).trim().toLowerCase());
            }
          }
        } else if (v.sku) {
          clearedVariantSkusLower.add(String(v.sku).trim().toLowerCase());
        }
      });

      if (
        typeof existingDoc.configurableVariations === "string" &&
        /special_?price=/i.test(existingDoc.configurableVariations) &&
        data.configurableVariations === undefined
      ) {
        const nextParentSp =
          data.specialPrice !== undefined ? Number(data.specialPrice) || 0 : Number(existingDoc.specialPrice) || 0;
        const anyVariantHasSp = data.variants.some((v: any) => (Number(v?.specialPrice) || 0) > 0);
        const nextConfigVar =
          !anyVariantHasSp && nextParentSp <= 0
            ? stripSpecialPriceFromConfigurableVariations(existingDoc.configurableVariations)
            : clearedVariantSkusLower.size > 0
              ? stripSpecialPriceFromConfigurableVariations(
                  existingDoc.configurableVariations,
                  clearedVariantSkusLower
                )
              : existingDoc.configurableVariations;
        if (nextConfigVar !== existingDoc.configurableVariations) {
          data.configurableVariations = nextConfigVar;
        }
      }
    } else if (
      data.specialPriceToDate === null &&
      existingDoc.specialPriceToDate &&
      !isSpecialPriceDateRangeActive(existingDoc.specialPriceFromDate, existingDoc.specialPriceToDate, new Date()) &&
      Array.isArray(existingDoc.variants) &&
      existingDoc.variants.some((v: any) => (Number(v?.specialPrice) || 0) > 0 && !v?.specialPriceToDate)
    ) {
      const clearedVariantSkusLower = new Set<string>();
      data.variants = existingDoc.variants.map((v: any) => {
        if ((Number(v?.specialPrice) || 0) > 0 && !v?.specialPriceToDate) {
          if (v?.sku) clearedVariantSkusLower.add(String(v.sku).trim().toLowerCase());
          return {
            ...v,
            specialPrice: null,
          };
        }
        return v;
      });
      if (
        typeof existingDoc.configurableVariations === "string" &&
        /special_?price=/i.test(existingDoc.configurableVariations) &&
        data.configurableVariations === undefined &&
        clearedVariantSkusLower.size > 0
      ) {
        const nextParentSp =
          data.specialPrice !== undefined ? Number(data.specialPrice) || 0 : Number(existingDoc.specialPrice) || 0;
        const anyVariantHasSp = data.variants.some((v: any) => (Number(v?.specialPrice) || 0) > 0);
        const nextConfigVar =
          !anyVariantHasSp && nextParentSp <= 0
            ? stripSpecialPriceFromConfigurableVariations(existingDoc.configurableVariations)
            : stripSpecialPriceFromConfigurableVariations(
                existingDoc.configurableVariations,
                clearedVariantSkusLower
              );
        if (nextConfigVar !== existingDoc.configurableVariations) {
          data.configurableVariations = nextConfigVar;
        }
      }
    }

    const effectiveAllowBackorders =
      data.allowBackorders !== undefined ? Boolean(data.allowBackorders) : Boolean(existingDoc.allowBackorders);
    const effectiveVariants = Array.isArray(data.variants)
      ? data.variants
      : Array.isArray(existingDoc.variants)
        ? existingDoc.variants
        : [];
    const effectiveQty =
      data.qty !== undefined
        ? Number(data.qty)
        : typeof (existingDoc as any).qty === "number"
          ? (existingDoc as any).qty
          : undefined;
    const prevVariants = Array.isArray(existingDoc.variants) ? existingDoc.variants : [];
    const prevQty =
      typeof (existingDoc as any).qty === "number" ? (existingDoc as any).qty : undefined;
    const prevHasInStockVariant =
      prevVariants.length > 0
        ? prevVariants.some((v: any) => (Number(v?.stock) || 0) > 0)
        : prevQty !== undefined
          ? prevQty > 0
          : undefined;

    const effectiveStockStatus =
      data.stockStatus !== undefined ? Number(data.stockStatus) : existingDoc.stockStatus;
    const nextStockStatus = this.resolveEffectiveStockStatus({
      stockStatus: effectiveStockStatus,
      qty: effectiveQty,
      variants: effectiveVariants,
      allowBackorders: effectiveAllowBackorders,
      prevQty,
      prevHasInStockVariant,
      prevStockStatus: existingDoc.stockStatus,
    });
    if (nextStockStatus !== undefined && nextStockStatus !== existingDoc.stockStatus) {
      data.stockStatus = nextStockStatus;
    } else if (nextStockStatus !== undefined && data.stockStatus !== undefined) {
      data.stockStatus = nextStockStatus;
    }

    const mirrorCtx = createMirrorContext({ context: "ProductService.updateProduct" });
    const mirroredUpdateData = await mirrorProductMediaUrls(data, mirrorCtx);
    if (mirrorCtx.warnings.length > 0) {
      options?.onMediaWarnings?.(mirrorCtx.warnings);
    }
    if (
      typeof mirroredUpdateData.slug === "string" &&
      mirroredUpdateData.slug.trim() &&
      mirroredUpdateData.slug !== existingDoc.slug
    ) {
      (mirroredUpdateData as any).metaOgScrapedAt = null;
      (mirroredUpdateData as any).metaOgScrapeFailedAt = null;
    }
    product = await ProductRepository.update(realId, mirroredUpdateData);
    } catch (err: any) {
      if (err.code === 11000) {
        if (err.keyPattern?.sku) {
          throw new ConflictError(`A product with SKU "${data.sku}" already exists. SKU must be unique.`);
        }
        if (err.keyPattern?.slug) {
          throw new ConflictError(`Slug "${data.slug}" already exists. Please choose a unique URL slug.`);
        }
      }
      throw err;
    }
    if (!product) throw new NotFoundError("Product");
    
    // Sync to search index & invalidate cache for old slug, new slug, and product ID
    await indexProduct(product);
    await this.invalidateProductCache(existingDoc.slug, realId);
    if (product.slug && product.slug !== existingDoc.slug) {
      await this.invalidateProductCache(product.slug, realId);
      if (existingDoc.slug) {
        const { UrlRedirectService } = await import("../url-redirect/url-redirect.service");
        await UrlRedirectService.recordSlugChange(
          `/${existingDoc.slug}`,
          `/${product.slug}`,
          "auto_product",
          `Product "${product.name}" slug updated`
        );
      }
    }
    triggerStorefrontRevalidation([
      ...collectProductRevalidatePaths(existingDoc),
      ...collectProductRevalidatePaths(product),
    ]);
    this.triggerMetaOgScrape(product, realId);
    
    return product;
  }

  static async deleteProduct(id: string): Promise<void> {
    const product = await ProductRepository.findById(id);
    if (!product) throw new NotFoundError("Product");
    await ProductRepository.delete(id);
    await removeProductFromIndex(id);
    await this.invalidateProductCache(product.slug, String((product as any)._id || id));
    triggerStorefrontRevalidation(collectProductRevalidatePaths(product));
  }

  private static async invalidateProductCache(slug?: string, id?: string) {
    await bumpCacheVersion("product");
    if (id) {
      await deleteCache(`product_slug_v7_${id}`);
    }
    if (slug) {
      await deleteCache(`product_slug_${slug}`);
      await deleteCache(`product_slug_v2_${slug}`);
      await deleteCache(`product_slug_v4_${slug}`);
      await deleteCache(`product_slug_v5_${slug}`);
      await deleteCache(`product_slug_v6_${slug}`);
      await deleteCache(`product_slug_v7_${slug}`);
      await deleteCache(`product_kit_v4_${slug}`);
      await deleteCache(`product_kit_v5_${slug}`);
      await deleteCache(`product_upsell_v4_${slug}`);
      await deleteCache(`product_upsell_v5_${slug}`);
      await deleteCache(`product_crosssell_v3_${slug}`);
      await deleteCache(`product_crosssell_v4_${slug}`);
    }
    await clearProductCaches(Boolean(slug));
    await markCacheDirty({
      productSlugs: slug ? [slug] : [],
      globalTargets: ["listings", "homepage"],
    });
  }

  static async bulkUpdateFromCsv(csvContent: string): Promise<{ successCount: number; errorRows: any[] }> {
    const Papa = (await import("papaparse")).default;
    const mongoose = (await import("mongoose")).default;

    return new Promise((resolve, reject) => {
      Papa.parse(csvContent, {
        header: true,
        skipEmptyLines: true,
        complete: async (results: any) => {
          const rows = results.data as any[];
          let successCount = 0;
          const errorRows: any[] = [];

          let session: any = null;
          const canUseTx = await supportsTransactions();
          if (canUseTx) {
            try {
              session = await mongoose.startSession();
              session.startTransaction();
            } catch {
              session = null; // graceful fallback for standalone MongoDB instances
            }
          }

          try {
            // Load active & deleted categories once before row loop so CSV binds directly to MongoDB CategoryModel
            let bulkDbCategories: CategoryDocLike[] = [];
            try {
              const { CategoryModel } = await import("../category/category.model");
              if (mongoose.connection?.readyState === 1 && typeof CategoryModel?.find === "function") {
                const docs = await CategoryModel.find({})
                  .select("_id name slug parentId isDeleted")
                  .lean()
                  .exec();
                if (Array.isArray(docs)) bulkDbCategories = docs as CategoryDocLike[];
              }
            } catch {
              bulkDbCategories = [];
            }

            const { ProductModel } = await import("./product.model");
            const canReadExistingProduct =
              mongoose.connection?.readyState === 1 && typeof ProductModel?.findOne === "function";
            const csvMirrorCtx = createMirrorContext({ context: "ProductService.bulkUpdateFromCsv" });

            for (let i = 0; i < rows.length; i++) {
              const row = rows[i];
              if (!row || typeof row !== "object") continue;

              // Helper for case-insensitive, BOM-safe column extraction (returns undefined for blanks/whitespace)
              const getCol = (aliases: string[]) => getCsvColumnValue(row, aliases);

              const rawOldSku = getCol(["old_sku", "oldSku", "original_sku", "previous_sku", "rename_from"]);
              const rawSku = getCol(["sku", "SKU", "Sku", "variant_sku", "variantSku", "new_sku", "newSku"]);

              const lookupSku = (rawOldSku || rawSku)?.trim();
              if (!lookupSku) {
                errorRows.push({ row: i + 2, reason: "SKU is missing in CSV row" });
                continue;
              }

              const updateData: any = {};

              // SKU Renaming: if old_sku was specified and differs from new sku
              if (rawOldSku && rawSku && rawOldSku.trim().toLowerCase() !== rawSku.trim().toLowerCase()) {
                updateData.sku = rawSku.trim();
                updateData.newSku = rawSku.trim();
              }

              // 1. Basic Information & Content
              const rawName = getCol(["name", "Name", "title", "Title", "product_name"]);
              if (rawName && rawName.toLowerCase() !== "#n/a") {
                updateData.name = rawName;
              }

              const rawDesc = getCol(["description", "Description"]);
              if (rawDesc) {
                updateData.description = rawDesc;
              }

              const rawShortDesc = getCol(["short_description", "shortDescription", "ShortDescription"]);
              if (rawShortDesc) {
                updateData.shortDescription = rawShortDesc;
              }

              const { parseCsvCustomSpecs } = await import("../../core/utils/csvMigrationHelper");
              const parsedCustomSpecs = parseCsvCustomSpecs(getCol(["custom_specs", "custom_specifications"]));
              if (parsedCustomSpecs && parsedCustomSpecs.length > 0) {
                updateData.customSpecs = parsedCustomSpecs;
              }

              const rawSlug = getCol(["url_key", "slug", "urlKey", "UrlKey"]);
              if (rawSlug) {
                updateData.slug = slugify(rawSlug);
              }

              // 2. Pricing & Dates (strict numeric/date validation so garbage values never write NaN or Invalid Date)
              const parsedPrice = parseCsvNumber(getCol(["price", "basePrice", "base_price", "Price"]));
              if (parsedPrice !== undefined && parsedPrice > 0) {
                updateData.basePrice = parsedPrice;
              }

              const parsedSpecialPrice = parseCsvNumber(getCol(["special_price", "specialPrice", "SpecialPrice", "specialprice"]));
              if (parsedSpecialPrice !== undefined && parsedSpecialPrice > 0) {
                updateData.specialPrice = parsedSpecialPrice;
              }

              const parsedSpecialFrom = parseCsvDate(getCol(["special_from_date", "specialPriceFromDate", "special_from"]));
              if (parsedSpecialFrom) {
                updateData.specialPriceFromDate = parsedSpecialFrom;
              }

              const parsedSpecialTo = parseCsvDate(getCol(["special_to_date", "specialPriceToDate", "special_to"]));
              if (parsedSpecialTo) {
                updateData.specialPriceToDate = parsedSpecialTo;
              }

              // 3. Inventory, Stock & Shipping
              const parsedQty = parseCsvInt(getCol(["qty", "stock", "quantity", "Qty", "Stock"]));
              if (parsedQty !== undefined) {
                updateData.qty = parsedQty;
              }

              const parsedStockStatus = parseCsvStockStatus(getCol(["is_in_stock", "stockStatus", "stock_status", "isInStock"]));
              if (parsedStockStatus !== undefined) {
                updateData.stockStatus = parsedStockStatus;
              } else if (parsedQty !== undefined) {
                updateData.stockStatus = parsedQty > 0 ? 1 : 0;
              }

              const rawBackorders = getCol(["backorders", "allowBackorders", "allow_backorders"]);
              if (rawBackorders !== undefined) {
                updateData.allowBackorders = rawBackorders === "1" || rawBackorders.toLowerCase() === "true";
              }

              const rawFreeShipping = getCol(["free_shipping", "isFreeShipping", "is_free_shipping"]);
              if (rawFreeShipping !== undefined) {
                updateData.isFreeShipping = rawFreeShipping === "1" || rawFreeShipping.toLowerCase() === "true";
              }

              const rawShipCost = getCol(["ship_cost", "shippingFee", "shipping_fee", "shipping_charge"]);
              if (rawShipCost !== undefined) {
                const parsedShipCost = parseCsvNumber(rawShipCost);
                if (parsedShipCost !== undefined && parsedShipCost >= 0) {
                  if (parsedShipCost > 0) {
                    updateData["attributes.ship_cost"] = String(parsedShipCost);
                    updateData.isFreeShipping = false;
                  } else {
                    updateData["attributes.ship_cost"] = "";
                  }
                }
              }

              // 4. Physical Specs & Logistics (Weight, Dimensions — only write when present)
              const parsedWeight = extractProductWeight(row);
              if (parsedWeight.weight !== undefined && parsedWeight.weight > 0) {
                updateData.weight = parsedWeight.weight;
                updateData.weightUnit = parsedWeight.weightUnit || "kg";
              }

              // Auto-catch dimensions from separate columns (length/breadth/height, l/w/h, etc.), combined string (30x20x10), or attributes
              const parsedDims = extractProductDimensions(row);
              const hasParsedDimensions =
                (parsedDims.length !== undefined && parsedDims.length > 0) ||
                (parsedDims.breadth !== undefined && parsedDims.breadth > 0) ||
                (parsedDims.height !== undefined && parsedDims.height > 0);
              if (hasParsedDimensions) {
                if (parsedDims.length !== undefined && parsedDims.length > 0) updateData.length = parsedDims.length;
                if (parsedDims.breadth !== undefined && parsedDims.breadth > 0) updateData.breadth = parsedDims.breadth;
                if (parsedDims.height !== undefined && parsedDims.height > 0) updateData.height = parsedDims.height;
                updateData.dimensionUnit = parsedDims.dimensionUnit || "cm";
              }

              const rawGender = getCol(["gender", "Gender"]);
              if (rawGender) {
                const normalizedGender = extractNormalizedGenders(rawGender).join(", ");
                if (normalizedGender) {
                  updateData.gender = normalizedGender;
                }
              }

              const rawCountry = getCol(["country_of_manufacture", "countryOfManufacture", "country"]);
              if (rawCountry) {
                updateData.countryOfManufacture = rawCountry;
              }

              const rawHsn = getCol(["hsn_code", "hsnCode", "hsncode", "tax_class_name", "taxClassName"]);
              if (rawHsn) {
                updateData.hsnCode = rawHsn;
              }

              // 5. SEO & Meta Tags
              const rawMetaTitle = getCol(["meta_title", "metaTitle", "MetaTitle"]);
              if (rawMetaTitle) {
                updateData.metaTitle = rawMetaTitle;
              }

              const rawMetaDesc = getCol(["meta_description", "metaDescription", "MetaDescription"]);
              if (rawMetaDesc) {
                updateData.metaDescription = rawMetaDesc;
              }

              const rawMetaKeywords = getCol(["meta_keyword", "meta_keywords", "metaKeywords", "MetaKeywords"]);
              if (rawMetaKeywords) {
                updateData.metaKeywords = rawMetaKeywords;
              }

              // 6. Cross-sells, Upsells & Related SKUs
              const parseSkuList = (val: string): string[] =>
                val.split(/[,|]/).map((s) => s.trim()).filter(Boolean);

              const rawRelated = getCol(["related_skus", "relatedSkus", "RelatedSkus"]);
              if (rawRelated) {
                updateData.relatedSkus = parseSkuList(rawRelated);
              }

              const rawUpsell = getCol(["upsell_skus", "upsellSkus", "UpsellSkus"]);
              if (rawUpsell) {
                updateData.upsellSkus = parseSkuList(rawUpsell);
              }

              const rawCrosssell = getCol(["crosssell_skus", "crosssellSkus", "CrosssellSkus"]);
              if (rawCrosssell) {
                updateData.crosssellSkus = parseSkuList(rawCrosssell);
              }

              // 7. Swatches & Size Chart
              const rawSizeChart = getCol([
                "size_chart",
                "sizeChart",
                "SizeChart",
                "sizechart",
                "size_chart_01",
                "size_guide",
                "sizeGuide",
                "SizeGuide",
                "Size Chart",
                "Size chart",
              ]);
              if (rawSizeChart) {
                const mirroredSizeChart = await mirrorExternalImageUrl(
                  rawSizeChart,
                  `${updateData.name || lookupSku} Size Chart`,
                  csvMirrorCtx
                );
                updateData.sizeChart = mirroredSizeChart;
                updateData.size_chart = mirroredSizeChart;
              }

              const rawColorSwatches = getCol(["color_swatches", "colorSwatches", "ColorSwatches"]);
              if (rawColorSwatches) {
                const parsedSwatches: Record<string, string> = {};
                rawColorSwatches.split("|").forEach((item: string) => {
                  const eqIdx = item.indexOf("=");
                  if (eqIdx !== -1) {
                    const col = item.slice(0, eqIdx);
                    const hex = item.slice(eqIdx + 1);
                    if (col && hex) {
                      const cleanKey = col.replace(/\./g, " ").replace(/\s+/g, " ").trim();
                      parsedSwatches[cleanKey] = hex.trim();
                    }
                  }
                });
                if (Object.keys(parsedSwatches).length > 0) {
                  updateData.colorSwatches = parsedSwatches;
                }
              }

              // 8. Status & Visibility
              const rawStatus = getCol(["status", "product_online"]);
              if (rawStatus !== undefined) {
                const normStatus = rawStatus.trim().toLowerCase();
                if (normStatus === "1" || normStatus === "published" || normStatus === "enabled") {
                  updateData.status = "published";
                } else if (normStatus === "archived") {
                  updateData.status = "archived";
                } else {
                  updateData.status = "draft";
                  if (normStatus === "0" || normStatus === "false") {
                    updateData._preserveEnabledVariantOnLegacyZero = true;
                  }
                }
              }

              // 9. Brand (auto-link brandId and brandSlug if matched)
              const rawBrand = getCol(["brand", "Brand"]);
              if (rawBrand) {
                const cleanBrand = rawBrand;
                updateData.brand = cleanBrand;
                try {
                  const { BrandModel } = await import("../brand/brand.model");
                  const lookupTerms = getBrandLookupTerms(cleanBrand);
                  const matchedBrands: any[] = await BrandModel.find({
                    isDeleted: { $ne: true },
                    $or: [
                      { name: new RegExp(`^${cleanBrand.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") },
                      { slug: { $in: lookupTerms } },
                      { aliases: { $in: lookupTerms } },
                    ],
                  }).lean().exec();
                  const brandDoc: any =
                    resolveBrandAliasMatch(cleanBrand, matchedBrands).match || matchedBrands[0] || null;
                  if (brandDoc && brandDoc._id) {
                    updateData.brandId = brandDoc._id.toString();
                    updateData.brandSlug = brandDoc.slug;
                  }
                } catch {
                  // Continue if BrandModel lookup fails
                }
              }

              // 10. Categories & DB-backed resolution (smart diff protects unchanged Admin edits while allowing CSV edits)
              const rawCats = getCol(["categories", "magentoCategories", "category"]);
              const rawCategorySlugs = getCol(["category_slugs", "categorySlugs", "categoryslugs"]);
              const rawHiddenCategorySlugs = getCol([
                "hidden_category_slugs",
                "hiddenCategorySlugs",
                "hiddencategoryslugs",
              ]);

              if (rawHiddenCategorySlugs) {
                const parsedHidden = normalizeCategorySlugList(rawHiddenCategorySlugs);
                if (parsedHidden.length > 0) {
                  updateData.hiddenCategorySlugs = parsedHidden;
                }
              }

              const parsedExplicitCatSlugs = rawCategorySlugs
                ? normalizeCategorySlugList(rawCategorySlugs)
                : [];

              if (parsedExplicitCatSlugs.length > 0 || rawCats) {
                let existingCatCtx: {
                  name?: string;
                  categoryId?: string;
                  categorySlugs?: string[];
                  magentoCategories?: string;
                } | null = null;
                if (canReadExistingProduct) {
                  try {
                    const escapedLookup = lookupSku.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
                    const findQ = ProductModel.findOne({
                      sku: new RegExp(`^${escapedLookup}$`, "i"),
                    })
                      .select("name categoryId categorySlugs magentoCategories")
                      .lean();
                    existingCatCtx = (await (session ? findQ.session(session) : findQ).exec()) as any;
                  } catch {
                    existingCatCtx = null;
                  }
                }

                const catUpdate = resolveCsvExistingCategoryUpdate({
                  name: updateData.name || existingCatCtx?.name || "",
                  rawCategories: rawCats,
                  explicitCategorySlugs: parsedExplicitCatSlugs,
                  existing: existingCatCtx,
                  dbCategories: bulkDbCategories,
                });

                if (catUpdate) {
                  updateData.categorySlugs = catUpdate.categorySlugs;
                  if (catUpdate.categoryId) updateData.categoryId = catUpdate.categoryId;
                  if (catUpdate.categoryIds.length > 0 || bulkDbCategories.length > 0) {
                    updateData.categoryIds = catUpdate.categoryIds;
                  }
                  if (catUpdate.magentoCategories) {
                    updateData.magentoCategories = catUpdate.magentoCategories;
                  }
                }
              }

              try {
                let product = await ProductRepository.updateBySku(lookupSku, updateData, session);

                // Fallback: if old_sku column contained a historical reference while current sku exists in DB
                if (!product && rawOldSku && rawSku && rawOldSku.trim().toLowerCase() !== rawSku.trim().toLowerCase()) {
                  const { sku: _dropSku, newSku: _dropNewSku, ...updateWithoutRename } = updateData;
                  product = await ProductRepository.updateBySku(rawSku.trim(), updateWithoutRename, session);
                }

                if (!product) {
                  errorRows.push({ row: i + 2, reason: `Product or Variant with SKU "${lookupSku}" not found` });
                } else {
                  successCount++;
                  indexProduct(product).catch((err) =>
                    logger.error(`[BulkCsvUpdate] Meilisearch sync failed for SKU ${lookupSku}:`, err)
                  );
                  await this.invalidateProductCache(
                    product.slug,
                    (product as any)?._id ? String((product as any)._id) : undefined
                  );
                }
              } catch (rowErr: any) {
                errorRows.push({ row: i + 2, reason: rowErr.message || `Failed to update SKU "${lookupSku}"` });
              }
            }

            if (session) {
              await session.commitTransaction();
              session.endSession();
            }
            if (successCount > 0) {
              triggerStorefrontRevalidation(["/", "/products", "/sale", "/sitemap.xml"]);
            }
            resolve({ successCount, errorRows });
          } catch (error: any) {
            if (session) {
              await session.abortTransaction();
              session.endSession();
            }
            reject(error);
          }
        },
        error: (error: any) => {
          reject(error);
        },
      });
    });
  }

  static async exportCsv(
    brand?: string,
    onProgress?: (percent: number) => void | Promise<void>
  ): Promise<string> {
    const { ProductModel } = await import("./product.model");
    
    const filter: any = {};
    if (brand && brand.trim() && brand !== "all") {
      const cleanBrand = brand.trim();
      let brandDoc: any = null;
      try {
        const { BrandModel } = await import("../brand/brand.model");
        brandDoc = await BrandModel.findOne({
          $or: [
            { slug: cleanBrand.toLowerCase() },
            { name: new RegExp(`^${cleanBrand.replace(/[.*+?^${}()|[\\]\\]/g, "\\$&")}$`, "i") },
          ],
        }).lean().exec();
      } catch (err) {
        // Continue with name match
      }

      const matchingNames = new Set<string>([cleanBrand]);
      if (brandDoc) {
        if (brandDoc.name) matchingNames.add(brandDoc.name);
        if (brandDoc.slug) matchingNames.add(brandDoc.slug);
      }

      const regexPattern = Array.from(matchingNames)
        .map((n) => n.replace(/[.*+?^${}()|[\\]\\]/g, "\\$&"))
        .join("|");

      filter.$or = [
        { brand: { $regex: new RegExp(regexPattern, "i") } },
        ...(brandDoc?._id ? [{ brandId: brandDoc._id.toString() }] : []),
      ];
    }

    // Load active CategoryModel docs once so CSV export outputs truthful real DB categories
    let exportDbCategories: CategoryDocLike[] = [];
    try {
      const mongoose = await import("mongoose");
      const { CategoryModel } = await import("../category/category.model");
      if (mongoose.default.connection?.readyState === 1 && typeof CategoryModel?.find === "function") {
        const docs = await CategoryModel.find({ isDeleted: { $ne: true } })
          .select("_id name slug parentId isDeleted")
          .lean()
          .exec();
        if (Array.isArray(docs)) exportDbCategories = docs as CategoryDocLike[];
      }
    } catch {
      exportDbCategories = [];
    }

    // Stream full product documents via MongoDB cursor for progressive export
    const totalProducts = await ProductModel.countDocuments(filter);
    await onProgress?.(15);

    // Map to Magento CSV Headers with truthful DB category columns, image labels, and swatches
    const baseHeaders = [
      "sku", "name", "description", "short_description", "custom_specs", "url_key", "price", "special_price",
      "special_from_date", "special_to_date", "weight", "weight_unit", "length", "breadth", "height", "dimension_unit", "is_in_stock", "qty", "min_cart_qty", "max_cart_qty", "product_type",
      "categories", "category_slugs", "hidden_category_slugs", "legacy_magento_categories", "brand", "tax_class_name", "hsn_code", "status", "visibility",
      "base_image", "base_image_label",
      "additional_images", "additional_image_labels",
      "swatch_image", "swatch_image_label",
      "color_swatches",
      "configurable_variations", "related_skus", "upsell_skus", "crosssell_skus", "size_chart", "gender",
      "country_of_manufacture", "attribute_set_code", "configurable_variation_labels", "free_shipping", "ship_cost",
      "backorders", "video_url", "google_product_category", "tags", "is_featured", "show_featured_badge", "is_best_seller", "meta_title", "meta_keyword", "meta_description"
    ];

    const baseHeaderSet = new Set(baseHeaders);
    const ignoredExportAttrKeys = new Set([
      "codazon_custom_tab",
      "product name",
      "options_container",
      "has_options",
      "required_options",
      "gift_message_available",
      "additional_attributes",
      "url_path",
      "small_image",
      "thumbnail",
      "frameborder",
      "allowfullscreen",
      "size_chart_01",
      "size_chart_02",
      "size_chart_03",
    ]);

    const isCleanExportAttrKey = (key: string): boolean => {
      const k = key.trim().toLowerCase();
      if (!k || k.length > 35) return false;
      if (/["'|,<>{}()[\]]/.test(k)) return false;
      if (ignoredExportAttrKeys.has(k) || k.startsWith("size_chart") || k.startsWith("sizechart")) return false;
      return true;
    };

    const escapeCsv = (str: any) => {
      if (str === null || str === undefined) return "";
      const s = String(str);
      if (s.includes(",") || s.includes('"') || s.includes("\n") || s.includes("\r")) {
        return `"${s.replace(/"/g, '""')}"`;
      }
      return s;
    };

    const dynamicAttrKeys = new Set<string>();
    const stagedRows: Array<{
      baseRow: any[];
      attrsObj: Record<string, any>;
      isChild?: boolean;
      vColor?: string;
      vSize?: string;
    }> = [];

    let processedCount = 0;
    const cursor = ProductModel.find(filter)
      .lean()
      .cursor({ batchSize: 250 });

    try {
      for await (const p of cursor as AsyncIterable<any>) {
        const parentAttrsObj =
          p.attributes instanceof Map ? Object.fromEntries(p.attributes) : (p.attributes || {});
        if (parentAttrsObj && typeof parentAttrsObj === "object") {
          for (const k of Object.keys(parentAttrsObj)) {
            if (!baseHeaderSet.has(k) && k !== "size_chart" && isCleanExportAttrKey(k)) {
              dynamicAttrKeys.add(k);
            }
          }
        }
      const baseImg = p.images?.[0]?.url || "";
      const baseImgAlt = p.images?.[0]?.altText || p.name || "";
      const additionalImgs = p.images?.slice(1).map((i: any) => i.url).join(",") || "";
      const additionalImgAlts = p.images?.slice(1).map((i: any) => i.altText || p.name || "").join(",") || "";

      // Extract swatch image from colorImages or first variant
      let swatchImg = "";
      let swatchAlt = "";
      if (p.colorImages) {
        const cMap = p.colorImages instanceof Map ? Object.fromEntries(p.colorImages) : p.colorImages;
        const firstVal = Object.values(cMap)[0];
        if (typeof firstVal === "string") swatchImg = firstVal;
      }
      if (!swatchImg && p.variants?.[0]?.imageUrl) {
        swatchImg = p.variants[0].imageUrl;
        swatchAlt = p.variants[0].altText || p.variants[0].images?.[0]?.altText || "";
      }

      // Extract colorSwatches formatted string
      let colorSwatchesStr = "";
      if (p.colorSwatches && typeof p.colorSwatches === "object") {
        const sMap = p.colorSwatches instanceof Map ? Object.fromEntries(p.colorSwatches) : p.colorSwatches;
        colorSwatchesStr = Object.entries(sMap).map(([col, hex]) => `${col}=${hex}`).join("|");
      }

      const configurableVars = p.variants?.map((v: any) => {
        const rawVarAttrs = v.attributes instanceof Map ? Object.fromEntries(v.attributes) : (v.attributes || {});
        const attrs = Object.entries(rawVarAttrs).map(([k, val]) => `${k}=${val}`).join(",");
        const specialPart = v.specialPrice && Number(v.specialPrice) > 0 ? `,special_price=${v.specialPrice}` : "";
        const specialFromPart = v.specialPriceFromDate
          ? `,special_from_date=${new Date(v.specialPriceFromDate).toISOString().split("T")[0]}`
          : "";
        const specialToPart = v.specialPriceToDate
          ? `,special_to_date=${new Date(v.specialPriceToDate).toISOString().split("T")[0]}`
          : "";
        const statusPart = v.status === "disabled" ? ",status=0" : "";
        const imgPart = v.imageUrl ? `,image=${v.imageUrl}` : "";
        const altPart = (v.altText || v.images?.[0]?.altText) ? `,altText=${v.altText || v.images?.[0]?.altText}` : "";
        return `sku=${v.sku},price=${v.price}${specialPart}${specialFromPart}${specialToPart},qty=${v.stock}${statusPart}${attrs ? ',' + attrs : ''}${imgPart}${altPart}`;
      }).join("|") || p.configurableVariations || "";

      const cleanCustomSpecs = Array.isArray((p as any).customSpecs)
        ? (p as any).customSpecs
            .filter((s: any) => s?.label && s?.value)
            .map((s: any) => ({
              label: String(s.label).trim(),
              value: String(s.value).trim(),
            }))
        : [];
      const hasPipeOrDash = cleanCustomSpecs.some(
        (s: { label: string; value: string }) =>
          s.label.includes("|") || s.label.includes(" - ") || s.value.includes("|") || s.value.includes(" - ")
      );
      const customSpecsStr =
        cleanCustomSpecs.length === 0
          ? ""
          : hasPipeOrDash
          ? JSON.stringify(cleanCustomSpecs)
          : cleanCustomSpecs.map((s: { label: string; value: string }) => `${s.label} - ${s.value}`).join(" | ");

      const realCategorySlugs = Array.isArray(p.categorySlugs) ? p.categorySlugs.join(",") : "";
      const realHiddenCategorySlugs = Array.isArray((p as any).hiddenCategorySlugs)
        ? (p as any).hiddenCategorySlugs.join(",")
        : "";
      const formattedCategories =
        Array.isArray(p.categorySlugs) && p.categorySlugs.length > 0 && exportDbCategories.length > 0
          ? formatCategoryPathsFromSlugs(p.categorySlugs, exportDbCategories).join(",")
          : p.magentoCategories || realCategorySlugs;

      // 1. Parent product row
      const parentBaseRow = [
        p.sku,
        p.name,
        p.description,
        p.shortDescription,
        customSpecsStr,
        p.slug,
        p.basePrice,
        p.specialPrice || "",
        p.specialPriceFromDate ? new Date(p.specialPriceFromDate).toISOString().split("T")[0] : "",
        p.specialPriceToDate ? new Date(p.specialPriceToDate).toISOString().split("T")[0] : "",
        p.weight || "",
        (p as any).weightUnit || "kg",
        (p as any).length || "",
        (p as any).breadth || "",
        (p as any).height || "",
        (p as any).dimensionUnit || "cm",
        p.stockStatus,
        p.qty,
        (p as any).minCartQty || "",
        (p as any).maxCartQty || "",
        p.productType,
        formattedCategories,
        realCategorySlugs,
        realHiddenCategorySlugs,
        p.magentoCategories || "",
        p.brand || "",
        p.taxClassName || "",
        (p as any).hsnCode || "",
        p.status === "published" ? "1" : p.status === "archived" ? "archived" : "draft",
        p.visibility || "",
        baseImg,
        baseImgAlt,
        additionalImgs,
        additionalImgAlts,
        swatchImg,
        swatchAlt,
        colorSwatchesStr,
        configurableVars,
        p.relatedSkus?.join(",") || "",
        p.upsellSkus?.join(",") || "",
        p.crosssellSkus?.join(",") || "",
        p.sizeChart || (p.attributes && p.attributes.size_chart) || "",
        extractNormalizedGenders(p.gender).join(", "),
        p.countryOfManufacture || "",
        p.attributeSetCode || "",
        p.configurableVariationLabels || "",
        p.isFreeShipping ? "1" : "0",
        (p.attributes instanceof Map ? p.attributes.get("ship_cost") : p.attributes?.ship_cost) || "",
        p.allowBackorders ? "1" : "0",
        p.videoUrl || "",
        (p as any).googleProductCategory || "",
        Array.isArray(p.tags) ? p.tags.join(",") : "",
        p.isFeatured ? "1" : "0",
        (p as any).showFeaturedBadge ? "1" : "0",
        (p as any).isBestSeller ? "1" : "0",
        p.metaTitle || "",
        p.metaKeywords || "",
        p.metaDescription || "",
      ];

      stagedRows.push({ baseRow: parentBaseRow, attrsObj: parentAttrsObj });

      // 2. Export individual child variant rows for complete visibility & bulk editing
      if (p.variants && Array.isArray(p.variants) && p.variants.length > 0) {
        p.variants.forEach((v: any) => {
          const vColor = v.attributes instanceof Map
            ? (v.attributes.get("color") || v.attributes.get("colour") || "")
            : (v.attributes?.color || v.attributes?.colour || v.color || "");
          const vSize = v.attributes instanceof Map
            ? (v.attributes.get("size") || v.attributes.get("eu_size") || "")
            : (v.attributes?.size || v.attributes?.eu_size || v.size || "");
          const vName = `${p.name} - ${[vColor, vSize].filter(Boolean).join(" ")}`.trim();
          const vImg = v.imageUrl || v.images?.[0]?.url || "";
          const vAlt = v.altText || v.images?.[0]?.altText || vName;

          const childBaseRow = [
            v.sku,
            vName,
            p.description,
            p.shortDescription,
            "", // custom_specs (inherited on parent)
            `${p.slug}-${slugify(v.sku)}`,
            v.price ?? p.basePrice,
            v.specialPrice || "",
            v.specialPriceFromDate ? new Date(v.specialPriceFromDate).toISOString().split("T")[0] : "",
            v.specialPriceToDate ? new Date(v.specialPriceToDate).toISOString().split("T")[0] : "",
            v.weight || p.weight || "",
            (v as any).weightUnit || (p as any).weightUnit || "kg",
            (v as any).length || (p as any).length || "",
            (v as any).breadth || (p as any).breadth || "",
            (v as any).height || (p as any).height || "",
            (v as any).dimensionUnit || (p as any).dimensionUnit || "cm",
            (v.stock > 0 || p.allowBackorders) ? "1" : "0",
            v.stock ?? 0,
            "", // min_cart_qty
            "", // max_cart_qty
            "simple", // child product type
            formattedCategories,
            realCategorySlugs,
            realHiddenCategorySlugs,
            p.magentoCategories || "",
            p.brand || "",
            p.taxClassName || "",
            v.hsnCode || (p as any).hsnCode || "",
            v.status === "disabled" ? "0" : "1",
            "Not Visible Individually", // standard Magento child visibility
            vImg,
            vAlt,
            "", // additional_images
            "", // additional_image_labels
            vImg,
            vAlt,
            "", // color_swatches
            "", // configurable_variations
            "", // related_skus
            "", // upsell_skus
            "", // crosssell_skus
            p.sizeChart || "",
            extractNormalizedGenders(p.gender).join(", "),
            p.countryOfManufacture || "",
            p.attributeSetCode || "",
            "", // configurable_variation_labels
            p.isFreeShipping ? "1" : "0",
            "", // ship_cost (inherited from parent)
            p.allowBackorders ? "1" : "0",
            "", // video_url
            "", // google_product_category
            "", // tags
            "", // is_featured
            "", // show_featured_badge
            "", // is_best_seller
            vName,
            p.metaKeywords || "",
            p.metaDescription || "",
          ];

          stagedRows.push({
            baseRow: childBaseRow,
            attrsObj: parentAttrsObj,
            isChild: true,
            vColor,
            vSize,
          });
        });
      }

      processedCount++;
      if (onProgress && totalProducts > 0 && (processedCount % 150 === 0 || processedCount === totalProducts)) {
        const pct = 15 + Math.round((processedCount / totalProducts) * 55);
        await onProgress(Math.min(70, pct));
      }
      }
    } finally {
      await cursor.close().catch(() => {});
    }

    await onProgress?.(75);

    const dynamicHeaders = Array.from(dynamicAttrKeys);
    const allHeaders = [...baseHeaders, ...dynamicHeaders];

    const rows = stagedRows.map((entry) => {
      const dynamicRow = entry.isChild
        ? dynamicHeaders.map((k) => {
            if (k === "color") return entry.vColor || "";
            if (k === "size") return entry.vSize || "";
            return entry.attrsObj[k] || "";
          })
        : dynamicHeaders.map((k) => entry.attrsObj[k] || "");
      return [...entry.baseRow, ...dynamicRow].map(escapeCsv).join(",");
    });

    await onProgress?.(85);
    return [allHeaders.join(","), ...rows].join("\n");
  }

  /**
   * Returns lightweight, Redis-cached product slugs and updatedAt timestamps for sitemap.xml.
   */
  static async getSitemapEntries(): Promise<Array<{ slug: string; updatedAt?: Date | string }>> {
    const cacheKey = "products_sitemap_entries";
    const cached = await getCache<Array<{ slug: string; updatedAt?: Date | string }>>(cacheKey);
    if (cached) {
      return cached;
    }

    const entries = await ProductRepository.findSitemapEntries();
    await setCache(cacheKey, entries, 3600);
    return entries;
  }

  private static isEligibleForMetaOgScrape(product?: Partial<IProduct> | null): boolean {
    if (!product || !product.slug || !product.slug.trim()) return false;
    if (product.status === "draft" || product.status === "archived") return false;
    if (product.visibility === "1" || product.visibility === "Not Visible Individually") {
      return false;
    }
    const cleanSlug = product.slug.trim().replace(/^\/+/, "");
    if (/^(?:test(?:[-_]|$)|root[-_]test)/i.test(cleanSlug)) return false;
    return true;
  }

  private static triggerMetaOgScrape(product?: Partial<IProduct> | null, explicitId?: string): void {
    if (!this.isEligibleForMetaOgScrape(product) || !product?.slug) return;
    const productId = explicitId || String((product as any)?._id || "");
    void MetaConversionService.requestUrlScrape(product.slug)
      .then(async (result) => {
        if (result.ok && productId) {
          await ProductRepository.markMetaOgScrapedAt(productId, new Date());
        }
      })
      .catch((err) => {
        logger.warn(
          { slug: product.slug, error: err?.message || "unknown" },
          "[MetaScrape] Background scrape callback failed."
        );
      });
  }

  private static metaScrapeInProgress = false;

  /**
   * Rate-limited batch backfill that pre-scrapes published product URLs into Meta's
   * Open Graph cache. Stops immediately on missing credentials/origin, auth errors,
   * or Meta rate-limit signals so app quota is protected. Per-URL failures receive
   * a 24-hour retry backoff so broken slugs never starve healthy products.
   */
  static async processMetaOgScrapeBackfill(limit = 25): Promise<{
    scanned: number;
    scraped: number;
    failed: number;
    skipped: number;
    stoppedReason: string | null;
  }> {
    if (this.metaScrapeInProgress) {
      return {
        scanned: 0,
        scraped: 0,
        failed: 0,
        skipped: 0,
        stoppedReason: "already_running",
      };
    }

    this.metaScrapeInProgress = true;
    const summary = {
      scanned: 0,
      scraped: 0,
      failed: 0,
      skipped: 0,
      stoppedReason: null as string | null,
    };

    try {
      const safeLimit = Math.max(1, Math.min(50, Math.floor(Number(limit) || 25)));
      const nowMs = Date.now();
      const staleBefore = new Date(nowMs - 30 * 24 * 60 * 60 * 1000);
      const retryFailedBefore = new Date(nowMs - 24 * 60 * 60 * 1000);
      const pending = await ProductRepository.findProductsPendingMetaScrape(
        safeLimit,
        staleBefore,
        retryFailedBefore
      );

      for (let i = 0; i < pending.length; i++) {
        const item = pending[i];
        if (!item?.slug) {
          summary.skipped++;
          continue;
        }

        summary.scanned++;
        const result = await MetaConversionService.requestUrlScrape(item.slug, { force: true });

        if (result.ok) {
          summary.scraped++;
          await ProductRepository.markMetaOgScrapedAt(String(item._id), new Date());
        } else if (result.skipped) {
          summary.skipped++;
          if (result.reason === "missing_token" || result.reason === "missing_origin") {
            summary.stoppedReason = result.reason;
            break;
          }
          await ProductRepository.markMetaOgScrapeFailedAt(String(item._id), new Date());
        } else {
          summary.failed++;
          if (!result.authError && !result.rateLimited) {
            await ProductRepository.markMetaOgScrapeFailedAt(String(item._id), new Date());
          }
        }

        if (result.authError) {
          summary.stoppedReason = "auth_error";
          break;
        }
        if (result.rateLimited) {
          summary.stoppedReason = "rate_limited";
          break;
        }

        if (i < pending.length - 1) {
          await new Promise((resolve) => setTimeout(resolve, 250));
        }
      }

      logger.info(summary, "[MetaScrape] Backfill batch finished.");
      return summary;
    } finally {
      this.metaScrapeInProgress = false;
    }
  }
}
