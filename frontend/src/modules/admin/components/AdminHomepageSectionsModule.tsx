"use client";

import React, { useState, useEffect } from "react";
import CdnImage from "@/components/ui/CdnImage";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import {
  Save,
  Eye,
  FolderTree,
  Compass,
  Luggage,
  Instagram,
  MessageSquareQuote,
  Megaphone,
  Loader2,
  CheckCircle2,
  ChevronRight,
  Layers,
  Tag,
  ExternalLink,
  Info,
  Search,
  Upload,
  Sliders,
  Trash2,
  Plus,
  RefreshCw,
  Box,
  ChevronDown,
  ChevronUp,
  Film,
  Play,
  Video,
  Heart,
  Clock,
  AlertTriangle,
  Sparkles,
  Shield,
  Star,
} from "lucide-react";
import { useHomepageConfig, useUpdateHomepageSections } from "@/core/hooks/useHomepage";
import { useSyncInstagramFeed } from "@/core/hooks/useInstagramSync";
import {
  IHomepageSectionsConfig,
  IBrowseProductItem,
  IInstagramReel,
  ICategoryShowcaseCardConfig,
  IRidersFavouritesItem,
} from "@store4riders/shared-types";
import {
  normalizeHomepageLinkUrl,
  resolveCategoryShowcaseDefaultUrl,
} from "@store4riders/shared-utils";
import { ImageUploadWebP } from "./ImageUploadWebP";
import { MultiImageUploadWebP } from "./MultiImageUploadWebP";
import { LinkSelectorInput } from "./LinkSelectorInput";
import { ProductCategoryPicker, SelectedItemData } from "./ProductCategoryPicker";
import { ReelEditorModal } from "./ReelEditorModal";
import { toast } from "sonner";

const DEFAULT_SHOWCASE_CARDS: ICategoryShowcaseCardConfig[] = [
  {
    id: "boots",
    title: "RIDING BOOTS",
    description: "Short biking boots, sports riding shoes and off-road boots with ankle and shin protection.",
    linkUrl: "/riding-gear/motorcycle-riding-boots",
    imageUrl: "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/f/o/forma-viper-urban-motorcycle-riding-boots-black.jpg",
    placeholderText: "PHOTO: RIDING BOOTS",
    badgeText: "TOP",
  },
  {
    id: "pants",
    title: "RIDING PANTS",
    description: "Riding pants, riding jeans and touring pants with removable knee and hip armour.",
    linkUrl: "/riding-gear/riding-pants",
    imageUrl: "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/r/y/rynox-adventour-s2-riding-pants-black.jpg",
    placeholderText: "PHOTO: RIDING PANTS WITH KNEE ARMOUR",
    badgeText: "TOP",
  },
  {
    id: "luggage",
    title: "MOTORCYCLE LUGGAGE",
    description: "Tank bags, saddle bags, tail bags and top boxes for weekend rides and long tours.",
    linkUrl: "/motorcycle-bags-bike-luggage",
    imageUrl: "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/b/b/bbg_hybrid_tail_bag.jpg",
    placeholderText: "PHOTO: TAIL BAG ON A TOURING BIKE",
    badgeText: "TOP",
  },
  {
    id: "accessories-spares",
    title: "BIKE ACCESSORIES AND SPARES",
    description: "Auxiliary lights, spark plugs, performance air filters, chains and chain care. New to chain maintenance? Start with our ",
    linkUrl: "/motorcycle-accessories-online",
    imageUrl: "https://s3.ap-south-2.amazonaws.com/store4riders/brand-logos/rolon.jpg",
    placeholderText: "PHOTO: AUXILIARY LIGHTS AND CHAIN CARE",
    guideLinkText: "chain lubing guide.",
    guideLinkUrl: "/products?q=chain+lube",
    badgeText: "TOP",
  },
];

