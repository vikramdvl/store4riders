import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { ProductsPageModule } from "@/modules/catalog/components/ProductsPageModule";
import ProductsLoading from "../products/loading";
import { getApiBaseUrl } from "@/core/utils/urlRedirects";
import { buildSocialMetadata, getRobotsMetadata } from "@/core/utils/seo-schema";

interface SearchPageProps {
  searchParams: Promise<{
    q?: string;
    search?: string;
    category?: string;
    brand?: string;
    minPrice?: string;
    maxPrice?: string;
    [key: string]: string | string[] | undefined;
  }>;
}

export async function generateMetadata({ searchParams }: SearchPageProps): Promise<Metadata> {
  const { q, search } = await searchParams;
  const query = (search || q || "").trim();

  if (query) {
    const title = `Search: "${query}" | Store4Riders`;
    const description = `Explore search results for "${query}" across motorcycle helmets, riding jackets, boots, gloves and safety gear at Store4Riders.`;
    return {
      title,
      description,
      ...buildSocialMetadata({ title, description, url: `/search?q=${encodeURIComponent(query)}` }),
      robots: getRobotsMetadata(false),
    };
  }

  const title = "Search Riding Gear | Store4Riders";
  const description = "Search our catalog of premium motorcycle helmets, riding jackets, pants, boots, and riding gear.";
  return {
    title,
    description,
    ...buildSocialMetadata({ title, description, url: "/search" }),
    robots: getRobotsMetadata(false),
  };
}

export default async function SearchPage({ searchParams }: SearchPageProps) {
  const resolvedParams = await searchParams;
  const { q, search, category, brand, minPrice, maxPrice } = resolvedParams;
  const query = (search || q || "").trim();
  const hasNarrowingFilters = Boolean(category || brand || minPrice || maxPrice);

  // Server-side instant redirect check (Magento-grade Query-to-Category Redirection)
  // Only trigger redirect when user did not apply specific category/brand narrowing filters
  if (query && !hasNarrowingFilters) {
    try {
      const apiUrl = getApiBaseUrl();
      const res = await fetch(`${apiUrl}/search/redirect?q=${encodeURIComponent(query)}`, {
        cache: "no-store",
        signal: AbortSignal.timeout(1500),
      });
      if (res.ok) {
        const json = await res.json();
        if (json.success && json.data?.hasRedirect && json.data?.redirectUrl) {
          redirect(json.data.redirectUrl);
        }
      }
    } catch (e: any) {
      if (e?.message === "NEXT_REDIRECT" || e?.digest?.startsWith("NEXT_REDIRECT")) {
        throw e;
      }
      // Silently proceed to normal catalog search if network unreachable
    }
  }

  return (
    <Suspense fallback={<ProductsLoading />}>
      <ProductsPageModule />
    </Suspense>
  );
}
