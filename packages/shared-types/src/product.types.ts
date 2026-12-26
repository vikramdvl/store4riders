import { ISpecFieldDefinition } from "./category.types";

export interface IFaq { question: string; answer: string; }
export interface ICustomSpec { label: string; value: string; }
export interface IProductImage { id: string; url: string; altText?: string; }
export interface IProductSpecification {
  key: string;
  label: string;
  value: string;
  isHighlight?: boolean;
}
export interface IProductVariant { id: string; sku: string; edgistifySku?: string; previousSkus?: string[]; price: number; specialPrice?: number; specialPriceFromDate?: Date | string | null; specialPriceToDate?: Date | string | null; stock: number; attributes: Record<string, string>; imageUrl?: string; altText?: string; weight?: number; weightUnit?: "kg" | "g" | "ml" | "L" | string; length?: number; breadth?: number; height?: number; dimensionUnit?: "cm" | "in" | "mm" | string; status?: "enabled" | "disabled"; visibility?: string; images?: IProductImage[]; hsnCode?: string; }
export interface IProduct {
  _id: string;
  name: string;
  description: string;
  faqs?: IFaq[];
  customSpecs?: ICustomSpec[];
  slug: string;
  sku: string;
  edgistifySku?: string;
  previousSkus?: string[];
  categoryId?: string; // made optional for migration
  category?: string;
  categorySlug?: string;
  subCategory?: string;
  subCategorySlug?: string;
  categoryHierarchy?: Array<{ name: string; slug: string }>;
  basePrice: number;
  specialPrice?: number | null;
  specialPriceFromDate?: Date | string | null;
  specialPriceToDate?: Date | string | null;
  weight?: number;
  weightUnit?: "kg" | "g" | "ml" | "L" | string;
  length?: number;
  breadth?: number;
  height?: number;
  dimensionUnit?: "cm" | "in" | "mm" | string;
  stockStatus?: number;
  allowBackorders?: boolean;
  productType?: string;
  taxClassName?: string;
  hsnCode?: string;
  magentoCategories?: string;
  categorySlugs?: string[];
  categoryIds?: string[];
  hiddenCategorySlugs?: string[];
  images: IProductImage[];
  colorImages?: Record<string, string>;
  colorSwatches?: Record<string, string>;
  variants: IProductVariant[];
  shortDescription?: string | null;
  metaTitle?: string | null;
  metaKeywords?: string | null;
  metaDescription?: string | null;
  googleProductCategory?: string | null;
  relatedSkus?: string[];
  upsellSkus?: string[];
  crosssellSkus?: string[];
  brand?: string;
  brandId?: string;
  brandSlug?: string;
  brandLogo?: string;
  gender?: string;
  attributes?: Record<string, string>;
  categorySpecTemplate?: ISpecFieldDefinition[];
  specifications?: IProductSpecification[];
  countryOfManufacture?: string;
  attributeSetCode?: string;
  configurableVariationLabels?: string;
  qty?: number;
  sizeChart?: string | null;
  size_chart?: string;
  mapPrice?: number | null;
  msrpPrice?: number | null;
  outOfStockQty?: number | null;
  minCartQty?: number | null;
  maxCartQty?: number | null;
  notifyOnStockBelow?: number | null;
  isFreeShipping?: boolean;
  configurableVariations?: string;
  status?: "draft" | "published" | "archived";
  visibility?: string;
  isFeatured?: boolean;
  isBestSeller?: boolean;
  tags?: string[];
  videoUrl?: string | null;
  showFeaturedBadge?: boolean | null;
  documents?: { name: string; url: string }[];
  salesCount?: number;
  avgRating?: number;
  reviewCount?: number;
  createdAt: Date;
  updatedAt: Date;
}
