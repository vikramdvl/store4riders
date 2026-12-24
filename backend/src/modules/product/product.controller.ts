import { NextRequest, NextResponse } from "next/server";
import { ProductService } from "./product.service";
import { ApiResponse } from "../../core/response/ApiResponse";
import { ProductValidator } from "./product.validator";

/**
 * @class ProductController
 * @description Minimal HTTP controller for Products.
 * Responsibilities:
 * 1. Extract search queries and JSON payloads via ProductValidator.
 * 2. Delegate to ProductService.
 * 3. Return paginated or standard API responses.
 */
export class ProductController {
  
  static async list(req: NextRequest) {
    const isAdmin = req.nextUrl.searchParams.get("scope") === "admin";
    if (isAdmin) {
      const { extractAdminFromAuth } = await import("../../core/middlewares/auth");
      const { checkPermission } = await import("../../core/middlewares/permission");
      const { PermissionAction } = await import("../../core/config/permissions");
      const { UserService } = await import("../user/user.service");
      const userId = extractAdminFromAuth(req);
      await checkPermission(userId, PermissionAction.VIEW_DASHBOARD, UserService.getRole);
    }
    const priceSeoParentOverrides = !isAdmin
      ? await ProductService.resolveCategoryParentOverrides(
          req.nextUrl.searchParams.get("category") || undefined
        )
      : undefined;
    const { filters, page, limit, sort, search, seoPrioritySlug } = ProductValidator.validateListQuery(
      req,
      undefined,
      priceSeoParentOverrides
    );
    const { items, totalCount } = await ProductService.getProducts(filters, page, limit, sort, {
      bypassCache: isAdmin,
      seoPrioritySlug: !isAdmin ? seoPrioritySlug : undefined,
      searchQuery: !isAdmin ? search : undefined,
      buildSearchFilters: !isAdmin
        ? (relaxed) => ProductValidator.validateListQuery(req, relaxed, priceSeoParentOverrides).filters
        : undefined,
    });
    return ApiResponse.paginated(items, totalCount, page, limit);
  }

