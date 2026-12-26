import mongoose, { Schema } from "mongoose";
import { IProduct } from "@store4riders/shared-types";

const productSchema = new Schema<IProduct>(
  {
    name: { type: String, required: true },
    description: { type: String, required: true },
    faqs: [
      {
        question: { type: String, required: true },
        answer: { type: String, required: true },
      },
    ],
    customSpecs: [
      {
        label: { type: String, required: true },
        value: { type: String, required: true },
      },
    ],
    slug: { type: String, required: true, unique: true, index: true },
    sku: { type: String, required: true, unique: true, index: true },
    edgistifySku: { type: String },
    previousSkus: [{ type: String }],
    categoryId: { type: String, index: true },
    basePrice: { type: Number, required: true },
    specialPrice: { type: Number },
    specialPriceFromDate: { type: Date },
    specialPriceToDate: { type: Date },
    mapPrice: { type: Number },
    msrpPrice: { type: Number },
    weight: { type: Number },
    weightUnit: { type: String, enum: ["kg", "g", "ml", "L"], default: "kg" },
    length: { type: Number },
    breadth: { type: Number },
    height: { type: Number },
    dimensionUnit: { type: String, enum: ["cm", "in", "mm"], default: "cm" },
    stockStatus: { type: Number, default: 1 },
    outOfStockQty: { type: Number },
    minCartQty: { type: Number },
    maxCartQty: { type: Number },
    notifyOnStockBelow: { type: Number },
    allowBackorders: { type: Boolean, default: false },
    productType: { type: String },
    taxClassName: { type: String },
    hsnCode: { type: String },
    magentoCategories: { type: String },
    categorySlugs: [{ type: String, index: true }],
    categoryIds: [{ type: String, index: true }],
    hiddenCategorySlugs: [{ type: String, index: true }],
    configurableVariations: { type: String },
    shortDescription: { type: String },
    metaTitle: { type: String },
    metaKeywords: { type: String },
    metaDescription: { type: String },
    googleProductCategory: { type: String, default: "" },
    relatedSkus: [{ type: String }],
    upsellSkus: [{ type: String }],
    crosssellSkus: [{ type: String }],
    brand: { type: String },
    brandId: { type: String, index: true },
    gender: { type: String },
    visibility: { type: String },
    attributes: { type: Map, of: String, default: new Map() },
    countryOfManufacture: { type: String, default: "India" },
    attributeSetCode: { type: String },
    configurableVariationLabels: { type: String },
    qty: { type: Number, default: 0 },
    sizeChart: { type: String },
    size_chart: { type: String },
    isFreeShipping: { type: Boolean, default: false },
    images: [
      {
        id: { type: String },
        url: { type: String, required: true },
        altText: { type: String },
      },
    ],
    colorImages: { type: Schema.Types.Mixed, default: {} },
    colorSwatches: { type: Schema.Types.Mixed, default: {} },
    variants: [
      {
        id: { type: String },
        sku: { type: String, required: true },
        edgistifySku: { type: String },
        previousSkus: [{ type: String }],
        price: { type: Number, required: true },
        specialPrice: { type: Number },
        specialPriceFromDate: { type: Date },
        specialPriceToDate: { type: Date },
        stock: { type: Number, default: 0 },
        attributes: { type: Map, of: String },
        imageUrl: { type: String }, // Legacy compatibility
        altText: { type: String },
        weight: { type: Number },
        weightUnit: { type: String, enum: ["kg", "g", "ml", "L"] },
        length: { type: Number },
        breadth: { type: Number },
        height: { type: Number },
        dimensionUnit: { type: String, enum: ["cm", "in", "mm"] },
        hsnCode: { type: String },
        status: { type: String, enum: ["enabled", "disabled"], default: "enabled" },
        visibility: { type: String },
        images: [
          {
            id: { type: String },
            url: { type: String, required: true },
            altText: { type: String },
          },
        ],
      },
    ],
    status: { type: String, enum: ["draft", "published", "archived"], default: "draft" },
    isFeatured: { type: Boolean, default: false },
    showFeaturedBadge: { type: Boolean, default: false },
    isBestSeller: { type: Boolean, default: false },
    tags: [{ type: String }],
    videoUrl: { type: String },
    documents: [
      {
        name: { type: String },
        url: { type: String },
      },
    ],
    salesCount: { type: Number, default: 0 },
    avgRating: { type: Number, default: 0 },
    reviewCount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

// High-performance query and sorting indexes
productSchema.index({ brand: 1 });
productSchema.index({ basePrice: 1, _id: -1 });
productSchema.index({ basePrice: -1, _id: -1 });
productSchema.index({ createdAt: -1, _id: -1 });
productSchema.index({ salesCount: -1, _id: -1 });
productSchema.index({ avgRating: -1, _id: -1 });
productSchema.index({ stockStatus: 1 });
productSchema.index({ status: 1 });
productSchema.index({ stockStatus: 1, status: 1 });

// Wildcard index for dynamic attribute filtering
// This allows efficient queries on attributes.* fields
productSchema.index({ "attributes.helmet_type": 1 });
productSchema.index({ "attributes.material": 1 });
productSchema.index({ "attributes.riding_style": 1 });
productSchema.index({ "attributes.certification": 1 });
productSchema.index({ "variants.attributes.color": 1 });
productSchema.index({ "variants.attributes.size": 1 });
productSchema.index({ "variants.stock": 1 });

// High-performance compound indexes for category filtering and sorting
productSchema.index({ status: 1, visibility: 1, isFeatured: -1, createdAt: -1, _id: -1 });
productSchema.index({ categorySlugs: 1, status: 1, stockStatus: 1 });
productSchema.index({ categorySlugs: 1, brand: 1, status: 1 });
productSchema.index({ categorySlugs: 1, isFeatured: -1, createdAt: -1, _id: -1 });
productSchema.index({ categorySlugs: 1, status: 1, visibility: 1, isFeatured: -1, createdAt: -1, _id: -1 });
productSchema.index({ categorySlugs: 1, basePrice: 1, _id: -1 });
productSchema.index({ categorySlugs: 1, basePrice: -1, _id: -1 });
productSchema.index({ brand: 1, status: 1, stockStatus: 1 });
productSchema.index({ "variants.attributes.color": 1, "variants.stock": 1 });
productSchema.index({ "variants.attributes.size": 1, "variants.stock": 1 });

// Prevent Mongoose from re-compiling the model during Next.js hot reloads (unless schema gained new paths)
if (
  mongoose.models.Product &&
  (!mongoose.models.Product.schema.path("googleProductCategory") ||
    !mongoose.models.Product.schema.path("hiddenCategorySlugs") ||
    !mongoose.models.Product.schema.path("categoryIds") ||
    !mongoose.models.Product.schema.path("edgistifySku") ||
    !mongoose.models.Product.schema.path("previousSkus"))
) {
  delete (mongoose.models as any).Product;
}
export const ProductModel = mongoose.models.Product || mongoose.model<IProduct>("Product", productSchema);
