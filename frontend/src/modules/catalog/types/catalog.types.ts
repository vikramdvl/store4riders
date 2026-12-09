export interface CatalogProduct {
  id: string;
  name: string;
  category: string; // The small grey text above the title (e.g. JACKET)
  priceFormatted: string; // e.g. IDR 300.000 or ₹ 300
  originalPriceFormatted?: string;
  discountBadge?: string;
  isSoldOut?: boolean;
  imageUrl: string;
  rating: number; // e.g. 4.95
  productUrl: string;
  colors?: { name: string; imageUrl?: string; background?: string }[];
  rawSlug?: string;
  selectedFilterColor?: string;
  selectedFilterSize?: string;
  isFeatured?: boolean;
  isBestSeller?: boolean;
  showFeaturedBadge?: boolean;
  rawProduct?: any;
}

export interface CatalogProps {
  products: CatalogProduct[];
  totalCount?: number;
  isLoading?: boolean;
  isFetching?: boolean;
  categoryNode?: any;
  initialAggregations?: any;
  onPrefetchPage?: (page: number) => void;
}
