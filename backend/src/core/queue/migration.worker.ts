import { Worker, Job } from "bullmq";
import { ENV } from "../config/env";
import { logger } from "../utils/logger";
import { createWorkerRedisConnection } from "./redis-connection";
import { connectToDatabase } from "../database/connection";
import fs from "fs";
import csv from "csv-parser";
import { ProductModel } from "../../modules/product/product.model";
import mongoose from "mongoose";
import { CategoryModel } from "../../modules/category/category.model";
import { BrandModel } from "../../modules/brand/brand.model";
import { randomUUID } from "crypto";
import { filterVariantOptionAttributes, parseAttributesString, resolveActiveSpecialPrice, slugify } from "@store4riders/shared-utils";
import {
  buildDirectVariantUpdateSet,
  buildExistingProductUpdateDoc,
  CSV_BRAND_ALIAS_MAP,
  createCsvImageUrlFormatter,
  getCsvColumnValue,
  mapCsvRowToProductData,
  parseConfigurableVariationsString,
  parseCsvNumber,
  resolveCsvBrandTarget,
} from "../utils/csvMigrationHelper";
import { BrandMatchCandidate } from "../utils/brandQuery";
import {
  createMirrorContext,
  mirrorProductMediaUrls,
  mirrorVariantUpdateSet,
} from "../utils/externalMediaMirror";
import {
  buildSearchSlugs,
  CategoryDocLike,
  isPriceSeoCategorySlug,
  isRootWrapperSegment,
  MAGENTO_PATH_TO_NAVBAR_SLUG,
} from "../../modules/product/product.category-constants";

// BullMQ Worker dedicated connection
const connection = createWorkerRedisConnection("migrationWorker");

const getCol = getCsvColumnValue;

/**
 * Checks if visibility indicates child variant (not visible individually)
 */
function isChildVisibility(visibility: string | undefined): boolean {
  if (!visibility) return false;
  const v = visibility.trim().toLowerCase();
  return v === "not visible individually" || v === "1";
}

