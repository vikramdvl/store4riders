import mongoose from "mongoose";
import { BrandRepository } from "./brand.repository";
import { IBrand } from "@store4riders/shared-types";
import { ConflictError, NotFoundError } from "../../core/errors/AppError";
import { BRANDS_METADATA, BrandMetadataRecord } from "./data/brands-metadata";
import { getCache, setCache, clearBrandCaches, clearProductCaches } from "../../core/cache/redis";
import { triggerStorefrontRevalidation } from "../../core/utils/storefrontRevalidate";
import { findBrandMetadata, getBrandLookupTerms, resolveBrandAliasMatch } from "../../core/utils/brandQuery";

const BRAND_CACHE_TTL = 3600; // 1 hour

/**
 * Authoritative set of brands and default sections in the storefront navigation megamenu.
 * Only these 32 brands default to showInMenu = true. All other catalog brands default to false.
 */
export const DEFAULT_NAV_BRAND_GROUPS: Record<string, string> = {
  "axor-helmets": "Helmet Brands",
  "ls2-helmets": "Helmet Brands",
  "smk-helmets": "Helmet Brands",
  "rynox-gear": "Riding Gear",
  "raida-gears": "Riding Gear",
  "furygan": "Riding Gear",
  "biking-brotherhood": "Riding Gear",
  "mototech-gear": "Riding Gear",
  "scala-gears": "Riding Gear",
  "invictus": "Riding Gear",
  "lone-ranger": "Riding Gear",
  "fly-racing": "Riding Gear",
  "forma-boots": "Boots & Protection",
  "falco": "Boots & Protection",
  "safe-tech-protectors": "Boots & Protection",
  "sas-tec": "Boots & Protection",
  "maddog": "Luggage & Accessories",
  "parani": "Luggage & Accessories",
  "moto-fusion": "Luggage & Accessories",
  "motospunk": "Luggage & Accessories",
  "quipco": "Luggage & Accessories",
  "shoerella": "Luggage & Accessories",
  "motul": "Parts & Performance",
  "k-n-bike-air-filter": "Parts & Performance",
  "bmc-air-filter": "Parts & Performance",
  "ngk-spark-plugs": "Parts & Performance",
  "rolon": "Parts & Performance",
  "barrel-exhaust": "Parts & Performance",
  "moto-torque": "Parts & Performance",
  "pro-spec-performance-parts": "Parts & Performance",
  "race-dynamics": "Parts & Performance",
  "carberry": "Parts & Performance",
};

export class BrandService {
  private static normalizeSlugParam(value: string): string {
    const trimmed = (value || "").trim();
    if (!trimmed) return "";
    let decoded = trimmed;
    if (/%[0-9a-f]{2}/i.test(trimmed)) {
      try {
        decoded = decodeURIComponent(trimmed);
      } catch {
        decoded = trimmed;
      }
    }
    return decoded.replace(/&amp;/gi, "&").trim();
  }

  private static findStaticMetadata(slugOrAlias: string): BrandMetadataRecord | undefined {
    const clean = this.normalizeSlugParam(slugOrAlias).toLowerCase();
    return findBrandMetadata(clean);
  }

  private static resolveMenuConfig(brand: Partial<IBrand>) {
    const hasExplicitMenuConfig = brand.showInMenu !== undefined && brand.showInMenu !== null;
    const showInMenu = hasExplicitMenuConfig
      ? brand.showInMenu === true || (brand.showInMenu as any) === "true" || (brand.showInMenu as any) === 1
      : false;

    const explicitGroups = Array.isArray(brand.menuGroups)
      ? brand.menuGroups.filter((g) => typeof g === "string" && g.trim().length > 0)
      : [];
    const navGroup = explicitGroups[0] || brand.menuGroup || "";
    const menuGroups = explicitGroups.length > 0 ? explicitGroups : navGroup ? [navGroup] : [];

    return { showInMenu, navGroup, menuGroups };
  }

  static async getNavBrands(includeInactive: boolean = false): Promise<IBrand[]> {
    const cacheKey = `brands_nav_v2_${Boolean(includeInactive)}`;
    const cached = await getCache(cacheKey);
    if (cached) return cached as IBrand[];

    const allBrands = await this.getAllBrands(includeInactive);
    const slimBrands = allBrands.map((b: any) => {
      const {
        description: _desc,
        faqs: _faqs,
        metaTitle: _mt,
        metaDescription: _md,
        metaKeywords: _mk,
        ...rest
      } = b;
      return rest as IBrand;
    });

    await setCache(cacheKey, slimBrands, BRAND_CACHE_TTL);
    return slimBrands;
  }

