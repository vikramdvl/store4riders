import { NextRequest } from "next/server";
import {
  browseRidingGearQuerySchema,
  createProductSchema,
  updateProductSchema,
} from "@store4riders/shared-validation";
import { getGenderQueryTerms, normalizeColorCompareKey } from "@store4riders/shared-utils";
import { ValidationError } from "../../core/errors/AppError";
import {
  resolveFuzzySearchTerms,
  buildSearchAccessoryExclusionConditions,
  buildSearchTermConditions,
} from "../../core/utils/fuzzySearch";
import { buildBrandFilterCondition } from "../../core/utils/brandQuery";
import {
  buildCategoryExclusionConditions,
  buildHiddenCategoryCondition,
  buildOnSaleFilterCondition,
  buildPriceRangeFilterCondition,
  buildSearchSlugs,
  isL0RootCategorySlug,
  parsePriceSeoCategory,
} from "./product.category-constants";

/**
 * ProductValidator
 * 
 * Handles extracting and validating payload data and query parameters 
 * for Product related operations.
 */
export class ProductValidator {
  
  /**
   * Escapes special characters in a string so it can be safely used in a RegExp.
   */
  private static escapeRegExp(string: string) {
    return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); // $& means the whole matched string
  }

  /**
   * Builds a separator-tolerant regex pattern for color matching, aligned with normalizeColorCompareKey.
   */
  private static buildColorRegexPattern(color: string): string {
    const normalized = normalizeColorCompareKey(color);
    return normalized
      .split("/")
      .map((part) =>
        part
          .split(" ")
          .filter(Boolean)
          .map((word) => ProductValidator.escapeRegExp(word))
          .join("[\\s.]+")
      )
      .join("\\s*\\/\\s*");
  }

  private static buildColorMatchRegex(color: string): RegExp {
    const pattern = ProductValidator.buildColorRegexPattern(color);
    return new RegExp(`^\\s*${pattern}\\s*$`, "i");
  }

  /**
   * Builds a delimiter-bounded regex that matches an exact attribute token,
   * aligned with `splitMultiValueAttribute` so values like "Magnetic" never
   * false-match "Non Magnetic" or "Non-Magnetic".
   */
  private static buildExactAttributeTokenRegex(value: string): RegExp {
    const clean = value.trim().replace(/\s+/g, " ");
    const escapedWords = clean
      .split(" ")
      .map((word) => ProductValidator.escapeRegExp(word))
      .join("\\s+");
    return new RegExp(
      `(?:^|[,|;]|&quot;)\\s*(?:\\\\?["']\\s*)?${escapedWords}(?:\\s*\\\\?["'])?\\s*(?:$|[,|;]|&quot;)`,
      "i"
    );
  }

  /**
   * Builds the admin-only MongoDB filter matching products with no available inventory
   * (excluding backorder-enabled products). Shared by ProductValidator and AdminService
   * so the Dashboard Out of Stock count matches the Admin Products Stock filter.
   */
  static buildAdminOutOfStockFilter(): Record<string, unknown> {
    return {
      $and: [
        { allowBackorders: { $ne: true } },
        {
          $or: [
            {
              $and: [
                { "variants.0": { $exists: true } },
                { variants: { $not: { $elemMatch: { stock: { $gt: 0 } } } } },
              ],
            },
            {
              $and: [
                { "variants.0": { $exists: false } },
                {
                  $or: [
                    { stockStatus: 0 },
                    { qty: { $lte: 0 } },
                    { qty: { $exists: false } },
                    { qty: null },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };
  }

  /**
   * Builds the admin-only filter hiding standalone child variants in parent-level views.
   */
  static buildAdminParentOnlyFilter(): Record<string, unknown> {
    return {
      $and: [
        { visibility: { $ne: "1" } },
        { visibility: { $not: /^not\s*visible\s*individually$/i } },
      ],
    };
  }

  /**
   * Validates the query parameters for listing products.
   * 
   * @param {NextRequest} req - The incoming HTTP request.
   * @returns {{ filters: Record<string, unknown>, page: number, limit: number }}
   */
  static validateListQuery(
    req: NextRequest,
    searchOverride?: string,
    priceSeoParentOverrides?: Record<string, string>
  ) {
    const searchParams = req.nextUrl.searchParams;
    const rawPage = parseInt(searchParams.get("page") || "1", 10);
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;
    const rawLimit = parseInt(searchParams.get("limit") || "12", 10);
    const limit = Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(rawLimit, 100) : 12;
    const category = searchParams.get("category");
    const categoryId = searchParams.get("categoryId");
    const brand = searchParams.get("brand");
    const rawSearch = searchOverride !== undefined ? searchOverride : (searchParams.get("search") || searchParams.get("q"));
    const search = rawSearch && typeof rawSearch === "string"
      ? rawSearch.replace(/[\0\$\{\}\[\]\<\>\\]/g, "").trim().slice(0, 100)
      : undefined;
    
    const scope = searchParams.get("scope");
    const isAdmin = scope === "admin";
    
    const filters: Record<string, unknown> = {};
    const andConditions: any[] = [];

    if (!isAdmin) {
      // Hide child variants (draft) and disabled products (archived)
      // Products with status=published OR status=undefined (old data) will show
      filters.status = { $nin: ["draft", "archived"] };
      // Magento visibility "1" means "Not Visible Individually", but text exports say "Not Visible Individually"
      filters.visibility = { $nin: ["1", "Not Visible Individually"] };
      // Never expose internal test products (e.g. test-riding-helmet) on public storefront listings
      andConditions.push({
        slug: { $not: /^(?:test(?:[-_]|$)|root[-_]test)/i }
      });

      andConditions.push({
        $or: [
          { basePrice: { $gt: 0 } },
          { specialPrice: { $gt: 0 } },
          { "variants.price": { $gt: 0 } }
        ]
      });

      // Hide out-of-stock products completely on storefront:
      // Show product if backorders are enabled, any child variant has stock > 0,
      // or it is a simple product with stockStatus !== 0 and qty > 0.
      andConditions.push({
        $or: [
          { allowBackorders: true },
          { "variants.stock": { $gt: 0 } },
          {
            $and: [
              { "variants.0": { $exists: false } },
              { stockStatus: { $ne: 0 } },
              { qty: { $gt: 0 } }
            ]
          }
        ]
      });
    } else {
      // Admin-specific status filter (strictly Catalog Status — never conflated with stockStatus)
      const statusParam = searchParams.get("status");
      if (statusParam && statusParam !== "all") {
        const s = statusParam.toLowerCase();
        if (s === "enabled" || s === "published") {
          andConditions.push({
            $or: [
              { status: "published" },
              { status: { $exists: false } },
              { status: null },
            ]
          });
        } else if (s === "draft") {
          andConditions.push({ status: "draft" });
        } else if (s === "archived") {
          andConditions.push({ status: "archived" });
        } else if (s === "disabled") {
          andConditions.push({ status: { $in: ["draft", "archived"] } });
        }
      }

      // Admin-specific stock filter (All, In Stock, Out of Stock, Backorder)
      const stockParam = searchParams.get("stock");
      if (stockParam && stockParam !== "all") {
        const st = stockParam.toLowerCase();
        if (st === "in_stock" || st === "instock") {
          andConditions.push({
            $or: [
              { "variants.stock": { $gt: 0 } },
              {
                $and: [
                  { "variants.0": { $exists: false } },
                  { stockStatus: { $ne: 0 } },
                  { qty: { $gt: 0 } },
                ],
              },
            ],
          });
        } else if (st === "out_of_stock" || st === "outofstock") {
          andConditions.push(ProductValidator.buildAdminOutOfStockFilter());
        } else if (st === "backorder") {
          andConditions.push({ allowBackorders: true });
        }
      }

      // Admin-specific product type filter (Simple, Configurable)
      const typeParam = searchParams.get("type") || searchParams.get("productType");
      if (typeParam && typeParam !== "all") {
        const tp = typeParam.toLowerCase();
        if (tp.includes("simple")) {
          andConditions.push({ productType: "simple" });
        } else if (tp.includes("configurable")) {
          andConditions.push({ productType: "configurable" });
        } else {
          andConditions.push({ productType: typeParam });
        }
      }

      // Admin-specific attribute set filter
      const attributeSetParam = searchParams.get("attributeSet") || searchParams.get("attributeSetCode");
      if (attributeSetParam && attributeSetParam !== "all") {
        andConditions.push({
          $or: [
            { attributeSetCode: new RegExp('^' + ProductValidator.escapeRegExp(attributeSetParam) + '$', "i") },
            { "attributes.attribute_set_code": new RegExp('^' + ProductValidator.escapeRegExp(attributeSetParam) + '$', "i") }
          ]
        });
      }

      // Admin SKU search / filter
      const skuParam = searchParams.get("sku");
      if (skuParam) {
        andConditions.push({
          $or: [
            { sku: new RegExp(ProductValidator.escapeRegExp(skuParam.trim()), "i") },
            { "variants.sku": new RegExp(ProductValidator.escapeRegExp(skuParam.trim()), "i") }
          ]
        });
      }

      // Admin Name search / filter
      const nameParam = searchParams.get("name");
      const parentOnlyParam = searchParams.get("parentOnly");
      // Strictly hide standalone child variants ("Not Visible Individually" or "1") in All Products
      if (parentOnlyParam !== "false") {
        andConditions.push(ProductValidator.buildAdminParentOnlyFilter());
      }
      if (nameParam) {
        andConditions.push({
          name: new RegExp(ProductValidator.escapeRegExp(nameParam.trim()), "i")
        });
      }

      // Admin ID filter
      const idParam = searchParams.get("id");
      if (idParam) {
        if (idParam.match(/^[0-9a-fA-F]{24}$/)) {
          andConditions.push({ _id: idParam });
        } else {
          andConditions.push({
            $or: [
              { sku: new RegExp(ProductValidator.escapeRegExp(idParam), "i") },
              { "attributes.entity_id": idParam },
              { "attributes.id": idParam }
            ]
          });
        }
      }
    }
    
    if (categoryId) {
      andConditions.push({ categoryId: categoryId.trim() });
    }

    // Accurate category matching for Magento paths and product names with word boundaries
    let seoPrioritySlug: string | undefined;
    if (category) {
      const rawSlugs = category.split(",").map((s) => s.trim()).filter(Boolean);
      const buildCatLeafCondition = (
        slugStr: string,
        rawInput: string,
        includeParentScope = false
      ) => {
        const searchSlugs = buildSearchSlugs(slugStr);
        const isHexId = /^[0-9a-fA-F]{24}$/.test(rawInput);
        const categoryMatchCondition: any = isHexId
          ? { categoryId: rawInput }
          : {
              $or: [
                { categorySlugs: { $in: searchSlugs } },
                { categoryId: { $in: searchSlugs } },
              ],
            };
        const excludeConditions = isAdmin ? [] : buildCategoryExclusionConditions(slugStr);
        const hiddenCategoryCondition = isAdmin ? null : buildHiddenCategoryCondition(slugStr);
        const parts: any[] = [categoryMatchCondition, ...excludeConditions];
        if (hiddenCategoryCondition) parts.push(hiddenCategoryCondition);

        // For non-price L2+ categories (e.g. `buy-smk-stellar-helmets-online` under
        // `full-face-helmets`, `smk-allterra-helmets` under `off-road-helmets`),
        // inherit the direct L1 parent's exclusion rules & hiddenCategorySlugs while
        // keeping explicit admin/CSV assignments on the L2 itself visible.
        const parentOverride =
          includeParentScope && !isAdmin && !isHexId
            ? priceSeoParentOverrides?.[slugStr]
            : undefined;
        if (parentOverride && parentOverride !== slugStr) {
          parts.push(...buildCategoryExclusionConditions(parentOverride));
          const parentHiddenCond = buildHiddenCategoryCondition(parentOverride);
          if (parentHiddenCond) parts.push(parentHiddenCond);
        }
        return parts.length === 1 ? parts[0] : { $and: parts };
      };

      const buildSingleCatCondition = (rawCat: string) => {
        let cleanSlug = rawCat.toLowerCase().trim();
        if (cleanSlug.includes('/')) {
          cleanSlug = cleanSlug.split('/').pop() || cleanSlug;
        }
        const priceSeo = parsePriceSeoCategory(cleanSlug);
        if (!priceSeo) {
          return buildCatLeafCondition(cleanSlug, rawCat, true);
        }
        if (rawSlugs.length === 1) {
          seoPrioritySlug = cleanSlug;
        }
        const effectiveParentSlug =
          (!isAdmin && priceSeoParentOverrides?.[cleanSlug]) || priceSeo.parentSlug;
        const parentCond = buildCatLeafCondition(effectiveParentSlug, effectiveParentSlug);
        const priceCond = buildPriceRangeFilterCondition(priceSeo.minPrice, priceSeo.maxPrice, isAdmin);
        const priceSeoOr = {
          $or: [
            { categorySlugs: cleanSlug },
            { categoryId: cleanSlug },
            { $and: [parentCond, priceCond] },
          ],
        };
        const priceSeoHiddenCond = isAdmin ? null : buildHiddenCategoryCondition(cleanSlug);
        const priceSeoParts: any[] = [priceSeoOr];
        if (priceSeoHiddenCond) priceSeoParts.push(priceSeoHiddenCond);
        if (!isAdmin && priceSeoParentOverrides?.[cleanSlug] && !isL0RootCategorySlug(effectiveParentSlug)) {
          priceSeoParts.push(...buildCategoryExclusionConditions(effectiveParentSlug));
          const parentHiddenCond = buildHiddenCategoryCondition(effectiveParentSlug);
          if (parentHiddenCond) priceSeoParts.push(parentHiddenCond);
        }
        return priceSeoParts.length === 1 ? priceSeoParts[0] : { $and: priceSeoParts };
      };

      if (rawSlugs.length === 1) {
        let cleanSlug = rawSlugs[0].toLowerCase().trim();
        if (cleanSlug.includes('/')) {
          cleanSlug = cleanSlug.split('/').pop() || cleanSlug;
        }
        const priceSeo = parsePriceSeoCategory(cleanSlug);
        if (priceSeo) {
          seoPrioritySlug = cleanSlug;
          const effectiveParentSlug =
            (!isAdmin && priceSeoParentOverrides?.[cleanSlug]) || priceSeo.parentSlug;
          const parentCond = buildCatLeafCondition(effectiveParentSlug, effectiveParentSlug);
          const priceCond = buildPriceRangeFilterCondition(priceSeo.minPrice, priceSeo.maxPrice, isAdmin);
          const priceSeoOr = {
            $or: [
              { categorySlugs: cleanSlug },
              { categoryId: cleanSlug },
              { $and: [parentCond, priceCond] },
            ],
          };
          const priceSeoHiddenCond = isAdmin ? null : buildHiddenCategoryCondition(cleanSlug);
          andConditions.push(priceSeoOr);
          if (priceSeoHiddenCond) {
            andConditions.push(priceSeoHiddenCond);
          }
          if (!isAdmin && priceSeoParentOverrides?.[cleanSlug] && !isL0RootCategorySlug(effectiveParentSlug)) {
            const parentExcludes = buildCategoryExclusionConditions(effectiveParentSlug);
            if (parentExcludes.length > 0) {
              andConditions.push(...parentExcludes);
            }
            const parentHiddenCond = buildHiddenCategoryCondition(effectiveParentSlug);
            if (parentHiddenCond) {
              andConditions.push(parentHiddenCond);
            }
          }
        } else {
          const searchSlugs = buildSearchSlugs(cleanSlug);
          const isHexId = /^[0-9a-fA-F]{24}$/.test(rawSlugs[0]);
          const categoryMatchCondition: any = isHexId
            ? { categoryId: rawSlugs[0] }
            : {
                $or: [
                  { categorySlugs: { $in: searchSlugs } },
                  { categoryId: { $in: searchSlugs } },
                ],
              };
          const excludeConditions = isAdmin ? [] : buildCategoryExclusionConditions(cleanSlug);
          const hiddenCategoryCondition = isAdmin ? null : buildHiddenCategoryCondition(cleanSlug);
          andConditions.push(categoryMatchCondition);
          if (excludeConditions.length > 0) {
            andConditions.push(...excludeConditions);
          }
          if (hiddenCategoryCondition) {
            andConditions.push(hiddenCategoryCondition);
          }
          const directL1Parent =
            !isAdmin && !isHexId ? priceSeoParentOverrides?.[cleanSlug] : undefined;
          if (directL1Parent && directL1Parent !== cleanSlug) {
            const parentExcludes = buildCategoryExclusionConditions(directL1Parent);
            if (parentExcludes.length > 0) {
              andConditions.push(...parentExcludes);
            }
            const parentHiddenCond = buildHiddenCategoryCondition(directL1Parent);
            if (parentHiddenCond) {
              andConditions.push(parentHiddenCond);
            }
          }
        }
      } else if (rawSlugs.length > 1) {
        andConditions.push({ $or: rawSlugs.map(buildSingleCatCondition) });
      }
    }

    if (brand) {
      const brandsList = brand.split(",").map(b => b.trim()).filter(Boolean);
      if (brandsList.length === 1) {
        andConditions.push(buildBrandFilterCondition(brandsList[0]));
      } else if (brandsList.length > 1) {
        andConditions.push({ $or: brandsList.map(b => buildBrandFilterCondition(b)) });
      }
    }

    const rawMinPrice = searchParams.get("priceFrom") || searchParams.get("minPrice") || searchParams.get("priceMin");
    const rawMaxPrice = searchParams.get("priceTo") || searchParams.get("maxPrice") || searchParams.get("priceMax");
    const parsedMinPrice = rawMinPrice !== null ? parseFloat(rawMinPrice) : NaN;
    const parsedMaxPrice = rawMaxPrice !== null ? parseFloat(rawMaxPrice) : NaN;
    const hasMinPrice = Number.isFinite(parsedMinPrice);
    const hasMaxPrice = Number.isFinite(parsedMaxPrice);
    if (hasMinPrice || hasMaxPrice) {
      andConditions.push(
        buildPriceRangeFilterCondition(
          hasMinPrice ? parsedMinPrice : undefined,
          hasMaxPrice ? parsedMaxPrice : undefined,
          isAdmin
        )
      );
    }

    const inStock = searchParams.get("inStock");
    if (inStock === "true" || inStock === "1") {
      andConditions.push({
        $or: [
          { allowBackorders: true },
          { "variants.stock": { $gt: 0 } },
          {
            $and: [
              { "variants.0": { $exists: false } },
              { stockStatus: { $ne: 0 } },
              { qty: { $gt: 0 } }
            ]
          }
        ]
      });
    }

    const onSale = searchParams.get("onSale");
    if (onSale === "true" || onSale === "1") {
      andConditions.push(buildOnSaleFilterCondition());
    }

    const featured = searchParams.get("featured") || searchParams.get("isFeatured");
    if (featured === "true" || featured === "1") {
      andConditions.push({ isFeatured: true });
    }

    const size = searchParams.get("size");
    if (size) {
      const sizes = size.split(',').map(s => s.trim()).filter(Boolean);
      // Match "size=X", "eu_size=X", "eu_size_for_boots=X", or "pro_spec_size=X" inside configurableVariations
      const configVarRegexes = sizes.map(s => new RegExp(`(?:size|eu_size|eu_size_for_boots|pro_spec_size)=${ProductValidator.escapeRegExp(s)}(\\||,|$)`, "i"));
      const exactRegexes = sizes.map(s => new RegExp(`^${ProductValidator.escapeRegExp(s)}$`, "i"));
      const exactStrings = sizes.flatMap(s => [s, s.toLowerCase(), s.toUpperCase()]);
      const sizeExactMatch = [...new Set([...exactStrings, ...exactRegexes])];
      const skuSizeRegexes = sizes.map(s => new RegExp(`[-_]${ProductValidator.escapeRegExp(s)}(?:[-_]|$)`, "i"));

      // Standard size existence matching (9 conditions)
      andConditions.push({
        $or: [
          {
            $and: [
              { "variants.0": { $exists: false } },
              { configurableVariations: { $in: configVarRegexes } }
            ]
          },
          { "variants.attributes.size": { $in: sizeExactMatch } },
          { "variants.attributes.eu_size": { $in: sizeExactMatch } },
          { "variants.attributes.eu_size_for_boots": { $in: sizeExactMatch } },
          { "variants.attributes.pro_spec_size": { $in: sizeExactMatch } },
          { "attributes.size": { $in: sizeExactMatch } },
          { "attributes.eu_size": { $in: sizeExactMatch } },
          { "attributes.eu_size_for_boots": { $in: sizeExactMatch } },
          { "attributes.pro_spec_size": { $in: sizeExactMatch } },
          { sku: { $in: skuSizeRegexes } },
          { "variants.sku": { $in: skuSizeRegexes } }
        ],
      });

      // On storefront, strictly enforce that the selected size is in stock (or product allows backorders)
      if (!isAdmin) {
        andConditions.push({
          $or: [
            { allowBackorders: true },
            {
              variants: {
                $elemMatch: {
                  $and: [
                    {
                      $or: [
                        { "attributes.size": { $in: sizeExactMatch } },
                        { "attributes.eu_size": { $in: sizeExactMatch } },
                        { "attributes.eu_size_for_boots": { $in: sizeExactMatch } },
                        { "attributes.pro_spec_size": { $in: sizeExactMatch } },
                        { sku: { $in: skuSizeRegexes } },
                      ]
                    },
                    { stock: { $gt: 0 } }
                  ]
                }
              }
            },
            {
              $and: [
                { "variants.0": { $exists: false } },
                { stockStatus: { $ne: 0 } },
                { qty: { $gt: 0 } }
              ]
            }
          ]
        });
      }
    }

    const colour = searchParams.get("colour") || searchParams.get("color");
    if (size && colour) {
      const sizes = size.split(',').map(s => s.trim()).filter(Boolean);
      const colours = colour.split(',').map(c => c.trim()).filter(Boolean);
      const sizeExact = sizes.map(s => new RegExp(`^${ProductValidator.escapeRegExp(s)}$`, "i"));
      const colourExact = colours.map(c => ProductValidator.buildColorMatchRegex(c));

      const sizeMatchConditions = [
        { "attributes.size": { $in: sizeExact } },
        { "attributes.eu_size": { $in: sizeExact } },
        { "attributes.eu_size_for_boots": { $in: sizeExact } },
        { "attributes.pro_spec_size": { $in: sizeExact } },
      ];
      const colourMatchConditions = [
        { "attributes.color": { $in: colourExact } },
        { "attributes.colour": { $in: colourExact } },
      ];

      // For multi-variant products, require at least ONE variant to match BOTH size & color
      andConditions.push({
        $or: [
          {
            variants: {
              $elemMatch: {
                $and: [
                  { $or: sizeMatchConditions },
                  { $or: colourMatchConditions },
                  ...(!isAdmin ? [{ stock: { $gt: 0 } }] : [])
                ]
              }
            }
          },
          // Size-only variants where color lives on colorImages / top-level attributes
          {
            $and: [
              ...(!isAdmin ? [{ "variants.stock": { $gt: 0 } }, { stockStatus: { $ne: 0 } }] : []),
              {
                variants: {
                  $not: {
                    $elemMatch: {
                      $or: [
                        { "attributes.color": { $exists: true, $nin: ["", null] } },
                        { "attributes.colour": { $exists: true, $nin: ["", null] } },
                      ],
                    },
                  },
                },
              },
            ],
          },
          // Standalone / simple product without variants array
          { "variants.0": { $exists: false } },
          ...(!isAdmin ? [{ allowBackorders: true }] : [])
        ]
      });
    }
    if (colour) {
      const colours = colour.split(',').map(c => c.trim()).filter(Boolean);
      // Match "color=X" inside configurableVariations string precisely (separator-tolerant)
      const configVarRegexes = colours.map(c => new RegExp(`color=\\s*${ProductValidator.buildColorRegexPattern(c)}\\s*(?:\\||,|$)`, "i"));
      // Match exact value in structured variants.attributes (separator-tolerant)
      const exactRegexes = colours.map(c => ProductValidator.buildColorMatchRegex(c));
      const exactStrings = colours.flatMap(c => [
        c,
        c.toLowerCase(),
        c.toUpperCase(),
        c.charAt(0).toUpperCase() + c.slice(1).toLowerCase()
      ]);
      const colourExactMatch = [...new Set([...exactStrings, ...exactRegexes])];
      const nameColorRegexes = colours.map(c => new RegExp(`\\b${ProductValidator.buildColorRegexPattern(c)}\\b`, "i"));
      const skuColorRegexes = colours.map(c => new RegExp(`[-_]${ProductValidator.escapeRegExp(c)}[-_]`, "i"));
      
      // Also check colorImages keys
      const colorImageConditions = colours.flatMap(c => {
        const lower = c.toLowerCase();
        const upper = c.toUpperCase();
        const title = lower.charAt(0).toUpperCase() + lower.slice(1);
        const baseKeys = [
          { [`colorImages.${c}`]: { $exists: true } },
          { [`colorImages.${lower}`]: { $exists: true } },
          { [`colorImages.${upper}`]: { $exists: true } },
          { [`colorImages.${title}`]: { $exists: true } },
        ];
        if (!c.includes("/")) return baseKeys;
        const spaced = c.replace(/\s*\/\s*/g, " / ");
        const spacedLower = lower.replace(/\s*\/\s*/g, " / ");
        const titleWords = c.replace(/\b\w/g, (ch) => ch.toUpperCase());
        return [
          ...baseKeys,
          { [`colorImages.${spaced}`]: { $exists: true } },
          { [`colorImages.${spacedLower}`]: { $exists: true } },
          { [`colorImages.${titleWords}`]: { $exists: true } },
        ];
      });

      // Standard color matching (15 conditions)
      andConditions.push({
        $or: [
          {
            $and: [
              { "variants.0": { $exists: false } },
              { configurableVariations: { $in: configVarRegexes } }
            ]
          },
          { "variants.attributes.color": { $in: colourExactMatch } },
          { "variants.attributes.colour": { $in: colourExactMatch } },
          { "attributes.color": { $in: colourExactMatch } },
          { "attributes.colour": { $in: colourExactMatch } },
          { name: { $in: nameColorRegexes } },
          { sku: { $in: skuColorRegexes } },
          ...colorImageConditions
        ],
      });

      // On storefront, strictly enforce that the selected color is in stock (or product allows backorders)
      if (!isAdmin) {
        andConditions.push({
          $or: [
            { allowBackorders: true },
            {
              variants: {
                $elemMatch: {
                  $and: [
                    {
                      $or: [
                        { "attributes.color": { $in: colourExactMatch } },
                        { "attributes.colour": { $in: colourExactMatch } },
                        { sku: { $in: skuColorRegexes } }
                      ]
                    },
                    { stock: { $gt: 0 } }
                  ]
                }
              }
            },
            {
              $and: [
                { "variants.0": { $exists: false } },
                { stockStatus: { $ne: 0 } },
                { qty: { $gt: 0 } }
              ]
            },
            {
              $and: [
                { "variants.stock": { $gt: 0 } },
                { stockStatus: { $ne: 0 } },
                {
                  variants: {
                    $not: {
                      $elemMatch: {
                        $or: [
                          { "attributes.color": { $exists: true, $nin: ["", null] } },
                          { "attributes.colour": { $exists: true, $nin: ["", null] } },
                        ],
                      },
                    },
                  },
                },
              ],
            }
          ]
        });
      }
    }

    const motorcycleModel = searchParams.get("motorcycle_model");
    if (motorcycleModel) {
      const models = motorcycleModel.split(',').map(m => m.trim()).filter(Boolean);
      const exactRegexes = models.map(m => new RegExp(`^${ProductValidator.escapeRegExp(m)}$`, "i"));
      const wordRegexes = models.map(m => new RegExp(`\\b${ProductValidator.escapeRegExp(m)}\\b`, "i"));

      andConditions.push({
        $or: [
          { "attributes.motorcycle_model": { $in: exactRegexes } },
          { "attributes.motorcycle_model": { $in: wordRegexes } },
          { "attributes.bike_compatibility": { $in: exactRegexes } },
          { "attributes.bike_compatibility": { $in: wordRegexes } },
          { "variants.attributes.motorcycle_model": { $in: exactRegexes } },
          { "variants.attributes.motorcycle_model": { $in: wordRegexes } },
          { "variants.attributes.bike_compatibility": { $in: exactRegexes } },
          { "variants.attributes.bike_compatibility": { $in: wordRegexes } }
        ]
      });

      if (!isAdmin) {
        andConditions.push({
          $or: [
            { allowBackorders: true },
            {
              variants: {
                $elemMatch: {
                  $and: [
                    {
                      $or: [
                        { "attributes.motorcycle_model": { $in: exactRegexes } },
                        { "attributes.motorcycle_model": { $in: wordRegexes } },
                        { "attributes.bike_compatibility": { $in: exactRegexes } },
                        { "attributes.bike_compatibility": { $in: wordRegexes } }
                      ]
                    },
                    { stock: { $gt: 0 } }
                  ]
                }
              }
            },
            {
              $and: [
                {
                  $or: [
                    { "attributes.motorcycle_model": { $in: exactRegexes } },
                    { "attributes.motorcycle_model": { $in: wordRegexes } },
                    { "attributes.bike_compatibility": { $in: exactRegexes } },
                    { "attributes.bike_compatibility": { $in: wordRegexes } }
                  ]
                },
                { "variants.stock": { $gt: 0 } }
              ]
            },
            {
              $and: [
                { "variants.0": { $exists: false } },
                {
                  $or: [
                    { "attributes.motorcycle_model": { $in: exactRegexes } },
                    { "attributes.motorcycle_model": { $in: wordRegexes } },
                    { "attributes.bike_compatibility": { $in: exactRegexes } },
                    { "attributes.bike_compatibility": { $in: wordRegexes } }
                  ]
                },
                { stockStatus: { $ne: 0 } },
                { qty: { $gt: 0 } }
              ]
            }
          ]
        });
      }
    }

    // Dynamic attribute filters (helmet_type, material, riding_style, certification, gender, luggage attributes)
    const DYNAMIC_FILTER_PARAMS = ['helmet_type', 'material', 'riding_style', 'certification', 'gender', 'suitable_for_tank', 'convertible_in_backpack', 'luggage_suitable_for_upswept_e', 'magnetic_non_magnetic'];

    for (const paramName of DYNAMIC_FILTER_PARAMS) {
      const paramValue = searchParams.get(paramName);
      if (paramValue) {
        const values = paramValue.split(',').map(v => v.trim()).filter(Boolean);
        if (values.length === 0) continue;

        const buildAttrConditions = (v: string): Record<string, RegExp>[] => {
          if (paramName === 'gender') {
            const terms = getGenderQueryTerms(v);
            const pattern = terms.length > 0
              ? `\\b(?:${terms.map((t) => ProductValidator.escapeRegExp(t)).join("|")})\\b`
              : `\\b${ProductValidator.escapeRegExp(v)}\\b`;
            const genderRegex = new RegExp(pattern, 'i');
            return [
              { "attributes.gender": genderRegex },
              { "attributes.Gender": genderRegex },
              { gender: genderRegex },
            ];
          }
          const attrRegex = ProductValidator.buildExactAttributeTokenRegex(v);
          return [{ [`attributes.${paramName}`]: attrRegex }];
        };

        andConditions.push({
          $or: values.flatMap(buildAttrConditions),
        });
      }
    }

    if (search) {
      const cleanSearch = search.trim();
      const escapedFullSearch = ProductValidator.escapeRegExp(cleanSearch);
      const fullSearchRegex = new RegExp(escapedFullSearch, "i");

      // Check if search query directly matches a parent SKU or variant SKU
      const directSkuCondition = {
        $or: [
          { sku: fullSearchRegex },
          { "variants.sku": fullSearchRegex },
        ]
      };

      // Resolve search terms with fuzzy typo-tolerance (e.g. 'helmt' -> 'helmet')
      const { terms, correctedTerms } = resolveFuzzySearchTerms(cleanSearch);
      
      if (terms.length > 0) {
        const effectiveTerms = correctedTerms.length > 0 ? correctedTerms : terms;
        const exclusionConditions = isAdmin
          ? []
          : buildSearchAccessoryExclusionConditions(effectiveTerms, category || undefined);

        const searchConditions = buildSearchTermConditions(terms, correctedTerms, {
          exactShortWords: true,
          includeVariationFields: exclusionConditions.length === 0,
        });
        
        const wordSearchAnd: any = { $and: searchConditions };

        // Search matches either the full SKU/title directly OR all words
        andConditions.push({
          $or: [
            directSkuCondition,
            wordSearchAnd
          ]
        });

        if (exclusionConditions.length > 0) {
          andConditions.push(...exclusionConditions);
        }
      } else {
        andConditions.push(directSkuCondition);
      }
    }

    if (andConditions.length === 1) {
      Object.assign(filters, andConditions[0]);
    } else if (andConditions.length > 1) {
      filters.$and = andConditions;
    }

    const sortParam = searchParams.get("sort");
    let sort: Record<string, 1 | -1> = { isFeatured: -1, createdAt: -1, _id: -1 };
    if (sortParam === "price-asc" || sortParam === "price_asc") {
      sort = { basePrice: 1, _id: -1 };
    } else if (sortParam === "price-desc" || sortParam === "price_desc") {
      sort = { basePrice: -1, _id: -1 };
    } else if (sortParam === "newest") {
      sort = { createdAt: -1, _id: -1 };
    } else if (sortParam === "bestselling" || sortParam === "bestseller") {
      sort = { isBestSeller: -1, salesCount: -1, _id: -1 };
    } else if (sortParam === "rating") {
      sort = { avgRating: -1, _id: -1 };
    } else if (search && (!sortParam || sortParam === "relevance")) {
      sort = { stockStatus: -1, isFeatured: -1, salesCount: -1, createdAt: -1, _id: -1 };
    } else if (sortParam === "featured" || !sortParam) {
      sort = { isFeatured: -1, createdAt: -1, _id: -1 };
    }

    return { filters, page, limit, sort, category, search, seoPrioritySlug };
  }

  /**
   * Validates query parameters for random hot-category Browse Riding Gear selection.
   */
  static validateBrowseRidingGearQuery(req: NextRequest) {
    const searchParams = req.nextUrl.searchParams;
    const rawLimit = searchParams.get("limit") || undefined;
    const parseCsvList = (raw: string | null) =>
      (raw || "")
        .split(",")
        .map((v) => v.replace(/[\0\$\{\}\[\]\<\>\\]/g, "").trim())
        .filter(Boolean);

    const parsed = browseRidingGearQuerySchema.safeParse({
      limit: rawLimit,
      excludeIds: parseCsvList(searchParams.get("excludeIds")),
      excludeSlugs: parseCsvList(searchParams.get("excludeSlugs")),
    });

    if (!parsed.success) {
      throw new ValidationError(parsed.error.errors[0]?.message || "Invalid browse riding gear query");
    }

    return parsed.data;
  }

  /**
   * Validates the payload for creating a new product.
   * 
   * @param {NextRequest} req - The incoming HTTP request.
   * @returns {Promise<any>} The parsed and validated product data.
   */
  static async validateCreate(req: NextRequest) {
    const body = await req.json();
    return createProductSchema.parse(body);
  }

  /**
   * Validates the payload for updating an existing product.
   * 
   * @param {NextRequest} req - The incoming HTTP request.
   * @returns {Promise<any>} The parsed and validated product data.
   */
  static async validateUpdate(req: NextRequest) {
    const body = await req.json();
    return updateProductSchema.parse(body);
  }
}