  static async getAggregations(req: NextRequest) {
    const isAdmin = req.nextUrl.searchParams.get("scope") === "admin";
    if (isAdmin) {
      const { extractAdminFromAuth } = await import("../../core/middlewares/auth");
      const { checkPermission } = await import("../../core/middlewares/permission");
      const { PermissionAction } = await import("../../core/config/permissions");
      const { UserService } = await import("../user/user.service");
      const userId = extractAdminFromAuth(req);
      await checkPermission(userId, PermissionAction.VIEW_DASHBOARD, UserService.getRole);
    }
    const priceSeoParentOverrides = !isAdmin
      ? await ProductService.resolveCategoryParentOverrides(
          req.nextUrl.searchParams.get("category") || undefined
        )
      : undefined;
    const { filters, category } = ProductValidator.validateListQuery(
      req,
      undefined,
      priceSeoParentOverrides
    );
    const searchParams = req.nextUrl.searchParams;
    
    const rawMinPrice = searchParams.get('priceFrom') || searchParams.get('minPrice') || searchParams.get('priceMin');
    const rawMaxPrice = searchParams.get('priceTo') || searchParams.get('maxPrice') || searchParams.get('priceMax');
    const parsedMinPrice = rawMinPrice !== null ? parseFloat(rawMinPrice) : NaN;
    const parsedMaxPrice = rawMaxPrice !== null ? parseFloat(rawMaxPrice) : NaN;

    const rawActiveFilters = {
      category: searchParams.get('category') || '',
      search: searchParams.get('search') || searchParams.get('q') || '',
      brand: searchParams.get('brand') ? searchParams.get('brand')!.split(',').map(b => b.trim()).filter(Boolean) : [],
      size: searchParams.get('size') ? searchParams.get('size')!.split(',').map(s => s.trim()).filter(Boolean) : [],
      colour: (searchParams.get('colour') || searchParams.get('color')) ? (searchParams.get('colour') || searchParams.get('color'))!.split(',').map(c => c.trim()).filter(Boolean) : [],
      motorcycle_model: searchParams.get('motorcycle_model') ? searchParams.get('motorcycle_model')!.split(',').map(m => m.trim()).filter(Boolean) : [],
      minPrice: Number.isFinite(parsedMinPrice) ? parsedMinPrice : undefined,
      maxPrice: Number.isFinite(parsedMaxPrice) ? parsedMaxPrice : undefined,
      onSale: searchParams.get('onSale') === 'true' || searchParams.get('onSale') === '1',
      featured: searchParams.get('featured') === 'true' || searchParams.get('featured') === '1' || searchParams.get('isFeatured') === 'true' || searchParams.get('isFeatured') === '1',
      helmet_type: searchParams.get('helmet_type') ? searchParams.get('helmet_type')!.split(',').map(v => v.trim()).filter(Boolean) : [],
      material: searchParams.get('material') ? searchParams.get('material')!.split(',').map(v => v.trim()).filter(Boolean) : [],
      riding_style: searchParams.get('riding_style') ? searchParams.get('riding_style')!.split(',').map(v => v.trim()).filter(Boolean) : [],
      gender: searchParams.get('gender') ? searchParams.get('gender')!.split(',').map(v => v.trim()).filter(Boolean) : [],
      suitable_for_tank: searchParams.get('suitable_for_tank') ? searchParams.get('suitable_for_tank')!.split(',').map(v => v.trim()).filter(Boolean) : [],
      convertible_in_backpack: searchParams.get('convertible_in_backpack') ? searchParams.get('convertible_in_backpack')!.split(',').map(v => v.trim()).filter(Boolean) : [],
      luggage_suitable_for_upswept_e: searchParams.get('luggage_suitable_for_upswept_e') ? searchParams.get('luggage_suitable_for_upswept_e')!.split(',').map(v => v.trim()).filter(Boolean) : [],
      magnetic_non_magnetic: searchParams.get('magnetic_non_magnetic') ? searchParams.get('magnetic_non_magnetic')!.split(',').map(v => v.trim()).filter(Boolean) : [],
    };
    
    const data = await ProductService.getAggregations(filters, category || undefined, rawActiveFilters);
    return ApiResponse.success(data, "Aggregations fetched successfully");
  }

  static async getBySlug(req: NextRequest, slug: string) {
    const isAdmin = req.nextUrl.searchParams.get("scope") === "admin";
    if (isAdmin) {
      const { extractAdminFromAuth } = await import("../../core/middlewares/auth");
      const { checkPermission } = await import("../../core/middlewares/permission");
      const { PermissionAction } = await import("../../core/config/permissions");
      const { UserService } = await import("../user/user.service");
      const userId = extractAdminFromAuth(req);
      await checkPermission(userId, PermissionAction.VIEW_DASHBOARD, UserService.getRole);
    }
    const product = await ProductService.getProductBySlug(slug, { isAdmin });
    return ApiResponse.success(product, "Product fetched successfully");
  }

  static async checkSku(req: NextRequest) {
    const searchParams = req.nextUrl.searchParams;
    const sku = searchParams.get("sku")?.trim();
    const excludeId = searchParams.get("excludeId")?.trim();

    if (!sku) {
      return ApiResponse.error("SKU parameter is required", 400);
    }

    const result = await ProductService.checkSkuAvailability(sku, excludeId);
    return ApiResponse.success(result, "SKU check completed");
  }

  static async checkSlug(req: NextRequest) {
    const searchParams = req.nextUrl.searchParams;
    const slug = searchParams.get("slug")?.trim();
    const excludeId = searchParams.get("excludeId")?.trim();

    if (!slug) {
      return ApiResponse.error("Slug parameter is required", 400);
    }

    const result = await ProductService.checkSlugAvailability(slug, excludeId);
    return ApiResponse.success(result, "Slug check completed");
  }

