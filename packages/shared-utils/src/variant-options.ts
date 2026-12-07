/**
 * Shared Variant Option Attribute Helpers
 *
 * Keeps CSV ingestion, variant patching, QuickAdd, and PDP option selectors
 * strictly aligned so non-option product specs (brand, material, gender, ship_cost)
 * and legacy Magento system flags (product_websites, page_layout, use_config_*, etc.)
 * never leak into variant selector pills.
 */

const JUNK_VARIANT_VALUES = new Set([
  "standard",
  "default",
  "none",
  "n/a",
  "na",
  "-",
  "--",
]);

/** Secondary configurable variation axes observed across Store4Riders catalogs */
const KNOWN_SECONDARY_VARIANT_OPTION_KEYS = new Set([
  "size",
  "eu_size",
  "eu_size_for_boots",
  "pro_spec_size",
  "helmet_size",
  "boot_size",
  "glove_size",
  "jacket_size",
  "pant_size",
  "waist_size",
  "hydration_pack_option",
  "jacket_kit",
  "motorcycle_model",
  "traction_pad",
  "handlebar_riser_height",
  "brake_pads",
  "pack",
  "style",
  "weight_in_ml",
  "waist",
  "chest",
  "capacity",
  "volume",
  "edition",
  "visor_tint",
  "finish",
  "fit",
  "variant",
  "option",
]);

/** Non-option product metadata and legacy Magento system fields that must never render as selector pills */
const DISQUALIFIED_VARIANT_OPTION_KEYS = new Set([
  "sku",
  "old_sku",
  "oldsku",
  "new_sku",
  "parent_sku",
  "parentsku",
  "price",
  "base_price",
  "baseprice",
  "special_price",
  "specialprice",
  "special_price_from_date",
  "special_price_to_date",
  "map_price",
  "msrp_price",
  "msrp",
  "msrp_display_actual_price_type",
  "map_enabled",
  "stock",
  "qty",
  "quantity",
  "is_in_stock",
  "stock_status",
  "stockstatus",
  "out_of_stock_qty",
  "min_cart_qty",
  "max_cart_qty",
  "min_sale_qty",
  "max_sale_qty",
  "allow_backorders",
  "backorders",
  "manage_stock",
  "qty_increments",
  "notify_on_stock_below",
  "brand",
  "material",
  "gender",
  "condition",
  "certification",
  "certifications",
  "warranty",
  "warranty_months",
  "model",
  "manufacturer",
  "country_of_manufacture",
  "country_of_origin",
  "ship_cost",
  "shipping_fee",
  "free_shipping",
  "weight",
  "weight_unit",
  "length",
  "breadth",
  "width",
  "height",
  "dimension_unit",
  "dimensions",
  "lbh",
  "hsn_code",
  "tax_class_name",
  "size_chart",
  "size_chart_01",
  "size_chart_02",
  "sizechart",
  "status",
  "product_online",
  "visibility",
  "attribute_set_code",
  "attribute_set",
  "categories",
  "url_key",
  "slug",
  "name",
  "description",
  "short_description",
  "custom_specs",
  "customspecs",
  "store_view_code",
  "product_websites",
  "website_id",
  "display_product_options_in",
  "gift_message_available",
  "custom_design",
  "custom_layout_update",
  "page_layout",
  "product_options_container",
  "hide_from_product_page",
  "custom_options",
  "related_skus",
  "crosssell_skus",
  "upsell_skus",
  "additional_images",
  "additional_image_labels",
  "additional_attributes",
  "base_image",
  "small_image",
  "thumbnail_image",
  "thumbnail",
  "thumbnail_label",
  "swatch_image",
  "configurable_variations",
  "configurable_variation_labels",
  "associated_skus",
  "downloadable_links",
  "downloadable_samples",
]);

