/**
 * @fileoverview Product Repository — Database Access Layer
 *
 * Handles all direct MongoDB/Mongoose operations for the Product entity.
 * This is the ONLY layer that should contain database-specific queries.
 * Services call this layer — controllers NEVER call this directly.
 *
 * @module modules/product
 * @layer Repository (Data Access)
 */

/**
 * @class ProductRepository
 * @description Direct database access layer for Products.
 * Keeps Mongoose specifics completely hidden from the Service layer.
 */
import { ProductModel } from "./product.model";
import { IProduct, IProductVariant } from "@store4riders/shared-types";
import {
  extractChildSkusFromConfigurableVariations,
  findMatchingEmbeddedVariant,
} from "@store4riders/shared-utils";
import { deleteCache } from "../../core/cache/redis";

const escapeRegex = (str: string) => (str || "").replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&");

const PRODUCT_LIST_PROJECTION =
  "-description -configurableVariations -shortDescription -metaDescription -metaKeywords -faqs -relatedSkus -upsellSkus -crosssellSkus -documents -sizeChart -size_chart";

export class ProductRepository {
  /**
   * Retrieves a paginated list of products.
   * Uses a projection to exclude heavy fields (description, configurableVariations)
   * that are not needed for product listing cards.
   * For deep pages (`skip > 0`), uses a two-phase `_id` lookup so skipped records
   * do not force MongoDB to buffer/deserialize full arrays during sorting.
   * @param filters - Query filters (categoryId, etc)
   * @param skip - Number of documents to skip
   * @param limit - Maximum number of documents to return
   * @returns Array of plain product objects (without heavy fields)
   */
  static async findAll(
    filters: Record<string, unknown>, 
    skip: number, 
    limit: number,
    sort: Record<string, 1 | -1> = { createdAt: -1, _id: -1 }
  ): Promise<IProduct[]> {
    const safeSkip = Math.max(0, skip);

    if (safeSkip > 0) {
      const idDocs = await ProductModel.find(filters)
        .select("_id")
        .sort(sort)
        .skip(safeSkip)
        .limit(limit)
        .lean()
        .exec();

      if (idDocs.length === 0) return [];

      const ids = idDocs.map((doc: any) => doc._id);
      const docs = (await ProductModel.find({ _id: { $in: ids } })
        .select(PRODUCT_LIST_PROJECTION)
        .lean()
        .exec()) as unknown as IProduct[];

      const docById = new Map(docs.map((doc: any) => [String(doc._id), doc]));
      return ids
        .map((id: any) => docById.get(String(id)))
        .filter((doc): doc is IProduct => Boolean(doc));
    }

    return ProductModel.find(filters)
      .select(PRODUCT_LIST_PROJECTION)
      .sort(sort)
      .skip(0)
      .limit(limit)
      .lean()
      .exec() as unknown as IProduct[];
  }

  /**
   * Counts total products for given filters.
   */
  static async count(filters: Record<string, unknown>): Promise<number> {
    return ProductModel.countDocuments(filters).exec();
  }

  /**
   * Finds a product by its unique slug.
   */
  static async findBySlug(slug: string): Promise<IProduct | null> {
    return ProductModel.findOne({ slug }).lean().exec() as unknown as IProduct | null;
  }

  /**
   * Returns the subset of given slugs belonging to visible, non-draft, non-archived products.
   */
  static async findActiveSlugs(slugs: string[]): Promise<Set<string>> {
    const cleanSlugs = Array.from(new Set(slugs.map((s) => s.trim()).filter(Boolean)));
    if (cleanSlugs.length === 0) return new Set();

    const docs = await ProductModel.find({
      slug: { $in: cleanSlugs },
      status: { $nin: ["draft", "archived"] },
      visibility: { $nin: ["1", "Not Visible Individually"] },
    })
      .select("slug")
      .lean()
      .exec();

    return new Set(docs.map((d: any) => String(d.slug)));
  }

  /**
   * Finds a product by its ID, SKU, or slug.
   */
  static async findById(id: string): Promise<IProduct | null> {
    if (!id) return null;
    const mongoose = await import("mongoose");
    if (mongoose.default.Types.ObjectId.isValid(id)) {
      const prod = await ProductModel.findById(id).lean().exec();
      if (prod) return prod as unknown as IProduct;
    }
    return ProductModel.findOne({ $or: [{ sku: id }, { slug: id }] }).lean().exec() as unknown as IProduct | null;
  }

