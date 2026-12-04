"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { useQueries } from "@tanstack/react-query";
import { Scale, X, Star, CheckCircle2, AlertCircle, ArrowLeft } from "lucide-react";
import TopBanner from "@/modules/homepage/components/TopBanner";
import Navbar from "@/modules/homepage/components/Navbar";
import Footer from "@/modules/homepage/components/Footer";
import { apiClient } from "@/core/api/client";
import {
  useCompareStore,
  CompareProductItem,
  MAX_COMPARE_ITEMS,
} from "@/stores/useCompareStore";
import { getProductThumbnailUrl } from "@/core/utils/mediaUrlHelper";

interface ResolvedCompareProduct extends CompareProductItem {
  specifications: Array<{ key: string; label: string; value: string }>;
  availableColors?: string[];
  availableSizes?: string[];
}

export function CompareModule() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const fromWishlist = searchParams.get("from") === "wishlist";
  const items = useCompareStore((s) => s.items);
  const removeItem = useCompareStore((s) => s.removeItem);
  const clearAll = useCompareStore((s) => s.clearAll);
  const [differencesOnly, setDifferencesOnly] = useState(false);

  const handleBack = () => {
    if (fromWishlist) {
      router.push("/account/wishlist");
      return;
    }
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
      return;
    }
    router.push("/products");
  };

  // Hydrate full specifications, stock, and shipping from backend for each compared product
  const productQueries = useQueries({
    queries: items.map((item) => ({
      queryKey: ["compare-product", item.slug],
      queryFn: async () => {
        const res = await apiClient.get(`/products/${item.slug}`);
        return res.data?.data || null;
      },
      enabled: Boolean(item.slug),
      staleTime: 60_000,
    })),
  });

  const resolvedProducts: ResolvedCompareProduct[] = useMemo(() => {
    return items.map((item, idx) => {
      const live = productQueries[idx]?.data;
      if (!live) {
        return {
          ...item,
          specifications: item.specifications || [],
        };
      }

      const rawShipCost =
        live.attributes instanceof Map
          ? live.attributes.get("ship_cost")
          : live.attributes?.ship_cost;
      const shippingFee =
        Number(live.shippingFee) || Number(rawShipCost) || item.shippingFee || 0;
      const isFreeShipping = shippingFee > 0 ? false : Boolean(live.isFreeShipping ?? item.isFreeShipping);

      const base = Number(live.basePrice) || 0;
      const special = Number(live.specialPrice) || 0;
      const activePrice = special > 0 && special < base ? special : base;
      const priceFormatted =
        activePrice > 0
          ? `₹${Math.round(activePrice).toLocaleString("en-IN")}`
          : item.priceFormatted;

      const specs = Array.isArray(live.specifications)
        ? live.specifications
            .filter((s: any) => s?.label && s?.value)
            .map((s: any) => ({
              key: String(s.key || s.label),
              label: String(s.label),
              value: String(s.value),
            }))
        : item.specifications || [];

      const liveThumb = getProductThumbnailUrl(live);

      const colorSet = new Set<string>();
      const sizeSet = new Set<string>();
      if (Array.isArray(live.variants)) {
        for (const v of live.variants) {
          const attrs = v?.attributes || {};
          for (const [k, val] of Object.entries(attrs)) {
            const kl = k.toLowerCase();
            const vStr = String(val || "").trim();
            if (!vStr || ["standard", "default", "none", "n/a", "na", "-"].includes(vStr.toLowerCase())) continue;
            if (kl.includes("color") || kl.includes("colour")) colorSet.add(vStr);
            else if (kl.includes("size")) sizeSet.add(vStr);
          }
        }
      }

      return {
        ...item,
        name: live.name || item.name,
        brand: live.brand || item.brand,
        priceFormatted,
        originalPriceFormatted:
          special > 0 && special < base && base > 0
            ? `₹${Math.round(base).toLocaleString("en-IN")}`
            : item.originalPriceFormatted,
        imageUrl:
          liveThumb && liveThumb !== "/no-image.svg" ? liveThumb : item.imageUrl,
        rating: Number(live.avgRating ?? item.rating ?? 0),
        reviewCount: Number(live.reviewCount ?? item.reviewCount ?? 0),
        stockStatus: live.stockStatus ?? item.stockStatus ?? 1,
        isFreeShipping,
        shippingFee: shippingFee > 0 ? shippingFee : undefined,
        sku: live.sku || item.sku,
        availableColors: Array.from(colorSet),
        availableSizes: Array.from(sizeSet),
        specifications: specs,
      };
    });
  }, [items, productQueries]);

  // Merge all specification rows across compared products
  const specRows = useMemo(() => {
    const labelMap = new Map<string, string>();
    for (const prod of resolvedProducts) {
      for (const spec of prod.specifications) {
        const k = spec.label.trim();
        if (k && !labelMap.has(k)) {
          labelMap.set(k, spec.label);
        }
      }
    }

    const rows = Array.from(labelMap.keys()).map((label) => {
      const values = resolvedProducts.map((prod) => {
        const match = prod.specifications.find((s) => s.label.trim() === label);
        return match?.value?.trim() || "—";
      });
      const nonEmpty = new Set(values.map((v) => v.toLowerCase()));
      const hasDifference = nonEmpty.size > 1;
      return { label, values, hasDifference };
    });

    return differencesOnly ? rows.filter((r) => r.hasDifference) : rows;
  }, [resolvedProducts, differencesOnly]);

  return (
    <div className="min-h-screen flex flex-col bg-neutral-50 font-sans">
      <TopBanner message="Helmets, jackets, gloves: 100% genuine, EMI and COD available." />
      <div className="bg-[#161616] border-b border-[#2a2a2a] sticky top-0 z-40">
        <Navbar logoText="Store4Riders" theme="dark-solid" />
      </div>

      <main className="flex-1 max-w-[1400px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-10">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
          <div>
            <button
              type="button"
              onClick={handleBack}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-500 hover:text-neutral-900 mb-2 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              {fromWishlist ? "Back to Wishlist" : "Back"}
            </button>
            <h1 className="text-xl sm:text-2xl font-extrabold text-neutral-900 flex items-center gap-2">
              <Scale className="w-5 h-5 text-brand" />
              Compare Riding Gear ({resolvedProducts.length}/{MAX_COMPARE_ITEMS})
            </h1>
          </div>

          {resolvedProducts.length > 0 && (
            <div className="flex flex-wrap items-center gap-3">
              {resolvedProducts.length > 1 && (
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-neutral-700 bg-white border border-neutral-200 px-3 py-2 rounded-lg cursor-pointer">
                  <input
                    type="checkbox"
                    checked={differencesOnly}
                    onChange={(e) => setDifferencesOnly(e.target.checked)}
                    className="rounded text-brand focus:ring-brand"
                  />
                  Show Differences Only
                </label>
              )}
              <button
                type="button"
                onClick={clearAll}
                className="text-xs font-bold text-red-600 hover:text-red-700 bg-white border border-red-200 px-3.5 py-2 rounded-lg cursor-pointer"
              >
                Clear All
              </button>
            </div>
          )}
        </div>

        {resolvedProducts.length === 0 ? (
          <div className="bg-white border border-neutral-200 rounded-2xl p-10 text-center max-w-lg mx-auto my-8">
            <Scale className="w-10 h-10 text-neutral-300 mx-auto mb-3" />
            <h2 className="text-lg font-bold text-neutral-900 mb-1">
              No products selected to compare
            </h2>
            <p className="text-sm text-neutral-500 mb-5">
              Tap the compare icon on any helmet, jacket, boot, or accessory to compare specs side by side.
            </p>
            <Link
              href="/products"
              className="inline-flex items-center justify-center px-5 py-2.5 rounded-lg bg-brand text-white text-sm font-bold hover:opacity-90 transition-opacity"
            >
              Browse Riding Gear
            </Link>
          </div>
        ) : (
          <div className="bg-white border border-neutral-200 rounded-2xl shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-neutral-200">
                    <th className="sticky left-0 z-20 bg-neutral-50 p-2.5 sm:p-4 text-[11px] sm:text-xs font-bold uppercase tracking-wider text-neutral-500 w-[105px] min-w-[105px] sm:min-w-[175px] border-r border-neutral-200 align-top">
                      Product
                    </th>
                    {resolvedProducts.map((prod) => (
                      <td
                        key={prod.id}
                        className="p-2.5 sm:p-4 min-w-[155px] sm:min-w-[225px] align-top border-r border-neutral-100 last:border-r-0 relative"
                      >
                        <button
                          type="button"
                          onClick={() => removeItem(prod.id)}
                          aria-label={`Remove ${prod.name}`}
                          className="absolute top-2.5 right-2.5 w-6 h-6 rounded-full bg-neutral-100 hover:bg-red-50 text-neutral-500 hover:text-red-600 flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                        <Link href={`/${prod.slug}`} className="block group">
                          <div className="relative aspect-square w-24 sm:w-36 mx-auto mb-2.5 bg-neutral-50 rounded-xl overflow-hidden border border-neutral-100">
                            <Image
                              src={prod.imageUrl || "/no-image.svg"}
                              alt={prod.name}
                              fill
                              sizes="(max-width: 640px) 96px, 144px"
                              className="object-contain p-2 group-hover:scale-105 transition-transform"
                              unoptimized
                            />
                          </div>
                          <p className="text-[11px] sm:text-sm font-bold text-neutral-900 line-clamp-2 group-hover:text-brand transition-colors pr-4">
                            {prod.name}
                          </p>
                        </Link>
                      </td>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-200 text-xs sm:text-sm">
                  <tr>
                    <th className="sticky left-0 z-10 bg-neutral-50 p-3 sm:p-4 font-semibold text-neutral-600 border-r border-neutral-200">
                      Price
                    </th>
                    {resolvedProducts.map((prod) => (
                      <td key={prod.id} className="p-3 sm:p-4 border-r border-neutral-100 last:border-r-0">
                        <div className="flex items-baseline gap-2 flex-wrap">
                          <span className="font-extrabold text-neutral-900">{prod.priceFormatted}</span>
                          {prod.originalPriceFormatted && (
                            <span className="text-xs text-neutral-400 line-through">
                              {prod.originalPriceFormatted}
                            </span>
                          )}
                        </div>
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <th className="sticky left-0 z-10 bg-neutral-50 p-3 sm:p-4 font-semibold text-neutral-600 border-r border-neutral-200">
                      Brand
                    </th>
                    {resolvedProducts.map((prod) => (
                      <td key={prod.id} className="p-3 sm:p-4 text-neutral-700 border-r border-neutral-100 last:border-r-0">
                        {prod.brand || "—"}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <th className="sticky left-0 z-10 bg-neutral-50 p-3 sm:p-4 font-semibold text-neutral-600 border-r border-neutral-200">
                      Rating
                    </th>
                    {resolvedProducts.map((prod) => (
                      <td key={prod.id} className="p-3 sm:p-4 border-r border-neutral-100 last:border-r-0">
                        {Number(prod.rating) > 0 ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-neutral-800">
                            <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                            {Number(prod.rating).toFixed(1)}
                            {prod.reviewCount ? (
                              <span className="text-xs text-neutral-400">({prod.reviewCount})</span>
                            ) : null}
                          </span>
                        ) : (
                          <span className="text-neutral-400">No reviews</span>
                        )}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <th className="sticky left-0 z-10 bg-neutral-50 p-3 sm:p-4 font-semibold text-neutral-600 border-r border-neutral-200">
                      Availability
                    </th>
                    {resolvedProducts.map((prod) => (
                      <td key={prod.id} className="p-3 sm:p-4 border-r border-neutral-100 last:border-r-0">
                        {prod.stockStatus === 0 ? (
                          <span className="inline-flex items-center gap-1 text-red-600 font-semibold text-xs">
                            <AlertCircle className="w-3.5 h-3.5" />
                            Out of Stock
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold text-xs">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            In Stock
                          </span>
                        )}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <th className="sticky left-0 z-10 bg-neutral-50 p-2.5 sm:p-4 font-semibold text-neutral-600 border-r border-neutral-200">
                      Shipping
                    </th>
                    {resolvedProducts.map((prod) => (
                      <td key={prod.id} className="p-2.5 sm:p-4 text-neutral-700 border-r border-neutral-100 last:border-r-0">
                        {prod.shippingFee && prod.shippingFee > 0
                          ? `₹${Number(prod.shippingFee).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`
                          : prod.isFreeShipping
                            ? "Free Shipping"
                            : "Standard Rates"}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <th className="sticky left-0 z-10 bg-neutral-50 p-2.5 sm:p-4 font-semibold text-neutral-600 border-r border-neutral-200">
                      SKU
                    </th>
                    {resolvedProducts.map((prod) => (
                      <td key={prod.id} className="p-2.5 sm:p-4 font-mono text-[11px] text-neutral-600 border-r border-neutral-100 last:border-r-0">
                        {prod.sku || "—"}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <th className="sticky left-0 z-10 bg-neutral-50 p-2.5 sm:p-4 font-semibold text-neutral-600 border-r border-neutral-200">
                      Colors
                    </th>
                    {resolvedProducts.map((prod) => (
                      <td key={prod.id} className="p-2.5 sm:p-4 text-neutral-700 border-r border-neutral-100 last:border-r-0">
                        {prod.availableColors && prod.availableColors.length > 0
                          ? prod.availableColors.join(", ")
                          : "—"}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <th className="sticky left-0 z-10 bg-neutral-50 p-2.5 sm:p-4 font-semibold text-neutral-600 border-r border-neutral-200">
                      Sizes
                    </th>
                    {resolvedProducts.map((prod) => (
                      <td key={prod.id} className="p-2.5 sm:p-4 text-neutral-700 border-r border-neutral-100 last:border-r-0">
                        {prod.availableSizes && prod.availableSizes.length > 0
                          ? prod.availableSizes.join(", ")
                          : "—"}
                      </td>
                    ))}
                  </tr>
                  {specRows.map((row) => (
                    <tr
                      key={row.label}
                      className={row.hasDifference && resolvedProducts.length > 1 ? "bg-amber-50/30" : ""}
                    >
                      <th className="sticky left-0 z-10 bg-neutral-50 p-3 sm:p-4 font-semibold text-neutral-600 border-r border-neutral-200">
                        {row.label}
                      </th>
                      {row.values.map((val, idx) => (
                        <td
                          key={`${row.label}-${idx}`}
                          className="p-3 sm:p-4 text-neutral-800 border-r border-neutral-100 last:border-r-0"
                        >
                          {val}
                        </td>
                      ))}
                    </tr>
                  ))}
                  <tr>
                    <th className="sticky left-0 z-10 bg-neutral-50 p-3 sm:p-4 border-r border-neutral-200" />
                    {resolvedProducts.map((prod) => (
                      <td key={prod.id} className="p-3 sm:p-4 border-r border-neutral-100 last:border-r-0">
                        <Link
                          href={`/${prod.slug}`}
                          className="inline-flex w-full items-center justify-center px-4 py-2.5 rounded-lg bg-neutral-900 hover:bg-brand text-white text-xs font-bold transition-colors"
                        >
                          View Product
                        </Link>
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>

      <div className="cv-auto bg-neutral-950 w-full mt-auto">
        <Footer />
      </div>
    </div>
  );
}

export default CompareModule;