function isDisqualifiedKey(lowerKey: string): boolean {
  if (!lowerKey || DISQUALIFIED_VARIANT_OPTION_KEYS.has(lowerKey)) return true;
  if (
    lowerKey.startsWith("use_config_") ||
    lowerKey.startsWith("notify_") ||
    lowerKey.startsWith("enable_qty") ||
    lowerKey.startsWith("is_qty_") ||
    lowerKey.startsWith("is_decimal") ||
    lowerKey.startsWith("custom_design") ||
    lowerKey.startsWith("bundle_") ||
    lowerKey.startsWith("meta_")
  ) {
    return true;
  }
  return (
    lowerKey.endsWith("_image") ||
    lowerKey.endsWith("_image_label") ||
    lowerKey.endsWith("_position") ||
    lowerKey.endsWith("_date")
  );
}

/**
 * Checks whether a variant attribute value represents a meaningful non-placeholder option.
 */
export function isMeaningfulVariantValue(val: unknown): boolean {
  if (val === undefined || val === null) return false;
  const trimmed = String(val).trim();
  if (!trimmed) return false;
  return !JUNK_VARIANT_VALUES.has(trimmed.toLowerCase());
}

/**
 * Parses Magento `configurable_variation_labels` strings like
 * `"eu_size_for_boots=EU Size for boots,color=Color"` into a lowercased key -> display label map.
 */
export function parseConfigurableVariationLabels(
  variationLabels?: Record<string, string> | string
): Record<string, string> {
  if (!variationLabels) return {};
  if (typeof variationLabels !== "string") {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(variationLabels)) {
      const cleanK = k.trim().toLowerCase();
      const cleanV = String(v || "").trim();
      if (cleanK && cleanV) out[cleanK] = cleanV;
    }
    return out;
  }

  const labels: Record<string, string> = {};
  for (const pair of variationLabels.split(",")) {
    const eqIdx = pair.indexOf("=");
    if (eqIdx === -1) continue;
    const rawKey = pair.slice(0, eqIdx).trim().toLowerCase();
    const rawLabel = pair.slice(eqIdx + 1).trim();
    if (rawKey && rawLabel) {
      labels[rawKey] = rawLabel;
    }
  }
  return labels;
}

/**
 * Returns true if the attribute key represents a color axis.
 */
export function isVariantColorKey(key: string): boolean {
  const k = key.trim().toLowerCase();
  return k.includes("color") || k.includes("colour");
}

/**
 * Returns true if the attribute key represents a valid secondary variant selector axis
 * (such as size, EU boot size, pack, hydration option, motorcycle model, etc.).
 */
export function isVariantSecondaryOptionKey(
  key: string,
  variationLabels?: Record<string, string> | string
): boolean {
  const k = key.trim().toLowerCase();
  if (!k || k === "sku" || isVariantColorKey(k)) return false;

  const labelMap = parseConfigurableVariationLabels(variationLabels);
  if (Object.prototype.hasOwnProperty.call(labelMap, k) && !isDisqualifiedKey(k)) {
    return true;
  }

  if (isDisqualifiedKey(k)) return false;

  return (
    KNOWN_SECONDARY_VARIANT_OPTION_KEYS.has(k) ||
    k === "size" ||
    k.includes("size") ||
    k.startsWith("eu_")
  );
}

/**
 * Filters a raw attribute map down to only legitimate variant selector attributes
 * (color keys, secondary size/option keys, plus any explicitly declared inline keys).
 */