  static async findBySkus(skus: string[], inStockOnly = false): Promise<IProduct[]> {
    if (!skus || skus.length === 0) return [];

    const cleanSkus = Array.from(
      new Set(
        skus
          .map((s) => s?.trim())
          .filter((s): s is string => Boolean(s && s.length > 0))
      )
    );
    if (cleanSkus.length === 0) return [];

    const escapeRegex = (str: string) => str.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&");
    const regexList = cleanSkus.map((s) => new RegExp(`^${escapeRegex(s)}$`, "i"));
    const objectIds = cleanSkus.filter((s) => /^[0-9a-fA-F]{24}$/.test(s));

    const query: Record<string, any> = {
      $or: [
        { sku: { $in: regexList } },
        { "variants.sku": { $in: regexList } },
        ...(objectIds.length > 0 ? [{ _id: { $in: objectIds } }] : []),
      ],
    };

    if (inStockOnly) {
      query.status = { $nin: ["draft", "archived"] };
      query.visibility = { $nin: ["1", "Not Visible Individually"] };
      query.$and = [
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
      ];
    }

    const rawProducts = (await ProductModel.find(query)
      .select("-description -configurableVariations -shortDescription -metaDescription -metaKeywords")
      .lean()
      .exec()) as unknown as IProduct[];

    // Collect all parent products (visible products with variants)
    const parentVariantSkus = new Set<string>();
    for (const p of rawProducts) {
      if (inStockOnly) {
        const hasStock = Boolean(
          p.allowBackorders === true ||
          (Array.isArray(p.variants) && p.variants.some((v: any) => (Number(v.stock) || 0) > 0)) ||
          (!p.variants?.length && p.stockStatus !== 0 && (Number((p as any).qty) || 0) > 0)
        );
        if (!hasStock) continue;
      }
      const isHidden = p.visibility === "1" || p.visibility === "Not Visible Individually";
      if (!isHidden && Array.isArray(p.variants) && p.variants.length > 0) {
        p.variants.forEach((v) => {
          if (v.sku) {
            parentVariantSkus.add(v.sku.trim().toLowerCase());
          }
        });
      }
    }

    // Deduplicate and suppress standalone child documents IF their parent product is already in rawProducts
    const uniqueMap = new Map<string, IProduct>();
    for (const p of rawProducts) {
      const isHidden = p.visibility === "1" || p.visibility === "Not Visible Individually";
      const skuLower = (p.sku || "").trim().toLowerCase();
      if (isHidden && parentVariantSkus.has(skuLower)) {
        continue;
      }
      const pid = String((p as any)._id || p.sku);
      if (!uniqueMap.has(pid)) {
        uniqueMap.set(pid, p);
      }
    }

    return Array.from(uniqueMap.values());
  }

  /**
   * Finds complementary riding gear across different gear categories
   * for the "Complete Your Kit" cross-selling engine.
   */
  static async findComplementaryGear(categoryKeywords: string[], excludeId: string): Promise<IProduct[]> {
    const results: IProduct[] = [];
    const seenIds = new Set<string>([excludeId]);

    for (const keyword of categoryKeywords) {
      const product = await ProductModel.findOne({
        _id: { $nin: Array.from(seenIds) },
        status: { $nin: ["draft", "archived"] },
        visibility: { $nin: ["1", "Not Visible Individually"] },
        "images.0": { $exists: true },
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
        $and: [
          {
            $or: [
              { magentoCategories: { $regex: escapeRegex(keyword), $options: "i" } },
              { name: { $regex: escapeRegex(keyword), $options: "i" } },
              { tags: { $in: [new RegExp(escapeRegex(keyword), "i")] } },
            ],
          },
        ],
      })
      .select("name slug sku basePrice specialPrice specialPriceFromDate specialPriceToDate images magentoCategories brand")
      .sort({ salesCount: -1, _id: -1 })
      .lean()
      .exec();

      if (product) {
        seenIds.add(String((product as any)._id));
        results.push(product as unknown as IProduct);
      }
    }

    return results;
  }

  /**
   * Creates a new product.
   */
  static async create(data: Partial<IProduct>): Promise<IProduct> {
    const product = new ProductModel(data);
    return (await product.save()).toObject() as IProduct;
  }

