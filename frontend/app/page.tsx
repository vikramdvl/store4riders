import { cache } from "react";
import type { Metadata } from "next";
import HomepageModule from "@/modules/homepage";
import { buildOrganizationSchema } from "@/core/utils/seo-schema";
import { getCachedHomepageServerData } from "@/core/utils/serverHomepageCache";
import { getProductThumbnailUrl } from "@/core/utils/mediaUrlHelper";
import { resolveActiveSpecialPrice } from "@store4riders/shared-utils";
import {
  buildTouringGearApiQueryString,
  parseTouringGearQuery,
} from "@/modules/homepage/utils/touringGearQuery";

export const dynamic = "force-dynamic";

function slimHomepageProduct(p: any) {
  if (!p || typeof p !== "object") return p;
  let effectiveBase = Number(p.basePrice) || 0;
  if (effectiveBase === 0 && Array.isArray(p.variants) && p.variants.length > 0) {
    const vp = p.variants.map((v: any) => Number(v?.price) || 0).filter((pr: number) => pr > 0);
    if (vp.length > 0) effectiveBase = Math.min(...vp);
  }
  const resolvedThumb = getProductThumbnailUrl(p);
  const validThumb = resolvedThumb && resolvedThumb !== "/no-image.svg" ? resolvedThumb : "";
  return {
    _id: p._id,
    id: p.id,
    name: p.name,
    slug: p.slug,
    brand: p.brand,
    basePrice: effectiveBase,
    specialPrice: resolveActiveSpecialPrice({
      basePrice: effectiveBase > 0 ? effectiveBase : undefined,
      specialPrice: p.specialPrice,
      specialPriceFromDate: p.specialPriceFromDate,
      specialPriceToDate: p.specialPriceToDate,
    }),
    thumbnail: validThumb || p.thumbnail,
    magentoCategories: p.magentoCategories,
    displayCategory: p.displayCategory,
    avgRating: p.avgRating,
    reviewCount: p.reviewCount,
    isFeatured: Boolean(p.isFeatured),
    showFeaturedBadge: Boolean(p.showFeaturedBadge),
    images: validThumb ? [{ url: validThumb }] : [],
  };
}

const getHomepagePublicConfig = cache(async (url: string) => {
  try {
    const res = await fetch(url, {
      cache: "no-store",
      signal: AbortSignal.timeout(3000),
    });
    if (res.ok) {
      const data = await res.json();
      return data?.data || null;
    }
  } catch {
    // Graceful fallback
  }
  return null;
});

export async function generateMetadata(): Promise<Metadata> {
  const baseUrl = process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api';
  const homepageUrl = baseUrl.includes('/v1') ? `${baseUrl}/homepage/public` : `${baseUrl}/v1/homepage/public`;

  try {
    const data = await getHomepagePublicConfig(homepageUrl);
    const seo = data?.seo;
    if (seo) {
      return {
        title: {
          absolute: seo.metaTitle || "Store4Riders - Buy Riding Gear Online | Helmet online",
        },
        description: seo.metaDescription || "Buy top quality motorcycle accessories, motorcycle boots, Biking gear, riding suits and more. Best helmet brands in India available. Best Riding gear @ India's online riding gear shop.",
        keywords: seo.metaKeywords || "Biker helmets, riding jacket, biker gloves, motorcycle helmet, riding boots, bike accessories near me",
        alternates: {
          canonical: "/",
        },
        openGraph: {
          title: seo.ogTitle || seo.metaTitle || "Store4Riders - Buy Riding Gear Online | Helmet online",
          description: seo.ogDescription || seo.metaDescription || "Buy top quality motorcycle accessories, motorcycle boots, Biking gear, riding suits and more. Best helmet brands in India available. Best Riding gear @ India's online riding gear shop.",
          type: "website",
          images: seo.ogImage ? [{ url: seo.ogImage }] : undefined,
        },
      };
    }
  } catch (e) {
    // Fallback to defaults
  }

  return {
    title: {
      absolute: "Store4Riders - Buy Riding Gear Online | Helmet online",
    },
    description: "Buy top quality motorcycle accessories, motorcycle boots, Biking gear, riding suits and more. Best helmet brands in India available. Best Riding gear @ India's online riding gear shop.",
    keywords: "Biker helmets, riding jacket, biker gloves, motorcycle helmet, riding boots, bike accessories near me",
    alternates: {
      canonical: "/",
    },
    openGraph: {
      title: "Store4Riders - Buy Riding Gear Online | Helmet online",
      description: "Buy top quality motorcycle accessories, motorcycle boots, Biking gear, riding suits and more. Best helmet brands in India available. Best Riding gear @ India's online riding gear shop.",
      type: "website",
    },
  };
}