export async function processMigrationJob(job: Pick<Job, "id" | "data" | "updateProgress">) {
  const { filePath, s3Key, adminId } = job.data;
  logger.info(`Processing migration job ${job.id}. S3 Key: ${s3Key || "none"}, Local Path: ${filePath || "none"}`);

  if (mongoose.connection.readyState === 0) {
    await connectToDatabase();
  }

  // 1. Get stream from S3 or local filesystem
  let stream: NodeJS.ReadableStream;
  if (s3Key) {
    const { getS3Stream } = await import("../storage/s3");
    stream = await getS3Stream(s3Key);
    logger.info(`Job ${job.id}: Streaming CSV directly from AWS S3 (key: ${s3Key})`);
  } else if (filePath && fs.existsSync(filePath)) {
    stream = fs.createReadStream(filePath);
    logger.info(`Job ${job.id}: Streaming CSV from local file system (${filePath})`);
  } else {
    throw new Error(`CSV file source missing or not found on server (s3Key: ${s3Key || "none"}, filePath: ${filePath || "none"})`);
  }

  const configurables = new Map<string, any>();
  const simples = new Map<string, any>();
  const canonicalConfSkuByLower = new Map<string, string>();
  const canonicalSimpleSkuByLower = new Map<string, string>();
  const categoriesToCreate = new Set<string>();
  const brandsToCreate = new Set<string>();
  const allParsedRows: any[] = [];

  const upsertUniqueCsvRow = (
    targetMap: Map<string, any>,
    lowerLookup: Map<string, string>,
    canonicalSku: string,
    incomingRow: Record<string, any>
  ) => {
    const lowerKey = canonicalSku.toLowerCase();
    const prevKey = lowerLookup.get(lowerKey);
    const prevRow = prevKey ? targetMap.get(prevKey) : undefined;
    if (prevKey && prevKey !== canonicalSku) {
      targetMap.delete(prevKey);
    }
    lowerLookup.set(lowerKey, canonicalSku);

    if (!prevRow) {
      targetMap.set(canonicalSku, incomingRow);
      return;
    }

    const merged = { ...prevRow };
    for (const [col, val] of Object.entries(incomingRow)) {
      if (val !== undefined && val !== null && String(val).trim() !== "") {
        merged[col] = val;
      }
    }
    targetMap.set(canonicalSku, merged);
  };

  // Pass 1: Stream and Parse the CSV
  await new Promise((resolve, reject) => {
    stream
      .pipe(csv({
        mapHeaders: ({ header }) => header.trim().replace(/^\ufeff/, ""),
      }))
      .on("data", (row) => {
        const sku = (getCol(row, ["sku", "\ufeffsku", "ï»¿sku"]))?.trim();
        if (!sku || sku.toLowerCase() === "sku") return; // Skip empty rows or duplicate headers

        let brand = getCol(row, ["brand"]);
        if (!brand) {
          const rawAdditional = getCol(row, ["additional_attributes", "additionalattributes"]);
          if (rawAdditional) {
            brand = parseAttributesString(rawAdditional)?.brand;
          }
        }
        if (brand) brandsToCreate.add(brand);

        const cats = getCol(row, ["categories"]);
        if (cats) categoriesToCreate.add(cats);

        const productType = getCol(row, ["product_type"])?.toLowerCase();
        if (productType === "configurable") {
          upsertUniqueCsvRow(configurables, canonicalConfSkuByLower, sku, row);
        } else {
          upsertUniqueCsvRow(simples, canonicalSimpleSkuByLower, sku, row);
        }
        allParsedRows.push(row);
      })
      .on("end", () => {
        logger.info(`CSV parsing complete for job ${job.id}. Found ${configurables.size} configurables and ${simples.size} simples.`);
        resolve(true);
      })
      .on("error", (err) => {
        logger.error(`Error parsing CSV in job ${job.id}:`, err);
        reject(err);
      });
  });

  // Resolve Brands via existing DB + canonical aliases first; only insert genuinely new brands as Hidden from menu ($setOnInsert)
  logger.info(`Extracting Brands & Categories... Found ${brandsToCreate.size} raw brands and ${categoriesToCreate.size} raw category strings.`);

  let existingDbBrands: Array<BrandMatchCandidate & { _id?: any; slug: string }> = [];
  if (typeof BrandModel.find === "function") {
    try {
      existingDbBrands = (await BrandModel.find({})
        .select("_id name slug aliases isDeleted")
        .lean()
        .exec()) as unknown as Array<BrandMatchCandidate & { _id?: any; slug: string }>;
    } catch {
      existingDbBrands = [];
    }
  }

  const brandSlugToResolved = new Map<string, { id: string; slug: string }>();
  for (const rawBrand of brandsToCreate) {
    if (!rawBrand) continue;
    const rawKey = slugify(CSV_BRAND_ALIAS_MAP[rawBrand.trim().toLowerCase()] || rawBrand);
    const resolution = resolveCsvBrandTarget(rawBrand, existingDbBrands);

    if (resolution.status === "ignored" || resolution.status === "deleted") {
      continue;
    }

    if (resolution.status === "existing") {
      const resolvedId = resolution.brand._id ? String(resolution.brand._id) : "";
      const resolvedSlug = String(resolution.brand.slug || rawKey).toLowerCase().trim();
      if (resolvedId) {
        const entry = { id: resolvedId, slug: resolvedSlug };
        if (rawKey) brandSlugToResolved.set(rawKey, entry);
        if (resolvedSlug) brandSlugToResolved.set(resolvedSlug, entry);
      }
      continue;
    }

    const bDoc: any = await BrandModel.findOneAndUpdate(
      { slug: resolution.slug },
      {
        $setOnInsert: {
          name: resolution.name,
          slug: resolution.slug,
          aliases: [],
          isActive: true,
          isDeleted: false,
          showInMenu: false,
          menuGroup: "",
          menuGroups: [],
        },
      },
      { upsert: true, new: true }
    ).lean();
    if (bDoc?._id) {
      const resolvedSlug = String(bDoc.slug || resolution.slug).toLowerCase().trim();
      const entry = { id: String(bDoc._id), slug: resolvedSlug };
      if (rawKey) brandSlugToResolved.set(rawKey, entry);
      if (resolvedSlug) brandSlugToResolved.set(resolvedSlug, entry);
      existingDbBrands.push({
        _id: bDoc._id,
        name: bDoc.name || resolution.name,
        slug: resolvedSlug,
        aliases: bDoc.aliases || [],
        isDeleted: Boolean(bDoc.isDeleted),
      });
    }
  }

  const isTestSegment = (val: string) =>
    /^(?:test(?:[\s_-]|$)|root[\s_-]*test)|[\s_-]test(?:[\s_-]|$)/i.test(val.trim());

  for (const catStr of categoriesToCreate) {
    if (!catStr) continue;
    const paths = catStr.split(",");
    for (const singlePath of paths) {
      const parts = singlePath.replace(/\\\//g, "/").split("/").map(p => p.trim()).filter(Boolean);
      let parentId: string | null = null;
      let currentSlug = "";
      for (const p of parts) {
        if (isRootWrapperSegment(p)) continue;
        if (isTestSegment(p)) continue;

        const leafSlug = slugify(p);
        if (!leafSlug || isRootWrapperSegment(leafSlug) || isTestSegment(leafSlug)) continue;
        if (isPriceSeoCategorySlug(p) || isPriceSeoCategorySlug(leafSlug)) continue;

        currentSlug = currentSlug ? `${currentSlug}-${leafSlug}` : leafSlug;
        const mappedSegmentSlug = MAGENTO_PATH_TO_NAVBAR_SLUG[p.toLowerCase()];
        const lookupSlugs = Array.from(
          new Set([mappedSegmentSlug, ...buildSearchSlugs(leafSlug), currentSlug].filter(Boolean))
        );

        const existingCat: any = await CategoryModel.findOne({ slug: { $in: lookupSlugs } }).lean();
        if (existingCat && existingCat._id) {
          if (existingCat.isDeleted) break;
          parentId = existingCat._id.toString();
          currentSlug = existingCat.slug;
          continue;
        }

        const targetSlug = mappedSegmentSlug || leafSlug;
        const cat: any = await CategoryModel.findOneAndUpdate(
          { slug: targetSlug },
          {
            $setOnInsert: {
              name: p,
              slug: targetSlug,
              parentId: parentId || null,
              includeInMenu: false,
            },
          },
          { upsert: true, new: true }
        );
        if (cat && cat._id) {
          parentId = cat._id.toString();
          currentSlug = cat.slug;
        }
      }
    }
  }

  // Load active & deleted CategoryModel docs once so CSV resolution binds directly to MongoDB
  let dbCategories: CategoryDocLike[] = [];
  try {
    dbCategories = (await CategoryModel.find({})
      .select("_id name slug parentId isDeleted")
      .lean()
      .exec()) as CategoryDocLike[];
  } catch {
    dbCategories = [];
  }

  // Pre-Scan: Collect all unique SKUs from CSV (including old_sku & parent_sku) to check DB
  const parentSkusFromChildren = Array.from(simples.values())
    .map((r: any) => getCol(r, ["parent_sku", "parentsku"]))
    .filter(Boolean) as string[];
  const oldSkusFromCsv = Array.from(new Set([
    ...Array.from(configurables.values()),
    ...Array.from(simples.values()),
  ].map((r: any) => getCol(r, ["old_sku", "oldsku"])).filter(Boolean) as string[]));

  const allCsvSkus = Array.from(new Set([
    ...Array.from(configurables.keys()),
    ...Array.from(simples.keys()),
    ...parentSkusFromChildren,
    ...oldSkusFromCsv,
  ]));

  logger.info(`Job ${job.id}: Checking MongoDB for ${allCsvSkus.length} unique SKUs...`);

  const rootSelectFields =
    "sku name basePrice specialPrice specialPriceFromDate specialPriceToDate images variants colorImages status qty stockStatus description shortDescription customSpecs categoryId categorySlugs categoryIds hiddenCategorySlugs magentoCategories brand brandId slug attributes configurableVariationLabels configurableVariations weight weightUnit length breadth height dimensionUnit allowBackorders isFreeShipping minCartQty maxCartQty taxClassName hsnCode relatedSkus upsellSkus crosssellSkus metaTitle metaKeywords metaDescription sizeChart gender countryOfManufacture attributeSetCode videoUrl googleProductCategory tags isFeatured showFeaturedBadge isBestSeller";

  // 1. Existing root products in MongoDB (exact B-tree $in first, case-insensitive fallback for unmatched SKUs)
  const existingRoots = await ProductModel.find({ sku: { $in: allCsvSkus } })
    .select(rootSelectFields)
    .lean()
    .exec();
  const rootSkuMap = new Map(existingRoots.map((p: any) => [p.sku, p]));
  const rootSkuLowerMap = new Map(existingRoots.map((p: any) => [String(p.sku).toLowerCase(), p]));

  const unmatchedRootSkus = allCsvSkus.filter((s) => !rootSkuMap.has(s));
  if (unmatchedRootSkus.length > 0 && unmatchedRootSkus.length <= 2000) {
    const ciRegexes = unmatchedRootSkus.map(
      (s) => new RegExp(`^${s.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&")}$`, "i")
    );
    const ciRoots = await ProductModel.find({ sku: { $in: ciRegexes } })
      .select(rootSelectFields)
      .lean()
      .exec();
    for (const p of ciRoots as any[]) {
      rootSkuLowerMap.set(String(p.sku).toLowerCase(), p);
    }
  }
  const getExistingRootBySku = (s: string) => rootSkuMap.get(s) || rootSkuLowerMap.get(s.toLowerCase());

  // 2. Existing child variants inside other products in MongoDB
  const ciAllVariantRegexes =
    allCsvSkus.length <= 2000
      ? allCsvSkus.map((s) => new RegExp(`^${s.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&")}$`, "i"))
      : allCsvSkus;
  const existingVariantParents = await ProductModel.find({ "variants.sku": { $in: ciAllVariantRegexes } })
    .select("sku slug name basePrice specialPrice variants stockStatus qty allowBackorders configurableVariationLabels")
    .lean()
    .exec();

  const allCsvSkuLowerSet = new Set(allCsvSkus.map((s) => s.toLowerCase()));
  const variantToParentMap = new Map<string, { parentSku: string; parentDoc: any; variantIndex: number; canonicalVariantSku: string }>();
  existingVariantParents.forEach((parentDoc: any) => {
    (parentDoc.variants || []).forEach((v: any, index: number) => {
      if (v?.sku && allCsvSkuLowerSet.has(String(v.sku).toLowerCase())) {
        variantToParentMap.set(String(v.sku).toLowerCase(), {
          parentSku: parentDoc.sku,
          parentDoc,
          variantIndex: index,
          canonicalVariantSku: v.sku,
        });
      }
    });
  });

  logger.info(`Job ${job.id}: Pre-scan result - Found ${rootSkuMap.size} existing root products, ${variantToParentMap.size} existing child variants in DB.`);

  // S3 Image URL Formatter (shared helper)
  const formatImageUrl = createCsvImageUrlFormatter();
  const mirrorCtx = createMirrorContext({ context: `migrationWorker:${job.id}` });

  // Case-insensitive lookup map for simples rows
  const simplesLowerMap = new Map<string, any>();
  for (const [sSku, sRow] of simples.entries()) {
    simplesLowerMap.set(sSku.toLowerCase(), sRow);
  }

  // Helper to map a raw CSV row into standardized product attributes and presence metadata
  const mapRowToProduct = (row: any) => {
    const mapped = mapCsvRowToProductData(row, formatImageUrl, dbCategories);
    if (mapped.brand) {
      const normalizedBrand = CSV_BRAND_ALIAS_MAP[mapped.brand.trim().toLowerCase()] || mapped.brand;
      const bSlug = slugify(normalizedBrand);
      const resolved = brandSlugToResolved.get(bSlug);
      if (resolved) {
        (mapped as any).brandSlug = resolved.slug;
        (mapped as any).brandId = resolved.id;
      } else {
        (mapped as any).brandSlug = bSlug;
      }
    }
    return mapped;
  };

  // Pass 2: Identify Child SKUs
  const childSkusInCsv = new Set<string>();
  const childSkusLowerInCsv = new Set<string>();
  const addChildSkuFlag = (s: string) => {
    childSkusInCsv.add(s);
    childSkusLowerInCsv.add(s.toLowerCase());
  };

  // A. Extract child SKUs from configurable rows
  for (const conf of configurables.values()) {
    const variationsStr = getCol(conf, ["configurable_variations"]) || "";
    let skus: string[] = [];
    if (variationsStr.includes("sku=")) {
      const matches = variationsStr.match(/sku=([^,|]+)/g);
      if (matches) {
        skus = matches.map((s: string) => s.split("=")[1].trim());
      }
    } else if (variationsStr) {
      skus = variationsStr.split(",").map((s: string) => s.trim()).filter(Boolean);
    }
    skus.forEach(addChildSkuFlag);
  }

  // B. Also add SKUs with child visibility or parent_sku
  for (const [sku, row] of simples.entries()) {
    const vis = getCol(row, ["visibility"]);
    const parentSku = getCol(row, ["parent_sku", "parentsku"]);
    if (isChildVisibility(vis) || parentSku) {
      addChildSkuFlag(sku);
    }
  }

  // Track parent documents that need variant updates or stock recalculation
  const affectedParentSkus = new Set<string>();
  const revalidatedPathSet = new Set<string>();
  const addRevalidatedSlug = (rawSlug?: string | null) => {
    const clean = typeof rawSlug === "string" ? rawSlug.trim().replace(/^\/+/, "") : "";
    if (clean && revalidatedPathSet.size < 90) {
      revalidatedPathSet.add(`/${clean}`);
    }
  };
  const errors: any[] = [];
  let updatedVariantsCount = 0;
  let skippedGarbageCount = 0;

  // Process 1: Update Existing Child Variants directly in MongoDB
  for (const [sku, row] of simples.entries()) {
    const oldSkuVal = getCol(row, ["old_sku", "oldsku"]);
    const matchedVariantMeta =
      variantToParentMap.get(sku.toLowerCase()) ||
      (oldSkuVal ? variantToParentMap.get(oldSkuVal.toLowerCase()) : undefined);
    // If this SKU already belongs to a parent in MongoDB
    if (matchedVariantMeta) {
      addChildSkuFlag(sku); // Mark as child so it is NOT created as standalone
      const { parentSku, parentDoc, variantIndex, canonicalVariantSku } = matchedVariantMeta;
      affectedParentSkus.add(parentSku);

      const existingVariant = parentDoc?.variants?.[variantIndex];
      const updateVariantFields = buildDirectVariantUpdateSet(row, formatImageUrl, existingVariant);
      if (oldSkuVal && oldSkuVal.toLowerCase() === canonicalVariantSku.toLowerCase() && sku.toLowerCase() !== oldSkuVal.toLowerCase()) {
        updateVariantFields["variants.$.sku"] = sku;
      }

      if (Object.keys(updateVariantFields).length > 0) {
        try {
          const mirroredVariantFields = await mirrorVariantUpdateSet(updateVariantFields, mirrorCtx);
          await ProductModel.updateOne(
            { "variants.sku": canonicalVariantSku },
            { $set: mirroredVariantFields }
          );
          addRevalidatedSlug(parentDoc?.slug);
          updatedVariantsCount++;
        } catch (err: any) {
          errors.push({ sku, error: `Failed to update variant: ${err.message}` });
        }
      }
    } else {
      // Case B: Brand new child variant specifying parent_sku of an existing MongoDB parent
      const parentSku = getCol(row, ["parent_sku", "parentsku"]);
      const parentInDb: any = parentSku ? getExistingRootBySku(parentSku) : undefined;
      if (parentSku && parentInDb && !canonicalConfSkuByLower.has(parentSku.toLowerCase())) {
        addChildSkuFlag(sku);
        affectedParentSkus.add(parentInDb.sku);

        const childData = await mirrorProductMediaUrls(mapRowToProduct(row), mirrorCtx);
        const childPrice = childData.basePrice > 0 ? childData.basePrice : (parentInDb.basePrice || 0);

        try {
          await ProductModel.updateOne(
            { _id: parentInDb._id, "variants.sku": { $ne: sku } },
            {
              $push: {
                variants: {
                  id: randomUUID(),
                  sku: childData.sku,
                  price: childPrice,
                  specialPrice: childData.specialPrice,
                  ...(childData.specialPriceFromDate ? { specialPriceFromDate: childData.specialPriceFromDate } : {}),
                  ...(childData.specialPriceToDate ? { specialPriceToDate: childData.specialPriceToDate } : {}),
                  stock: childData._present.hasQty ? childData.qty : childData.stockStatus,
                  attributes: filterVariantOptionAttributes(
                    childData.attributes,
                    parentInDb.configurableVariationLabels
                  ),
                  imageUrl: childData.images[0]?.url,
                  weight: childData.weight,
                  weightUnit: childData.weightUnit,
                  length: childData.length,
                  breadth: childData.breadth,
                  height: childData.height,
                  dimensionUnit: childData.dimensionUnit,
                  ...(childData.hsnCode ? { hsnCode: childData.hsnCode } : {}),
                  status: (childData as any)._explicitUnpublish ? "disabled" : "enabled",
                  visibility: childData.visibility || "Not Visible Individually",
                  images: childData.images || []
                }
              }
            }
          );
          updatedVariantsCount++;
        } catch (err: any) {
          errors.push({ sku, error: `Failed to add new variant to parent ${parentSku}: ${err.message}` });
        }
      }
    }
  }

  // Process 2: Map Configurables + their children (from current CSV or inline configurable_variations)
  const finalParentProducts: any[] = [];

  for (const [sku, confRow] of configurables.entries()) {
    const parentProd = mapRowToProduct(confRow);
    const oldSkuForConf = getCol(confRow, ["old_sku", "oldsku"]);
    if (oldSkuForConf) (parentProd as any)._oldSku = oldSkuForConf;
    affectedParentSkus.add(sku);

    const variationLabelsStr =
      getCol(confRow, ["configurable_variation_labels"]) || parentProd.configurableVariationLabels || "";
    const variationsStr = getCol(confRow, ["configurable_variations"]) || "";
    const inlineParsedVariants = parseConfigurableVariationsString(variationsStr, parentProd.basePrice, formatImageUrl);
    const inlineVarBySku = new Map(inlineParsedVariants.map((v) => [String(v.sku).toLowerCase(), v]));

    let skus: string[] = [];
    if (variationsStr.includes("sku=")) {
      const matches = variationsStr.match(/sku=([^,|]+)/g);
      if (matches) {
        skus = matches.map((s: string) => s.split("=")[1].trim());
      }
    } else if (variationsStr) {
      skus = variationsStr.split(",").map((s: string) => s.trim()).filter(Boolean);
    }

    // Also collect child rows that specify parent_sku matching this configurable!
    const childSkusForThisParent = new Set<string>(skus);
    for (const [sSku, sRow] of simples.entries()) {
      const pSku = getCol(sRow, ["parent_sku", "parentsku"]);
      if (pSku && pSku.toLowerCase() === sku.toLowerCase()) {
        childSkusForThisParent.add(sSku);
      }
    }

    // Find children from simples map (case-insensitive) or fallback to inline configurable_variations entry
    for (const childSku of Array.from(childSkusForThisParent)) {
      const childRow = simples.get(childSku) || simplesLowerMap.get(childSku.toLowerCase());
      const inlineVar = inlineVarBySku.get(childSku.toLowerCase());
      if (childRow) {
        const childData = mapRowToProduct(childRow);
        // Fallback: If child price is 0, inherit inline variant price or parent's price
        const childPrice =
          childData.basePrice > 0
            ? childData.basePrice
            : (inlineVar?.price && inlineVar.price > 0 ? inlineVar.price : parentProd.basePrice);
        const rawMergedChildAttributes = {
          ...(inlineVar?.attributes || {}),
          ...(childData.attributes || {}),
        };
        const mergedChildAttributes = filterVariantOptionAttributes(
          rawMergedChildAttributes,
          variationLabelsStr,
          Object.keys(inlineVar?.attributes || {})
        );
        const resolvedChildImage = childData.images[0]?.url || inlineVar?.imageUrl;
        const resolvedChildAlt = childData.images[0]?.altText || inlineVar?.altText;

        parentProd.variants.push({
          id: randomUUID(),
          sku: childData.sku,
          price: childPrice,
          specialPrice: childData.specialPrice ?? inlineVar?.specialPrice,
          ...(childData.specialPriceFromDate ?? inlineVar?.specialPriceFromDate
            ? { specialPriceFromDate: childData.specialPriceFromDate ?? inlineVar?.specialPriceFromDate }
            : {}),
          ...(childData.specialPriceToDate ?? inlineVar?.specialPriceToDate
            ? { specialPriceToDate: childData.specialPriceToDate ?? inlineVar?.specialPriceToDate }
            : {}),
          stock: childData._present.hasQty ? childData.qty : (inlineVar?._present?.hasQty ? inlineVar.stock : childData.stockStatus),
          attributes: mergedChildAttributes,
          imageUrl: resolvedChildImage,
          altText: resolvedChildAlt,
          weight: childData.weight,
          weightUnit: childData.weightUnit,
          length: childData.length,
          breadth: childData.breadth,
          height: childData.height,
          dimensionUnit: childData.dimensionUnit,
          ...(childData.hsnCode ? { hsnCode: childData.hsnCode } : {}),
          status: (childData as any)._explicitUnpublish ? "disabled" : "enabled",
          visibility: childData.visibility || "Not Visible Individually",
          images: childData.images?.length > 0 ? childData.images : (inlineVar?.images || []),
          _present: childData._present,
        });
      } else if (inlineVar) {
        parentProd.variants.push({
          ...inlineVar,
          attributes: filterVariantOptionAttributes(
            inlineVar.attributes,
            variationLabelsStr,
            Object.keys(inlineVar.attributes || {})
          ),
        });
      }
    }

    // Auto-populate colorImages map from variant images when missing so color filters & swatches stay synced
    if (parentProd.variants.length > 0) {
      const derivedColorImages: Record<string, string> = {};
      for (const v of parentProd.variants) {
        const rawCol = v?.attributes?.color || v?.attributes?.colour;
        const imgUrl = v?.imageUrl || v?.images?.[0]?.url;
        if (rawCol && imgUrl) {
          const safeCol = String(rawCol).replace(/\./g, " ").replace(/\s+/g, " ").trim();
          if (safeCol && !derivedColorImages[safeCol]) {
            derivedColorImages[safeCol] = imgUrl;
          }
        }
      }
      if (Object.keys(derivedColorImages).length > 0) {
        (parentProd as any).colorImages = {
          ...((parentProd as any).colorImages || {}),
          ...derivedColorImages,
        };
      }
    }

    // Inherit price from lowest variant if parent basePrice is 0
    if (parentProd.basePrice === 0 && parentProd.variants.length > 0) {
      const validPrices = parentProd.variants.map((v: any) => v.price).filter((p: number) => p > 0);
      if (validPrices.length > 0) {
        parentProd.basePrice = Math.min(...validPrices);
      }
      if (!parentProd.specialPrice) {
        const activeVariantSpecials = parentProd.variants
          .map((v: any) => ({
            variant: v,
            activeSpecial: resolveActiveSpecialPrice(
              {
                basePrice: Number(v.price) > 0 ? v.price : parentProd.basePrice,
                specialPrice: v.specialPrice,
                specialPriceFromDate: v.specialPriceFromDate,
                specialPriceToDate: v.specialPriceToDate,
              },
              undefined,
              {
                specialPriceFromDate: parentProd.specialPriceFromDate,
                specialPriceToDate: parentProd.specialPriceToDate,
              }
            ),
          }))
          .filter((entry: any) => typeof entry.activeSpecial === "number" && entry.activeSpecial > 0);
        if (activeVariantSpecials.length > 0) {
          activeVariantSpecials.sort((a: any, b: any) => a.activeSpecial - b.activeSpecial);
          const lowest = activeVariantSpecials[0];
          parentProd.specialPrice = lowest.activeSpecial;
          if (!parentProd.specialPriceFromDate && lowest.variant.specialPriceFromDate) {
            parentProd.specialPriceFromDate = lowest.variant.specialPriceFromDate;
          }
          if (!parentProd.specialPriceToDate && lowest.variant.specialPriceToDate) {
            parentProd.specialPriceToDate = lowest.variant.specialPriceToDate;
          }
        }
      }
    }

    const existingRoot =
      getExistingRootBySku(sku) || (oldSkuForConf ? getExistingRootBySku(oldSkuForConf) : undefined);
    if (!existingRoot) {
      if (!parentProd._present.hasName || parentProd.name.trim() === sku) {
        logger.warn(`Job ${job.id}: Skipping invalid new configurable product with #N/A or blank name (SKU: ${sku})`);
        skippedGarbageCount++;
        errors.push({ sku, reason: "Skipped: Invalid product name (#N/A or blank)" });
        continue;
      }
      if (parentProd.basePrice <= 0) {
        logger.warn(`Job ${job.id}: Skipping invalid new configurable product with zero price (SKU: ${sku})`);
        skippedGarbageCount++;
        errors.push({ sku, reason: "Skipped: Zero price on standalone product" });
        continue;
      }
    }

    finalParentProducts.push(parentProd);
  }

  // Process 3: Map Remaining Independent Simple Products
  for (const [sku, simpRow] of simples.entries()) {
    // If it's a child SKU (in CSV or in DB), DO NOT create standalone product!
    if (childSkusLowerInCsv.has(sku.toLowerCase()) || variantToParentMap.has(sku.toLowerCase())) {
      continue;
    }

    const rawName = getCol(simpRow, ["name"]);
    const rawPrice = parseCsvNumber(getCol(simpRow, ["price", "base_price", "basePrice"])) ?? 0;
    const oldSkuVal = getCol(simpRow, ["old_sku", "oldsku"]);
    const existingRoot =
      getExistingRootBySku(sku) || (oldSkuVal ? getExistingRootBySku(oldSkuVal) : undefined);

    // Garbage row rejection for new creations
    if (!existingRoot) {
      if (!rawName || rawName === "#N/A" || rawName.toLowerCase() === "#n/a" || rawName.trim() === sku) {
        logger.warn(`Job ${job.id}: Skipping invalid new product with #N/A or blank name (SKU: ${sku})`);
        skippedGarbageCount++;
        errors.push({ sku, reason: "Skipped: Invalid product name (#N/A or blank)" });
        continue;
      }
      if (isNaN(rawPrice) || rawPrice <= 0) {
        logger.warn(`Job ${job.id}: Skipping invalid new standalone product with zero price (SKU: ${sku})`);
        skippedGarbageCount++;
        errors.push({ sku, reason: "Skipped: Zero price on standalone product" });
        continue;
      }
    }

    const mappedSimple = mapRowToProduct(simpRow);
    if (oldSkuVal) (mappedSimple as any)._oldSku = oldSkuVal;
    finalParentProducts.push(mappedSimple);
  }

  // Mirror any external third-party product/variant/colorImages URLs to Store4Riders S3 + CloudFront
  for (let i = 0; i < finalParentProducts.length; i++) {
    finalParentProducts[i] = await mirrorProductMediaUrls(finalParentProducts[i], mirrorCtx);
  }

  logger.info(`Job ${job.id}: Mapped ${finalParentProducts.length} root products to upsert, ${updatedVariantsCount} variants directly updated, ${skippedGarbageCount} garbage rows safely rejected.`);

  // Pass 3: MongoDB BulkWrite with Safe Patching & Creation Safeguards
  const BATCH_SIZE = 500;
  let batchCount = 0;
  let createdProductsCount = 0;
  let updatedProductsCount = 0;
  let failCount = 0;

  for (let i = 0; i < finalParentProducts.length; i += BATCH_SIZE) {
    const batch = finalParentProducts.slice(i, i + BATCH_SIZE);
    const batchSkus = Array.from(new Set(
      batch.flatMap((p) => [p.sku, (p as any)._oldSku].filter(Boolean))
    ));

    const selectFields = rootSelectFields;
    const existingInDb = await ProductModel.find({ sku: { $in: batchSkus } })
      .select(selectFields)
      .lean()
      .exec();
    const existingMap = new Map(existingInDb.map((e: any) => [String(e.sku).toLowerCase(), e]));

    const missingCaseBatchSkus = batchSkus.filter((s) => !existingMap.has(String(s).toLowerCase()));
    if (missingCaseBatchSkus.length > 0) {
      const ciBatchRegexes = missingCaseBatchSkus.map(
        (s) => new RegExp(`^${String(s).replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&")}$`, "i")
      );
      const ciExistingInDb = await ProductModel.find({ sku: { $in: ciBatchRegexes } })
        .select(selectFields)
        .lean()
        .exec();
      for (const doc of ciExistingInDb as any[]) {
        existingMap.set(String(doc.sku).toLowerCase(), doc);
      }
    }

    // Pre-check slug uniqueness for brand new products in this batch
    const candidateNewSlugs = batch
      .filter((p) => !existingMap.get(String(p.sku).toLowerCase()) && !((p as any)._oldSku && existingMap.get(String((p as any)._oldSku).toLowerCase())))
      .map((p) => p.slug)
      .filter(Boolean);
    const existingSlugsSet = new Set<string>();
    if (candidateNewSlugs.length > 0) {
      const collidingSlugDocs = await ProductModel.find({ slug: { $in: candidateNewSlugs } })
        .select("slug")
        .lean()
        .exec();
      collidingSlugDocs.forEach((d: any) => {
        if (d?.slug) existingSlugsSet.add(String(d.slug).toLowerCase());
      });
    }

    const ops = batch
      .map(p => {
        const directExisting = existingMap.get(String(p.sku).toLowerCase());
        const oldSkuExisting = !directExisting && (p as any)._oldSku
          ? existingMap.get(String((p as any)._oldSku).toLowerCase())
          : undefined;
        const existing = directExisting || oldSkuExisting;

        if (existing) {
          const updateDoc = buildExistingProductUpdateDoc(p, existing, dbCategories);
          if (oldSkuExisting && !directExisting) {
            updateDoc.sku = p.sku;
          }
          if (p._present.hasBrand && (p as any).brandId) {
            updateDoc.brandId = (p as any).brandId;
          }
          if (p._present.hasBrand && (p as any).brandSlug) {
            updateDoc.brandSlug = (p as any).brandSlug;
          }
          if ((p as any).colorImages && Object.keys((p as any).colorImages).length > 0) {
            const existingColorImgs =
              existing.colorImages instanceof Map
                ? Object.fromEntries(existing.colorImages)
                : existing.colorImages && typeof existing.colorImages === "object"
                ? { ...existing.colorImages }
                : {};
            updateDoc.colorImages = { ...existingColorImgs, ...(p as any).colorImages };
          }
          if (Object.keys(updateDoc).length === 0) {
            return null;
          }
          addRevalidatedSlug(updateDoc.slug || existing.slug);
          return {
            updateOne: {
              filter: { _id: existing._id },
              update: { $set: updateDoc },
              upsert: false // Existing product: strictly update, never duplicate
            }
          };
        } else {
          // Brand NEW Product Creation: Strip metadata and apply Mongoose schema safeguards
          const { _present, _oldSku, _explicitUnpublish, ...newDoc } = p as any;
          newDoc.description = newDoc.description || newDoc.shortDescription || newDoc.name;
          newDoc.countryOfManufacture = newDoc.countryOfManufacture || "India";

          let finalSlug = newDoc.slug || slugify(newDoc.name || newDoc.sku);
          if (existingSlugsSet.has(finalSlug.toLowerCase())) {
            finalSlug = `${finalSlug}-${slugify(newDoc.sku)}`;
          }
          newDoc.slug = finalSlug;
          existingSlugsSet.add(finalSlug.toLowerCase());
          addRevalidatedSlug(finalSlug);

          if (!newDoc.images || newDoc.images.length === 0) delete newDoc.images;
          if (!newDoc.customSpecs || newDoc.customSpecs.length === 0) delete newDoc.customSpecs;
          if (!newDoc.videoUrl) delete newDoc.videoUrl;
          if (!newDoc.googleProductCategory) delete newDoc.googleProductCategory;
          if (!newDoc.tags || newDoc.tags.length === 0) delete newDoc.tags;
          if (!newDoc.categoryIds || newDoc.categoryIds.length === 0) delete newDoc.categoryIds;
          if (!newDoc.hiddenCategorySlugs || newDoc.hiddenCategorySlugs.length === 0) delete newDoc.hiddenCategorySlugs;
          if (newDoc.isFeatured === undefined) delete newDoc.isFeatured;
          if (newDoc.showFeaturedBadge === undefined) delete newDoc.showFeaturedBadge;
          if (newDoc.isBestSeller === undefined) delete newDoc.isBestSeller;
          if (!newDoc.variants || newDoc.variants.length === 0) {
            delete newDoc.variants;
          } else {
            newDoc.variants = newDoc.variants.map((v: any) => {
              const { _present: _vp, ...cleanVariant } = v || {};
              if (!cleanVariant.id) cleanVariant.id = randomUUID();
              return cleanVariant;
            });
          }

          return {
            updateOne: {
              filter: { sku: p.sku },
              update: { $set: newDoc },
              upsert: true
            }
          };
        }
      })
      .filter((op): op is NonNullable<typeof op> => op !== null);

    try {
      const result = ops.length > 0
        ? await ProductModel.bulkWrite(ops, { ordered: false })
        : { upsertedCount: 0, modifiedCount: 0, matchedCount: 0 };
      createdProductsCount += result.upsertedCount;
      updatedProductsCount += (result.modifiedCount + Math.max(0, result.matchedCount - result.modifiedCount));
      batchCount++;

      // Sync batch to Meilisearch for new published creations or existing published products updated with catalog/stock/price fields
      try {
        const { indexProduct } = await import("../../core/search/meilisearch");
        const indexableSkus = batch
          .filter((p) => {
            const existing = existingMap.get(String(p.sku).toLowerCase());
            if (!existing) {
              return p.status === "published" && p._present?.hasName && p.basePrice > 0;
            }
            return (
              p._present.hasName ||
              p._present.hasBasePrice ||
              p._present.hasSpecialPrice ||
              p._present.hasQty ||
              p._present.hasStockStatus ||
              p._present.hasStatus ||
              p._present.hasBrand ||
              p._present.hasCategories ||
              p._present.hasCategorySlugs ||
              p._present.hasHiddenCategorySlugs
            );
          })
          .map((p) => p.sku);

        if (indexableSkus.length > 0) {
          const syncedDocs = await ProductModel.find({ sku: { $in: indexableSkus } })
            .select("name slug sku description categoryId basePrice specialPrice specialPriceFromDate specialPriceToDate categorySlugs categoryIds hiddenCategorySlugs brand status visibility stockStatus qty salesCount createdAt variants tags metaKeywords images attributes")
            .lean()
            .exec();
          if (syncedDocs.length > 0) {
            await Promise.all(
              syncedDocs.map((doc: any) => indexProduct(doc))
            );
          }
        }
      } catch (searchError: any) {
        logger.error(`[Job ${job.id}] Failed to sync batch ${batchCount} to Meilisearch: ${searchError.message}`);
      }

      // Report progress to BullMQ
      const progress = Math.round(((i + batch.length) / finalParentProducts.length) * 100);
      await job.updateProgress(progress);
      logger.info(`[Job ${job.id}] Processed batch ${batchCount} (${i + batch.length}/${finalParentProducts.length})`);
    } catch (error: any) {
      logger.error(`[Job ${job.id}] Batch ${batchCount} encountered errors: ${error.message}`);
      failCount += batch.length;
      errors.push({ batch: batchCount, error: error.message });
    }
  }

  // Pass 4: Recalculate Parent Stock Status & Base Price for Affected Parents
  if (affectedParentSkus.size > 0) {
    logger.info(`Job ${job.id}: Recalculating stock status and base price for ${affectedParentSkus.size} parent products...`);
    for (const parentSku of affectedParentSkus) {
      try {
        let parentDoc: any = await ProductModel.findOne({ sku: parentSku });
        if (!parentDoc) {
          parentDoc = await ProductModel.findOne({
            sku: new RegExp(`^${parentSku.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&")}$`, "i"),
          });
        }
        addRevalidatedSlug(parentDoc?.slug);
        if (parentDoc && parentDoc.variants && parentDoc.variants.length > 0) {
          const totalStock = parentDoc.variants.reduce((sum: number, v: any) => sum + (v.stock || 0), 0);
          const hasInStockVariant = parentDoc.variants.some((v: any) => (v.stock || 0) > 0);
          const newStockStatus = hasInStockVariant || parentDoc.allowBackorders ? 1 : 0;

          const validVariantPrices = parentDoc.variants.map((v: any) => v.price).filter((p: number) => p && p > 0);
          const newBasePrice = (parentDoc.basePrice <= 0 && validVariantPrices.length > 0)
            ? Math.min(...validVariantPrices)
            : parentDoc.basePrice;

          await ProductModel.updateOne(
            { _id: parentDoc._id },
            {
              $set: {
                qty: totalStock,
                stockStatus: newStockStatus,
                basePrice: newBasePrice
              }
            }
          );

          if (parentDoc.status === "published") {
            try {
              const { indexProduct } = await import("../../core/search/meilisearch");
              const plainParent = typeof parentDoc.toObject === "function" ? parentDoc.toObject() : parentDoc;
              await indexProduct({
                ...plainParent,
                qty: totalStock,
                stockStatus: newStockStatus,
                basePrice: newBasePrice,
              });
            } catch {
              // Non-blocking search re-sync
            }
          }
        }
      } catch (parentSyncErr: any) {
        logger.warn(`Job ${job.id}: Failed to sync parent aggregate stock for SKU ${parentSku}: ${parentSyncErr.message}`);
      }
    }
  }

  // Final Cache Invalidation
  try {
    const redisCache = await import("../../core/cache/redis");
    await redisCache.clearProductCaches();
    if (typeof redisCache.clearBrandCaches === "function") {
      await redisCache.clearBrandCaches();
    }
    const { CategoryService } = await import("../../modules/category/category.service");
    if (typeof CategoryService?.invalidateCache === "function") {
      await CategoryService.invalidateCache();
    }
    logger.info(`[Job ${job.id}] Cleared product, brand, and category caches after bulk upload.`);
  } catch (err: any) {
    logger.warn(`[Job ${job.id}] Failed to clear cache: ${err.message}`);
  }

  const finalSuccessTotal = createdProductsCount + updatedProductsCount + updatedVariantsCount;
  logger.info(
    `[Job ${job.id}] Migration Complete! Total Success: ${finalSuccessTotal} ` +
      `(Created: ${createdProductsCount}, Updated: ${updatedProductsCount}, Variants: ${updatedVariantsCount}), ` +
      `Failed: ${failCount}, Skipped: ${skippedGarbageCount}`
  );

  return {
    success: true,
    successCount: finalSuccessTotal,
    createdProductsCount,
    updatedProductsCount,
    updatedVariantsCount,
    skippedGarbageCount,
    failCount,
    revalidatedPaths: Array.from(revalidatedPathSet),
    errors
  };
}

export async function processExportCsvJob(job: Pick<Job, "id" | "data" | "updateProgress">) {
  const { brand, adminId } = (job.data || {}) as { brand?: string; adminId?: string };
  const cleanBrand = typeof brand === "string" && brand.trim() && brand.trim() !== "all" ? brand.trim() : undefined;

  logger.info(`Processing CSV export job ${job.id} (brand: ${cleanBrand || "all"}, adminId: ${adminId || "admin"})`);

  if (mongoose.connection.readyState === 0) {
    await connectToDatabase();
  }

  let lastProgress = 10;
  await job.updateProgress(lastProgress);

  const { ProductService } = await import("../../modules/product/product.service");
  const csvContent = await ProductService.exportCsv(cleanBrand, async (pct) => {
    if (pct > lastProgress) {
      lastProgress = pct;
      await job.updateProgress(pct);
    }
  });

  await job.updateProgress(90);

  const safeBrand = cleanBrand
    ? cleanBrand.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/(^_|_$)/g, "")
    : "all";
  const filename = cleanBrand ? `store4riders_${safeBrand}_products.csv` : "store4riders_products.csv";

  const { uploadCsvExportAndGetDownloadUrl } = await import("../storage/s3");
  const { downloadUrl, s3Key, localFilePath } = await uploadCsvExportAndGetDownloadUrl(csvContent, filename);

  await job.updateProgress(100);
  logger.info(`[Job ${job.id}] CSV export complete (${filename})`);

  return {
    success: true,
    downloadUrl: downloadUrl || "",
    filename,
    s3Key: s3Key || null,
    localFilePath: localFilePath || null,
  };
}