  /**
   * Updates an existing product.
   */
  static async update(id: string, data: Partial<IProduct>): Promise<IProduct | null> {
    return ProductModel.findByIdAndUpdate(id, data, { new: true }).lean().exec() as unknown as IProduct | null;
  }

  static async updateBySku(sku: string, data: any, session?: any): Promise<IProduct | null> {
    const cleanSku = sku.trim();
    if (!cleanSku) return null;

    const {
      newSku: _ignoredNewSku,
      _preserveEnabledVariantOnLegacyZero: _ignoredLegacyFlag,
      ...rawUpdateFields
    } = data || {};
    const updatePayload = Object.keys(rawUpdateFields).length > 0 ? { $set: rawUpdateFields } : {};

    // 1. Try finding and updating as a parent product
    const shouldInvalidateListingCache =
      Object.keys(rawUpdateFields).length > 0 &&
      (
        "stockStatus" in rawUpdateFields ||
        "qty" in rawUpdateFields ||
        "stock" in rawUpdateFields ||
        "status" in rawUpdateFields ||
        "allowBackorders" in rawUpdateFields ||
        "visibility" in rawUpdateFields
      );

    let query =
      Object.keys(updatePayload).length > 0
        ? ProductModel.findOneAndUpdate({ sku: cleanSku }, updatePayload, { new: true })
        : ProductModel.findOne({ sku: cleanSku });
    if (session) query.session(session);
    let product = await query.lean().exec() as unknown as IProduct | null;
    if (product) {
      if (shouldInvalidateListingCache) {
        this.invalidateListingCachesOnStockTransition();
      }
      return product;
    }

    // 2. Try case-insensitive parent match
    const escapedSku = cleanSku.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&");
    const regexFilter = { sku: new RegExp(`^${escapedSku}$`, "i") };
    query =
      Object.keys(updatePayload).length > 0
        ? ProductModel.findOneAndUpdate(regexFilter, updatePayload, { new: true })
        : ProductModel.findOne(regexFilter);
    if (session) query.session(session);
    product = await query.lean().exec() as unknown as IProduct | null;
    if (product) {
      if (shouldInvalidateListingCache) {
        this.invalidateListingCachesOnStockTransition();
      }
      return product;
    }

    // 3. Try finding by child variant SKU
    const parentQuery = ProductModel.findOne({
      "variants.sku": new RegExp(`^${escapedSku}$`, "i"),
    });
    if (session) parentQuery.session(session);
    const parent = await parentQuery.exec();

    if (parent && parent.variants && Array.isArray(parent.variants)) {
      const variantIdx = parent.variants.findIndex(
        (v: any) => v.sku?.toLowerCase() === cleanSku.toLowerCase()
      );

      if (variantIdx >= 0) {
        if (Object.keys(rawUpdateFields).length === 0) {
          return parent.toObject() as unknown as IProduct;
        }

        const v = parent.variants[variantIdx];
        const newPrice = data.basePrice ?? data.price;
        const newSpecialPrice = data.specialPrice ?? data.special_price;
        const newStock = data.qty ?? data.stock;

        if (newPrice !== undefined && Number.isFinite(Number(newPrice)) && Number(newPrice) > 0) {
          v.price = Number(newPrice);
        }
        if (newSpecialPrice !== undefined && Number.isFinite(Number(newSpecialPrice)) && Number(newSpecialPrice) > 0) {
          v.specialPrice = Number(newSpecialPrice);
        }
        if (data.specialPriceFromDate !== undefined) {
          if (!data.specialPriceFromDate) {
            v.specialPriceFromDate = undefined;
          } else {
            const parsedFrom = new Date(data.specialPriceFromDate);
            if (!Number.isNaN(parsedFrom.getTime())) {
              v.specialPriceFromDate = parsedFrom;
            }
          }
        }
        if (data.specialPriceToDate !== undefined) {
          if (!data.specialPriceToDate) {
            v.specialPriceToDate = undefined;
          } else {
            const parsedTo = new Date(data.specialPriceToDate);
            if (!Number.isNaN(parsedTo.getTime())) {
              v.specialPriceToDate = parsedTo;
            }
          }
        }
        if (newStock !== undefined && newStock !== "" && Number.isFinite(Number(newStock))) {
          v.stock = Number(newStock);
        } else if (data.stockStatus !== undefined && Number(data.stockStatus) === 0) {
          v.stock = 0;
        }

        if (data.weight !== undefined && Number.isFinite(Number(data.weight)) && Number(data.weight) > 0) {
          v.weight = Number(data.weight);
          if (data.weightUnit) {
            v.weightUnit = data.weightUnit;
          }
        }
        const hasAnyDimUpdate =
          (data.length !== undefined && Number.isFinite(Number(data.length)) && Number(data.length) > 0) ||
          (data.breadth !== undefined && Number.isFinite(Number(data.breadth)) && Number(data.breadth) > 0) ||
          (data.height !== undefined && Number.isFinite(Number(data.height)) && Number(data.height) > 0);
        if (hasAnyDimUpdate) {
          if (data.length !== undefined && Number.isFinite(Number(data.length)) && Number(data.length) > 0) {
            v.length = Number(data.length);
          }
          if (data.breadth !== undefined && Number.isFinite(Number(data.breadth)) && Number(data.breadth) > 0) {
            v.breadth = Number(data.breadth);
          }
          if (data.height !== undefined && Number.isFinite(Number(data.height)) && Number(data.height) > 0) {
            v.height = Number(data.height);
          }
          if (data.dimensionUnit) {
            v.dimensionUnit = data.dimensionUnit;
          }
        }
        if (data.hsnCode !== undefined && data.hsnCode !== "") {
          v.hsnCode = String(data.hsnCode).trim();
        }
        if (data.status !== undefined) {
          const isEnableStatus =
            data.status === "published" || data.status === "enabled" || data.status === "1";
          if (isEnableStatus) {
            v.status = "enabled";
          } else if (!(data._preserveEnabledVariantOnLegacyZero && v.status === "enabled")) {
            v.status = "disabled";
          }
        }
        // SKU Rename support for variant
        if (data.newSku && String(data.newSku).trim()) {
          v.sku = String(data.newSku).trim();
        } else if (data.sku && String(data.sku).trim() && String(data.sku).trim().toLowerCase() !== cleanSku.toLowerCase()) {
          v.sku = String(data.sku).trim();
        }

        // Recalculate parent's overall stockStatus based on child variants
        const hasAnyStock = parent.variants.some((item: any) => (item.stock || 0) > 0);
        parent.stockStatus = hasAnyStock || parent.allowBackorders ? 1 : 0;

        await parent.save({ session: session || undefined });
        this.invalidateListingCachesOnStockTransition();
        return parent.toObject() as unknown as IProduct;
      }
    }

    return null;
  }

