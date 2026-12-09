import type { ReactNode } from "react";
import { ISpecFieldDefinition, IProductSpecification, IFaq, ICustomSpec } from "@store4riders/shared-types";

export interface ProductImage {
  url: string;
  altText: string;
  detectedColor?: string;
  angle?: number;
}

export interface KitProduct {
  id: string;
  name: string;
  category: string;
  priceFormatted: string;
  imageUrl: string;
  productUrl: string;
}

export interface ReviewData {
  _id?: string;
  id?: string;
  author: string;
  city?: string;
  rating: number;
  date: string;
  text: string;
  title?: string;
  motorcycleModel?: string;
  helpfulVotes?: number;
  link?: string;
  isVerified?: boolean;
  adminReply?: string;
  repliedAt?: string;
}

export interface ColorOption {
  name: string;
  background: string;
  imageUrl?: string;
}

export interface PDPData {
  id: string;
  sku?: string;
  slug: string;
  brand?: string;
  brandSlug?: string;
  brandLogo?: string;
  productType?: string;
  category: string;
  categorySlug?: string;
  subCategory?: string;
  subCategorySlug?: string;
  categoryHierarchy?: Array<{ name: string; slug: string }>;
  name: string;
  price?: number;
  originalPrice?: number;
  rating: number;
  reviewCount: number;
  originalPriceFormatted?: string;
  discountBadge?: string;
  priceFormatted: string;
  shortDescription: string;
  fullDescription: string;
  sizeChart?: string;
  images: ProductImage[];
  colorImages?: Record<string, string>;
  colorSwatches?: Record<string, string>;
  colors: ColorOption[];
  sizes: string[];
  sizeLabel?: string;
  configurableVariationLabels?: string;
  variantsByColor?: Record<string, string[]>;
  kitProducts: KitProduct[];
  storeReviews: ReviewData[];
  productReviews: ReviewData[];
  upSellProducts: KitProduct[];
  crossSellProducts?: KitProduct[];
  rawVariants?: Array<{
    id?: string;
    _id?: string;
    sku: string;
    price: number;
    specialPrice?: number;
    stock: number;
    status?: "enabled" | "disabled";
    attributes?: Record<string, string>;
    imageUrl?: string;
  }>;
  isFreeShipping?: boolean;
  shippingFee?: number;
  taxClassName?: string;
  allowBackorders?: boolean;
  weight?: number;
  stockStatus?: number;
  qty?: number;
  minCartQty?: number;
  maxCartQty?: number;
  videoUrl?: string;
  attributes?: Record<string, string>;
  categorySpecTemplate?: ISpecFieldDefinition[];
  specifications?: IProductSpecification[];
  faqs?: IFaq[];
  customSpecs?: ICustomSpec[];
}

export interface ProductDetailProps {
  product: PDPData;
  serverFullDescription?: ReactNode;
  initialColorQuery?: string;
  initialSizeQuery?: string;
}
