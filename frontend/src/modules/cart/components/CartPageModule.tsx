"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import { useProductsBySkus } from "@/core/hooks/useProducts";
import Link from "next/link";
import CdnImage from "@/components/ui/CdnImage";
import { useRouter } from "next/navigation";
import { useCartStore } from "@/stores/useCartStore";
import { useAuthStore } from "@/stores/useAuthStore";
import { formatPrice, resolveOrderQuantityBounds, resolveCartItemUnitPrice, resolveActiveSpecialPrice, buildCouponItemsPayload, formatCouponScopeLabel, checkCouponCartScopeEligibility } from "@store4riders/shared-utils";
import TopBanner from "@/modules/homepage/components/TopBanner";
import Navbar from "@/modules/homepage/components/Navbar";
import Footer from "@/modules/homepage/components/Footer";
import { Breadcrumb } from "@/components/ui/Breadcrumb";
import { TrashIcon, PlusIcon, MinusIcon, XMarkIcon, CheckCircleIcon } from "@heroicons/react/24/outline";
import { ShoppingBag, Tag } from "lucide-react";
import { usePublicCoupons, useValidateCoupon } from "@/core/hooks/useCoupons";
import { ICoupon } from "@store4riders/shared-types";
import { toast } from "sonner";
import { CartItemImage } from "@/components/ui/CartItemImage";

const FALLBACK_IMAGE = "/no-image.svg";

interface AppliedCouponState {
  code: string;
  discountAmount: number;
}