  /**
   * Atomically decrements product stock to prevent overselling and concurrency race conditions.
   */
  private static invalidateSingleProductCache(productId: string, slug?: string): void {
    deleteCache(`product_slug_v7_${productId}`).catch(() => {});
    if (slug) {
      deleteCache(`product_slug_v7_${slug}`).catch(() => {});
    }
  }

  private static invalidateListingCachesOnStockTransition(): void {
    deleteCache("products_out_of_stock_legacy_cfg_ids_v1").catch(() => {});
    import("../../core/cache/redis")
      .then((mod) => {
        if (typeof mod.clearProductCaches === "function") {
          return mod.clearProductCaches(true);
        }
      })
      .catch(() => {});
  }

  /**
   * Async fire-and-forget Meilisearch sync after a stock transition (in-stock <-> out-of-stock)
   * so checkout latency and transaction safety are never impacted if Meilisearch is unavailable.
   */
  private static syncSearchIndexAfterStockFlip(productId: string, session?: any): void {
    if (!productId) return;
    if (!process.env.MEILISEARCH_HOST || !process.env.MEILISEARCH_KEY) return;

    const runSync = () => {
      Promise.all([
        ProductModel.findOne({ _id: productId }).lean().exec(),
        import("../../core/search/meilisearch"),
      ])
        .then(([freshDoc, searchMod]) => {
          if (freshDoc && typeof searchMod.indexProduct === "function") {
            return searchMod.indexProduct(freshDoc);
          }
        })
        .catch(() => {});
    };

    if (session) {
      // Wait briefly so the surrounding transaction commits (or rolls back) before reading committed DB truth.
      const timer = setTimeout(runSync, 250);
      if (typeof (timer as any)?.unref === "function") {
        (timer as any).unref();
      }
      return;
    }

    runSync();
  }