  static async getAllBrands(includeInactive: boolean = false): Promise<IBrand[]> {
    const cacheKey = `brands_all_v7_${Boolean(includeInactive)}`;
    const cached = await getCache(cacheKey);
    if (cached) return cached as IBrand[];

    // Strictly use MongoDB records as single source of truth; never auto-seed DB brands on read.
    const allDbRecords = await BrandRepository.findAll(true, true);
    const enriched: IBrand[] = [];

    for (const b of allDbRecords) {
      if (b.isDeleted) {
        continue;
      }

      const meta = this.findStaticMetadata(b.slug) || (b.name ? this.findStaticMetadata(b.name) : undefined);
      const { showInMenu, navGroup, menuGroups } = this.resolveMenuConfig(b);
      const resolvedLogo = b.logo || meta?.logo;

      enriched.push({
        ...b,
        logo: resolvedLogo,
        aliases: Array.from(new Set([...(b.aliases || []), ...(meta?.aliases || [])])),
        description: b.description || meta?.description,
        faqs: b.faqs && b.faqs.length > 0 ? b.faqs : meta?.faqs,
        showInMenu,
        menuGroup: navGroup,
        menuGroups,
        metaTitle: b.metaTitle || meta?.metaTitle,
        metaDescription: b.metaDescription || meta?.metaDescription,
        metaKeywords: b.metaKeywords || meta?.metaKeywords,
      });
    }

    // Sort all brands alphabetically
    enriched.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));

    const finalBrands = includeInactive
      ? enriched
      : enriched.filter((b) => b.isActive !== false);

    await setCache(cacheKey, finalBrands, BRAND_CACHE_TTL);
    return finalBrands;
  }

  static async getPaginatedBrands(params: {
    page?: number;
    limit?: number;
    includeInactive?: boolean;
    search?: string;
    status?: "all" | "active" | "inactive";
    submenu?: "all" | "in_submenu" | "hidden";
    section?: string;
  }): Promise<{ items: IBrand[]; totalCount: number }> {
    const {
      page = 1,
      limit = 20,
      includeInactive = true,
      search,
      status = "all",
      submenu = "all",
      section = "all",
    } = params;

    const allBrands = await this.getAllBrands(true);

    const q = (search || "").toLowerCase().trim();
    const secLower = (section || "").toLowerCase().trim();

    const filtered = allBrands.filter((brand) => {
      // 1. Search filter
      if (q) {
        const nameMatch = (brand.name || "").toLowerCase().includes(q);
        const slugMatch = (brand.slug || "").toLowerCase().includes(q);
        const aliasMatch = Array.isArray(brand.aliases) && brand.aliases.some((a) => a && a.toLowerCase().includes(q));
        if (!nameMatch && !slugMatch && !aliasMatch) return false;
      }

      // 2. Status filter
      if (status === "active" && brand.isActive === false) return false;
      if (status === "inactive" && brand.isActive !== false) return false;
      if (!includeInactive && brand.isActive === false) return false;

      // 3. Submenu filter
      const inMenu =
        brand.showInMenu === true ||
        (brand.showInMenu as any) === "true" ||
        (brand.showInMenu as any) === 1;
      if (submenu === "in_submenu" && !inMenu) return false;
      if (submenu === "hidden" && inMenu) return false;

      // 4. Section filter
      if (secLower && secLower !== "all") {
        const groups = brand.menuGroups && brand.menuGroups.length > 0
          ? brand.menuGroups
          : brand.menuGroup
          ? [brand.menuGroup]
          : [];
        const matchesSec = groups.some((g) => g && typeof g === "string" && g.toLowerCase() === secLower);
        if (!matchesSec) return false;
      }

      return true;
    });

    const totalCount = filtered.length;
    const startIndex = Math.max(0, (page - 1) * limit);
    const items = filtered.slice(startIndex, startIndex + limit);

    return { items, totalCount };
  }

  static async getBrandById(idOrSlug: string) {
    const lookupKey = this.normalizeSlugParam(idOrSlug);
    const cacheKey = `brand_detail_v5_${lookupKey.toLowerCase()}`;
    const cached = await getCache(cacheKey);
    if (cached) return cached;

    let brand: IBrand | null = null;
    if (mongoose.isValidObjectId(lookupKey)) {
      brand = await BrandRepository.findById(lookupKey);
    }
    if (!brand) {
      brand = await BrandRepository.findBySlug(lookupKey);
    }

    if (brand?.isDeleted) {
      throw new NotFoundError("Brand not found");
    }

    const meta =
      this.findStaticMetadata(lookupKey) ||
      (brand ? this.findStaticMetadata(brand.slug) || this.findStaticMetadata(brand.name) : undefined);

    if (!brand) {
      const lookupTerms = getBrandLookupTerms(lookupKey);
      if (meta) {
        for (const term of [meta.slug, ...meta.aliases]) {
          if (!lookupTerms.includes(term.toLowerCase())) lookupTerms.push(term.toLowerCase());
        }
      }
      if (typeof BrandRepository.findByAnySlugOrAlias === "function" && mongoose.connection.readyState === 1) {
        brand = await BrandRepository.findByAnySlugOrAlias(lookupTerms);
      } else if (meta) {
        brand = await BrandRepository.findBySlug(meta.slug);
      }
    }

    if (brand) {
      if (brand.isDeleted) {
        throw new NotFoundError("Brand not found");
      }

      const { showInMenu: inMenu, navGroup, menuGroups } = this.resolveMenuConfig(brand);

      const resolved = {
        ...brand,
        logo: brand.logo || meta?.logo,
        aliases: Array.from(new Set([...(brand.aliases || []), ...(meta?.aliases || [])])),
        description: brand.description || meta?.description,
        faqs: brand.faqs && brand.faqs.length > 0 ? brand.faqs : meta?.faqs,
        showInMenu: inMenu,
        menuGroup: navGroup,
        menuGroups,
        metaTitle: brand.metaTitle || meta?.metaTitle,
        metaDescription: brand.metaDescription || meta?.metaDescription,
        metaKeywords: brand.metaKeywords || meta?.metaKeywords,
      };
      await setCache(cacheKey, resolved, BRAND_CACHE_TTL);
      return resolved;
    }

    if (meta) {
      const synthetic = {
        _id: "brand-" + meta.slug,
        name: meta.name,
        slug: meta.slug,
        aliases: meta.aliases,
        logo: meta.logo,
        description: meta.description,
        faqs: meta.faqs,
        isActive: true,
        showInMenu: false,
        menuGroup: "",
        menuGroups: [],
        metaTitle: meta.metaTitle,
        metaDescription: meta.metaDescription,
        metaKeywords: meta.metaKeywords,
        createdAt: new Date(),
        updatedAt: new Date(),
      } as IBrand;
      await setCache(cacheKey, synthetic, BRAND_CACHE_TTL);
      return synthetic;
    }

    throw new NotFoundError("Brand not found");
  }

  static async createBrand(data: Partial<IBrand>) {
    const hasMenuUpdate =
      data.showInMenu !== undefined ||
      data.menuGroup !== undefined ||
      data.menuGroups !== undefined;
    const isInMenu =
      data.showInMenu === true ||
      (data.showInMenu as any) === "true" ||
      (data.showInMenu as any) === 1;
    const createPayload: Partial<IBrand> = {
      ...data,
      showInMenu: isInMenu,
      menuGroup: isInMenu ? (data.menuGroup || "") : "",
      menuGroups: isInMenu ? (data.menuGroups || (data.menuGroup ? [data.menuGroup] : [])) : [],
      isDeleted: false,
      ...(hasMenuUpdate ? { menuCustomized: true } : {}),
    };
    if (createPayload.slug) {
      const cleanSlug = createPayload.slug.toLowerCase().trim();
      const existing = await Promise.resolve(BrandRepository.findBySlug(cleanSlug)).catch(() => null);
      if (existing) {
        if (existing.isDeleted) {
          const restored = await BrandRepository.update(existing._id, {
            ...createPayload,
            slug: cleanSlug,
            isDeleted: false,
          });
          await clearBrandCaches();
          await clearProductCaches(true);
          triggerStorefrontRevalidation([
            "/",
            "/brands",
            "/sitemap.xml",
            restored?.slug ? `/brands/${restored.slug}` : undefined,
          ]);
          return restored;
        }
        throw new ConflictError(`Brand with slug "${cleanSlug}" already exists ("${existing.name}")`);
      }
      createPayload.slug = cleanSlug;
    }
    const created = await BrandRepository.create(createPayload);
    await clearBrandCaches();
    await clearProductCaches(true);
    triggerStorefrontRevalidation([
      "/",
      "/brands",
      "/sitemap.xml",
      created?.slug ? `/brands/${created.slug}` : undefined,
    ]);
    return created;
  }

  static async updateBrand(id: string, data: Partial<IBrand>) {
    if (data.slug) {
      const cleanSlug = data.slug.toLowerCase().trim();
      const conflict = await Promise.resolve(BrandRepository.findBySlug(cleanSlug)).catch(() => null);
      if (
        conflict &&
        !conflict.isDeleted &&
        String(conflict._id) !== String(id) &&
        `brand-${conflict.slug}` !== String(id)
      ) {
        throw new ConflictError(`Brand with slug "${cleanSlug}" already exists ("${conflict.name}")`);
      }
      data.slug = cleanSlug;
    }
    const previousBrand = data.slug
      ? await Promise.resolve(BrandRepository.findById(id)).catch(() => null)
      : null;
    const hasMenuUpdate =
      data.showInMenu !== undefined ||
      data.menuGroup !== undefined ||
      data.menuGroups !== undefined;
    const updatePayload: Partial<IBrand> = {
      ...data,
      isDeleted: false,
      ...(hasMenuUpdate ? { menuCustomized: true } : {}),
    };
    let brand = await BrandRepository.update(id, updatePayload);
    if (!brand && String(id).startsWith("brand-")) {
      const cleanSlug = id.replace(/^brand-/, "").toLowerCase().trim();
      const meta = this.findStaticMetadata(cleanSlug);
      if (meta) {
        brand = await BrandRepository.create({
          name: meta.name,
          slug: meta.slug,
          aliases: meta.aliases,
          logo: meta.logo,
          description: meta.description,
          faqs: meta.faqs,
          isActive: true,
          showInMenu: false,
          menuGroup: "",
          menuGroups: [],
          metaTitle: meta.metaTitle,
          metaDescription: meta.metaDescription,
          metaKeywords: meta.metaKeywords,
          ...updatePayload,
        });
      }
    }
    if (!brand) throw new NotFoundError("Brand not found");
    await clearBrandCaches();
    await clearProductCaches(true);
    triggerStorefrontRevalidation([
      "/",
      "/brands",
      "/sitemap.xml",
      previousBrand?.slug ? `/brands/${previousBrand.slug}` : undefined,
      brand?.slug ? `/brands/${brand.slug}` : undefined,
    ]);
    if (previousBrand?.slug && brand.slug && previousBrand.slug !== brand.slug) {
      const { UrlRedirectService } = await import("../url-redirect/url-redirect.service");
      await UrlRedirectService.recordSlugChange(
        `/brands/${previousBrand.slug}`,
        `/brands/${brand.slug}`,
        "auto_brand",
        `Brand "${brand.name}" slug updated`
      );
    }
    return brand;
  }

  static async deleteBrand(id: string) {
    const cleanSlug = id.replace(/^brand-/, "").toLowerCase().trim();
    const existing =
      (await Promise.resolve(BrandRepository.findById(id)).catch(() => null)) ||
      (cleanSlug ? await Promise.resolve(BrandRepository.findBySlug(cleanSlug)).catch(() => null) : null);

    let brand: IBrand | null = null;

    if (existing) {
      const meta =
        this.findStaticMetadata(existing.slug) ||
        (existing.name ? this.findStaticMetadata(existing.name) : undefined);

      let hasCatalogProducts = false;
      try {
        if (mongoose.connection.readyState === 1 && existing.name) {
          const { ProductModel } = await import("../product/product.model");
          const escapedName = existing.name.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&");
          const productExists = await ProductModel.exists({ brand: new RegExp(`^${escapedName}$`, "i") });
          hasCatalogProducts = Boolean(productExists);
        }
      } catch {
        hasCatalogProducts = false;
      }

      if (meta || hasCatalogProducts) {
        // Keep a deleted tombstone in MongoDB so static metadata or product brand strings never resurrect it
        brand = await BrandRepository.update(existing._id, {
          isDeleted: true,
          isActive: false,
          showInMenu: false,
          menuGroup: "",
          menuGroups: [],
        });
      } else {
        brand = await BrandRepository.delete(existing._id);
      }
    } else {
      brand = await BrandRepository.delete(id);
      if (!brand) {
        const meta = this.findStaticMetadata(cleanSlug);
        if (meta) {
          brand = await BrandRepository.create({
            name: meta.name,
            slug: meta.slug,
            isDeleted: true,
            isActive: false,
            showInMenu: false,
            menuGroup: "",
            menuGroups: [],
          });
        }
      }
    }

    if (!brand) throw new NotFoundError("Brand not found");
    await clearBrandCaches();
    await clearProductCaches(true);
    triggerStorefrontRevalidation([
      "/",
      "/brands",
      "/sitemap.xml",
      brand?.slug ? `/brands/${brand.slug}` : undefined,
    ]);
    return brand;
  }
}