export const CartPageModule = () => {
  const router = useRouter();
  const { isAuthenticated, user } = useAuthStore();
  const { items, removeItem, updateQuantity, addItem, isLoaded } = useCartStore();

  // Extract Cross-Sell SKUs configured on products currently in the cart
  const crosssellSkus = useMemo(() => {
    const rawSkus = items.flatMap((i) => i.product?.crosssellSkus || []);
    const inCartSkus = new Set(items.map((i) => i.product?.sku || (i as any).sku));
    return Array.from(new Set(rawSkus)).filter((sku) => Boolean(sku) && !inCartSkus.has(sku)).slice(0, 4);
  }, [items]);

  const { data: crosssellProducts } = useProductsBySkus(crosssellSkus);

  const cartSkus = useMemo(() => {
    const skus = items
      .flatMap((i) => [i.product?.sku, (i as any).sku, i.variantId, i.productId])
      .filter((s): s is string => typeof s === "string" && s.trim().length > 0);
    return Array.from(new Set(skus));
  }, [items]);
  const { data: liveCartProducts = [] } = useProductsBySkus(cartSkus, { inStockOnly: false });

  const liveProductMap = useMemo(() => {
    const map = new Map<string, any>();
    for (const p of liveCartProducts) {
      if (p._id) map.set(String(p._id), p);
      if (p.sku) map.set(String(p.sku), p);
      if (Array.isArray(p.variants)) {
        for (const v of p.variants) {
          if (v?.sku) map.set(String(v.sku), p);
          if (v?.id) map.set(String(v.id), p);
        }
      }
    }
    return map;
  }, [liveCartProducts]);

  const getItemLiveStockState = (item: any) => {
    const liveProd =
      liveProductMap.get(String(item.productId)) ||
      (item.product?.sku ? liveProductMap.get(String(item.product.sku)) : undefined) ||
      (item.sku ? liveProductMap.get(String(item.sku)) : undefined) ||
      (item.variantId ? liveProductMap.get(String(item.variantId)) : undefined);
    if (!liveProd) {
      return { liveProd: undefined as any, matchedVariant: undefined as any, liveStock: undefined as number | undefined, isOutOfStock: false, hasInsufficientStock: false, allowBackorders: Boolean(item.product?.allowBackorders) };
    }
    const allowBackorders = Boolean(liveProd.allowBackorders);
    const normVariant = item.variantId ? String(item.variantId).trim().toLowerCase() : "";
    const matchedVariant = normVariant
      ? liveProd.variants?.find(
          (v: any) =>
            String(v.id || "").trim().toLowerCase() === normVariant ||
            String(v.sku || "").trim().toLowerCase() === normVariant
        )
      : undefined;
    const liveStock = matchedVariant
      ? Number(matchedVariant.stock)
      : typeof (liveProd as any).qty === "number"
        ? Number((liveProd as any).qty)
        : liveProd.stockStatus === 0
          ? 0
          : undefined;
    const isOutOfStock =
      !allowBackorders &&
      (liveProd.stockStatus === 0 || (typeof liveStock === "number" && liveStock <= 0));
    const hasInsufficientStock =
      !allowBackorders && !isOutOfStock && typeof liveStock === "number" && item.quantity > liveStock;
    return { liveProd, matchedVariant, liveStock, isOutOfStock, hasInsufficientStock, allowBackorders };
  };

  const resolveLiveItemPrices = (item: any) => {
    const { liveProd, matchedVariant } = getItemLiveStockState(item);
    const storedPrice = resolveCartItemUnitPrice(item);
    const p = (item.product || {}) as any;

    const parentDates = liveProd
      ? {
          specialPriceFromDate: liveProd.specialPriceFromDate,
          specialPriceToDate: liveProd.specialPriceToDate,
        }
      : undefined;

    let unitPrice = storedPrice;
    if (matchedVariant) {
      const vPrice = Number(matchedVariant.price || 0);
      const vSpecial = resolveActiveSpecialPrice(
        {
          basePrice: vPrice,
          specialPrice: matchedVariant.specialPrice,
          specialPriceFromDate: matchedVariant.specialPriceFromDate,
          specialPriceToDate: matchedVariant.specialPriceToDate,
        },
        undefined,
        parentDates
      );
      if (vSpecial !== undefined) {
        unitPrice = vSpecial;
      } else if (vPrice > 0) {
        unitPrice = vPrice;
      }
    } else if (liveProd) {
      const pBase = Number(liveProd.basePrice || 0);
      const pSpecial = resolveActiveSpecialPrice({
        basePrice: pBase,
        specialPrice: liveProd.specialPrice,
        ...parentDates,
      });
      if (pSpecial !== undefined) {
        unitPrice = pSpecial;
      } else if (pBase > 0) {
        unitPrice = pBase;
      }
    }

    const candidateOriginal = Number(
      matchedVariant?.price || liveProd?.basePrice || p.basePrice || item.originalPrice || 0
    );
    const originalPrice = candidateOriginal > unitPrice ? candidateOriginal : unitPrice;
    return { unitPrice, originalPrice };
  };

  const hasCartStockIssues = useMemo(
    () => items.some((it) => {
      const st = getItemLiveStockState(it);
      return st.isOutOfStock || st.hasInsufficientStock;
    }),
    [items, liveProductMap]
  );
  const { data: publicCoupons = [], isLoading: isCouponsLoading, refetch: refetchPublicCoupons } = usePublicCoupons();
  const validateCouponMutation = useValidateCoupon();

  const [mounted, setMounted] = useState(false);
  const [showPromoBanner, setShowPromoBanner] = useState(true);
  const [isPromoModalOpen, setIsPromoModalOpen] = useState(false);
  const [manualCodeInput, setManualCodeInput] = useState("");
  const [applyingCouponSource, setApplyingCouponSource] = useState<string | null>(null);
  const [appliedCoupon, setAppliedCoupon] = useState<AppliedCouponState | null>(null);
  const [isRevalidatingCoupon, setIsRevalidatingCoupon] = useState(false);
  const [hasCheckedSavedCoupon, setHasCheckedSavedCoupon] = useState(false);

  useEffect(() => {
    if (isPromoModalOpen) {
      refetchPublicCoupons();
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [isPromoModalOpen, refetchPublicCoupons]);

  useEffect(() => {
    if (!isPromoModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsPromoModalOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isPromoModalOpen]);
  const [orderNotes, setOrderNotes] = useState<Record<string, string>>({});
  const [expandedNotes, setExpandedNotes] = useState<Record<string, boolean>>({});
  const [isNavigating, setIsNavigating] = useState(false);

  const handleProceedToCheckout = () => {
    setIsNavigating(true);
    router.push("/checkout");
  };

  useEffect(() => {
    setMounted(true);
    const resetNavOnReturn = () => {
      setIsNavigating(false);
    };
    window.addEventListener("pageshow", resetNavOnReturn);
    return () => {
      window.removeEventListener("pageshow", resetNavOnReturn);
    };
  }, []);

  const { subtotal, mrpTotal, saleSavings } = useMemo(() => {
    let subSum = 0;
    let mrpSum = 0;
    let saleSum = 0;
    for (const item of items) {
      const { unitPrice, originalPrice } = resolveLiveItemPrices(item);
      subSum += unitPrice * item.quantity;
      mrpSum += originalPrice * item.quantity;
      saleSum += Math.max(0, originalPrice - unitPrice) * item.quantity;
    }
    return { subtotal: subSum, mrpTotal: mrpSum, saleSavings: saleSum };
  }, [items, liveProductMap]);

  // Restore applied coupon from localStorage immediately to prevent promo banner flash while re-validating
  const hasRestoredCouponRef = useRef(false);
  const couponValidationSeqRef = useRef(0);
  useEffect(() => {
    if (!mounted || !isLoaded) return;
    if (!isAuthenticated) {
      setHasCheckedSavedCoupon(true);
      return;
    }
    if (hasRestoredCouponRef.current) {
      setHasCheckedSavedCoupon(true);
      return;
    }

    try {
      const saved = localStorage.getItem("s4r_checkout_coupon");
      if (saved && items.length > 0 && subtotal > 0) {
        const parsed = JSON.parse(saved);
        const code = typeof parsed === "string" ? parsed : parsed?.code;
        const cachedDiscount =
          typeof parsed === "object" && parsed !== null && Number.isFinite(Number(parsed.discountAmount))
            ? Number(parsed.discountAmount)
            : 0;
        if (code) {
          hasRestoredCouponRef.current = true;
          prevSubtotalRef.current = subtotal;
          const reqSeq = ++couponValidationSeqRef.current;
          setAppliedCoupon({
            code: String(code).trim().toUpperCase(),
            discountAmount: cachedDiscount,
          });
          setIsRevalidatingCoupon(true);
          setHasCheckedSavedCoupon(true);

          const itemsPayload = items.map((it) => ({
            productId: it.productId,
            variantId: it.variantId || null,
            quantity: it.quantity,
          }));
          validateCouponMutation
            .mutateAsync({
              code: String(code).trim().toUpperCase(),
              items: itemsPayload,
              cartTotal: subtotal,
            })
            .then((res) => {
              if (reqSeq !== couponValidationSeqRef.current) return;
              setAppliedCoupon({
                code: res.code,
                discountAmount: res.discountAmount,
              });
              localStorage.setItem(
                "s4r_checkout_coupon",
                JSON.stringify({ code: res.code, discountAmount: res.discountAmount })
              );
            })
            .catch(() => {
              if (reqSeq !== couponValidationSeqRef.current) return;
              setAppliedCoupon(null);
              localStorage.removeItem("s4r_checkout_coupon");
            })
            .finally(() => {
              if (reqSeq === couponValidationSeqRef.current) {
                setIsRevalidatingCoupon(false);
              }
            });
          return;
        }
      }
    } catch {}
    setHasCheckedSavedCoupon(true);
  }, [mounted, isLoaded, isAuthenticated, items, subtotal]);

  // Re-validate coupon if cart subtotal or items change (guarded by request sequence so spinner never sticks)
  const prevSubtotalRef = useRef(subtotal);
  useEffect(() => {
    if (prevSubtotalRef.current === subtotal) return;
    prevSubtotalRef.current = subtotal;

    if (!appliedCoupon) {
      setIsRevalidatingCoupon(false);
      return;
    }

    if (items.length === 0 || subtotal <= 0) {
      couponValidationSeqRef.current++;
      setAppliedCoupon(null);
      setIsRevalidatingCoupon(false);
      localStorage.removeItem("s4r_checkout_coupon");
      return;
    }

    const reqSeq = ++couponValidationSeqRef.current;
    setIsRevalidatingCoupon(true);

    const itemsPayload = items.map((it) => ({
      productId: it.productId,
      variantId: it.variantId || null,
      quantity: it.quantity,
    }));

    validateCouponMutation
      .mutateAsync({
        code: appliedCoupon.code,
        items: itemsPayload,
        cartTotal: subtotal,
      })
      .then((res) => {
        if (reqSeq !== couponValidationSeqRef.current) return;
        setAppliedCoupon({
          code: res.code,
          discountAmount: res.discountAmount,
        });
        localStorage.setItem(
          "s4r_checkout_coupon",
          JSON.stringify({ code: res.code, discountAmount: res.discountAmount })
        );
      })
      .catch(() => {
        if (reqSeq !== couponValidationSeqRef.current) return;
        setAppliedCoupon(null);
        localStorage.removeItem("s4r_checkout_coupon");
        toast.info("Cart updated. Promo code was removed as conditions changed.");
      })
      .finally(() => {
        if (reqSeq === couponValidationSeqRef.current) {
          setIsRevalidatingCoupon(false);
        }
      });
  }, [subtotal, appliedCoupon, items]);

  if (!mounted || !isLoaded) {
    return (
      <div className="w-full min-h-screen bg-white flex flex-col font-sans">
        <TopBanner message="Helmets, jackets, gloves: 100% genuine, EMI and COD available." />
        <div className="bg-[#161616] border-b border-[#2a2a2a]">
          <Navbar logoText="Store4Riders" theme="dark-solid" />
        </div>
        <div className="max-w-[1400px] w-full mx-auto px-4 md:px-8 py-16 animate-pulse">
          <div className="h-12 w-48 bg-neutral-100 rounded mb-10" />
          <div className="h-64 bg-neutral-50 rounded" />
        </div>
      </div>
    );
  }

  const discount = appliedCoupon ? appliedCoupon.discountAmount : 0;
  const total = Math.max(0, subtotal - discount);

  const handleApplyCouponCode = async (rawCode: string, source: "manual" | "list" = "list") => {
    if (!isAuthenticated) {
      toast.error("Please sign in or create an account to use promo coupons");
      router.push("/login?redirect=/cart");
      return;
    }
    const code = rawCode.trim().toUpperCase();
    if (!code) {
      toast.error("Please enter a valid coupon code");
      return;
    }
    const itemsPayload = buildCouponItemsPayload(items);
    const trackingKey = source === "manual" ? "__MANUAL__" : code;
    setApplyingCouponSource(trackingKey);
    try {
      const res = await validateCouponMutation.mutateAsync({
        code,
        items: itemsPayload,
        cartTotal: subtotal,
      });
      setAppliedCoupon({
        code: res.code,
        discountAmount: res.discountAmount,
      });
      localStorage.setItem("s4r_checkout_coupon", JSON.stringify({ code: res.code, discountAmount: res.discountAmount }));
      setIsPromoModalOpen(false);
      setManualCodeInput("");
      toast.success(res.message || `Coupon "${res.code}" applied!`);
    } catch (err: any) {
      toast.error(err?.response?.data?.error || err?.response?.data?.message || "Invalid or ineligible promo code for your cart items");
    } finally {
      setApplyingCouponSource(null);
    }
  };

  const handleRemoveCoupon = () => {
    setAppliedCoupon(null);
    localStorage.removeItem("s4r_checkout_coupon");
    toast.info("Voucher removed");
  };

  const handleNoteChange = (itemKey: string, val: string) => {
    setOrderNotes((prev) => ({ ...prev, [itemKey]: val }));
  };

  const toggleNoteExpanded = (itemKey: string) => {
    setExpandedNotes((prev) => ({ ...prev, [itemKey]: !prev[itemKey] }));
  };

  return (
    <div className="w-full min-h-screen bg-white flex flex-col font-sans relative">
      {/* 1. Header Global Area */}
      <TopBanner message="Helmets, jackets, gloves: 100% genuine, EMI and COD available." />
      <div className="bg-[#161616] border-b border-[#2a2a2a] relative z-40">
        <Navbar logoText="Store4Riders" theme="dark-solid" />
      </div>

      {/* Breadcrumb Navigation matching URL /cart */}
      <Breadcrumb items={[{ label: "HOME", href: "/" }, { label: "CART" }]} />

      {/* 2. Main Content Area */}
      <main className="max-w-[1400px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 md:py-10 flex-1">
        {items.length === 0 ? (
          /* Empty Cart State */
          <div className="py-16 md:py-24 text-center max-w-lg mx-auto flex flex-col items-center">
            <div className="w-20 h-20 rounded-full bg-neutral-100 flex items-center justify-center text-neutral-400 mb-6">
              <ShoppingBag className="w-9 h-9" />
            </div>
            <h2 className="font-sans font-extrabold text-2xl md:text-3xl text-neutral-900 mb-3 uppercase tracking-wide">
              Your Cart is Empty
            </h2>
            <p className="text-sm text-neutral-500 mb-8 leading-relaxed">
              Looks like you haven't added any riding gear to your bag yet. Explore our collection of premium motorcycle helmets, jackets, and accessories.
            </p>
            <Link
              href="/products"
              className="bg-banner hover:bg-orange-600 text-white px-8 py-3.5 rounded-sm text-xs font-bold tracking-widest uppercase transition-all shadow-md"
            >
              CONTINUE SHOPPING
            </Link>
          </div>
        ) : (
          /* Two Column Cart Layout */
          <div className="flex flex-col lg:flex-row gap-10 lg:gap-16 items-start">
            {/* Left Column: Cart Items List */}
            <div className="w-full lg:w-[62%] flex flex-col divide-y divide-neutral-200 pb-28 lg:pb-0">
              {items.map((item, idx) => {
                const product = item.product || {};
                const name = product.name || "Riding Gear";
                const { unitPrice: price, originalPrice } = resolveLiveItemPrices(item);
                const hasDiscount = originalPrice > price && price > 0;
                const discountPercent = hasDiscount
                  ? Math.round(((originalPrice - price) / originalPrice) * 100)
                  : 0;

                const isRealOption = (v?: string) =>
                  Boolean(v && !["standard", "default", "none", "n/a", "na", "-", "--"].includes(v.trim().toLowerCase()));
                const selectedColor = isRealOption(product.selectedColor) ? product.selectedColor : "";
                const selectedSize = isRealOption(product.selectedSize) ? product.selectedSize : "";
                const itemKey = `${item.productId}-${item.variantId || idx}`;
                const isNoteOpen = expandedNotes[itemKey] !== false;
                const prodMeta = item.product as any;
                const stockState = getItemLiveStockState(item);
                const effectiveMaxStock =
                  typeof stockState.liveStock === "number" ? stockState.liveStock : prodMeta?.maxStock;
                const bounds = resolveOrderQuantityBounds({
                  stock: effectiveMaxStock,
                  minCartQty: prodMeta?.minCartQty,
                  maxCartQty: prodMeta?.maxCartQty,
                  allowBackorders: stockState.allowBackorders,
                });
                const atMinLimit = bounds.minQty > 1 && item.quantity <= bounds.minQty;

                const liveVariantImg =
                  stockState.matchedVariant?.imageUrl ||
                  stockState.matchedVariant?.images?.[0]?.url ||
                  (() => {
                    if (!selectedColor || !stockState.liveProd?.colorImages) return undefined;
                    const cMap =
                      stockState.liveProd.colorImages instanceof Map
                        ? Object.fromEntries(stockState.liveProd.colorImages)
                        : stockState.liveProd.colorImages;
                    const matchKey = Object.keys(cMap).find(
                      (k) => k.trim().toLowerCase() === selectedColor.trim().toLowerCase()
                    );
                    return matchKey ? cMap[matchKey] : undefined;
                  })();
                const cartImageItem = liveVariantImg
                  ? { ...item, image: liveVariantImg }
                  : stockState.liveProd
                    ? {
                        ...item,
                        product: {
                          ...product,
                          variants: stockState.liveProd.variants || (product as any).variants,
                          colorImages: stockState.liveProd.colorImages || (product as any).colorImages,
                        },
                      }
                    : item;

                return (
                  <div key={itemKey} className="py-6 first:pt-0 last:pb-0 flex flex-col gap-3">
                    {/* Item row */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 md:gap-6">
                      {/* Image & Title Info */}
                      <div className="flex items-center gap-4 md:gap-6 flex-1">
                        <Link
                          href={product.slug ? `/${product.slug}` : "/products"}
                          className="relative w-24 h-24 sm:w-28 sm:h-28 md:w-32 md:h-32 bg-neutral-100 rounded-sm overflow-hidden shrink-0 border border-neutral-200"
                        >
                          <CartItemImage
                            item={cartImageItem}
                            alt={name}
                            className="object-contain p-2 hover:scale-105 transition-transform duration-500"
                            sizes="(max-width: 640px) 96px, 128px"
                          />
                        </Link>

                        <div className="flex flex-col gap-1.5 flex-1 min-w-0">
                          <Link
                            href={product.slug ? `/${product.slug}` : "/products"}
                            className="font-sans font-bold text-sm sm:text-base text-neutral-900 uppercase hover:text-brand transition-colors line-clamp-2 no-underline"
                          >
                            {name}
                          </Link>

                          {(selectedColor || selectedSize) && (
                            <div className="flex items-center flex-wrap gap-x-2 gap-y-1 text-[11px] font-semibold text-neutral-400 uppercase tracking-wider">
                              {selectedColor && <span>Color: {selectedColor}</span>}
                              {selectedColor && selectedSize && <span>•</span>}
                              {selectedSize && <span>Size: {selectedSize}</span>}
                            </div>
                          )}

                          {stockState.isOutOfStock && (
                            <span className="inline-flex items-center w-fit px-2 py-0.5 rounded-xs text-[11px] font-bold uppercase tracking-wide bg-red-50 text-red-700 border border-red-200">
                              Out of Stock — Remove to continue
                            </span>
                          )}
                          {stockState.hasInsufficientStock && typeof stockState.liveStock === "number" && (
                            <span className="inline-flex items-center w-fit px-2 py-0.5 rounded-xs text-[11px] font-bold uppercase tracking-wide bg-amber-50 text-amber-800 border border-amber-200">
                              Only {stockState.liveStock} left in stock
                            </span>
                          )}

                          <div className="flex items-center gap-2 mt-0.5">
                            {hasDiscount && (
                              <>
                                <span className="text-xs text-neutral-400 line-through">
                                  {formatPrice(originalPrice * (item.quantity || 1))}
                                </span>
                                {discountPercent > 0 && (
                                  <span className="bg-[#DC2626] text-white text-[9px] font-bold px-1.5 py-0.5 rounded-xs">
                                    {discountPercent}% OFF
                                  </span>
                                )}
                              </>
                            )}
                            <div className="flex items-baseline gap-1.5">
                              <span className="text-sm md:text-base font-bold text-neutral-900">
                                {formatPrice(price * (item.quantity || 1))}
                              </span>
                              {(item.quantity || 1) > 1 && (
                                <span className="text-xs text-neutral-500 font-normal">
                                  ({formatPrice(price)} × {item.quantity})
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="mt-2 flex flex-wrap items-center gap-2.5">
                            <div className="inline-flex items-center border border-neutral-300 rounded-sm w-fit bg-white">
                              <button
                                onClick={() => {
                                  if (atMinLimit) {
                                    toast.info(`Minimum ${bounds.minQty} units per order (use Remove to delete)`);
                                    return;
                                  }
                                  updateQuantity(item.productId, item.quantity - 1, item.variantId);
                                }}
                                aria-disabled={atMinLimit}
                                title={atMinLimit ? `Minimum ${bounds.minQty} per order` : "Decrease quantity"}
                                aria-label="Decrease quantity"
                                className={`w-7 h-7 md:w-8 md:h-8 flex items-center justify-center text-neutral-600 hover:bg-neutral-100 transition-colors ${
                                  atMinLimit ? "opacity-40 cursor-not-allowed" : ""
                                }`}
                              >
                                <MinusIcon className="w-3 h-3 stroke-[2]" />
                              </button>
                              <span className="w-8 md:w-10 text-center text-xs md:text-sm font-bold text-neutral-900 select-none">
                                {item.quantity}
                              </span>
                              <button
                                onClick={() => {
                                  if (bounds.maxQty !== null && item.quantity >= bounds.maxQty) {
                                    const isOrderLimitCap =
                                      bounds.configuredMaxQty !== null &&
                                      (typeof prodMeta?.maxStock !== "number" || bounds.configuredMaxQty <= prodMeta.maxStock);
                                    toast.info(
                                      isOrderLimitCap
                                        ? `Maximum ${bounds.maxQty} unit${bounds.maxQty === 1 ? "" : "s"} allowed per order`
                                        : `Maximum available stock (${bounds.maxQty}) reached`
                                    );
                                    return;
                                  }
                                  updateQuantity(item.productId, item.quantity + 1, item.variantId);
                                }}
                                aria-disabled={bounds.maxQty !== null && item.quantity >= bounds.maxQty}
                                aria-label="Increase quantity"
                                className={`w-7 h-7 md:w-8 md:h-8 flex items-center justify-center text-neutral-600 hover:bg-neutral-100 transition-colors ${
                                  bounds.maxQty !== null && item.quantity >= bounds.maxQty ? "opacity-40 cursor-not-allowed" : ""
                                }`}
                              >
                                <PlusIcon className="w-3 h-3 stroke-[2]" />
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="flex sm:flex-col items-end sm:items-center justify-end pl-2 sm:pl-4">
                        <button
                          onClick={() => removeItem(item.productId, item.variantId, item.id || (item as any)._id)}
                          aria-label="Remove item"
                          className="text-neutral-400 hover:text-red-600 transition-colors flex items-center gap-1 text-xs md:text-sm font-medium underline underline-offset-4 group"
                        >
                          <TrashIcon className="w-4 h-4 stroke-[1.5] group-hover:scale-110 transition-transform" />
                          <span>Delete</span>
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-col gap-1 w-full">
                      {isNoteOpen ? (
                        <>
                          <label htmlFor={`note-${itemKey}`} className="text-xs text-neutral-500 font-medium">
                            Notes:
                          </label>
                          <input
                            id={`note-${itemKey}`}
                            type="text"
                            placeholder="Eg: Please double check before packing."
                            value={orderNotes[itemKey] || ""}
                            onChange={(e) => handleNoteChange(itemKey, e.target.value)}
                            className="w-full text-xs text-neutral-800 placeholder:text-neutral-400 border border-neutral-300 rounded-sm px-3.5 py-2.5 focus:outline-none focus:border-neutral-900 bg-white"
                          />
                        </>
                      ) : (
                        <button
                          onClick={() => toggleNoteExpanded(itemKey)}
                          className="text-xs text-neutral-500 underline text-left hover:text-neutral-900 w-fit"
                        >
                          Notes
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}

              {/* Cross-Sell Recommendations ("Frequently Added Together") */}
              {crosssellProducts && crosssellProducts.length > 0 && (
                <div className="mt-8 pt-6 border-t border-neutral-200">
                  <h3 className="font-sans font-bold text-sm md:text-base text-neutral-900 uppercase tracking-wider mb-3">
                    Frequently Added Together
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {crosssellProducts.map((rec) => {
                      const price = resolveActiveSpecialPrice(rec) ?? rec.basePrice ?? 0;
                      const img = rec.images?.[0]?.url || FALLBACK_IMAGE;
                      return (
                        <div
                          key={rec._id}
                          className="flex items-center gap-3 p-3 bg-neutral-50 border border-neutral-200 rounded-sm hover:border-neutral-300 transition-colors"
                        >
                          <div className="relative w-14 h-14 bg-white rounded-xs border border-neutral-100 flex-shrink-0 overflow-hidden">
                            <CdnImage src={img} alt={rec.name} fill sizes="56px" className="object-contain" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <Link
                              href={`/${rec.slug}`}
                              className="font-bold text-xs text-neutral-900 line-clamp-1 hover:text-brand transition-colors no-underline"
                            >
                              {rec.name}
                            </Link>
                            <p className="text-xs font-bold text-neutral-900 mt-0.5">{formatPrice(price)}</p>
                            <button
                              type="button"
                              onClick={() => {
                                if (rec.productType === "configurable" || (rec.variants && rec.variants.length > 0)) {
                                  router.push(`/${rec.slug}`);
                                  return;
                                }
                                addItem({
                                  id: rec._id,
                                  productId: rec._id,
                                  quantity: 1,
                                  product: rec,
                                });
                                toast.success(`Added ${rec.name} to cart`);
                              }}
                              className="mt-1 text-[11px] font-bold text-banner hover:underline cursor-pointer"
                            >
                              + Add to Cart
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Right Column: Shopping Info Summary */}
            <div className="w-full lg:w-[38%] lg:sticky lg:top-24 bg-white z-20">
              <div className="flex flex-col">
                <h2 className="hidden lg:block font-sans font-bold text-xl sm:text-2xl text-neutral-900 tracking-tight uppercase mb-6">
                  SHOPPING INFO
                </h2>

                {/* Promo Banner on Desktop (only for authenticated users after saved coupon check if promo available) */}
                {hasCheckedSavedCoupon && isAuthenticated && !appliedCoupon && showPromoBanner && publicCoupons.length > 0 && (
                  <div className="hidden lg:flex bg-banner text-white px-4 py-3 rounded-sm text-xs font-semibold items-center justify-between shadow-sm mb-6 animate-in fade-in duration-300">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span>Hooray! You have {publicCoupons.length} promo code{publicCoupons.length > 1 ? "s" : ""} available!</span>
                      <button
                        onClick={() => setIsPromoModalOpen(true)}
                        className="underline font-bold hover:text-white/85 cursor-pointer ml-1"
                      >
                        View offers
                      </button>
                    </div>
                    <button
                      onClick={() => setShowPromoBanner(false)}
                      aria-label="Close banner"
                      className="text-white/80 hover:text-white ml-2 p-0.5"
                    >
                      <XMarkIcon className="w-4 h-4 stroke-[2]" />
                    </button>
                  </div>
                )}

                {/* Fixed Bottom Bar on Mobile & Standard Sidebar on Desktop */}
                <div className="fixed bottom-0 left-0 right-0 w-full bg-white rounded-t-2xl border-t border-neutral-200/80 px-4 pt-3.5 pb-4 shadow-[0_-10px_25px_-5px_rgba(0,0,0,0.12)] z-[60] lg:relative lg:rounded-none lg:border-t-0 lg:p-0 lg:pb-0 lg:shadow-none lg:z-auto lg:bg-transparent">
                  {/* Cost Breakdown */}
                  <div className="flex flex-col gap-2 lg:gap-3.5 pb-3 lg:py-4 border-b lg:border-t border-neutral-200">
                    {saleSavings > 0 && (
                      <>
                        <div className="flex items-center justify-between text-xs sm:text-sm text-neutral-500">
                          <span>MRP Total</span>
                          <span className="font-semibold text-neutral-800">{formatPrice(mrpTotal)}</span>
                        </div>
                        <div className="flex items-center justify-between text-xs sm:text-sm">
                          <span className="text-emerald-700 font-medium">Product Discount</span>
                          <span className="font-bold text-emerald-700">-{formatPrice(saleSavings)}</span>
                        </div>
                      </>
                    )}
                    {/* Item Total (Only show if promo is applied to avoid redundancy) */}
                    {appliedCoupon && (
                      <div className="flex items-center justify-between text-xs sm:text-sm md:text-base text-neutral-500">
                        <span>Item Total</span>
                        <span className="font-semibold text-neutral-800">{formatPrice(subtotal)}</span>
                      </div>
                    )}

                    {/* Guest Prompt vs Authenticated Promo Selector */}
                    {!isAuthenticated ? (
                      <div className="bg-amber-50/80 border border-amber-200 rounded-xl p-3 text-xs flex items-center justify-between gap-2.5">
                        <div className="flex items-center gap-2 min-w-0">
                          <Tag className="w-4 h-4 text-amber-700 shrink-0" />
                          <div className="min-w-0">
                            <span className="font-bold text-neutral-900 block leading-tight truncate">
                              Have a promo code?
                            </span>
                            <span className="text-[11px] text-neutral-600 block leading-tight truncate">
                              Sign in or register to unlock discounts
                            </span>
                          </div>
                        </div>
                        <Link
                          href="/login?redirect=/cart"
                          className="shrink-0 px-2.5 py-1.5 bg-neutral-900 hover:bg-neutral-800 text-white font-bold text-[11px] rounded transition-colors whitespace-nowrap"
                        >
                          Sign In →
                        </Link>
                      </div>
                    ) : !appliedCoupon ? (
                      <div className="flex items-center justify-between text-sm md:text-base font-semibold">
                        <span className="text-neutral-600">Promo Code</span>
                        <button
                          onClick={() => setIsPromoModalOpen(true)}
                          className="text-banner hover:text-orange-600 font-bold underline cursor-pointer text-xs uppercase tracking-wider flex items-center gap-1"
                        >
                          <Tag className="w-3.5 h-3.5" />
                          <span>{publicCoupons.length > 0 ? `Apply (${publicCoupons.length} Offers)` : "Apply Code"}</span>
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between text-xs sm:text-sm md:text-base font-semibold gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold text-[11px] sm:text-xs truncate">
                            <CheckCircleIcon className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            <span>{appliedCoupon.code}</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => setIsPromoModalOpen(true)}
                            className="text-neutral-500 hover:text-neutral-800 underline text-[11px] font-semibold cursor-pointer shrink-0"
                          >
                            Change
                          </button>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {isRevalidatingCoupon ? (
                            <span
                              aria-label="Updating discount"
                              className="inline-block w-16 h-4 bg-neutral-200 rounded animate-pulse"
                            />
                          ) : (
                            <span className="text-[#DC2626] font-extrabold">-{formatPrice(discount)}</span>
                          )}
                          <button
                            type="button"
                            onClick={handleRemoveCoupon}
                            className="text-neutral-400 hover:text-red-500 p-0.5 rounded transition-colors cursor-pointer"
                            title="Remove coupon"
                            aria-label="Remove coupon"
                          >
                            <XMarkIcon className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="flex items-center justify-between text-sm sm:text-base md:text-lg text-neutral-900 font-bold pt-1">
                      <span>Total</span>
                      {isRevalidatingCoupon ? (
                        <span
                          aria-label="Updating total"
                          className="inline-block w-24 h-6 bg-neutral-200 rounded animate-pulse"
                        />
                      ) : (
                        <span className="text-lg sm:text-xl md:text-2xl font-extrabold text-neutral-900">
                          {formatPrice(total)}
                        </span>
                      )}
                    </div>

                    {saleSavings + discount > 0 && (
                      <div className="px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center justify-center gap-1.5">
                        <span>You&apos;ll save {formatPrice(saleSavings + discount)} on this order!</span>
                      </div>
                    )}
                  </div>

                  {/* Action Buttons: PROCEED TO CHECKOUT */}
                  <div className="flex flex-col gap-3 mt-3 lg:mt-6">
                    {hasCartStockIssues && (
                      <p className="text-xs font-semibold text-red-600 bg-red-50 border border-red-200 rounded-md px-3 py-2 text-center">
                        Some items in your cart are out of stock or exceed available quantity. Remove or adjust them to proceed.
                      </p>
                    )}
                    <button
                      onClick={handleProceedToCheckout}
                      disabled={isNavigating || isRevalidatingCoupon || hasCartStockIssues}
                      className="flex items-center justify-center gap-2 w-full bg-banner hover:bg-orange-600 disabled:bg-neutral-400 text-white text-center py-3.5 lg:py-4 rounded-lg lg:rounded-sm font-bold tracking-widest text-xs md:text-sm uppercase shadow-md transition-all active:scale-[0.99] cursor-pointer disabled:cursor-not-allowed"
                    >
                      {isNavigating ? (
                        <>
                          <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                          <span>REDIRECTING...</span>
                        </>
                      ) : (
                        "PROCEED TO CHECKOUT"
                      )}
                    </button>
                  </div>
                </div>

                {/* Additional reassuring perks */}
                <div className="flex items-center justify-center gap-6 mt-6 pt-6 border-t border-neutral-100 text-[11px] text-neutral-400 font-medium uppercase tracking-wider text-center">
                  <span>✓ 100% Secure Checkout</span>
                  <span>•</span>
                  <span>✓ Fast Dispatch</span>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* 3. Real Promo Code Modal connected to MongoDB Coupons */}
      {isPromoModalOpen && (
        <div
          onClick={() => setIsPromoModalOpen(false)}
          className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-2 pb-0 sm:p-4 animate-in fade-in duration-200 overflow-hidden"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Select or enter promo code"
            className="bg-white max-w-lg w-full rounded-t-2xl sm:rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[85dvh] relative animate-in zoom-in-95 duration-200 overscroll-contain"
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between px-5 py-4 border-b border-neutral-100 bg-white shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-orange-50 border border-orange-100 flex items-center justify-center text-banner shrink-0">
                  <Tag className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-sans font-extrabold text-sm sm:text-base text-neutral-900 uppercase tracking-tight leading-tight">
                    Apply Promo Code
                  </h3>
                  <p className="text-[11px] text-neutral-500 font-medium">
                    1 promo code allowed per order
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsPromoModalOpen(false)}
                aria-label="Close modal"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-neutral-400 hover:text-neutral-900 hover:bg-neutral-100 transition-colors cursor-pointer"
              >
                <XMarkIcon className="w-5 h-5 stroke-[2]" />
              </button>
            </div>

            {/* Body */}
            <div className="p-3.5 sm:p-5 flex flex-col gap-3.5 overflow-y-auto overflow-x-hidden flex-1 bg-neutral-50/50 min-w-0">
              {/* Manual Code Input Bar */}
              <div className="bg-white p-2 rounded-xl border border-neutral-200 shadow-2xs flex items-center gap-2 focus-within:border-banner focus-within:ring-2 focus-within:ring-banner/10 transition-all">
                <input
                  type="text"
                  placeholder="Enter coupon code"
                  value={manualCodeInput}
                  onChange={(e) => setManualCodeInput(e.target.value.toUpperCase())}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleApplyCouponCode(manualCodeInput, "manual");
                    }
                  }}
                  className="flex-1 min-w-0 px-2.5 py-1.5 text-base sm:text-sm font-mono font-bold uppercase text-neutral-900 placeholder:text-xs sm:placeholder:text-sm placeholder:font-sans placeholder:font-normal placeholder:normal-case placeholder:text-neutral-400 focus:outline-none bg-transparent"
                />
                <button
                  type="button"
                  onClick={() => handleApplyCouponCode(manualCodeInput, "manual")}
                  disabled={validateCouponMutation.isPending || !manualCodeInput.trim()}
                  className="px-4 py-2 bg-neutral-900 hover:bg-black disabled:opacity-40 text-white text-xs font-extrabold uppercase tracking-wider rounded-lg transition-colors cursor-pointer disabled:cursor-not-allowed shrink-0"
                >
                  {applyingCouponSource === "__MANUAL__" ? "Applying..." : "Apply"}
                </button>
              </div>

              {/* Available Store Offers List */}
              <div className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between px-0.5">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-neutral-500">
                    Available Coupons ({publicCoupons.length})
                  </span>
                </div>

                {isCouponsLoading ? (
                  <div className="py-10 flex flex-col items-center justify-center text-xs text-neutral-400 gap-2 bg-white rounded-xl border border-neutral-200">
                    <div className="w-5 h-5 border-2 border-banner border-t-transparent rounded-full animate-spin" />
                    <span>Loading active offers...</span>
                  </div>
                ) : publicCoupons.length === 0 ? (
                  <div className="py-8 text-center text-xs text-neutral-500 bg-white rounded-xl p-5 border border-dashed border-neutral-200">
                    No public coupons active right now. Enter an exclusive code above if you have one.
                  </div>
                ) : (
                  <div className="flex flex-col gap-2.5">
                    {publicCoupons.map((coupon: Partial<ICoupon>) => {
                      const isSelected = appliedCoupon?.code === coupon.code;
                      const minSpend = coupon.minPurchase || 0;
                      const isMinSpendMet = minSpend === 0 || subtotal >= minSpend;
                      const scopeEligibility = checkCouponCartScopeEligibility(coupon, items);
                      const isCouponEligible = isMinSpendMet && scopeEligibility.eligible;
                      const expiryStr = coupon.expiryDate
                        ? new Date(coupon.expiryDate).toLocaleDateString("en-IN", {
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                          })
                        : "";

                      return (
                        <div
                          key={coupon._id || coupon.code}
                          className={`bg-white rounded-xl border p-3 sm:p-4 transition-all flex flex-col gap-2.5 relative min-w-0 ${
                            isSelected
                              ? "border-banner bg-orange-50/25 ring-1 ring-banner/80 shadow-xs"
                              : isCouponEligible
                              ? "border-neutral-200 hover:border-neutral-300 shadow-2xs"
                              : "border-neutral-200/80 bg-neutral-50/60 opacity-75"
                          }`}
                        >
                          {/* Top Row: Ticket Code + Discount Pill + Action CTA */}
                          <div className="flex items-start justify-between gap-2 min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
                              <span className="inline-flex items-center px-2 sm:px-2.5 py-1 rounded-md border border-dashed border-banner/60 bg-orange-50/70 font-mono font-extrabold text-xs sm:text-sm text-neutral-900 tracking-wider max-w-full break-all">
                                {coupon.code}
                              </span>
                              <span className="bg-banner/10 text-banner border border-banner/20 text-[10px] font-extrabold px-2 py-0.5 rounded-full uppercase whitespace-nowrap">
                                {coupon.discountType === "percent"
                                  ? `${coupon.discountValue}% OFF`
                                  : `₹${coupon.discountValue} OFF`}
                              </span>
                              {isSelected && (
                                <span className="bg-emerald-600 text-white text-[9.5px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1 whitespace-nowrap">
                                  <CheckCircleIcon className="w-3 h-3 stroke-[2.5]" />
                                  APPLIED
                                </span>
                              )}
                            </div>

                            {isSelected ? (
                              <button
                                type="button"
                                onClick={handleRemoveCoupon}
                                className="px-2.5 sm:px-3 py-1.5 text-[11px] font-extrabold text-red-600 hover:bg-red-50 border border-red-200 rounded-lg uppercase tracking-wide transition-colors cursor-pointer shrink-0"
                              >
                                Remove
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => coupon.code && handleApplyCouponCode(coupon.code, "list")}
                                disabled={validateCouponMutation.isPending || !isCouponEligible}
                                className="px-3 sm:px-3.5 py-1.5 bg-banner hover:bg-orange-600 disabled:bg-neutral-200 disabled:text-neutral-500 text-white text-[11px] font-extrabold uppercase tracking-wider rounded-lg transition-colors cursor-pointer disabled:cursor-not-allowed shrink-0 shadow-2xs"
                              >
                                {applyingCouponSource === coupon.code ? "Applying..." : "Apply"}
                              </button>
                            )}
                          </div>

                          {/* Description & Scope */}
                          <div className="flex flex-col gap-1 min-w-0">
                            <p className="text-xs text-neutral-700 leading-relaxed font-medium break-words">
                              {coupon.description ||
                                (coupon.discountType === "percent"
                                  ? `Get ${coupon.discountValue}% discount on eligible riding gear.`
                                  : `Get flat ₹${coupon.discountValue} instant discount.`)}
                            </p>
                            {(() => {
                              const scopeLabel = formatCouponScopeLabel(coupon);
                              if (!scopeLabel && !coupon.firstOrderOnly && !coupon.excludeSaleItems) return null;
                              return (
                                <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
                                  {scopeLabel && (
                                    <span className="inline-block max-w-full break-words px-2 py-0.5 rounded-md bg-neutral-100 border border-neutral-200 text-neutral-700 font-semibold">
                                      {scopeLabel}
                                    </span>
                                  )}
                                  {coupon.firstOrderOnly && (
                                    <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-neutral-100 border border-neutral-200 text-neutral-700 font-semibold">
                                      First order only
                                    </span>
                                  )}
                                  {coupon.excludeSaleItems && (
                                    <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-neutral-100 border border-neutral-200 text-neutral-600 font-medium">
                                      Excl. sale items
                                    </span>
                                  )}
                                </div>
                              );
                            })()}
                          </div>

                          {/* Footer Conditions Row */}
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-dashed border-neutral-200 text-[11px] min-w-0">
                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 min-w-0">
                              {!scopeEligibility.eligible ? (
                                <span className="text-amber-700 font-semibold break-words">
                                  {scopeEligibility.reason}
                                </span>
                              ) : minSpend > 0 ? (
                                isMinSpendMet ? (
                                  <span className="text-emerald-700 font-semibold">✓ Eligible (Min order ₹{minSpend})</span>
                                ) : (
                                  <span className="text-red-600 font-semibold">
                                    Add {formatPrice(minSpend - subtotal)} more to unlock
                                  </span>
                                )
                              ) : (
                                <span className="text-neutral-500">No minimum order</span>
                              )}
                              {coupon.maxDiscountCap ? (
                                <span className="text-neutral-400">• Up to ₹{coupon.maxDiscountCap} off</span>
                              ) : null}
                            </div>

                            {expiryStr && (
                              <span className="text-[10.5px] text-neutral-400 font-medium">
                                Valid till {expiryStr}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Footer */}
            <div className="px-4 sm:px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] flex justify-between items-center gap-2 border-t border-neutral-100 bg-white shrink-0">
              {appliedCoupon ? (
                <button
                  type="button"
                  onClick={handleRemoveCoupon}
                  className="text-xs font-bold text-red-600 hover:underline uppercase cursor-pointer"
                >
                  Remove Voucher
                </button>
              ) : (
                <span className="text-[11px] text-neutral-400">Discounts apply to eligible items</span>
              )}
              <button
                type="button"
                onClick={() => setIsPromoModalOpen(false)}
                className="text-xs uppercase font-extrabold text-neutral-600 hover:text-neutral-900 px-3 py-1.5 rounded-lg hover:bg-neutral-100 transition-colors cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 4. Global Footer */}
      <div className="hidden lg:block">
        <Footer />
      </div>
    </div>
  );
};