/**
 * Home Page Route
 * 
 * Clean, lightweight page component that strictly imports and renders
 * the HomepageModule UI. All UI component logic is cleanly modularized
 * under src/modules/homepage.
 */
export default async function Home() {
  let backendProducts: any[] = [];
  let browseGearProducts: any[] = [];
  let touringGearProducts: any[] = [];
  let storeSettings: any = null;
  let homepageConfig: any = null;
  let storeReviews: any[] = [];

  try {
    const baseUrl = process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api';
    const fetchUrl = baseUrl.includes('/v1') ? `${baseUrl}/products` : `${baseUrl}/v1/products`;
    const browseGearUrl = baseUrl.includes('/v1') ? `${baseUrl}/products/browse-riding-gear?limit=8` : `${baseUrl}/v1/products/browse-riding-gear?limit=8`;
    const settingsUrl = baseUrl.includes('/v1') ? `${baseUrl}/settings/public` : `${baseUrl}/v1/settings/public`;
    const homepageUrl = baseUrl.includes('/v1') ? `${baseUrl}/homepage/public` : `${baseUrl}/v1/homepage/public`;
    const reviewsUrl = baseUrl.includes('/v1') ? `${baseUrl}/reviews/store?random=true&limit=10` : `${baseUrl}/v1/reviews/store?random=true&limit=10`;

    const cachedData = await getCachedHomepageServerData(async () => {
      const resultPayload = {
        backendProducts: [] as any[],
        browseGearProducts: [] as any[],
        touringGearProducts: [] as any[],
        storeSettings: null as any,
        homepageConfig: null as any,
        storeReviews: [] as any[],
      };

      const [prodResult, browseGearResult, settingsResult, hConfig, reviewsResult] = await Promise.allSettled([
        fetch(`${fetchUrl}?limit=50`, {
          cache: "no-store",
          signal: AbortSignal.timeout(3500),
        }),
        fetch(browseGearUrl, {
          cache: "no-store",
          signal: AbortSignal.timeout(3500),
        }),
        fetch(settingsUrl, {
          cache: "no-store",
          signal: AbortSignal.timeout(3500),
        }),
        getHomepagePublicConfig(homepageUrl),
        fetch(reviewsUrl, {
          cache: "no-store",
          signal: AbortSignal.timeout(3500),
        }),
      ]);

      if (prodResult.status === "fulfilled" && prodResult.value.ok) {
        const data = await prodResult.value.json();
        const rawItems = data?.data?.items || [];
        resultPayload.backendProducts = Array.isArray(rawItems) ? rawItems.map(slimHomepageProduct) : [];
      }

      if (browseGearResult.status === "fulfilled" && browseGearResult.value.ok) {
        const browseData = await browseGearResult.value.json();
        const rawBrowse = Array.isArray(browseData?.data) ? browseData.data : [];
        resultPayload.browseGearProducts = rawBrowse.map(slimHomepageProduct);
      }

      if (settingsResult.status === "fulfilled" && settingsResult.value.ok) {
        const sData = await settingsResult.value.json();
        resultPayload.storeSettings = sData?.data || null;
      }

      if (hConfig.status === "fulfilled") {
        resultPayload.homepageConfig = hConfig.value;
      }

      const configuredTouring = resultPayload.homepageConfig?.sections?.touringGear;
      const configuredTouringItems = Array.isArray(configuredTouring?.items)
        ? configuredTouring.items.slice(0, 4)
        : [];
      const pinnedTouringCount = configuredTouringItems.filter(
        (slot: any) => Boolean(slot && slot.name && (slot.imageUrl || slot.productUrl))
      ).length;
      if (pinnedTouringCount < 4) {
        const touringQuery = parseTouringGearQuery(configuredTouring?.seeMoreLink, 4);
        if (touringQuery) {
          try {
            const touringRes = await fetch(
              `${fetchUrl}?${buildTouringGearApiQueryString(touringQuery)}`,
              {
                cache: "no-store",
                signal: AbortSignal.timeout(3500),
              }
            );
            if (touringRes.ok) {
              const touringData = await touringRes.json();
              const rawTouringItems = touringData?.data?.items || [];
              resultPayload.touringGearProducts = Array.isArray(rawTouringItems)
                ? rawTouringItems.map(slimHomepageProduct)
                : [];
            }
          } catch {
            // Keep touringGearProducts empty rather than substituting unrelated products
          }
        }
      }

      if (reviewsResult.status === "fulfilled" && reviewsResult.value.ok) {
        const rData = await reviewsResult.value.json();
        resultPayload.storeReviews = rData?.data || [];
      }

      return resultPayload;
    });

    backendProducts = cachedData.backendProducts;
    browseGearProducts = cachedData.browseGearProducts;
    touringGearProducts = cachedData.touringGearProducts || [];
    storeSettings = cachedData.storeSettings;
    homepageConfig = cachedData.homepageConfig;
    storeReviews = cachedData.storeReviews;
  } catch (error) {
    // Fallback gracefully
  }

  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL || "https://www.store4riders.com";
  const activePhone = storeSettings?.supportPhone || storeSettings?.whatsappNumber || storeSettings?.storeOriginPhone || process.env.NEXT_PUBLIC_STORE_PHONE;
  const activeEmail = storeSettings?.supportEmail || "contact@store4riders.com";
  const activeReturnDays =
    typeof storeSettings?.returnWindowDays === "number" ? storeSettings.returnWindowDays : undefined;
  const activeFb = storeSettings?.facebookUrl || "https://www.facebook.com/store4riders/";
  const activeInsta = storeSettings?.instagramUrl || "https://www.instagram.com/store4riders/";
  const activeYt = storeSettings?.youtubeUrl || "https://www.youtube.com/channel/UCfXjs09-TOC1WJnutHUjphg";

  const validReviews = Array.isArray(storeReviews)
    ? storeReviews.filter((r: any) => typeof r.rating === "number" && r.rating > 0)
    : [];
  const aggregateRating = validReviews.length > 0
    ? {
        ratingValue: validReviews.reduce((sum: number, r: any) => sum + r.rating, 0) / validReviews.length,
        reviewCount: validReviews.length,
      }
    : undefined;

  const homepageSchema = {
    "@context": "https://schema.org",
    "@graph": [
      buildOrganizationSchema({
        siteUrl,
        legalName: storeSettings?.legalBusinessName || "Store4Riders",
        phone: activePhone,
        email: activeEmail,
        streetAddress: storeSettings?.storeOriginAddress,
        locality: storeSettings?.storeOriginCity || "Pune",
        region: storeSettings?.storeOriginState || "Maharashtra",
        postalCode: storeSettings?.storeOriginPincode || "411001",
        returnWindowDays: activeReturnDays,
        socialLinks: [activeFb, activeInsta, activeYt].filter(Boolean),
        aggregateRating,
      }),
      {
        "@type": "WebPage",
        "@id": `${siteUrl}/#homepage`,
        url: siteUrl,
        name: "Store4Riders - Buy Riding Gear Online | Helmet online",
        description: "Buy top quality motorcycle accessories, motorcycle boots, Biking gear, riding suits and more. Best helmet brands in India available. Best Riding gear @ India's online riding gear shop.",
        isPartOf: {
          "@type": "WebSite",
          "@id": `${siteUrl}/#website`,
        },
        about: {
          "@id": `${siteUrl}/#organization`,
        },
      },
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(homepageSchema) }}
      />
      <HomepageModule
        backendProducts={backendProducts}
        browseGearProducts={browseGearProducts}
        touringGearProducts={touringGearProducts}
        homepageConfig={homepageConfig || undefined}
        storeReviews={storeReviews}
      />
    </>
  );
}
