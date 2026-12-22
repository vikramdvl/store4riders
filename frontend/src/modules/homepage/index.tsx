"use client";

import React from "react";
import dynamic from "next/dynamic";
import TopBanner from "./components/TopBanner";
import Navbar from "./components/Navbar";
import HeroSection from "./components/HeroSection";
import FeaturedCategories from "./components/FeaturedCategories";
import BrowseProductsSection from "./components/BrowseProductsSection";

const SocialMediaSection = dynamic(() => import("./components/SocialMediaSection"));
const TestimonialsSection = dynamic(() => import("./components/TestimonialsSection"));
const CategoryShowcaseSection = dynamic(() => import("./components/CategoryShowcaseSection"));
const RidersFavouritesSection = dynamic(() => import("./components/RidersFavouritesSection"));
const Footer = dynamic(() => import("./components/Footer"));
import { NavLinkItem, HeroProductCardData, CategoryCardData, BrowseProductData, TestimonialData, RidersFavouritesProductData, CategoryShowcaseCardData } from "./types/homepage.types";
import { IHomepageConfig } from "@store4riders/shared-types";
import { useStoreReviews } from "@/core/hooks/useStoreReviews";
import { usePublicHomepageConfig } from "@/core/hooks/useHomepage";
import { useProducts, useBrowseRidingGear } from "@/core/hooks/useProducts";
import { getProductThumbnailUrl, getPreferredInStockColor } from "@/core/utils/mediaUrlHelper";
import {
  normalizeHomepageLinkUrl,
  resolveActiveSpecialPrice,
  resolveCategoryShowcaseDefaultUrl,
} from "@store4riders/shared-utils";
import {
  extractPinnedBrowseExclusions,
  isPinnedBrowseSlot,
  mergeBrowseRidingGearSlots,
  resolveBrowseProductRating,
} from "./utils/browseGearSlots";
import { parseTouringGearQuery } from "./utils/touringGearQuery";

/**
 * HomepageModule Component
 * 
 * Entry point module for the homepage layout matching the exact Figma UI design structure.
 * Clean, module-based architecture containing purely UI components with zero frontend business logic.
 * Data is passed cleanly as structured props for maintainability and backend integration.
 */