export function AdminHomepageSectionsModule() {
  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab");

  const { data: config, isLoading, isError } = useHomepageConfig();
  const updateMutation = useUpdateHomepageSections();
  const syncInstagramMutation = useSyncInstagramFeed();

  const [activeSection, setActiveSection] = useState<string>(tabParam || "featuredCategories");

  useEffect(() => {
    if (tabParam) {
      setActiveSection(tabParam);
    }
  }, [tabParam]);

  // Section 2: Browse Riding Gear Modal & Edit State
  const [pickerSlotIdx, setPickerSlotIdx] = useState<number | null>(null);
  const [editingSlotIdx, setEditingSlotIdx] = useState<number | null>(null);

  // Section: Riders' Favourites Modal & Edit State
  const [favPickerSlotIdx, setFavPickerSlotIdx] = useState<number | null>(null);
  const [favEditingSlotIdx, setFavEditingSlotIdx] = useState<number | null>(null);

  // Section: Rider's Essential Gear (Showcase) Picker State
  const [showcasePickerSlotIdx, setShowcasePickerSlotIdx] = useState<number | null>(null);

  // Section: Touring Gear Modal & Edit State
  const [touringPickerSlotIdx, setTouringPickerSlotIdx] = useState<number | null>(null);
  const [touringEditingSlotIdx, setTouringEditingSlotIdx] = useState<number | null>(null);

  // Section 4: Instagram Reels Modal & Edit State
  const [isReelModalOpen, setIsReelModalOpen] = useState<boolean>(false);
  const [editingReelIdx, setEditingReelIdx] = useState<number | null>(null);

  // Local state for all sections (excluding Hero)
  const [sectionsState, setSectionsState] = useState<IHomepageSectionsConfig>({
    topBanner: {
      message: "MID SEASON SALE: 20% OFF ALL GEAR",
      highlightText: "LIMITED TIME",
      isEnabled: true,
      linkUrl: "/products",
    },
    featuredCategories: {
      sectionTitle: "SHOP BY CATEGORY",
      helmets: {
        title: "HELMETS",
        imageUrl: "/helmetcat.jpg",
        linkUrl: "/motorcycle-helmets",
      },
      gloves: {
        title: "GLOVES",
        imageUrl: "/glovescat.jpg",
        linkUrl: "/riding-gear/riding-gloves",
      },
      jackets: {
        title: "JACKETS",
        imageUrl: "/jacketcat.jpg",
        linkUrl: "/riding-gear/riding-jackets",
      },
    },
    browseCategories: {
      sectionTitle: "BROWSE RIDING GEAR",
      items: [],
    },
    touringGear: {
      sectionTitle: "BEST GEAR FOR TOURING",
      seeMoreText: "SEE MORE",
      seeMoreLink: "/products?q=touring",
      items: [],
    },
    categoryShowcase: {
      sectionTitle: "RIDER'S ESSENTIAL GEAR",
      subtitle: "",
      bottomNoteText: "Looking for motocross kit? Browse ",
      bottomNoteLinkText: "off-road and motocross gear.",
      bottomNoteLinkUrl: "/products?q=motocross",
      cards: DEFAULT_SHOWCASE_CARDS,
    },
    ridersFavourites: {
      sectionTitle: "RIDERS' FAVOURITES",
      subtitle: "",
      items: [
        { id: "fav-1", name: "", brand: "STORE4RIDERS", priceFormatted: "", imageUrl: "", productUrl: "/products" },
        { id: "fav-2", name: "", brand: "STORE4RIDERS", priceFormatted: "", imageUrl: "", productUrl: "/products" },
        { id: "fav-3", name: "", brand: "STORE4RIDERS", priceFormatted: "", imageUrl: "", productUrl: "/products" },
        { id: "fav-4", name: "", brand: "STORE4RIDERS", priceFormatted: "", imageUrl: "", productUrl: "/products" },
      ],
    },
    socialMedia: {
      sectionTitle: "Store4Riders on Insta",
      sectionSubtitle: "",
      instagramHandle: "store4riders",
      instagramProfileUrl: "https://www.instagram.com/store4riders/",
      reels: [],
      lastSyncedAt: "",
      reelImages: [
        "/reel-1.jpg",
        "/reel-2.jpg",
        "/reel-3.jpg",
        "/reel-4.jpg",
        "/reel-5.jpg",
        "/reel-6.jpg",
      ],
      bannerTop: {
        imageUrl: "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/f/o/forma-viper-urban-motorcycle-riding-boots-black.jpg",
        linkUrl: "/riding-gear/motorcycle-riding-boots",
        title: "RIDING BOOTS",
        subtitle: "CE Certified Protection",
        description: "Explore track, adventure, and urban riding boots from top brands.",
        buttonText: "SHOP NOW",
        imagePosition: "center" as "top" | "center" | "bottom",
      },
      bannerBottom: {
        imageUrl: "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/b/b/bbg_hybrid_tail_bag.jpg",
        linkUrl: "/motorcycle-bags-bike-luggage",
        title: "MOTORCYCLE LUGGAGE",
        subtitle: "Tail Bags, Saddlebags & Tank Bags",
        description: "Heavy-duty waterproof luggage engineered for touring and daily rides.",
        buttonText: "EXPLORE NOW",
        imagePosition: "center" as "top" | "center" | "bottom",
      },
    },
    testimonials: {
      sectionTitle: "LOVED BY 50,000+ RIDERS",
    },
  });

  // Populate from fetched config
  useEffect(() => {
    if (config?.sections) {
      setSectionsState((prev) => {
        const loadedHelmets = config.sections?.featuredCategories?.helmets;
        const normalizedHelmetsUrl = normalizeHomepageLinkUrl(
          loadedHelmets?.linkUrl,
          "/motorcycle-helmets"
        );

        const loadedGloves = config.sections?.featuredCategories?.gloves;
        const normalizedGlovesUrl = normalizeHomepageLinkUrl(
          loadedGloves?.linkUrl,
          "/riding-gear/riding-gloves"
        );

        const loadedJackets = config.sections?.featuredCategories?.jackets;
        const normalizedJacketsUrl = normalizeHomepageLinkUrl(
          loadedJackets?.linkUrl,
          "/riding-gear/riding-jackets"
        );

        const rawShowcaseCards =
          config.sections?.categoryShowcase?.cards && config.sections.categoryShowcase.cards.length > 0
            ? config.sections.categoryShowcase.cards
            : (prev.categoryShowcase?.cards || DEFAULT_SHOWCASE_CARDS);

        const normalizedShowcaseCards = rawShowcaseCards.map((card, idx) => {
          const fallbackDefault =
            resolveCategoryShowcaseDefaultUrl(card) ||
            DEFAULT_SHOWCASE_CARDS[idx]?.linkUrl ||
            "/products";
          return {
            ...card,
            linkUrl: normalizeHomepageLinkUrl(card?.linkUrl, fallbackDefault),
          };
        });

        const normalizedBannerTopLink = normalizeHomepageLinkUrl(
          config.sections?.socialMedia?.bannerTop?.linkUrl ?? prev.socialMedia?.bannerTop?.linkUrl,
          "/riding-gear/motorcycle-riding-boots"
        );
        const normalizedBannerBottomLink = normalizeHomepageLinkUrl(
          config.sections?.socialMedia?.bannerBottom?.linkUrl ?? prev.socialMedia?.bannerBottom?.linkUrl,
          "/motorcycle-bags-bike-luggage"
        );

        return {
          ...prev,
          ...config.sections,
          featuredCategories: {
            ...prev.featuredCategories,
            ...config.sections?.featuredCategories,
            helmets: {
              ...prev.featuredCategories.helmets,
              ...loadedHelmets,
              linkUrl: normalizedHelmetsUrl,
            },
            gloves: {
              ...prev.featuredCategories.gloves,
              ...loadedGloves,
              linkUrl: normalizedGlovesUrl,
            },
            jackets: {
              ...prev.featuredCategories.jackets,
              ...loadedJackets,
              linkUrl: normalizedJacketsUrl,
            },
          },
          browseCategories: {
            ...prev.browseCategories,
            ...config.sections?.browseCategories,
            items: config.sections?.browseCategories?.items || [],
          },
          touringGear: {
            ...prev.touringGear,
            ...config.sections?.touringGear,
            items: config.sections?.touringGear?.items || [],
          },
          categoryShowcase: {
            sectionTitle: config.sections?.categoryShowcase?.sectionTitle || "RIDER'S ESSENTIAL GEAR",
            subtitle: config.sections?.categoryShowcase?.subtitle || "",
            bottomNoteText: config.sections?.categoryShowcase?.bottomNoteText ?? "Looking for motocross kit? Browse ",
            bottomNoteLinkText: config.sections?.categoryShowcase?.bottomNoteLinkText ?? "off-road and motocross gear.",
            bottomNoteLinkUrl: normalizeHomepageLinkUrl(
              config.sections?.categoryShowcase?.bottomNoteLinkUrl,
              "/products?q=motocross"
            ),
            cards: normalizedShowcaseCards,
          },
          ridersFavourites: {
            sectionTitle: config.sections?.ridersFavourites?.sectionTitle || "RIDERS' FAVOURITES",
            subtitle: config.sections?.ridersFavourites?.subtitle || "",
            items: config.sections?.ridersFavourites?.items && config.sections.ridersFavourites.items.length > 0
              ? config.sections.ridersFavourites.items
              : (prev.ridersFavourites?.items || []),
          },
          socialMedia: {
            ...prev.socialMedia,
            ...config.sections?.socialMedia,
            lastSyncedAt: config.sections?.socialMedia?.lastSyncedAt ?? prev.socialMedia?.lastSyncedAt ?? "",
            bannerTop: {
              imageUrl: config.sections?.socialMedia?.bannerTop?.imageUrl ?? prev.socialMedia?.bannerTop?.imageUrl ?? "",
              linkUrl: normalizedBannerTopLink,
              title: config.sections?.socialMedia?.bannerTop?.title ?? prev.socialMedia?.bannerTop?.title ?? "",
              subtitle: config.sections?.socialMedia?.bannerTop?.subtitle ?? prev.socialMedia?.bannerTop?.subtitle ?? "",
              description: config.sections?.socialMedia?.bannerTop?.description ?? prev.socialMedia?.bannerTop?.description ?? "",
              buttonText: config.sections?.socialMedia?.bannerTop?.buttonText ?? prev.socialMedia?.bannerTop?.buttonText ?? "",
              imagePosition: (config.sections?.socialMedia?.bannerTop?.imagePosition as "top" | "center" | "bottom") ?? "top",
            },
            bannerBottom: {
              imageUrl: config.sections?.socialMedia?.bannerBottom?.imageUrl ?? prev.socialMedia?.bannerBottom?.imageUrl ?? "",
              linkUrl: normalizedBannerBottomLink,
              title: config.sections?.socialMedia?.bannerBottom?.title ?? prev.socialMedia?.bannerBottom?.title ?? "",
              subtitle: config.sections?.socialMedia?.bannerBottom?.subtitle ?? prev.socialMedia?.bannerBottom?.subtitle ?? "",
              description: config.sections?.socialMedia?.bannerBottom?.description ?? prev.socialMedia?.bannerBottom?.description ?? "",
              buttonText: config.sections?.socialMedia?.bannerBottom?.buttonText ?? prev.socialMedia?.bannerBottom?.buttonText ?? "",
              imagePosition: (config.sections?.socialMedia?.bannerBottom?.imagePosition as "top" | "center" | "bottom") ?? "top",
            },
          },
        };
      });
    }
  }, [config]);

  // 8 slots for Browse Riding Gear
  const currentBrowseItems: IBrowseProductItem[] = Array.from({ length: 8 }, (_, idx) => {
    const existing = sectionsState.browseCategories.items?.[idx];
    return {
      id: existing?.id || `slot-${idx + 1}`,
      name: existing?.name || "",
      priceFormatted: existing?.priceFormatted || "",
      imageUrl: existing?.imageUrl || "",
      category: existing?.category || "RIDING GEAR",
      productUrl: existing?.productUrl || "",
      rating: existing?.rating || 0,
    };
  });

  const handleUpdateSlot = (idx: number, patch: Partial<IBrowseProductItem>) => {
    const updated = [...currentBrowseItems];
    updated[idx] = { ...updated[idx], ...patch };
    setSectionsState((prev) => ({
      ...prev,
      browseCategories: {
        ...prev.browseCategories,
        items: updated,
      },
    }));
  };

  const handleClearSlot = (idx: number) => {
    const updated = [...currentBrowseItems];
    updated[idx] = {
      id: `slot-${idx + 1}`,
      name: "",
      priceFormatted: "",
      imageUrl: "",
      category: "RIDING GEAR",
      productUrl: "",
      rating: 0,
    };
    setSectionsState((prev) => ({
      ...prev,
      browseCategories: {
        ...prev.browseCategories,
        items: updated,
      },
    }));
    if (editingSlotIdx === idx) setEditingSlotIdx(null);
    toast.success(`Cleared Slot #${idx + 1}`);
  };

  const handleClearAllSlots = () => {
    const emptySlots: IBrowseProductItem[] = Array.from({ length: 8 }, (_, idx) => ({
      id: `slot-${idx + 1}`,
      name: "",
      priceFormatted: "",
      imageUrl: "",
      category: "RIDING GEAR",
      productUrl: "",
      rating: 0,
    }));
    setSectionsState((prev) => ({
      ...prev,
      browseCategories: {
        ...prev.browseCategories,
        items: emptySlots,
      },
    }));
    setEditingSlotIdx(null);
    toast.success("Reset all 8 slots. Carousel will use dynamic catalog fallback.");
  };

  const handleProductSelectedForSlot = (item: SelectedItemData) => {
    if (pickerSlotIdx === null) return;
    const updated = [...currentBrowseItems];
    updated[pickerSlotIdx] = {
      id: `slot-${pickerSlotIdx + 1}`,
      name: item.title,
      priceFormatted: item.priceFormatted || "",
      imageUrl: item.imageUrl || "",
      category: item.categoryName ? item.categoryName.toUpperCase() : "RIDING GEAR",
      productUrl: item.linkUrl,
      rating: 0,
    };
    setSectionsState((prev) => ({
      ...prev,
      browseCategories: {
        ...prev.browseCategories,
        items: updated,
      },
    }));
    toast.success(`Assigned "${item.title}" to Slot #${pickerSlotIdx + 1}!`);
    setPickerSlotIdx(null);
  };

  // Section 4: Instagram Reels Handlers
  // Section 4: Instagram Reels Handlers with Instant Database Persistence
  const handlePersistSections = (newSections: IHomepageSectionsConfig, successMsg?: string) => {
    setSectionsState(newSections);
    updateMutation.mutate(
      { sections: newSections },
      {
        onSuccess: () => {
          if (successMsg) toast.info(successMsg);
        },
      }
    );
  };

  const handleOpenAddReel = () => {
    setEditingReelIdx(null);
    setIsReelModalOpen(true);
  };

  const handleOpenEditReel = (idx: number) => {
    setEditingReelIdx(idx);
    setIsReelModalOpen(true);
  };

  const handleSaveReel = (savedReel: IInstagramReel) => {
    const existingReels = sectionsState.socialMedia.reels ? [...sectionsState.socialMedia.reels] : [];
    if (editingReelIdx !== null && editingReelIdx >= 0) {
      existingReels[editingReelIdx] = savedReel;
    } else {
      existingReels.push({ ...savedReel, order: existingReels.length + 1 });
    }
    const updatedImages = existingReels.map((r) => r.thumbnailUrl).filter(Boolean);
    const updatedSections: IHomepageSectionsConfig = {
      ...sectionsState,
      socialMedia: {
        ...sectionsState.socialMedia,
        reels: existingReels,
        reelImages: updatedImages.length > 0 ? updatedImages : sectionsState.socialMedia.reelImages,
      },
    };
    handlePersistSections(
      updatedSections,
      editingReelIdx !== null ? "Reel updated & saved to homepage!" : "New reel added & saved to homepage!"
    );
  };

  const handleDeleteReel = (idx: number) => {
    const existingReels = sectionsState.socialMedia.reels ? [...sectionsState.socialMedia.reels] : [];
    existingReels.splice(idx, 1);
    const updatedImages = existingReels.map((r) => r.thumbnailUrl).filter(Boolean);
    const updatedSections: IHomepageSectionsConfig = {
      ...sectionsState,
      socialMedia: {
        ...sectionsState.socialMedia,
        reels: existingReels,
        reelImages: updatedImages.length > 0 ? updatedImages : sectionsState.socialMedia.reelImages,
      },
    };
    handlePersistSections(updatedSections, "Reel removed & homepage updated!");
  };

  const handleToggleReelActive = (idx: number) => {
    const existingReels = sectionsState.socialMedia.reels ? [...sectionsState.socialMedia.reels] : [];
    if (existingReels[idx]) {
      const willBeActive = existingReels[idx].isActive === false;
      existingReels[idx] = {
        ...existingReels[idx],
        isActive: willBeActive,
      };
      const updatedSections: IHomepageSectionsConfig = {
        ...sectionsState,
        socialMedia: {
          ...sectionsState.socialMedia,
          reels: existingReels,
        },
      };
      handlePersistSections(
        updatedSections,
        willBeActive ? "Reel activated on storefront!" : "Reel deactivated from storefront!"
      );
    }
  };

  const handleMoveReel = (idx: number, direction: "up" | "down") => {
    const existingReels = sectionsState.socialMedia.reels ? [...sectionsState.socialMedia.reels] : [];
    const targetIdx = direction === "up" ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= existingReels.length) return;
    const temp = existingReels[idx];
    existingReels[idx] = existingReels[targetIdx];
    existingReels[targetIdx] = temp;
    existingReels.forEach((r, i) => {
      r.order = i + 1;
    });
    const updatedSections: IHomepageSectionsConfig = {
      ...sectionsState,
      socialMedia: {
        ...sectionsState.socialMedia,
        reels: existingReels,
      },
    };
    handlePersistSections(updatedSections, "Reels reordered & saved!");
  };

  // -------------------------------------------------------------
  // Category Showcase (Rider's Essential Gear) Handlers
  // -------------------------------------------------------------
  const handleUpdateShowcaseCard = (idx: number, updates: Partial<ICategoryShowcaseCardConfig>) => {
    setSectionsState((prev) => {
      const existingCards = prev.categoryShowcase?.cards && prev.categoryShowcase.cards.length > 0
        ? [...prev.categoryShowcase.cards]
        : [...DEFAULT_SHOWCASE_CARDS];
      while (existingCards.length <= idx) {
        existingCards.push({
          id: `card-${existingCards.length + 1}`,
          title: "",
          description: "",
          linkUrl: "/products",
          imageUrl: "",
        });
      }
      existingCards[idx] = {
        ...existingCards[idx],
        ...updates,
      };
      return {
        ...prev,
        categoryShowcase: {
          ...prev.categoryShowcase,
          sectionTitle: prev.categoryShowcase?.sectionTitle || "RIDER'S ESSENTIAL GEAR",
          subtitle: prev.categoryShowcase?.subtitle || "",
          cards: existingCards,
        },
      };
    });
  };

  const handleResetShowcaseCards = () => {
    setSectionsState((prev) => ({
      ...prev,
      categoryShowcase: {
        ...prev.categoryShowcase,
        sectionTitle: "RIDER'S ESSENTIAL GEAR",
        subtitle: "",
        bottomNoteText: "Looking for motocross kit? Browse ",
        bottomNoteLinkText: "off-road and motocross gear.",
        bottomNoteLinkUrl: "/products?q=motocross",
        cards: DEFAULT_SHOWCASE_CARDS.map((c) => ({ ...c })),
      },
    }));
    toast.success("Reset Rider's Essential Gear cards to defaults!");
  };

  const handleProductSelectedForShowcase = (selected: SelectedItemData) => {
    if (showcasePickerSlotIdx === null) return;
    const targetIdx = showcasePickerSlotIdx;
    handleUpdateShowcaseCard(targetIdx, {
      title: selected.title,
      linkUrl: selected.linkUrl || "/products",
      imageUrl: selected.imageUrl || "",
    });
    setShowcasePickerSlotIdx(null);
    toast.success(`Assigned "${selected.title}" to Card #${targetIdx + 1}!`);
  };

  // -------------------------------------------------------------
  // Touring Gear Handlers
  // -------------------------------------------------------------
  const handleUpdateTouringItem = (idx: number, updates: Partial<IBrowseProductItem>) => {
    setSectionsState((prev) => {
      const existingItems = prev.touringGear?.items ? [...prev.touringGear.items] : [];
      while (existingItems.length <= idx) {
        existingItems.push({
          id: `tour-${existingItems.length + 1}`,
          name: "",
          category: "TOURING GEAR",
          priceFormatted: "",
          imageUrl: "",
          productUrl: "/products",
          rating: 0,
        });
      }
      existingItems[idx] = { ...existingItems[idx], ...updates };
      return {
        ...prev,
        touringGear: {
          ...prev.touringGear,
          items: existingItems,
        },
      };
    });
  };

  const handleClearTouringSlot = (idx: number) => {
    handleUpdateTouringItem(idx, {
      name: "",
      priceFormatted: "",
      imageUrl: "",
      productUrl: "/products",
    });
    toast.success(`Cleared Touring slot #${idx + 1}`);
  };

  const handleClearAllTouringSlots = () => {
    setSectionsState((prev) => ({
      ...prev,
      touringGear: {
        ...prev.touringGear,
        items: Array.from({ length: 4 }, (_, i) => ({
          id: `tour-${i + 1}`,
          name: "",
          category: "TOURING GEAR",
          priceFormatted: "",
          imageUrl: "",
          productUrl: "/products",
          rating: 0,
        })),
      },
    }));
    setTouringEditingSlotIdx(null);
    toast.success("All Touring slots reset to automatic catalog curation!");
  };

  const handleProductSelectedForTouring = (selected: SelectedItemData) => {
    if (touringPickerSlotIdx === null) return;
    const targetIdx = touringPickerSlotIdx;
    handleUpdateTouringItem(targetIdx, {
      name: selected.title,
      category: selected.categoryName || "TOURING GEAR",
      priceFormatted: selected.priceFormatted || "₹ 0",
      imageUrl: selected.imageUrl || "",
      productUrl: selected.linkUrl || "/products",
    });
    setTouringPickerSlotIdx(null);
    toast.success(`Assigned "${selected.title}" to Touring Slot #${targetIdx + 1}!`);
  };

  // -------------------------------------------------------------
  // Riders' Favourites Handlers
  // -------------------------------------------------------------
  const handleUpdateFavItem = (idx: number, updates: Partial<IRidersFavouritesItem>) => {
    setSectionsState((prev) => {
      const existingItems = prev.ridersFavourites?.items ? [...prev.ridersFavourites.items] : [];
      while (existingItems.length <= idx) {
        existingItems.push({
          id: `fav-${existingItems.length + 1}`,
          name: "",
          brand: "STORE4RIDERS",
          priceFormatted: "",
          imageUrl: "",
          productUrl: "/products",
        });
      }
      existingItems[idx] = {
        ...existingItems[idx],
        ...updates,
      };
      return {
        ...prev,
        ridersFavourites: {
          ...prev.ridersFavourites,
          sectionTitle: prev.ridersFavourites?.sectionTitle || "RIDERS' FAVOURITES",
          subtitle: prev.ridersFavourites?.subtitle || "",
          items: existingItems,
        },
      };
    });
  };

  const handleClearFavSlot = (idx: number) => {
    setSectionsState((prev) => {
      const existingItems = prev.ridersFavourites?.items ? [...prev.ridersFavourites.items] : [];
      if (existingItems[idx]) {
        existingItems[idx] = {
          id: `fav-${idx + 1}`,
          name: "",
          brand: "STORE4RIDERS",
          priceFormatted: "",
          imageUrl: "",
          productUrl: "/products",
        };
      }
      return {
        ...prev,
        ridersFavourites: {
          ...prev.ridersFavourites,
          sectionTitle: prev.ridersFavourites?.sectionTitle || "RIDERS' FAVOURITES",
          subtitle: prev.ridersFavourites?.subtitle || "",
          items: existingItems,
        },
      };
    });
    if (favEditingSlotIdx === idx) setFavEditingSlotIdx(null);
    toast.info(`Slot #${idx + 1} reset to automatic bestseller item.`);
  };

  const handleClearAllFavSlots = () => {
    setSectionsState((prev) => ({
      ...prev,
      ridersFavourites: {
        ...prev.ridersFavourites,
        sectionTitle: prev.ridersFavourites?.sectionTitle || "RIDERS' FAVOURITES",
        subtitle: "",
        items: [0, 1, 2, 3].map((i) => ({
          id: `fav-${i + 1}`,
          name: "",
          brand: "STORE4RIDERS",
          priceFormatted: "",
          imageUrl: "",
          productUrl: "/products",
        })),
      },
    }));
    setFavEditingSlotIdx(null);
    toast.success("All Riders' Favourites slots reset to automatic bestsellers!");
  };

  const handleProductSelectedForRidersFav = (selected: SelectedItemData) => {
    if (favPickerSlotIdx === null) return;
    const targetIdx = favPickerSlotIdx;
    handleUpdateFavItem(targetIdx, {
      name: selected.title,
      brand: selected.categoryName || "STORE4RIDERS",
      priceFormatted: selected.priceFormatted || "₹ 0",
      imageUrl: selected.imageUrl || "",
      productUrl: selected.linkUrl || "/products",
    });
    setFavPickerSlotIdx(null);
    toast.success(`Assigned "${selected.title}" to Slot #${targetIdx + 1}!`);
  };

  const handleSave = () => {
    updateMutation.mutate({ sections: sectionsState });
  };

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[500px] text-slate-500">
        <Loader2 className="w-8 h-8 animate-spin text-brand mb-2" />
        <p className="text-sm font-semibold">Loading homepage configuration...</p>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="p-6 bg-red-50 border border-red-200 rounded-xl text-red-700 text-sm max-w-3xl">
        <p className="font-bold">Failed to load homepage sections configuration.</p>
        <p className="text-xs mt-1">Please verify your connection and permissions.</p>
      </div>
    );
  }

  const sectionsNav = [
    { id: "featuredCategories", name: "Shop By Category", icon: FolderTree, desc: "Masonry category tiles" },
    { id: "browseCategories", name: "Browse Riding Gear", icon: Compass, desc: "Scrollable gear carousel" },
    { id: "touringGear", name: "Best Gear for Touring", icon: Luggage, desc: "Touring gear & See More" },
    { id: "categoryShowcase", name: "Rider's Essential Gear", icon: Shield, desc: "Boots, Pants, Luggage & Spares" },
    { id: "ridersFavourites", name: "Riders' Favourites", icon: Star, desc: "4 Best-seller product cards" },
    { id: "socialMedia", name: "Store4Riders on Insta", icon: Instagram, desc: "Reels grid & promo cards" },
    { id: "testimonials", name: "Customer Reviews", icon: MessageSquareQuote, desc: "Testimonial section title" },
    { id: "topBanner", name: "Top Announcement Bar", icon: Megaphone, desc: "Header discount marquee" },
  ];

  return (
    <div className="space-y-4 w-full pb-16">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-200 pb-3">
        <div>
          <h1 className="text-lg font-bold text-slate-800 flex items-center gap-2">
            <Layers className="text-brand w-5 h-5" />
            Homepage Section Management
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Customize section headlines, category tiles, SKU links, and promotional banners across your storefront.
          </p>
        </div>

        <button
          type="button"
          onClick={handleSave}
          disabled={updateMutation.isPending}
          className="inline-flex items-center justify-center gap-1.5 bg-brand hover:bg-brand/90 disabled:opacity-50 text-white font-semibold text-xs px-4 py-2 rounded-md shadow-xs shadow-brand/20 transition-all self-start sm:self-auto cursor-pointer"
        >
          {updateMutation.isPending ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Save size={14} />
          )}
          <span>{updateMutation.isPending ? "Saving..." : "Save All Sections"}</span>
        </button>
      </div>

      {/* Main Container: Sidebar Navigator + Section Workspace */}
      <div className="flex flex-col lg:flex-row gap-5 items-start">
        {/* Left Side: Navigation Menu */}
        <div className="w-full lg:w-60 shrink-0 bg-white border border-slate-200 rounded-lg p-2 shadow-xs space-y-0.5">
          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider px-2 py-1">
            Sections to Edit
          </p>
          {sectionsNav.map((sec) => {
            const isActive = activeSection === sec.id;
            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => setActiveSection(sec.id)}
                className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-md text-xs font-semibold transition-all text-left cursor-pointer ${
                  isActive
                    ? "bg-brand text-white shadow-xs"
                    : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                }`}
              >
                <sec.icon size={15} className={isActive ? "text-white" : "text-slate-400"} />
                <div className="flex flex-col min-w-0">
                  <span className="truncate">{sec.name}</span>
                  <span className={`text-[10px] truncate font-normal ${isActive ? "text-white/80" : "text-slate-400"}`}>
                    {sec.desc}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Right Side: Section Editor */}
        <div className="flex-1 min-w-0 space-y-4">
          {/* ========================================================= */}
          {/* SECTION 1: SHOP BY CATEGORY (FEATURED CATEGORIES) */}
          {/* ========================================================= */}
          {activeSection === "featuredCategories" && (
            <div className="space-y-4">
              <div className="bg-white border border-slate-200 rounded-lg p-4 shadow-xs space-y-4">
                <div className="border-b border-slate-100 pb-2">
                  <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                    <FolderTree className="w-4 h-4 text-brand" />
                    Shop By Category (Featured Masonry Grid)
                  </h2>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Manage the 3 category tiles on your homepage. You can link a store category, search a specific product by SKU/Title, or upload custom artwork.
                  </p>
                </div>

                {/* Section Title Input */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Section Heading (Title)
                  </label>
                  <input
                    type="text"
                    value={sectionsState.featuredCategories.sectionTitle}
                    onChange={(e) =>
                      setSectionsState((prev) => ({
                        ...prev,
                        featuredCategories: {
                          ...prev.featuredCategories,
                          sectionTitle: e.target.value,
                        },
                      }))
                    }
                    className="w-full bg-white border border-slate-300 text-slate-900 text-xs px-3 py-1.5 rounded-md focus:outline-none focus:border-brand font-semibold shadow-2xs"
                  />
                </div>

                {/* 3 Categories Configuration */}
                <div className="space-y-4 border-t border-slate-100 pt-4">
                  {/* Tile 1: Helmets (Top Left) */}
                  <div className="bg-slate-50/80 border border-slate-200 rounded-lg p-4 shadow-2xs space-y-3">
                    <div className="flex items-center justify-between border-b border-slate-200/80 pb-2">
                      <span className="text-xs font-bold text-slate-800 uppercase flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full bg-brand shrink-0" />
                        Tile 1 (Top Left) — {sectionsState.featuredCategories.helmets.title || "Helmets"}
                      </span>
                      <span className="text-[10px] font-mono text-slate-500 bg-white px-2 py-0.5 rounded border border-slate-200">
                        Aspect 16:9
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
                      {/* Image Upload Column */}
                      <div className="md:col-span-4 lg:col-span-4">
                        <ImageUploadWebP
                          label="Tile Image"
                          value={sectionsState.featuredCategories.helmets.imageUrl}
                          onChange={(url) =>
                            setSectionsState((prev) => ({
                              ...prev,
                              featuredCategories: {
                                ...prev.featuredCategories,
                                helmets: { ...prev.featuredCategories.helmets, imageUrl: url },
                              },
                            }))
                          }
                          aspectRatio="aspect-[16/9]"
                          recommendedDimensions="800 × 450 px"
                          recommendedRatio="16:9 Landscape"
                          safeAreaNotice="Keep helmet & brand centered; bottom 25% has the dark title pill"
                          hint="Auto WebP (~80–150 KB). Fast mobile loading, zero storage bloat."
                        />
                      </div>

                      {/* Content Column */}
                      <div className="md:col-span-8 lg:col-span-8 space-y-3.5">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                            Tile Display Title
                          </label>
                          <input
                            type="text"
                            value={sectionsState.featuredCategories.helmets.title}
                            onChange={(e) =>
                              setSectionsState((prev) => ({
                                ...prev,
                                featuredCategories: {
                                  ...prev.featuredCategories,
                                  helmets: { ...prev.featuredCategories.helmets, title: e.target.value },
                                },
                              }))
                            }
                            placeholder="e.g. MOTORCYCLE HELMETS"
                            className="w-full bg-white border border-slate-300 text-slate-900 text-xs px-3 py-2 rounded-md focus:outline-none focus:border-brand font-bold uppercase shadow-2xs"
                          />
                        </div>

                        <LinkSelectorInput
                          label="Category Destination Link"
                          mode="category-only"
                          value={sectionsState.featuredCategories.helmets.linkUrl}
                          onChange={(url) =>
                            setSectionsState((prev) => ({
                              ...prev,
                              featuredCategories: {
                                ...prev.featuredCategories,
                                helmets: { ...prev.featuredCategories.helmets, linkUrl: url },
                              },
                            }))
                          }
                          onAutoFill={(data) => {
                            const newTitle = data.categoryName
                              ? data.categoryName.toUpperCase()
                              : data.title
                              ? data.title.toUpperCase()
                              : "";
                            if (newTitle) {
                              setSectionsState((prev) => ({
                                ...prev,
                                featuredCategories: {
                                  ...prev.featuredCategories,
                                  helmets: {
                                    ...prev.featuredCategories.helmets,
                                    title: newTitle,
                                  },
                                },
                              }));
                            }
                          }}
                          placeholder="/motorcycle-helmets"
                        />

                        {/* Quick Suggested Category Pills */}
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <span className="text-[10px] font-bold text-slate-500 uppercase">Suggested Category:</span>
                          {[
                            { label: "All Helmets", url: "/motorcycle-helmets", title: "MOTORCYCLE HELMETS" },
                            { label: "Full Face", url: "/motorcycle-helmets/full-face-helmets", title: "FULL FACE HELMETS" },
                            { label: "Modular", url: "/motorcycle-helmets/modular-helmets", title: "MODULAR HELMETS" },
                            { label: "Off Road", url: "/motorcycle-helmets/off-road-helmets", title: "OFF ROAD HELMETS" },
                          ].map((cat) => (
                            <button
                              key={cat.url}
                              type="button"
                              onClick={() => {
                                setSectionsState((prev) => ({
                                  ...prev,
                                  featuredCategories: {
                                    ...prev.featuredCategories,
                                    helmets: {
                                      ...prev.featuredCategories.helmets,
                                      linkUrl: cat.url,
                                      title: cat.title,
                                    },
                                  },
                                }));
                              }}
                              className={`text-[11px] px-2.5 py-0.5 rounded border transition-all cursor-pointer ${
                                sectionsState.featuredCategories.helmets.linkUrl === cat.url
                                  ? "bg-brand text-white border-brand font-bold shadow-2xs"
                                  : "bg-white text-slate-600 border-slate-200 hover:border-brand hover:text-brand"
                              }`}
                            >
                              {cat.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Tile 2: Gloves (Bottom Left) */}
                  <div className="bg-slate-50/80 border border-slate-200 rounded-lg p-4 shadow-2xs space-y-3">
                    <div className="flex items-center justify-between border-b border-slate-200/80 pb-2">
                      <span className="text-xs font-bold text-slate-800 uppercase flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full bg-brand shrink-0" />
                        Tile 2 (Bottom Left) — {sectionsState.featuredCategories.gloves.title || "Gloves"}
                      </span>
                      <span className="text-[10px] font-mono text-slate-500 bg-white px-2 py-0.5 rounded border border-slate-200">
                        Aspect 16:9
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
                      {/* Image Upload Column */}
                      <div className="md:col-span-4 lg:col-span-4">
                        <ImageUploadWebP
                          label="Tile Image"
                          value={sectionsState.featuredCategories.gloves.imageUrl}
                          onChange={(url) =>
                            setSectionsState((prev) => ({
                              ...prev,
                              featuredCategories: {
                                ...prev.featuredCategories,
                                gloves: { ...prev.featuredCategories.gloves, imageUrl: url },
                              },
                            }))
                          }
                          aspectRatio="aspect-[16/9]"
                          recommendedDimensions="800 × 450 px"
                          recommendedRatio="16:9 Landscape"
                          safeAreaNotice="Keep gloves & product centered; bottom 25% has the dark title pill"
                          hint="Auto WebP (~80–150 KB). Fast mobile loading, zero storage bloat."
                        />
                      </div>

                      {/* Content Column */}
                      <div className="md:col-span-8 lg:col-span-8 space-y-3.5">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                            Tile Display Title
                          </label>
                          <input
                            type="text"
                            value={sectionsState.featuredCategories.gloves.title}
                            onChange={(e) =>
                              setSectionsState((prev) => ({
                                ...prev,
                                featuredCategories: {
                                  ...prev.featuredCategories,
                                  gloves: { ...prev.featuredCategories.gloves, title: e.target.value },
                                },
                              }))
                            }
                            placeholder="e.g. RIDING GLOVES"
                            className="w-full bg-white border border-slate-300 text-slate-900 text-xs px-3 py-2 rounded-md focus:outline-none focus:border-brand font-bold uppercase shadow-2xs"
                          />
                        </div>

                        <LinkSelectorInput
                          label="Category Destination Link"
                          mode="category-only"
                          value={sectionsState.featuredCategories.gloves.linkUrl}
                          onChange={(url) =>
                            setSectionsState((prev) => ({
                              ...prev,
                              featuredCategories: {
                                ...prev.featuredCategories,
                                gloves: { ...prev.featuredCategories.gloves, linkUrl: url },
                              },
                            }))
                          }
                          onAutoFill={(data) => {
                            const newTitle = data.categoryName
                              ? data.categoryName.toUpperCase()
                              : data.title
                              ? data.title.toUpperCase()
                              : "";
                            if (newTitle) {
                              setSectionsState((prev) => ({
                                ...prev,
                                featuredCategories: {
                                  ...prev.featuredCategories,
                                  gloves: {
                                    ...prev.featuredCategories.gloves,
                                    title: newTitle,
                                  },
                                },
                              }));
                            }
                          }}
                          placeholder="/riding-gear/riding-gloves"
                        />

                        {/* Quick Suggested Category Pills */}
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <span className="text-[10px] font-bold text-slate-500 uppercase">Suggested Category:</span>
                          {[
                            { label: "All Gloves", url: "/riding-gear/riding-gloves", title: "RIDING GLOVES" },
                            { label: "Full Gauntlet", url: "/riding-gear/full-gauntlet-gloves", title: "FULL GAUNTLET GLOVES" },
                            { label: "Semi Gauntlet", url: "/riding-gear/semi-gauntlet-gloves", title: "SEMI GAUNTLET GLOVES" },
                            { label: "Short Gloves", url: "/riding-gear/short-motorbike-gloves", title: "SHORT MOTORBIKE GLOVES" },
                          ].map((cat) => (
                            <button
                              key={cat.url}
                              type="button"
                              onClick={() => {
                                setSectionsState((prev) => ({
                                  ...prev,
                                  featuredCategories: {
                                    ...prev.featuredCategories,
                                    gloves: {
                                      ...prev.featuredCategories.gloves,
                                      linkUrl: cat.url,
                                      title: cat.title,
                                    },
                                  },
                                }));
                              }}
                              className={`text-[11px] px-2.5 py-0.5 rounded border transition-all cursor-pointer ${
                                sectionsState.featuredCategories.gloves.linkUrl === cat.url
                                  ? "bg-brand text-white border-brand font-bold shadow-2xs"
                                  : "bg-white text-slate-600 border-slate-200 hover:border-brand hover:text-brand"
                              }`}
                            >
                              {cat.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Tile 3: Jackets (Full Height Right) */}
                  <div className="bg-slate-50/80 border border-slate-200 rounded-lg p-4 shadow-2xs space-y-3">
                    <div className="flex items-center justify-between border-b border-slate-200/80 pb-2">
                      <span className="text-xs font-bold text-slate-800 uppercase flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full bg-brand shrink-0" />
                        Tile 3 (Full Height Right) — {sectionsState.featuredCategories.jackets.title || "Jackets"}
                      </span>
                      <span className="text-[10px] font-mono text-slate-500 bg-white px-2 py-0.5 rounded border border-slate-200">
                        Aspect 4:3
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
                      {/* Image Upload Column */}
                      <div className="md:col-span-4 lg:col-span-4">
                        <ImageUploadWebP
                          label="Tile Image"
                          value={sectionsState.featuredCategories.jackets.imageUrl}
                          onChange={(url) =>
                            setSectionsState((prev) => ({
                              ...prev,
                              featuredCategories: {
                                ...prev.featuredCategories,
                                jackets: { ...prev.featuredCategories.jackets, imageUrl: url },
                              },
                            }))
                          }
                          aspectRatio="aspect-[4/3]"
                          recommendedDimensions="800 × 600 px"
                          recommendedRatio="4:3 Portrait / Vertical Stack"
                          safeAreaNotice="Tall card spanning both rows. Keep rider torso centered."
                          hint="Auto WebP (~90–160 KB). Fast mobile loading, zero storage bloat."
                        />
                      </div>

                      {/* Content Column */}
                      <div className="md:col-span-8 lg:col-span-8 space-y-3.5">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                            Tile Display Title
                          </label>
                          <input
                            type="text"
                            value={sectionsState.featuredCategories.jackets.title}
                            onChange={(e) =>
                              setSectionsState((prev) => ({
                                ...prev,
                                featuredCategories: {
                                  ...prev.featuredCategories,
                                  jackets: { ...prev.featuredCategories.jackets, title: e.target.value },
                                },
                              }))
                            }
                            placeholder="e.g. MOTORCYCLE JACKETS"
                            className="w-full bg-white border border-slate-300 text-slate-900 text-xs px-3 py-2 rounded-md focus:outline-none focus:border-brand font-bold uppercase shadow-2xs"
                          />
                        </div>

                        <LinkSelectorInput
                          label="Category Destination Link"
                          mode="category-only"
                          value={sectionsState.featuredCategories.jackets.linkUrl}
                          onChange={(url) =>
                            setSectionsState((prev) => ({
                              ...prev,
                              featuredCategories: {
                                ...prev.featuredCategories,
                                jackets: { ...prev.featuredCategories.jackets, linkUrl: url },
                              },
                            }))
                          }
                          onAutoFill={(data) => {
                            const newTitle = data.categoryName
                              ? data.categoryName.toUpperCase()
                              : data.title
                              ? data.title.toUpperCase()
                              : "";
                            if (newTitle) {
                              setSectionsState((prev) => ({
                                ...prev,
                                featuredCategories: {
                                  ...prev.featuredCategories,
                                  jackets: {
                                    ...prev.featuredCategories.jackets,
                                    title: newTitle,
                                  },
                                },
                              }));
                            }
                          }}
                          placeholder="/riding-gear/riding-jackets"
                        />

                        {/* Quick Suggested Category Pills */}
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <span className="text-[10px] font-bold text-slate-500 uppercase">Suggested Category:</span>
                          {[
                            { label: "Riding Jackets", url: "/riding-gear/riding-jackets", title: "RIDING JACKETS" },
                            { label: "Protectors / Armour", url: "/riding-gear/riding-jackets/protectors-armour", title: "PROTECTORS / ARMOUR" },
                            { label: "Riding Pants", url: "/riding-gear/riding-pants", title: "RIDING PANTS" },
                            { label: "Riding Boots", url: "/riding-gear/motorcycle-riding-boots", title: "RIDING BOOTS" },
                          ].map((cat) => (
                            <button
                              key={cat.url}
                              type="button"
                              onClick={() => {
                                setSectionsState((prev) => ({
                                  ...prev,
                                  featuredCategories: {
                                    ...prev.featuredCategories,
                                    jackets: {
                                      ...prev.featuredCategories.jackets,
                                      linkUrl: cat.url,
                                      title: cat.title,
                                    },
                                  },
                                }));
                              }}
                              className={`text-[11px] px-2.5 py-0.5 rounded border transition-all cursor-pointer ${
                                sectionsState.featuredCategories.jackets.linkUrl === cat.url
                                  ? "bg-brand text-white border-brand font-bold shadow-2xs"
                                  : "bg-white text-slate-600 border-slate-200 hover:border-brand hover:text-brand"
                              }`}
                            >
                              {cat.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Live Storefront Visual Preview */}
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 shadow-2xs space-y-3">
                <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                  <span className="text-xs font-bold text-slate-700 uppercase flex items-center gap-1.5">
                    <Eye size={13} className="text-brand" />
                    Live Masonry Layout Preview
                  </span>
                  <span className="text-[10px] text-slate-500 font-medium">
                    Storefront Appearance
                  </span>
                </div>

                <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-xs max-w-md mx-auto">
                  <div className="text-center mb-2">
                    <p className="text-xs font-extrabold text-neutral-900 uppercase">
                      {sectionsState.featuredCategories.sectionTitle}
                    </p>
                    <div className="w-8 h-0.5 bg-brand mx-auto mt-0.5 rounded-full" />
                  </div>

                  <div className="grid grid-cols-2 gap-1.5 h-36">
                    {/* Left stack */}
                    <div className="flex flex-col gap-1.5 h-full">
                      <div className="relative flex-1 bg-slate-900 rounded overflow-hidden group">
                        <CdnImage
                          src={sectionsState.featuredCategories.helmets.imageUrl}
                          alt="Helmets"
                          fill
                          className="object-cover"
                        />
                        <div className="absolute inset-0 bg-black/20" />
                        <span className="absolute bottom-1 left-1 bg-black/60 text-white text-[8px] font-bold px-1.5 py-0.5 rounded backdrop-blur-xs">
                          {sectionsState.featuredCategories.helmets.title}
                        </span>
                      </div>
                      <div className="relative flex-1 bg-slate-900 rounded overflow-hidden group">
                        <CdnImage
                          src={sectionsState.featuredCategories.gloves.imageUrl}
                          alt="Gloves"
                          fill
                          className="object-cover"
                        />
                        <div className="absolute inset-0 bg-black/20" />
                        <span className="absolute bottom-1 left-1 bg-black/60 text-white text-[8px] font-bold px-1.5 py-0.5 rounded backdrop-blur-xs">
                          {sectionsState.featuredCategories.gloves.title}
                        </span>
                      </div>
                    </div>

                    {/* Right tall */}
                    <div className="relative h-full bg-slate-900 rounded overflow-hidden group">
                      <CdnImage
                        src={sectionsState.featuredCategories.jackets.imageUrl}
                        alt="Jackets"
                        fill
                        className="object-cover"
                      />
                      <div className="absolute inset-0 bg-black/20" />
                      <span className="absolute bottom-1 left-1 bg-black/60 text-white text-[8px] font-bold px-1.5 py-0.5 rounded backdrop-blur-xs">
                        {sectionsState.featuredCategories.jackets.title}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Product Category Picker Modal for Rider's Essential Gear */}
              <ProductCategoryPicker
                isOpen={showcasePickerSlotIdx !== null}
                onClose={() => setShowcasePickerSlotIdx(null)}
                onSelect={handleProductSelectedForShowcase}
                mode="product-only"
                title={
                  showcasePickerSlotIdx !== null
                    ? `Assign Product to Card #${showcasePickerSlotIdx + 1}`
                    : "Select Product"
                }
              />
            </div>
          )}

          {/* ========================================================= */}
          {/* SECTION 2: BROWSE RIDING GEAR */}
          {/* ========================================================= */}
          {activeSection === "browseCategories" && (
            <div className="space-y-4">
              <div className="bg-white border border-slate-200 rounded-lg p-4 shadow-xs space-y-4">
                <div className="border-b border-slate-100 pb-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                      <Compass className="w-4 h-4 text-brand" />
                      Browse Riding Gear (8 Featured Products)
                    </h2>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Select and assign 8 products for the scrollable carousel on the storefront, or upload custom images and details.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleClearAllSlots}
                      className="text-[11px] px-2.5 py-1 rounded border border-slate-300 text-slate-600 hover:text-red-600 hover:border-red-300 transition-colors cursor-pointer flex items-center gap-1 font-medium bg-slate-50"
                      title="Reset all slots to empty (uses automatic catalog items)"
                    >
                      <Trash2 size={12} />
                      <span>Reset All Slots</span>
                    </button>
                  </div>
                </div>

                {/* Section Title Input */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Section Heading (Title)
                  </label>
                  <input
                    type="text"
                    value={sectionsState.browseCategories.sectionTitle}
                    onChange={(e) =>
                      setSectionsState((prev) => ({
                        ...prev,
                        browseCategories: {
                          ...prev.browseCategories,
                          sectionTitle: e.target.value,
                        },
                      }))
                    }
                    placeholder="e.g. BROWSE RIDING GEAR"
                    className="w-full bg-white border border-slate-300 text-slate-900 text-xs px-3 py-1.5 rounded-md focus:outline-none focus:border-brand font-semibold shadow-2xs"
                  />
                </div>

                {/* Notice & Mode Info */}
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs space-y-1">
                  <div className="flex items-center gap-1.5 text-slate-800 font-bold">
                    <Info size={13} className="text-brand" />
                    <span>How Product Slots Work:</span>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-relaxed">
                    Click <strong>"Select Product from Catalog"</strong> to search any product by SKU or name — this auto-fills the product name, price, photo, and link. You can also click <strong>"Custom Upload / Edit"</strong> to upload custom photos, edit badge text, or alter prices. Empty slots automatically pick one random in-stock product from each hot non-helmet riding gear category on every visit.
                  </p>
                </div>

                {/* 8 Product Slots Grid */}
                <div className="space-y-3 pt-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                      <Layers size={13} className="text-brand" />
                      8 Carousel Product Slots
                    </span>
                    <span className="text-[11px] text-slate-500">
                      {currentBrowseItems.filter((it) => it.name && (it.imageUrl || it.productUrl)).length} of 8 Assigned
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                    {currentBrowseItems.map((slot, idx) => {
                      const isAssigned = Boolean(slot.name && (slot.imageUrl || slot.productUrl));
                      const isEditing = editingSlotIdx === idx;

                      return (
                        <div
                          key={slot.id || idx}
                          className={`border rounded-lg p-3 space-y-2.5 transition-all shadow-2xs ${
                            isAssigned
                              ? "bg-white border-slate-300 hover:border-brand/50"
                              : "bg-slate-50/70 border-dashed border-slate-300 hover:border-slate-400"
                          }`}
                        >
                          {/* Slot Header */}
                          <div className="flex items-center justify-between border-b border-slate-100 pb-1.5">
                            <span className="text-[11px] font-bold text-slate-700 flex items-center gap-1">
                              <span className="w-2 h-2 rounded-full bg-brand shrink-0" />
                              Slot #{idx + 1}
                            </span>

                            {isAssigned ? (
                              <div className="flex items-center gap-1">
                                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                                  Assigned
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleClearSlot(idx)}
                                  className="text-slate-400 hover:text-red-500 p-0.5 transition-colors cursor-pointer"
                                  title="Clear this slot"
                                >
                                  <Trash2 size={11} />
                                </button>
                              </div>
                            ) : (
                              <span className="text-[9px] font-medium px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-500 border border-slate-200">
                                Empty (Auto)
                              </span>
                            )}
                          </div>

                          {/* Slot Display or Empty Callouts */}
                          {isAssigned && !isEditing ? (
                            <div className="space-y-2">
                              {/* Thumbnail and Details */}
                              <div className="flex items-start gap-2.5">
                                <div className="relative w-14 h-14 bg-slate-100 rounded border border-slate-200 shrink-0 overflow-hidden p-1">
                                  <CdnImage
                                    src={slot.imageUrl || "/no-image.svg"}
                                    alt={slot.name || `Slot ${idx + 1}`}
                                    fill
                                    className="object-contain"
                                  />
                                </div>
                                <div className="min-w-0 flex-1">
                                  <span className="text-[9px] font-bold text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded uppercase">
                                    {slot.category || "RIDING GEAR"}
                                  </span>
                                  <p className="text-xs font-bold text-slate-900 line-clamp-1 mt-0.5" title={slot.name}>
                                    {slot.name}
                                  </p>
                                  <p className="text-xs font-bold text-emerald-700 mt-0.5">
                                    {slot.priceFormatted || "₹ 0"}
                                  </p>
                                </div>
                              </div>

                              <div className="text-[10px] text-slate-500 font-mono truncate bg-slate-50 px-1.5 py-0.5 rounded border border-slate-100 flex items-center gap-1">
                                <ExternalLink size={10} className="shrink-0 text-slate-400" />
                                <span className="truncate">{slot.productUrl || "/products"}</span>
                              </div>

                              {/* Action Buttons */}
                              <div className="flex items-center justify-between pt-1 border-t border-slate-100 text-[10px]">
                                <button
                                  type="button"
                                  onClick={() => setPickerSlotIdx(idx)}
                                  className="font-bold text-brand hover:text-brand/80 flex items-center gap-1 cursor-pointer"
                                >
                                  <Search size={11} />
                                  <span>Replace</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingSlotIdx(idx)}
                                  className="font-semibold text-slate-600 hover:text-slate-900 flex items-center gap-0.5 cursor-pointer"
                                >
                                  <Sliders size={11} />
                                  <span>Custom Edit</span>
                                </button>
                              </div>
                            </div>
                          ) : isEditing ? (
                            /* Expanded Custom Editor / Upload Form */
                            <div className="space-y-2.5 bg-slate-50/50 p-2 rounded border border-slate-200">
                              <div className="flex items-center justify-between">
                                <span className="text-[10px] font-bold text-slate-700 uppercase">Custom Upload & Overrides</span>
                                <button
                                  type="button"
                                  onClick={() => setEditingSlotIdx(null)}
                                  className="text-[10px] text-slate-500 hover:text-slate-900 font-medium cursor-pointer"
                                >
                                  Close
                                </button>
                              </div>

                              {/* Image Upload WebP */}
                              <ImageUploadWebP
                                label="Custom Product Photo"
                                value={slot.imageUrl}
                                onChange={(url) => handleUpdateSlot(idx, { imageUrl: url })}
                                aspectRatio="aspect-square"
                                hint="Converts to WebP. 1:1 square ratio."
                              />

                              {/* Product Name */}
                              <div>
                                <label className="block text-[10px] font-bold text-slate-600 uppercase mb-0.5">
                                  Product Name
                                </label>
                                <input
                                  type="text"
                                  value={slot.name}
                                  onChange={(e) => handleUpdateSlot(idx, { name: e.target.value })}
                                  placeholder="e.g. Rynox Air GT Jacket"
                                  className="w-full bg-white border border-slate-300 text-slate-900 text-xs px-2.5 py-1 rounded focus:outline-none focus:border-brand font-medium shadow-2xs"
                                />
                              </div>

                              {/* Price & Category Side-by-Side */}
                              <div className="grid grid-cols-2 gap-2">
                                <div>
                                  <label className="block text-[10px] font-bold text-slate-600 uppercase mb-0.5">
                                    Display Price
                                  </label>
                                  <input
                                    type="text"
                                    value={slot.priceFormatted}
                                    onChange={(e) => handleUpdateSlot(idx, { priceFormatted: e.target.value })}
                                    placeholder="e.g. ₹ 5,499"
                                    className="w-full bg-white border border-slate-300 text-slate-900 text-xs px-2 py-1 rounded focus:outline-none focus:border-brand font-bold shadow-2xs"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[10px] font-bold text-slate-600 uppercase mb-0.5">
                                    Badge Category
                                  </label>
                                  <input
                                    type="text"
                                    value={slot.category}
                                    onChange={(e) => handleUpdateSlot(idx, { category: e.target.value })}
                                    placeholder="e.g. JACKETS"
                                    className="w-full bg-white border border-slate-300 text-slate-900 text-xs px-2 py-1 rounded focus:outline-none focus:border-brand font-bold uppercase shadow-2xs"
                                  />
                                </div>
                              </div>

                              {/* Quick Category Badges */}
                              <div className="flex flex-wrap items-center gap-1 pt-0.5">
                                {["JACKETS", "GLOVES", "BOOTS", "PANTS", "ARMOR", "LUGGAGE"].map((cat) => (
                                  <button
                                    key={cat}
                                    type="button"
                                    onClick={() => handleUpdateSlot(idx, { category: cat })}
                                    className={`text-[9px] px-1.5 py-0.5 rounded border transition-all cursor-pointer ${
                                      slot.category?.toUpperCase() === cat
                                        ? "bg-brand text-white border-brand font-bold"
                                        : "bg-white text-slate-600 border-slate-200 hover:border-brand"
                                    }`}
                                  >
                                    {cat}
                                  </button>
                                ))}
                              </div>

                              {/* Destination Link */}
                              <div>
                                <label className="block text-[10px] font-bold text-slate-600 uppercase mb-0.5">
                                  Product Destination URL
                                </label>
                                <input
                                  type="text"
                                  value={slot.productUrl}
                                  onChange={(e) => handleUpdateSlot(idx, { productUrl: e.target.value })}
                                  placeholder="e.g. /products/rynox-air-gt"
                                  className="w-full bg-white border border-slate-300 text-slate-900 text-xs px-2.5 py-1 rounded focus:outline-none focus:border-brand font-mono text-[11px] shadow-2xs"
                                />
                              </div>

                              <div className="flex items-center justify-between pt-1">
                                <button
                                  type="button"
                                  onClick={() => setPickerSlotIdx(idx)}
                                  className="text-[10px] font-bold text-brand hover:underline flex items-center gap-1 cursor-pointer"
                                >
                                  <Search size={10} /> Search Catalog
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingSlotIdx(null)}
                                  className="text-[10px] px-2.5 py-0.5 bg-slate-900 text-white font-medium rounded hover:bg-brand cursor-pointer transition-colors"
                                >
                                  Done
                                </button>
                              </div>
                            </div>
                          ) : (
                            /* Completely Empty Slot State */
                            <div className="space-y-2 py-1">
                              <button
                                type="button"
                                onClick={() => setPickerSlotIdx(idx)}
                                className="w-full bg-white hover:bg-red-50/20 border border-slate-300 hover:border-brand rounded-md p-3 text-center flex flex-col items-center justify-center gap-1.5 transition-all cursor-pointer group"
                              >
                                <div className="w-7 h-7 rounded-full bg-red-50 text-brand flex items-center justify-center group-hover:scale-110 transition-transform">
                                  <Search size={13} />
                                </div>
                                <span className="text-[11px] font-bold text-slate-800 group-hover:text-brand transition-colors">
                                  Search Store Catalog
                                </span>
                                <span className="text-[9px] text-slate-500">
                                  Auto-fill SKU, title, price, photo
                                </span>
                              </button>

                              <button
                                type="button"
                                onClick={() => setEditingSlotIdx(idx)}
                                className="w-full py-1 text-center text-[10px] font-semibold text-slate-600 hover:text-slate-900 hover:bg-white rounded border border-slate-200 transition-colors flex items-center justify-center gap-1 cursor-pointer"
                              >
                                <Upload size={10} />
                                <span>Or Custom Upload</span>
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Live Carousel Preview */}
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 shadow-2xs space-y-3">
                <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                  <span className="text-xs font-bold text-slate-700 uppercase flex items-center gap-1.5">
                    <Eye size={13} className="text-brand" />
                    Live Storefront Carousel Preview
                  </span>
                  <span className="text-[10px] text-slate-500 font-mono">
                    Horizontal Scrollable Carousel
                  </span>
                </div>

                <div className="bg-neutral-100 p-4 rounded-lg border border-slate-200">
                  <div className="text-center mb-3">
                    <h3 className="text-sm font-extrabold text-neutral-900 uppercase">
                      {sectionsState.browseCategories.sectionTitle || "BROWSE RIDING GEAR"}
                    </h3>
                    <div className="w-10 h-0.5 bg-brand mx-auto mt-1 rounded-full" />
                  </div>

                  <div className="flex gap-3 overflow-x-auto pb-2 hide-scrollbar">
                    {currentBrowseItems.map((slot, idx) => {
                      const title = slot.name || `Sample Product ${idx + 1}`;
                      const price = slot.priceFormatted || "₹ 4,999";
                      const category = slot.category || "RIDING GEAR";
                      const image = slot.imageUrl || "/no-image.svg";

                      return (
                        <div
                          key={slot.id || idx}
                          className="w-[140px] shrink-0 flex flex-col space-y-1"
                        >
                          <div className="relative aspect-square w-full bg-[#f4f4f4] rounded-lg overflow-hidden flex items-center justify-center">
                            <CdnImage
                              src={image}
                              alt={title}
                              fill
                              className="object-contain p-2"
                            />
                            {Number(slot.rating) > 0 && (
                              <span className="absolute top-1.5 right-1.5 bg-[#FF5429] text-white text-[8px] font-bold px-1.5 py-0.5 rounded-full flex items-center gap-0.5 shadow-xs">
                                ★ {Number(slot.rating).toFixed(1)}
                              </span>
                            )}
                          </div>
                          <div className="mt-1">
                            <p className="text-[11px] font-bold text-slate-900 truncate leading-tight">{title}</p>
                            <p className="text-[11px] font-semibold text-neutral-600 mt-0.5">{price}</p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Product Category Picker Modal for Catalog Search */}
              <ProductCategoryPicker
                isOpen={pickerSlotIdx !== null}
                onClose={() => setPickerSlotIdx(null)}
                onSelect={handleProductSelectedForSlot}
                mode="product-only"
                title={pickerSlotIdx !== null ? `Select Product for Slot #${pickerSlotIdx + 1}` : "Select Product"}
              />
            </div>
          )}

          {/* ========================================================= */}
          {/* SECTION 3: BEST GEAR FOR TOURING */}
          {/* ========================================================= */}
          {activeSection === "touringGear" && (
            <div className="bg-white border border-slate-200 rounded-lg p-4 shadow-xs space-y-3.5">
              <div className="border-b border-slate-100 pb-2">
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <Luggage className="w-4 h-4 text-brand" />
                  Best Gear for Touring
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Grid showcase of touring and adventure motorcycle gear with a custom See More button.
                </p>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Section Heading (Title)
                  </label>
                  <input
                    type="text"
                    value={sectionsState.touringGear.sectionTitle}
                    onChange={(e) =>
                      setSectionsState((prev) => ({
                        ...prev,
                        touringGear: {
                          ...prev.touringGear,
                          sectionTitle: e.target.value,
                        },
                      }))
                    }
                    placeholder="e.g. BEST GEAR FOR TOURING"
                    className="w-full bg-white border border-slate-300 text-slate-900 text-xs px-3 py-1.5 rounded-md focus:outline-none focus:border-brand font-semibold shadow-2xs"
                  />
                </div>

                <div className="space-y-3.5 pt-1">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                      "See More" Button Label
                    </label>
                    <input
                      type="text"
                      value={sectionsState.touringGear.seeMoreText}
                      onChange={(e) =>
                        setSectionsState((prev) => ({
                          ...prev,
                          touringGear: {
                            ...prev.touringGear,
                            seeMoreText: e.target.value,
                          },
                        }))
                      }
                      className="w-full bg-white border border-slate-300 text-slate-900 text-xs px-3 py-2 rounded-md focus:outline-none focus:border-brand font-medium shadow-2xs"
                    />
                  </div>

                  <div>
                    <LinkSelectorInput
                      label="See More Destination Link"
                      value={sectionsState.touringGear.seeMoreLink}
                      onChange={(url) =>
                        setSectionsState((prev) => ({
                          ...prev,
                          touringGear: {
                            ...prev.touringGear,
                            seeMoreLink: url,
                          },
                        }))
                      }
                      placeholder="e.g. /products?q=touring or click 'Browse Catalog'"
                    />
                  </div>
                </div>

                {/* 4 Touring Product Slots */}
                <div className="pt-3 border-t border-slate-200 space-y-2">
                  <div className="flex items-center justify-between">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-800 uppercase tracking-wider">
                        Assigned Touring Products (4 Slots)
                      </label>
                      <p className="text-[10px] text-slate-500">
                        Assign specific products or leave empty to automatically curate from the See More destination link above.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleClearAllTouringSlots}
                      className="text-[11px] px-2 py-0.5 rounded border border-slate-300 text-slate-600 hover:text-red-600 hover:border-red-300 transition-colors cursor-pointer flex items-center gap-1 font-medium bg-slate-50"
                      title="Reset all touring slots to auto-catalog"
                    >
                      <Trash2 size={11} />
                      <span>Reset to Auto</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    {[0, 1, 2, 3].map((idx) => {
                      const item = sectionsState.touringGear?.items?.[idx];
                      const isAssigned = !!(item && (item.name || item.imageUrl));
                      const isEditing = touringEditingSlotIdx === idx;

                      return (
                        <div
                          key={idx}
                          className={`border rounded-lg p-3 transition-all ${
                            isAssigned
                              ? "border-slate-300 bg-white shadow-xs"
                              : "border-dashed border-slate-300 bg-slate-50/50 hover:bg-slate-50"
                          }`}
                        >
                          <div className="flex items-center justify-between border-b border-slate-100 pb-2 mb-2">
                            <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                              <span className="w-2 h-2 rounded-full bg-brand shrink-0" />
                              Slot #{idx + 1}
                            </span>
                            {isAssigned ? (
                              <div className="flex items-center gap-1">
                                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                                  Assigned
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleClearTouringSlot(idx)}
                                  className="text-slate-400 hover:text-red-500 p-0.5 transition-colors cursor-pointer"
                                  title="Clear slot"
                                >
                                  <Trash2 size={11} />
                                </button>
                              </div>
                            ) : (
                              <span className="text-[9px] font-medium px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-500 border border-slate-200">
                                Auto
                              </span>
                            )}
                          </div>

                          {isAssigned && !isEditing ? (
                            <div className="space-y-2">
                              <div className="flex items-start gap-2.5">
                                <div className="relative w-14 h-14 bg-slate-100 rounded border border-slate-200 shrink-0 overflow-hidden p-1">
                                  <CdnImage
                                    src={item.imageUrl || "/no-image.svg"}
                                    alt={item.name || `Slot ${idx + 1}`}
                                    fill
                                    className="object-contain"
                                  />
                                </div>
                                <div className="min-w-0 flex-1">
                                  <span className="text-[9px] font-bold text-brand uppercase tracking-wider block">
                                    {item.category || "TOURING GEAR"}
                                  </span>
                                  <p className="text-xs font-bold text-slate-900 line-clamp-1 mt-0.5" title={item.name}>
                                    {item.name}
                                  </p>
                                  <p className="text-xs font-bold text-emerald-700 mt-0.5">
                                    {item.priceFormatted || "₹ 0"}
                                  </p>
                                </div>
                              </div>

                              <div className="flex items-center justify-between pt-1 border-t border-slate-100 text-[10px]">
                                <button
                                  type="button"
                                  onClick={() => setTouringPickerSlotIdx(idx)}
                                  className="font-bold text-brand hover:text-brand/80 flex items-center gap-1 cursor-pointer"
                                >
                                  <Search size={11} />
                                  <span>Change Product</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setTouringEditingSlotIdx(idx)}
                                  className="font-semibold text-slate-600 hover:text-slate-900 flex items-center gap-0.5 cursor-pointer"
                                >
                                  <Sliders size={11} />
                                  <span>Edit / Image</span>
                                </button>
                              </div>
                            </div>
                          ) : isEditing ? (
                            <div className="space-y-2 bg-slate-50/70 p-2.5 rounded border border-slate-200">
                              <div className="flex items-center justify-between">
                                <span className="text-[10px] font-bold text-slate-700 uppercase">Edit Touring Slot</span>
                                <button
                                  type="button"
                                  onClick={() => setTouringEditingSlotIdx(null)}
                                  className="text-[10px] font-bold text-slate-500 hover:text-slate-800"
                                >
                                  Close
                                </button>
                              </div>

                              <div>
                                <label className="block text-[9px] font-bold text-slate-600 uppercase mb-0.5">Name</label>
                                <input
                                  type="text"
                                  value={item?.name || ""}
                                  onChange={(e) => handleUpdateTouringItem(idx, { name: e.target.value })}
                                  placeholder="Product Name"
                                  className="w-full bg-white border border-slate-300 text-xs px-2 py-1 rounded font-medium"
                                />
                              </div>

                              <div>
                                <label className="block text-[9px] font-bold text-slate-600 uppercase mb-0.5">Price Display</label>
                                <input
                                  type="text"
                                  value={item?.priceFormatted || ""}
                                  onChange={(e) => handleUpdateTouringItem(idx, { priceFormatted: e.target.value })}
                                  placeholder="e.g. ₹ 4,999"
                                  className="w-full bg-white border border-slate-300 text-xs px-2 py-1 rounded"
                                />
                              </div>

                              <div>
                                <label className="block text-[9px] font-bold text-slate-600 uppercase mb-0.5">Link URL</label>
                                <input
                                  type="text"
                                  value={item?.productUrl || "/products"}
                                  onChange={(e) => handleUpdateTouringItem(idx, { productUrl: e.target.value })}
                                  placeholder="/products/..."
                                  className="w-full bg-white border border-slate-300 text-xs px-2 py-1 rounded text-slate-700"
                                />
                              </div>

                              <div>
                                <label className="block text-[9px] font-bold text-slate-600 uppercase mb-0.5">Custom Image Upload</label>
                                <ImageUploadWebP
                                  value={item?.imageUrl || ""}
                                  onChange={(url) => handleUpdateTouringItem(idx, { imageUrl: url })}
                                  aspectRatio="aspect-square"
                                  hint="Square WebP"
                                />
                              </div>
                            </div>
                          ) : (
                            <div className="py-4 text-center space-y-2">
                              <p className="text-[11px] text-slate-500">Auto-curated from touring catalog</p>
                              <div className="flex items-center justify-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => setTouringPickerSlotIdx(idx)}
                                  className="text-xs px-2.5 py-1 bg-brand text-white font-bold rounded hover:bg-brand-dark transition-colors inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Search size={11} />
                                  <span>Assign Product</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setTouringEditingSlotIdx(idx)}
                                  className="text-xs px-2 py-1 border border-slate-300 text-slate-700 rounded hover:bg-white transition-colors cursor-pointer"
                                  title="Custom image/text"
                                >
                                  <Sliders size={11} />
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Product Category Picker Modal for Touring Gear */}
              <ProductCategoryPicker
                isOpen={touringPickerSlotIdx !== null}
                onClose={() => setTouringPickerSlotIdx(null)}
                onSelect={handleProductSelectedForTouring}
                mode="product-only"
                title={touringPickerSlotIdx !== null ? `Select Product for Touring Slot #${touringPickerSlotIdx + 1}` : "Select Product"}
              />
            </div>
          )}

          {/* ========================================================= */}
          {/* SECTION: RIDER'S ESSENTIAL GEAR (CATEGORY SHOWCASE) */}
          {/* ========================================================= */}
          {activeSection === "categoryShowcase" && (
            <div className="space-y-4">
              <div className="bg-white border border-slate-200 rounded-lg p-4 shadow-xs space-y-4">
                <div className="border-b border-slate-100 pb-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                      <Shield className="w-4 h-4 text-brand" />
                      Rider's Essential Gear (4 Core Gear Tiles)
                    </h2>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Configure titles, descriptions, destination links, and upload custom square WebP images for Boots, Pants, Luggage, and Spares.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleResetShowcaseCards}
                    className="text-[11px] px-2.5 py-1 rounded border border-slate-300 text-slate-600 hover:text-red-600 hover:border-red-300 transition-colors cursor-pointer flex items-center gap-1 font-medium bg-slate-50 self-start sm:self-auto"
                    title="Reset all cards to defaults"
                  >
                    <RefreshCw size={12} />
                    <span>Reset Defaults</span>
                  </button>
                </div>

                {/* Section Title & Subtitle */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                      Section Heading (Title)
                    </label>
                    <input
                      type="text"
                      value={sectionsState.categoryShowcase?.sectionTitle ?? "RIDER'S ESSENTIAL GEAR"}
                      onChange={(e) =>
                        setSectionsState((prev) => ({
                          ...prev,
                          categoryShowcase: {
                            ...prev.categoryShowcase,
                            sectionTitle: e.target.value,
                            subtitle: prev.categoryShowcase?.subtitle ?? "",
                            cards: prev.categoryShowcase?.cards ?? [],
                          },
                        }))
                      }
                      placeholder="e.g. RIDER'S ESSENTIAL GEAR"
                      className="w-full bg-white border border-slate-300 text-slate-900 text-xs px-3 py-1.5 rounded-md focus:outline-none focus:border-brand font-semibold shadow-2xs"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                      Section Subtitle (Optional)
                    </label>
                    <input
                      type="text"
                      value={sectionsState.categoryShowcase?.subtitle ?? ""}
                      onChange={(e) =>
                        setSectionsState((prev) => ({
                          ...prev,
                          categoryShowcase: {
                            ...prev.categoryShowcase,
                            sectionTitle: prev.categoryShowcase?.sectionTitle ?? "RIDER'S ESSENTIAL GEAR",
                            subtitle: e.target.value,
                            cards: prev.categoryShowcase?.cards ?? [],
                          },
                        }))
                      }
                      placeholder="Leave blank or enter custom subtitle"
                      className="w-full bg-white border border-slate-300 text-slate-900 text-xs px-3 py-1.5 rounded-md focus:outline-none focus:border-brand font-medium shadow-2xs"
                    />
                  </div>
                </div>

                {/* 4 Cards Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                  {(sectionsState.categoryShowcase?.cards && sectionsState.categoryShowcase.cards.length > 0
                    ? sectionsState.categoryShowcase.cards
                    : DEFAULT_SHOWCASE_CARDS
                  ).map((card, idx) => {
                    return (
                      <div
                        key={card.id || `card-${idx}`}
                        className="border border-slate-200 rounded-lg p-3.5 bg-slate-50/50 space-y-3"
                      >
                        <div className="flex items-center justify-between border-b border-slate-200/80 pb-2">
                          <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-brand shrink-0" />
                            Card #{idx + 1}: {card.title || `Tile ${idx + 1}`}
                          </span>
                          {card.imageUrl ? (
                            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                              Custom Image Active
                            </span>
                          ) : (
                            <span className="text-[9px] font-medium px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-500 border border-slate-200">
                              Catalog Fallback
                            </span>
                          )}
                        </div>

                        {/* Live Card Preview Box */}
                        <div className="bg-white border border-slate-200/90 rounded-lg p-2.5 flex items-start gap-3 shadow-2xs">
                          <div className="relative w-16 h-16 bg-[#f4f4f4] rounded shrink-0 overflow-hidden flex items-center justify-center border border-slate-100">
                            {card.imageUrl ? (
                              <CdnImage
                                src={card.imageUrl}
                                alt={card.title || "Preview"}
                                fill
                                className="object-contain"
                              />
                            ) : (
                              <span className="text-[8px] font-bold text-slate-400 text-center px-1">
                                NO IMAGE
                              </span>
                            )}
                            {card.badgeText !== "" && (
                              <span className="absolute top-1 right-1 bg-banner text-white text-[7.5px] font-bold px-1 py-0.2 rounded-full shadow-xs">
                                ★ {card.badgeText || "TOP"}
                              </span>
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <span className="text-xs font-bold text-slate-900 block truncate uppercase">
                              {card.title || "RIDING GEAR TITLE"}
                            </span>
                            <p className="text-[10.5px] text-slate-600 line-clamp-2 mt-0.5 leading-snug">
                              {card.description || "Enter subtext / description below..."}
                              {card.guideLinkText && (
                                <span className="text-banner font-bold ml-1">
                                  {card.guideLinkText}
                                </span>
                              )}
                            </p>
                            <span className="text-[9.5px] text-slate-400 truncate block mt-1 font-mono">
                              {card.linkUrl || "/products"}
                            </span>
                          </div>
                        </div>

                        {/* Quick Product Binding & Actions */}
                        <div className="flex flex-wrap items-center justify-between gap-2 bg-white p-2 rounded-lg border border-slate-200">
                          <button
                            type="button"
                            onClick={() => setShowcasePickerSlotIdx(idx)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-brand text-white text-[11px] font-bold rounded hover:bg-brand-dark transition-colors cursor-pointer shadow-2xs"
                          >
                            <Search size={12} />
                            <span>Assign / Bind Product from Store</span>
                          </button>

                          {card.imageUrl && (
                            <button
                              type="button"
                              onClick={() => handleUpdateShowcaseCard(idx, { imageUrl: "" })}
                              className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-500 hover:text-red-600 transition-colors cursor-pointer"
                              title="Clear image"
                            >
                              <Trash2 size={11} />
                              <span>Reset Image</span>
                            </button>
                          )}
                        </div>

                        {/* Title, Subtext/Description, Badge & Links */}
                        <div className="space-y-2.5">
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <div className="sm:col-span-2">
                              <label className="block text-[10px] font-bold text-slate-700 uppercase mb-0.5">
                                Card Title (Heading)
                              </label>
                              <input
                                type="text"
                                value={card.title}
                                onChange={(e) => handleUpdateShowcaseCard(idx, { title: e.target.value })}
                                placeholder="e.g. RIDING BOOTS"
                                className="w-full bg-white border border-slate-300 text-slate-900 text-xs px-2.5 py-1.5 rounded font-bold focus:outline-none focus:border-brand uppercase"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold text-slate-700 uppercase mb-0.5">
                                Top Badge Text
                              </label>
                              <input
                                type="text"
                                value={card.badgeText !== undefined ? card.badgeText : "TOP"}
                                onChange={(e) => handleUpdateShowcaseCard(idx, { badgeText: e.target.value })}
                                placeholder="e.g. TOP (blank=hide)"
                                className="w-full bg-white border border-slate-300 text-slate-900 text-xs px-2 py-1.5 rounded font-semibold focus:outline-none focus:border-brand"
                              />
                            </div>
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold text-slate-700 uppercase mb-0.5">
                              Subtext / Description (Text under title)
                            </label>
                            <textarea
                              rows={2}
                              value={card.description}
                              onChange={(e) => handleUpdateShowcaseCard(idx, { description: e.target.value })}
                              placeholder="e.g. Short biking boots, sports riding shoes and off-road boots with ankle and shin protection."
                              className="w-full bg-white border border-slate-300 text-slate-900 text-xs px-2.5 py-1.5 rounded focus:outline-none focus:border-brand resize-none leading-relaxed"
                            />
                            <p className="text-[9.5px] text-slate-400 mt-0.5">
                              This text displays directly below the card title on the homepage.
                            </p>
                          </div>

                          <div>
                            <LinkSelectorInput
                              label="Destination Link (Where clicking card goes)"
                              value={card.linkUrl || "/products"}
                              onChange={(url) => handleUpdateShowcaseCard(idx, { linkUrl: url })}
                              placeholder="e.g. /riding-gear/motorcycle-riding-boots"
                            />
                          </div>

                          {/* Optional Guide Link Text & URL */}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 border-t border-slate-200">
                            <div>
                              <label className="block text-[10px] font-bold text-slate-600 uppercase mb-0.5">
                                In-Text Guide Link (Optional)
                              </label>
                              <input
                                type="text"
                                value={card.guideLinkText || ""}
                                onChange={(e) => handleUpdateShowcaseCard(idx, { guideLinkText: e.target.value })}
                                placeholder="e.g. chain lubing guide."
                                className="w-full bg-white border border-slate-300 text-slate-900 text-xs px-2 py-1 rounded"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold text-slate-600 uppercase mb-0.5">
                                Guide Destination URL (Optional)
                              </label>
                              <input
                                type="text"
                                value={card.guideLinkUrl || ""}
                                onChange={(e) => handleUpdateShowcaseCard(idx, { guideLinkUrl: e.target.value })}
                                placeholder="e.g. /products?q=chain+lube"
                                className="w-full bg-white border border-slate-300 text-slate-900 text-xs px-2 py-1 rounded"
                              />
                            </div>
                          </div>
                        </div>

                        {/* Image Upload WebP */}
                        <div className="pt-1">
                          <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                            Card Photo (Auto WebP & S3 Upload)
                          </label>
                          <ImageUploadWebP
                            value={card.imageUrl || ""}
                            onChange={(url) => handleUpdateShowcaseCard(idx, { imageUrl: url })}
                            aspectRatio="aspect-square"
                            hint="Square 1:1 image. Converted automatically to WebP and saved directly to S3."
                            recommendedDimensions="600 x 600 px (Square)"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Bottom Motocross Note Settings */}
                <div className="mt-4 pt-4 border-t border-slate-200 bg-slate-50/60 rounded-lg p-3.5 space-y-3">
                  <div>
                    <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-banner shrink-0" />
                      Bottom Motocross Notice / Footer Link Settings
                    </h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Configure the callout message that appears directly below the 4 gear cards (e.g. &quot;Looking for motocross kit? Browse off-road and motocross gear.&quot;)
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-700 uppercase mb-0.5">
                        Notice Leading Text
                      </label>
                      <input
                        type="text"
                        value={sectionsState.categoryShowcase?.bottomNoteText ?? "Looking for motocross kit? Browse "}
                        onChange={(e) =>
                          setSectionsState((prev) => ({
                            ...prev,
                            categoryShowcase: {
                              ...prev.categoryShowcase,
                              sectionTitle: prev.categoryShowcase?.sectionTitle || "RIDER'S ESSENTIAL GEAR",
                              bottomNoteText: e.target.value,
                              cards: prev.categoryShowcase?.cards || [],
                            },
                          }))
                        }
                        placeholder="e.g. Looking for motocross kit? Browse "
                        className="w-full bg-white border border-slate-300 text-slate-900 text-xs px-2.5 py-1.5 rounded"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-700 uppercase mb-0.5">
                        Clickable Link Text
                      </label>
                      <input
                        type="text"
                        value={sectionsState.categoryShowcase?.bottomNoteLinkText ?? "off-road and motocross gear."}
                        onChange={(e) =>
                          setSectionsState((prev) => ({
                            ...prev,
                            categoryShowcase: {
                              ...prev.categoryShowcase,
                              sectionTitle: prev.categoryShowcase?.sectionTitle || "RIDER'S ESSENTIAL GEAR",
                              bottomNoteLinkText: e.target.value,
                              cards: prev.categoryShowcase?.cards || [],
                            },
                          }))
                        }
                        placeholder="e.g. off-road and motocross gear."
                        className="w-full bg-white border border-slate-300 text-slate-900 text-xs px-2.5 py-1.5 rounded font-semibold text-banner"
                      />
                    </div>

                    <div>
                      <LinkSelectorInput
                        label="Destination URL"
                        value={sectionsState.categoryShowcase?.bottomNoteLinkUrl || "/products?q=motocross"}
                        onChange={(url) =>
                          setSectionsState((prev) => ({
                            ...prev,
                            categoryShowcase: {
                              ...prev.categoryShowcase,
                              sectionTitle: prev.categoryShowcase?.sectionTitle || "RIDER'S ESSENTIAL GEAR",
                              bottomNoteLinkUrl: url,
                              cards: prev.categoryShowcase?.cards || [],
                            },
                          }))
                        }
                        placeholder="e.g. /products?q=motocross"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Product Category Picker Modal for Rider's Essential Gear */}
              <ProductCategoryPicker
                isOpen={showcasePickerSlotIdx !== null}
                onClose={() => setShowcasePickerSlotIdx(null)}
                onSelect={handleProductSelectedForShowcase}
                mode="product-only"
                title={
                  showcasePickerSlotIdx !== null
                    ? `Assign Product to Card #${showcasePickerSlotIdx + 1}`
                    : "Select Product"
                }
              />
            </div>
          )}

          {/* ========================================================= */}
          {/* SECTION: RIDERS' FAVOURITES */}
          {/* ========================================================= */}
          {activeSection === "ridersFavourites" && (
            <div className="space-y-4">
              <div className="bg-white border border-slate-200 rounded-lg p-4 shadow-xs space-y-4">
                <div className="border-b border-slate-100 pb-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                      <Star className="w-4 h-4 text-brand" />
                      Riders' Favourites (4 Best-Selling Products)
                    </h2>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Select 4 featured products from your store catalog, or upload custom images and pricing overrides.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleClearAllFavSlots}
                    className="text-[11px] px-2.5 py-1 rounded border border-slate-300 text-slate-600 hover:text-red-600 hover:border-red-300 transition-colors cursor-pointer flex items-center gap-1 font-medium bg-slate-50 self-start sm:self-auto"
                    title="Clear all manual selections (reverts to automatic bestseller catalog curation)"
                  >
                    <Trash2 size={12} />
                    <span>Reset All to Auto</span>
                  </button>
                </div>

                {/* Section Title & Subtitle */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                      Section Heading (Title)
                    </label>
                    <input
                      type="text"
                      value={sectionsState.ridersFavourites?.sectionTitle ?? "RIDERS' FAVOURITES"}
                      onChange={(e) =>
                        setSectionsState((prev) => ({
                          ...prev,
                          ridersFavourites: {
                            ...prev.ridersFavourites,
                            sectionTitle: e.target.value,
                            subtitle: prev.ridersFavourites?.subtitle ?? "",
                            items: prev.ridersFavourites?.items ?? [],
                          },
                        }))
                      }
                      placeholder="e.g. RIDERS' FAVOURITES"
                      className="w-full bg-white border border-slate-300 text-slate-900 text-xs px-3 py-1.5 rounded-md focus:outline-none focus:border-brand font-semibold shadow-2xs"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                      Section Subtitle (Optional)
                    </label>
                    <input
                      type="text"
                      value={sectionsState.ridersFavourites?.subtitle ?? ""}
                      onChange={(e) =>
                        setSectionsState((prev) => ({
                          ...prev,
                          ridersFavourites: {
                            ...prev.ridersFavourites,
                            sectionTitle: prev.ridersFavourites?.sectionTitle ?? "RIDERS' FAVOURITES",
                            subtitle: e.target.value,
                            items: prev.ridersFavourites?.items ?? [],
                          },
                        }))
                      }
                      placeholder="Leave blank or enter custom subtitle"
                      className="w-full bg-white border border-slate-300 text-slate-900 text-xs px-3 py-1.5 rounded-md focus:outline-none focus:border-brand font-medium shadow-2xs"
                    />
                  </div>
                </div>

                {/* 4 Product Slots */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {[0, 1, 2, 3].map((idx) => {
                    const item = sectionsState.ridersFavourites?.items?.[idx];
                    const isAssigned = !!(item && (item.name || item.imageUrl));
                    const isEditing = favEditingSlotIdx === idx;

                    return (
                      <div
                        key={idx}
                        className={`border rounded-lg p-3 transition-all ${
                          isAssigned
                            ? "border-slate-300 bg-white shadow-xs"
                            : "border-dashed border-slate-300 bg-slate-50/50 hover:bg-slate-50"
                        }`}
                      >
                        <div className="flex items-center justify-between border-b border-slate-100 pb-2 mb-2">
                          <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-brand shrink-0" />
                            Slot #{idx + 1}
                          </span>
                          {isAssigned ? (
                            <div className="flex items-center gap-1">
                              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                                Assigned
                              </span>
                              <button
                                type="button"
                                onClick={() => handleClearFavSlot(idx)}
                                className="text-slate-400 hover:text-red-500 p-0.5 transition-colors cursor-pointer"
                                title="Clear slot"
                              >
                                <Trash2 size={11} />
                              </button>
                            </div>
                          ) : (
                            <span className="text-[9px] font-medium px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-500 border border-slate-200">
                              Empty (Auto)
                            </span>
                          )}
                        </div>

                        {/* Assigned Preview */}
                        {isAssigned && !isEditing ? (
                          <div className="space-y-2">
                            <div className="flex items-start gap-2.5">
                              <div className="relative w-14 h-14 bg-slate-100 rounded border border-slate-200 shrink-0 overflow-hidden p-1">
                                <CdnImage
                                  src={item.imageUrl || "/no-image.svg"}
                                  alt={item.name || `Slot ${idx + 1}`}
                                  fill
                                  className="object-contain"
                                />
                              </div>
                              <div className="min-w-0 flex-1">
                                <span className="text-[9px] font-bold text-brand uppercase tracking-wider block">
                                  {item.brand || "STORE4RIDERS"}
                                </span>
                                <p className="text-xs font-bold text-slate-900 line-clamp-1 mt-0.5" title={item.name}>
                                  {item.name}
                                </p>
                                <p className="text-xs font-bold text-emerald-700 mt-0.5">
                                  {item.priceFormatted || "₹ 0"}
                                </p>
                              </div>
                            </div>

                            <div className="text-[10px] text-slate-500 font-mono truncate bg-slate-50 px-1.5 py-0.5 rounded border border-slate-100 flex items-center gap-1">
                              <ExternalLink size={10} className="shrink-0 text-slate-400" />
                              <span className="truncate">{item.productUrl || "/products"}</span>
                            </div>

                            <div className="flex items-center justify-between pt-1 border-t border-slate-100 text-[10px]">
                              <button
                                type="button"
                                onClick={() => setFavPickerSlotIdx(idx)}
                                className="font-bold text-brand hover:text-brand/80 flex items-center gap-1 cursor-pointer"
                              >
                                <Search size={11} />
                                <span>Change Product</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setFavEditingSlotIdx(idx)}
                                className="font-semibold text-slate-600 hover:text-slate-900 flex items-center gap-0.5 cursor-pointer"
                              >
                                <Sliders size={11} />
                                <span>Edit / Image</span>
                              </button>
                            </div>
                          </div>
                        ) : isEditing ? (
                          <div className="space-y-2 bg-slate-50/70 p-2.5 rounded border border-slate-200">
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] font-bold text-slate-700 uppercase">Edit Product Slot</span>
                              <button
                                type="button"
                                onClick={() => setFavEditingSlotIdx(null)}
                                className="text-[10px] font-bold text-slate-500 hover:text-slate-800"
                              >
                                Close
                              </button>
                            </div>

                            <div>
                              <label className="block text-[9px] font-bold text-slate-600 uppercase mb-0.5">Name</label>
                              <input
                                type="text"
                                value={item?.name || ""}
                                onChange={(e) => handleUpdateFavItem(idx, { name: e.target.value })}
                                placeholder="Product Name"
                                className="w-full bg-white border border-slate-300 text-xs px-2 py-1 rounded font-medium"
                              />
                            </div>

                            <div>
                              <label className="block text-[9px] font-bold text-slate-600 uppercase mb-0.5">Brand</label>
                              <input
                                type="text"
                                value={item?.brand || ""}
                                onChange={(e) => handleUpdateFavItem(idx, { brand: e.target.value })}
                                placeholder="e.g. AXOR, RYNOX"
                                className="w-full bg-white border border-slate-300 text-xs px-2 py-1 rounded"
                              />
                            </div>

                            <div>
                              <label className="block text-[9px] font-bold text-slate-600 uppercase mb-0.5">Price Display</label>
                              <input
                                type="text"
                                value={item?.priceFormatted || ""}
                                onChange={(e) => handleUpdateFavItem(idx, { priceFormatted: e.target.value })}
                                placeholder="e.g. ₹ 4,999"
                                className="w-full bg-white border border-slate-300 text-xs px-2 py-1 rounded"
                              />
                            </div>

                            <div>
                              <label className="block text-[9px] font-bold text-slate-600 uppercase mb-0.5">Link URL</label>
                              <input
                                type="text"
                                value={item?.productUrl || "/products"}
                                onChange={(e) => handleUpdateFavItem(idx, { productUrl: e.target.value })}
                                placeholder="/products/..."
                                className="w-full bg-white border border-slate-300 text-xs px-2 py-1 rounded"
                              />
                            </div>

                            <div>
                              <label className="block text-[9px] font-bold text-slate-600 uppercase mb-0.5">Photo (WebP & S3)</label>
                              <ImageUploadWebP
                                value={item?.imageUrl || ""}
                                onChange={(url) => handleUpdateFavItem(idx, { imageUrl: url })}
                                aspectRatio="aspect-square"
                                hint="Square 1:1 image. Converted automatically to WebP and saved directly to S3."
                                recommendedDimensions="600 x 600 px (Square)"
                              />
                            </div>
                          </div>
                        ) : (
                          <div className="py-6 flex flex-col items-center justify-center text-center space-y-2">
                            <Box size={24} className="text-slate-300" />
                            <p className="text-[11px] text-slate-400">Automatic Catalog Item</p>
                            <div className="flex flex-col gap-1 w-full pt-1">
                              <button
                                type="button"
                                onClick={() => setFavPickerSlotIdx(idx)}
                                className="w-full py-1.5 px-2 bg-brand hover:bg-brand/90 text-white rounded text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer shadow-2xs"
                              >
                                <Search size={12} />
                                <span>Choose Product</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  handleUpdateFavItem(idx, { name: "Custom Product", productUrl: "/products" });
                                  setFavEditingSlotIdx(idx);
                                }}
                                className="w-full py-1 px-2 border border-slate-300 hover:bg-white text-slate-600 rounded text-[10px] font-medium flex items-center justify-center gap-1 cursor-pointer"
                              >
                                <Upload size={11} />
                                <span>Custom / Upload</span>
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Product Category Picker Modal for Riders Favourites */}
              <ProductCategoryPicker
                isOpen={favPickerSlotIdx !== null}
                onClose={() => setFavPickerSlotIdx(null)}
                onSelect={handleProductSelectedForRidersFav}
                mode="product-only"
                title={favPickerSlotIdx !== null ? `Select Product for Slot #${favPickerSlotIdx + 1}` : "Select Product"}
              />
            </div>
          )}

          {/* ========================================================= */}
          {/* SECTION 4: STORE4RIDERS ON INSTA & PROMO BANNERS */}
          {/* ========================================================= */}
          {activeSection === "socialMedia" && (
            <div className="bg-white border border-slate-200 rounded-lg p-4 shadow-xs space-y-4">
              <div className="border-b border-slate-100 pb-2">
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <Instagram className="w-4 h-4 text-brand" />
                  Store4Riders on Insta & Side Promo Banners
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Upload vertical reel images (converts to WebP) and configure the 2 right-side promotional banners.
                </p>
              </div>

              {/* Dedicated Workspace Link Banner */}
              <div className="bg-gradient-to-r from-purple-50 via-pink-50 to-amber-50 border border-pink-200/80 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#f09433] via-[#dc2743] to-[#bc1888] flex items-center justify-center text-white shrink-0 shadow-xs">
                    <Instagram className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-slate-900">Dedicated Full-Screen Workspace</h4>
                    <p className="text-[11px] text-slate-500">Manage reels, views analytics, and auto-sync in the dedicated full-screen page.</p>
                  </div>
                </div>
                <Link
                  href="/admin/homepage/reels"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-pink-300 hover:border-pink-400 text-slate-800 font-bold text-xs shadow-2xs transition-all hover:shadow-xs shrink-0 self-start sm:self-auto cursor-pointer"
                >
                  <span>Open Dedicated Page</span>
                  <ExternalLink className="w-3 h-3 text-brand" />
                </Link>
              </div>

              {/* Section Meta Inputs */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Section Heading (Title)
                  </label>
                  <input
                    type="text"
                    value={sectionsState.socialMedia.sectionTitle}
                    onChange={(e) =>
                      setSectionsState((prev) => ({
                        ...prev,
                        socialMedia: {
                          ...prev.socialMedia,
                          sectionTitle: e.target.value,
                        },
                      }))
                    }
                    className="w-full bg-white border border-slate-300 text-slate-900 text-xs px-3 py-1.5 rounded-md focus:outline-none focus:border-brand font-semibold shadow-2xs"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Section Subtitle / Tagline
                  </label>
                  <input
                    type="text"
                    value={sectionsState.socialMedia.sectionSubtitle || ""}
                    onChange={(e) =>
                      setSectionsState((prev) => ({
                        ...prev,
                        socialMedia: {
                          ...prev.socialMedia,
                          sectionSubtitle: e.target.value,
                        },
                      }))
                    }
                    placeholder="e.g. Tag @store4riders to be featured. Catch gear reviews & ride action!"
                    className="w-full bg-white border border-slate-300 text-slate-900 text-xs px-3 py-1.5 rounded-md focus:outline-none focus:border-brand font-medium shadow-2xs"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Instagram Handle
                  </label>
                  <input
                    type="text"
                    value={sectionsState.socialMedia.instagramHandle || "store4riders"}
                    onChange={(e) =>
                      setSectionsState((prev) => ({
                        ...prev,
                        socialMedia: {
                          ...prev.socialMedia,
                          instagramHandle: e.target.value,
                        },
                      }))
                    }
                    placeholder="store4riders"
                    className="w-full bg-white border border-slate-300 text-slate-900 text-xs px-3 py-1.5 rounded-md focus:outline-none focus:border-brand font-medium shadow-2xs"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Instagram Profile Link
                  </label>
                  <input
                    type="text"
                    value={sectionsState.socialMedia.instagramProfileUrl || "https://www.instagram.com/store4riders/"}
                    onChange={(e) =>
                      setSectionsState((prev) => ({
                        ...prev,
                        socialMedia: {
                          ...prev.socialMedia,
                          instagramProfileUrl: e.target.value,
                        },
                      }))
                    }
                    placeholder="https://www.instagram.com/store4riders/"
                    className="w-full bg-white border border-slate-300 text-slate-900 text-xs px-3 py-1.5 rounded-md focus:outline-none focus:border-brand font-medium shadow-2xs"
                  />
                </div>
              </div>

              {/* Instagram Video Reels Manager */}
              <div className="border-t border-slate-100 pt-3 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                      <Film size={14} className="text-brand" />
                      <span>Instagram Video Reels</span>
                      <span className="bg-slate-100 text-slate-700 px-2 py-0.5 rounded-full text-[10px] font-mono">
                        {sectionsState.socialMedia.reels?.length || 0} configured
                      </span>
                    </h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Add video reels via Instagram Embed Link or direct Video File Upload (.mp4/.webm). Customers can click any reel on the storefront homepage to play it in a video modal.
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        syncInstagramMutation.mutate(
                          {},
                          {
                            onSuccess: (data) => {
                              if (data?.sections?.socialMedia) {
                                setSectionsState((prev) => ({
                                  ...prev,
                                  socialMedia: {
                                    ...prev.socialMedia,
                                    ...data.sections.socialMedia,
                                    reels: Array.isArray(data.sections.socialMedia.reels)
                                      ? data.sections.socialMedia.reels
                                      : [],
                                  },
                                }));
                              }
                            },
                          }
                        )
                      }
                      disabled={syncInstagramMutation.isPending}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gradient-to-r from-[#f09433] via-[#dc2743] to-[#bc1888] hover:opacity-90 text-white font-bold text-xs uppercase tracking-wider shadow-2xs transition-all cursor-pointer disabled:opacity-50"
                    >
                      {syncInstagramMutation.isPending ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Instagram className="w-3.5 h-3.5" />
                      )}
                      <span>Sync Instagram Live</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handlePersistSections(sectionsState, "Instagram reels saved successfully!")}
                      disabled={updateMutation.isPending}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs uppercase tracking-wider shadow-2xs transition-all cursor-pointer disabled:opacity-50"
                    >
                      {updateMutation.isPending ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      )}
                      <span>Save Reels</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleOpenAddReel}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-brand hover:bg-brand/90 text-white font-bold text-xs uppercase tracking-wider shadow-2xs transition-all w-fit cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add New Reel</span>
                    </button>
                  </div>
                </div>

                {/* Instagram API Sync Schedule & Rate Limit Guidelines Banner */}
                <div className="rounded-xl border border-amber-200/80 bg-gradient-to-r from-amber-50/70 via-orange-50/40 to-slate-50 p-3 sm:p-3.5 text-xs text-slate-700 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200/60 pb-2">
                    <div className="flex items-center gap-2">
                      <div className="w-6 h-6 rounded-md bg-amber-500/10 text-amber-700 flex items-center justify-center shrink-0">
                        <Clock className="w-3.5 h-3.5" />
                      </div>
                      <span className="font-bold text-slate-800 text-xs">
                        Instagram Live Sync Schedule & Rate-Limit Rules
                      </span>
                    </div>

                    {/* Last Synced Badge */}
                    <div className="flex items-center gap-1.5 text-[11px] font-mono">
                      <span className="text-slate-500">Last Synced:</span>
                      {sectionsState.socialMedia.lastSyncedAt ? (
                        <span className="font-semibold text-emerald-700 bg-emerald-100/80 px-2 py-0.5 rounded-md">
                          {new Date(sectionsState.socialMedia.lastSyncedAt).toLocaleString("en-IN", {
                            day: "2-digit",
                            month: "short",
                            year: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                            hour12: true,
                          })}
                        </span>
                      ) : (
                        <span className="text-amber-700 bg-amber-100/80 px-2 py-0.5 rounded-md">
                          Not synced yet
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5 pt-0.5 text-[11px]">
                    <div className="space-y-1">
                      <div className="font-bold text-slate-800 flex items-center gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                        <span>Recommended Frequency</span>
                      </div>
                      <p className="text-slate-600 leading-relaxed">
                        Fetch <strong>once every 12 to 24 hours</strong> (daily), or immediately after publishing a new Reel/Post on Instagram.
                      </p>
                    </div>

                    <div className="space-y-1">
                      <div className="font-bold text-slate-800 flex items-center gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
                        <span>Background Auto-Sync</span>
                      </div>
                      <p className="text-slate-600 leading-relaxed">
                        The backend automatically checks for new reels in the background <strong>every 15 to 30 minutes</strong>. Manual syncing is only needed for instant updates.
                      </p>
                    </div>

                    <div className="space-y-1">
                      <div className="font-bold text-slate-800 flex items-center gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                        <span>Meta API Rate Limits</span>
                      </div>
                      <p className="text-slate-600 leading-relaxed">
                        Meta caps Graph API calls at <strong>200 calls/hr</strong>. Rapid continuous clicks can trigger an API lockout (Error #32).
                      </p>
                    </div>

                    <div className="space-y-1">
                      <div className="font-bold text-slate-800 flex items-center gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-purple-500" />
                        <span>Admin Sequence & Overrides</span>
                      </div>
                      <p className="text-slate-600 leading-relaxed">
                        Your manual sequence (<strong>◀ / ▶</strong>), custom titles, and active/hidden states are <strong>never overwritten</strong>. Sync only refreshes views/likes and pulls brand-new posts.
                      </p>
                    </div>
                  </div>
                </div>

                {/* Reels Grid */}
                {(!sectionsState.socialMedia.reels || sectionsState.socialMedia.reels.length === 0) ? (
                  <div className="border-2 border-dashed border-slate-200 rounded-xl p-8 text-center bg-slate-50/50 flex flex-col items-center justify-center">
                    <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 mb-2">
                      <Film className="w-6 h-6" />
                    </div>
                    <p className="text-xs font-bold text-slate-700">No Instagram Reels Configured</p>
                    <p className="text-[11px] text-slate-500 max-w-sm mt-0.5 mb-3">
                      Add your Instagram reels or uploaded videos to display them on the storefront homepage with video playback modal.
                    </p>
                    <button
                      type="button"
                      onClick={handleOpenAddReel}
                      className="px-3.5 py-1.5 rounded-lg bg-white border border-slate-300 hover:border-brand text-slate-700 font-bold text-xs flex items-center gap-1.5 shadow-2xs cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5 text-brand" />
                      <span>Add First Reel</span>
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
                    {sectionsState.socialMedia.reels.map((reel, idx) => (
                      <div
                        key={reel._id || reel.videoUrl || idx}
                        className={`group relative rounded-xl overflow-hidden border bg-white flex flex-col shadow-2xs transition-all ${
                          reel.isActive === false ? "opacity-60 border-slate-200" : "border-slate-300 hover:border-brand hover:shadow-xs"
                        }`}
                      >
                        {/* Thumbnail Container (9:16) */}
                        <div className="relative aspect-[9/16] w-full bg-slate-900 overflow-hidden">
                          {reel.thumbnailUrl ? (
                            <CdnImage
                              src={reel.thumbnailUrl}
                              alt={reel.title || `Reel ${idx + 1}`}
                              fill
                              className="object-cover"
                              sizes="160px"
                              unoptimized={true}
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-slate-500">
                              <Film className="w-6 h-6" />
                            </div>
                          )}

                          {/* Source Badge */}
                          <div className="absolute top-2 left-2 z-10">
                            <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded text-white backdrop-blur-xs flex items-center gap-0.5 shadow-xs ${
                              reel.videoType === "upload" ? "bg-amber-600/90" : "bg-[#e1306c]/90"
                            }`}>
                              {reel.videoType === "upload" ? (
                                <>
                                  <Video className="w-2.5 h-2.5" />
                                  <span>MP4</span>
                                </>
                              ) : (
                                <>
                                  <Instagram className="w-2.5 h-2.5" />
                                  <span>Embed</span>
                                </>
                              )}
                            </span>
                          </div>

                          {/* Active Toggle Switch */}
                          <button
                            type="button"
                            onClick={() => handleToggleReelActive(idx)}
                            title={reel.isActive === false ? "Click to Activate" : "Click to Deactivate"}
                            className="absolute top-2 right-2 z-10 w-5 h-5 rounded-full bg-black/60 backdrop-blur-xs flex items-center justify-center text-white hover:scale-110 transition-transform cursor-pointer"
                          >
                            <span className={`w-2 h-2 rounded-full ${reel.isActive === false ? "bg-slate-400" : "bg-emerald-400"}`} />
                          </button>

                          {/* Views & Likes Badges */}
                          <div className="absolute bottom-1.5 inset-x-2 z-10 flex items-center justify-between text-white text-[10px] font-bold drop-shadow-md">
                            <div className="flex items-center gap-1">
                              <Play className="w-2.5 h-2.5 fill-current text-banner" />
                              <span>{reel.views || "0"}</span>
                            </div>
                            {reel.likes && (
                              <div className="flex items-center gap-0.5 text-white/90">
                                <Heart className="w-2.5 h-2.5 fill-current text-rose-400" />
                                <span>{reel.likes}</span>
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Card Info & Actions */}
                        <div className="p-2 flex flex-col justify-between flex-1 bg-white">
                          <div>
                            {reel.timestamp && (
                              <span className="text-[9.5px] font-mono text-slate-400 block mb-0.5">
                                {new Date(reel.timestamp).toLocaleDateString("en-IN", {
                                  day: "2-digit",
                                  month: "short",
                                  year: "numeric",
                                })}
                              </span>
                            )}
                            <p className="text-[11px] font-bold text-slate-800 line-clamp-2 leading-tight mb-2" title={reel.title}>
                              {reel.title || "Untitled Reel"}
                            </p>
                          </div>

                          <div className="flex items-center justify-between pt-1 border-t border-slate-100 text-[10px]">
                            {/* Reorder arrows */}
                            <div className="flex items-center gap-1 text-slate-400">
                              <button
                                type="button"
                                onClick={() => handleMoveReel(idx, "up")}
                                disabled={idx === 0}
                                className="hover:text-slate-700 disabled:opacity-30 disabled:hover:text-slate-400 cursor-pointer"
                                title="Move Earlier"
                              >
                                ◀
                              </button>
                              <span className="font-mono text-slate-500 font-semibold">{idx + 1}</span>
                              <button
                                type="button"
                                onClick={() => handleMoveReel(idx, "down")}
                                disabled={!sectionsState.socialMedia.reels || idx === sectionsState.socialMedia.reels.length - 1}
                                className="hover:text-slate-700 disabled:opacity-30 disabled:hover:text-slate-400 cursor-pointer"
                                title="Move Later"
                              >
                                ▶
                              </button>
                            </div>

                            {/* Action Buttons */}
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleOpenEditReel(idx)}
                                className="p-1 text-slate-600 hover:text-brand hover:bg-slate-100 rounded transition-colors cursor-pointer"
                                title="Edit Reel"
                              >
                                <Sliders className="w-3 h-3" />
                              </button>

                              <button
                                type="button"
                                onClick={() => handleDeleteReel(idx)}
                                className="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors cursor-pointer"
                                title="Remove Reel"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Side Banners with SKU / Category Search */}
              <div className="border-t border-slate-100 pt-3 space-y-3">
                <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                  <Tag size={14} className="text-brand" />
                  Side Promotional Banners
                </h3>

                <div className="space-y-4">
                  {/* Top Promo Banner */}
                  <div className="bg-slate-50/80 border border-slate-200 rounded-lg p-4 shadow-2xs space-y-3">
                    <div className="flex items-center justify-between border-b border-slate-200/80 pb-2">
                      <span className="text-xs font-bold text-slate-800 uppercase flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full bg-brand shrink-0" />
                        Top Promo Banner
                      </span>
                      <span className="text-[10px] font-mono font-medium text-brand bg-brand/5 px-2.5 py-0.5 rounded border border-brand/20">
                        Banner ~16:7 (1200×500 px)
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
                      <div className="md:col-span-4 lg:col-span-4">
                        <ImageUploadWebP
                          label="Banner Image"
                          value={sectionsState.socialMedia.bannerTop.imageUrl}
                          onChange={(url) =>
                            setSectionsState((prev) => ({
                              ...prev,
                              socialMedia: {
                                ...prev.socialMedia,
                                bannerTop: { ...prev.socialMedia.bannerTop, imageUrl: url },
                              },
                            }))
                          }
                          aspectRatio="aspect-[16/7]"
                          recommendedDimensions="1200 × 500 px (Retina: 1920 × 800)"
                          recommendedRatio="~16:7 Banner (2.4 : 1)"
                          safeAreaNotice="Keep heads, faces & helmets in top 70%. Bottom 30% has card title."
                          hint="Auto WebP (~100–180 KB). Auto Focal Alignment preserves faces & helmets."
                        />
                      </div>

                      <div className="md:col-span-8 lg:col-span-8 space-y-3.5">
                        <LinkSelectorInput
                          label="Banner Destination Link"
                          value={sectionsState.socialMedia.bannerTop.linkUrl}
                          onChange={(url) =>
                            setSectionsState((prev) => ({
                              ...prev,
                              socialMedia: {
                                ...prev.socialMedia,
                                bannerTop: { ...prev.socialMedia.bannerTop, linkUrl: url },
                              },
                            }))
                          }
                          placeholder="e.g. /products or click 'Browse Catalog'"
                        />

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                              Card Title (Optional)
                            </label>
                            <input
                              type="text"
                              value={sectionsState.socialMedia.bannerTop.title || ""}
                              onChange={(e) =>
                                setSectionsState((prev) => ({
                                  ...prev,
                                  socialMedia: {
                                    ...prev.socialMedia,
                                    bannerTop: { ...prev.socialMedia.bannerTop, title: e.target.value },
                                  },
                                }))
                              }
                              placeholder="e.g. RIDING BOOTS"
                              className="w-full bg-white border border-slate-300 text-slate-800 text-xs px-3 py-2 rounded-md focus:outline-none focus:border-brand shadow-2xs font-semibold"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                              Card Description (Optional)
                            </label>
                            <input
                              type="text"
                              value={sectionsState.socialMedia.bannerTop.description || ""}
                              onChange={(e) =>
                                setSectionsState((prev) => ({
                                  ...prev,
                                  socialMedia: {
                                    ...prev.socialMedia,
                                    bannerTop: { ...prev.socialMedia.bannerTop, description: e.target.value },
                                  },
                                }))
                              }
                              placeholder="e.g. CE Certified Protection"
                              className="w-full bg-white border border-slate-300 text-slate-800 text-xs px-3 py-2 rounded-md focus:outline-none focus:border-brand shadow-2xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1 flex items-center gap-1.5">
                              <span className="w-2 h-2 rounded-full bg-[#FF5429]" />
                              Orange CTA Button Text (Optional)
                            </label>
                            <input
                              type="text"
                              value={sectionsState.socialMedia.bannerTop.buttonText || ""}
                              onChange={(e) =>
                                setSectionsState((prev) => ({
                                  ...prev,
                                  socialMedia: {
                                    ...prev.socialMedia,
                                    bannerTop: { ...prev.socialMedia.bannerTop, buttonText: e.target.value },
                                  },
                                }))
                              }
                              placeholder="e.g. SHOP NOW"
                              className="w-full bg-white border border-[#FF5429]/40 text-[#FF5429] text-xs px-3 py-2 rounded-md focus:outline-none focus:border-[#FF5429] focus:ring-1 focus:ring-[#FF5429]/20 shadow-2xs font-bold"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                            Auto Focal Alignment (Prevents Heads & Helmets from Cropping)
                          </label>
                          <SearchableSelect
                            value={sectionsState.socialMedia.bannerTop.imagePosition || "top"}
                            onChange={(val) =>
                              setSectionsState((prev) => ({
                                ...prev,
                                socialMedia: {
                                  ...prev.socialMedia,
                                  bannerTop: {
                                    ...prev.socialMedia.bannerTop,
                                    imagePosition: val as "top" | "center" | "bottom",
                                  },
                                },
                              }))
                            }
                            searchable={false}
                            ariaLabel="Banner Top Auto Focal Alignment"
                            buttonClassName="!border-slate-300 !text-slate-800 !text-xs !px-3 !py-2 !rounded-md !font-medium"
                            options={[
                              { label: "Top Focus (Recommended — Keeps faces, heads & helmets safe)", value: "top" },
                              { label: "Center Focus (Standard)", value: "center" },
                              { label: "Bottom Focus", value: "bottom" },
                            ]}
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Bottom Promo Banner with Badge Card */}
                  <div className="bg-slate-50/80 border border-slate-200 rounded-lg p-4 shadow-2xs space-y-3">
                    <div className="flex items-center justify-between border-b border-slate-200/80 pb-2">
                      <span className="text-xs font-bold text-slate-800 uppercase flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full bg-brand shrink-0" />
                        Bottom Promo Banner with Badge Card
                      </span>
                      <span className="text-[10px] font-mono font-medium text-brand bg-brand/5 px-2.5 py-0.5 rounded border border-brand/20">
                        Banner ~16:7 (1200×500 px)
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
                      <div className="md:col-span-4 lg:col-span-4">
                        <ImageUploadWebP
                          label="Banner Image"
                          value={sectionsState.socialMedia.bannerBottom.imageUrl}
                          onChange={(url) =>
                            setSectionsState((prev) => ({
                              ...prev,
                              socialMedia: {
                                ...prev.socialMedia,
                                bannerBottom: { ...prev.socialMedia.bannerBottom, imageUrl: url },
                              },
                            }))
                          }
                          aspectRatio="aspect-[16/7]"
                          recommendedDimensions="1200 × 500 px (Retina: 1920 × 800)"
                          recommendedRatio="~16:7 Banner (2.4 : 1)"
                          safeAreaNotice="Keep heads, faces & helmets in top 70%. Bottom 30% has card title."
                          hint="Auto WebP (~100–180 KB). Auto Focal Alignment preserves faces & helmets."
                        />
                      </div>

                      <div className="md:col-span-8 lg:col-span-8 space-y-3.5">
                        <LinkSelectorInput
                          label="Banner Destination Link"
                          value={sectionsState.socialMedia.bannerBottom.linkUrl}
                          onChange={(url) =>
                            setSectionsState((prev) => ({
                              ...prev,
                              socialMedia: {
                                ...prev.socialMedia,
                                bannerBottom: { ...prev.socialMedia.bannerBottom, linkUrl: url },
                              },
                            }))
                          }
                          onAutoFill={(data) => {
                            const itemTitle = data.title;
                            const catTitle = data.categoryName;
                            if (itemTitle || catTitle) {
                              setSectionsState((prev) => ({
                                ...prev,
                                socialMedia: {
                                  ...prev.socialMedia,
                                  bannerBottom: {
                                    ...prev.socialMedia.bannerBottom,
                                    ...(itemTitle ? { title: itemTitle } : {}),
                                    ...(catTitle ? { subtitle: catTitle } : {}),
                                  },
                                },
                              }));
                            }
                          }}
                          placeholder="e.g. /products or click 'Browse Catalog'"
                        />

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                              Badge Title (Optional)
                            </label>
                            <input
                              type="text"
                              value={sectionsState.socialMedia.bannerBottom.title}
                              onChange={(e) =>
                                setSectionsState((prev) => ({
                                  ...prev,
                                  socialMedia: {
                                    ...prev.socialMedia,
                                    bannerBottom: { ...prev.socialMedia.bannerBottom, title: e.target.value },
                                  },
                                }))
                              }
                              placeholder="e.g. NEW ARRIVALS"
                              className="w-full bg-white border border-slate-300 text-slate-800 text-xs px-3 py-2 rounded-md focus:outline-none focus:border-brand shadow-2xs font-semibold"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                              Badge Subtitle / Desc (Optional)
                            </label>
                            <input
                              type="text"
                              value={sectionsState.socialMedia.bannerBottom.subtitle}
                              onChange={(e) =>
                                setSectionsState((prev) => ({
                                  ...prev,
                                  socialMedia: {
                                    ...prev.socialMedia,
                                    bannerBottom: { ...prev.socialMedia.bannerBottom, subtitle: e.target.value },
                                  },
                                }))
                              }
                              placeholder="e.g. Explore Now"
                              className="w-full bg-white border border-slate-300 text-slate-800 text-xs px-3 py-2 rounded-md focus:outline-none focus:border-brand shadow-2xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1 flex items-center gap-1.5">
                              <span className="w-2 h-2 rounded-full bg-[#FF5429]" />
                              Orange CTA Button Text (Optional)
                            </label>
                            <input
                              type="text"
                              value={sectionsState.socialMedia.bannerBottom.buttonText || ""}
                              onChange={(e) =>
                                setSectionsState((prev) => ({
                                  ...prev,
                                  socialMedia: {
                                    ...prev.socialMedia,
                                    bannerBottom: { ...prev.socialMedia.bannerBottom, buttonText: e.target.value },
                                  },
                                }))
                              }
                              placeholder="e.g. EXPLORE NOW"
                              className="w-full bg-white border border-[#FF5429]/40 text-[#FF5429] text-xs px-3 py-2 rounded-md focus:outline-none focus:border-[#FF5429] focus:ring-1 focus:ring-[#FF5429]/20 shadow-2xs font-bold"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                            Auto Focal Alignment (Prevents Heads & Helmets from Cropping)
                          </label>
                          <SearchableSelect
                            value={sectionsState.socialMedia.bannerBottom.imagePosition || "top"}
                            onChange={(val) =>
                              setSectionsState((prev) => ({
                                ...prev,
                                socialMedia: {
                                  ...prev.socialMedia,
                                  bannerBottom: {
                                    ...prev.socialMedia.bannerBottom,
                                    imagePosition: val as "top" | "center" | "bottom",
                                  },
                                },
                              }))
                            }
                            searchable={false}
                            ariaLabel="Banner Bottom Auto Focal Alignment"
                            buttonClassName="!border-slate-300 !text-slate-800 !text-xs !px-3 !py-2 !rounded-md !font-medium"
                            options={[
                              { label: "Top Focus (Recommended — Keeps faces, heads & helmets safe)", value: "top" },
                              { label: "Center Focus (Standard)", value: "center" },
                              { label: "Bottom Focus", value: "bottom" },
                            ]}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Dedicated Save Action Bar for Promotional Cards */}
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pt-3 border-t border-slate-200">
                  <div className="text-[11px] text-slate-500">
                    <span className="font-semibold text-slate-700">Ready to publish?</span> Card text, titles, links, and orange CTA buttons will update on the storefront immediately.
                  </div>
                  <button
                    type="button"
                    onClick={() => handlePersistSections(sectionsState, "Promotional banner cards saved successfully!")}
                    disabled={updateMutation.isPending}
                    className="inline-flex items-center gap-1.5 bg-[#FF5429] hover:bg-[#e0451d] disabled:opacity-50 text-white font-bold text-xs px-4 py-2 rounded-md shadow-xs shadow-[#FF5429]/25 transition-all cursor-pointer shrink-0"
                  >
                    {updateMutation.isPending ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Save size={14} />
                    )}
                    <span>{updateMutation.isPending ? "Saving..." : "Save Promotional Cards"}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ========================================================= */}
          {/* SECTION 5: CUSTOMER REVIEWS */}
          {/* ========================================================= */}
          {activeSection === "testimonials" && (
            <div className="bg-white border border-slate-200 rounded-lg p-4 shadow-xs space-y-3.5">
              <div className="border-b border-slate-100 pb-2">
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <MessageSquareQuote className="w-4 h-4 text-brand" />
                  Customer Reviews Section
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Headline for the customer testimonials slider on your storefront.
                </p>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Section Heading (Title)
                </label>
                <input
                  type="text"
                  value={sectionsState.testimonials.sectionTitle}
                  onChange={(e) =>
                    setSectionsState((prev) => ({
                      ...prev,
                      testimonials: {
                        ...prev.testimonials,
                        sectionTitle: e.target.value,
                      },
                    }))
                  }
                  placeholder="e.g. LOVED BY 50,000+ RIDERS"
                  className="w-full bg-white border border-slate-300 text-slate-900 text-xs px-3 py-1.5 rounded-md focus:outline-none focus:border-brand font-semibold shadow-2xs"
                />
              </div>

              <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-900">
                <p className="font-bold flex items-center gap-1.5 mb-0.5 text-blue-800">
                  <Info size={13} className="text-blue-600" />
                  Verified Review Stream:
                </p>
                <p className="text-[11px] text-blue-700">
                  Reviews are automatically synced from live customer submissions in the Review Module and Google Reviews integration.
                </p>
              </div>
            </div>
          )}

          {/* ========================================================= */}
          {/* SECTION 6: TOP ANNOUNCEMENT BAR */}
          {/* ========================================================= */}
          {activeSection === "topBanner" && (
            <div className="bg-white border border-slate-200 rounded-lg p-4 shadow-xs space-y-3.5">
              <div className="border-b border-slate-100 pb-2">
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <Megaphone className="w-4 h-4 text-brand" />
                  Top Announcement Bar (Header Banner)
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Marquee notice bar shown at the absolute top of the website.
                </p>
              </div>

              <div className="flex items-center gap-2.5 p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                <input
                  type="checkbox"
                  id="bannerActive"
                  checked={sectionsState.topBanner.isEnabled}
                  onChange={(e) =>
                    setSectionsState((prev) => ({
                      ...prev,
                      topBanner: {
                        ...prev.topBanner,
                        isEnabled: e.target.checked,
                      },
                    }))
                  }
                  className="w-3.5 h-3.5 text-brand rounded border-slate-300 focus:ring-brand"
                />
                <label htmlFor="bannerActive" className="text-xs font-bold text-slate-800 cursor-pointer">
                  Enable Announcement Bar on Storefront
                </label>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Announcement Message
                </label>
                <input
                  type="text"
                  value={sectionsState.topBanner.message}
                  onChange={(e) =>
                    setSectionsState((prev) => ({
                      ...prev,
                      topBanner: {
                        ...prev.topBanner,
                        message: e.target.value,
                      },
                    }))
                  }
                  placeholder="e.g. MID SEASON SALE: 20% OFF ALL GEAR"
                  className="w-full bg-white border border-slate-300 text-slate-900 text-xs px-3 py-1.5 rounded-md focus:outline-none focus:border-brand font-medium shadow-2xs"
                />
              </div>

              <div>
                <LinkSelectorInput
                  label="Announcement Destination Link"
                  value={sectionsState.topBanner.linkUrl || ""}
                  onChange={(url) =>
                    setSectionsState((prev) => ({
                      ...prev,
                      topBanner: {
                        ...prev.topBanner,
                        linkUrl: url,
                      },
                    }))
                  }
                  placeholder="e.g. /products or /sale"
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Instagram Reel Editor Modal */}
      <ReelEditorModal
        isOpen={isReelModalOpen}
        onClose={() => setIsReelModalOpen(false)}
        initialReel={
          editingReelIdx !== null && sectionsState.socialMedia.reels
            ? sectionsState.socialMedia.reels[editingReelIdx] || null
            : null
        }
        onSave={handleSaveReel}
      />
    </div>
  );
}