  static async getBySkus(req: NextRequest) {
    const url = new URL(req.url);
    const skusParam = url.searchParams.get('skus') || '';
    const inStockOnly = url.searchParams.get('inStockOnly') !== 'false';
    const skus = skusParam.split(',').map(s => s.trim()).filter(Boolean);
    const products = await ProductService.getProductsBySkus(skus, inStockOnly);
    const res = ApiResponse.success(products, 'Products fetched successfully');
    res.headers.set('Cache-Control', 'no-store');
    return res;
  }

  static async getKit(req: NextRequest, slugOrId: string) {
    const products = await ProductService.getKitRecommendations(slugOrId);
    return ApiResponse.success(products, "Kit recommendations fetched successfully");
  }

  static async getUpsell(req: NextRequest, slugOrId: string) {
    const products = await ProductService.getUpsellRecommendations(slugOrId);
    return ApiResponse.success(products, "Upsell recommendations fetched successfully");
  }

  static async getCrossSell(req: NextRequest, slugOrId: string) {
    const products = await ProductService.getCrossSellRecommendations(slugOrId);
    return ApiResponse.success(products, "Cross-sell recommendations fetched successfully");
  }

  static async getBrowseRidingGear(req: NextRequest) {
    const query = ProductValidator.validateBrowseRidingGearQuery(req);
    const products = await ProductService.getBrowseRidingGear(query);
    const response = ApiResponse.success(products, "Browse riding gear fetched successfully");
    response.headers.set("Cache-Control", "no-store, max-age=0");
    return response;
  }

  static async create(req: NextRequest) {
    const validatedData = await ProductValidator.validateCreate(req);
    const { formatMediaMirrorWarningMessage } = await import("../../core/utils/externalMediaMirror");
    let mediaWarnings: Array<{ url: string; reason: string }> = [];
    const product = await ProductService.createProduct(validatedData as any, {
      onMediaWarnings: (warnings) => {
        mediaWarnings = warnings;
      },
    });
    try {
      const { extractUserFromAuth } = await import("../../core/middlewares/auth");
      const actorUserId = extractUserFromAuth(req);
      const { AuditLogService } = await import("../audit-log/audit-log.service");
      const productId = (product as any)._id?.toString() || (product as any).id;
      await AuditLogService.record({
        category: "ADMIN",
        action: "PRODUCT_CREATED",
        severity: "info",
        actorUserId,
        resource: { type: "Product", id: productId, label: (product as any).sku || (product as any).name },
        changes: {
          after: {
            name: (product as any).name,
            sku: (product as any).sku,
            basePrice: (product as any).basePrice,
            specialPrice: (product as any).specialPrice,
            stockStatus: (product as any).stockStatus,
          },
        },
        req,
        message: `Created product ${(product as any).name || ""} (${(product as any).sku || productId})`,
      });
    } catch {}
    const message = formatMediaMirrorWarningMessage("Product created successfully", mediaWarnings);
    return ApiResponse.success(product, message, 201);
  }