export function filterVariantOptionAttributes(
  attributes: Record<string, unknown> | Map<string, unknown> | undefined | null,
  variationLabels?: Record<string, string> | string,
  extraAllowedKeys?: Iterable<string>
): Record<string, string> {
  if (!attributes) return {};
  const entries =
    attributes instanceof Map ? Array.from(attributes.entries()) : Object.entries(attributes);
  const labelMap = parseConfigurableVariationLabels(variationLabels);
  const extraSet = new Set<string>();
  if (extraAllowedKeys) {
    for (const k of extraAllowedKeys) {
      const lk = String(k || "").trim().toLowerCase();
      if (lk && !isDisqualifiedKey(lk)) extraSet.add(lk);
    }
  }

  const filtered: Record<string, string> = {};
  for (const [rawKey, rawVal] of entries) {
    const cleanKey = String(rawKey || "").trim();
    const lk = cleanKey.toLowerCase();
    const strVal = rawVal === undefined || rawVal === null ? "" : String(rawVal).trim();
    if (!cleanKey || !strVal) continue;

    if (
      isVariantColorKey(lk) ||
      isVariantSecondaryOptionKey(lk, labelMap) ||
      extraSet.has(lk)
    ) {
      filtered[cleanKey] = strVal;
    }
  }
  return filtered;
}

/**
 * Extracts the color option value from a variant's attributes map.
 */
export function extractVariantColorFromAttributes(
  attributes?: Record<string, unknown> | null
): string {
  if (!attributes) return "";
  if (attributes.color) return String(attributes.color).trim();
  if (attributes.colour) return String(attributes.colour).trim();
  if (attributes.Color) return String(attributes.Color).trim();

  for (const [k, v] of Object.entries(attributes)) {
    if (isVariantColorKey(k) && v !== undefined && v !== null && String(v).trim()) {
      return String(v).trim();
    }
  }
  return "";
}

/**
 * Formats an attribute key + optional label mapping into an uppercase selector heading.
 */
export function formatSecondaryOptionLabel(
  key: string,
  variationLabels?: Record<string, string> | string
): string {
  const lk = key.trim().toLowerCase();
  const labelMap = parseConfigurableVariationLabels(variationLabels);
  if (labelMap[lk]) {
    return labelMap[lk].toUpperCase();
  }
  if (lk === "eu_size_for_boots") {
    return "EU SIZE FOR BOOTS";
  }
  if (lk === "size" || lk.includes("size")) {
    return "SIZE";
  }
  return key.replace(/_/g, " ").trim().toUpperCase();
}

export interface SecondaryVariantOptionResult {
  key: string;
  value: string;
  label: string;
}

/**
 * Extracts the secondary selector option (e.g. size, EU boot size, pack, hydration option)
 * from a variant's attributes without falling back to non-option specs like brand or material.
 */
export function extractVariantSecondaryOption(
  attributes?: Record<string, unknown> | null,
  variationLabels?: Record<string, string> | string
): SecondaryVariantOptionResult | null {
  if (!attributes || typeof attributes !== "object") return null;

  const entries = Object.entries(attributes).filter(
    ([, v]) => v !== undefined && v !== null && String(v).trim() !== ""
  );
  if (entries.length === 0) return null;

  const labelMap = parseConfigurableVariationLabels(variationLabels);

  const pickByKey = (predicate: (lowerKey: string) => boolean): SecondaryVariantOptionResult | null => {
    for (const [rawKey, rawVal] of entries) {
      const lk = rawKey.trim().toLowerCase();
      if (!isVariantColorKey(lk) && predicate(lk)) {
        const value = String(rawVal).trim();
        return {
          key: rawKey,
          value,
          label: formatSecondaryOptionLabel(rawKey, labelMap),
        };
      }
    }
    return null;
  };

  // 1. Standard size attributes take precedence when present alongside auxiliary options
  const directSize =
    pickByKey((lk) => lk === "size") ||
    pickByKey((lk) => lk === "eu_size_for_boots" || lk === "eu_size" || lk === "pro_spec_size");
  if (directSize) return directSize;

  // 2. Keys explicitly declared in configurable_variation_labels (non-color)
  const declaredAxis = pickByKey(
    (lk) => Object.prototype.hasOwnProperty.call(labelMap, lk) && !isDisqualifiedKey(lk)
  );
  if (declaredAxis) return declaredAxis;

  // 3. Any remaining recognized secondary option key
  return pickByKey((lk) => isVariantSecondaryOptionKey(lk, labelMap));
}