  /**
   * Resolves a linked standalone child product document when a parent configurable product
   * stores its variants as child documents (matching ProductService.getProductBySlug).
   */
  static async findLinkedChildProduct(
    parent: any,
    variantId?: string | null,
    session?: any
  ): Promise<any | null> {
    if (!parent || !variantId) return null;
    if (Array.isArray(parent.variants) && parent.variants.length > 0) return null;

    const cleanVariant = String(variantId).trim();
    const normVariant = cleanVariant.toLowerCase();
    if (!normVariant) return null;

    const declaredSkus = extractChildSkusFromConfigurableVariations(parent.configurableVariations);
    const matchedDeclaredSku = declaredSkus.find((s) => s.trim().toLowerCase() === normVariant);

    const parentSkuLower = String(parent.sku || "").trim().toLowerCase();
    const isPrefixMatch =
      !matchedDeclaredSku &&
      declaredSkus.length === 0 &&
      parent.productType === "configurable" &&
      Boolean(parentSkuLower) &&
      (normVariant.startsWith(`${parentSkuLower}-`) || normVariant.startsWith(`${parentSkuLower}_`));

    if (!matchedDeclaredSku && !isPrefixMatch) {
      return null;
    }

    const targetSku = matchedDeclaredSku || cleanVariant;
    let child = (await ProductModel.findOne({ sku: targetSku })
      .session(session || null)
      .lean()
      .exec()) as any;

    if (!child) {
      child = (await ProductModel.findOne({
        sku: new RegExp(`^${escapeRegex(targetSku)}$`, "i"),
      })
        .session(session || null)
        .lean()
        .exec()) as any;
    }

    if (!child || String(child._id) === String(parent._id)) {
      return null;
    }
    return child;
  }

  private static async decrementSimpleProductStock(
    product: any,
    quantity: number,
    session?: any
  ): Promise<boolean> {
    const targetId = String(product._id);
    const currentQty =
      typeof product.qty === "number" ? product.qty : product.stockStatus !== 0 ? 1 : 0;
    if (!product.allowBackorders && currentQty < quantity) {
      return false;
    }

    const filter: any = { _id: targetId };
    if (!product.allowBackorders && typeof product.qty === "number" && product.qty > 0) {
      filter.qty = { $gte: quantity };
    }

    const result = await ProductModel.updateOne(filter, { $inc: { qty: -quantity } })
      .session(session || null)
      .exec();

    if (result.modifiedCount > 0) {
      if (!product.allowBackorders) {
        const updated = (await ProductModel.findOne({ _id: targetId })
          .session(session || null)
          .select("qty")
          .lean()
          .exec()) as any;
        if (updated && typeof updated.qty === "number" && updated.qty <= 0) {
          await ProductModel.updateOne({ _id: targetId }, { $set: { stockStatus: 0 } })
            .session(session || null)
            .exec();
          this.invalidateListingCachesOnStockTransition();
          this.syncSearchIndexAfterStockFlip(targetId, session);
        }
      }
      this.invalidateSingleProductCache(targetId, product.slug);
      return true;
    }

    // Only succeed without DB modification when qty is not numeric-tracked (or backorders allowed)
    if (product.allowBackorders || (typeof product.qty !== "number" && product.stockStatus !== 0)) {
      return true;
    }
    return false;
  }