  static async update(req: NextRequest, id: string) {
    const validatedData = await ProductValidator.validateUpdate(req);
    const { formatMediaMirrorWarningMessage } = await import("../../core/utils/externalMediaMirror");
    let prevProduct: Record<string, any> | null = null;
    try {
      const { ProductRepository } = await import("./product.repository");
      prevProduct = await ProductRepository.findById(id);
    } catch {}
    let mediaWarnings: Array<{ url: string; reason: string }> = [];
    const product = await ProductService.updateProduct(id, validatedData as any, {
      onMediaWarnings: (warnings) => {
        mediaWarnings = warnings;
      },
    });
    try {
      const { extractUserFromAuth } = await import("../../core/middlewares/auth");
      const actorUserId = extractUserFromAuth(req);
      const { AuditLogService } = await import("../audit-log/audit-log.service");
      const diff = AuditLogService.computeFieldDiff(prevProduct, validatedData as any, [
        "name",
        "sku",
        "basePrice",
        "specialPrice",
        "specialPriceFromDate",
        "specialPriceToDate",
        "stockStatus",
        "status",
        "brand",
        "categoryId",
      ]);
      const prevVariants: any[] = Array.isArray(prevProduct?.variants) ? prevProduct.variants : [];
      const nextVariants: any[] = Array.isArray((validatedData as any)?.variants)
        ? (validatedData as any).variants
        : prevVariants;
      const prevVarSpecialCount = prevVariants.filter((v) => Number(v?.specialPrice) > 0).length;
      const nextVarSpecialCount = nextVariants.filter((v) => Number(v?.specialPrice) > 0).length;
      const prevVarDateCount = prevVariants.filter((v) => Boolean(v?.specialPriceToDate)).length;
      const nextVarDateCount = nextVariants.filter((v) => Boolean(v?.specialPriceToDate)).length;
      const variantPricingChanged =
        Array.isArray((validatedData as any)?.variants) &&
        (prevVarSpecialCount !== nextVarSpecialCount || prevVarDateCount !== nextVarDateCount);
      await AuditLogService.record({
        category: "ADMIN",
        action: "PRODUCT_UPDATED",
        severity: "info",
        actorUserId,
        resource: { type: "Product", id, label: (product as any).sku || (product as any).name || id },
        changes: diff,
        ...(variantPricingChanged
          ? {
              metadata: {
                variantPricing: {
                  prevVariantSpecialCount: prevVarSpecialCount,
                  nextVariantSpecialCount: nextVarSpecialCount,
                  prevVariantWithEndDateCount: prevVarDateCount,
                  nextVariantWithEndDateCount: nextVarDateCount,
                },
              },
            }
          : {}),
        req,
        message: `Updated product ${(product as any).name || ""} (${(product as any).sku || id})`,
      });
    } catch {}
    const message = formatMediaMirrorWarningMessage("Product updated successfully", mediaWarnings);
    return ApiResponse.success(product, message);
  }

  static async delete(req: NextRequest, id: string) {
    let prevProduct: Record<string, any> | null = null;
    try {
      const { ProductRepository } = await import("./product.repository");
      prevProduct = await ProductRepository.findById(id);
    } catch {}
    await ProductService.deleteProduct(id);
    try {
      const { extractUserFromAuth } = await import("../../core/middlewares/auth");
      const actorUserId = extractUserFromAuth(req);
      const { AuditLogService } = await import("../audit-log/audit-log.service");
      await AuditLogService.record({
        category: "ADMIN",
        action: "PRODUCT_DELETED",
        severity: "critical",
        actorUserId,
        resource: { type: "Product", id, label: prevProduct?.sku || prevProduct?.name || id },
        changes: prevProduct ? { before: { name: prevProduct.name, sku: prevProduct.sku, basePrice: prevProduct.basePrice } } : undefined,
        req,
        message: `Deleted product ${prevProduct?.name || ""} (${prevProduct?.sku || id})`,
      });
    } catch {}
    return ApiResponse.success(
      prevProduct
        ? {
            slug: prevProduct.slug,
            categorySlugs: prevProduct.categorySlugs || [],
            brand: prevProduct.brand,
          }
        : null,
      "Product deleted successfully"
    );
  }

  static async getSitemap(_req: NextRequest) {
    const entries = await ProductService.getSitemapEntries();
    return ApiResponse.success(entries, "Product sitemap entries fetched successfully");
  }

  static async export(req: NextRequest) {
    try {
      const url = new URL(req.url);
      const brand = url.searchParams.get("brand") || undefined;
      const csvData = await ProductService.exportCsv(brand);
      
      const safeBrandName = brand && brand !== "all" 
        ? brand.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/(^_|_$)/g, "")
        : "all";
      const filename = brand && brand !== "all"
        ? `store4riders_${safeBrandName}_products.csv`
        : `store4riders_products.csv`;

      return new NextResponse(csvData, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${filename}"`,
        },
      });
    } catch (error: any) {
      return ApiResponse.error(error.message, 500);
    }
  }
}