export const HomepageModule: React.FC<{
  backendProducts?: any[];
  browseGearProducts?: any[];
  touringGearProducts?: any[];
  homepageConfig?: IHomepageConfig;
  storeReviews?: any[];
}> = ({
  backendProducts = [],
  browseGearProducts = [],
  touringGearProducts = [],
  homepageConfig: initialHomepageConfig,
  storeReviews = [],
}) => {
  const { data: liveConfig } = usePublicHomepageConfig(initialHomepageConfig);
  const homepageConfig = liveConfig || initialHomepageConfig;

  // Real client-side products query ONLY if SSR products list was empty (e.g. during Vercel cold-start)
  const hasServerProducts = Array.isArray(backendProducts) && backendProducts.length > 0;
  const { data: clientProductsData } = useProducts(
    { limit: 40 },
    { enabled: !hasServerProducts }
  );
  const backendProductsList = hasServerProducts
    ? backendProducts
    : (clientProductsData?.items || []);

  // Navigation items matching Figma structure
  const navItems: NavLinkItem[] = [
    { id: "catalog", label: "Catalog", href: "/products", hasDropdown: true },
    { id: "sale", label: "Sale", href: "/sale" },
    { id: "new-arrival", label: "New Arrival", href: "/products?sort=newest" },
    { id: "about", label: "About", href: "/about" },
  ];

  // Featured product cards matching Figma floating card elements
  const featuredCandidates = React.useMemo(() => {
    const explicitlyFeatured = backendProductsList.filter((p: any) => Boolean(p?.isFeatured));
    if (explicitlyFeatured.length >= 2) return explicitlyFeatured.slice(0, 2);
    const seen = new Set(explicitlyFeatured.map((p: any) => String(p._id || p.id || "")));
    const fill = backendProductsList.filter((p: any) => !seen.has(String(p._id || p.id || "")));
    return [...explicitlyFeatured, ...fill].slice(0, 2);
  }, [backendProductsList]);

  const featuredProducts: HeroProductCardData[] = (homepageConfig?.hero?.featuredCards && homepageConfig.hero.featuredCards.length > 0)
    ? homepageConfig.hero.featuredCards
    : featuredCandidates.map((p: any, idx: number) => {
        let effectivePrice = p.basePrice || 0;
        if (effectivePrice === 0 && Array.isArray(p.variants) && p.variants.length > 0) {
          const vp = p.variants.map((v: any) => v.price).filter((pr: number) => pr > 0);
          if (vp.length > 0) effectivePrice = Math.min(...vp);
        }
        const activeSpecial = resolveActiveSpecialPrice({
          basePrice: effectivePrice > 0 ? effectivePrice : undefined,
          specialPrice: p.specialPrice,
          specialPriceFromDate: p.specialPriceFromDate,
          specialPriceToDate: p.specialPriceToDate,
        });
        if (effectivePrice === 0 && activeSpecial && activeSpecial > 0) effectivePrice = activeSpecial;
        const displayPrice = (activeSpecial && activeSpecial > 0 && effectivePrice > 0 && activeSpecial < effectivePrice)
          ? activeSpecial : effectivePrice;

        const imageUrl = getProductThumbnailUrl(p);
        const ctaUrl = `/${p.slug || p._id}`;

        return {
          id: p._id || `feat-${idx}`,
          title: p.name,
          priceFormatted: `₹ ${Math.round(displayPrice)?.toLocaleString('en-IN') || '0'}`,
          imageUrl,
          ctaText: "SHOP NOW",
          ctaUrl,
        };
      });

  // Categories data for the new section
  const categoryData = {
    helmets: {
      id: "cat-helmets",
      title: homepageConfig?.sections?.featuredCategories?.helmets?.title || "HELMETS",
      imageUrl: homepageConfig?.sections?.featuredCategories?.helmets?.imageUrl || "/helmetcat.jpg",
      linkUrl: normalizeHomepageLinkUrl(
        homepageConfig?.sections?.featuredCategories?.helmets?.linkUrl,
        "/motorcycle-helmets"
      ),
    },
    gloves: {
      id: "cat-gloves",
      title: homepageConfig?.sections?.featuredCategories?.gloves?.title || "GLOVES",
      imageUrl: homepageConfig?.sections?.featuredCategories?.gloves?.imageUrl || "/glovescat.jpg",
      linkUrl: normalizeHomepageLinkUrl(
        homepageConfig?.sections?.featuredCategories?.gloves?.linkUrl,
        "/riding-gear/riding-gloves"
      ),
    },
    jackets: {
      id: "cat-jackets",
      title: homepageConfig?.sections?.featuredCategories?.jackets?.title || "JACKETS",
      imageUrl: homepageConfig?.sections?.featuredCategories?.jackets?.imageUrl || "/jacketcat.jpg",
      linkUrl: normalizeHomepageLinkUrl(
        homepageConfig?.sections?.featuredCategories?.jackets?.linkUrl,
        "/riding-gear/riding-jackets"
      ),
    },
  };

  // Define diverse riding gear categories to represent in BROWSE RIDING GEAR
  const categoryRules = [
    {
      label: 'RIDING BOOTS',
      matcher: (cat: string, name: string) => /boot/i.test(cat) || /boot/i.test(name),
    },
    {
      label: 'RIDING PANTS',
      matcher: (cat: string, name: string) => /pant|trouser|jean/i.test(cat) || /pant|trouser|jean/i.test(name),
    },
    {
      label: 'TAIL BAGS',
      matcher: (cat: string, name: string) => /tail\s*bag/i.test(cat) || /tail\s*bag/i.test(name),
    },
    {
      label: 'ARMOUR & GUARDS',
      matcher: (cat: string, name: string) => /knee|guard|protector|armour|armor|chest|back|hip/i.test(cat) || /knee|guard|protector|armour|armor|chest|back|hip/i.test(name),
    },
    {
      label: 'RIDING SHOES',
      matcher: (cat: string, name: string) => /shoe|sneaker/i.test(cat) || /shoe|sneaker/i.test(name),
    },
    {
      label: 'TANK BAGS',
      matcher: (cat: string, name: string) => /tank\s*bag|saddle\s*bag|pannier/i.test(cat) || /tank\s*bag|saddle\s*bag|pannier/i.test(name),
    },
    {
      label: 'HYDRATION PACKS',
      matcher: (cat: string, name: string) => /hydration|bladder|backpack/i.test(cat) || /hydration|bladder|backpack/i.test(name),
    },
    {
      label: 'RAIN GEAR',
      matcher: (cat: string, name: string) => /rain|waterproof\s*cover|monsoon/i.test(cat) || /rain|waterproof\s*cover/i.test(name),
    },
    {
      label: 'ACCESSORIES',
      matcher: (cat: string, name: string) => /mount|holder|light|flash|spec\s*easy|bungee/i.test(cat) || /mount|holder|light|flash|spec\s*easy|bungee/i.test(name),
    },
  ];

  // Helper to identify and exclude spare parts, helmets, jackets, and gloves
  const isExcludedGear = (p: any) => {
    const catStr = (p.magentoCategories || "").toLowerCase();
    const nameStr = (p.name || "").toLowerCase();
    const slugStr = (p.slug || "").toLowerCase();

    // Exclude spare parts (air filters, spark plugs, brake pads, oils, exhausts)
    if (/spare part|air filter|spark plug|brake pad|oils & lubes|exhaust/i.test(catStr) || /air filter|spark plug|iridium|exhaust/i.test(nameStr)) return true;

    // Exclude helmets, jackets, gloves
    const hasHelmet = /\b(helmet|helmets|visor|visors|pinlock)\b/i.test(catStr) || 
                      /\b(helmet|helmets|visor|visors|pinlock)\b/i.test(nameStr) ||
                      /(?:helmet|visor|pinlock)/i.test(slugStr);

    const hasJacket = /\b(jacket|jackets)\b/i.test(catStr) || 
                      /\b(jacket|jackets)\b/i.test(nameStr) ||
                      /(?:jacket|jackets)/i.test(slugStr);

    const hasGloves = /\b(glove|gloves|gauntlet)\b/i.test(catStr) || 
                      /\b(glove|gloves|gauntlet)\b/i.test(nameStr) ||
                      /(?:glove|gloves|gauntlet)/i.test(slugStr);

    return hasHelmet || hasJacket || hasGloves;
  };

  const eligibleProducts = (backendProductsList || []).filter((p: any) => !isExcludedGear(p));

  // Pick exactly 1 latest product from each category rule for maximum variety
  const diverseProducts: any[] = [];
  const usedIds = new Set<string>();

  categoryRules.forEach(rule => {
    const match = eligibleProducts.find((p: any) => 
      !usedIds.has(p._id) && 
      rule.matcher((p.magentoCategories || "").toLowerCase(), (p.name || "").toLowerCase())
    );
    if (match) {
      diverseProducts.push({ ...match, displayCategory: rule.label });
      usedIds.add(match._id);
    }
  });

  // If fewer than 8, backfill with remaining eligible products without duplicates
  if (diverseProducts.length < 8) {
    categoryRules.forEach(rule => {
      if (diverseProducts.length >= 8) return;
      const match = eligibleProducts.find((p: any) => 
        !usedIds.has(p._id) && 
        rule.matcher((p.magentoCategories || "").toLowerCase(), (p.name || "").toLowerCase())
      );
      if (match) {
        diverseProducts.push({ ...match, displayCategory: rule.label });
        usedIds.add(match._id);
      }
    });
  }

  const resolveProductRating = resolveBrowseProductRating;

  const resolveConfiguredItemRating = (configured: any): number => {
    const urlPath = (configured?.productUrl || "").split("?")[0].replace(/^\//, "").trim();
    if (urlPath && backendProductsList.length > 0) {
      const matched = backendProductsList.find(
        (p: any) => p.slug === urlPath || String(p._id) === urlPath || String(p.id) === String(configured?.id)
      );
      if (matched) return resolveProductRating(matched);
    }
    return 0;
  };

  // 8 slots 1-to-1 mapped: manually pinned slots stay fixed; empty slots auto-pick randomly across hot categories
  const configuredItems = homepageConfig?.sections?.browseCategories?.items;
  const configuredList = Array.isArray(configuredItems) ? configuredItems : [];
  const allBrowseSlotsPinned = configuredList.slice(0, 8).filter(isPinnedBrowseSlot).length >= 8;

  const pinnedExclude = React.useMemo(
    () => extractPinnedBrowseExclusions(configuredList),
    [configuredList]
  );

  const hasServerBrowseGear = Array.isArray(browseGearProducts) && browseGearProducts.length > 0;
  const { data: randomBrowseProducts } = useBrowseRidingGear({
    limit: 8,
    excludeIds: pinnedExclude.ids,
    excludeSlugs: pinnedExclude.slugs,
    initialData: hasServerBrowseGear ? browseGearProducts : undefined,
    enabled: !allBrowseSlotsPinned && !hasServerBrowseGear,
  });

  const autoSourceProducts =
    Array.isArray(randomBrowseProducts) && randomBrowseProducts.length > 0
      ? randomBrowseProducts
      : diverseProducts;

  const finalBrowseProducts: BrowseProductData[] = mergeBrowseRidingGearSlots({
    configuredItems: configuredList,
    autoProducts: autoSourceProducts,
    resolveConfiguredRating: resolveConfiguredItemRating,
  });

  // Support Admin Panel custom touring gear item assignments and link-aware auto-curation
  const configuredTouringItems = homepageConfig?.sections?.touringGear?.items;
  const configuredTouringList = Array.isArray(configuredTouringItems) ? configuredTouringItems : [];
  const allTouringSlotsPinned =
    configuredTouringList.slice(0, 4).filter(isPinnedBrowseSlot).length >= 4;

  const touringSeeMoreLink = normalizeHomepageLinkUrl(
    homepageConfig?.sections?.touringGear?.seeMoreLink,
    "/products?q=touring"
  );
  const initialTouringSeeMoreLink = normalizeHomepageLinkUrl(
    initialHomepageConfig?.sections?.touringGear?.seeMoreLink,
    "/products?q=touring"
  );
  const touringQuery = React.useMemo(
    () => parseTouringGearQuery(touringSeeMoreLink, 4),
    [touringSeeMoreLink]
  );

  const hasMatchingServerTouring =
    Array.isArray(touringGearProducts) &&
    touringGearProducts.length > 0 &&
    touringSeeMoreLink === initialTouringSeeMoreLink;

  const { data: clientTouringData } = useProducts(
    {
      category: touringQuery?.category,
      search: touringQuery?.search,
      limit: touringQuery?.limit ?? 4,
    },
    {
      enabled: Boolean(touringQuery) && !allTouringSlotsPinned && !hasMatchingServerTouring,
    }
  );

  // When the See More link targets a specific category or search (e.g. /gadgets),
  // strictly display products from that backend query and never substitute unrelated items.
  const matchedTouring = touringQuery
    ? (hasMatchingServerTouring ? touringGearProducts : (clientTouringData?.items || []))
    : (backendProductsList || []).filter((p: any) => {
        const catStr = (p.magentoCategories || "").toLowerCase();
        const nameStr = (p.name || "").toLowerCase();
        return (
          catStr.includes("touring") ||
          nameStr.includes("touring") ||
          catStr.includes("adventure") ||
          nameStr.includes("adventure") ||
          catStr.includes("luggage") ||
          catStr.includes("bag") ||
          catStr.includes("boot") ||
          nameStr.includes("waterproof")
        );
      });

  const finalTouringList = touringQuery
    ? matchedTouring.slice(0, 4)
    : matchedTouring.length >= 4
      ? matchedTouring.slice(0, 4)
      : [
          ...matchedTouring,
          ...(backendProductsList || []).filter(
            (p: any) => !matchedTouring.some((m: any) => m._id === p._id)
          ),
        ].slice(0, 4);

  const touringProducts: BrowseProductData[] = finalTouringList.length > 0
    ? finalTouringList.map((p: any, idx: number) => {
        let effectivePrice = p.basePrice || 0;
        if (effectivePrice === 0 && Array.isArray(p.variants) && p.variants.length > 0) {
          const vp = p.variants.map((v: any) => v.price).filter((pr: number) => pr > 0);
          if (vp.length > 0) effectivePrice = Math.min(...vp);
        }
        const activeSpecial = resolveActiveSpecialPrice({
          basePrice: effectivePrice > 0 ? effectivePrice : undefined,
          specialPrice: p.specialPrice,
          specialPriceFromDate: p.specialPriceFromDate,
          specialPriceToDate: p.specialPriceToDate,
        });
        if (effectivePrice === 0 && activeSpecial && activeSpecial > 0) effectivePrice = activeSpecial;
        const displayPrice = (activeSpecial && activeSpecial > 0 && effectivePrice > 0 && activeSpecial < effectivePrice)
          ? activeSpecial : effectivePrice;
        const catParts = (p.magentoCategories || "").split(",")[0].split("/");
        const catName = catParts.filter((c: string) => !c.toLowerCase().includes("root")).pop()?.trim() || "TOURING GEAR";
        const imageUrl = getProductThumbnailUrl(p);
        const productUrl = `/${p.slug || p._id}`;

        return {
          id: p._id || p.id || `tour-${idx}`,
          category: catName.toUpperCase(),
          name: p.name,
          priceFormatted: `₹ ${Math.round(displayPrice)?.toLocaleString('en-IN') || '0'}`,
          imageUrl,
          rating: resolveProductRating(p),
          productUrl,
        };
      })
    : [];

  const hasConfiguredTouring = configuredTouringList.some(isPinnedBrowseSlot);

  const finalTouringProducts: BrowseProductData[] = hasConfiguredTouring
    ? Array.from({ length: 4 }, (_, idx) => {
        const configured = configuredTouringList[idx];
        if (configured && isPinnedBrowseSlot(configured)) {
          return {
            id: configured.id || `custom-touring-${idx + 1}`,
            category: (configured.category || "TOURING GEAR").toUpperCase(),
            name: configured.name || "",
            priceFormatted: configured.priceFormatted || "₹ 0",
            imageUrl: configured.imageUrl || "/no-image.svg",
            rating: resolveConfiguredItemRating(configured),
            productUrl: configured.productUrl || "/products",
          };
        }
        return touringProducts[idx] || touringProducts[0];
      }).filter((item): item is BrowseProductData => Boolean(item))
    : touringProducts;

  // Curate real products for the 4 Category Showcase cards (supports Admin Panel custom images & links)
  const categoryShowcaseCards: CategoryShowcaseCardData[] = React.useMemo(() => {
    const configuredCards = homepageConfig?.sections?.categoryShowcase?.cards;

    const bootProd = (backendProductsList || []).find((p: any) => {
      const cat = (p.magentoCategories || "").toLowerCase();
      const name = (p.name || "").toLowerCase();
      return (/boot/i.test(cat) || /boot/i.test(name)) && p.images?.[0]?.url;
    });

    const pantProd = (backendProductsList || []).find((p: any) => {
      const cat = (p.magentoCategories || "").toLowerCase();
      const name = (p.name || "").toLowerCase();
      return (/pant|trouser|jean/i.test(cat) || /pant|trouser|jean/i.test(name)) && p.images?.[0]?.url;
    });

    const luggageProd = (backendProductsList || []).find((p: any) => {
      const cat = (p.magentoCategories || "").toLowerCase();
      const name = (p.name || "").toLowerCase();
      return (/luggage|bag|tail/i.test(cat) || /luggage|bag|tail/i.test(name)) && p.images?.[0]?.url;
    });

    const nonAccessoryMediaRegex =
      /\b(communicators?|communication\s*systems?|intercoms?|bluetooth|headsets?|earphones?|action\s*cams?|gopro|insta360|osmo|helmets?|jackets?|pants?|gloves?|boots?|jerseys?|t-?shirts?|hoodies?|bags?|luggage)\b/i;

    const sparesProd = (backendProductsList || []).find((p: any) => {
      const cat = (p.magentoCategories || "").toLowerCase();
      const name = (p.name || "").toLowerCase();
      if (nonAccessoryMediaRegex.test(cat) || nonAccessoryMediaRegex.test(name)) {
        return false;
      }
      const accessoryMatch =
        /\b(spares?|auxiliary\s*lights?|fog\s*lights?|chains?|chain\s*(?:lube|cleaner|wax)|air\s*filters?|oil\s*filters?|spark\s*plugs?|lubricants?|bike\s*accessories)\b/i;
      return (accessoryMatch.test(cat) || accessoryMatch.test(name)) && p.images?.[0]?.url;
    });

    const defaultCards: CategoryShowcaseCardData[] = [
      {
        id: "boots",
        title: "RIDING BOOTS",
        description: "Short biking boots, sports riding shoes and off-road boots with ankle and shin protection.",
        linkUrl: "/riding-gear/motorcycle-riding-boots",
        imageUrl: bootProd ? getProductThumbnailUrl(bootProd) : "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/f/o/forma-viper-urban-motorcycle-riding-boots-black.jpg",
        placeholderText: "PHOTO: RIDING BOOTS",
      },
      {
        id: "pants",
        title: "RIDING PANTS",
        description: "Riding pants, riding jeans and touring pants with removable knee and hip armour.",
        linkUrl: "/riding-gear/riding-pants",
        imageUrl: pantProd ? getProductThumbnailUrl(pantProd) : "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/r/y/rynox-adventour-s2-riding-pants-black.jpg",
        placeholderText: "PHOTO: RIDING PANTS WITH KNEE ARMOUR",
      },
      {
        id: "luggage",
        title: "MOTORCYCLE LUGGAGE",
        description: "Tank bags, saddle bags, tail bags and top boxes for weekend rides and long tours.",
        linkUrl: "/motorcycle-bags-bike-luggage",
        imageUrl: luggageProd ? getProductThumbnailUrl(luggageProd) : "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/b/b/bbg_hybrid_tail_bag.jpg",
        placeholderText: "PHOTO: TAIL BAG ON A TOURING BIKE",
      },
      {
        id: "accessories-spares",
        title: "BIKE ACCESSORIES AND SPARES",
        description: "Auxiliary lights, spark plugs, performance air filters, chains and chain care. New to chain maintenance? Start with our ",
        linkUrl: "/motorcycle-accessories-online",
        imageUrl: sparesProd ? getProductThumbnailUrl(sparesProd) : "https://s3.ap-south-2.amazonaws.com/store4riders/brand-logos/rolon.jpg",
        placeholderText: "PHOTO: AUXILIARY LIGHTS AND CHAIN CARE",
        guideLinkText: "chain lubing guide.",
        guideLinkUrl: "/products?q=chain+lube",
      },
    ];

    if (configuredCards && configuredCards.length > 0) {
      return defaultCards.map((defCard, idx) => {
        const custom = configuredCards[idx];
        if (!custom) return defCard;
        const normalizedCustomLink = normalizeHomepageLinkUrl(
          custom.linkUrl,
          resolveCategoryShowcaseDefaultUrl(custom) || defCard.linkUrl
        );
        const normalizedGuideLinkUrl =
          custom.guideLinkUrl !== undefined
            ? normalizeHomepageLinkUrl(custom.guideLinkUrl, defCard.guideLinkUrl || "")
            : defCard.guideLinkUrl;
        return {
          id: custom.id || defCard.id,
          title: custom.title || defCard.title,
          description: custom.description !== undefined ? custom.description : defCard.description,
          linkUrl: normalizedCustomLink || defCard.linkUrl,
          imageUrl: custom.imageUrl || defCard.imageUrl,
          placeholderText: custom.placeholderText || defCard.placeholderText,
          guideLinkText: custom.guideLinkText !== undefined ? custom.guideLinkText : defCard.guideLinkText,
          guideLinkUrl: normalizedGuideLinkUrl,
          badgeText: custom.badgeText !== undefined ? custom.badgeText : (defCard.badgeText || "TOP"),
        };
      });
    }

    return defaultCards;
  }, [backendProductsList, homepageConfig]);

  // Curate products for Riders' Favourites section (supports Admin Panel custom images & assigned items)
  const ridersFavouritesProducts: RidersFavouritesProductData[] = React.useMemo(() => {
    const configuredItems = homepageConfig?.sections?.ridersFavourites?.items;
    if (configuredItems && configuredItems.length > 0) {
      const validCustomItems = configuredItems.filter(
        (it) => it && (it.name || it.imageUrl || (it.productUrl && it.productUrl !== "/products"))
      );
      if (validCustomItems.length > 0) {
        return configuredItems.slice(0, 4).map((it, idx) => ({
          id: it.id || `fav-${idx + 1}`,
          name: it.name || "[PRODUCT NAME]",
          brand: it.brand || "STORE4RIDERS",
          priceFormatted: it.priceFormatted || "₹ 0",
          imageUrl: it.imageUrl || undefined,
          rating: resolveConfiguredItemRating(it),
          productUrl: it.productUrl || "/products",
        }));
      }
    }

    if (!backendProductsList || backendProductsList.length === 0) return [];

    const helmet = backendProductsList.find((p: any) => {
      const cat = (p.magentoCategories || "").toLowerCase();
      const name = (p.name || "").toLowerCase();
      return (/helmet|visor/i.test(cat) || /helmet|visor/i.test(name)) && p.images?.[0]?.url;
    });

    const jacket = backendProductsList.find((p: any) => {
      const cat = (p.magentoCategories || "").toLowerCase();
      const name = (p.name || "").toLowerCase();
      return (/jacket/i.test(cat) || /jacket/i.test(name)) && p.images?.[0]?.url;
    });

    const glove = backendProductsList.find((p: any) => {
      const cat = (p.magentoCategories || "").toLowerCase();
      const name = (p.name || "").toLowerCase();
      return (/glove|gauntlet/i.test(cat) || /glove|gauntlet/i.test(name)) && p.images?.[0]?.url;
    });

    const gadget = backendProductsList.find((p: any) => {
      const cat = (p.magentoCategories || "").toLowerCase();
      const name = (p.name || "").toLowerCase();
      return (
        /intercom|mount|light|spares|gadget|camera|luggage|bag|lock|charger|bluetooth|gps/i.test(cat) ||
        /intercom|mount|light|spares|gadget|camera|luggage|bag|lock|charger|bluetooth|gps/i.test(name)
      ) && p.images?.[0]?.url;
    });

    const selectedSet = new Set<string>();
    const combined: any[] = [];

    [helmet, jacket, glove, gadget].filter(Boolean).forEach((p) => {
      if (!selectedSet.has(p._id)) {
        selectedSet.add(p._id);
        combined.push(p);
      }
    });

    // Fill up to 4 distinct items with valid images if any category had no match
    if (combined.length < 4) {
      for (const p of backendProductsList) {
        if (!selectedSet.has(p._id) && p.images?.[0]?.url) {
          selectedSet.add(p._id);
          combined.push(p);
          if (combined.length === 4) break;
        }
      }
    }

    return combined.slice(0, 4).map((p: any, idx: number) => {
      let effectivePrice = p.basePrice || 0;
      if (effectivePrice === 0 && Array.isArray(p.variants) && p.variants.length > 0) {
        const vp = p.variants.map((v: any) => v.price).filter((pr: number) => pr > 0);
        if (vp.length > 0) effectivePrice = Math.min(...vp);
      }
      const activeSpecial = resolveActiveSpecialPrice({
        basePrice: effectivePrice > 0 ? effectivePrice : undefined,
        specialPrice: p.specialPrice,
        specialPriceFromDate: p.specialPriceFromDate,
        specialPriceToDate: p.specialPriceToDate,
      });
      if (effectivePrice === 0 && activeSpecial && activeSpecial > 0) effectivePrice = activeSpecial;
      const displayPrice = (activeSpecial && activeSpecial > 0 && effectivePrice > 0 && activeSpecial < effectivePrice)
        ? activeSpecial : effectivePrice;

      const imageUrl = getProductThumbnailUrl(p);
      const productUrl = `/${p.slug || p._id}`;

      return {
        id: p._id || p.id || `fav-${idx}`,
        name: p.name,
        brand: p.brand || "STORE4RIDERS",
        priceFormatted: `₹ ${Math.round(displayPrice)?.toLocaleString('en-IN') || '0'}`,
        imageUrl,
        rating: resolveProductRating(p),
        productUrl,
      };
    });
  }, [backendProductsList, homepageConfig]);

  const hasServerReviews = Array.isArray(storeReviews) && storeReviews.length > 0;
  const { data: storeReviewsQuery } = useStoreReviews({
    random: true,
    limit: 10,
    initialData: hasServerReviews ? storeReviews : undefined,
    enabled: !hasServerReviews,
  });
  const fetchedStoreReviews = React.useMemo(() => {
    const queryReviews = storeReviewsQuery?.pages.flatMap((p) => p.data) || [];
    return queryReviews.length > 0 ? queryReviews : (hasServerReviews ? storeReviews : []);
  }, [storeReviewsQuery, hasServerReviews, storeReviews]);

  const testimonialsData: TestimonialData[] = React.useMemo(() => {
    if (!fetchedStoreReviews || fetchedStoreReviews.length === 0) return [];

    return fetchedStoreReviews.slice(0, 20).map((r: any, idx: number) => ({
      id: r._id || r.id || r.externalId || `store-review-${idx}`,
      authorName: r.author,
      date: r.date,
      rating: r.rating || 5,
      content: r.text,
      verified: true,
      link: r.link,
      avatarUrl: r.avatarUrl,
    }));
  }, [fetchedStoreReviews]);

  // Background image using the provided heropic1.jpg from public folder
  const heroBgImage = "/heropic1.jpg";

  return (
    <div className="w-full min-h-screen flex flex-col font-sans bg-neutral-100 antialiased selection:bg-amber-800 selection:text-white">
      {/* 1. Top Announcement Bar */}
      {homepageConfig?.sections?.topBanner?.isEnabled !== false && (
        <header>
          <TopBanner
            message={homepageConfig?.sections?.topBanner?.message || "Discount 20% For New Member,"}
            highlightText={homepageConfig?.sections?.topBanner?.highlightText || "ONLY FOR TODAY!!"}
            bannerUrl={homepageConfig?.sections?.topBanner?.linkUrl}
          />
        </header>
      )}

      {/* Main Content Area */}
      <main className="flex-1 w-full">
        {/* Hero Container with Header overlay */}
        <div className="relative w-full bg-neutral-200">
          {/* 2. Header Navigation */}
          <Navbar
            logoText="Store4Riders"
            theme="dark"
            hasTopBanner={homepageConfig?.sections?.topBanner?.isEnabled !== false}
          />

          <HeroSection
            subtitle={homepageConfig?.hero?.subtitle || "BROWSE THE COLLECTION"}
            title={homepageConfig?.hero?.title || "RIDING GEAR THAT KEEPS YOU SAFE"}
            bgImageUrl={homepageConfig?.hero?.bgImages?.[0] || heroBgImage}
            bgImageUrls={homepageConfig?.hero?.bgImages?.length ? homepageConfig.hero.bgImages : ["/heropic1.jpg", "/heropic2.jpg"]}
            slides={
              Array.isArray(homepageConfig?.hero?.slides)
                ? homepageConfig.hero.slides.map((s) => ({
                    ...s,
                    ctaLink: normalizeHomepageLinkUrl(
                      s?.ctaLink,
                      normalizeHomepageLinkUrl(homepageConfig?.hero?.ctaLink, "/products")
                    ),
                  }))
                : homepageConfig?.hero?.slides
            }
            showOverlay={homepageConfig?.hero?.showOverlay}
            featuredProducts={featuredProducts}
            ctaText={homepageConfig?.hero?.ctaText || "Shop Now"}
            ctaLink={normalizeHomepageLinkUrl(homepageConfig?.hero?.ctaLink, "/products")}
          />
        </div>

        {/* 4. Featured Categories (3 Equal Cards Grid) */}
        <FeaturedCategories
          title={homepageConfig?.sections?.featuredCategories?.sectionTitle || "SHOP BY CATEGORY"}
          categories={categoryData}
        />

        {/* 5. Browse Products Section (Scrollable Carousel with Arrows) */}
        <BrowseProductsSection
          title={
            homepageConfig?.sections?.browseCategories?.sectionTitle &&
            homepageConfig.sections.browseCategories.sectionTitle !== "BROWSE RIDING GEAR CATEGORIES"
              ? homepageConfig.sections.browseCategories.sectionTitle
              : "BROWSE RIDING GEAR"
          }
          products={finalBrowseProducts}
          mobileLayout="scroll"
        />

        {/* 6. Touring Gear Section - 2x2 vertical grid on mobile, horizontal row on desktop */}
        <BrowseProductsSection
          title={homepageConfig?.sections?.touringGear?.sectionTitle || "BEST GEAR FOR TOURING"}
          products={finalTouringProducts}
          showSeeMore={true}
          seeMoreText={homepageConfig?.sections?.touringGear?.seeMoreText || "SEE MORE"}
          seeMoreLink={touringSeeMoreLink}
          mobileLayout="grid"
        />

        {/* 7. Social Media / Store4Riders on Insta Section */}
        <SocialMediaSection
          title={
            homepageConfig?.sections?.socialMedia?.sectionTitle &&
            homepageConfig.sections.socialMedia.sectionTitle.toUpperCase() !== "INSTA REELS"
              ? homepageConfig.sections.socialMedia.sectionTitle
              : "Store4Riders on Insta"
          }
          subtitle={homepageConfig?.sections?.socialMedia?.sectionSubtitle}
          instagramHandle={homepageConfig?.sections?.socialMedia?.instagramHandle}
          instagramProfileUrl={homepageConfig?.sections?.socialMedia?.instagramProfileUrl}
          profileName={homepageConfig?.sections?.socialMedia?.profileName}
          bio={homepageConfig?.sections?.socialMedia?.bio}
          websiteUrl={homepageConfig?.sections?.socialMedia?.websiteUrl}
          followersCount={homepageConfig?.sections?.socialMedia?.followersCount}
          followingCount={homepageConfig?.sections?.socialMedia?.followingCount}
          postsCount={homepageConfig?.sections?.socialMedia?.postsCount}
          profileAvatarUrl={homepageConfig?.sections?.socialMedia?.profileAvatarUrl}
          reels={homepageConfig?.sections?.socialMedia?.reels}
          reelImages={homepageConfig?.sections?.socialMedia?.reelImages}
          bannerTop={
            homepageConfig?.sections?.socialMedia?.bannerTop
              ? {
                  ...homepageConfig.sections.socialMedia.bannerTop,
                  linkUrl: normalizeHomepageLinkUrl(
                    homepageConfig.sections.socialMedia.bannerTop.linkUrl,
                    "/riding-gear/motorcycle-riding-boots"
                  ),
                }
              : undefined
          }
          bannerBottom={
            homepageConfig?.sections?.socialMedia?.bannerBottom
              ? {
                  ...homepageConfig.sections.socialMedia.bannerBottom,
                  linkUrl: normalizeHomepageLinkUrl(
                    homepageConfig.sections.socialMedia.bannerBottom.linkUrl,
                    "/motorcycle-bags-bike-luggage"
                  ),
                }
              : undefined
          }
        />

        {/* 8. Testimonials Section */}
        <TestimonialsSection
          title={homepageConfig?.sections?.testimonials?.sectionTitle || "WHAT CUSTOMERS SAY ABOUT US"}
          testimonials={testimonialsData}
        />

        {/* 9. Rider's Essential Gear Section (Boots, Pants, Luggage, Accessories & Spares) */}
        <CategoryShowcaseSection
          title={homepageConfig?.sections?.categoryShowcase?.sectionTitle || "RIDER'S ESSENTIAL GEAR"}
          subtitle={homepageConfig?.sections?.categoryShowcase?.subtitle}
          cards={categoryShowcaseCards}
          bottomNoteText={homepageConfig?.sections?.categoryShowcase?.bottomNoteText ?? "Looking for motocross kit? Browse "}
          bottomNoteLinkText={homepageConfig?.sections?.categoryShowcase?.bottomNoteLinkText ?? "off-road and motocross gear."}
          bottomNoteLinkUrl={normalizeHomepageLinkUrl(
            homepageConfig?.sections?.categoryShowcase?.bottomNoteLinkUrl,
            "/products?q=motocross"
          )}
        />

        {/* 10. Riders' Favourites Section (4 Real Best Sellers across Helmets, Jackets, Gloves, Gadgets) */}
        <RidersFavouritesSection
          title={homepageConfig?.sections?.ridersFavourites?.sectionTitle || "RIDERS' FAVOURITES"}
          subtitle={homepageConfig?.sections?.ridersFavourites?.subtitle}
          products={ridersFavouritesProducts}
        />
      </main>

      {/* 9. Footer */}
      <Footer />
    </div>
  );
};

export default HomepageModule;
