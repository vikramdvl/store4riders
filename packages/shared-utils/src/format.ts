/**
 * Formats a number to an Indian Rupee currency string.
 * @param amount - The amount to format
 * @returns The formatted price string
 */
export const formatPrice = (amount: number): string => {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
};

/**
 * Truncates a string to a maximum length and adds an ellipsis if necessary.
 * @param text - The text to truncate
 * @param maxLength - The maximum length of the string
 * @returns The truncated string
 */
export const truncateText = (text: string, maxLength: number): string => {
  if (text.length <= maxLength) return text;
  return text.slice(0, maxLength) + "...";
};

/**
 * Resolves the active unit price for a cart item, prioritizing resolved sale/variant price over MRP basePrice.
 */
export const resolveCartItemUnitPrice = (item: any): number => {
  const p = item?.product;
  const raw =
    item?.price ??
    p?.price ??
    (p?.specialPrice && Number(p.specialPrice) > 0 ? p.specialPrice : undefined) ??
    p?.basePrice ??
    0;
  return Number(raw) || 0;
};

/**
 * Builds the minimal item payload required by `/coupons/validate`.
 */
export const buildCouponItemsPayload = (
  items: Array<{ productId: string; variantId?: string | null; quantity: number }>
) =>
  items.map((it) => ({
    productId: it.productId,
    variantId: it.variantId || null,
    quantity: it.quantity,
  }));

/**
 * Formats a coupon's brand/category targeting scope into a readable storefront label, or null if storewide.
 */
export const formatCouponScopeLabel = (coupon?: {
  scope?: string;
  applicableBrands?: string[];
  applicableCategories?: string[];
}): string | null => {
  if (!coupon) return null;
  if (coupon.scope === "brand" && Array.isArray(coupon.applicableBrands) && coupon.applicableBrands.length > 0) {
    const shown = coupon.applicableBrands.slice(0, 2).join(", ");
    const extra = coupon.applicableBrands.length > 2 ? ` +${coupon.applicableBrands.length - 2} more` : "";
    return `Brands: ${shown}${extra}`;
  }
  if (coupon.scope === "category" && Array.isArray(coupon.applicableCategories) && coupon.applicableCategories.length > 0) {
    const formatSlug = (slug: string) =>
      slug
        .replace(/[-_]+/g, " ")
        .replace(/\b\w/g, (c) => c.toUpperCase());
    const shown = coupon.applicableCategories.slice(0, 2).map(formatSlug).join(", ");
    const extra = coupon.applicableCategories.length > 2 ? ` +${coupon.applicableCategories.length - 2} more` : "";
    return `Valid on: ${shown}${extra}`;
  }
  return null;
};

/**
 * Formats a retry-after duration in seconds into a concise human-readable wait string.
 */
export const formatRetryAfterDuration = (seconds: number): string => {
  const total = Math.max(0, Math.ceil(Number(seconds) || 0));
  if (total <= 0) return "a moment";
  if (total < 60) {
    return `${total} second${total === 1 ? "" : "s"}`;
  }
  if (total < 3600) {
    const mins = Math.floor(total / 60);
    const rem = total % 60;
    if (rem === 0) {
      return `${mins} minute${mins === 1 ? "" : "s"}`;
    }
    return `${mins}m ${rem}s`;
  }
  const hours = Math.ceil(total / 3600);
  return `${hours} hour${hours === 1 ? "" : "s"}`;
};

/**
 * Appends a clear wait-time hint to a rate-limit error message when retryAfterSeconds is known.
 */
export const formatRateLimitMessage = (
  baseMessage: string,
  retryAfterSeconds?: number | null
): string => {
  const cleanBase = String(baseMessage || "Too many requests.").trim();
  const secs = typeof retryAfterSeconds === "number" ? Math.ceil(retryAfterSeconds) : 0;
  if (secs <= 0) return cleanBase;

  const waitLabel = formatRetryAfterDuration(secs);
  if (/\b\d+\s*(?:second|minute|hour|m\s+\d+s)/i.test(cleanBase)) {
    return cleanBase;
  }
  const withoutGenericLater = cleanBase.replace(/\s*Please try again later\.?$/i, "").trim();
  const separator = withoutGenericLater.endsWith(".") ? " " : ". ";
  return `${withoutGenericLater}${separator}Please try again in ${waitLabel}.`;
};

/**
 * Checks whether any item currently in the cart satisfies a coupon's brand/category targeting scope.
 * Returns `{ eligible: true }` when items lack scope metadata so legacy cached items are never falsely blocked.
 */
export const checkCouponCartScopeEligibility = (
  coupon: {
    scope?: string;
    applicableBrands?: string[];
    applicableCategories?: string[];
  },
  items: Array<{ product?: any }>
): { eligible: boolean; reason?: string } => {
  if (!coupon || !coupon.scope || coupon.scope === "all") {
    return { eligible: true };
  }

  if (coupon.scope === "brand" && Array.isArray(coupon.applicableBrands) && coupon.applicableBrands.length > 0) {
    const itemBrands = items
      .map((it) => String(it?.product?.brand || "").trim().toLowerCase())
      .filter(Boolean);
    if (itemBrands.length === 0) return { eligible: true };

    const targetBrands = coupon.applicableBrands.map((b) => String(b).trim().toLowerCase()).filter(Boolean);
    const matches = itemBrands.some((b) => targetBrands.includes(b));
    if (matches) return { eligible: true };

    const label = coupon.applicableBrands.slice(0, 2).join(", ");
    return { eligible: false, reason: `Only valid on ${label}` };
  }

  if (coupon.scope === "category" && Array.isArray(coupon.applicableCategories) && coupon.applicableCategories.length > 0) {
    const itemSlugs = new Set<string>();
    items.forEach((it) => {
      const p = it?.product;
      if (!p) return;
      if (Array.isArray(p.categorySlugs)) {
        p.categorySlugs.forEach((s: string) => s && itemSlugs.add(String(s).trim().toLowerCase()));
      }
      if (p.categorySlug) itemSlugs.add(String(p.categorySlug).trim().toLowerCase());
      if (p.subCategorySlug) itemSlugs.add(String(p.subCategorySlug).trim().toLowerCase());
      if (p.categoryId) itemSlugs.add(String(p.categoryId).trim().toLowerCase());
    });
    if (itemSlugs.size === 0) return { eligible: true };

    const targetCats = coupon.applicableCategories.map((c) => String(c).trim().toLowerCase()).filter(Boolean);
    const matches = targetCats.some((c) => itemSlugs.has(c));
    if (matches) return { eligible: true };

    const scopeText = formatCouponScopeLabel(coupon)?.replace(/^Valid on:\s*/i, "") || "selected categories";
    return { eligible: false, reason: `Requires ${scopeText} in cart` };
  }

  return { eligible: true };
};
