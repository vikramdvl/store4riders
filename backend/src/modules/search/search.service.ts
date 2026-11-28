import { meiliClient } from "../../core/search/meilisearch";
import { CategoryRepository } from "../category/category.repository";
import { resolveFuzzySearchTerms, getGearAccessoryExclusion } from "../../core/utils/fuzzySearch";
import { resolveSearchTermCategorySlugs } from "../product/product.category-constants";
import { SearchRepository } from "./search.repository";
import { ISearchRedirect, ISearchRedirectCheckResult } from "@store4riders/shared-types";
import { NotFoundError } from "../../core/errors/AppError";
import { getCache, setCache } from "../../core/cache/redis";
import { logger } from "../../core/utils/logger";

const TRENDING_SEARCH_CACHE_KEY = "search_trending_v1";
const TRENDING_SEARCH_TTL = 900; // 15 minutes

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

export class SearchService {
  static async suggest(query: string) {
    const cleanQuery = (query || "").replace(/[\0\$\{\}\[\]\<\>\\]/g, "").trim().slice(0, 100);
    let productHits: any[] = [];
    const { terms, correctedTerms, isCorrected, correctedQuery } = resolveFuzzySearchTerms(cleanQuery);
    const effectiveTerms = correctedTerms.length > 0 ? correctedTerms : terms;
    const effectiveQuery = isCorrected ? correctedQuery : cleanQuery;

    // 0. Check for Search Term Redirect (Magento-style)
    let redirectMatch: { url: string; title: string; type: string } | null = null;
    try {
      const redirect = await SearchRepository.findMatchingRedirect(cleanQuery);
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
      let effectivePrice = p.specialPrice || p.basePrice || 0;
      if (!effectivePrice && Array.isArray(p.variants) && p.variants.length > 0) {
        effectivePrice = p.variants[0].price || 0;
      }

      let imgUrl = p.thumbnail || p.image || "";
      if (!imgUrl && p.images && Array.isArray(p.images) && p.images.length > 0) {
        const first = p.images[0];
        imgUrl = typeof first === "string" ? first : (first?.url || "");
      }
      if (!imgUrl && p.colorImages && typeof p.colorImages === "object") {
        const colorVals = Object.values(p.colorImages);
        if (colorVals.length > 0 && typeof colorVals[0] === "string") {
          imgUrl = colorVals[0] as string;
        }
      }

      const hasStock = Boolean(
        p.allowBackorders === true ||
        (Array.isArray(p.variants) && p.variants.some((v: any) => Number(v.stock) > 0)) ||
        (!p.variants?.length && p.stockStatus !== 0 && (p.qty === undefined || Number(p.qty) > 0))
      );

      return {
        id: (p._id || p.id).toString(),
        name: p.name,
        slug: p.slug,
        brand: p.brand || "",
        thumbnail: imgUrl,
        basePrice: p.basePrice || effectivePrice,
        specialPrice: p.specialPrice && p.specialPrice < (p.basePrice || 0) ? p.specialPrice : (p.basePrice || effectivePrice),
        inStock: Boolean(hasStock),
      };
    };

    // Helper to score products for maximum relevance & accuracy
    const scoreProduct = (p: any) => {
      let score = 10;
      const pName = (p.name || "").toLowerCase();
      const pBrand = (p.brand || "").toLowerCase();
      const pSku = (p.sku || "").toLowerCase();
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

      if (pSku.includes(lowerQuery)) {
        score += 80;
      }

      // 2. Token-level matching across title, brand, and SKU
      let matchedTokenCount = 0;
      for (const token of queryTokens) {
        let tokenMatched = false;
        // Check brand match
        if (pBrand.includes(token)) {
          score += 30;
          tokenMatched = true;
        }
        // Check title word match with word boundary
        const escapedToken = token.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&");
        const tokenRegex = new RegExp(`\\b${escapedToken}\\b`, "i");
        if (tokenRegex.test(pName)) {
          score += 25;
          tokenMatched = true;
        } else if (pName.includes(token)) {
          score += 15;
          tokenMatched = true;
        }
        if (tokenMatched) matchedTokenCount++;
      }

      // Massive boost if ALL query words are matched across brand and title
      if (queryTokens.length > 1 && matchedTokenCount === queryTokens.length) {
        score += 80;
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
      const isCoreSearch = queryTokens.some((t) =>
        /^(helmet|helmets|jacket|jackets|boot|boots|shoe|shoes|glove|gloves|pant|pants|jeans)$/i.test(t)
      );
      if (isCoreSearch) {
        // Boost if product title contains the core gear word as a primary item
        const coreWordRegex = /\b(helmet|helmets|jacket|jackets|boot|boots|shoe|shoes|glove|gloves|pant|pants|jeans)\b/i;
        if (coreWordRegex.test(pName)) {
          score += 35;
        }

        // Strongly penalize small replacement parts, cleaners, locks, and accessories when user is searching for primary gear
        const isAccessory = /^(replacement|pinlock\s*\d+|spoiler|liner|deflector|air\s*vent|chin\s*curtain|ratchet|pivot|screw|pad|lock|cable|cleaner|spray|wash|deodorizer|strap|slider)\b|\b(cleaner|spray|visor|pinlock|cheeks?\s*pads?)\b/i.test(
          pName
        );
        if (isAccessory && !queryTokens.some((t) => /^(visor|cleaner|spray|lock|pinlock|cheeks?|pads?|screw|strap|slider)/i.test(t))) {
          score -= 60;
        }
      }

      // 5. Prioritize in-stock items
      const hasStock = Boolean(
        p.allowBackorders === true ||
        (Array.isArray(p.variants) && p.variants.some((v: any) => Number(v.stock) > 0)) ||
        (!p.variants?.length && p.stockStatus !== 0 && (p.qty === undefined || Number(p.qty) > 0))
      );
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

    // 1. Try Meilisearch first if available
    if (meiliClient) {
      try {
        const searchQuery = isCorrected ? `${query} ${correctedQuery}` : query;
        const productSearch = await meiliClient.index("products").search(searchQuery, {
          limit: 25,
          attributesToRetrieve: ["id", "name", "slug", "brand", "thumbnail", "basePrice", "specialPrice"],
        });
        const rawHits = productSearch.hits || [];

        if (rawHits.length > 0) {
          const ids = rawHits.map((p) => p.id);
          const { ProductModel } = await import("../product/product.model");

          const dbProducts = await ProductModel.find({
            _id: { $in: ids },
            visibility: { $nin: ["1", "Not Visible Individually"] },
            status: { $nin: ["draft", "archived"] },
            ...inStockCondition,
          })
            .select("name slug brand images image colorImages thumbnail basePrice specialPrice variants stockStatus salesCount productType qty allowBackorders categorySlugs categoryId categoryHierarchy displayCategory")
            .lean()
            .exec();

          if (dbProducts.length > 0) {
            const scoredHits = dbProducts
              .map((p) => ({ product: p, score: scoreProduct(p) }))
              .sort((a, b) => b.score - a.score)
              .map((item) => mapProductHit(item.product))
              .filter((p) => p.inStock);

            productHits = scoredHits.slice(0, 6);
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

        if (terms.length > 0) {
          const existingIds = new Set(productHits.map((h) => h.id));
          const conditions: any[] = terms.map((w, idx) => {
            const corrected = correctedTerms[idx] || w;
            const escapedWord = w.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&");
            const regexList = [new RegExp(escapedWord, "i")];

            if (corrected.toLowerCase() !== w.toLowerCase()) {
              regexList.push(
                new RegExp(corrected.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&"), "i")
              );
            }

            const termCatSlugs = resolveSearchTermCategorySlugs(w);
            if (corrected.toLowerCase() !== w.toLowerCase()) {
              termCatSlugs.push(...resolveSearchTermCategorySlugs(corrected));
            }
            const uniqueCatSlugs = [...new Set(termCatSlugs)];

            const orConditions: any[] = regexList.flatMap((rx) => [
              { name: { $regex: rx } },
              { brand: { $regex: rx } },
              { sku: { $regex: rx } },
              { "variants.sku": { $regex: rx } },
              { "categoryHierarchy.name": { $regex: rx } },
              { displayCategory: { $regex: rx } },
            ]);

            if (uniqueCatSlugs.length > 0) {
              orConditions.push(
                { categorySlugs: { $in: uniqueCatSlugs } },
                { categoryId: { $in: uniqueCatSlugs } },
                { "categoryHierarchy.slug": { $in: uniqueCatSlugs } }
              );
            }

            // Exclude matching generic parent category strings like "Riding" or "Gear"
            const isGenericCategoryWord = /^(riding|gear)$/i.test(w);
            if (!isGenericCategoryWord) {
              for (const rx of regexList) {
                orConditions.push({ magentoCategories: { $regex: rx } });
              }
            }

            return { $or: orConditions };
          });

          const mongoProducts = await ProductModel.find({
            $and: [
              ...conditions,
              inStockCondition,
              { visibility: { $nin: ["1", "Not Visible Individually"] } },
              { status: { $nin: ["draft", "archived"] } },
            ],
          })
            .select("name slug brand images image colorImages thumbnail basePrice specialPrice variants stockStatus salesCount productType qty allowBackorders categorySlugs categoryId categoryHierarchy displayCategory")
            .sort({ inStock: -1, salesCount: -1, isFeatured: -1, createdAt: -1 })
            .limit(50)
            .lean()
            .exec();

          const scoredMongo = mongoProducts
            .filter((p: any) => !existingIds.has(p._id?.toString()))
            .map((p: any) => ({ product: p, score: scoreProduct(p) }))
            .sort((a, b) => b.score - a.score)
            .map((item) => mapProductHit(item.product))
            .filter((p) => p.inStock);

          productHits = [...productHits, ...scoredMongo].filter((p) => p.inStock).slice(0, 6);
        }
      } catch (err) {
        console.error("MongoDB suggest error:", err);
      }
    }

    // 3. Match Storefront Canonical Categories (Ensures 100% accurate category URLs)
    let matchedCategories: Array<{ id: string; name: string; slug: string; url: string }> = [];
    try {
      const lowerQuery = query.toLowerCase().trim();
      const lowerCorrected = correctedQuery.toLowerCase().trim();

      matchedCategories = STOREFRONT_CANONICAL_CATEGORIES.filter((cat) => {
        const lowerCatName = cat.name.toLowerCase();
        const nameMatch = lowerCatName.includes(lowerQuery) || (isCorrected && lowerCatName.includes(lowerCorrected));
        const slugMatch = cat.slug.toLowerCase().includes(lowerQuery);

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

        return nameMatch || slugMatch || keywordMatch;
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
      const escapedOriginal = query.trim().replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&");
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

      // If no direct brand matches (e.g. user typed "helmet"), discover top brands selling the matching gear
      if (distinctBrands.filter(Boolean).length === 0 && terms.length > 0) {
        const gearBrandConditions: any[] = [
          {
            $or: terms.map((w) => ({
              $or: [
                { name: { $regex: new RegExp(w, "i") } },
                { magentoCategories: { $regex: new RegExp(w, "i") } },
              ],
            })),
          },
          { brand: { $ne: null, $nin: ["", "Other", "Generic"] } },
          inStockCondition,
          { visibility: { $nin: ["1", "Not Visible Individually"] } },
          { status: { $nin: ["draft", "archived"] } },
        ];
        distinctBrands = await ProductModel.distinct("brand", { $and: gearBrandConditions });
      }

      matchedBrands = distinctBrands.filter(Boolean).slice(0, 4);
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

    // Contextual brand intents (e.g. "helmet by Axor", "helmet by SMK")
    for (const b of matchedBrands.slice(0, 3)) {
      scopedSuggestions.push({
        type: "brand",
        label: `${cleanQuery} by ${b}`,
        query: cleanQuery,
        brand: b,
      });
    }

    return {
      products: productHits,
      categories: matchedCategories,
      brands: matchedBrands,
      scopedSuggestions,
      redirect: redirectMatch,
      isCorrected,
      correctedQuery: isCorrected ? correctedQuery : undefined,
    };
  }

  /**
   * Resolves whether an active search redirect exists for the given user query.
   * Increments redirect counter non-blockingly upon resolution.
   */
  static async resolveRedirect(query: string): Promise<ISearchRedirectCheckResult> {
    const match = await SearchRepository.findMatchingRedirect(query);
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
