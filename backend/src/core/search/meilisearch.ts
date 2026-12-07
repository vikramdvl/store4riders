import { MeiliSearch } from "meilisearch";
import { logger } from "../utils/logger";
import { IProduct } from "@store4riders/shared-types";
import { ProductModel } from "../../modules/product/product.model";

let _client: MeiliSearch | null = null;

export const meiliClient = new Proxy({} as MeiliSearch, {
  get(target, prop) {
    if (!_client) {
      const HOST = process.env.MEILISEARCH_HOST as string;
      const KEY = process.env.MEILISEARCH_KEY as string;
      if (!HOST || !KEY) {
        logger.error("CRITICAL: MEILISEARCH_HOST or MEILISEARCH_KEY is missing in .env file");
        // We throw here (Fail Fast) so it only crashes when the API is actually CALLED, not at build time.
        throw new Error("MEILISEARCH_HOST or MEILISEARCH_KEY is missing");
      }
      _client = new MeiliSearch({ host: HOST, apiKey: KEY });
    }
    
    const value = (_client as any)[prop];
    return typeof value === "function" ? value.bind(_client) : value;
  }
});

const INDEX_NAME = "products";

/**
 * Transforms a MongoDB product into a flat Meilisearch document
 */
export const isProductInStock = (product: any): boolean => {
  if (!product) return false;
  return Boolean(
    product.allowBackorders === true ||
      (Array.isArray(product.variants) && product.variants.some((v: any) => Number(v.stock) > 0)) ||
      (!product.variants?.length &&
        product.stockStatus !== 0 &&
        (product.qty === undefined || Number(product.qty) > 0))
  );
};

export const transformProductForSearch = (product: any) => {
  // Extract unique sizes and colors from variants for easy filtering
  const sizes = new Set<string>();
  const colors = new Set<string>();
  const variantSkus = new Set<string>();
  
  if (product.variants && Array.isArray(product.variants)) {
    product.variants.forEach((v: any) => {
      if (typeof v?.sku === "string" && v.sku.trim()) {
        variantSkus.add(v.sku.trim());
      }
      if (v.attributes) {
        // Handle Map or plain object
        const attrs = v.attributes instanceof Map 
          ? Object.fromEntries(v.attributes) 
          : v.attributes;
          
        if (attrs.size) sizes.add(attrs.size);
        if (attrs.color || attrs.colour) colors.add(attrs.color || attrs.colour);
      }
    });
  }

  return {
    id: product._id.toString(), // Meilisearch requires 'id'
    inStock: isProductInStock(product),
    name: product.name,
    description: product.description,
    slug: product.slug,
    sku: product.sku,
    variantSkus: Array.from(variantSkus),
    categoryId: product.categoryId,
    categorySlugs: Array.isArray(product.categorySlugs) ? product.categorySlugs : [],
    magentoCategories: product.magentoCategories || "",
    basePrice: product.basePrice,
    specialPrice: product.specialPrice,
    brand: product.brand,
    status: product.status,
    salesCount: product.salesCount,
    createdAt: product.createdAt ? new Date(product.createdAt).getTime() : Date.now(),
    availableSizes: Array.from(sizes),
    availableColors: Array.from(colors),
    tags: product.tags || [],
    metaKeywords: product.metaKeywords || "",
    // Store first image for quick rendering in autocomplete
    thumbnail: product.images && product.images.length > 0 ? product.images[0].url : "",
    // Flatten product attributes for Meilisearch filtering
    ...(product.attributes ? 
      (product.attributes instanceof Map ? Object.fromEntries(product.attributes) : product.attributes) 
      : {}),
  };
};

/**
 * Initializes the Meilisearch index with optimal search, filter, and sort settings
 */
