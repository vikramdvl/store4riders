"use client";

import { memo, useState, useEffect } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import { formatPrice, resolveOrderQuantityBounds } from "@store4riders/shared-utils";
import { ShoppingCart, Check, Star, ShieldCheck } from "lucide-react";
import { useCartStore } from "@/stores/useCartStore";
import { useAuthStore } from "@/stores/useAuthStore";

import { toast } from "sonner";
import { apiClient } from "@/core/api/client";
import { useQueryClient } from "@tanstack/react-query";
import { useWishlist } from "@/core/hooks/useWishlist";

import { parseColorToBackground } from "@/core/utils/colorSwatchHelper";
import { QuickAddModal } from "@/modules/catalog/components/QuickAddModal";
import { getProductThumbnailUrl, getPreferredInStockColor, getProductCandidateImages } from "@/core/utils/mediaUrlHelper";

interface ProductCardProps {
  product: any;
  showBuyNow?: boolean;
  priority?: boolean;
}

const ProductCard = ({ product, showBuyNow = false, priority = false }: ProductCardProps) => {
  const router = useRouter();
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const addItem = useCartStore((state) => state.addItem);
  const [isAdded, setIsAdded] = useState(false);
  const [isQuickAddOpen, setIsQuickAddOpen] = useState(false);
  const [isWishlisted, setIsWishlisted] = useState(false);
  const queryClient = useQueryClient();
  const { data: wishlistIds = [] } = useWishlist();
  const productId = product.id || product._id;

  useEffect(() => {
    setIsWishlisted(wishlistIds.includes(productId));
  }, [wishlistIds, productId]);

  const handleAddToCart = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    // If product has options/variants, ask size and colour via QuickAddModal
    if (
      product.productType === "configurable" ||
      (product.variants && product.variants.length > 0) ||
      (product.colors && product.colors.length > 0) ||
      ((product as any).sizes && (product as any).sizes.length > 0) ||
      (product as any).configurableVariations
    ) {
      setIsQuickAddOpen(true);
      return;
    }

    const bounds = resolveOrderQuantityBounds({
      stock: typeof product.qty === "number" ? product.qty : (product.stockStatus === 0 ? 0 : null),
      minCartQty: product.minCartQty,
      maxCartQty: product.maxCartQty,
      allowBackorders: Boolean(product.allowBackorders),
    });
    if (bounds.maxQty !== null && bounds.maxQty <= 0) {
      toast.error("This product is currently out of stock");
      return;
    }

    addItem({
      id: crypto.randomUUID(),
      productId: product.id || product._id,
      quantity: bounds.minQty,
      product: product,
    });

    setIsAdded(true);
    setTimeout(() => {
      setIsAdded(false);
    }, 1500);
  };

  const searchParams = useSearchParams();
  const activeColorParam = searchParams?.get("colour") || searchParams?.get("color");
  const explicitColor = activeColorParam 
    ? activeColorParam.split(",")[0]?.trim() 
    : undefined;
  const activeSizeParam = searchParams?.get("size");
  const filterSizes = activeSizeParam
    ? activeSizeParam.split(",").map((s) => s.trim()).filter(Boolean)
    : [];
  const singleFilterSize = filterSizes.length === 1 ? filterSizes[0] : undefined;
  const preferredColor = explicitColor || getPreferredInStockColor(product, singleFilterSize) || undefined;

  const buildProductHref = (colorOverride?: string) => {
    const base = `/${product.slug || product.id || product._id}`;
    if (colorOverride) {
      return `${base}?color=${encodeURIComponent(colorOverride)}`;
    }
    return base;
  };

  const handleBuyNow = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    if (
      product.productType === "configurable" ||
      (product.variants && product.variants.length > 0) ||
      (product.colors && product.colors.length > 0) ||
      ((product as any).sizes && (product as any).sizes.length > 0)
    ) {
      router.push(product.slug ? buildProductHref() : `/products/${product.id || product._id}`);
      return;
    }

    const bounds = resolveOrderQuantityBounds({
      stock: typeof product.qty === "number" ? product.qty : (product.stockStatus === 0 ? 0 : null),
      minCartQty: product.minCartQty,
      maxCartQty: product.maxCartQty,
      allowBackorders: Boolean(product.allowBackorders),
    });
    if (bounds.maxQty !== null && bounds.maxQty <= 0) {
      toast.error("This product is currently out of stock");
      return;
    }

    addItem({
      id: crypto.randomUUID(),
      productId: product.id || product._id,
      quantity: bounds.minQty,
      product: product,
    });

    router.push("/checkout");
  };

  const imageUrl = getProductThumbnailUrl(product, explicitColor);

  const FALLBACK_IMAGE = "/no-image.svg";
  const [imgSrc, setImgSrc] = useState(imageUrl);
  const triedUrlsRef = useState<Set<string>>(() => new Set())[0];

  // Update image if URL changes (e.g. filter changes)
  useEffect(() => {
    setImgSrc(imageUrl);
    triedUrlsRef.clear();
  }, [imageUrl, triedUrlsRef]);

  const handleImageError = () => {
    if (imgSrc) {
      triedUrlsRef.add(imgSrc);
    }
    const candidates = getProductCandidateImages(product);
    const nextCandidate = candidates.find((u) => u && !triedUrlsRef.has(u));
    if (nextCandidate) {
      setImgSrc(nextCandidate);
      return;
    }
    setImgSrc(FALLBACK_IMAGE);
  };

  const basePrice = product.basePrice || product.price || 0;
  const specialPrice = product.specialPrice || 0;
  const price = (specialPrice > 0 && specialPrice < basePrice) ? specialPrice : basePrice;
  const originalPrice = specialPrice > 0 && specialPrice < basePrice ? basePrice : Math.round(price * 1.25);

  // Extract unique colors for swatches
  const colorNamesMap = new Map<string, string>();
  
  const normalizeColor = (c: string) => {
    if (!c) return "";
    return c.trim()
            .replace(/\s*\/\s*/g, "/") // Normalize "Yellow / Black" to "Yellow/Black"
            .replace(/\s+/g, " ");     // Normalize extra spaces
  };

  const addColor = (c: string) => {
    if (!c) return;
    const cleaned = normalizeColor(c);
    if (!cleaned) return;
    const key = cleaned.toLowerCase();
    if (!colorNamesMap.has(key)) {
      colorNamesMap.set(key, cleaned);
    }
  };

  if (product.variants && Array.isArray(product.variants)) {
    product.variants.forEach((v: any) => {
      if (v.attributes) {
        const attrs = v.attributes instanceof Map ? Object.fromEntries(v.attributes) : v.attributes;
        const colorKey = Object.keys(attrs).find(k => k.toLowerCase().includes('color') || k.toLowerCase().includes('colour'));
        if (colorKey && attrs[colorKey]) {
           addColor(attrs[colorKey]);
        }
      }
    });
  }
  if (colorNamesMap.size === 0 && product.configurableVariations) {
    const variants = product.configurableVariations.split("|");
    variants.forEach((variant: string) => {
      const attrs = variant.split(",");
      attrs.forEach((attr: string) => {
        const [key, value] = attr.split("=");
        if (key && value && (key.trim().toLowerCase().includes('color') || key.trim().toLowerCase().includes('colour'))) {
          addColor(value);
        }
      });
    });
  }
  if (colorNamesMap.size === 0 && product.colorImages) {
    Object.keys(product.colorImages).forEach(color => {
      addColor(color);
    });
  }
  if (colorNamesMap.size === 0 && product.attributes) {
     const attrs = product.attributes instanceof Map ? Object.fromEntries(product.attributes) : product.attributes;
     const colorKey = Object.keys(attrs).find(k => k.toLowerCase().includes('color') || k.toLowerCase().includes('colour'));
     if (colorKey && attrs[colorKey]) {
        addColor(attrs[colorKey]);
     }
  }

  const uniqueColors = Array.from(colorNamesMap.values()).slice(0, 4);
  const rawRating = Number(product.avgRating) || Number(product.rating) || 0;
  const hasProductRating =
    rawRating > 0 &&
    (product.reviewCount === undefined || Number(product.reviewCount) > 0);

  return (
    <Link prefetch={true} href={buildProductHref()}>
      <div
        className="group relative flex flex-col rounded-2xl bg-white shadow-sm hover:shadow-xl hover:-translate-y-1 transition-all duration-300 border border-slate-200 overflow-hidden h-full"
      >
        {/* Top Section: Image */}
        <div className="relative aspect-square w-full overflow-hidden bg-[#f4f4f4]">
          <Image
            src={imgSrc}
            alt={product.name}
            fill
            priority={priority}
            loading={priority ? "eager" : "lazy"}
            fetchPriority={priority ? "high" : "auto"}
            sizes="(max-width: 640px) 100vw, (max-width: 1280px) 50vw, 33vw"
            placeholder="blur"
            blurDataURL="data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iNDAwIiBoZWlnaHQ9IjMwMCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48cmVjdCB3aWR0aD0iMTAwJSIgaGVpZ2h0PSIxMDAlIiBmaWxsPSIjZjFmNWY5Ii8+PC9zdmc+"
            className="object-contain mix-blend-multiply group-hover:scale-105 transition-transform duration-500 ease-out will-change-transform"
            onError={handleImageError}
            unoptimized={true}
            referrerPolicy="no-referrer"
          />

          {/* Sleek Liquid Glassmorphism Rating Badge (only shown when product has reviews) */}
          {hasProductRating && (
            <div className="absolute top-2.5 left-2.5 bg-white/40 backdrop-blur-md border border-white/50 shadow-[0_4px_12px_rgba(0,0,0,0.05)] text-neutral-900 text-[10px] md:text-[11px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1 z-10 transition-transform hover:scale-105">
              <svg className="w-2.5 h-2.5 text-amber-500" fill="currentColor" viewBox="0 0 20 20">
                <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
              </svg>
              <span>{rawRating.toFixed(1)}</span>
            </div>
          )}

          {/* Wishlist Button */}
          <button
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (!isAuthenticated) {
                toast.error("Please login to save to wishlist");
                const currentPath = typeof window !== "undefined" ? window.location.pathname : "/";
                router.push(`/login?redirect=${encodeURIComponent(currentPath)}`);
                return;
              }

              const prev = isWishlisted;
              setIsWishlisted(!prev);

              apiClient.post("/wishlist/toggle", { productId })
                .then((res) => {
                  queryClient.invalidateQueries({ queryKey: ["wishlist_ids"] });
                  queryClient.invalidateQueries({ queryKey: ["wishlist"] });
                  if (res.data?.data?.added || !prev) {
                    toast.success("Saved to wishlist!");
                  } else {
                    toast.error("Removed from wishlist");
                  }
                })
                .catch((err) => {
                  setIsWishlisted(prev); // revert on error
                  if (err.response?.status === 401) {
                    toast.error("Please login to save to wishlist");
                    const currentPath = typeof window !== "undefined" ? window.location.pathname : "/";
                    router.push(`/login?redirect=${encodeURIComponent(currentPath)}`);
                  } else {
                    toast.error("Failed to update wishlist");
                  }
                });
            }}
            className={`absolute top-2.5 right-2.5 w-7 h-7 rounded-full flex items-center justify-center shadow-[0_2px_8px_rgba(0,0,0,0.08)] z-20 transition-all duration-200 active:scale-90 ${isWishlisted
                ? "bg-red-50 text-red-500 border border-red-200"
                : "bg-white/80 backdrop-blur-md text-neutral-400 hover:text-brand hover:bg-white"
              }`}
            title={isWishlisted ? "Remove from wishlist" : "Add to wishlist"}
            aria-label={isWishlisted ? "Remove from wishlist" : "Add to wishlist"}
          >
            <svg xmlns="http://www.w3.org/2000/svg" fill={isWishlisted ? "currentColor" : "none"} viewBox="0 0 24 24" strokeWidth={isWishlisted ? 0 : 2} stroke="currentColor" className="w-3.5 h-3.5">
              <path strokeLinecap="round" strokeLinejoin="round" d="M21 8.25c0-2.485-2.099-4.5-4.688-4.5-1.935 0-3.597 1.126-4.312 2.733-.715-1.607-2.377-2.733-4.313-2.733C5.1 3.75 3 5.765 3 8.25c0 7.22 9 12 9 12s9-4.78 9-12z" />
            </svg>
          </button>

          {/* Hover Overlay: Color Swatches */}
          {uniqueColors.length > 0 && (
            <div className="absolute bottom-3 left-0 right-0 flex justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-300 z-20">
              <div className="flex flex-wrap items-center gap-1.5 bg-white/95 backdrop-blur-md px-2.5 py-1.5 rounded-full shadow-[0_4px_16px_rgba(0,0,0,0.12)] border border-neutral-200/90">
                {uniqueColors.slice(0, 5).map((color) => (
                  <button
                    key={color}
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      router.push(buildProductHref(color));
                    }}
                    className="w-5 h-5 rounded-[4px] border border-black/15 shadow-2xs transition-transform hover:scale-115"
                    style={{ background: parseColorToBackground(color) }}
                    title={color}
                    aria-label={`View ${color} variant`}
                  />
                ))}
                {uniqueColors.length > 5 && (
                  <span className="text-[10px] text-neutral-700 self-center font-bold px-1.5 py-0.5 bg-neutral-100 border border-neutral-200 rounded-full">+{uniqueColors.length - 5}</span>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Bottom Section: Text Content */}
        <div className="p-3 sm:p-4 flex flex-col flex-1">
          {/* Title */}
          <h3 className="font-bold text-slate-800 text-xs sm:text-sm leading-snug line-clamp-2 group-hover:text-brand transition-colors mb-3 no-underline">
            {product.name}
          </h3>

          {/* Pricing & Action */}
          <div className="mt-auto flex items-end justify-between">
            <div className="flex flex-col">
              {price > 0 && (
                <span className="text-[10px] sm:text-xs font-semibold text-slate-400 line-through mb-0.5">
                  {formatPrice(originalPrice)}
                </span>
              )}
              <span className="text-sm sm:text-base font-black text-neutral-900 tracking-tight leading-none">
                {price > 0 ? formatPrice(price) : "Contact for Price"}
              </span>
            </div>

            {/* Add to Cart / Buy Now Action Area */}
            <div className="flex items-center gap-2">
              <button
                onClick={handleAddToCart}
                aria-label="Add to cart"
                className={`w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center shrink-0 transition-all shadow-md ${isAdded
                    ? "bg-green-500 text-white shadow-green-500/20"
                    : "bg-banner text-white hover:bg-orange-600 hover:scale-105 hover:shadow-orange-500/20 active:scale-95"
                  }`}
              >
                {isAdded ? <Check size={14} strokeWidth={3} /> : <ShoppingCart size={14} strokeWidth={2.5} />}
              </button>

              {showBuyNow && (
                <button
                  onClick={handleBuyNow}
                  className="hidden sm:inline-flex items-center justify-center h-8 sm:h-9 px-3 sm:px-4 rounded-full bg-slate-900 text-white text-[11px] sm:text-xs font-bold uppercase tracking-wider hover:bg-slate-800 transition-colors shadow-md active:scale-95 shrink-0"
                >
                  Buy Now
                </button>
              )}
            </div>
          </div>
        </div>

      </div>

      {isQuickAddOpen && (
        <QuickAddModal
          isOpen={isQuickAddOpen}
          onClose={() => setIsQuickAddOpen(false)}
          initialSelectedColor={preferredColor}
          initialSelectedSize={singleFilterSize}
          product={{
            id: product.id || product._id,
            name: product.name,
            category: typeof product.category === "string" ? product.category : product.category?.name || "",
            priceFormatted: formatPrice(price),
            imageUrl,
            rating: hasProductRating ? rawRating : 0,
            productUrl: buildProductHref(),
            rawSlug: product.slug,
            selectedFilterSize: singleFilterSize,
            rawProduct: product,
            colors: uniqueColors.map((c) => ({ name: c })),
          }}
        />
      )}
    </Link>
  );
};

export default memo(ProductCard);
