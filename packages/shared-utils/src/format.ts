import { resolveActiveSpecialPrice } from "./pricing";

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
 * Resolves the active unit price for a cart item, prioritizing active sale/variant price over MRP basePrice.
 */
export const resolveCartItemUnitPrice = (item: any): number => {
  const p = item?.product;
  const activeProductSpecial = p ? resolveActiveSpecialPrice(p) : undefined;
  const rawStored = item?.price ?? p?.price;

  // Guard against stale guest cart snapshots that captured a now-expired specialPrice
  if (
    rawStored !== undefined &&
    rawStored !== null &&
    p &&
    Number(p.specialPrice) > 0 &&
    activeProductSpecial === undefined &&
    Number(p.basePrice) > 0 &&
    Number(rawStored) === Number(p.specialPrice)
  ) {
    return Number(p.basePrice) || 0;
  }

  const raw = rawStored ?? activeProductSpecial ?? p?.basePrice ?? 0;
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

export const IST_TIME_ZONE = "Asia/Kolkata";

/**
 * Formats a Date/string/timestamp as YYYY-MM-DD in IST (Asia/Kolkata).
 */
export const formatDateIST = (value?: Date | string | number | null): string => {
  if (value === undefined || value === null || value === "") return "";
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: IST_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
};

/**
 * Formats a Date/string/timestamp into a readable IST timestamp (e.g. "26 Dec 2026, 05:15 pm IST").
 */
export const formatDateTimeIST = (value?: Date | string | number | null): string => {
  if (value === undefined || value === null || value === "") return "";
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const formatted = new Intl.DateTimeFormat("en-IN", {
    timeZone: IST_TIME_ZONE,
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(d);
  return `${formatted} IST`;
};

/**
 * Parses an incoming timestamp robustly:
 * - Epoch numbers (< 1e12 treated as seconds, >= 1e12 as milliseconds)
 * - Strings with explicit timezone (`Z` or `+HH:MM`/`-HH:MM`) parsed directly
 * - Naive ISO/space-separated strings (e.g. "2026-12-26 17:15:00") interpreted explicitly as IST (+05:30)
 */
export const parseTimestampAssumingIST = (value: Date | string | number): Date | null => {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value <= 0) return null;
    const ms = value < 1e12 ? value * 1000 : value;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const raw = String(value || "").trim();
  if (!raw) return null;

  // Numeric string epoch
  if (/^\d{10,13}$/.test(raw)) {
    const num = Number(raw);
    const ms = raw.length === 10 ? num * 1000 : num;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  // Date-only string YYYY-MM-DD -> start of day IST
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const d = new Date(`${raw}T00:00:00.000+05:30`);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  // Naive datetime without explicit timezone offset -> treat as IST (+05:30)
  const naiveMatch = raw.match(
    /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?)$/
  );
  if (naiveMatch) {
    const timePart = naiveMatch[2].length === 5 ? `${naiveMatch[2]}:00` : naiveMatch[2];
    const d = new Date(`${naiveMatch[1]}T${timePart}+05:30`);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

/**
 * Returns exact IST day start (00:00:00.000+05:30) and end (23:59:59.999+05:30) Date bounds.
 */
export const getIstDayBounds = (dateStr: string): { start: Date; end: Date } | null => {
  const clean = String(dateStr || "").trim();
  if (!clean) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    const start = new Date(`${clean}T00:00:00.000+05:30`);
    const end = new Date(`${clean}T23:59:59.999+05:30`);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
    return { start, end };
  }
  const parsed = parseTimestampAssumingIST(clean);
  if (!parsed) return null;
  const istDate = formatDateIST(parsed);
  if (!istDate) return null;
  return {
    start: new Date(`${istDate}T00:00:00.000+05:30`),
    end: new Date(`${istDate}T23:59:59.999+05:30`),
  };
};