  static async decrementStock(
    productId: string,
    variantId: string | undefined,
    quantity: number,
    session?: any
  ): Promise<boolean> {
    const product = (await ProductModel.findOne({ _id: productId })
      .session(session || null)
      .lean()
      .exec()) as any;
    if (!product) return false;

    const cleanVariantId = variantId ? String(variantId).trim() : "";
    const hasEmbeddedVariants = Array.isArray(product.variants) && product.variants.length > 0;

    if (cleanVariantId) {
      if (hasEmbeddedVariants) {
        const matched = findMatchingEmbeddedVariant<IProductVariant>(product.variants, cleanVariantId);
        if (!matched) return false;

        const { variant, matchKey, matchValue } = matched;
        if ((Number(variant.stock) || 0) < quantity && !product.allowBackorders) return false;

        const elemMatchFilter: any = { [matchKey]: matchValue };
        if (!product.allowBackorders) {
          elemMatchFilter.stock = { $gte: quantity };
        }

        const result = await ProductModel.updateOne(
          {
            _id: productId,
            variants: { $elemMatch: elemMatchFilter },
          },
          { $inc: { "variants.$.stock": -quantity } }
        )
          .session(session || null)
          .exec();

        if (result.modifiedCount > 0) {
          if (!product.allowBackorders) {
            const updatedProduct = (await ProductModel.findOne({ _id: productId })
              .session(session || null)
              .select("variants")
              .lean()
              .exec()) as any;
            const anyInStock = updatedProduct?.variants?.some((v: any) => (v.stock || 0) > 0);
            if (!anyInStock) {
              await ProductModel.updateOne({ _id: productId }, { $set: { stockStatus: 0 } })
                .session(session || null)
                .exec();
              this.invalidateListingCachesOnStockTransition();
              this.syncSearchIndexAfterStockFlip(productId, session);
            }
          }
          this.invalidateSingleProductCache(productId, product.slug);
          return true;
        }
        return false;
      }

      const linkedChild = await this.findLinkedChildProduct(product, cleanVariantId, session);
      if (linkedChild) {
        const decremented = await this.decrementSimpleProductStock(linkedChild, quantity, session);
        if (decremented) {
          if (!product.allowBackorders) {
            const declaredSkus = extractChildSkusFromConfigurableVariations(
              product.configurableVariations
            );
            if (declaredSkus.length > 0 && typeof ProductModel.find === "function") {
              const siblings = (await ProductModel.find({ sku: { $in: declaredSkus } })
                .session(session || null)
                .select("stockStatus qty status")
                .lean()
                .exec()) as any[];
              const anySiblingInStock =
                Array.isArray(siblings) &&
                siblings.some(
                  (c: any) =>
                    c?.status !== "archived" &&
                    c?.stockStatus !== 0 &&
                    (typeof c?.qty !== "number" || c.qty > 0)
                );
              if (Array.isArray(siblings) && siblings.length > 0 && !anySiblingInStock) {
                await ProductModel.updateOne({ _id: productId }, { $set: { stockStatus: 0 } })
                  .session(session || null)
                  .exec();
                this.invalidateListingCachesOnStockTransition();
                this.syncSearchIndexAfterStockFlip(productId, session);
              }
            }
          }
          this.invalidateSingleProductCache(productId, product.slug);
        }
        return decremented;
      }
      // Parent has no embedded variants and no linked child doc (e.g. legacy cart item with
      // variantId=product._id or colorImages-only option stored on parent qty).
    }

    return this.decrementSimpleProductStock(product, quantity, session);
  }

  static async incrementStock(
    productId: string,
    variantId: string | undefined,
    quantity: number,
    session?: any
  ): Promise<void> {
    const cleanVariantId = variantId ? String(variantId).trim() : "";

    if (cleanVariantId) {
      const product = (await ProductModel.findOne({ _id: productId })
        .session(session || null)
        .lean()
        .exec()) as any;
      if (!product) return;

      if (Array.isArray(product.variants) && product.variants.length > 0) {
        const matched = findMatchingEmbeddedVariant(product.variants, cleanVariantId);
        if (!matched) return;

        const { matchKey, matchValue } = matched;
        const hadAnyInStockVariant = product.variants.some((v: any) => (Number(v.stock) || 0) > 0);

        await ProductModel.updateOne(
          {
            _id: productId,
            variants: { $elemMatch: { [matchKey]: matchValue } },
          },
          {
            $inc: { "variants.$.stock": quantity },
            $set: { stockStatus: 1 },
          }
        )
          .session(session || null)
          .exec();
        this.invalidateSingleProductCache(productId, product.slug);
        this.invalidateListingCachesOnStockTransition();
        if (product.stockStatus === 0 || !hadAnyInStockVariant) {
          this.syncSearchIndexAfterStockFlip(productId, session);
        }
        return;
      }

      const linkedChild = await this.findLinkedChildProduct(product, cleanVariantId, session);
      if (linkedChild) {
        const childId = String(linkedChild._id);
        await ProductModel.updateOne(
          { _id: childId },
          {
            $inc: { qty: quantity },
            $set: { stockStatus: 1 },
          }
        )
          .session(session || null)
          .exec();
        if (product.stockStatus !== 1) {
          await ProductModel.updateOne(
            { _id: productId },
            { $set: { stockStatus: 1 } }
          )
            .session(session || null)
            .exec();
        }
        this.invalidateSingleProductCache(childId, linkedChild.slug);
        this.invalidateSingleProductCache(productId, product.slug);
        this.invalidateListingCachesOnStockTransition();
        if (linkedChild.stockStatus === 0) {
          this.syncSearchIndexAfterStockFlip(childId, session);
        }
        if (product.stockStatus === 0) {
          this.syncSearchIndexAfterStockFlip(productId, session);
        }
        return;
      }
    }

    const previous = (await ProductModel.findOneAndUpdate(
      { _id: productId },
      {
        $inc: { qty: quantity },
        $set: { stockStatus: 1 },
      },
      { new: false, session: session || null }
    )
      .select("slug stockStatus qty")
      .lean()
      .exec()) as any;
    this.invalidateSingleProductCache(productId, previous?.slug);
    this.invalidateListingCachesOnStockTransition();
    if (
      previous &&
      (previous.stockStatus === 0 || (typeof previous.qty === "number" && previous.qty <= 0))
    ) {
      this.syncSearchIndexAfterStockFlip(productId, session);
    }
  }