export const initializeMeilisearch = async () => {
  try {
    try {
      await meiliClient.createIndex(INDEX_NAME, { primaryKey: "id" });
    } catch {
      try {
        await meiliClient.index(INDEX_NAME).update({ primaryKey: "id" });
      } catch {
        // Index exists and primary key configured
      }
    }
    const index = meiliClient.index(INDEX_NAME);
    
    await index.updateSettings({
      searchableAttributes: [
        "name",
        "brand",
        "sku",
        "variantSkus",
        "tags",
        "categorySlugs",

      ],
      filterableAttributes: [
        "categoryId",
        "categorySlugs",
        "brand",
        "inStock",
        "basePrice",
        "availableSizes",
        "availableColors",
        "status",
        // Dynamic product attributes
        "helmet_type",
        "material", 
        "riding_style",
        "certification",
        "gender",
      ],
      sortableAttributes: [
        "createdAt",
        "inStock",
        "salesCount",
        "basePrice"
      ],
      typoTolerance: {
        enabled: true,
        minWordSizeForTypos: {
          oneTypo: 4,
          twoTypos: 8,
        },
        disableOnAttributes: ["sku", "variantSkus"],
      },
      synonyms: {
        armour: ["armor"],
        armor: ["armour"],
        tankbag: ["tank bag"],
        "tank bag": ["tankbag"],
        saddlebag: ["saddle bag", "pannier"],
        "saddle bag": ["saddlebag", "pannier"],
        tailbag: ["tail bag"],
        "tail bag": ["tailbag"],
        intercom: ["bluetooth communicator", "communicator"],
        balaclava: ["face mask", "buff"],
        raincoat: ["rainwear"],
        rainwear: ["raincoat"],
        trouser: ["pant", "pants"],
        pants: ["trouser", "trousers"],
        boots: ["riding shoes"],
        "riding shoes": ["boots"],
      },
      rankingRules: [
        "words",
        "typo",
        "proximity",
        "attribute",
        "sort",
        "exactness",
        "inStock:desc",
        "salesCount:desc",
      ],
    });
    
    logger.info("Meilisearch index settings updated successfully.");
  } catch (error) {
    logger.error(error, "Failed to initialize Meilisearch settings");
  }
};

/**
 * Adds or updates a single product in the index
 */
export const indexProduct = async (product: any) => {
  try {
    // Only index parent / publicly visible products
    const isHiddenChild =
      product.visibility === "1" ||
      product.visibility === "Not Visible Individually" ||
      product.status === "draft" ||
      product.status === "archived";

    if (isHiddenChild) {
      if (product._id) {
        await removeProductFromIndex(product._id.toString());
      }
      return;
    }
    const doc = transformProductForSearch(product);
    await meiliClient.index(INDEX_NAME).addDocuments([doc], { primaryKey: "id" });
  } catch (err) {
    logger.error(err, "Meilisearch index error");
  }
};

/**
 * Removes a product from the index
 */
export const removeProductFromIndex = async (productId: string) => {
  try {
    await meiliClient.index(INDEX_NAME).deleteDocument(productId);
  } catch (err) {
    logger.error(err, "Meilisearch delete error");
  }
};

/**
 * Syncs ALL products from MongoDB to Meilisearch
 */
export const syncAllProductsToMeilisearch = async () => {
  try {
    logger.info("Starting full Meilisearch sync for parent products...");
    // Only sync parent products: published and publicly visible
    const products = await ProductModel.find({
      status: { $nin: ["draft", "archived"] },
      visibility: { $nin: ["1", "Not Visible Individually"] },
    }).lean().exec();

    // Clear the existing index to eliminate any old child products
    try {
      await meiliClient.index(INDEX_NAME).deleteAllDocuments();
    } catch {
      // Index might be empty
    }
    
    const documents = products.map(transformProductForSearch);
    
    if (documents.length > 0) {
      // Add in batches of 1000 to prevent payload too large errors
      const BATCH_SIZE = 1000;
      for (let i = 0; i < documents.length; i += BATCH_SIZE) {
        const batch = documents.slice(i, i + BATCH_SIZE);
        await meiliClient.index(INDEX_NAME).addDocuments(batch, { primaryKey: "id" });
      }
    }
    
    logger.info(`Successfully synced ${documents.length} products to Meilisearch.`);
  } catch (error) {
    logger.error(error, "Failed to sync products to Meilisearch");
  }
};