export async function processPreviewCsvJob(job: Pick<Job, "id" | "data" | "updateProgress">) {
  const { s3Key, fileName, adminId } = (job.data || {}) as {
    s3Key?: string;
    fileName?: string;
    adminId?: string;
  };

  logger.info(
    `Processing CSV preview job ${job.id} (s3Key: ${s3Key || "none"}, fileName: ${fileName || "unknown"}, adminId: ${adminId || "admin"})`
  );

  if (!s3Key) {
    throw new Error("s3Key is required for background CSV preview");
  }

  if (mongoose.connection.readyState === 0) {
    await connectToDatabase();
  }

  await job.updateProgress(10);

  const { MigrationService } = await import("../../modules/migration/migration.service");
  const report = await MigrationService.previewCsvMigration({ s3Key });

  await job.updateProgress(100);
  logger.info(`[Job ${job.id}] CSV preview complete (${report.totalRows} rows)`);

  return report;
}

export const migrationWorker = new Worker(
  "migrationQueue",
  async (job: Job) => {
    if (job.name === "exportCSV") {
      return await processExportCsvJob(job);
    }
    if (job.name === "previewCSV") {
      return await processPreviewCsvJob(job);
    }
    return await processMigrationJob(job);
  },
  { connection, concurrency: 2 }
);

migrationWorker.on("completed", (job: Job) => {
  logger.info(`Migration job ${job.id} has completed successfully!`);
});

migrationWorker.on("failed", (job: Job | undefined, err: Error) => {
  logger.error(`Migration job ${job?.id} failed with reason: ${err.message}`);
});