  static async incrementSalesCount(productId: string, quantity: number, session?: any): Promise<boolean> {
    const result = await ProductModel.updateOne(
      { _id: productId },
      { $inc: { salesCount: quantity } },
      { timestamps: false }
    ).session(session || null).exec();
    return result.modifiedCount > 0;
  }

  static async decrementSalesCount(productId: string, quantity: number, session?: any): Promise<boolean> {
    const result = await ProductModel.updateOne(
      { _id: productId },
      { $inc: { salesCount: -quantity } },
      { timestamps: false }
    ).session(session || null).exec();
    return result.modifiedCount > 0;
  }

  /**
   * Updates product average rating and review count.
   */
  static async updateRatingStats(productId: string, avgRating: number, reviewCount: number): Promise<void> {
    await ProductModel.updateOne({ _id: productId }, { avgRating, reviewCount }).exec();
  }

  /**
   * Fetches existing root products and parent products containing matching variant SKUs
   * for dry-run CSV migration validation and diff preview.
   */
  static async findMigrationPreviewCandidates(skus: string[]): Promise<{
    existingRoots: any[];
    existingVariantParents: any[];
  }> {
    const cleanSkus = Array.from(
      new Set(
        skus
          .map((s) => s?.trim())
          .filter((s): s is string => Boolean(s && s.length > 0))
      )
    );
    if (cleanSkus.length === 0) {
      return { existingRoots: [], existingVariantParents: [] };
    }

    const existingRoots: any[] = [];
    const existingVariantParents: any[] = [];
    const CHUNK_SIZE = 400;

    for (let i = 0; i < cleanSkus.length; i += CHUNK_SIZE) {
      const chunk = cleanSkus.slice(i, i + CHUNK_SIZE);
      const regexList = chunk.map((s) => new RegExp(`^${escapeRegex(s)}$`, "i"));
      const [roots, variantParents] = await Promise.all([
        ProductModel.find({ sku: { $in: regexList } }).lean().exec(),
        ProductModel.find({ "variants.sku": { $in: regexList } }).lean().exec(),
      ]);
      existingRoots.push(...roots);
      existingVariantParents.push(...variantParents);
    }

    return { existingRoots, existingVariantParents };
  }

  /**
   * Fetches lightweight product slugs and timestamps for XML sitemap generation.
   */
  static async findSitemapEntries(): Promise<Array<{ slug: string; updatedAt?: Date }>> {
    return ProductModel.find({
      status: { $nin: ["draft", "archived"] },
      visibility: { $nin: ["1", "Not Visible Individually"] },
      $and: [
        { slug: { $exists: true, $ne: "" } },
        { slug: { $not: /^(?:test(?:[-_]|$)|root[-_]test)/i } },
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
      ],
    })
      .select("slug updatedAt")
      .sort({ updatedAt: -1, _id: -1 })
      .lean()
      .exec() as unknown as Array<{ slug: string; updatedAt?: Date }>;
  }

  /**
   * Deletes a product.
   */
  static async delete(id: string): Promise<void> {
    await ProductModel.findByIdAndDelete(id).exec();
  }
}
