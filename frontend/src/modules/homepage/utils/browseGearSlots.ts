import { IBackendProduct } from "@/core/hooks/useProducts";
import { getPreferredInStockColor, getProductThumbnailUrl } from "@/core/utils/mediaUrlHelper";
import { BrowseProductData } from "../types/homepage.types";

export interface ConfiguredBrowseSlot {
  id?: string;
  name?: string;
  priceFormatted?: string;
  imageUrl?: string;
  category?: string;
  productUrl?: string;
  rating?: number;
}

export function isPinnedBrowseSlot(slot: ConfiguredBrowseSlot | null | undefined): boolean {
  return Boolean(slot && slot.name && (slot.imageUrl || slot.productUrl));
}

export function extractPinnedBrowseExclusions(configuredItems?: ConfiguredBrowseSlot[]): {
  ids: string[];
  slugs: string[];
} {
  const list = Array.isArray(configuredItems) ? configuredItems.slice(0, 8) : [];
  const ids: string[] = [];
  const slugs: string[] = [];

  for (const slot of list) {
    if (!isPinnedBrowseSlot(slot)) continue;
    if (
      slot.id &&
      !String(slot.id).startsWith("slot-") &&
      !String(slot.id).startsWith("custom-")
    ) {
      ids.push(String(slot.id));
    }
    const cleanSlug = (slot.productUrl || "").split("?")[0].replace(/^\//, "").trim();
    if (cleanSlug && cleanSlug !== "products") {
      slugs.push(cleanSlug.toLowerCase());
    }
  }

  return { ids, slugs };
}

export function resolveBrowseProductRating(p: any): number {
  const rating = Number(p?.avgRating);
  if (!rating || rating <= 0) return 0;
  if (p?.reviewCount !== undefined && Number(p.reviewCount) <= 0) return 0;
  return Number(rating.toFixed(1));
}

export function mapBackendProductToBrowseCard(p: any, idx: number): BrowseProductData {
  let effectivePrice = p.basePrice || 0;
  if (effectivePrice === 0 && Array.isArray(p.variants) && p.variants.length > 0) {
    const vp = p.variants.map((v: any) => v.price).filter((pr: number) => pr > 0);
    if (vp.length > 0) effectivePrice = Math.min(...vp);
  }
  if (effectivePrice === 0 && p.specialPrice && p.specialPrice > 0) effectivePrice = p.specialPrice;
  const displayPrice =
    p.specialPrice && p.specialPrice > 0 && effectivePrice > 0 && p.specialPrice < effectivePrice
      ? p.specialPrice
      : effectivePrice;

  const preferredColor = getPreferredInStockColor(p);
  const imageUrl = getProductThumbnailUrl(p);
  const productUrl = preferredColor
    ? `/${p.slug || p._id}?color=${encodeURIComponent(preferredColor)}`
    : `/${p.slug || p._id}`;

  return {
    id: p._id || p.id || `grid-${idx}`,
    category: p.displayCategory || "RIDING GEAR",
    name: p.name,
    priceFormatted: `₹ ${Math.round(displayPrice)?.toLocaleString("en-IN") || "0"}`,
    imageUrl,
    rating: resolveBrowseProductRating(p),
    productUrl,
  };
}

export function mergeBrowseRidingGearSlots(params: {
  configuredItems?: ConfiguredBrowseSlot[];
  autoProducts: Array<IBackendProduct | any>;
  resolveConfiguredRating: (slot: ConfiguredBrowseSlot) => number;
}): BrowseProductData[] {
  const configuredList = Array.isArray(params.configuredItems) ? params.configuredItems : [];
  const { ids: excludedIds, slugs: excludedSlugs } = extractPinnedBrowseExclusions(configuredList);

  const availableAutoCards: BrowseProductData[] = (params.autoProducts || [])
    .map(mapBackendProductToBrowseCard)
    .filter((card) => {
      const cardSlug = (card.productUrl || "").split("?")[0].replace(/^\//, "").trim().toLowerCase();
      return (
        !excludedIds.includes(String(card.id)) &&
        (!cardSlug || !excludedSlugs.includes(cardSlug))
      );
    });

  const hasAnyConfigured = configuredList.slice(0, 8).some(isPinnedBrowseSlot);
  if (!hasAnyConfigured) {
    return availableAutoCards.slice(0, 8);
  }

  const result: BrowseProductData[] = [];
  const autoQueue = [...availableAutoCards];

  for (let idx = 0; idx < 8; idx++) {
    const configured = configuredList[idx];
    if (configured && isPinnedBrowseSlot(configured)) {
      result.push({
        id: configured.id || `custom-browse-${idx + 1}`,
        category: (configured.category || "RIDING GEAR").toUpperCase(),
        name: configured.name || "",
        priceFormatted: configured.priceFormatted || "₹ 0",
        imageUrl: configured.imageUrl || "/no-image.svg",
        rating: params.resolveConfiguredRating(configured),
        productUrl: configured.productUrl || "/products",
      });
    } else if (autoQueue.length > 0) {
      result.push(autoQueue.shift()!);
    }
  }

  return result;
}
