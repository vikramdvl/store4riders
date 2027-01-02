"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { 
  ArrowLeft, Save, Eye, Layers, IndianRupee, Image as ImageIcon, 
  Sliders, GitBranch, Share2, Search, ChevronLeft, ChevronRight,
  AlertCircle, CheckCircle2 
} from "lucide-react";
import Button from "@/components/ui/Button";
import { toast } from "sonner";
import { useBrands, useCreateBrand } from "@/core/hooks/useBrands";
import { useCategoryTree } from "@/core/hooks/useCategories";
import { useCreateProduct, useUpdateProduct, useProductBySlug } from "@/core/hooks/useProducts";
import { normalizeExternalImageUrl } from "@/core/utils/mediaUrlHelper";
import { compressImageToWebP, uploadImageToS3 } from "@/core/utils/imageCompressor";

// Re-export constants & types for backwards compatibility
export * from "./product-form/product-form.types";
export * from "./product-form/product-specs.constants";

import { 
  ProductFormProps, ProductFormTab, ProductImage, ProductVariant, 
  CustomAttribute, ProductFaq 
} from "./product-form/product-form.types";
import {
  extractNormalizedGenders,
  findProductCategoryChainInTree,
  normalizeLookupKey,
} from "@store4riders/shared-utils";
import { 
  CATEGORY_SPEC_DEFINITIONS, detectAttributeSetFromCategory, getCategoryBlueprint, normalizeAttributeSetCode
} from "./product-form/product-specs.constants";
import { 
  ProductFormProvider, ProductFormContextType 
} from "./product-form/ProductFormContext";
import { ProductBasicTab } from "./product-form/tabs/ProductBasicTab";
import { ProductPricingTab } from "./product-form/tabs/ProductPricingTab";
import { ProductMediaTab } from "./product-form/tabs/ProductMediaTab";
import { ProductSpecsTab } from "./product-form/tabs/ProductSpecsTab";
import { ProductVariantsTab } from "./product-form/tabs/ProductVariantsTab";
import { ProductRelationsTab } from "./product-form/tabs/ProductRelationsTab";
import { ProductSeoTab } from "./product-form/tabs/ProductSeoTab";
import { QuickAddBrandModal } from "./product-form/modals/QuickAddBrandModal";
import { VariantSettingsModal } from "./product-form/modals/VariantSettingsModal";
import { ProductReviewModal } from "./product-form/modals/ProductReviewModal";

const formatDateForInput = (val: any): string => {
  if (!val) return "";
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (!trimmed) return "";
    if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
      return trimmed.split("T")[0];
    }
    const ddmmyyyyMatch = trimmed.match(/^(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})/);
    if (ddmmyyyyMatch) {
      const [, day, month, year] = ddmmyyyyMatch;
      return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
    }
  }
  try {
    const d = new Date(val);
    if (!isNaN(d.getTime())) {
      return d.toISOString().split("T")[0];
    }
  } catch {
    // Ignore invalid date
  }
  return "";
};

export function ProductForm({ mode, initialSlugOrId }: ProductFormProps) {
  const router = useRouter();
  const { data: brands = [] } = useBrands();
  const createBrand = useCreateBrand();
  const { data: categoryTree = [] } = useCategoryTree();
  const mediaWarningRef = React.useRef<string | null>(null);
  const createProduct = useCreateProduct({
    onMediaWarning: (msg) => {
      mediaWarningRef.current = msg;
    },
  });
  const updateProduct = useUpdateProduct({
    onMediaWarning: (msg) => {
      mediaWarningRef.current = msg;
    },
  });

  // If edit mode, load product data
  const { data: existingProduct, isLoading: isLoadingProduct } = useProductBySlug(
    mode === "edit" ? (initialSlugOrId || "") : "",
    undefined,
    { scope: "admin" }
  );

  const [activeTab, setActiveTab] = useState<ProductFormTab>("basic");
  const [isReviewModalOpen, setIsReviewModalOpen] = useState(false);
  const [hasAttemptedSubmit, setHasAttemptedSubmit] = useState(false);

  // Form State: Basic
  const [name, setName] = useState("");
  const [sku, setSku] = useState("");
  const [slug, setSlug] = useState("");
  const [brand, setBrand] = useState("");
  const [isAddBrandOpen, setIsAddBrandOpen] = useState(false);
  const [newBrandName, setNewBrandName] = useState("");
  const [newBrandSlug, setNewBrandSlug] = useState("");
  const [newBrandLogo, setNewBrandLogo] = useState("");
  const [newBrandShowInMenu, setNewBrandShowInMenu] = useState(false);
  const [newBrandMenuGroup, setNewBrandMenuGroup] = useState("");
  const [isUploadingBrandLogo, setIsUploadingBrandLogo] = useState(false);
  const brandLogoInputRef = useRef<HTMLInputElement | null>(null);

  const [categoryId, setCategoryId] = useState("");
  const [categorySlugs, setCategorySlugs] = useState<string[]>([]);
  const [hiddenCategorySlugs, setHiddenCategorySlugs] = useState<string[]>([]);
  const [forcedCategorySlugs, setForcedCategorySlugs] = useState<string[]>([]);
  const [isSavingCategoryVisibility, setIsSavingCategoryVisibility] = useState(false);
  const hydratedProductKeyRef = useRef<string>("");
  const [productType, setProductType] = useState<"simple" | "configurable">("simple");
  const [status, setStatus] = useState<"draft" | "published" | "archived">("published");
  const [visibility, setVisibility] = useState("Catalog, Search");
  const [countryOfManufacture, setCountryOfManufacture] = useState("India");
  const [taxClassName, setTaxClassName] = useState("Taxable Goods (GST 18%)");
  const [hsnCode, setHsnCode] = useState("6506");
  const [isCustomTaxRate, setIsCustomTaxRate] = useState(false);
  const [customTaxRateInput, setCustomTaxRateInput] = useState<number | "">("");
  const [weight, setWeight] = useState<number | "">("");
  const [weightUnit, setWeightUnit] = useState<"kg" | "g" | "ml" | "L">("kg");
  const [length, setLength] = useState<number | "">("");
  const [breadth, setBreadth] = useState<number | "">("");
  const [height, setHeight] = useState<number | "">("");
  const [dimensionUnit, setDimensionUnit] = useState<"cm" | "in" | "mm">("cm");
  const [isFeatured, setIsFeatured] = useState(false);
  const [isBestSeller, setIsBestSeller] = useState(false);
  const [showFeaturedBadge, setShowFeaturedBadge] = useState(false);
  const [isFreeShipping, setIsFreeShipping] = useState(false);

  // Pricing & Inventory
  const [basePrice, setBasePrice] = useState<number | "">("");
  const [specialPrice, setSpecialPrice] = useState<number | "">("");
  const [specialPriceFromDate, setSpecialPriceFromDate] = useState("");
  const [specialPriceToDate, setSpecialPriceToDate] = useState("");
  const [mapPrice, setMapPrice] = useState<number | "">("");
  const [msrpPrice, setMsrpPrice] = useState<number | "">("");
  const [stockStatus, setStockStatus] = useState<number>(1);
  const [qty, setQty] = useState<number | "">(10);
  const [outOfStockQty, setOutOfStockQty] = useState<number | "">(0);
  const [minCartQty, setMinCartQty] = useState<number | "">(1);
  const [maxCartQty, setMaxCartQty] = useState<number | "">("");
  const [notifyOnStockBelow, setNotifyOnStockBelow] = useState<number | "">(2);
  const [allowBackorders, setAllowBackorders] = useState(false);
  const [shippingFee, setShippingFee] = useState<number | "">("");

  // Images & Media
  const [images, setImages] = useState<ProductImage[]>([]);
  const [draggedImgIdx, setDraggedImgIdx] = useState<number | null>(null);
  const [manualImageUrl, setManualImageUrl] = useState("");
  const [manualImageAlt, setManualImageAlt] = useState("");
  const [isCompressing, setIsCompressing] = useState(false);
  const [compressionBadge, setCompressionBadge] = useState<string | null>(null);
  const [videoUrl, setVideoUrl] = useState("");

  // Specs & Attributes
  const [attributeSetCode, setAttributeSetCodeState] = useState<string>("");
  const [hasManualTemplateOverride, setHasManualTemplateOverride] = useState<boolean>(false);
  const setAttributeSetCode = (val: string, options?: { manual?: boolean }) => {
    setAttributeSetCodeState(val);
    if (options?.manual !== undefined) {
      setHasManualTemplateOverride(options.manual);
    }
  };
  const [gender, setGender] = useState("");
  const [customAttributes, setCustomAttributes] = useState<CustomAttribute[]>([]);

  // Variants
  const [variants, setVariants] = useState<ProductVariant[]>([]);
  const [colorSwatches, setColorSwatches] = useState<Record<string, string>>({});
  const [variantImageModalIndex, setVariantImageModalIndex] = useState<number | null>(null);
  const [isUploadingVariantImage, setIsUploadingVariantImage] = useState(false);
  const [applyToAllSameColor, setApplyToAllSameColor] = useState(true);

  // Relations
  const [relatedSkusInput, setRelatedSkusInput] = useState("");
  const [upsellSkusInput, setUpsellSkusInput] = useState("");
  const [crosssellSkusInput, setCrosssellSkusInput] = useState("");

  // Content, SEO & FAQs
  const [shortDescription, setShortDescription] = useState("");
  const [description, setDescription] = useState("");
  const [sizeChart, setSizeChart] = useState("");
  const [metaTitle, setMetaTitle] = useState("");
  const [metaDescription, setMetaDescription] = useState("");
  const [metaKeywords, setMetaKeywords] = useState("");
  const [googleProductCategory, setGoogleProductCategory] = useState("");
  const [faqs, setFaqs] = useState<ProductFaq[]>([]);
  const [hasRestoredDraft, setHasRestoredDraft] = useState(false);
  const DRAFT_STORAGE_KEY = "store4riders_product_create_draft";

  // Apply Quick Size Preset
  const applySizePreset = (type: "volume" | "apparel" | "footwear" | "waist") => {
    let sizes: string[] = [];
    if (type === "volume") sizes = ["50ml", "100ml", "150ml", "250ml", "500ml", "1L"];
    if (type === "apparel") sizes = ["XS", "S", "M", "L", "XL", "2XL"];
    if (type === "footwear") sizes = ["EU 39", "EU 40", "EU 41", "EU 42", "EU 43", "EU 44", "EU 45"];
    if (type === "waist") sizes = ["30", "32", "34", "36", "38", "40"];

    const currentColor = variants[0]?.color || "Standard";
    const existingVariantPhoto = variants.find(
      (v) => (v.color || "").trim().toLowerCase() === currentColor.trim().toLowerCase() && v.imageUrl
    );
    const photoAlt = existingVariantPhoto?.altText || existingVariantPhoto?.images?.[0]?.altText;
    const cleanAltBase = photoAlt
      ? photoAlt.replace(/\s*\([^)]*\)$/, "").trim()
      : (name ? `${name} - ${currentColor}` : currentColor);

    const newVariants = sizes.map((s) => ({
      id: crypto.randomUUID(),
      sku: `${sku || "SKU"}-${s.replace(/\s+/g, "")}`,
      color: currentColor,
      size: s,
      price: basePrice || 0,
      specialPrice: (typeof specialPrice === "number" && specialPrice > 0 ? specialPrice : "") as number | "",
      stock: 10,
      imageUrl: existingVariantPhoto?.imageUrl,
      altText: existingVariantPhoto?.imageUrl ? `${cleanAltBase} (${s})` : undefined,
      images: existingVariantPhoto?.imageUrl ? [{ id: crypto.randomUUID(), url: existingVariantPhoto.imageUrl, altText: `${cleanAltBase} (${s})` }] : [],
    }));
    setVariants((prev) => [...prev, ...newVariants]);
  };

  const getAttr = (key: string): string => {
    const exact = customAttributes.find((a) => a.key.toLowerCase() === key.toLowerCase());
    if (exact) return exact.value;
    const normTarget = normalizeLookupKey(key);
    if (!normTarget) return "";
    const normalized = customAttributes.find((a) => normalizeLookupKey(a.key) === normTarget);
    return normalized ? normalized.value : "";
  };

  const setAttr = (key: string, value: string) => {
    const normTarget = normalizeLookupKey(key);
    setCustomAttributes((prev) => {
      let idx = prev.findIndex((a) => a.key.toLowerCase() === key.toLowerCase());
      if (idx === -1 && normTarget) {
        idx = prev.findIndex((a) => normalizeLookupKey(a.key) === normTarget);
      }
      if (idx !== -1) {
        if (!value.trim()) {
          return prev.filter((_, i) => i !== idx);
        }
        return prev.map((item, i) => (i === idx ? { ...item, value: value.trim() } : item));
      } else {
        if (!value.trim()) return prev;
        return [...prev, { key, value: value.trim() }];
      }
    });
  };

  const selectedCategoryNode = useMemo(() => {
    if (!categoryId) return null;
    const findNode = (nodes: any[]): any => {
      for (const n of nodes) {
        if (n._id === categoryId || n.id === categoryId || n.slug === categoryId) return n;
        if (n.children && n.children.length > 0) {
          const found = findNode(n.children);
          if (found) return found;
        }
      }
      return null;
    };
    return findNode(categoryTree);
  }, [categoryId, categoryTree]);

  const selectedCategoryAncestors = useMemo(() => {
    const ancestors: any[] = [];
    const seen = new Set<string>();
    const findNode = (nodes: any[], target: string): any => {
      for (const n of nodes) {
        if (String(n._id || "") === target || String(n.id || "") === target || n.slug === target) {
          return n;
        }
        if (n.children && n.children.length > 0) {
          const found = findNode(n.children, target);
          if (found) return found;
        }
      }
      return null;
    };
    let currParent = selectedCategoryNode?.parentId ? String(selectedCategoryNode.parentId) : "";
    while (currParent && !seen.has(currParent)) {
      seen.add(currParent);
      const node = findNode(categoryTree, currParent);
      if (!node) break;
      ancestors.push(node);
      currParent = node.parentId ? String(node.parentId) : "";
    }
    return ancestors;
  }, [selectedCategoryNode, categoryTree]);

  const productCategoryChain = useMemo(() => {
    if (!categoryTree.length) return [];
    const effectiveSlugs =
      categorySlugs.length > 0
        ? categorySlugs
        : categoryId
        ? [categoryId]
        : [];
    return findProductCategoryChainInTree(categoryTree, {
      categoryId,
      categorySlugs: effectiveSlugs,
      categoryIds:
        effectiveSlugs.length === 0 && Array.isArray((existingProduct as any)?.categoryIds)
          ? (existingProduct as any).categoryIds
          : undefined,
      magentoCategories: existingProduct?.magentoCategories,
    });
  }, [categoryId, categorySlugs, categoryTree, existingProduct]);

  const categoryCustomSpecDef = useMemo(() => {
    // Prefer deepest leaf / multi-category match from productCategoryChain before parent fallbacks,
    // while preventing an unrelated category's custom template from overriding a distinct primary blueprint.
    const rawPrimaryCode = selectedCategoryNode?.attributeSetCode?.trim();
    const normalizedPrimary = rawPrimaryCode ? normalizeAttributeSetCode(rawPrimaryCode) : "Default";
    const hasDistinctPrimaryBlueprint =
      Boolean(rawPrimaryCode) &&
      normalizedPrimary !== "Default" &&
      normalizedPrimary !== "CategoryCustom" &&
      Boolean(CATEGORY_SPEC_DEFINITIONS[normalizedPrimary]);
    const primaryHasOwnSpecs =
      Array.isArray(selectedCategoryNode?.specDefinitions) && selectedCategoryNode.specDefinitions.length > 0;

    const chainWithPrimary = [
      ...productCategoryChain,
      ...(selectedCategoryNode ? [selectedCategoryNode] : []),
      ...selectedCategoryAncestors,
    ];
    const customOwner = chainWithPrimary.find((node) => {
      if (!Array.isArray(node?.specDefinitions) || node.specDefinitions.length === 0) return false;
      if (!primaryHasOwnSpecs && hasDistinctPrimaryBlueprint && node !== selectedCategoryNode) {
        return !node.attributeSetCode || normalizeAttributeSetCode(node.attributeSetCode) === normalizedPrimary;
      }
      return true;
    });
    if (!customOwner) return null;
    return {
      title: `${customOwner.name} Specifications & Attributes`,
      subtitle: `Category specifications defined in Categories Manager`,
      icon: "sliders" as const,
      ownerName: customOwner.name,
      fields: customOwner.specDefinitions,
    };
  }, [selectedCategoryNode, selectedCategoryAncestors, productCategoryChain]);

  const isCustomCategoryTemplateActive = Boolean(
    categoryCustomSpecDef &&
      (!hasManualTemplateOverride ||
        !attributeSetCode ||
        attributeSetCode === "Default" ||
        attributeSetCode === "CategoryCustom")
  );

  const activeTemplate = useMemo(() => {
    if (isCustomCategoryTemplateActive) {
      return "CategoryCustom";
    }
    if (attributeSetCode && attributeSetCode !== "Default" && attributeSetCode !== "CategoryCustom") {
      return normalizeAttributeSetCode(attributeSetCode);
    }
    if (categoryCustomSpecDef) {
      return "CategoryCustom";
    }
    return detectAttributeSetFromCategory(categoryId, categoryTree);
  }, [isCustomCategoryTemplateActive, attributeSetCode, categoryId, categoryTree, categoryCustomSpecDef]);

  const activeBlueprint = useMemo(() => {
    return getCategoryBlueprint(categoryId, categoryTree);
  }, [categoryId, categoryTree]);

  const applyCategoryBlueprint = (catIdOrSlug: string) => {
    if (!catIdOrSlug) return;
    const blueprint = getCategoryBlueprint(catIdOrSlug, categoryTree);
    const chain = findProductCategoryChainInTree(categoryTree, {
      categoryId: catIdOrSlug,
      categorySlugs: [catIdOrSlug],
    });
    const hasCustomTemplate = chain.some(
      (n) => Array.isArray(n?.specDefinitions) && n.specDefinitions.length > 0
    );
    if (blueprint) {
      setAttributeSetCode(hasCustomTemplate ? "CategoryCustom" : blueprint.attributeSet, { manual: false });
      setHsnCode(blueprint.defaultHsn);
      setTaxClassName(blueprint.defaultTaxClass);
      setIsCustomTaxRate(false);
      setWeightUnit(blueprint.defaultWeightUnit);
      toast.success(`⚡ Blueprint Applied: ${blueprint.description}`);
    }
  };

  const currentSpecDefinition = useMemo(() => {
    if (isCustomCategoryTemplateActive && categoryCustomSpecDef) {
      if (activeBlueprint.attributeSet === "Spares, Accessories, Exhausts") {
        const hasModelField = categoryCustomSpecDef.fields.some((f: any) =>
          ["motorcycle_model", "bike_compatibility", "compatible_models", "bike_model"].includes(
            String(f?.key || "").trim().toLowerCase()
          )
        );
        if (!hasModelField) {
          const modelField = CATEGORY_SPEC_DEFINITIONS["Spares, Accessories, Exhausts"]?.fields?.find(
            (f: any) => f.key === "motorcycle_model"
          );
          if (modelField) {
            return {
              ...categoryCustomSpecDef,
              fields: [...categoryCustomSpecDef.fields, modelField],
            };
          }
        }
      }
      return categoryCustomSpecDef;
    }
    return CATEGORY_SPEC_DEFINITIONS[activeTemplate] || categoryCustomSpecDef || CATEGORY_SPEC_DEFINITIONS.Default;
  }, [isCustomCategoryTemplateActive, categoryCustomSpecDef, activeTemplate, activeBlueprint.attributeSet]);

  const activeCategoryFieldKeys = useMemo(() => {
    if (!currentSpecDefinition) return [];
    const keys = new Set<string>();
    for (const f of currentSpecDefinition.fields) {
      const lower = String(f.key || "").toLowerCase();
      if (lower) keys.add(lower);
      const norm = normalizeLookupKey(String(f.key || ""));
      if (norm) keys.add(norm);
    }
    return Array.from(keys);
  }, [currentSpecDefinition]);

  const additionalCustomAttributes = useMemo(() => {
    return customAttributes.filter((a) => {
      const lower = a.key.trim().toLowerCase();
      const norm = normalizeLookupKey(a.key);
      return !activeCategoryFieldKeys.includes(lower) && (!norm || !activeCategoryFieldKeys.includes(norm));
    });
  }, [customAttributes, activeCategoryFieldKeys]);

  // Populate data on edit mode (once per loaded product ID so instant inline saves never discard unsaved form fields)
  useEffect(() => {
    if (mode === "edit" && existingProduct) {
      const loadKey = String(existingProduct._id || (existingProduct as any).id || existingProduct.slug || "");
      if (loadKey && hydratedProductKeyRef.current === loadKey) {
        return;
      }
      hydratedProductKeyRef.current = loadKey;
      setName(existingProduct.name || "");
      setSku(existingProduct.sku || "");
      setSlug(existingProduct.slug || "");
      setBrand(existingProduct.brand || "");
      const resolvedCategoryId =
        (typeof existingProduct.categoryId === "string"
          ? existingProduct.categoryId
          : (existingProduct.categoryId as any)?._id ||
            (existingProduct.categoryId as any)?.id ||
            (existingProduct.categoryId as any)?.slug ||
            "") ||
        (Array.isArray(existingProduct.categorySlugs) && existingProduct.categorySlugs[0]) ||
        "";
      setCategoryId(resolvedCategoryId);
      const slugs = Array.isArray(existingProduct.categorySlugs) && existingProduct.categorySlugs.length > 0
        ? existingProduct.categorySlugs
        : (resolvedCategoryId ? [resolvedCategoryId] : []);
      setCategorySlugs(slugs);
      setHiddenCategorySlugs(
        Array.isArray(existingProduct.hiddenCategorySlugs)
          ? existingProduct.hiddenCategorySlugs.filter((s: unknown): s is string => typeof s === "string" && s.trim().length > 0)
          : []
      );
      setForcedCategorySlugs(
        Array.isArray((existingProduct as any).forcedCategorySlugs)
          ? (existingProduct as any).forcedCategorySlugs.filter((s: unknown): s is string => typeof s === "string" && s.trim().length > 0)
          : []
      );
      setProductType((existingProduct.productType as any) || "simple");
      setStatus(existingProduct.status || "published");
      setVisibility(existingProduct.visibility || "Catalog, Search");
      const existingAttrs = existingProduct.attributes instanceof Map
        ? Object.fromEntries(existingProduct.attributes)
        : (existingProduct.attributes || {});
      setCountryOfManufacture(
        existingProduct.countryOfManufacture ||
        existingAttrs.country_of_manufacture ||
        existingAttrs.country_of_origin ||
        "India"
      );
      if (existingProduct.weightUnit) {
        setWeightUnit(existingProduct.weightUnit as any);
      } else if (existingAttrs.weight_unit) {
        setWeightUnit(existingAttrs.weight_unit as any);
      }
      const loadedTax = existingProduct.taxClassName || "Taxable Goods (GST 18%)";
      setTaxClassName(loadedTax);
      const taxMatch = loadedTax.match(/(\d+(?:\.\d+)?)/);
      if (taxMatch) {
        const rate = parseFloat(taxMatch[1]);
        const standardRates = [0, 5, 12, 18, 28];
        if (!standardRates.includes(rate)) {
          setIsCustomTaxRate(true);
          setCustomTaxRateInput(rate);
        } else {
          setIsCustomTaxRate(false);
        }
      }
      setHsnCode(existingProduct.hsnCode || "6506");
      setWeight(existingProduct.weight ?? "");
      setWeightUnit(((existingProduct as any).weightUnit as "kg" | "g" | "ml" | "L") || (existingAttrs.weight_unit as any) || "kg");
      setLength((existingProduct as any).length ?? "");
      setBreadth((existingProduct as any).breadth ?? "");
      setHeight((existingProduct as any).height ?? "");
      setDimensionUnit(((existingProduct as any).dimensionUnit as "cm" | "in" | "mm") || "cm");
      setIsFeatured(Boolean(existingProduct.isFeatured));
      setIsBestSeller(Boolean((existingProduct as any).isBestSeller));
      setShowFeaturedBadge(
        Boolean(
          (existingProduct as any).showFeaturedBadge ||
          (existingProduct.attributes as any)?.show_featured_badge === "true" ||
          (existingProduct.attributes as any)?.show_featured_badge === true
        )
      );
      setIsFreeShipping(Boolean(existingProduct.isFreeShipping));

      setBasePrice(existingProduct.basePrice ?? "");
      setSpecialPrice(existingProduct.specialPrice ?? "");
      setSpecialPriceFromDate(formatDateForInput(existingProduct.specialPriceFromDate));
      setSpecialPriceToDate(formatDateForInput(existingProduct.specialPriceToDate));
      setMapPrice(existingProduct.mapPrice ?? "");
      setMsrpPrice(existingProduct.msrpPrice ?? "");
      setStockStatus(existingProduct.stockStatus ?? 1);
      setQty(existingProduct.qty ?? 10);
      setOutOfStockQty(existingProduct.outOfStockQty ?? 0);
      setMinCartQty(existingProduct.minCartQty ?? 1);
      setMaxCartQty(existingProduct.maxCartQty ?? "");
      setNotifyOnStockBelow(existingProduct.notifyOnStockBelow ?? 2);
      setAllowBackorders(Boolean(existingProduct.allowBackorders));

      // Images
      if (existingProduct.images && existingProduct.images.length > 0) {
        setImages(
          existingProduct.images.map((img: any, i: number) => ({
            id: img.id || crypto.randomUUID(),
            url: img.url,
            altText: img.altText || "",
            isBase: i === 0,
          }))
        );
      }
      setVideoUrl(existingProduct.videoUrl || "");

      const loadedTopGender = existingProduct.gender
        ? extractNormalizedGenders(existingProduct.gender).join(", ")
        : "";
      if (loadedTopGender) {
        setGender(loadedTopGender);
      }
      setHasManualTemplateOverride(false);
      if (existingProduct.attributeSetCode) {
        setAttributeSetCodeState(existingProduct.attributeSetCode);
      }

      // Attributes
      const MODEL_ATTR_KEYS = new Set(["motorcycle_model", "bike_compatibility", "compatible_models", "bike_model"]);
      const mappedAttrs: Array<{ key: string; value: string }> = [];
      if (existingProduct.attributes) {
        const raw = existingProduct.attributes;
        Object.entries(raw).forEach(([k, v]) => {
          const cleanK = k.trim().toLowerCase();
          const strV = typeof v === "string" ? v.trim() : String(v || "").trim();

          // If legacy size chart was stored inside attributes map, route to sizeChart field
          if ((cleanK.startsWith("size_chart") || cleanK.startsWith("sizechart")) && strV.includes("<table")) {
            if (!existingProduct.sizeChart) {
              setSizeChart(strV);
            }
            return;
          }

          // Filter out legacy junk keys and corrupt strings (e.g. |"Unisex",brand, Condition: New)
          if (
            cleanK === "condition" ||
            cleanK.startsWith("size_chart") ||
            cleanK.startsWith("sizechart") ||
            /["'|,<>{}()[\]]/.test(cleanK) ||
            cleanK.length > 35
          ) {
            return;
          }

          if (k === "attribute_set_code") setAttributeSetCodeState(strV);
          else if (k === "gender") {
            if (!loadedTopGender) {
              const normalizedAttrGender = extractNormalizedGenders(strV).join(", ");
              if (normalizedAttrGender) setGender(normalizedAttrGender);
            }
          }
          else if (k === "weight_unit") setWeightUnit(v as any);
          else if (k === "ship_cost") setShippingFee(Number(v) || "");
          else if (k !== "brand") {
            mappedAttrs.push({ key: k, value: strV });
          }
        });
      }

      let hasVariantMotorcycleModel = false;

      // Variants
      if (existingProduct.variants && existingProduct.variants.length > 0) {
        if (existingProduct.colorSwatches && typeof existingProduct.colorSwatches === "object") {
        const swatches = existingProduct.colorSwatches instanceof Map
          ? Object.fromEntries(existingProduct.colorSwatches)
          : existingProduct.colorSwatches;
        setColorSwatches(swatches);
      }
      setVariants(
          existingProduct.variants.map((v: any) => {
            const attrs = v.attributes instanceof Map ? Object.fromEntries(v.attributes) : (v.attributes || {});
            const colorVal = attrs.color || attrs.colour || "";
            const sizeVal = attrs.size || attrs.eu_size || attrs.eu_size_for_boots || "";

            let motorcycleModelVal = "";
            const extraAttrs: Record<string, string> = {};
            const handledVariantKeys = new Set(["color", "colour", "size", "eu_size", "eu_size_for_boots"]);
            Object.entries(attrs).forEach(([ak, av]) => {
              const cleanAk = ak.trim().toLowerCase();
              const strAv = typeof av === "string" ? av.trim() : String(av ?? "").trim();
              if (!strAv) return;
              if (MODEL_ATTR_KEYS.has(cleanAk)) {
                if (!motorcycleModelVal) motorcycleModelVal = strAv;
              } else if (!handledVariantKeys.has(cleanAk)) {
                extraAttrs[ak] = strAv;
              }
            });
            if (motorcycleModelVal) hasVariantMotorcycleModel = true;

            let primaryVariantImg = v.imageUrl || v.images?.[0]?.url || "";

            // Check colorImages fallback if variant has no direct imageUrl
            if (!primaryVariantImg && colorVal && existingProduct.colorImages) {
              const cMap = existingProduct.colorImages instanceof Map
                ? Object.fromEntries(existingProduct.colorImages)
                : existingProduct.colorImages;
              const matchKey = Object.keys(cMap).find((k) => k.trim().toLowerCase() === colorVal.trim().toLowerCase());
              if (matchKey && cMap[matchKey]) {
                primaryVariantImg = cMap[matchKey];
              }
            }

            const primaryVariantAlt =
              v.altText ||
              v.images?.[0]?.altText ||
              (primaryVariantImg && colorVal ? `${existingProduct.name} - ${colorVal}` : "");

            return {
              id: v.id || crypto.randomUUID(),
              sku: v.sku,
              color: colorVal,
              size: sizeVal,
              ...(motorcycleModelVal ? { motorcycleModel: motorcycleModelVal } : {}),
              ...(Object.keys(extraAttrs).length > 0 ? { extraAttributes: extraAttrs } : {}),
              price: v.price ?? existingProduct.basePrice,
              specialPrice: v.specialPrice !== undefined && v.specialPrice !== null ? v.specialPrice : "",
              specialPriceFromDate: formatDateForInput(v.specialPriceFromDate),
              specialPriceToDate: formatDateForInput(v.specialPriceToDate),
              stock: v.stock ?? 0,
              imageUrl: primaryVariantImg,
              altText: primaryVariantAlt,
              weight: v.weight ?? "",
              weightUnit: v.weightUnit || undefined,
              length: v.length ?? "",
              breadth: v.breadth ?? "",
              height: v.height ?? "",
              dimensionUnit: v.dimensionUnit || undefined,
              status: v.status || "enabled",
              visibility: v.visibility || "Catalog, Search",
              images: (v.images && v.images.length > 0)
                ? v.images
                : (primaryVariantImg ? [{ id: crypto.randomUUID(), url: primaryVariantImg, altText: primaryVariantAlt }] : []),
            };
          })
        );
      }

      // Fallback: if product.attributes and variants lack motorcycle_model, extract from legacy configurableVariations
      const hasAttrModel = mappedAttrs.some((a) => MODEL_ATTR_KEYS.has(a.key.trim().toLowerCase()) && a.value.trim());
      if (!hasAttrModel && !hasVariantMotorcycleModel && existingProduct.configurableVariations) {
        const extractedModels: string[] = [];
        const seenModels = new Set<string>();
        String(existingProduct.configurableVariations)
          .split("|")
          .forEach((variantStr) => {
            variantStr.split(",").forEach((pair) => {
              const eqIdx = pair.indexOf("=");
              if (eqIdx === -1) return;
              const k = pair.slice(0, eqIdx).trim().toLowerCase();
              const v = pair.slice(eqIdx + 1).trim();
              if (v && MODEL_ATTR_KEYS.has(k)) {
                const norm = v.toLowerCase();
                if (!seenModels.has(norm)) {
                  seenModels.add(norm);
                  extractedModels.push(v);
                }
              }
            });
          });
        if (extractedModels.length > 0) {
          mappedAttrs.push({ key: "motorcycle_model", value: extractedModels.join(", ") });
        }
      }
      if (mappedAttrs.length > 0 || existingProduct.attributes) {
        setCustomAttributes(mappedAttrs);
      }

      // Relations
      setRelatedSkusInput(existingProduct.relatedSkus?.join(", ") || "");
      setUpsellSkusInput(existingProduct.upsellSkus?.join(", ") || "");
      setCrosssellSkusInput(existingProduct.crosssellSkus?.join(", ") || "");

      // Content & SEO
      setShortDescription(existingProduct.shortDescription || "");
      setDescription(existingProduct.description || "");
      setSizeChart(existingProduct.sizeChart || existingProduct.size_chart || "");
      setMetaTitle(existingProduct.metaTitle || "");
      setMetaDescription(existingProduct.metaDescription || "");
      setMetaKeywords(existingProduct.metaKeywords || "");
      setGoogleProductCategory(existingProduct.googleProductCategory || "");
      setFaqs(existingProduct.faqs || []);
    }
  }, [mode, existingProduct]);

  // Draft Auto-Restore: Recover unsaved work if admin accidentally refreshed the page
  useEffect(() => {
    if (mode === "create" && typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem(DRAFT_STORAGE_KEY);
        if (saved) {
          const draft = JSON.parse(saved);
          if (draft && typeof draft === "object") {
            if (draft.name) setName(draft.name);
            if (draft.sku) setSku(draft.sku);
            if (draft.slug) setSlug(draft.slug);
            if (draft.brand) setBrand(draft.brand);
            if (draft.categoryId) setCategoryId(draft.categoryId);
            if (Array.isArray(draft.categorySlugs)) setCategorySlugs(draft.categorySlugs);
            if (Array.isArray(draft.hiddenCategorySlugs)) setHiddenCategorySlugs(draft.hiddenCategorySlugs);
            if (Array.isArray(draft.forcedCategorySlugs)) setForcedCategorySlugs(draft.forcedCategorySlugs);
            if (draft.productType) setProductType(draft.productType);
            if (draft.status) setStatus(draft.status);
            if (draft.visibility) setVisibility(draft.visibility);
            if (draft.countryOfManufacture) setCountryOfManufacture(draft.countryOfManufacture);
            if (draft.weight !== undefined) setWeight(draft.weight);
            if (draft.weightUnit) setWeightUnit(draft.weightUnit);
            if (draft.specialPriceFromDate) setSpecialPriceFromDate(draft.specialPriceFromDate);
            if (draft.specialPriceToDate) setSpecialPriceToDate(draft.specialPriceToDate);
            if (draft.basePrice !== undefined) setBasePrice(draft.basePrice);
            if (draft.specialPrice !== undefined) setSpecialPrice(draft.specialPrice);
            if (draft.mapPrice !== undefined) setMapPrice(draft.mapPrice);
            if (draft.msrpPrice !== undefined) setMsrpPrice(draft.msrpPrice);
            if (draft.qty !== undefined) setQty(draft.qty);
            if (draft.stockStatus !== undefined) setStockStatus(draft.stockStatus);
            if (draft.outOfStockQty !== undefined) setOutOfStockQty(draft.outOfStockQty);
            if (draft.minCartQty !== undefined) setMinCartQty(draft.minCartQty);
            if (draft.maxCartQty !== undefined) setMaxCartQty(draft.maxCartQty);
            if (draft.notifyOnStockBelow !== undefined) setNotifyOnStockBelow(draft.notifyOnStockBelow);
            if (draft.allowBackorders !== undefined) setAllowBackorders(Boolean(draft.allowBackorders));
            if (draft.isFeatured !== undefined) setIsFeatured(Boolean(draft.isFeatured));
            if (draft.isBestSeller !== undefined) setIsBestSeller(Boolean(draft.isBestSeller));
            if (draft.showFeaturedBadge !== undefined) setShowFeaturedBadge(Boolean(draft.showFeaturedBadge));
            if (draft.isFreeShipping !== undefined) setIsFreeShipping(Boolean(draft.isFreeShipping));
            if (draft.taxClassName) setTaxClassName(draft.taxClassName);
            if (draft.isCustomTaxRate !== undefined) setIsCustomTaxRate(Boolean(draft.isCustomTaxRate));
            if (draft.customTaxRateInput !== undefined) setCustomTaxRateInput(draft.customTaxRateInput);
            if (draft.hsnCode) setHsnCode(draft.hsnCode);
            if (draft.shippingFee !== undefined) setShippingFee(draft.shippingFee);
            if (draft.gender) {
              const normalizedDraftGender = extractNormalizedGenders(draft.gender).join(", ");
              if (normalizedDraftGender) setGender(normalizedDraftGender);
            }
            if (draft.attributeSetCode) setAttributeSetCode(draft.attributeSetCode);
            if (draft.videoUrl) setVideoUrl(draft.videoUrl);
            if (draft.relatedSkusInput) setRelatedSkusInput(draft.relatedSkusInput);
            if (draft.upsellSkusInput) setUpsellSkusInput(draft.upsellSkusInput);
            if (draft.crosssellSkusInput) setCrosssellSkusInput(draft.crosssellSkusInput);
            if (Array.isArray(draft.images) && draft.images.length > 0) setImages(draft.images);
            if (Array.isArray(draft.variants) && draft.variants.length > 0) setVariants(draft.variants);
            if (Array.isArray(draft.customAttributes)) setCustomAttributes(draft.customAttributes);
            if (draft.shortDescription) setShortDescription(draft.shortDescription);
            if (draft.description) setDescription(draft.description);
            if (draft.sizeChart) setSizeChart(draft.sizeChart);
            if (draft.metaTitle) setMetaTitle(draft.metaTitle);
            if (draft.metaDescription) setMetaDescription(draft.metaDescription);
            if (draft.metaKeywords) setMetaKeywords(draft.metaKeywords);
            if (draft.activeTab) setActiveTab(draft.activeTab);
            setHasRestoredDraft(true);
            toast.info("⚡ Unsaved product draft restored! You can continue where you left off.");
          }
        }
      } catch (err) {
        console.warn("Failed to restore draft from localStorage", err);
      }
    }
  }, [mode]);

  // Draft Auto-Save: Persist progress to localStorage whenever user modifies the form in create mode
  useEffect(() => {
    if (mode !== "create" || typeof window === "undefined") return;
    // Don't save empty blank forms
    if (!name.trim() && !sku.trim() && basePrice === "" && variants.length === 0) return;

    const timer = setTimeout(() => {
      try {
        const draftData = {
          name,
          sku,
          slug,
          brand,
          categoryId,
          categorySlugs,
          hiddenCategorySlugs,
          forcedCategorySlugs,
          productType,
          status,
          visibility,
          countryOfManufacture,
          weight,
          weightUnit,
          basePrice,
          specialPriceFromDate,
          specialPriceToDate,
          specialPrice,
          mapPrice,
          msrpPrice,
          qty,
          stockStatus,
          outOfStockQty,
          minCartQty,
          maxCartQty,
          notifyOnStockBelow,
          allowBackorders,
          isFeatured,
          isBestSeller,
          showFeaturedBadge,
          isFreeShipping,
          taxClassName,
          isCustomTaxRate,
          customTaxRateInput,
          hsnCode,
          shippingFee,
          gender,
          attributeSetCode,
          videoUrl,
          relatedSkusInput,
          upsellSkusInput,
          crosssellSkusInput,
          images,
          variants,
          customAttributes,
          shortDescription,
          description,
          sizeChart,
          metaTitle,
          metaDescription,
          metaKeywords,
          activeTab,
          savedAt: new Date().toISOString(),
        };
        localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draftData));
        setHasRestoredDraft(true);
      } catch (e) {
        console.warn("Auto-save draft failed", e);
      }
    }, 400);

    return () => clearTimeout(timer);
  }, [
    mode, name, sku, slug, brand, categoryId, categorySlugs, hiddenCategorySlugs, forcedCategorySlugs, productType, status,
    visibility, countryOfManufacture, weight, weightUnit, basePrice, specialPrice,
    specialPriceFromDate, specialPriceToDate, mapPrice, msrpPrice, qty, stockStatus,
    outOfStockQty, minCartQty, maxCartQty, notifyOnStockBelow, allowBackorders,
    isFeatured, isBestSeller, showFeaturedBadge, isFreeShipping, taxClassName, isCustomTaxRate,
    customTaxRateInput, hsnCode, shippingFee, gender, attributeSetCode, videoUrl,
    relatedSkusInput, upsellSkusInput, crosssellSkusInput, images, variants,
    customAttributes, shortDescription, description, sizeChart, metaTitle,
    metaDescription, metaKeywords, activeTab,
  ]);

  const handleClearDraft = () => {
    if (typeof window !== "undefined") {
      localStorage.removeItem(DRAFT_STORAGE_KEY);
    }
    setName("");
    setSku("");
    setSlug("");
    setBrand("");
    setCategoryId("");
    setCategorySlugs([]);
    setHiddenCategorySlugs([]);
    setForcedCategorySlugs([]);
    setProductType("simple");
    setCountryOfManufacture("India");
    setWeight("");
    setWeightUnit("kg");
    setSpecialPriceFromDate("");
    setSpecialPriceToDate("");
    setBasePrice("");
    setSpecialPrice("");
    setQty(10);
    setStockStatus(1);
    setOutOfStockQty(0);
    setMinCartQty(1);
    setMaxCartQty("");
    setNotifyOnStockBelow(2);
    setMapPrice("");
    setMsrpPrice("");
    setAllowBackorders(false);
    setIsFeatured(false);
    setIsBestSeller(false);
    setShowFeaturedBadge(false);
    setIsFreeShipping(false);
    setTaxClassName("Taxable Goods (GST 18%)");
    setIsCustomTaxRate(false);
    setCustomTaxRateInput(18);
    setHsnCode("6506");
    setShippingFee("");
    setGender("");
    setAttributeSetCode("");
    setVideoUrl("");
    setImages([]);
    setVariants([]);
    setColorSwatches({});
    setCustomAttributes([]);
    setShortDescription("");
    setDescription("");
    setSizeChart("");
    setMetaTitle("");
    setMetaDescription("");
    setMetaKeywords("");
    setRelatedSkusInput("");
    setUpsellSkusInput("");
    setCrosssellSkusInput("");
    setActiveTab("basic");
    setHasRestoredDraft(false);
    toast.success("Draft cleared. Fresh product started!");
  };

  // Gallery handlers
  const handleUploadImages = async (files: FileList | null) => {
    if (!files || files.length === 0) return;

    const imageFiles = Array.from(files).filter(
      (file) =>
        file.type.startsWith("image/") ||
        /\.(jpe?g|png|webp|avif|gif|bmp|svg)$/i.test(file.name)
    );

    if (imageFiles.length === 0) {
      toast.error("Please select or drop valid image files (JPG, PNG, WebP).");
      return;
    }

    if (imageFiles.length < files.length) {
      toast.warning("Non-image files were skipped.");
    }

    setIsCompressing(true);
    setCompressionBadge("Compressing to WebP (0.85 quality)...");

    try {
      for (let i = 0; i < imageFiles.length; i++) {
        const file = imageFiles[i];
        const { file: webpFile, originalSize, compressedSize } = await compressImageToWebP(file, 1600, 0.85);
        const origKb = Math.round(originalSize / 1024);
        const compKb = Math.round(compressedSize / 1024);
        setCompressionBadge(`Compressed: ${origKb} KB ➔ ${compKb} KB (WebP). Uploading...`);

        let finalUrl = "";
        try {
          finalUrl = await uploadImageToS3(webpFile);
        } catch (uploadErr) {
          finalUrl = URL.createObjectURL(webpFile);
          toast.warning("S3 credentials inactive. Image saved with temporary URL.");
        }

        setImages((prev) => [
          ...prev,
          {
            id: crypto.randomUUID(),
            url: finalUrl,
            altText: name || file.name.replace(/\.[^/.]+$/, ""),
            isBase: prev.length === 0,
          },
        ]);
      }
      toast.success("Images compressed and attached successfully!");
    } catch (err: any) {
      toast.error(err.message || "Failed to process images");
    } finally {
      setIsCompressing(false);
      setCompressionBadge(null);
    }
  };

  const handleManualAddImage = () => {
    if (!manualImageUrl.trim()) {
      toast.error("Please enter a valid image URL");
      return;
    }
    setImages((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        url: manualImageUrl.trim(),
        altText: manualImageAlt.trim() || name,
        isBase: prev.length === 0,
      },
    ]);
    setManualImageUrl("");
    setManualImageAlt("");
    toast.success("Image URL added to gallery");
  };

  const handleRemoveImage = (idx: number) => {
    setImages((prev) => {
      const updated = prev.filter((_, i) => i !== idx);
      if (updated.length > 0 && !updated.some((img) => img.isBase)) {
        updated[0].isBase = true;
      }
      return updated;
    });
  };

  const setPrimaryImage = (index: number) => {
    setImages((prev) => {
      const target = prev[index];
      if (!target) return prev;
      return [
        { ...target, isBase: true },
        ...prev.filter((_, i) => i !== index).map((img) => ({ ...img, isBase: false })),
      ];
    });
  };

  const handleDragStart = (idx: number) => setDraggedImgIdx(idx);
  const handleDragOver = (e: React.DragEvent) => e.preventDefault();
  const handleDrop = (targetIdx: number) => {
    if (draggedImgIdx === null || draggedImgIdx === targetIdx) return;
    setImages((prev) => {
      const next = [...prev];
      const item = next.splice(draggedImgIdx, 1)[0];
      next.splice(targetIdx, 0, item);
      return next;
    });
    setDraggedImgIdx(null);
  };

  const handleVariantImageUpload = async (e: React.ChangeEvent<HTMLInputElement>, targetColor?: string) => {
    if (variantImageModalIndex === null) return;
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploadingVariantImage(true);
    try {
      const { file: webpFile } = await compressImageToWebP(file, 1200, 0.85);
      let finalUrl = "";
      try {
        finalUrl = await uploadImageToS3(webpFile);
      } catch (uploadErr) {
        finalUrl = URL.createObjectURL(webpFile);
      }

      setVariants((prev) =>
        prev.map((v, i) => {
          if (i === variantImageModalIndex) return { ...v, imageUrl: finalUrl };
          if (applyToAllSameColor && targetColor && v.color.toLowerCase() === targetColor.toLowerCase()) {
            return { ...v, imageUrl: finalUrl };
          }
          return v;
        })
      );
      toast.success(
        applyToAllSameColor && targetColor
          ? `Variant image updated for all "${targetColor}" variants!`
          : "Variant image updated!"
      );
      setVariantImageModalIndex(null);
    } catch (err: any) {
      toast.error(err.message || "Failed to upload variant image");
    } finally {
      setIsUploadingVariantImage(false);
      if (e.target) e.target.value = "";
    }
  };

  // Validation of mandatory fields required for saving to DB
  const missingFields = useMemo(() => {
    const missing: string[] = [];
    if (!name.trim()) missing.push("Product Name");
    if (!sku.trim()) missing.push("SKU");
    if (!categoryId.trim()) missing.push("Primary Category");
    if (basePrice === "" || Number(basePrice) <= 0) missing.push("Base Price (> ₹0)");
    return missing;
  }, [name, sku, categoryId, basePrice]);

  const isFormValid = missingFields.length === 0;

  // 7-Step Navigation Definitions
  const tabItems: Array<{
    id: ProductFormTab;
    label: string;
    shortLabel: string;
    icon: any;
    badge?: string;
    isCompleted: boolean;
    isRequired?: boolean;
  }> = [
    {
      id: "basic",
      label: "Basic Info",
      shortLabel: "Basic",
      icon: Layers,
      isCompleted: Boolean(name.trim().length >= 2 && sku.trim().length >= 3 && categoryId.trim()),
      isRequired: true,
    },
    {
      id: "pricing",
      label: "Pricing & Stock",
      shortLabel: "Pricing",
      icon: IndianRupee,
      isCompleted: Boolean(basePrice !== "" && Number(basePrice) > 0),
      isRequired: true,
    },
    {
      id: "media",
      label: "Images & Media",
      shortLabel: "Media",
      icon: ImageIcon,
      badge: images.length ? String(images.length) : undefined,
      isCompleted: images.length > 0,
    },
    {
      id: "specs",
      label: "Technical Specs",
      shortLabel: "Specs",
      icon: Sliders,
      badge: customAttributes.length ? String(customAttributes.length) : undefined,
      isCompleted: customAttributes.length > 0,
    },
    {
      id: "variants",
      label: "Variants Matrix",
      shortLabel: "Variants",
      icon: GitBranch,
      badge: variants.length ? String(variants.length) : undefined,
      isCompleted: variants.length > 0,
    },
    {
      id: "relations",
      label: "Kit & Cross-Sell",
      shortLabel: "Relations",
      icon: Share2,
      isCompleted: Boolean(relatedSkusInput.trim() || upsellSkusInput.trim() || crosssellSkusInput.trim()),
    },
    {
      id: "seo",
      label: "SEO & Content",
      shortLabel: "SEO",
      icon: Search,
      isCompleted: Boolean(metaTitle.trim() || metaDescription.trim() || description.trim() || shortDescription.trim()),
    },
  ];

  const currentTabIndex = tabItems.findIndex((t) => t.id === activeTab);
  const prevTab = currentTabIndex > 0 ? tabItems[currentTabIndex - 1] : null;
  const nextTab = currentTabIndex < tabItems.length - 1 ? tabItems[currentTabIndex + 1] : null;

  const handleTabChange = (targetTab: ProductFormTab) => {
    setActiveTab(targetTab);
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const handleNextTab = () => {
    if (nextTab) {
      handleTabChange(nextTab.id);
    }
  };

  const handlePrevTab = () => {
    if (prevTab) {
      handleTabChange(prevTab.id);
    }
  };

  const updateCategoryVisibilityOverrides = async (
    next: { hiddenCategorySlugs?: string[]; forcedCategorySlugs?: string[] },
    feedbackText?: string
  ) => {
    const normalizeList = (arr: string[]) =>
      Array.from(
        new Set(
          arr
            .filter((s): s is string => typeof s === "string" && s.trim().length > 0)
            .map((s) => s.toLowerCase().trim())
        )
      );

    const prevHidden = hiddenCategorySlugs;
    const prevForced = forcedCategorySlugs;
    const patch: Record<string, string[]> = {};

    if (next.hiddenCategorySlugs !== undefined) {
      const normalizedHidden = normalizeList(next.hiddenCategorySlugs);
      setHiddenCategorySlugs(normalizedHidden);
      patch.hiddenCategorySlugs = normalizedHidden;
    }
    if (next.forcedCategorySlugs !== undefined) {
      const normalizedForced = normalizeList(next.forcedCategorySlugs);
      setForcedCategorySlugs(normalizedForced);
      patch.forcedCategorySlugs = normalizedForced;
    }

    if (Object.keys(patch).length === 0) return;

    if (mode !== "edit") {
      if (feedbackText) toast.info(`${feedbackText} (will save when product is created)`);
      return;
    }

    const id = existingProduct?._id || (existingProduct as any)?.id || initialSlugOrId;
    if (!id) return;

    setIsSavingCategoryVisibility(true);
    try {
      await updateProduct.mutateAsync({
        id,
        data: patch,
        skipProductDetailInvalidate: true,
      });
      toast.success(feedbackText || "Storefront category visibility saved!");
    } catch (err: any) {
      if (next.hiddenCategorySlugs !== undefined) setHiddenCategorySlugs(prevHidden);
      if (next.forcedCategorySlugs !== undefined) setForcedCategorySlugs(prevForced);
      toast.error(
        err?.response?.data?.error ||
          err?.response?.data?.message ||
          err?.message ||
          "Failed to update storefront visibility"
      );
    } finally {
      setIsSavingCategoryVisibility(false);
    }
  };

  const updateHiddenCategorySlugs = (nextSlugs: string[], feedbackText?: string) =>
    updateCategoryVisibilityOverrides({ hiddenCategorySlugs: nextSlugs }, feedbackText);

  const updateForcedCategorySlugs = (nextSlugs: string[], feedbackText?: string) =>
    updateCategoryVisibilityOverrides({ forcedCategorySlugs: nextSlugs }, feedbackText);

  // Submit Handler: Validates and opens Final Review Modal
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setHasAttemptedSubmit(true);

    if (!name.trim()) {
      toast.error("Product name is required (Step 1: Basic Info)");
      handleTabChange("basic");
      return;
    }

    if (!sku.trim()) {
      toast.error("Product SKU is required (Step 1: Basic Info)");
      handleTabChange("basic");
      return;
    }

    if (!categoryId.trim()) {
      toast.error("Primary category is required (Step 1: Basic Info)");
      handleTabChange("basic");
      return;
    }

    if (basePrice === "" || Number(basePrice) <= 0) {
      toast.error("Valid base price (> ₹0) is required (Step 2: Pricing & Stock)");
      handleTabChange("pricing");
      return;
    }

    setIsReviewModalOpen(true);
  };

  // Final Execution: Called when Admin clicks "Confirm & Save Product" in Review Modal
  const executeSave = async () => {
    if (!name.trim() || !sku.trim() || !categoryId.trim() || basePrice === "" || Number(basePrice) <= 0) {
      toast.error(`Please fill in all required fields: ${missingFields.join(", ")}`);
      setIsReviewModalOpen(false);
      return;
    }

    // Build Attributes Map
    const attributesMap: Record<string, string> = {};
    if (attributeSetCode) attributesMap.attribute_set_code = attributeSetCode;
    if (brand) attributesMap.brand = brand;
    const normalizedGender = extractNormalizedGenders(gender).join(", ");
    if (normalizedGender) attributesMap.gender = normalizedGender;
    if (weightUnit) attributesMap.weight_unit = weightUnit;
    const safeCountry = (countryOfManufacture || "India").trim();
    attributesMap.country_of_manufacture = safeCountry;
    attributesMap.country_of_origin = safeCountry;

    if (shippingFee !== "" && Number(shippingFee) > 0) {
      attributesMap.ship_cost = String(shippingFee);
    }

    customAttributes.forEach((attr) => {
      const k = attr.key.trim();
      const v = attr.value.trim();
      if (k && v) {
        attributesMap[k] = v;
      }
    });

    if (isFeatured && showFeaturedBadge) {
      attributesMap.show_featured_badge = "true";
    }

    const sortedImages = [...images].sort((a, b) => (b.isBase ? 1 : 0) - (a.isBase ? 1 : 0));

    // 1. Build colorImages map for storefront color swatches & gallery navigation
    const colorImagesMap: Record<string, string> = {};
    variants.forEach((v) => {
      const vImg = v.imageUrl || v.images?.[0]?.url;
      if (v.color && vImg) {
        // Sanitize color key: MongoDB BSON keys cannot contain dots (.)
        const cleanColorKey = v.color.trim().replace(/\./g, " ").replace(/\s+/g, " ").trim();
        colorImagesMap[cleanColorKey] = vImg;
      }
    });

    // 2. Synchronize variant images into the parent gallery with their Alt Text (with Deduplication)
    const getBaseKey = (url: string) => {
      try {
        const path = new URL(url).pathname;
        const fname = path.split("/").pop() || "";
        return fname.replace(/^\d{10,15}-/, "").toLowerCase();
      } catch {
        return url.split("/").pop()?.replace(/^\d{10,15}-/, "").toLowerCase() || url;
      }
    };

    const parentImageUrls = new Set(sortedImages.map((img) => img.url));
    const parentImageKeys = new Set(sortedImages.map((img) => getBaseKey(img.url)));
    const mergedParentImages = [...sortedImages];

    variants.forEach((v) => {
      const vUrl = v.imageUrl || v.images?.[0]?.url;
      const cleanColor = v.color ? v.color.trim().replace(/\./g, " ").replace(/\s+/g, " ").trim() : "";
      const vAlt =
        v.images?.[0]?.altText ||
        v.altText ||
        (cleanColor ? `${name.trim()} - ${cleanColor}` : `${name.trim()} Variant`);

      if (vUrl) {
        const key = getBaseKey(vUrl);
        if (!parentImageUrls.has(vUrl) && !parentImageKeys.has(key)) {
          parentImageUrls.add(vUrl);
          parentImageKeys.add(key);
          mergedParentImages.push({
            id: crypto.randomUUID(),
            url: vUrl,
            altText: vAlt,
            isBase: false,
          });
        }
      }
    });

    // If no image is marked isBase, ensure the first image isBase = true
    if (mergedParentImages.length > 0 && !mergedParentImages.some((img) => img.isBase)) {
      mergedParentImages[0].isBase = true;
    }

    // Always sort so that isBase is images[0]
    mergedParentImages.sort((a, b) => (b.isBase ? 1 : 0) - (a.isBase ? 1 : 0));

    const payload: any = {
      name: name.trim(),
      sku: sku.trim(),
      slug: slug.trim() || undefined,
      brand: brand.trim() || undefined,
      categoryId: categoryId || undefined,
      categorySlugs: categorySlugs.length > 0 ? categorySlugs : (categoryId ? [categoryId] : undefined),
      hiddenCategorySlugs,
      forcedCategorySlugs,
      attributeSetCode,
      productType,
      status,
      visibility,
      countryOfManufacture: safeCountry,
      taxClassName: taxClassName.trim() || undefined,
      hsnCode: hsnCode.trim() || undefined,
      weight: weight !== "" ? Number(weight) : undefined,
      weightUnit: weightUnit || "kg",
      length: length !== "" ? Number(length) : undefined,
      breadth: breadth !== "" ? Number(breadth) : undefined,
      height: height !== "" ? Number(height) : undefined,
      dimensionUnit: dimensionUnit || "cm",
      isFeatured,
      isBestSeller,
      showFeaturedBadge: Boolean(isFeatured && showFeaturedBadge),
      isFreeShipping: (shippingFee !== "" && Number(shippingFee) > 0) ? false : isFreeShipping,

      basePrice: Number(basePrice),
      specialPrice: specialPrice !== "" && specialPrice !== null ? Number(specialPrice) : null,
      specialPriceFromDate: specialPriceFromDate ? new Date(specialPriceFromDate).toISOString() : null,
      specialPriceToDate: specialPriceToDate ? new Date(specialPriceToDate).toISOString() : null,
      mapPrice: mapPrice !== "" && mapPrice !== null ? Number(mapPrice) : null,
      msrpPrice: msrpPrice !== "" && msrpPrice !== null ? Number(msrpPrice) : null,
      stockStatus: Number(stockStatus),
      qty: qty !== "" ? Number(qty) : 0,
      outOfStockQty: outOfStockQty !== "" && outOfStockQty !== null ? Number(outOfStockQty) : null,
      minCartQty: minCartQty !== "" && minCartQty !== null ? Number(minCartQty) : null,
      maxCartQty: maxCartQty !== "" && maxCartQty !== null ? Number(maxCartQty) : null,
      notifyOnStockBelow: notifyOnStockBelow !== "" && notifyOnStockBelow !== null ? Number(notifyOnStockBelow) : null,
      allowBackorders,

      images: mergedParentImages.map((img) => ({
        id: img.id,
        url: normalizeExternalImageUrl(img.url),
        altText: img.altText || name.trim(),
      })),
      colorImages: Object.keys(colorImagesMap).length > 0 ? colorImagesMap : undefined,
      colorSwatches: Object.keys(colorSwatches).length > 0 ? colorSwatches : undefined,
      videoUrl: videoUrl.trim() || null,

      attributes: attributesMap,
      gender: normalizedGender,

      variants: variants.map((v) => {
        const cleanColor = v.color ? v.color.trim().replace(/\./g, " ").replace(/\s+/g, " ").trim() : "";
        const vUrl = v.imageUrl || v.images?.[0]?.url;
        const vAlt =
          v.images?.[0]?.altText ||
          v.altText ||
          (cleanColor ? `${name.trim()} - ${cleanColor}` : `${name.trim()} Variant`);

        const vImages = (v.images && v.images.length > 0)
          ? v.images.map((img: any) => ({
              id: img.id || crypto.randomUUID(),
              url: img.url,
              altText: img.altText || vAlt,
            }))
          : (vUrl ? [{ id: crypto.randomUUID(), url: vUrl, altText: vAlt }] : []);

        const hasVarSpecial =
          v.specialPrice !== "" && v.specialPrice !== undefined && v.specialPrice !== null;

        return {
          id: v.id || crypto.randomUUID(),
          sku: v.sku.trim(),
          price: v.price !== "" ? Number(v.price) : Number(basePrice),
          specialPrice: hasVarSpecial ? Number(v.specialPrice) : null,
          specialPriceFromDate: !hasVarSpecial
            ? null
            : v.specialPriceFromDate
              ? new Date(v.specialPriceFromDate).toISOString()
              : undefined,
          specialPriceToDate: !hasVarSpecial
            ? null
            : v.specialPriceToDate
              ? new Date(v.specialPriceToDate).toISOString()
              : undefined,
          stock: v.stock !== "" ? Number(v.stock) : 0,
          imageUrl: vUrl,
          altText: vAlt,
          weight: v.weight !== "" && v.weight !== undefined ? Number(v.weight) : undefined,
          weightUnit: v.weightUnit || undefined,
          length: v.length !== "" && v.length !== undefined ? Number(v.length) : undefined,
          breadth: v.breadth !== "" && v.breadth !== undefined ? Number(v.breadth) : undefined,
          height: v.height !== "" && v.height !== undefined ? Number(v.height) : undefined,
          dimensionUnit: v.dimensionUnit || undefined,
          status: v.status || "enabled",
          visibility: v.visibility || "Catalog, Search",
          images: vImages,
          attributes: {
            ...(v.extraAttributes || {}),
            ...(cleanColor && !["standard", "default", "none"].includes(cleanColor.toLowerCase()) ? { color: cleanColor } : {}),
            ...(v.size && !["standard", "default", "none"].includes(v.size.trim().toLowerCase()) ? { size: v.size.trim() } : {}),
            ...(v.motorcycleModel && v.motorcycleModel.trim() ? { motorcycle_model: v.motorcycleModel.trim() } : {}),
          },
        };
      }),

      relatedSkus: relatedSkusInput.split(",").map((s) => s.trim()).filter(Boolean),
      upsellSkus: upsellSkusInput.split(",").map((s) => s.trim()).filter(Boolean),
      crosssellSkus: crosssellSkusInput.split(",").map((s) => s.trim()).filter(Boolean),

      shortDescription: shortDescription.trim() || null,
      description: description.trim() || "",
      sizeChart: sizeChart.trim() || null,

      metaTitle: metaTitle.trim() || null,
      metaDescription: metaDescription.trim() || null,
      metaKeywords: metaKeywords.trim() || null,
      googleProductCategory: googleProductCategory.trim() || null,
      faqs: faqs.filter((f) => f.question.trim() && f.answer.trim()),
    };

    mediaWarningRef.current = null;
    try {
      if (mode === "create") {
        await createProduct.mutateAsync(payload);
        if (typeof window !== "undefined") {
          localStorage.removeItem(DRAFT_STORAGE_KEY);
        }
        if (mediaWarningRef.current) {
          toast.warning(mediaWarningRef.current, { duration: 10000 });
        } else {
          toast.success("Product created successfully!");
        }
        setIsReviewModalOpen(false);
        router.push("/admin/products");
      } else {
        const id = existingProduct?._id || (existingProduct as any)?.id || initialSlugOrId;
        if (!id) throw new Error("Product ID not found for update");
        await updateProduct.mutateAsync({ id, data: payload });
        if (mediaWarningRef.current) {
          toast.warning(mediaWarningRef.current, { duration: 10000 });
        } else {
          toast.success("Product updated successfully!");
        }
        setIsReviewModalOpen(false);
        router.push("/admin/products");
      }
    } catch (err: any) {
      toast.error(err.response?.data?.error || err.response?.data?.message || err.message || "Failed to save product");
    }
  };

  const contextValue: ProductFormContextType = {
    mode,
    initialSlugOrId,
    existingProduct,
    isLoadingProduct,
    activeTab,
    setActiveTab,
    isReviewModalOpen,
    setIsReviewModalOpen,

    // Basic
    name,
    setName,
    sku,
    setSku,
    slug,
    setSlug,
    brand,
    setBrand,
    isAddBrandOpen,
    setIsAddBrandOpen,
    newBrandName,
    setNewBrandName,
    newBrandSlug,
    setNewBrandSlug,
    newBrandLogo,
    setNewBrandLogo,
    newBrandShowInMenu,
    setNewBrandShowInMenu,
    newBrandMenuGroup,
    setNewBrandMenuGroup,
    isUploadingBrandLogo,
    setIsUploadingBrandLogo,
    brandLogoInputRef,
    brands,
    createBrand,
    categoryId,
    setCategoryId,
    categorySlugs,
    setCategorySlugs,
    hiddenCategorySlugs,
    setHiddenCategorySlugs,
    forcedCategorySlugs,
    setForcedCategorySlugs,
    updateHiddenCategorySlugs,
    updateForcedCategorySlugs,
    updateCategoryVisibilityOverrides,
    isSavingCategoryVisibility,
    applyCategoryBlueprint,
    activeBlueprint,
    categoryTree,
    productType,
    setProductType,
    status,
    setStatus,
    visibility,
    setVisibility,
    countryOfManufacture,
    setCountryOfManufacture,
    taxClassName,
    setTaxClassName,
    hsnCode,
    setHsnCode,
    isCustomTaxRate,
    setIsCustomTaxRate,
    customTaxRateInput,
    setCustomTaxRateInput,
    weight,
    setWeight,
    weightUnit,
    setWeightUnit,
    length,
    setLength,
    breadth,
    setBreadth,
    height,
    setHeight,
    dimensionUnit,
    setDimensionUnit,
    isFeatured,
    setIsFeatured,
    isBestSeller,
    setIsBestSeller,
    showFeaturedBadge,
    setShowFeaturedBadge,
    isFreeShipping,
    setIsFreeShipping,

    // Pricing
    basePrice,
    setBasePrice,
    specialPrice,
    setSpecialPrice,
    specialPriceFromDate,
    setSpecialPriceFromDate,
    specialPriceToDate,
    setSpecialPriceToDate,
    mapPrice,
    setMapPrice,
    msrpPrice,
    setMsrpPrice,
    stockStatus,
    setStockStatus,
    qty,
    setQty,
    outOfStockQty,
    setOutOfStockQty,
    minCartQty,
    setMinCartQty,
    maxCartQty,
    setMaxCartQty,
    notifyOnStockBelow,
    setNotifyOnStockBelow,
    allowBackorders,
    setAllowBackorders,
    shippingFee,
    setShippingFee,

    // Media
    images,
    setImages,
    draggedImgIdx,
    setDraggedImgIdx,
    manualImageUrl,
    setManualImageUrl,
    manualImageAlt,
    setManualImageAlt,
    isCompressing,
    setIsCompressing,
    compressionBadge,
    setCompressionBadge,
    videoUrl,
    setVideoUrl,
    handleUploadImages,
    handleManualAddImage,
    handleRemoveImage,
    setPrimaryImage,
    handleDragStart,
    handleDragOver,
    handleDrop,

    // Specs
    attributeSetCode,
    setAttributeSetCode,
    activeTemplate,
    currentSpecDefinition,
    categoryCustomSpecDef,
    isCustomCategoryTemplateActive,
    selectedCategoryNode,
    gender,
    setGender,
    customAttributes,
    setCustomAttributes,
    getAttr,
    setAttr,
    additionalCustomAttributes,

    // Variants
    variants,
    setVariants,
    colorSwatches,
    setColorSwatches,
    variantImageModalIndex,
    setVariantImageModalIndex,
    isUploadingVariantImage,
    setIsUploadingVariantImage,
    applyToAllSameColor,
    setApplyToAllSameColor,
    applySizePreset,
    handleVariantImageUpload,

    // Relations
    relatedSkusInput,
    setRelatedSkusInput,
    upsellSkusInput,
    setUpsellSkusInput,
    crosssellSkusInput,
    setCrosssellSkusInput,

    // SEO
    shortDescription,
    setShortDescription,
    description,
    setDescription,
    sizeChart,
    setSizeChart,
    metaTitle,
    setMetaTitle,
    metaDescription,
    setMetaDescription,
    metaKeywords,
    setMetaKeywords,
    googleProductCategory,
    setGoogleProductCategory,
    faqs,
    setFaqs,

    // Step Wizard & Validation status
    isFormValid,
    missingFields,
    hasAttemptedSubmit,
    handleNextTab,
    handlePrevTab,
    handleTabChange,

    // Actions
    handleSubmit,
    executeSave,
    createProduct,
    updateProduct,
  };

  if (mode === "edit" && isLoadingProduct) {
    return (
      <div className="p-12 text-center text-slate-500 flex flex-col items-center justify-center min-h-[400px]">
        <div className="w-10 h-10 border-4 border-brand border-t-transparent rounded-full animate-spin mb-4" />
        <p className="font-medium">Loading product details...</p>
      </div>
    );
  }

  return (
    <ProductFormProvider value={contextValue}>
      <form noValidate onSubmit={handleSubmit} className="space-y-6 max-w-6xl mx-auto pb-28">
        {/* Top Header */}
        <div className="flex items-center justify-between flex-wrap gap-4 border-b border-slate-200 pb-5">
          <div className="flex items-center space-x-3">
            <Link
              href="/admin/products"
              className="p-2 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-colors"
            >
              <ArrowLeft size={20} />
            </Link>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-2xl font-bold text-slate-900">
                  {mode === "create" ? "Add New Product" : `Edit Product: ${existingProduct?.name || ""}`}
                </h1>
                <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                  Step {currentTabIndex + 1} of 7: {tabItems[currentTabIndex]?.shortLabel || tabItems[currentTabIndex]?.label}
                </span>
                {hasRestoredDraft && mode === "create" && (
                  <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center gap-1">
                    <CheckCircle2 size={12} className="text-emerald-600" />
                    Auto-saved Draft Restored
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Enterprise Catalog Manager — Step-by-step product specifications & gear attributes
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-2">
            {hasRestoredDraft && mode === "create" && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleClearDraft}
                className="text-xs text-red-600 hover:text-red-700 hover:bg-red-50 border-red-200 cursor-pointer"
                title="Discard saved draft and start fresh"
              >
                <span>Clear Draft</span>
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsReviewModalOpen(true)}
              className="flex items-center space-x-1.5 text-xs font-semibold cursor-pointer"
            >
              <Eye size={14} />
              <span className="hidden sm:inline">Preview Card & Review</span>
              <span className="sm:hidden">Preview</span>
            </Button>
            <Button
              type="submit"
              disabled={createProduct.isPending || updateProduct.isPending}
              title={
                !isFormValid
                  ? `Please fill in required fields to save: ${missingFields.join(", ")}`
                  : mode === "create" ? "Save & publish product" : "Update product"
              }
              className={`font-semibold px-4 text-xs flex items-center space-x-2 shadow-sm transition-all ${
                createProduct.isPending || updateProduct.isPending
                  ? "bg-brand text-white opacity-95 cursor-wait shadow-sm"
                  : isFormValid
                  ? "bg-brand hover:bg-brand/90 text-white cursor-pointer"
                  : "bg-amber-600 hover:bg-amber-700 text-white cursor-pointer"
              }`}
            >
              {createProduct.isPending || updateProduct.isPending ? (
                <>
                  <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin shrink-0" />
                  <span className="font-bold text-white">
                    {mode === "create" ? "Publishing..." : "Updating..."}
                  </span>
                </>
              ) : (
                <>
                  <Save size={14} />
                  <span>{mode === "create" ? "Save Product" : "Update Product"}</span>
                </>
              )}
            </Button>
          </div>
        </div>

        {/* 7-Tab Navigation Bar - Responsive Grid (Zero Horizontal Scroll) */}
        <div className="flex items-center gap-1 bg-slate-100/70 p-1.5 rounded-xl border border-slate-200 overflow-x-auto scrollbar-none w-full">
          {tabItems.map((tab, idx) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            const isCompleted = tab.isCompleted;

            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleTabChange(tab.id)}
                title={tab.label}
                className={`flex items-center justify-center gap-1.5 py-2 px-2.5 xl:px-3 rounded-lg text-xs transition-all cursor-pointer relative text-center shrink-0 flex-1 whitespace-nowrap ${
                  isActive
                    ? "bg-white text-brand shadow-xs font-bold border border-slate-200"
                    : isCompleted
                    ? "text-slate-700 hover:bg-white/80 font-medium"
                    : "text-slate-500 hover:bg-white/50 font-medium"
                }`}
              >
                <span
                  className={`w-4 h-4 sm:w-5 sm:h-5 rounded-full text-[9px] sm:text-[10px] flex items-center justify-center font-bold shrink-0 transition-colors ${
                    isActive
                      ? "bg-brand text-white shadow-2xs"
                      : isCompleted
                      ? "bg-emerald-100 text-emerald-700 border border-emerald-300"
                      : "bg-slate-200 text-slate-500"
                  }`}
                >
                  {isCompleted && !isActive ? "✓" : idx + 1}
                </span>
                <Icon size={14} className={`shrink-0 hidden md:inline ${isActive ? "text-brand" : "text-slate-400"}`} />
                <span className="whitespace-nowrap font-medium">
                  {tab.label}
                </span>
                {tab.isRequired && !isCompleted && (
                  <span className="w-1.5 h-1.5 rounded-full bg-brand inline-block shrink-0" title="Required step" />
                )}
                {tab.badge && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                      isActive ? "bg-brand/10 text-brand" : "bg-slate-200 text-slate-600"
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Validation Banner when user attempts save with missing mandatory fields */}
        {hasAttemptedSubmit && !isFormValid && (
          <div className="flex flex-wrap items-center justify-between gap-3 bg-red-50 border border-red-200 text-red-800 px-4 py-3 rounded-xl text-xs">
            <div className="flex items-center gap-2">
              <AlertCircle size={16} className="text-red-600 shrink-0" />
              <span>
                Please complete all mandatory fields before saving:{" "}
                <strong className="font-semibold">{missingFields.join(", ")}</strong>
              </span>
            </div>
            <div className="flex items-center gap-2">
              {(!name.trim() || !sku.trim() || !categoryId.trim()) && (
                <button
                  type="button"
                  onClick={() => handleTabChange("basic")}
                  className="px-2.5 py-1 rounded-md bg-white border border-red-200 text-red-700 font-semibold hover:bg-red-100 cursor-pointer"
                >
                  Go to Basic Info
                </button>
              )}
              {(basePrice === "" || Number(basePrice) <= 0) && (
                <button
                  type="button"
                  onClick={() => handleTabChange("pricing")}
                  className="px-2.5 py-1 rounded-md bg-white border border-red-200 text-red-700 font-semibold hover:bg-red-100 cursor-pointer"
                >
                  Go to Pricing &amp; Stock
                </button>
              )}
            </div>
          </div>
        )}

        {/* Tab Views */}
        {activeTab === "basic" && <ProductBasicTab />}
        {activeTab === "pricing" && <ProductPricingTab />}
        {activeTab === "media" && <ProductMediaTab />}
        {activeTab === "specs" && <ProductSpecsTab />}
        {activeTab === "variants" && <ProductVariantsTab />}
        {activeTab === "relations" && <ProductRelationsTab />}
        {activeTab === "seo" && <ProductSeoTab />}

        {/* Floating Save & Wizard Bar */}
        <div className="fixed bottom-0 left-0 lg:left-64 right-0 bg-white/95 backdrop-blur-md border-t border-slate-200 py-3 px-4 sm:px-8 z-30 flex flex-wrap items-center justify-between gap-3 shadow-lg">
          <div className="flex items-center gap-3 flex-wrap">
            <div className="flex items-center space-x-2 text-xs text-slate-500">
              <span className={`w-2.5 h-2.5 rounded-full inline-block ${isFormValid ? "bg-emerald-500 animate-pulse" : "bg-amber-400"}`} />
              <span className="truncate max-w-[180px] sm:max-w-xs">
                Editing: <strong className="text-slate-800">{name || "Untitled Product"}</strong>
              </span>
            </div>

            {!isFormValid ? (
              <div className="flex items-center gap-1.5 text-xs text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-full">
                <AlertCircle size={13} className="text-amber-600 shrink-0" />
                <span>Missing: <strong className="font-semibold">{missingFields.join(", ")}</strong></span>
              </div>
            ) : (
              <div className="hidden sm:flex items-center gap-1.5 text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full">
                <CheckCircle2 size={13} className="text-emerald-600 shrink-0" />
                <span className="font-medium">Ready to save</span>
              </div>
            )}
          </div>

          <div className="flex items-center space-x-2 sm:space-x-3">
            <Button
              type="button"
              variant="outline"
              onClick={() => router.push("/admin/products")}
              className="text-xs"
            >
              Cancel
            </Button>

            {prevTab && (
              <Button
                type="button"
                variant="outline"
                onClick={handlePrevTab}
                className="text-xs flex items-center gap-1 text-slate-700 cursor-pointer"
              >
                <ChevronLeft size={14} />
                <span className="hidden sm:inline">Back: {prevTab.shortLabel}</span>
                <span className="sm:hidden">Back</span>
              </Button>
            )}

            {nextTab && (
              <Button
                type="button"
                onClick={handleNextTab}
                className="bg-slate-900 hover:bg-slate-800 text-white font-semibold px-4 text-xs flex items-center gap-1 shadow-sm cursor-pointer"
              >
                <span>Next: {nextTab.shortLabel}</span>
                <ChevronRight size={14} />
              </Button>
            )}

            <Button
              type="submit"
              disabled={createProduct.isPending || updateProduct.isPending}
              title={
                !isFormValid
                  ? `Please fill in required fields to save: ${missingFields.join(", ")}`
                  : mode === "create" ? "Save & publish product" : "Update product"
              }
              className={`font-semibold px-5 text-xs flex items-center gap-2 shadow-md transition-all ${
                createProduct.isPending || updateProduct.isPending
                  ? "bg-brand text-white opacity-95 cursor-wait shadow-sm"
                  : isFormValid
                  ? "bg-brand hover:bg-brand/90 text-white cursor-pointer"
                  : "bg-amber-600 hover:bg-amber-700 text-white cursor-pointer"
              }`}
            >
              {createProduct.isPending || updateProduct.isPending ? (
                <>
                  <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin shrink-0" />
                  <span className="font-bold text-white">
                    {mode === "create" ? "Publishing Product..." : "Updating Product..."}
                  </span>
                </>
              ) : (
                <>
                  <Save size={14} />
                  <span>{mode === "create" ? "Save Product" : "Update Product"}</span>
                </>
              )}
            </Button>
          </div>
        </div>

        {/* Modals */}
        <QuickAddBrandModal />
        <VariantSettingsModal />
        <ProductReviewModal />
      </form>
    </ProductFormProvider>
  );
}
export default ProductForm;
